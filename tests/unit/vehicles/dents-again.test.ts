// The bent shape of a part is kept and filled again: a second blow must leave the same car as if it had come alone.
import * as THREE from 'three';
import { expect, it } from 'vitest';
import { Dents } from '../../../src/crash/dents';
import { rallyAwdView } from '../../../src/vehicles/models/cars-2005';

const shapes = (body: THREE.Object3D): number[][] => {
  const all: number[][] = [];
  body.traverse((o) => {
    const g = (o as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
    if (g) for (const k of ['position', 'normal', 'color']) all.push(Array.from(g.getAttribute(k)?.array ?? []));
  });
  return all;
};
const blow = (x: number, z: number, nx: number, nz: number, deep: number) => ({ front: 30, rear: 0, left: 0, right: 0, bent: { front: 0, rear: 0, left: 0, right: 0 }, marks: [{ x, z, nx, nz, deep, wide: 0.5 }] }) as never;

it('a second blow gives the same shape as on a whole car, and a repair the first one', () => {
  const [one, two, whole] = [rallyAwdView(), rallyAwdView(), rallyAwdView()];
  const [a, b] = [new Dents(), new Dents()];
  a.show(one.body, blow(-0.5, -2.2, 0, 1, 0.2));
  a.show(one.body, blow(0.9, 0.3, -1, 0, 0.1));
  a.show(one.body, blow(0.4, 2.2, 0, -1, 0.12));
  b.show(two.body, blow(0.4, 2.2, 0, -1, 0.12));
  expect(shapes(one.body)).toEqual(shapes(two.body));
  expect(shapes(one.body)).not.toEqual(shapes(whole.body));
  a.show(one.body, null);
  expect(shapes(one.body)).toEqual(shapes(whole.body));
});

it('the inside follows in the next pictures, and a repair takes all of it back', () => {
  const { body } = rallyAwdView();
  const cabin = new THREE.Group();
  cabin.name = 'cabin';
  const cloth = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.4, 3.6, 4, 2, 12).translate(0, 0.6, 0), new THREE.MeshStandardMaterial());
  const lid = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1).translate(0, 0.7, 0), new THREE.MeshStandardMaterial());
  cabin.add(cloth, lid);
  body.add(cabin);
  const [was, small] = [cloth.geometry, lid.geometry];
  const dents = new Dents();
  dents.show(body, blow(0, -2.2, 0, 1, 0.25));
  expect(cloth.geometry).toBe(was);
  for (let i = 0; i < 3; i++) dents.update();
  expect(cloth.geometry).not.toBe(was);
  expect(lid.geometry, 'out of reach').toBe(small);
  dents.show(body, blow(0.3, -2.2, 0, 1, 0.3));
  expect(cloth.geometry, 'stays bent till its turn').not.toBe(was);
  dents.show(body, null);
  dents.update();
  expect(cloth.geometry).toBe(was);
});

it('getting ready for the first blow changes nothing that is seen, nor the blow; and notices a changed car', () => {
  const [ready, other] = [rallyAwdView(), rallyAwdView()];
  const before = shapes(ready.body);
  const [a, b] = [new Dents(), new Dents()];
  for (let i = 0; i < 120; i++) {
    a.prepare(ready.body);
    a.show(ready.body, null);
    if (i % 10 === 0) expect(shapes(ready.body)).toEqual(before);
  }
  const hit = blow(0.4, 2.2, 0, -1, 0.12);
  a.show(ready.body, hit);
  b.show(other.body, hit);
  expect(shapes(ready.body)).toEqual(shapes(other.body));

  // a part is swapped after the car was read
  const { body } = rallyAwdView();
  const c = new Dents();
  for (let i = 0; i < 120; i++) c.prepare(body);
  let mesh: THREE.Mesh | undefined;
  body.traverse((o) => (mesh ??= (o as THREE.Mesh).isMesh ? (o as THREE.Mesh) : undefined));
  const swapped = (mesh!.geometry = mesh!.geometry.clone().translate(0, 0.01, 0));
  c.show(body, hit);
  c.show(body, null);
  expect(mesh!.geometry).toBe(swapped);
});
