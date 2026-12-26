// The ways into the stations: the ground is really open, and one can walk from the street to every platform.
import { existsSync, readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Physics, initPhysics } from '../../src/player/physics';
import { Walker } from '../../src/player/walker';
import { HeightField, parseBuildingCollision, sampleTile, type HeightTile } from '../../src/world/heightgrid';
import { cutOutlines } from '../../src/world/dressing/plan';
import { cutGeometry, cutTriangles, inside, openTerrain, type Outline } from '../../src/world/openings';
import { RaisedGround } from '../../src/world/raised';
import { buildGroundGeometry } from '../../src/world/ground';
import { solids, STATIONS } from '../../src/world/stations/plan';
import { buildWay } from '../../src/world/stations/build-ways';
import { openings, solidWay, WAYS } from '../../src/world/stations/ways';
import { rng } from './helpers';

const WORLD = 'public/world-full';
const outline: Outline = [[7.3, 5.1], [13.9, 8.2], [12.1, 12.4], [5.5, 9.3]];
const area = (o: Outline): number => Math.abs(o.reduce((s, [x, z], i) => s + x * o[(i + 1) % o.length]![1] - o[(i + 1) % o.length]![0] * z, 0)) / 2;
const spread = (v: ArrayLike<number>, index: ArrayLike<number>): number => {
  let s = 0;
  for (let k = 0; k < index.length; k += 3) {
    const [a, b, c] = [index[k]! * 3, index[k + 1]! * 3, index[k + 2]! * 3];
    s += Math.abs((v[b]! - v[a]!) * (v[c + 2]! - v[a + 2]!) - (v[c]! - v[a]!) * (v[b + 2]! - v[a + 2]!)) / 2;
  }
  return s;
};

beforeAll(async () => {
  await initPhysics();
});

describe('an opening in the ground', () => {
  const samples = 11;
  const r = rng(3);
  const tile: HeightTile = { x0: 0, z0: 0, size: 20, samples, heights: Float32Array.from({ length: samples ** 2 }, () => r() * 3) };

  it('takes exactly its own area out of what is drawn', () => {
    const g = buildGroundGeometry(tile, (x, z) => sampleTile(tile, x, z));
    const before = g.index!.count;
    cutGeometry(g, [outline]);
    expect(spread(g.getAttribute('position').array, g.index!.array)).toBeCloseTo(400 - area(outline), 2);
    expect(g.index!.count).toBeGreaterThan(before); // the old triangles keep their numbers
    expect(g.getAttribute('normal').count).toBe(g.getAttribute('position').count);
  });

  it('is open in the solid ground too, and nothing else moves', () => {
    const { fields, rest } = openTerrain(tile, [outline]);
    const cells = fields.reduce((s, f) => s + (f.i1 - f.i0) * (f.j1 - f.j0), 0);
    expect(cells * 4 + spread(rest.vertices, rest.indices)).toBeCloseTo(400 - area(outline), 2);
    const p = new Physics();
    p.addTile({ id: 't', ...tile, buildingVertices: null, buildingIndices: null, openings: [outline as [number, number][]] });
    p.step();
    for (let k = 0; k < 1500; k++) {
      const [x, z] = [0.05 + r() * 19.9, 0.05 + r() * 19.9];
      const hit = p.castRay(x, 50, z, 0, -1, 0, 100, 0xffff);
      if (inside(outline, x, z)) expect(hit, `${x}, ${z}`).toBeNull();
      else expect(50 - hit!, `${x}, ${z}`).toBeCloseTo(sampleTile(tile, x, z)!, 2);
    }
    p.free();
  });
});

