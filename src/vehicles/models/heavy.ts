// Box lorry, tipper and articulated bus, made here: plain but in proportion.
import * as THREE from 'three';
import type { Car } from '../../player/car';
import { isOn } from '../../core/switches';
import { buildCabin } from '../cabin';
import { MORE_PROFILES } from '../profiles';
import { roomLight } from '../room-light';
import { MAT, Sketch, groundShadow, paint, truckWheel, type V3 } from '../sketch';
import { REAR, type ArticulatedBus, type Tipper } from '../truck';
import { drawn, type VehicleView } from '../view';
import { DOTS, busCab, busSection, lightInside, signPlaces, type Section } from './bus';
import { SOLO_BUS } from '../street';
import { sign } from '../../traffic/stock/view';

interface Cab {
  /** Front and back of the cab, floor and roof, half width. */
  z0: number;
  z1: number;
  floor: number;
  roof: number;
  half: number;
  col: THREE.Material;
  wheel: V3;
}

/** A forward-control cab one can look into: walls below the windows, posts, roof, dashboard, seats, steering wheel. */
function cab(s: Sketch, c: Cab): THREE.Group | null {
  const { z0, z1, floor, roof, half: w, col } = c;
  const sill = floor + 0.78;
  const len = z1 - z0;
  const furnished = isOn('carInteriors');
  s.box(col, [w * 2, 0.62, 0.1], [0, floor + 0.36, z0 + 0.05], undefined, 0.04)
    .box(MAT.black, [w * 1.7, 0.2, 0.03], [0, floor + 0.32, z0 - 0.005], undefined, 0.01)
    .box(MAT.black, [w * 2 + 0.02, 0.3, 0.16], [0, floor - 0.12, z0 + 0.04], undefined, 0.05)
    .box(MAT.interior, [w * 2 - 0.1, 0.06, len], [0, floor, (z0 + z1) / 2])
    .box(col, [w * 2, 0.07, len], [0, roof, (z0 + z1) / 2], undefined, 0.035)
    .box(col, [w * 2, roof - floor, 0.06], [0, (floor + roof) / 2, z1], undefined, 0.02)
    .box(MAT.glass, [w * 1.88, roof - sill - 0.04, 0.012], [0, (sill + roof) / 2, z0 + 0.06], [0.04, 0, 0])
    .box(MAT.plate, [0.52, 0.11, 0.01], [0, floor - 0.12, z0 - 0.045]);
  for (const x of [-1, 1]) {
    s.box(col, [0.05, sill - floor + 0.25, len], [x * (w - 0.025), (sill + floor) / 2 - 0.1, (z0 + z1) / 2], undefined, 0.02)
      .box(col, [0.07, roof - sill, 0.08], [x * (w - 0.04), (roof + sill) / 2, z0 + 0.06])
      .box(col, [0.05, roof - sill, 0.42], [x * (w - 0.025), (roof + sill) / 2, z1 - 0.2])
      .box(MAT.glass, [0.012, roof - sill - 0.05, len - 0.5], [x * (w - 0.03), (roof + sill) / 2, (z0 + z1) / 2 - 0.18])
      .box(MAT.black, [0.012, sill - floor + 0.3, 0.012], [x * w, (sill + floor) / 2, z1 - 0.44])
      .box(MAT.black, [0.03, 0.035, 0.14], [x * (w + 0.01), sill - 0.12, z1 - 0.58])
      .box(MAT.lampWhite, [0.3, 0.17, 0.03], [x * (w - 0.24), floor + 0.13, z0 - 0.005], undefined, 0.02)
      .box(MAT.lampAmber, [0.09, 0.17, 0.035], [x * (w - 0.05), floor + 0.13, z0], undefined, 0.015)
      .tube(MAT.black, [x * w, roof - 0.12, z0 + 0.12], [x * (w + 0.2), roof - 0.16, z0 - 0.02], 0.014).tube(MAT.black, [x * w, sill + 0.05, z0 + 0.12], [x * (w + 0.2), sill + 0.12, z0 - 0.02], 0.014)
      .box(MAT.black, [0.2, 0.42, 0.05], [x * (w + 0.2), (roof + sill) / 2 + 0.02, z0 - 0.03], undefined, 0.02)
      .box(MAT.dullSteel, [0.4, 0.04, 0.24], [x * (w - 0.22), floor - 0.42, (z0 + z1) / 2 - 0.35]);
  }
  if (furnished) return furnish(s, c, sill);
  s.box(MAT.interior, [w * 1.9, 0.26, 0.4], [0, sill - 0.16, z0 + 0.28], undefined, 0.05);
  for (const x of [-1, 1]) s.box(MAT.seat, [0.5, 0.12, 0.48], [x * 0.6, c.wheel[1] - 0.52, c.wheel[2] + 0.42], undefined, 0.04).box(MAT.seat, [0.48, 0.66, 0.12], [x * 0.6, c.wheel[1] - 0.18, c.wheel[2] + 0.66], [-0.12, 0, 0], 0.04);
  steering(s, c.wheel);
  return null;
}

