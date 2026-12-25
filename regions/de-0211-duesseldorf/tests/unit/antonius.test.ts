// Walks round St. Antonius in Hassels and up its steps, on the landmark's own collision, with the game's walker.
// Needs the built model (tools/bake/landmarks/build.py antonius); skipped where it is missing. The ground is taken as flat (42.0).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { FIXED_DT, Physics, initPhysics } from '../../../../src/player/physics';
import { Walker } from '../../../../src/player/walker';
import { HeightField, parseBuildingCollision } from '../../../../src/world/heightgrid';
import { GAME_DATA } from '../../../../tools/paths.mjs';

const DIR = join(process.env.LANDMARKS ?? join(GAME_DATA, 'landmarks'), 'antonius');
/** Church axes (u along the nave, v to the right of the front) to the world, as in tools/bake/landmarks/antonius.py. */
const W = (u: number, v: number): [number, number] => [483.4 + u * 0.86474 + v * 0.50222, -2980.2 - u * 0.50222 + v * 0.86474];

describe.skipIf(!existsSync(join(DIR, 'manifest.json')))('St. Antonius', () => {
  beforeAll(initPhysics);

  it('lets one walk from the street up to the door and once round the church', () => {
    const { anchor } = JSON.parse(readFileSync(join(DIR, 'manifest.json'), 'utf8'));
    const vertices: number[] = [], indices: number[] = [];
    for (const f of ['collision.bin', 'forecourt_collision.bin']) {
      const b = readFileSync(join(DIR, f)), base = vertices.length / 3;
      const c = parseBuildingCollision(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
      c.vertices.forEach((v, i) => vertices.push(v + anchor[i % 3]));
      c.indices.forEach((i) => indices.push(i + base));
    }
    const physics = new Physics(), field = new HeightField();
    for (const [x0, z0] of [[0, -3000], [500, -3000], [0, -3500], [500, -3500]] as const) { // the church stands where four tiles meet
      const tile = { x0, z0, size: 500, samples: 251, heights: new Float32Array(251 * 251).fill(42) }, here = !x0 && z0 === -3000;
      physics.addTile({ id: `${x0}_${z0}`, ...tile, buildingVertices: new Float32Array(here ? vertices : []), buildingIndices: new Uint32Array(here ? indices : []) });
      field.add(tile);
    }
    physics.step();
    const w = new Walker(physics, (x, z) => field.groundAt(x, z), () => ({ x0: 0, z0: -3500, x1: 1000, z1: -2500 }), ...W(-22, 5.6), 0);
    const go = (u: number, v: number, seconds = 25) => {
      const [x, z] = W(u, v);
      for (let left = seconds / FIXED_DT; left > 0; left--) {
        const dx = x - w.curr.x, dz = z - w.curr.z, d = Math.hypot(dx, dz), k = Math.min(1, 0.3 + d * 0.5);
        if (d < 0.35) return true;
        w.fixedUpdate({ x: (dx / d) * k, z: (dz / d) * k, run: false, jump: false }, FIXED_DT);
        physics.step();
      }
      return false;
    };
    expect(go(-14, 6)).toBe(true); // gap in the chained posts
    expect(go(-4, 0.15)).toBe(true);
    expect(go(1.8, 0.15)).toBe(true);
    expect(w.curr.y).toBeCloseTo(43, 1);
    expect(go(8, 0.15, 3)).toBe(false); // the door is shut
    for (const [u, v] of [[-4, 0], [-4.5, 6], [-4.5, 15.2], [6, 15.3], [7, 17.4], [29, 17.4], [45, 12], [46, -2], [38, -12], [4, -14.5], [-3.5, -15.5], [-3.6, -9], [-4, 0]] as const) {
      expect(go(u, v), `to ${u}, ${v}; stuck at ${w.curr.x.toFixed(1)}, ${w.curr.z.toFixed(1)}`).toBe(true);
    }
  });
});
