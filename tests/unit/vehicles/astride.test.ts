// The player's figure on two wheels without a browser: the real files, the real joints, drawn in the game's order
// (Player.render, then the figure library before the picture).
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { expect, it } from 'vitest';
import { Models } from '../../../src/core/models';
import { asPersonModel } from '../../../src/people/person-model';
import { figureOf } from '../../../src/people/cast';
import { Astride, SWING } from '../../../src/player/astride';
import type { Car } from '../../../src/player/car';
import { kindOf } from '../../../src/vehicles/kinds';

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

/** What the views read of a machine that is ridden. */
class Machine {
  steer = 0;
  crank = 0;
  sprinting = false;
  ridden = true;
  wheelie = 0;
  wheelSpin = 0;
  rearLock = { amount: 0 };
  speed = 4;
  roll = 0;
  forwardSpeed = (): number => this.speed;
}

async function stage(id: string) {
  const models = new Models();
  const files = new Map<string, Promise<GLTF>>();
  const file = (dir: string) => (path: string) => files.get(path) ?? files.set(path, readGlb(`public/models/${dir}${path}`)).get(path)!;
  Object.assign(models, { file: file(''), manifest: JSON.parse(readFileSync('public/models/manifest.json', 'utf8')) });
  Object.assign(models.figures, { file: file('people/'), manifest: JSON.parse(readFileSync('public/models/people/manifest.json', 'utf8')) });
  const scene = new THREE.Scene();
  const figure = models.figures.make(figureOf('player'))!;
  const person = asPersonModel(figure);
  const view = kindOf(id).view(models);
  scene.add(view.root, person.root);
  const astride = new Astride(figure);
  const m = new Machine();
  const camera = new THREE.PerspectiveCamera(50, 1.5, 0.1, 500);
  camera.position.set(4, 1.4, 0);
  camera.lookAt(0, 0.9, 0);
  camera.updateMatrixWorld();
  /** On foot he stands at `foot`. */
  const foot = new THREE.Vector3(-0.85, 0, 0.1);
  const draw = (dt: number, on = true): void => {
    astride.step(dt);
    if (m.ridden) m.crank -= m.speed * 1.45 * dt;
    view.body.rotation.set(0, 0, -m.roll);
    view.animate?.(m as unknown as Car, dt, 1);
    const walk = on ? astride.approach() : null;
    const seated = on && !walk;
    if (seated) person.root.position.set(0, 0, 0);
    else person.root.position.set(walk?.x ?? foot.x, 0, walk?.z ?? foot.z);
    person.root.rotation.set(0, walk?.heading ?? 0, 0);
    person.setMotion(seated ? 'drive' : walk ? 'walk' : 'idle', walk?.speed ?? 0);
    person.update(dt);
    astride.render(seated ? (p) => view.rider!(p, m as unknown as Car) : null, view.root);
    scene.updateMatrixWorld(true);
    models.figures.beforeDraw(scene, camera);
    scene.updateMatrixWorld(true);
  };
  for (let i = 0; i < 100 && !(figure.level === 'near' && (id !== 'bicycle' || view.fromFile)); i++) {
    await new Promise((done) => setTimeout(done, 20));
    draw(0.03);
  }
  expect(figure.level).toBe('near');
  const joint = (n: string) => person.root.getObjectByName(n)!.getWorldPosition(new THREE.Vector3());
  return { m, draw, joint, astride, foot, view };
}

// saddle's top, middle of the left grip, middle of the crank or the left rest
const PLACES: Record<string, { saddle: number; grip: [number, number, number]; feet: [number, number] }> = {
  bicycle: { saddle: 0.9, grip: [-0.268, 1.0, -0.055], feet: [0.252, 0.072] },
  bmx: { saddle: 0.73, grip: [-0.3, 0.914, -0.333], feet: [0.29, 0.08] },
  moped: { saddle: 0.82, grip: [-0.28, 0.968, -0.3], feet: [0.23, 0] },
  motorbike: { saddle: 0.81, grip: [-0.325, 1.01, -0.3], feet: [0.3, 0.2] },
};

