// The rider on the bicycle without a browser: the real files, the real joints, no pictures.
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { expect, it } from 'vitest';
import { Models } from '../../../src/core/models';
import type { Rider } from '../../../src/cyclists/crowd';
import { Fall } from '../../../src/cyclists/fall';
import { RIDERS, type RiderKind } from '../../../src/cyclists/kinds';
import { CyclistsView } from '../../../src/cyclists/view';
import type { Vehicle } from '../../../src/traffic/sim';

/** The file without its pictures, which node cannot open. */
function readGlb(path: string): Promise<GLTF> {
  const b = readFileSync(path);
  const length = b.readUInt32LE(12);
  const json = JSON.parse(b.subarray(20, 20 + length).toString('utf8'));
  for (const k of ['textures', 'images', 'extensionsUsed', 'extensionsRequired']) delete json[k];
  for (const m of json.materials ?? []) {
    for (const k of ['normalTexture', 'occlusionTexture', 'emissiveTexture', 'extensions']) delete m[k];
    for (const k of ['baseColorTexture', 'metallicRoughnessTexture']) delete m.pbrMetallicRoughness?.[k];
  }
  let text = Buffer.from(JSON.stringify(json));
  text = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)]);
  const rest = b.subarray(20 + length);
  const head = Buffer.alloc(20);
  [0x46546c67, 2, 20 + text.length + rest.length, text.length, 0x4e4f534a].forEach((n, i) => head.writeUInt32LE(n, i * 4));
  const all = Buffer.concat([head, text, rest]);
  return new GLTFLoader().parseAsync(all.buffer.slice(all.byteOffset, all.byteOffset + all.byteLength) as ArrayBuffer, '');
}

export async function stage(kind: RiderKind, look = kind.looks[0]!) {
  const models = new Models();
  const files = new Map<string, Promise<GLTF>>();
  const file = (dir: string) => (path: string) => files.get(path) ?? files.set(path, readGlb(`public/models/${dir}${path}`)).get(path)!;
  Object.assign(models, { file: file(''), manifest: JSON.parse(readFileSync('public/models/manifest.json', 'utf8')) });
  Object.assign(models.figures, { file: file('people/'), manifest: JSON.parse(readFileSync('public/models/people/manifest.json', 'utf8')) });
  const scene = new THREE.Scene();
  const view = new CyclistsView(scene, models);
  const v = { x: 0, y: 0, z: 0, heading: 0, pitch: 0, steer: 0, rolled: 0, v: 4, fallen: false, braking: false, colour: kind.colours[0] } as unknown as Vehicle;
  const r: Rider = { id: 1, v, kind, look, variant: 0, fall: null, heard: 0, solid: false };
  const camera = new THREE.PerspectiveCamera(50, 1.5, 0.1, 500);
  camera.position.set(4, 1.4, 0);
  camera.lookAt(0, 0.9, 0);
  const draw = (dt: number): void => {
    v.rolled += v.v * dt;
    view.update([r], camera, dt);
    camera.updateMatrixWorld();
    models.figures.beforeDraw(scene, camera);
    scene.updateMatrixWorld(true);
  };
  const figure = () => view.shown.get(r)!.figure!;
  draw(0.03);
  for (let i = 0; i < 100 && !(figure().level === 'near' && view.shown.get(r)!.painted); i++) {
    await new Promise((done) => setTimeout(done, 20));
    draw(0.03);
  }
  expect(figure().level).toBe('near');
  return { scene, view, r, v, draw, figure, camera, joint: (n: string) => figure().root.getObjectByName(n)!.getWorldPosition(new THREE.Vector3()) };
}

