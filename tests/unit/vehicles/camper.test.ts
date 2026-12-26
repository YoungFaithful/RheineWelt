// The camping estate: when its roof tent goes up, when it shuts, what of it is solid, and that it stays above the roof.
import * as THREE from 'three';
import { beforeAll, expect, it } from 'vitest';
import campers from '../../../regions/de-0211-duesseldorf/content/camp/campers.json';
import { setSwitch } from '../../../src/core/switches';
import { initPhysics } from '../../../src/player/physics';
import { TENT, roofTent } from '../../../src/vehicles/camper/shape';
import { CAMPER, popTent, stepTent, tentUp } from '../../../src/vehicles/camper/state';

setSwitch('camperTent', true); // before the list of kinds is made
const { Ground, push } = await import('./ground');
const { KINDS, kindOf } = await import('../../../src/vehicles/kinds');
const { VEHICLE_CODES } = await import('../../../src/cheats/vehicles');
beforeAll(initPhysics);

it('is a second kind beside the estate, with a word of its own', () => {
  expect(kindOf(CAMPER).id).toBe(CAMPER);
  expect(kindOf('estate').id).toBe('estate');
  expect(kindOf('car_player').id).toBe('estate');
  expect(Object.keys(VEHICLE_CODES).sort()).toEqual([...KINDS.keys()].sort());
  const combos = Object.values(VEHICLE_CODES).map((v) => v.pad.join());
  expect(new Set(combos).size).toBe(combos.length);
});

it('goes up in two seconds while the car stands, and shuts by itself when it moves', () => {
  const g = new Ground();
  const c = g.make(CAMPER);
  const run = (s: number): number => {
    let k = 0;
    for (let i = 0; i < s * 60; i++) k = stepTent(c, 1 / 60);
    return k;
  };
  push(c, 20);
  expect(popTent(c, true)).toBe('moving');
  g.run(c, 4, { handbrake: true });
  expect(popTent(c, true)).toBeNull();
  expect(run(1)).toBeCloseTo(0.5, 1);
  expect(run(1.1)).toBe(1);
  expect(c.body.mass()).toBeCloseTo(1265, 0);
  g.run(c, 3, { handbrake: true });
  expect(c.speed(), 'it stands as calmly as before').toBeLessThan(0.1);
  // put down from a little above, as when a camp is made: no driving off
  c.body.setTranslation({ ...c.position(), y: c.position().y + 0.4 }, true);
  for (let i = 0; i < 120; i++) {
    g.run(c, 1 / 60, { handbrake: true });
    stepTent(c, 1 / 60);
  }
  expect(tentUp(c)).toBe(true);
  push(c, 15);
  expect(run(0.95)).toBe(0);
  expect(tentUp(c)).toBe(false);
});

it('not under a bridge; the shut box is solid as high as it is drawn', () => {
  const under = (h: number): boolean => {
    const g = new Ground();
    g.block(0, h + 1, 0, 8, 1, 3);
    const c = g.make(CAMPER, 0, 20);
    g.run(c, 14, { throttle: 0.4 }, () => c.position().z < -12);
    return c.position().z < -8;
  };
  expect([under(TENT.closed - 0.06), under(TENT.closed + 0.1)]).toEqual([false, true]);
  const g = new Ground();
  g.block(0, 3.5, 0, 8, 1, 8);
  expect(popTent(g.make(CAMPER), true)).toBe('low');
});

it('shut it is a flat box above the roof, open its rear stands 1.4 m high and the ladder reaches the ground', () => {
  const tent = roofTent();
  const box = (): THREE.Box3 => {
    tent.group.updateMatrixWorld(true);
    const b = new THREE.Box3();
    tent.group.traverseVisible((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) b.union(new THREE.Box3().setFromBufferAttribute(m.geometry.getAttribute('position') as THREE.BufferAttribute).applyMatrix4(m.matrixWorld));
    });
    return b;
  };
  for (let i = 0; i < 20; i++) tent.set(0, 'black');
  let b = box();
  expect(b.max.y).toBeCloseTo(TENT.closed, 1);
  expect(b.min.y, 'only the feet of the bars reach the roof').toBeGreaterThan(1.4);
  expect([b.max.z - b.min.z, b.max.x - b.min.x].map((v) => Math.round(v * 10) / 10)).toEqual([2.1, 1.3]);
  tent.set(1, 'brown');
  b = box();
  expect(b.max.y).toBeGreaterThan(2.9);
  expect(b.min.y).toBeGreaterThan(-0.06);
  expect(b.min.y).toBeLessThan(0.05);
  const shapes = new Set<THREE.BufferGeometry>();
  tent.group.traverse((o) => void ((o as THREE.Mesh).isMesh && shapes.add((o as THREE.Mesh).geometry)));
  tent.set(0.4, 'black');
  tent.group.traverse((o) => void ((o as THREE.Mesh).isMesh && expect(shapes.has((o as THREE.Mesh).geometry), 'no new shapes').toBe(true)));
  expect(campers.lettering).toBe('YURTE');
});