for (const [id, at] of Object.entries(PLACES)) {
  it(`${id}: in the drawn picture he sits on the saddle, hands on the grips, feet on pedals or rests`, async () => {
    const s = await stage(id);
    let [low, high] = [9, 0];
    for (let i = 0; i < 90; i++) {
      s.draw(1 / 60);
      if (i < 30) continue;
      const hip = s.joint('Pelvis');
      expect(hip.y - at.saddle, 'hip above the saddle').toBeGreaterThan(0.02);
      expect(hip.y - at.saddle).toBeLessThan(0.16);
      for (const [n, x] of [['L', 1], ['R', -1]] as const) {
        const palm = s.joint(`${n}_Hand`).lerp(s.joint(`${n}_Finger2`), 0.75);
        expect(palm.distanceTo(new THREE.Vector3(at.grip[0] * x, at.grip[1], at.grip[2])), `${n} hand ${palm.toArray().map((q) => q.toFixed(3))}`).toBeLessThan(0.06);
        const ball = s.joint(`${n}_Toe0`);
        expect(Math.hypot(ball.y - at.feet[0], ball.z - at.feet[1]), `${n} foot`).toBeLessThan(s.m.crank && at.feet[0] < 0.3 && id !== 'moped' ? 0.27 : 0.2);
      }
      low = Math.min(low, s.joint('L_Foot').y);
      high = Math.max(high, s.joint('L_Foot').y);
    }
    if (id === 'bicycle' || id === 'bmx') expect(high - low, 'feet go round').toBeGreaterThan(0.25);
    else expect(high - low).toBeLessThan(0.02);
    const head = s.joint('Head');
    expect(head.z, 'leans forward').toBeLessThan(s.joint('Pelvis').z);
    // the same picture again moves nothing
    for (let i = 0; i < 20; i++) s.draw(0);
    expect(s.joint('Head').distanceTo(head)).toBeLessThan(0.005);
    // into a corner he leans with the machine: right is right
    s.m.roll = 0.4;
    s.draw(1 / 60);
    expect(s.joint('Neck').x).toBeGreaterThan(0.3);
    // at a stop the left foot is down, the right one stays
    Object.assign(s.m, { roll: 0, speed: 0 });
    for (let i = 0; i < 90; i++) s.draw(1 / 60);
    expect(s.joint('L_Toe0').y, 'ball of the left foot').toBeLessThan(0.12);
    expect(s.joint('L_Toe0').y).toBeGreaterThan(-0.03);
    expect(s.joint('R_Foot').y).toBeGreaterThan(0.2);
  });
}

it('getting on and off is one movement: no joint jumps', async () => {
  const s = await stage('bicycle');
  Object.assign(s.m, { speed: 0, ridden: false });
  for (let i = 0; i < 60; i++) s.draw(1 / 60, false);
  const names = ['Pelvis', 'Head', 'L_Hand', 'R_Hand', 'L_Foot', 'R_Foot'];
  const bike = { x: 0, y: 0, z: 0, heading: 0 };
  let was = names.map(s.joint);
  let [fastest, highest] = [0, 0];
  const go = (seconds: number, on: boolean): void => {
    for (let t = 0; t < seconds; t += 1 / 60) {
      s.draw(1 / 60, on);
      const now = names.map(s.joint);
      now.forEach((p, i) => (fastest = Math.max(fastest, p.distanceTo(was[i]!) * 60)));
      highest = Math.max(highest, now[5]!.y);
      was = now;
    }
  };
  s.foot.set(-1.6, 0, 1);
  go(0.2, false);
  fastest = 0;
  s.astride.mount({ x: -1.6, y: 0, z: 1, heading: 0 }, bike);
  s.m.ridden = true;
  expect(s.astride.busy).toBe(true);
  go(2, true);
  expect(s.astride.busy).toBe(false);
  console.log(`on: fastest joint ${fastest.toFixed(1)} m/s, right foot up to ${highest.toFixed(2)} m`);
  expect(fastest).toBeLessThan(9);
  expect(highest, 'the leg goes over').toBeGreaterThan(0.7);
  expect(s.joint('Pelvis').y).toBeGreaterThan(0.88);
  [fastest, highest] = [0, 0];
  s.foot.set(-0.85, 0, 0.1);
  s.astride.dismount({ x: -0.85, z: 0.1 }, bike);
  s.m.ridden = false;
  go(SWING + 0.5, false);
  console.log(`off: fastest joint ${fastest.toFixed(1)} m/s, right foot up to ${highest.toFixed(2)} m`);
  expect(fastest).toBeLessThan(9);
  expect(highest).toBeGreaterThan(0.7);
  expect(s.joint('Pelvis').distanceTo(new THREE.Vector3(-0.85, 0.9, 0.1))).toBeLessThan(0.12);
});