for (const kind of RIDERS) {
  it(`${kind.id}: sits on the saddle, hands on the bar, feet go round with the pedals`, async () => {
    const s = await stage(kind);
    let [low, high] = [9, 0];
    for (let i = 0; i < 90; i++) {
      s.draw(1 / 30);
      const hip = s.joint('Pelvis');
      expect(hip.distanceTo(new THREE.Vector3(0, 0.955, 0.315))).toBeLessThan(0.05);
      for (const [n, x] of [['L_Hand', -1], ['R_Hand', 1]] as const) expect(s.joint(n).distanceTo(new THREE.Vector3(x * 0.2655, 1.017, -0.027)), n).toBeLessThan(0.08);
      const foot = s.joint('L_Foot').y;
      low = Math.min(low, foot);
      high = Math.max(high, foot);
    }
    expect(high - low, 'metres up and down').toBeGreaterThan(0.25);
    // a picture without time passing leaves everything where it is
    const before = s.joint('Head');
    for (let i = 0; i < 30; i++) s.draw(0);
    expect(s.joint('Head').distanceTo(before)).toBeLessThan(0.01);
    if (kind.id === 'racer') expect(before.z, 'bent forward').toBeLessThan(0.13);
    const shown = s.view.shown.get(s.r)!;
    expect([!!shown.bike.body.getObjectByName('load'), !!shown.sack, shown.plain.visible, shown.bike.body.visible]).toEqual([!!kind.load, !!kind.rucksack, false, true]);
    // standing: one foot on the ground
    s.v.v = 0;
    for (let i = 0; i < 40; i++) s.draw(1 / 30);
    expect(s.joint('L_Foot').y).toBeLessThan(0.27); // the ankle; the toes of a short leg
  });
}

it('off the bicycle he is like everybody else, and on it again as before', async () => {
  const s = await stage(RIDERS[0]!);
  const fall = (s.r.fall = new Fall(0, 0, 1, 0, 1.4, 1));
  s.v.fallen = true;
  s.v.v = 0;
  let lowest = 9;
  for (let i = 0; i < 600 && fall.phase !== 'riding'; i++) {
    fall.update(1 / 30, s.v, true, () => true);
    s.draw(1 / 30);
    if (fall.phase === 'down') lowest = Math.min(lowest, s.joint('Head').y);
    if (fall.phase === 'scold' && fall.t > 1) expect(s.joint('Head').y, 'stands').toBeGreaterThan(1.3);
  }
  expect(lowest, 'was down').toBeLessThan(0.9);
  s.r.fall = null;
  s.v.fallen = false;
  s.v.v = 4;
  for (let i = 0; i < 30; i++) s.draw(1 / 30);
  expect(s.joint('Pelvis').distanceTo(new THREE.Vector3(0, 0.955, 0.315))).toBeLessThan(0.06);
  s.view.update([], new THREE.PerspectiveCamera(), 0);
  expect([s.view.shown.size, s.view.group.children.length, s.figure]).toEqual([0, 0, s.figure]);
});

// The simple body, shown beyond 16 m times the quality's share, has fewer joints than the detailed one (no fingers).
for (const kind of RIDERS) for (const look of kind.looks) {
  it(`${look}: on the saddle with the simple body too, and he rides along`, async () => {
    const s = await stage(kind, look);
    s.camera.position.set(40, 1.4, 0);
    s.camera.lookAt(0, 0.9, 0);
    s.v.x = 6; // ridden on since the detailed body showed
    let [low, high] = [9, 0];
    for (let i = 0; i < 90; i++) {
      s.draw(1 / 30);
      expect(s.figure().level).toBe('far');
      expect(s.joint('Pelvis').distanceTo(new THREE.Vector3(6, 0.955, 0.315)), 'hips from the saddle').toBeLessThan(0.08);
      for (const [n, x] of [['L_Hand', -1], ['R_Hand', 1]] as const) expect(s.joint(n).distanceTo(new THREE.Vector3(6 + x * 0.2655, 1.017, -0.027)), n).toBeLessThan(0.12);
      low = Math.min(low, s.joint('L_Foot').y);
      high = Math.max(high, s.joint('L_Foot').y);
    }
    expect(high - low, 'metres the foot goes up and down').toBeGreaterThan(0.2);
  });
}

