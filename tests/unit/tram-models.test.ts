// The finer trams from the file: every body in three shapes, seats inside the walls, folds that close the gap in a curve.
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { beforeAll, expect, it } from 'vitest';
import { LENGTH, part, type Part, type PartId } from '../../src/traffic/stock/parts';
import { facePlate } from '../../src/traffic/stock/view';
import { foldShape, folds, seatsBehind, takeTrams, tramFile, tramLevel, tramShape, type TramLevel } from '../../src/traffic/stock/tram-models';

const BODIES: PartId[] = ['low_head', 'low_short', 'low_mid', 'low_long', 'low_tail', 'new_head', 'new_short', 'new_long', 'old_front', 'old_middle', 'old_rear'];
const put = (id: PartId, x = 0, z = 0, heading = 0): Part => Object.assign(part(id), { x, z, heading });
const LEVELS: TramLevel[] = ['near', 'mid', 'far'];
const MOST = { near: 14000, mid: 4800, far: 1200 };
const triangles = (id: PartId, level: TramLevel): number => Object.values(tramShape(id, level)).reduce((n, g) => n + (g.index?.count ?? g.getAttribute('position').count) / 3, 0);

beforeAll(async () => {
  const eye = new THREE.Vector3(0, 1.7, 10);
  expect(tramLevel(put('low_head'), eye)).toBeNull(); // no file yet: the shapes in code
  const bytes = readFileSync('public/models/vehicles/trams.glb');
  const file = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) as ArrayBuffer, '');
  takeTrams(file.scene, (file.asset.extras as { seats: Parameters<typeof takeTrams>[1] }).seats);
});

it('has every body in three shapes within its budget and its length', () => {
  for (const id of BODIES) for (const level of LEVELS) {
    const shape = tramShape(id, level);
    expect(shape.paint && shape.glass, `${id} ${level}`).toBeTruthy();
    expect(triangles(id, level), `${id} ${level}`).toBeLessThan(MOST[level]);
    shape.paint!.computeBoundingBox();
    const box = shape.paint!.boundingBox!;
    expect(box.max.z - box.min.z).toBeLessThan(LENGTH[id] + 3.2); // the bogies of the old car reach under its neighbour
    // the shader programs of the car paint want four numbers a colour, the plain ones three
    expect([shape.paint!, shape.glass!].map((g) => g.getAttribute('color').itemSize)).toEqual([4, 4]);
    if (shape.room) expect(shape.room.getAttribute('color').itemSize).toBe(3);
  }
});

it('ends the later car in a body of its own', () => {
  const rear = Object.assign(part('new_head', true), { x: 0, z: 0 });
  expect([tramFile(rear), tramFile(put('new_head')), tramFile(put('low_tail'))]).toEqual(['new_tail', 'new_head', 'low_tail']);
  expect(tramShape('new_tail', 'near').paint).toBeTruthy();
});

it('picks the shape by distance and leaves the body one sits in to the plain shapes', () => {
  const p = put('low_long', 100, 50, 0.4);
  const from = (d: number) => tramLevel(p, new THREE.Vector3(100 + d, 1.7, 50));
  expect([0, 10, 50, 120].map(from)).toEqual([null, 'near', 'mid', 'far']);
  expect(tramLevel(put('coach'), new THREE.Vector3(10, 0, 0))).toBeNull();
});

it('seats people inside the walls, one driver in a front body', () => {
  for (const id of BODIES) {
    const seats = seatsBehind(put(id), new THREE.Vector3(10, 1.7, 0))!;
    for (const s of seats) expect(Math.abs(s.x) < 1.15 && Math.abs(s.z) < LENGTH[id] / 2, id).toBe(true);
    expect(seats.filter((s) => s.driver).length, id).toBeLessThanOrEqual(1);
  }
  expect(seatsBehind(put('low_head'), new THREE.Vector3(10, 1.7, 0))!.some((s) => s.driver)).toBe(true);
});

it('has a place for the fleet number on the face of every first body', () => {
  for (const id of ['low_head', 'new_head', 'old_front'] as const) for (const level of ['near', 'mid'] as const) {
    const plate = facePlate(tramShape(id, level).paint!, LENGTH[id])!;
    plate.computeBoundingBox();
    const { min, max } = plate.boundingBox!;
    console.log(id, level, min.z.toFixed(3), LENGTH[id] / 2);
    expect(max.z - min.z).toBeLessThan(0.001);
    expect(Math.abs(min.z + LENGTH[id] / 2), `${id} ${level}`).toBeLessThan(0.5);
  }
});

it('spreads the folds between two bodies that stand at an angle', () => {
  const [l, s] = [LENGTH.low_mid / 2, LENGTH.low_short / 2];
  const rear = put('low_short', Math.sin(0.3) * s, l + Math.cos(0.3) * s, 0.3);
  const at: THREE.Matrix4[] = [];
  folds(put('low_mid'), rear, 'near', (m) => at.push(m.clone()));
  expect(at).toHaveLength(6);
  const turn = at.map((m) => new THREE.Euler().setFromRotationMatrix(m, 'YXZ').y);
  for (let i = 1; i < 6; i++) expect(turn[i]).toBeGreaterThan(turn[i - 1]!);
  for (const m of at) expect(Math.abs(new THREE.Vector3().setFromMatrixPosition(m).z - l)).toBeLessThan(0.3);
  expect(foldShape('low_mid', 'near')?.paint).toBeTruthy();
});