const CLOTH = roomLight(new THREE.MeshStandardMaterial({ color: 0x3d4a5c, roughness: 0.9 }));
const LINING = roomLight(new THREE.MeshStandardMaterial({ color: 0xb5b2a8, roughness: 0.95 }));

/** The cabin of the cars at the measures of a lorry, and what only a lorry has: a shelf over the screen, a lined back wall with a net of straps, grips to climb in. */
function furnish(s: Sketch, c: Cab, sill: number): THREE.Group {
  const { roof, floor, half } = c;
  const [z0, z1, w] = [c.z0 + 0.08, c.z1 - 0.04, half - 0.055];
  const wheel = buildCabin(s, {
    steering: c.wheel, seats: { mat: CLOTH, rear: null, high: 0.68 }, trim: { wheel: 'thin' },
    body: { front: c.z0, rear: c.z1, belt: [[z0, sill], [z1, sill]], sill: [[z0, floor - 0.01], [0, floor - 0.01]], half: [[z0, half], [z1, half]] },
    cabin: { low: [[z0, w], [z1, w]], roof: [[z0, roof], [z1, roof]], bow: [0.01, 0] },
  }, z0, z1, (a, b, k) => [a * w, sill + (roof - sill) * b, z0 + (z1 - z0) * k], (a, _b, k) => [a * half, sill, c.z0 + (c.z1 - c.z0) * k]);
  wheel.rotation.x = -0.75;
  s.box(LINING, [w * 2, 0.02, z1 - z0], [0, roof - 0.045, (z0 + z1) / 2]).box(LINING, [w * 2, roof - floor - 0.05, 0.02], [0, (roof + floor) / 2, z1 - 0.005])
    .box(LINING, [w * 1.96, 0.02, 0.34], [0, roof - 0.125, z0 + 0.2], undefined, 0.012).box(LINING, [w * 1.96, 0.05, 0.02], [0, roof - 0.11, z0 + 0.37], undefined, 0.008)
    .box(MAT.frame, [0.18, 0.036, 0.02], [c.wheel[0] + 0.62, roof - 0.108, z0 + 0.378], undefined, 0.006).box(MAT.lampWhite, [0.24, 0.016, 0.1], [0, roof - 0.06, (z0 + z1) / 2], undefined, 0.006);
  for (const x of [-1, 1]) {
    s.box(LINING, [0.012, roof - sill - 0.05, 0.38], [x * (w - 0.003), (roof + sill) / 2, z1 - 0.19]).box(LINING, [0.075, roof - sill - 0.06, 0.02], [x * (half - 0.045), (roof + sill) / 2, c.z0 + 0.112]).box(LINING, [0.012, roof - sill - 0.06, 0.085], [x * (half - 0.082), (roof + sill) / 2, c.z0 + 0.062])
      .pipe(MAT.black, [[x * (w - 0.02), sill + 0.1, z1 - 0.42], [x * (w - 0.07), sill + 0.14, z1 - 0.42], [x * (w - 0.07), sill + 0.42, z1 - 0.42], [x * (w - 0.02), sill + 0.46, z1 - 0.42]], 0.012, 6)
      .box(MAT.black, [0.5, 0.012, 0.13], [x * 0.6, roof - 0.142, z0 + 0.17], [0.12, 0, 0], 0.005);
  }
  return wheel;
}

function steering(s: Sketch, at: V3): void {
  const ring = new THREE.TorusGeometry(0.21, 0.014, 6, 28).rotateX(-1.05);
  s.add(MAT.black, ring, at).box(MAT.black, [0.4, 0.02, 0.04], at, [-1.05 + Math.PI / 2, 0, 0]).tube(MAT.black, at, [at[0], at[1] - 0.4, at[2] - 0.25], 0.025);
}

function chassis(s: Sketch, z0: number, z1: number, y: number, axle: number): void {
  for (const x of [-0.42, 0.42]) s.box(MAT.frame, [0.08, 0.2, z1 - z0], [x, y, (z0 + z1) / 2]);
  s.drum(MAT.frame, 0.09, 1.7, [0, 0.44, axle], 10).box(MAT.frame, [0.4, 0.34, 0.36], [0, 0.46, axle], undefined, 0.1);
}