it('the bicycle waits for its rider, and both show together', async () => {
  const models = new Models();
  const read = (path: string) => readGlb(`public/models/${path}`);
  let arrive = (): void => {};
  const late = new Promise<void>((done) => (arrive = done));
  Object.assign(models, { file: read, manifest: JSON.parse(readFileSync('public/models/manifest.json', 'utf8')) });
  Object.assign(models.figures, { file: (path: string) => late.then(() => read(`people/${path}`)), manifest: JSON.parse(readFileSync('public/models/people/manifest.json', 'utf8')) });
  const view = new CyclistsView(new THREE.Scene(), models);
  const kind = RIDERS[0]!;
  const v = { x: 0, y: 0, z: 0, heading: 0, pitch: 0, steer: 0, rolled: 0, v: 4, fallen: false, braking: false, colour: kind.colours[0] } as unknown as Vehicle;
  const r: Rider = { id: 1, v, kind, look: kind.looks[0]!, variant: 0, fall: null, heard: 0, solid: false };
  const camera = new THREE.PerspectiveCamera(50, 1.5, 0.1, 500);
  camera.position.set(40, 1.4, 0);
  camera.lookAt(0, 0.9, 0);
  const shows = (): [boolean, boolean] => {
    view.update([r], camera, 0.03);
    const s = view.shown.get(r)!;
    return [s.root.visible, s.figure!.level !== null];
  };
  for (let i = 0; i < 5; i++) {
    expect(shows()).toEqual([false, false]);
    await new Promise((done) => setTimeout(done, 10));
  }
  arrive();
  for (let i = 0; i < 200 && !view.shown.get(r)!.root.visible; i++) {
    const [bicycle, rider] = shows();
    expect(rider).toBe(bicycle);
    await new Promise((done) => setTimeout(done, 10));
  }
  expect(shows()).toEqual([true, true]);
});

it('if his simple body is missing for good the bicycle shows all the same, and close by he sits on it with his movements', async () => {
  const models = new Models();
  Object.assign(models, { file: (path: string) => readGlb(`public/models/${path}`), manifest: JSON.parse(readFileSync('public/models/manifest.json', 'utf8')) });
  const people = (path: string) => (path.includes('.far.') ? Promise.resolve(null) : readGlb(`public/models/people/${path}`));
  Object.assign(models.figures, { file: people, manifest: JSON.parse(readFileSync('public/models/people/manifest.json', 'utf8')) });
  const view = new CyclistsView(new THREE.Scene(), models);
  const kind = RIDERS[0]!;
  const v = { x: 0, y: 0, z: 0, heading: 0, pitch: 0, steer: 0, rolled: 0, v: 4, fallen: false, braking: false, colour: kind.colours[0] } as unknown as Vehicle;
  const r: Rider = { id: 1, v, kind, look: kind.looks[0]!, variant: 0, fall: null, heard: 0, solid: false };
  const camera = new THREE.PerspectiveCamera(50, 1.5, 0.1, 500);
  const until = async (done: () => boolean): Promise<void> => {
    for (let i = 0; i < 200; i++) {
      view.update([r], camera, 0.03);
      if (done()) return;
      await new Promise((next) => setTimeout(next, 10));
    }
    throw new Error('it never came');
  };
  camera.position.set(40, 1.4, 0);
  camera.lookAt(0, 0.9, 0);
  await until(() => view.shown.get(r)!.root.visible);
  expect(view.shown.get(r)!.figure!.level).toBeNull();
  camera.position.set(4, 1.4, 0);
  await until(() => view.shown.get(r)!.figure!.level === 'near');
  expect(view.shown.get(r)!.figure!.has('drive')).toBe(true);
  expect(view.shown.get(r)!.root.visible).toBe(true);
});
