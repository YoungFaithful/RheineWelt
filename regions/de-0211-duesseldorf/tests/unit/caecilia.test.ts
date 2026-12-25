// Walks round and through the church of St. Cäcilia on the landmark's own collision, with the game's walker.
// Needs the built model (tools/bake/landmarks/build.py caecilia caecilia_inside); skipped where it is missing.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { GroundAt } from '../../../../src/core/types';
import { FIXED_DT, Physics, initPhysics } from '../../../../src/player/physics';
import { Walker } from '../../../../src/player/walker';
import { HeightField, parseBuildingCollision } from '../../../../src/world/heightgrid';
import { GAME_AREA_WORLD, GAME_DATA } from '../../../../tools/paths.mjs';

const MODELS = process.env.LANDMARKS ?? join(GAME_DATA, 'landmarks');
const TILE = join(process.env.CHURCH_WORLD ?? GAME_AREA_WORLD, 'tiles/0_-3/height.bin');
const there = existsSync(join(MODELS, 'caecilia_inside/manifest.json')) && existsSync(join(MODELS, 'caecilia/manifest.json')) && existsSync(TILE);

type P3 = [number, number, number];
const buffer = (f: string) => {
  const b = readFileSync(f);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};
const manifest = (name: string) => JSON.parse(readFileSync(join(MODELS, name, 'manifest.json'), 'utf8'));
/** Church axes (u east along the nave, v south) to the world, as in tools/bake/landmarks/caecilia.py. */
const A = (3.3 * Math.PI) / 180;
const W = (u: number, v: number): [number, number] => [358 + u * Math.cos(A) - v * Math.sin(A), -1130.6 + u * Math.sin(A) + v * Math.cos(A)];

/** Physics with the given collision files; the terrain is a height field with the manifest's lowered points. */
function scene(name: string, files: string[], flat?: number): { physics: Physics; groundAt: GroundAt } {
  const m = manifest(name);
  const heights = new Float32Array(buffer(TILE));
  if (flat === undefined) for (const [x, z, y] of m.terrain.points as P3[]) heights[(z / 2 + 750) * 251 + x / 2] = y;
  else heights.fill(flat);
  const vertices: number[] = [];
  const indices: number[] = [];
  for (const f of files) {
    const c = parseBuildingCollision(buffer(join(MODELS, name, f)));
    const base = vertices.length / 3;
    c.vertices.forEach((v, i) => vertices.push(v + m.anchor[i % 3]));
    c.indices.forEach((i) => indices.push(i + base));
  }
  const physics = new Physics();
  physics.addTile({ id: '0_-3', x0: 0, z0: -1500, size: 500, samples: 251, heights, buildingVertices: new Float32Array(vertices), buildingIndices: new Uint32Array(indices) });
  physics.step();
  const field = new HeightField();
  field.add({ x0: 0, z0: -1500, size: 500, samples: 251, heights });
  return { physics, groundAt: (x, z) => field.groundAt(x, z) };
}
const bounds = () => ({ x0: 0, z0: -1500, x1: 500, z1: -1000 });

/** Steers to the points one after the other; returns the number of points reached. */
function follow(physics: Physics, w: Walker, points: [number, number][], reach = 0.35, seconds = 25): number {
  for (const [i, [x, z]] of points.entries()) {
    let left = seconds / FIXED_DT;
    while (Math.hypot(x - w.curr.x, z - w.curr.z) > reach) {
      if (left-- < 0) {
        console.log(`stuck at ${w.curr.x.toFixed(2)} ${w.curr.y.toFixed(2)} ${w.curr.z.toFixed(2)} on the way to point ${i} (${x.toFixed(1)}, ${z.toFixed(1)})`);
        return i;
      }
      const dx = x - w.curr.x, dz = z - w.curr.z, d = Math.hypot(dx, dz), k = Math.min(1, 0.3 + d * 0.5);
      w.fixedUpdate({ x: (dx / d) * k, z: (dz / d) * k, run: false, jump: false }, FIXED_DT);
      physics.step();
    }
  }
  return points.length;
}