const wheelsOf = (id: 'lorry' | 'tipper' | 'bus', width: number): THREE.Object3D[] => MORE_PROFILES[id].wheels.map((w, i) => truckWheel(MORE_PROFILES[id].wheelRadius, width, i > 1, Math.sign(w.x)));

const axlesOf = (id: 'lorry' | 'tipper' | 'bus'): number[] => [...new Set(MORE_PROFILES[id].wheels.map((w) => w.z))].sort((a, b) => a - b);

export function lorryView(): VehicleView {
  const col = paint(0x2f5f86, 0.1);
  const brakeLamp = MAT.lampRed.clone();
  const s = new Sketch();
  const wheel = cab(s, { z0: -3.75, z1: -2.05, floor: 1.02, roof: 2.55, half: 1.1, col, wheel: [-0.6, 1.88, -3.02] });
  chassis(s, -3.5, 3.6, 0.82, 1.75);
  // the box: 3.35 m is its real clear height
  s.box(MAT.white, [2.4, 2.3, 5.45], [0, 2.2, 1.02]).box(MAT.dullSteel, [2.42, 0.1, 5.47], [0, 1.03, 1.02]);
  for (const y of [1.08, 3.33]) for (const x of [-1.205, 1.205]) s.box(MAT.dullSteel, [0.03, 0.05, 5.47], [x, y, 1.02]);
  for (const x of [-1.2, 1.2]) for (const z of [-1.7, 3.74]) s.box(MAT.dullSteel, [0.05, 2.3, 0.05], [x, 2.2, z]);
  s.box(col, [2.41, 0.24, 5.3], [0, 1.6, 1.02]) // a coloured band instead of a firm's name
    .box(MAT.black, [0.012, 2.15, 0.02], [0, 2.18, 3.752]);
  for (const x of [-0.5, 0.5]) s.tube(MAT.steel, [x, 1.12, 3.78], [x, 3.28, 3.78], 0.017);
  for (const x of [-1, 1]) {
    s.box(MAT.dullSteel, [0.03, 0.09, 2.3], [x * 1.12, 0.62, -0.25]).box(MAT.dullSteel, [0.03, 0.09, 2.3], [x * 1.12, 0.84, -0.25])
      .slab(MAT.black, [[1.15, 0.98], [2.35, 0.98], [2.35, 0.7], [2.28, 0.94], [1.22, 0.94], [1.15, 0.7]], 0.55, x * 0.95)
      .box(MAT.lampRed, [0.26, 0.12, 0.03], [x * 0.95, 0.7, 3.76]).box(brakeLamp, [0.12, 0.1, 0.035], [x * 0.82, 0.7, 3.76]).box(MAT.lampAmber, [0.1, 0.1, 0.035], [x * 1.07, 0.7, 3.76]);
  }
  s.box(MAT.dullSteel, [2.2, 0.1, 0.08], [0, 0.5, 3.68]).box(MAT.plate, [0.52, 0.11, 0.01], [0, 0.72, 3.755]).box(MAT.dullSteel, [0.42, 0.42, 0.75], [-0.88, 0.72, -1.15], undefined, 0.08);
  const body = s.build('lorry');
  if (wheel) body.add(wheel);
  return drawn({ body, wheels: wheelsOf('lorry', 0.24), shadow: groundShadow(3.2, 8.4, axlesOf('lorry')), lamps: { brake: brakeLamp } }, { leanHeight: 0.8 });
}

