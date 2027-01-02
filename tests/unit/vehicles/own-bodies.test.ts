// Bodies of our own (src/vehicles/own-bodies): the files as they lie in public/, against the driving values and the old file.
import { existsSync, readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { setSwitch } from '../../../src/core/switches';
import { repaint } from '../../../src/game/street/view';
import { profileFor, type CarProfile } from '../../../src/player/profiles';
import type { VehicleModel } from '../../../src/core/models';
import { paintLivery } from '../../../src/game/blaulicht/view';
import { STREET_PROFILES } from '../../../src/vehicles/street';
import { OWN, ownFile, ownLevel } from '../../../src/vehicles/own-bodies';
import { renewWheels } from '../../../src/vehicles/rims';

const KNOWN = /^(paint|trim|plastic|chrome|rim|rim_dark|far|glass_far|interior|tyre|glass|lamp_glass|plate|contact_shadow|light_(head|tail|brake|reverse|ind_l|ind_r))$/;

/** The file without its pictures, which node cannot open. */
function read(path: string): Promise<GLTF> {
  const b = readFileSync(path);
  const length = b.readUInt32LE(12);
  const json = JSON.parse(b.subarray(20, 20 + length).toString('utf8'));
  for (const k of ['textures', 'images']) delete json[k];
  json.extensionsUsed = json.extensionsUsed?.filter((e: string) => !e.includes('texture'));
  for (const m of json.materials ?? []) for (const o of [m, m.pbrMetallicRoughness ?? {}]) for (const k of Object.keys(o)) if (k.endsWith('Texture')) delete o[k];
  let text = Buffer.from(JSON.stringify(json));
  text = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)]);
  const rest = b.subarray(20 + length);
  const head = Buffer.alloc(20);
  [0x46546c67, 2, 20 + text.length + rest.length, text.length, 0x4e4f534a].forEach((n, i) => head.writeUInt32LE(n, i * 4));
  const all = Buffer.concat([head, text, rest]);
  return new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(all.buffer.slice(all.byteOffset, all.byteOffset + all.byteLength) as ArrayBuffer, '');
}
const meshesOf = (root: THREE.Object3D): THREE.Mesh[] => {
  root.updateMatrixWorld(true);
  const out: THREE.Mesh[] = [];
  root.traverse((o) => void ((o as THREE.Mesh).isMesh && out.push(o as THREE.Mesh)));
  return out;
};
const nameOf = (m: THREE.Mesh): string => (m.material as THREE.Material).name;
const boxOf = (o: THREE.Object3D): THREE.Box3 => new THREE.Box3().setFromObject(o, true);

afterAll(() => {
  setSwitch('ownBodies', false);
  vi.unstubAllGlobals();
});

it('fetches our files only when they are switched on, and only of our own cars', () => {
  setSwitch('ownBodies', false);
  expect(ownFile('vehicles/car_player.near.glb')).toBe('vehicles/car_player.near.glb');
  expect(ownLevel('vehicles/car_player.near.glb', 'fine')).toBeNull();
  setSwitch('ownBodies', true);
  for (const level of ['fine', 'near', 'far'] as const) {
    expect(ownLevel('vehicles/car_estate_a.near.glb', level)).toBe(`vehicles/car_estate_a.${level}.glb`);
    expect(ownFile(`vehicles/car_estate_a.${level}.glb`)).toBe(`vehicles/own/car_estate_a.${level}.glb`);
  }
  for (const other of ['vehicles/car_van_a.near.glb', 'bodies/car_hatch_b.fine.glb', 'people/car_player.near.glb']) {
    expect(ownFile(other)).toBe(other);
    expect(ownLevel(other, 'fine')).toBeNull();
  }
});

/** Triangles with wheels and cabin. */
const MOST = { fine: 66_000, near: 12_500, far: 2_200 };

