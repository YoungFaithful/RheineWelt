// What the game builds in code instead of loading it: stands, bottles, stand-in figures, the paint shop
// and the police. Counts, places and sizes only; how it looks is for eyes.
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Models } from '../../src/core/models';
import { makeCarPlaceholder, makePersonPlaceholder } from '../../src/core/placeholders';
import type { Place } from '../../src/core/types';
import { Beacon } from '../../src/game/beacon';
import type { Unit } from '../../src/game/blaulicht/crew';
import { PaintShopView } from '../../src/game/blaulicht/paintshop';
import { PoliceView } from '../../src/game/blaulicht/view';
import { PickupField, PickupView } from '../../src/game/pickups';
import { buildStands } from '../../src/game/stands';

const letters: string[] = [];
beforeAll(() => {
  // a page whose canvas only notes the words
  const g = new Proxy({}, { get: (_t, k) => (k === 'fillText' ? (text: string) => letters.push(text) : () => ({ addColorStop: () => {} })), set: () => true });
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => g }) });
});
afterAll(() => void vi.unstubAllGlobals());

const flat = () => 0;
const meshes = (o: THREE.Object3D): THREE.Mesh[] => {
  const out: THREE.Mesh[] = [];
  o.traverse((m) => void ((m as THREE.Mesh).isMesh && out.push(m as THREE.Mesh)));
  return out;
};
const size = (o: THREE.Object3D): number[] => new THREE.Box3().setFromObject(o).getSize(new THREE.Vector3()).toArray().map((v) => Math.round(v * 10) / 10);
const place = (id: string, prop: Place['prop'], x: number, z: number): Place => ({ id, name: id, label: [0, 0], spawn: [0, 0], facing: 0, prop, x, z, heading: 0 });

