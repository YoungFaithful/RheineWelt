import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { KerbLine } from '../../src/core/types';
import { reasonGround } from '../../src/world/ground-reason';
import { townOf } from '../../src/world/town';
import { treePits } from '../../src/world/tree-pits';

const box = (x0: number, z0: number, x1: number, z1: number): number[] => [x0, z0, x1, z0, x1, z1, x0, z1];
/** Shops to both sides of a street without cars, a yard behind them, a market at its end. */
const map = {
  roads: [{ line: [0, 0, 80, 0], class: 'pedestrian', surface: 'paving_stones' }, { line: [-6, -40, -6, 40], class: 'residential', width: 6 }],
  areas: [{ kind: 'square', rings: [box(60, -20, 100, 20)] }],
  buildings: [{ ring: box(5, 8, 55, 18) }, { ring: box(5, -18, 55, -8) }],
  pois: [{ type: 'marketplace', x: 80, z: 0 }],
};

describe('the pedestrian zone', () => {
  const town = townOf(map)!;
  it('goes from wall to wall, not behind the houses nor over the next street', () => {
    for (const [x, z] of [[20, 0], [20, 7.4], [20, -7.4], [50, 5]] as const) expect(town(x, z), `${x} ${z}`).toBe(true);
    for (const [x, z] of [[20, 10], [30, 19], [-6, 0], [-11, 0]] as const) expect(town(x, z), `${x} ${z}`).toBe(false);
  });
  it('leaves the market alone, and is nowhere without such a street', () => {
    expect(town(70, 0)).toBe(false);
    expect(townOf({ ...map, pois: [] })!(70, 0), 'a square without a market').toBe(true);
    expect(townOf({ ...map, roads: map.roads.slice(1) })).toBeNull();
    expect(townOf({ ...map, roads: [{ line: [0, 0, 80, 0], class: 'pedestrian', surface: 'compacted' }] })).toBeNull();
  });
  it('is paved where the photo shows lawn', () => {
    const n = 200;
    const r = reasonGround(new Uint8Array(n * n).fill(4), n, 0.5, [], { streets: null, ...map, x0: 0, z0: -50 });
    expect(r.picture[Math.floor(56 / 0.5) * n + 40]).toBe(2);
    expect(r.picture[Math.floor(75 / 0.5) * n + 40]).toBe(4);
  });
});

describe('pits of trees', () => {
  const plane = (kind: string, x0: number, x1: number, z0: number, z1: number): { kind: string; geometry: THREE.BufferGeometry } => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([x0, 0.1, z0, x1, 0.1, z0, x1, 0.1, z1, x0, 0.1, z1], 3));
    geometry.setIndex([0, 2, 1, 0, 3, 2]);
    return { kind, geometry };
  };
  const surfaces = [plane('road_asphalt', 0, 40, -6, 0), plane('pave_slabs', 0, 40, 0, 4), plane('verge_grass', 0, 40, 4, 8)];
  const kerbs = [{ line: [0, 0, 40, 0], behind: 'pavement' } as KerbLine];
  const tree = (x: number, z: number) => ({ x, z, h: 12, r: 4 });
  const pits = (trees: ReturnType<typeof tree>[], more = {}) => treePits({ surfaces, trees, kerbs, roads: [{ line: [0, -3, 40, -3] }], heightAt: () => 0, ...more });
  it('are made in slabs and asphalt, not in grass', () => {
    expect(pits([tree(5, 2), tree(15, -1.5), tree(25, 6)]).made.map((p) => p.kind)).toEqual(['pit', 'bed']);
    expect(pits([tree(5, 2)], { town: () => true }).made.map((p) => p.kind)).toEqual(['grate']);
    expect(pits([tree(25, 6)], { yard: () => true }).made).toHaveLength(1);
    expect(pits([tree(5, 2), tree(15, -1.5)], { onlyBeds: true }).made.map((p) => p.kind)).toEqual(['bed']);
  });
  it('keep off the kerb and lie flat, facing up', () => {
    const { surfaces: made } = pits([tree(5, 1)]);
    for (const { kind, geometry: g } of made) {
      const P = g.getAttribute('position');
      for (let k = 0; k < P.count; k++) {
        expect(P.getZ(k), kind).toBeGreaterThan(0.16);
        expect(P.getY(k), kind).toBeCloseTo(0.12, 1);
      }
      const [a, b, c] = [0, 1, 2].map((i) => new THREE.Vector3().fromBufferAttribute(P, g.index!.getX(i))) as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
      expect(b.sub(a).cross(c.sub(a)).y).toBeGreaterThan(0);
    }
  });
});
