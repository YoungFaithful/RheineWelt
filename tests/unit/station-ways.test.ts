// The ways into the stations: the ground is really open, and one can walk from the street to every platform.
import { existsSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Physics, initPhysics } from '../../src/player/physics';
import { sampleTile, type HeightTile } from '../../src/world/heightgrid';
import { cutGeometry, inside, openTerrain, type Outline } from '../../src/world/openings';
import { buildGroundGeometry } from '../../src/world/ground';
import { wayFloor } from '../../src/world/stations/benrath/way';
import { buildWay } from '../../src/world/stations/build-ways';
import { facesOf, solidWay, TODAY, WAYS } from '../../src/world/stations/ways';
import { rng } from './helpers';
import { walkWays, WORLD } from './walk-ways';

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
    expect(walkWays()).toEqual([]);
  }, 300_000);
});

describe('the faces of a way', () => {
  it('are worked out once and stay as they were, whoever used them', () => {
    for (const way of new Set([...WAYS, ...TODAY])) {
      const faces = facesOf(way);
      for (let twice = 0; twice < 2; twice++) {
        buildWay(way);
        solidWay(way);
        wayFloor(way);
      }
      expect(facesOf(way), way.name).toBe(faces);
      expect(faces, way.name).toEqual(facesOf(structuredClone(way)));
    }
  });
});