describe.skipIf(!there)('St. Cäcilia', () => {
  beforeAll(initPhysics);

  it('lets one walk round the church and up the steps to both doors', () => {
    const { physics, groundAt } = scene('caecilia', ['collision.bin', 'square_collision.bin']);
    const w = new Walker(physics, groundAt, bounds, ...W(-14, 0), 0);
    expect(follow(physics, w, [W(-7.6, 0)])).toBe(1);
    expect(w.curr.y).toBeCloseTo(41.6, 1); // landing of the main door
    follow(physics, w, [W(-3, 0)], 0.35, 3); // into the shut door
    expect(Math.hypot(w.curr.x - W(-3, 0)[0], w.curr.z - W(-3, 0)[1])).toBeGreaterThan(3);
    const round = [W(-13, 0), W(-10, -16.5), W(4.2, -15), W(4.2, -11)];
    expect(follow(physics, w, round)).toBe(round.length);
    expect(w.curr.y).toBeCloseTo(41.6, 1); // side door on the north
    const rest = [W(4.2, -15), W(16, -19.5), W(40, -14), W(47, 0), W(44, 21), W(36, 27.5), W(24.5, 27), W(23.9, 19.5), W(23.9, 16.6)];
    expect(follow(physics, w, rest)).toBe(rest.length);
    expect(w.curr.y).toBeCloseTo(41.6, 1); // porch on the south
    const home = [W(23.9, 19.5), W(12, 15), W(-2, 13.5), W(-6, 9), W(-13, 5), W(-13, 0)];
    expect(follow(physics, w, home)).toBe(home.length);
  });

  it('keeps the market passable between the stalls', () => {
    const { physics, groundAt } = scene('caecilia', ['square_collision.bin', 'market_col.bin']);
    for (const s of manifest('caecilia').hooks.market.stalls) {
      const [x, , z] = s.customer as P3;
      const w = new Walker(physics, groundAt, bounds, x, z, 0);
      const a = (s.facing * Math.PI) / 180;
      expect(follow(physics, w, [[x + Math.sin(a) * 0.4, z - Math.cos(a) * 0.4]], 0.15, 3), s.goods).toBe(1);
    }
  });

  it('leads from the side door over the stair to the organ and back', () => {
    const { physics } = scene('caecilia_inside', ['collision.bin'], 30);
    const h = manifest('caecilia_inside').hooks;
    const at = (p: P3): [number, number] => [p[0], p[2]];
    const w = new Walker(physics, () => 41.6, bounds, ...at(h.sideDoor.standAt), 0);
    const there = [W(4.2, -7.2), W(4.6, 0), W(4.6, 4.9), ...(h.stairPath as P3[]).map(at)];
    expect(follow(physics, w, there, 0.3)).toBe(there.length);
    console.log(`inside: on the loft at ${w.curr.y.toFixed(2)}`);
    expect(w.curr.y).toBeCloseTo(h.loft.floor, 1);
    expect(follow(physics, w, [W(2.9, 3.4), ...(h.stairPath as P3[]).map(at).slice(0, -2).reverse()], 0.3)).toBe(h.stairPath.length - 1);
    expect(w.curr.y).toBeCloseTo(41.6, 1);
  });

  it('leads through the aisles and the crossing and keeps everybody in the hall', () => {
    const { physics } = scene('caecilia_inside', ['collision.bin'], 30);
    const w = new Walker(physics, () => 41.6, bounds, ...W(31.6, 8.6), 0); // before the sacristy
    const route = [W(26.4, 6.5), W(26.4, 0), W(19.9, 0), W(7.6, 0), W(4.6, 3.4), W(3, 5.6), W(4.6, 0), W(4.2, -7.6), W(2, -6.3), W(4.6, -8.4), W(18.4, -8.4), W(21.5, -8), W(24.6, -5.6), W(26.4, 5.4)];
    expect(follow(physics, w, route)).toBe(route.length);
    // beside pillar, pews, font and in the open compartment of the confessional there is room to stand
    for (const [u, v] of [[9.38, 8.65], [7.05, -5], [14.2, 7.95], [3, 6.9]] as const) {
      const [x, z] = W(u, v);
      const s = new Walker(physics, () => 41.6, bounds, x, z, 0);
      for (let i = 0; i < 40; i++) { s.fixedUpdate({ x: 0, z: 0, run: false, jump: false }, FIXED_DT); physics.step(); }
      expect(Math.hypot(s.curr.x - x, s.curr.z - z), `${u}, ${v}`).toBeLessThan(0.3);
      expect(s.curr.y, `${u}, ${v}`).toBeCloseTo(41.6, 1);
    }
    follow(physics, w, [W(-3, 0)], 0.35, 6); // the glass screen under the gallery is shut
    expect(w.curr.x).toBeGreaterThan(W(1, 0)[0]);
  });
});
