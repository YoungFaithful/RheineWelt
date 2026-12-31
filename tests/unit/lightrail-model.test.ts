// The car of the U lines from its file: within its budget, under the roof of the tubes, the right way round in the train.
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { beforeAll, expect, it, vi } from 'vitest';
import type { PartId } from '../../src/traffic/stock/parts';

vi.stubGlobal('location', { search: '?on=tramModels,railBodies' });
const { PAIR } = await import('../../src/traffic/rails/train');
const { LENGTH, part } = await import('../../src/traffic/stock/parts');
const { StockView, facePlate } = await import('../../src/traffic/stock/view');
const { BUTTON, DOORS, LEAF, doorAt, doorsOf, stepDoors } = await import('../../src/traffic/stock/tram-doors');
const { armsShape, doorShape, foldShape, seatsBehind, takeTrams, tramShape } = await import('../../src/traffic/stock/tram-models');

const HALVES = ['u_front', 'u_rear'] as const;
const MOST = { near: 26000, mid: 8000, far: 2000 };
const LEVELS = ['near', 'mid', 'far'] as const;
const box = (g: THREE.BufferGeometry): THREE.Box3 => new THREE.Box3().setFromBufferAttribute(g.getAttribute('position') as THREE.BufferAttribute);
const EYE = new THREE.Vector3(10, 1.7, 0);

beforeAll(async () => {
  const bytes = readFileSync('public/models/vehicles/lightrail.glb');
  const file = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) as ArrayBuffer, '');
  takeTrams(file.scene, (file.asset.extras as { seats: Parameters<typeof takeTrams>[1] }).seats);
});

it('keeps to its budget, to the edge of the platforms and under the roof of the tubes', () => {
  for (const id of HALVES) for (const level of LEVELS) {
    const shape = tramShape(id, level);
    const n = Object.values(shape).reduce((sum, g) => sum + (g.index?.count ?? g.getAttribute('position').count) / 3, 0);
    expect(n, `${id} ${level}`).toBeLessThan(MOST[level]);
    expect([shape.paint!, shape.glass!].map((g) => g.getAttribute('color').itemSize)).toEqual([4, 4]);
    expect(shape.lamp!.getAttribute('color').itemSize).toBe(3);
    expect(box(shape.paint!).max.y).toBeLessThan(4.4);
    const p = shape.paint!.getAttribute('position');
    for (let i = 0; i < p.count; i++) if (p.getY(i) < 1) expect(Math.abs(p.getX(i))).toBeLessThan(1.42);
    if (id === 'u_front') expect(box(armsShape(id, level)!.paint!).max.y).toBeLessThan(4.4);
  }
  expect(foldShape('u_front', 'near')?.paint).toBeTruthy();
  expect(armsShape('u_rear', 'near')).toBeUndefined();
});

it('seats people inside the walls and has its number on the bumper', () => {
  for (const id of HALVES) {
    const seats = seatsBehind(part(id), EYE)!;
    expect(seats.length).toBeGreaterThan(10);
    for (const s of seats) expect(Math.abs(s.x) < 1.15 && Math.abs(s.z) < LENGTH[id] / 2, id).toBe(true);
    expect(seats.filter((s) => s.driver)).toHaveLength(1);
  }
  for (const level of ['near', 'mid'] as const) {
    const z = box(facePlate(tramShape('u_front', level).paint!, 14, { x: 0, y: 1.04, width: 0.476, height: 0.14, ink: new THREE.Color() })!).min.z;
    expect(z).toBeLessThan(-6.8);
    expect(z).toBeGreaterThan(-7.2);
  }
});

it('stands in the train with a cab at both ends of each car', () => {
  const view = new StockView(new THREE.Scene());
  const camera = new THREE.PerspectiveCamera(75, 1.6, 0.1, 2000);
  camera.position.set(45, 3, 0);
  camera.lookAt(0, 1, 0);
  let z = -28 + 7;
  const parts = PAIR.bodies.map((b) => { const p = Object.assign(part(b.id as PartId, b.back), { z }); z += 14; return p; });
  view.update([{ id: 1, parts, braking: false, display: 'U78 Hbf' }], camera);
  const [at, m] = [[] as number[], new THREE.Matrix4()];
  const lamps = new Set(HALVES.flatMap((id) => LEVELS.map((level) => tramShape(id, level).lamp!)));
  for (const mesh of view.group.children as THREE.InstancedMesh[]) if (lamps.has(mesh.geometry)) for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, m);
    at.push(box(mesh.geometry).getCenter(new THREE.Vector3()).applyMatrix4(m).z);
  }
  expect(at.map((v) => Math.round(v)).sort((p, q) => p - q)).toEqual([-28, 0, 0, 28].map((v) => expect.toSatisfy((w: number) => Math.abs(w - v) < 1.1)));
});

it('opens the door whose button is pressed, on the side of the platform only, and shuts it before it leaves', () => {
  const p = Object.assign(part('u_rear', true), { x: 100, z: 50, heading: 0.6 });
  const train = { parts: [p], v: 0, staying: 14 };
  // two metres beside the middle of the car, on the right as it travels
  const beside = (side: number, along: number, out = 2.2) => ({ x: 100 + Math.cos(0.6) * out * side - Math.sin(0.6) * along, y: 0, z: 50 - Math.sin(0.6) * out * side - Math.cos(0.6) * along });
  stepDoors(train, 0.03, 'right');
  // the rear half is drawn turned round: its first door lies behind the middle as it travels
  const near = beside(1, DOORS[0]);
  expect(doorAt(train, beside(-1, DOORS[0]))).toBeNull();
  expect(doorAt(train, beside(1, DOORS[0], 4))).toBeNull();
  const at = doorAt(train, near)!;
  expect(at.door).toMatchObject({ side: -1, at: DOORS[0], open: 0 });
  expect(doorsOf(p).filter((d) => d.light === 'free')).toHaveLength(2);
  at.press();
  for (let i = 0; i < 60; i++) stepDoors(train, 0.03, 'right');
  expect(doorsOf(p).filter((d) => d.open === 1)).toHaveLength(1);
  expect(doorsOf(p).filter((d) => d.light === 'open')).toHaveLength(1);
  train.staying = 1.7;
  for (let i = 0; i < 50; i++) stepDoors(train, 0.03, 'right');
  expect(doorsOf(p).every((d) => d.open === 0 && d.light === 'locked')).toBe(true);
  expect(doorAt(train, near)).toBeNull();
});

it('has leaves that close the opening, turn inwards, and a ring at the button', () => {
  for (const [piece, way] of [['wing_a', -1], ['wing_b', 1]] as const) {
    const b = box(doorShape(piece)!.paint!);
    expect(Math.min(Math.abs(b.min.z), Math.abs(b.max.z))).toBeLessThan(0.001);
    expect(b.max.z - b.min.z).toBeGreaterThan(LEAF.from - 0.01);
    const open = b.clone().applyMatrix4(new THREE.Matrix4().makeRotationY(way * LEAF.wide));
    expect(open.min.x).toBeLessThan(-0.55);
    expect(open.max.x).toBeLessThan(0.2);
  }
  const r = box(doorShape('ring')!.lamp!);
  expect(Math.abs((r.min.y + r.max.y) / 2 - 1.56)).toBeLessThan(0.01);
  expect(Math.abs(r.max.x - BUTTON.out)).toBeLessThan(0.04);
});