describe.each([...OWN])('%s', (id) => {
  const pathOf = (level: string): string => `public/models/vehicles/own/${id}.${level}.glb`;

  it.each(['fine', 'near', 'far'] as const)('has the parts the game knows and stays within its size: %s', async (level) => {
    const path = pathOf(level);
    expect(existsSync(path)).toBe(true);
    const { scene } = await read(path);
    expect(scene.userData['ownLamps']).toBe(1);
    const meshes = meshesOf(scene);
    expect(meshes.reduce((n, m) => n + m.geometry.index!.count / 3, 0)).toBeLessThanOrEqual(MOST[level]);
    for (const m of meshes) {
      expect(nameOf(m)).toMatch(KNOWN);
      const p = m.geometry.getAttribute('position');
      for (let i = 0; i < p.count; i++) if (!Number.isFinite(p.getX(i) + p.getY(i) + p.getZ(i))) throw new Error(`${m.name}: no number`);
    }
    expect(repaint(scene, '#ff0000')).toBeGreaterThan(0);
    if (level === 'far') return; // its lamps are plain colours
    const lamps = meshes.filter((m) => /^light_/.test(nameOf(m)));
    expect(new Set(lamps.map((m) => (m.material as THREE.Material).userData['night']))).toEqual(new Set(['head', 'tail', 'brake', 'reverse', 'ind_l', 'ind_r']));
    for (const m of lamps) expect((m.material as THREE.MeshStandardMaterial).emissiveIntensity).toBe(0);
    const at = (material: string): THREE.Vector3 => boxOf(meshes.find((m) => nameOf(m) === material)!).getCenter(new THREE.Vector3());
    expect(at('light_head').z).toBeLessThan(-1.5);
    expect(at('light_tail').z).toBeGreaterThan(1.5);
    expect(at('light_ind_l').x).toBeLessThan(-0.3);
    expect(at('light_ind_r').x).toBeGreaterThan(0.3);
  });

  it.each(['fine', 'near'] as const)('stands on its wheels where the driving values have them, and gets the wheels of the game: %s', async (level) => {
    const file = await read(pathOf(level));
    const p: CarProfile = STREET_PROFILES[id] ?? profileFor('estate');
    expect(p.model).toBe(id);
    ['fl', 'fr', 'rl', 'rr'].forEach((s, i) => {
      const wheel = file.scene.getObjectByName(`wheel_${s}`)!;
      expect(wheel.position.x).toBeCloseTo(p.wheels[i]!.x, 3);
      expect(wheel.position.z).toBeCloseTo(p.wheels[i]!.z, 3);
      expect(wheel.position.y).toBeCloseTo(p.wheelRadius, 3);
    });
    setSwitch('carRims', true);
    const count = (): number => meshesOf(file.scene.getObjectByName('wheel_fl')!).reduce((n, m) => n + (m.geometry.index?.count ?? m.geometry.getAttribute('position').count) / 3, 0);
    const before = count();
    renewWheels(`vehicles/${id}.${level}.glb`, file);
    expect(count()).not.toBe(before);
    const box = boxOf(file.scene.getObjectByName('wheel_fl')!);
    expect(Math.abs(box.min.y)).toBeLessThan(0.015);
  });

  it.each(['fine', 'near', 'far'] as const)('keeps the outline of the car before it, for the hull and the dents are measured on that: %s', async (level) => {
    const outline = async (file: string): Promise<THREE.Box3> => {
      const box = new THREE.Box3();
      for (const m of meshesOf((await read(file)).scene)) if (nameOf(m) === 'paint') box.union(boxOf(m));
      return box;
    };
    const [now, was] = [await outline(pathOf(level)), await outline(`public/models/vehicles/${id}.near.glb`)];
    for (const end of ['min', 'max'] as const) for (const axis of ['x', 'z'] as const) expect(Math.abs(now[end][axis] - was[end][axis]), `${end} ${axis}`).toBeLessThan(0.045);
    expect(Math.abs(now.max.y - was.max.y)).toBeLessThan(0.045);
  });
});

it('lays the livery on each shape of the patrol car, with a clean edge between green and white', async () => {
  // a drawing board that takes every stroke and shows nothing
  const board = new Proxy({}, { get: () => () => undefined, set: () => true });
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => board }) });
  const model = { fromFile: true, body: new THREE.Group() } as unknown as VehicleModel;
  const shape = async (level: string): Promise<THREE.Object3D> => (await read(`public/models/vehicles/own/car_estate_a.${level}.glb`)).scene;
  const painted = (): THREE.Mesh[] => meshesOf(model.body).filter((m) => (m.material as THREE.Material).name === 'paint');
  model.body.add(await shape('near'));
  const before = painted().reduce((n, m) => n + m.geometry.index!.count, 0);
  const roof = paintLivery(model);
  expect(roof).toBeGreaterThan(1.3);
  const coat = painted()[0]!.material as THREE.MeshStandardMaterial;
  expect(coat.map).toBeTruthy();
  const count = painted().reduce((n, m) => n + m.geometry.getAttribute('position').count, 0);
  expect(count).toBeGreaterThan(before);
  expect(count).toBeLessThan(before * 1.5);
  model.body.clear();
  model.body.add(await shape('fine'));
  model.reshaped!();
  for (const m of painted()) {
    expect(m.material).toBe(coat); // no material more
    expect(m.geometry.getAttribute('uv').count).toBe(m.geometry.getAttribute('position').count);
  }
});