export function tipperView(): VehicleView {
  const col = paint(0xc9741a, 0.1);
  const brakeLamp = MAT.lampRed.clone();
  const s = new Sketch();
  const wheel = cab(s, { z0: -3.3, z1: -1.55, floor: 1.1, roof: 2.72, half: 1.18, col, wheel: [-0.6, 1.98, -2.52] });
  chassis(s, -3.1, 3.1, 0.9, 1.65);
  for (const x of [-1, 1]) {
    s.slab(MAT.black, [[0.98, 1.1], [2.32, 1.1], [2.32, 0.8], [2.24, 1.06], [1.06, 1.06], [0.98, 0.8]], 0.6, x * 0.95)
      .box(MAT.lampRed, [0.26, 0.12, 0.03], [x * 0.9, 0.78, 3.14]).box(brakeLamp, [0.12, 0.1, 0.035], [x * 0.78, 0.78, 3.14]).box(MAT.lampAmber, [0.1, 0.1, 0.035], [x * 1.02, 0.78, 3.14]);
  }
  s.box(MAT.dullSteel, [2.2, 0.1, 0.08], [0, 0.55, 3.1]).box(MAT.plate, [0.52, 0.11, 0.01], [0, 0.78, 3.16]).box(MAT.dullSteel, [0.45, 0.42, 0.9], [-0.88, 0.78, -0.4], undefined, 0.08);
  const b = new Sketch()
    .box(MAT.frame, [2.3, 0.1, 4.6], [0, 0.06, -2.3])
    .box(MAT.dullSteel, [2.42, 0.05, 4.65], [0, 0.13, -2.32]);
  for (const x of [-1, 1]) {
    b.box(col, [0.05, 0.85, 4.65], [x * 1.2, 0.56, -2.32]);
    for (let i = 0; i < 6; i++) b.box(col, [0.05, 0.85, 0.08], [x * 1.235, 0.56, -0.06 - i * 0.9]);
    b.box(col, [0.09, 0.08, 4.68], [x * 1.21, 1.0, -2.32]);
  }
  b.box(col, [2.42, 1.25, 0.06], [0, 0.76, -4.64]).box(col, [2.42, 0.06, 0.55], [0, 1.4, -4.9]).box(col, [2.4, 0.85, 0.05], [0, 0.56, -0.02]);
  const bed = b.build('bed');
  bed.position.set(0, 1.05, 3.12); // it turns about its rear edge
  const ram = new Sketch().tube(MAT.steel, [0, 0, 0], [0, 1, 0], 0.07, 12).build('ram');
  const body = s.build('tipper');
  body.add(bed, ram);
  if (wheel) body.add(wheel);
  const foot = new THREE.Vector3(0, 0.95, -1.2);
  return drawn(
    { body, wheels: wheelsOf('tipper', 0.27), shadow: groundShadow(3.3, 7.5, axlesOf('tipper')), lamps: { brake: brakeLamp } },
    {
      leanHeight: 0.8,
      animate(car: Car) {
        const up = (car as Tipper).bed;
        bed.rotation.x = up * 0.82; // the front goes up
        const top = new THREE.Vector3(0, 0.05, -4.3).applyEuler(bed.rotation).add(bed.position);
        ram.position.copy(foot);
        const way = top.sub(foot);
        ram.scale.set(1, Math.max(0.05, way.length()), 1);
        ram.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), way.normalize());
      },
    },
  );
}

// ------------------------------------------------------------------ articulated bus; the body itself is in bus.ts
/** Once the bus has a line of its own (taken out of the traffic), its signs show that, like the ones in the street. */
function signsOf(parts: readonly { group: THREE.Object3D; section: Section }[]): (car: Car) => void {
  let shown = '';
  const made: THREE.Mesh[] = [];
  return ({ look }) => {
    const text = [look?.line, look?.to].filter(Boolean).join(' ');
    if (text === shown || !text) return;
    shown = text;
    for (const m of made.splice(0)) m.removeFromParent();
    for (const { group, section } of parts) {
      group.traverse((o) => {
        if ((o as THREE.Mesh).material === DOTS) o.visible = false;
      });
      for (const { at, size, turn, whole } of signPlaces(section)) {
        const m = new THREE.Mesh(new THREE.PlaneGeometry(...size), new THREE.MeshBasicMaterial({ map: sign(whole ? text : (look?.line ?? ''), false) }));
        m.position.set(...at);
        m.rotation.y = turn;
        m.userData['shadow'] = 'none';
        group.add(m);
        made.push(m);
      }
    }
  };
}

/** The solo bus, 12 m: the body of the ones in the street, with an inside. */
export function soloBusView(): VehicleView {
  const lamps = { head: MAT.lampWhite.clone(), tail: MAT.lampRed.clone(), brake: MAT.lampRed.clone() };
  const section: Section = { line: '730', to: 'BENRATH S', radius: SOLO_BUS.wheelRadius, z0: -6, z1: 6, front: 'cab', rear: 'tail', doors: [-4.55, 0], axles: [-3.3, 2.6] };
  const s = new Sketch();
  busSection(s, section, lamps);
  busCab(s, -6, [-0.68, 1.36, -5.21]);
  const body = s.build('bus');
  const signs = signsOf([{ group: body, section }]);
  return lightInside(drawn({ body, wheels: SOLO_BUS.wheels.map((w, i) => truckWheel(SOLO_BUS.wheelRadius, 0.27, i > 1, Math.sign(w.x))), shadow: groundShadow(3.3, 12.8, [-3.3, 2.6]), lamps }, { leanHeight: 0.7, animate: signs }));
}