describe('made in code', () => {
  it('a kiosk stands free and is solid, a bakery hangs on the wall behind it, and without a wall there is none', () => {
    const scene = new THREE.Scene();
    const world = Object.assign(new THREE.Group(), { name: 'world' });
    const wall = new THREE.Mesh(new THREE.BoxGeometry(30, 10, 1));
    wall.position.set(40, 0, 43);
    scene.add(world.add(wall));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const solid = buildStands(scene, [place('k', 'kiosk', 5, 6), place('b', 'bakery', 40, 40), place('far', 'bakery', -90, 40)], flat);
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
    expect(solid).toHaveLength(1);
    expect(solid[0]).toMatchObject({ x: 5, hx: 1.4, hz: 1 });
    expect([...new Set(letters)]).toEqual(['Büdchen am Park', 'Backstube Morgenrot']);
    const [kiosk, bakery] = ['place k', 'place b'].map((n) => scene.getObjectByName(n)!);
    expect([meshes(kiosk!).length, meshes(bakery!).length]).toEqual([42, 32]);
    expect(bakery!.position.z).toBeCloseTo(42.48);
    expect(size(kiosk!)[0]).toBe(3.3);
  });

  it('bottles show only where a spot is filled and near', () => {
    const scene = new THREE.Scene();
    const field = new PickupField({ id: 'p', item: 'i', spots: [[51.16, 6.87], [51.161, 6.87], [51.2, 6.87]], maxActive: 3, refillSeconds: 1, refillDistance: 1 });
    const view = new PickupView(scene, field, flat);
    view.update(0.1, field.spots[0]!);
    expect(scene.children.map((b) => b.visible)).toEqual([true, false, false]);
    expect(field.inReach(field.spots[2]!)).toBe(2);
    expect(field.inReach({ x: 1e6, z: 0 })).toBeNull();
    field.take(0);
    view.update(0.1, field.spots[0]!);
    expect(scene.children[0]!.visible).toBe(false);
    expect(size(scene.children[1]!)[1]).toBe(0.3);
  });

  it('the goal is a ring on the ground, or a gate across a motorway', () => {
    const scene = new THREE.Scene();
    const beacon = new Beacon(scene, flat, 0xffffff, true);
    beacon.set({ x: 0, y: 0, z: 0 }, 5, true);
    beacon.update(0.1, { x: 50, y: 0, z: 0 });
    expect(size(scene.children[1]!)).toEqual([10, 0, 10]);
    beacon.set({ x: 0, y: 0, z: 0 }, 9, false, { ux: 0, uz: 1 });
    expect(size(scene.children[1]!)).toEqual([18, 8, 1.2]);
    expect(scene.children.map((o) => o.visible)).toEqual([true, true, false]);
  });

  it('stand-ins: a person of 1.75 m, a car with four wheels', () => {
    expect(size(makePersonPlaceholder('#fff'))[1]).toBeCloseTo(1.7);
    const car = makeCarPlaceholder('#fff');
    expect([car.wheels.length, meshes(car.body).length, meshes(car.group).length]).toEqual([4, 7, 11]);
  });

  it('a vehicle file gives the Player four wheels to place, with or without wheels of its own, and lamps of its own', async () => {
    const models = new Models();
    const names = ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr'] as const;
    const file = (wheels: boolean) => {
      const scene = new THREE.Group();
      const add = (name: string, m: THREE.Material) => scene.add(Object.assign(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), m), { name }));
      const lamp = new THREE.MeshStandardMaterial();
      lamp.userData = { night: 'brake', nightIntensity: 3 };
      add('lamp', lamp);
      add('contact_shadow', new THREE.MeshBasicMaterial());
      if (wheels) for (const n of names) add(n, new THREE.MeshStandardMaterial());
      return { scene };
    };
    const files: Record<string, unknown> = { with: file(true), without: file(false) };
    Object.assign(models, { file: async (p: string) => files[p] ?? null, manifest: { people: {}, props: {}, vehicles: { a: { file: 'with', wheels: names }, b: { file: 'without', wheels: names }, c: { file: 'gone' } } } });
    const [a, b, c] = ['a', 'b', 'c'].map((id) => models.vehicle(id, '#fff', 0.3));
    a!.setLamp('brake', 0.5);
    await new Promise((r) => setTimeout(r, 0));
    expect([a, b, c].map((v) => [v!.fromFile, v!.wheels.length, meshes(v!.wheels[0]!).length])).toEqual([[true, 4, 1], [true, 4, 0], [false, 4, 1]]);
    const glow = (v: typeof a) => (v!.body.getObjectByName('lamp') as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>).material.emissiveIntensity;
    expect([glow(a), glow(b)]).toEqual([1.5, 0]);
  });

  it('the paint shop has a front and a room, and shows one of them', () => {
    const scene = new THREE.Scene();
    const shop = new PaintShopView(scene, place('l', undefined, 8, 9), 2);
    expect(scene.children.map((o) => o.visible)).toEqual([true, false]);
    shop.show(true);
    expect(scene.children.map((o) => o.visible)).toEqual([false, true]);
    expect(scene.children.map((o) => meshes(o).length)).toEqual([12, 17]);
  });

  it('the police: car, road block with cones, motorbike, officer and helicopter; gone when they leave', () => {
    const scene = new THREE.Scene();
    const view = new PoliceView(scene, new Models(), flat);
    const own = scene.children.length;
    const unit = (kind: Unit['kind'], more: Partial<Unit> = {}): Unit => ({ id: kind, kind, x: 1, y: 0, z: 2, heading: 0, speed: 0, steer: 0, rolled: 0, sees: false, blue: true, look: 'young', ...more });
    const units = [unit('car'), unit('block'), unit('bike'), unit('foot'), unit('sky', { y: 60, light: { x: 5, y: 0, z: 5, on: true } })];
    view.update(units, 0.1, { x: 0, z: 0 });
    expect(scene.children.slice(own).map((o) => meshes(o).length)).toEqual([11, 23, 20, 7, 10]);
    expect(meshes(scene.children[own + 2]!).filter((m) => m.castShadow)).toHaveLength(17);
    view.update([], 0.1, { x: 0, z: 0 });
    expect(scene.children).toHaveLength(own);
  });
});
