// Shapes that keep no copy in memory: what the game still asks of them stays the same.
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setSwitch } from '../../src/core/switches';
import { wallAlong } from '../../src/game/facade';
import { isReadable, onlyOnCard } from '../../src/world/on-card';
import { standIns } from '../../src/world/stand-ins';

const wall = (z: number): THREE.Mesh => {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(4, 4).translate(0, 0, z), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  m.geometry.computeBoundingBox();
  m.geometry.computeBoundingSphere();
  return m;
};
const buffers = (m: THREE.Mesh): THREE.BufferAttribute[] => [m.geometry.index!, ...(Object.values(m.geometry.attributes) as THREE.BufferAttribute[])];
/** As three.js does when a buffer is on the graphics card. */
const upload = (m: THREE.Mesh): void => buffers(m).forEach((a) => a.onUploadCallback());

beforeEach(() => setSwitch('shapesOnCard', true));
afterEach(() => setSwitch('shapesOnCard', false));

describe('shapes only on the card', () => {
  it('keeps the numbers until the upload, then their kind, count and bounds', () => {
    const m = onlyOnCard(wall(-5));
    expect(isReadable(m.geometry)).toBe(true);
    const was = buffers(m).map((a) => [a.count, a.itemSize, a.array.constructor, a.version] as const);
    const sphere = m.geometry.boundingSphere!.clone();
    upload(m);
    expect(buffers(m).map((a) => a.array.length)).toEqual([0, 0, 0, 0]);
    expect(buffers(m).map((a) => [a.count, a.itemSize, a.array.constructor, a.version])).toEqual(was);
    expect(m.geometry.boundingSphere!.equals(sphere)).toBe(true);
    expect(isReadable(m.geometry)).toBe(false);
  });

  it('leaves shapes alone when the switch is off', () => {
    setSwitch('shapesOnCard', false);
    const m = onlyOnCard(wall(-5));
    upload(m);
    expect(isReadable(m.geometry)).toBe(true);
  });

  it('wants the bounds first', () => {
    expect(() => onlyOnCard(new THREE.Mesh(new THREE.PlaneGeometry()))).toThrow(/measure/);
  });

  it('warms up the same shader as before', () => {
    const m = onlyOnCard(wall(-5));
    const kinds = (): string[] => standIns([m]).flatMap((o) => Object.entries((o as THREE.Mesh).geometry.attributes).map(([k, a]) => `${k} ${a.itemSize} ${a.array.constructor.name} ${a.normalized}`));
    const before = kinds();
    upload(m);
    expect(kinds()).toEqual(before);
  });

  it('a ray for a house wall passes it and finds the house behind', () => {
    const [scene, world] = [new THREE.Scene(), new THREE.Group()];
    world.name = 'world';
    const street = onlyOnCard(wall(-3));
    world.add(street, wall(-6));
    scene.add(world);
    upload(street);
    expect(wallAlong(scene, new THREE.Vector3(), new THREE.Vector3(0, 0, -1), 10)!.distance).toBeCloseTo(6);
  });
});