export function busView(): VehicleView {
  const p = MORE_PROFILES.bus;
  const lamps = { head: MAT.lampWhite.clone(), tail: MAT.lampRed.clone(), brake: MAT.lampRed.clone() };
  const [z0, z1] = [-5.2, 4.95];
  const way = { line: '730', to: 'BENRATH S', radius: p.wheelRadius };
  const s = new Sketch();
  const first: Section = { ...way, z0, z1, front: 'cab', rear: 'open', doors: [-4.4, 0.4], axles: [-2.55, 3.35] };
  busSection(s, first, lamps);
  busCab(s, z0, [-0.68, 1.36, -4.42]);
  const front = s.build('bus');

  // rear part: origin on the ground below its axle
  const b = new Sketch();
  const [r0, r1] = [REAR.joint + 0.75, 3.0];
  const last: Section = { ...way, z0: r0, z1: r1, front: 'open', rear: 'tail', doors: [-2.3], axles: [0], radius: REAR.radius };
  busSection(b, last, lamps);
  const rear = b.build('bus rear');
  const rearWheels = [-1, 1].map((side) => truckWheel(REAR.radius, 0.27, true, side));
  const second = new THREE.Group();
  second.add(rear, ...rearWheels, groundShadow(3.3, 7.6, [0]));

  // bellows: rings between the two parts, each turned and moved a share of the way
  const RINGS = 9;
  const PLEATS = new THREE.MeshStandardMaterial({ color: 0x4a4d50, roughness: 0.95 });
  const fold = new Sketch();
  fold.box(PLEATS, [2.36, 0.05, 0.13], [0, 2.93, 0]).box(PLEATS, [2.36, 0.05, 0.13], [0, 0.4, 0]).box(PLEATS, [0.05, 2.5, 0.13], [-1.18, 1.67, 0]).box(PLEATS, [0.05, 2.5, 0.13], [1.18, 1.67, 0]);
  // a darker sleeve inside, long enough to overlap with the next ring: no daylight between the folds
  fold.box(MAT.bellows, [2.26, 0.03, 0.3], [0, 2.88, 0]).box(MAT.bellows, [2.26, 0.03, 0.3], [0, 0.45, 0]).box(MAT.bellows, [0.03, 2.44, 0.3], [-1.13, 1.67, 0]).box(MAT.bellows, [0.03, 2.44, 0.3], [1.13, 1.67, 0]);
  const rings = Array.from({ length: RINGS }, () => fold.build('fold'));
  for (const [i, r] of rings.entries()) r.scale.setScalar(i % 2 ? 1 : 0.97);

  const view = drawn({ body: front, wheels: wheelsOf('bus', 0.27), shadow: groundShadow(3.3, 11.2, axlesOf('bus')), lamps });
  const holder = new THREE.Group();
  view.root.add(holder);
  holder.add(second, ...rings);
  const [qa, qb, pos, inv, qi] = [new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Vector3(), new THREE.Quaternion(), new THREE.Quaternion()];
  view.leanHeight = 0.7;
  const signs = signsOf([{ group: front, section: first }, { group: rear, section: last }]);
  view.animate = (car, _dt, alpha) => {
    signs(car);
    const bus = car as ArticulatedBus;
    const { prev, curr } = bus.rearPoses();
    // the rear part has its own place in the world; here it is put into the front part's coordinates
    qa.set(prev.qx, prev.qy, prev.qz, prev.qw).slerp(qb.set(curr.qx, curr.qy, curr.qz, curr.qw), alpha);
    const { root } = view;
    inv.copy(root.quaternion).invert();
    pos.set(prev.x + (curr.x - prev.x) * alpha, prev.y + (curr.y - prev.y) * alpha, prev.z + (curr.z - prev.z) * alpha);
    pos.add(new THREE.Vector3(0, -bus.rideHeight, 0).applyQuaternion(qa)).sub(root.position).applyQuaternion(inv);
    second.position.copy(pos);
    second.quaternion.copy(inv).multiply(qa);
    rearWheels.forEach((w, i) => {
      const { length, turned } = bus.rearWheel(i);
      w.position.set((i ? 1 : -1) * REAR.track / 2, REAR.radius + (p.suspension.rest - 0.11 - length), 0);
      w.rotation.x = -turned;
    });
    const from = new THREE.Vector3(0, 0, z1 + 0.03);
    const to = new THREE.Vector3(0, 0, r0 - 0.03).applyQuaternion(second.quaternion).add(pos);
    rings.forEach((r, i) => {
      const t = (i + 0.5) / RINGS;
      qi.identity().slerp(second.quaternion, t);
      r.quaternion.copy(qi);
      r.position.lerpVectors(from, to, t);
    });
  };
  return lightInside(view);
}
