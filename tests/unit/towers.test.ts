// Tall things stay solid for whoever flies over squares without solids.
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import type { TileData } from '../../src/core/types';
import { G_BUILDING, Physics, initPhysics } from '../../src/player/physics';
import { TOWER, Towers, towersOf } from '../../src/world/tiles/towers';

const house = (x: number, z: number, h: number) => ({ fn: '31001_2000', h, ring: [x, z, x + 20, z, x + 20, z + 20, x, z + 20] });
const tile = { buildings: [house(0, 0, 100), house(200, 0, TOWER - 1), house(400, 10, 196)] } as unknown as TileData;
// a landmark: a post 240 m high at (410, 20), in a frame of its own
const far = new THREE.Group();
far.position.set(410, 0, 20);
far.add(new THREE.Mesh(new THREE.BoxGeometry(10, 240, 10).translate(0, 160, 0), new THREE.MeshBasicMaterial()));

describe('towers', () => {
  beforeAll(initPhysics);
  it('knows what is tall: landmarks as they look from afar, houses by their outline', () => {
    expect(towersOf([tile], [{ name: 'post', x: 410, z: 20, far }], () => 40).map((t) => t.id)).toEqual(['tower post', 'tower 1']);
  });
  it('are there for who flies, and make room for the real walls', () => {
    const physics = new Physics();
    const sink = { openTile: (id: string) => physics.openTile(id), addMesh: physics.addMesh.bind(physics), detachTile: (id: string) => { const l = physics.detachTile(id); return (n: number) => (physics.discard(l, n), l.length > 0); } };
    const towers = new Towers(towersOf([tile], [{ name: 'post', x: 410, z: 20, far }], () => 40), sink);
    const hit = (y: number, z: number): number | null => { physics.step(); return physics.castRay(-100, y, z, 1, 0, 0, 1000, G_BUILDING); };
    towers.update(false, 0, 0, () => false);
    expect(hit(135, 10)).toBeNull();
    towers.update(true, 0, 0, () => false);
    expect(hit(135, 10)).toBeCloseTo(100, 0); // the house, 5 m below its roof
    expect(hit(270, 20)).toBeCloseTo(505, 0); // the landmark, far over the 196 m of the map data
    expect(hit(300, 20)).toBeNull();
    towers.update(true, 0, 0, (x) => x < 100); // the square of the house has its own solids now
    expect(towers.names()).toEqual(['tower post']);
    towers.update(true, 0, 5000, () => false);
    expect(towers.names()).toEqual([]);
  });
});