describe('the ways into the stations', () => {
  it('have an even rise per step and few triangles', () => {
    for (const w of WAYS) {
      for (const [, , , , , a, b, n] of w.stairs) expect(Math.abs(b! - a!) / n!, w.station).toBeLessThan(0.19);
      const { body } = buildWay(w);
      expect(body.getAttribute('position').count / 3, w.station).toBeLessThan(6000);
      expect((body.getAttribute('position') as THREE.BufferAttribute).array.every(Number.isFinite), w.station).toBe(true);
    }
  });

  it.runIf(existsSync(`${WORLD}/manifest.json`))('lead a walker from the street to the platform', () => {
    const open = openings();
    const trouble: string[] = [];
    for (const w of WAYS) {
      const p = new Physics();
      const field = new HeightField();
      const raised = new RaisedGround();
      const read = (f: string): ArrayBuffer | null => {
        if (!existsSync(`${WORLD}/${f}`)) return null;
        const b = readFileSync(`${WORLD}/${f}`);
        return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
      };
      const seen = new Set<string>();
      for (const { line } of w.routes) for (let i = 0; i < line.length; i += 2) for (const [ox, oz] of [[-40, -40], [40, -40], [-40, 40], [40, 40]] as const) {
        const [ix, iz] = [Math.floor((line[i]! + ox) / 500), Math.floor((line[i + 1]! + oz) / 500)];
        const id = `${ix}_${iz}`;
        const heights = seen.has(id) ? null : read(`tiles/${id}/height.bin`);
        seen.add(id);
        if (!heights) continue;
        const t: HeightTile = { x0: ix * 500, z0: iz * 500, size: 500, samples: 251, heights: new Float32Array(heights) };
        field.add(t);
        const holes = open.of(t.x0, t.z0, 500);
        const walls = read(`tiles/${id}/buildings_col.bin`);
        const street = read(`roads/${id}/collision.bin`);
        const road = street && cutTriangles(parseBuildingCollision(street), holes);
        const whole = walls && parseBuildingCollision(walls);
        const house = whole && open.clearWalls({ vertices: whole.vertices, indices: cutOutlines(whole.vertices, whole.indices, open.goneOf(t.x0, t.z0, 500)) }, t.x0, t.z0, 500);
        if (road) raised.add(road, id);
        p.addTile({ id, ...t, buildingVertices: house?.vertices ?? null, buildingIndices: house ? Uint32Array.from(house.indices) : null, openings: holes, ...(road && { streetVertices: road.vertices, streetIndices: Uint32Array.from(road.indices) }) });
      }
      const add = (id: string, s: { ground: { vertices: Float32Array; indices: Uint32Array }; walls: { vertices: Float32Array; indices: Uint32Array }; boxes: Parameters<Physics['addObjects']>[2]; posts?: Parameters<Physics['addObjects']>[1] }): void => {
        p.openTile(id);
        p.addMesh(id, { ...s.ground, kind: 'kerb' });
        p.addMesh(id, { ...s.walls, kind: 'building' });
        p.addObjects(id, s.posts ?? [], s.boxes);
      };
      for (const q of WAYS.filter((o) => o.station === w.station)) {
        const s = solidWay(q);
        add(`way ${q.name}`, s);
        if (q.parts.some((o) => o.u)) raised.add(s.ground, q.name);
      }
      for (const q of STATIONS.find((s) => s.name === w.station)!.platforms) {
        const s = solids(q);
        add(q.id, s);
        raised.add(s.ground, q.id);
      }
      p.step();
      const standAt = (x: number, z: number, from = Infinity): number | null => {
        const g = field.groundAt(x, z);
        if (g === null) return null;
        const hole = open.has(x, z);
        const top = raised.topAt(x, z, from + 2);
        const low = hole || from + 2 < g ? open.floors.topAt(x, z, from + 2) : null;
        return low !== null ? (hole ? Math.max(low, top ?? low) : low) : Math.max(g, top ?? g);
      };
      for (const route of w.routes) {
        const { from, to } = route;
        // from a bridge: the other way round, because the test knows no decks to start on
        const down = w.parts.some((q) => q.u) && route.line.length > 0 && w.clear.length > 0;
        const line = down ? route.line.flatMap((_, i, l) => (i % 2 ? [] : [l[l.length - 2 - i]!, l[l.length - 1 - i]!])) : route.line;
        const at = (i: number): { x: number; z: number } => ({ x: line[i * 2]!, z: line[i * 2 + 1]! });
        // the street lies under the bridge: he starts on the ground, not on what is above it
        let most = down ? Infinity : field.groundAt(at(0).x, at(0).z)! - 1.5;
        const me = new Walker(p, (x, z, from) => standAt(x, z, Math.min(from ?? Infinity, most)), () => field.bounds, at(0).x, at(0).z, 0);
        most = Infinity;
        const label = `${w.station}: ${from} to ${to}`;
        for (let i = 1; i < line.length / 2; i++) {
          let left = Math.hypot(at(i).x - me.curr.x, at(i).z - me.curr.z);
          const most = left * 80 + 180;
          for (let k = 0; k < most && left > 0.4; k++) {
            const [dx, dz] = [at(i).x - me.curr.x, at(i).z - me.curr.z];
            left = Math.hypot(dx, dz);
            me.fixedUpdate({ x: dx / left, z: dz / left, run: false, jump: false }, 1 / 60);
            p.step();
          }
        if (left > 0.41) {
            trouble.push(`${label}: stuck before point ${i} at ${me.curr.x.toFixed(1)}, ${me.curr.y.toFixed(2)}, ${me.curr.z.toFixed(1)}`);
            break;
          }
        }
        const platform = down ? [Math.max(...w.parts.flatMap((q) => q.f))] : STATIONS.find((s) => s.name === w.station)!.platforms.filter((q) => q.tracks === to).map((q) => q.y[0]!);
        if (Math.min(...platform.map((y) => Math.abs(y - me.curr.y))) > 0.6) trouble.push(`${label}: ends at a height of ${me.curr.y.toFixed(2)}`);
        me.setEnabled(false);
      }
      p.free();
    }
    expect(trouble).toEqual([]);
  }, 300_000);
});
