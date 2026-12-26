// Bicycle (model by file), BMX, moped and motorbike (made here), and how their rider sits.
import * as THREE from 'three';
import type { Models } from '../../core/models';
import type { Car } from '../../player/car';
import { Kickstand, legStand, riddenOf, standOutOf } from './kickstand';
import { MORE_PROFILES } from '../profiles';
import { poseRider, type RiderPose } from '../rider';
import { MAT, Sketch, groundShadow, paint, spokedWheel, type V3 } from '../sketch';
import type { TwoWheeler } from '../two-wheeler';
import { drawn, type VehicleView } from '../view';

const v = (p: V3): THREE.Vector3 => new THREE.Vector3(...p);

interface Seating {
  hip: V3;
  crouch: number;
  /** Middle of the handlebar's grips (left; the right one is mirrored), and the line the handlebar turns about: a point and a direction. */
  grip: V3;
  head: V3;
  axis: V3;
  /** Ankles: on fixed pegs (left; mirrored) … */
  peg?: V3;
  /** … or on pedals. */
  pedals?: { axle: V3; length: number; out: number };
  toes: number;
  /** The way the left grip runs outwards; without it the hands stay as they are. */
  bar?: V3;
}

/** Turns with the handlebar: a point fixed to it, at this steering angle. */
function steered(p: THREE.Vector3, s: Seating, angle: number): THREE.Vector3 {
  return p.sub(v(s.head)).applyAxisAngle(v(s.axis).normalize(), angle).add(v(s.head));
}

/** Radians the machine tips to the left while a foot holds it. */
const TIP = 0.08;

/** The rider, and what of him moves by itself: a foot to the ground at a stop, up from the saddle in a sprint. */
class Seated {
  /** 0 = both feet up, 1 = the left one on the ground. */
  private down = 0;
  /** 0 = on the saddle, 1 = standing on the pedals. */
  private up = 0;
  private pose: RiderPose;

  constructor(private s: Seating, private frame: () => THREE.Object3D) {
    this.pose = { hip: v(s.hip), crouch: s.crouch, feet: [v(s.hip), v(s.hip)], hands: [v(s.hip), v(s.hip)], toes: [s.toes, s.toes] };
  }

  /** Once per drawn frame, after the body was placed. */
  step(car: Car, body: THREE.Object3D, dt: number): void {
    const bike = car as TwoWheeler;
    const ease = (now: number, to: number, rate: number): number => now + (to - now) * Math.min(1, dt * rate);
    this.up = ease(this.up, bike.sprinting || (bike.ridden && bike.skill) ? 1 : 0, 6);
    this.down = ease(this.down, bike.ridden && Math.abs(car.forwardSpeed()) < 0.5 ? 1 : 0, 7);
    if (bike.ridden) body.rotation.z += TIP * this.down;
  }

  readonly put = (person: THREE.Object3D, car: Car): void => {
    const { s, pose, up } = this;
    const bike = car as TwoWheeler;
    // the cyclists (src/cyclists) count this themselves
    const { stand: down = this.down } = bike as { stand?: number };
    const pace = Math.min(1, Math.abs(car.forwardSpeed()) / 9);
    pose.hands = [steered(v(s.grip), s, bike.steer), steered(v([-s.grip[0], s.grip[1], s.grip[2]]), s, bike.steer)];
    const { bar } = s;
    if (bar) pose.bars = [bar, [-bar[0], bar[1], bar[2]] as V3].map((b) => v(b).applyAxisAngle(v(s.axis).normalize(), bike.steer)) as [THREE.Vector3, THREE.Vector3];
    pose.hip.set(s.hip[0] - 0.045 * down, s.hip[1] - 0.02 * down, s.hip[2] - 0.03 * down);
    pose.crouch = s.crouch + 0.1 * pace - 0.08 * down;
    pose.look = bike.steer * 0.7 * (1 - down);
    const foot = new THREE.Vector3(-0.25, 0.185, (s.pedals?.axle[2] ?? s.peg![2]) + 0.06);
    const toes: [number, number] = [s.toes, s.toes];
    const weight = bike.skill?.weight ?? 0; // the cyclists of the town have none
    pose.hip.z -= 0.16 * weight; // −z is ahead
    pose.crouch += weight < 0 ? -0.22 * weight : 0.12 * weight;
    if (s.pedals) {
      const { axle, length, out } = s.pedals;
      const c = bike.crank;
      pose.hip.y += up * (0.05 + 0.025 * Math.sin(c * 2));
      pose.hip.z -= up * 0.1;
      pose.hip.x += (0.007 + up * 0.028) * Math.sin(c);
      pose.crouch += up * 0.18;
      const pedal = (side: number, a: number): THREE.Vector3 => new THREE.Vector3(side * out, axle[1] + Math.cos(a) * length + 0.115, axle[2] + Math.sin(a) * length + 0.085);
      pose.feet = [pedal(-1, c), pedal(1, c + Math.PI)];
      // the heel comes up behind and drops in front
      toes[0] += 0.22 * Math.sin(c);
      toes[1] -= 0.22 * Math.sin(c);
    } else pose.feet = [v(s.peg!), v([-s.peg![0], s.peg![1], s.peg![2]])];
    if (down > 0) {
      const lift = 0.07 * Math.sin(Math.PI * down);
      pose.feet[0].lerp(foot, down);
      pose.feet[0].y += lift;
      pose.feet[0].x -= lift;
      toes[0] += (0.55 - toes[0]) * down; // on the ball of the foot
    }
    pose.toes = toes;
    poseRider(person, this.frame(), pose);
  };
}

/** Wheel angles of a two-wheeler from its speed; the locked rear wheel stands still. */
class Rolling {
  front = 0;
  rear = 0;
  step(car: Car, radius: number, dt: number): void {
    const a = (car.forwardSpeed() * dt) / radius;
    this.front -= a;
    if (car.rearLock.amount < 0.5) this.rear -= a + (car.wheelSpin * dt) / radius;
  }
}

// ------------------------------------------------------------------ bicycle: the city bicycle's file, drawn at 0.9 of its size
const B = 0.9;
export const BICYCLE_SCALE = B;
const BICYCLE: Seating = {
  hip: [0, 1.0 * B + 0.055, 0.35 * B], crouch: 0.24, grip: [-0.268, 1.0, -0.055], bar: [-0.75, -0.1, 0.65], head: [0, 0.83 * B, -0.32 * B], axis: [0, 0.952, 0.306],
  pedals: { axle: [0, 0.28 * B, 0.08 * B], length: 0.17 * B, out: 0.13 }, toes: 0.25,
};

/** `crouch`: radians the rider's back leans forward. */
export function bicycleView(models: Models, crouch = BICYCLE.crouch): VehicleView {
  const model = models.vehicle('bicycle_city', 0x20302c, 0.31) as VehicleView;
  const roll = new Rolling();
  const axis = v(BICYCLE.axis).normalize();
  model.body.visible = false; // the stand-in is a car
  for (const w of model.wheels) w.visible = false;
  model.leanHeight = 0;
  const seated = new Seated({ ...BICYCLE, crouch }, () => model.body);
  let stand: Kickstand | null | undefined;
  model.animate = (car, dt) => {
    seated.step(car, model.body, dt);
    if (!model.fromFile) return;
    model.body.visible = true;
    roll.step(car, 0.31, dt);
    const part = (name: string): THREE.Object3D | undefined => model.body.getObjectByName(name);
    if (stand === undefined) {
      const metal = part('frame_metal') as THREE.Mesh | undefined;
      stand = metal?.isMesh ? standOutOf(metal) : null;
    }
    stand?.step(riddenOf(car), dt);
    part('handlebar')?.quaternion.setFromAxisAngle(axis, car.steer);
    part('wheel_front')?.rotation.set(roll.front, 0, 0);
    part('wheel_rear')?.rotation.set(roll.rear, 0, 0);
    part('crank')?.rotation.set((car as TwoWheeler).crank, 0, 0);
  };
  model.rider = seated.put;
  return model;
}

// ------------------------------------------------------------------ made here
export interface Built {
  id: 'bmx' | 'moped' | 'moped_tuned' | 'motorbike';
  frame: THREE.Group;
  /** Fork, handlebar, lamp: origin at `seating.head`. */
  front: THREE.Group;
  wheels: [THREE.Object3D, THREE.Object3D];
  crank?: THREE.Object3D;
  seating: Seating;
  stand?: Kickstand;
  brakeLamp?: THREE.MeshStandardMaterial;
}

export function twoWheelerView(b: Built): VehicleView {
  const p = MORE_PROFILES[b.id];
  const [zf, zr] = [p.wheels[0]!.z, p.wheels[2]!.z];
  const r = p.wheelRadius;
  const body = new THREE.Group();
  const tilt = new THREE.Group(); // turns about the rear wheel when the nose comes up
  const rest = new THREE.Group();
  tilt.position.set(0, r, zr);
  rest.position.set(0, -r, -zr);
  body.add(tilt);
  tilt.add(rest);
  rest.add(b.frame, b.front, b.wheels[1]);
  const head = v(b.seating.head);
  b.front.position.copy(head);
  b.wheels[0].position.set(0, r, zf).sub(head);
  b.front.add(b.wheels[0]);
  b.wheels[1].position.set(0, r, zr);
  if (b.crank) rest.add(b.crank);
  if (b.stand) rest.add(b.stand.root);
  const roll = new Rolling();
  const axis = v(b.seating.axis).normalize();
  const seated = new Seated(b.seating, () => rest);
  return drawn(
    { body, shadow: groundShadow(0.75, zr - zf + r * 2 + 0.2), lamps: b.brakeLamp ? { brake: b.brakeLamp } : {} },
    {
      leanHeight: 0,
      animate(car, dt) {
        roll.step(car, r, dt);
        seated.step(car, body, dt);
        b.stand?.step(riddenOf(car), dt);
        tilt.rotation.x = (car as TwoWheeler).wheelie;
        b.front.quaternion.setFromAxisAngle(axis, car.steer);
        b.wheels[0].rotation.x = roll.front;
        b.wheels[1].rotation.x = roll.rear;
        if (b.crank) b.crank.rotation.x = (car as TwoWheeler).crank;
      },
      rider: seated.put,
    },
  );
}

const minus = (p: V3, o: V3): V3 => [p[0] - o[0], p[1] - o[1], p[2] - o[2]];

export function bmxView(): VehicleView {
  const [r, zf, zr] = [0.255, -0.47, 0.48];
  const col = paint(0x1d6fae, 0.35);
  const head: V3 = [0, 0.62, -0.345];
  const bb: V3 = [0, 0.29, 0.08];
  const f = new Sketch()
    .tube(col, [0, 0.66, -0.33], [0, 0.55, -0.37], 0.024)
    .tube(col, [0, 0.64, -0.33], [0, 0.55, 0.14], 0.017)
    .tube(col, [0, 0.57, -0.36], bb, 0.021)
    .tube(col, bb, [0, 0.6, 0.155], 0.017)
    .tube(MAT.steel, [0, 0.6, 0.155], [0, 0.69, 0.175], 0.013)
    .box(MAT.seat, [0.13, 0.04, 0.25], [0, 0.71, 0.18], [0.12, 0, 0], 0.018)
    .drum(MAT.steel, 0.028, 0.08, bb, 12);
  for (const x of [-0.055, 0.055]) f.tube(col, [x * 0.3, 0.54, 0.145], [x, r, zr], 0.0095).tube(col, [x * 0.6, 0.29, 0.1], [x, r, zr], 0.0095).tube(MAT.steel, [x, r, zr], [x * 2.1, r, zr], 0.018);
  f.tube(MAT.black, [0.03, 0.29 + 0.08, 0.08], [0.03, r + 0.035, zr], 0.004, 4).tube(MAT.black, [0.03, 0.29 - 0.08, 0.08], [0.03, r - 0.035, zr], 0.004, 4);
  const fr = new Sketch();
  const at = (p: V3): V3 => minus(p, head);
  for (const x of [-0.05, 0.05]) fr.tube(col, at([x, 0.54, -0.375]), at([x, r, zf]), 0.013).tube(MAT.steel, at([x, r, zf]), at([x * 2.2, r, zf]), 0.018);
  fr.box(col, [0.13, 0.03, 0.04], at([0, 0.54, -0.375])).tube(MAT.steel, at([0, 0.66, -0.33]), at([0, 0.71, -0.33]), 0.018).box(MAT.steel, [0.05, 0.045, 0.07], at([0, 0.72, -0.355]));
  // the high handlebar with its cross bar
  for (const s of [-1, 1]) {
    fr.pipe(MAT.steel, [at([0, 0.72, -0.38]), at([s * 0.08, 0.72, -0.38]), at([s * 0.2, 0.9, -0.36]), at([s * 0.35, 0.92, -0.32])], 0.011)
      .tube(MAT.black, at([s * 0.24, 0.905, -0.35]), at([s * 0.36, 0.922, -0.315]), 0.017);
  }
  fr.tube(MAT.steel, at([-0.13, 0.82, -0.37]), at([0.13, 0.82, -0.37]), 0.008);
  const crank = new Sketch().ring(MAT.black, 0.078, 0.006, [0.03, 0, 0], Math.PI * 2, 0, 24).box(MAT.black, [0.006, 0.15, 0.03], [0.03, 0, 0]);
  crank.box(MAT.steel, [0.014, 0.17, 0.024], [-0.05, 0.085, 0]).box(MAT.steel, [0.014, 0.17, 0.024], [0.05, -0.085, 0]).box(MAT.black, [0.095, 0.02, 0.09], [-0.11, 0.17, 0]).box(MAT.black, [0.095, 0.02, 0.09], [0.11, -0.17, 0]);
  const c = crank.build('crank');
  c.position.set(...bb);
  return twoWheelerView({
    id: 'bmx', frame: f.build('frame'), front: fr.build('front'), wheels: [spokedWheel(r, 0.026, 24, MAT.steel, 0.024, 0.09), spokedWheel(r, 0.026, 24, MAT.steel, 0.028, 0.09)], crank: c,
    seating: { hip: [0, 0.83, 0.25], crouch: 0.36, grip: [-0.3, 0.914, -0.333], bar: [-0.12, 0.017, 0.035], head, axis: [0, 0.95, 0.31], pedals: { axle: bb, length: 0.17, out: 0.12 }, toes: 0.15 },
  });
}

export function mopedView(tuned: boolean): VehicleView {
  const [r, zf, zr] = [0.28, -0.6, 0.57];
  const col = paint(tuned ? 0x16181c : 0xa8321e, 0.25);
  const brakeLamp = MAT.lampRed.clone();
  const head: V3 = [0, 0.75, -0.4];
  const s = new Sketch()
    // the pressed steel frame: a beam from the steering head down past the engine and up to the saddle
    .slab(col, [[-0.45, 0.82], [-0.34, 0.84], [-0.2, 0.62], [0.0, 0.5], [0.16, 0.52], [0.24, 0.72], [0.34, 0.72], [0.4, 0.5], [0.34, 0.36], [0.02, 0.36], [-0.2, 0.44], [-0.36, 0.64]], 0.1, 0, 0.012)
    .box(col, [0.19, 0.17, 0.32], [0, 0.63, -0.1], [0.62, 0, 0], 0.06) // tank
    .drum(MAT.steel, 0.028, 0.03, [0, 0.755, -0.14], 12)
    // engine
    .box(MAT.engine, [0.17, 0.16, 0.24], [0, 0.29, 0.08], [0, 0, 0], 0.04)
    .drum(MAT.engine, 0.085, 0.2, [0, 0.28, 0.1], 18)
    .drum(MAT.dullSteel, 0.07, 0.215, [0, 0.28, 0.1], 18);
  for (let i = 0; i < 6; i++) s.box(MAT.engine, [0.13, 0.12, 0.009], [0, 0.31, -0.06 - i * 0.017]);
  s.pipe(MAT.steel, [[0.05, 0.27, -0.13], [0.1, 0.17, -0.1], [0.125, 0.17, 0.2], [0.125, 0.22, 0.36]], 0.014)
    .tube(tuned ? MAT.steel : MAT.black, [0.125, 0.21, 0.32], [0.125, 0.3, 0.82], tuned ? 0.032 : 0.038, 12, tuned ? 0.04 : 0.034)
    .box(MAT.seat, [0.23, 0.075, 0.33], [0, 0.785, 0.3], [-0.03, 0, 0], 0.035)
    .box(col, [0.13, 0.02, 0.4], [0, 0.61, 0.62], [-0.02, 0, 0], 0.008)
    // swinging arm, springs, mudguard, chain case, carrier
    .ring(col, r + 0.035, 0.008, [0, r, zr], Math.PI * 1.02, -0.18, 30, 0.052)
    .box(MAT.frame, [0.03, 0.09, 0.5], [0.075, 0.3, 0.36], [0.03, 0, 0], 0.02)
    .box(MAT.lampRed, [0.07, 0.05, 0.03], [0, 0.55, 0.83]).box(brakeLamp, [0.07, 0.035, 0.032], [0, 0.592, 0.83])
    .box(MAT.plate, [0.13, 0.12, 0.008], [0, 0.44, 0.88], [-0.15, 0, 0])
    .box(MAT.steel, [0.2, 0.012, 0.3], [0, 0.735, 0.62]);
  for (const x of [-1, 1]) {
    s.tube(MAT.frame, [x * 0.065, 0.36, 0.2], [x * 0.065, r, zr], 0.016)
      .tube(MAT.steel, [x * 0.085, r + 0.02, zr], [x * 0.09, 0.68, 0.42], 0.021)
      .tube(MAT.black, [x * 0.04, 0.23, 0.0], [x * 0.21, 0.23, 0.0], 0.013).tube(MAT.rubber, [x * 0.13, 0.23, 0.0], [x * 0.22, 0.23, 0.0], 0.02)
      .tube(MAT.steel, [x * 0.09, 0.735, 0.5], [x * 0.09, 0.5, 0.6], 0.007)
      .ball(MAT.lampAmber, [0.025, 0.025, 0.02], [x * 0.14, 0.56, 0.78]);
  }
  const at = (p: V3): V3 => minus(p, head);
  const f = new Sketch();
  for (const x of [-0.085, 0.085]) f.tube(MAT.steel, at([x, 0.74, -0.42]), at([x, 0.45, -0.52]), 0.019).tube(col, at([x, 0.52, -0.5]), at([x, r - 0.02, zf]), 0.026);
  f.box(MAT.frame, [0.22, 0.03, 0.07], at([0, 0.75, -0.42])).box(MAT.frame, [0.21, 0.03, 0.07], at([0, 0.6, -0.47]))
    .ring(col, r + 0.03, 0.008, at([0, r, zf]), Math.PI * 0.85, 0.45, 30, 0.05)
    .ball(col, [0.085, 0.085, 0.09], at([0, 0.76, -0.52])).ball(MAT.lampWhite, [0.075, 0.075, 0.03], at([0, 0.76, -0.59]))
    .box(MAT.black, [0.1, 0.05, 0.08], at([0, 0.86, -0.46]), [-0.5, 0, 0], 0.02)
    .pipe(MAT.steel, [at([-0.32, 0.97, -0.27]), at([-0.2, 0.96, -0.36]), at([-0.06, 0.84, -0.41]), at([0.06, 0.84, -0.41]), at([0.2, 0.96, -0.36]), at([0.32, 0.97, -0.27])], 0.011);
  for (const x of [-1, 1]) f.tube(MAT.rubber, at([x * 0.22, 0.965, -0.345]), at([x * 0.335, 0.972, -0.255]), 0.018).tube(MAT.steel, at([x * 0.2, 0.955, -0.385]), at([x * 0.33, 0.96, -0.31]), 0.005).tube(MAT.black, at([x * 0.16, 0.93, -0.38]), at([x * 0.24, 1.1, -0.36]), 0.004).ball(MAT.steel, [0.05, 0.035, 0.012], at([x * 0.25, 1.12, -0.36]));
  const wheel = (): THREE.Object3D => spokedWheel(r, 0.032, 28, MAT.steel, 0.055, 0.1);
  return twoWheelerView({
    id: tuned ? 'moped_tuned' : 'moped', frame: s.build('frame'), front: f.build('front'), wheels: [wheel(), wheel()], brakeLamp, stand: legStand(MAT.dullSteel, [-0.07, 0.24, 0.12], [-0.13, 0.02, 0.16], 0.009),
    seating: { hip: [0, 0.92, 0.35], crouch: 0.2, grip: [-0.28, 0.968, -0.3], bar: [-0.115, 0.007, 0.09], head, axis: [0, 0.94, 0.33], peg: [-0.17, 0.35, 0.07], toes: 0 },
  });
}

export function motorbikeView(): VehicleView {
  const [r, zf, zr] = [0.31, -0.72, 0.7];
  const col = paint(0x1c4f3a, 0.35);
  const brakeLamp = MAT.lampRed.clone();
  const head: V3 = [0, 0.82, -0.42];
  const s = new Sketch()
    .ball(col, [0.15, 0.115, 0.27], [0, 0.86, -0.13], [0.12, 0, 0], 20)
    .slab(MAT.seat, [[0.06, 0.84], [0.2, 0.785], [0.42, 0.8], [0.72, 0.87], [0.8, 0.86], [0.74, 0.79], [0.42, 0.72], [0.1, 0.73]], 0.25, 0, 0.03)
    .slab(col, [[0.4, 0.73], [0.78, 0.8], [0.95, 0.83], [0.92, 0.77], [0.6, 0.68], [0.38, 0.62]], 0.2, 0, 0.02)
    .box(col, [0.24, 0.2, 0.22], [0, 0.66, 0.22], [0, 0, 0], 0.03)
    // engine: case, two cylinders across, cooling fins
    .box(MAT.engine, [0.3, 0.22, 0.4], [0, 0.4, 0.03], [0, 0, 0], 0.05)
    .drum(MAT.dullSteel, 0.1, 0.36, [0, 0.4, 0.1], 20)
    .drum(MAT.dullSteel, 0.075, 0.37, [0, 0.39, -0.1], 20)
    .box(MAT.black, [0.24, 0.25, 0.17], [0, 0.6, -0.1], [-0.25, 0, 0], 0.03);
  for (let i = 0; i < 7; i++) s.box(MAT.engine, [0.32, 0.011, 0.21], [0, 0.51 + i * 0.031, -0.075 - i * 0.008], [-0.25, 0, 0]);
  s.tube(MAT.frame, [0, 0.86, -0.4], [0, 0.72, 0.15], 0.024).tube(MAT.frame, [0, 0.76, -0.42], [0, 0.3, -0.22], 0.02).box(MAT.black, [0.2, 0.3, 0.03], [0, 0.55, -0.31], [-0.2, 0, 0])
    .ring(MAT.black, r + 0.045, 0.01, [0, r, zr], 1.7, 0.75, 24, 0.09)
    .box(MAT.lampRed, [0.15, 0.06, 0.02], [0, 0.8, 0.955]).box(brakeLamp, [0.13, 0.04, 0.025], [0, 0.8, 0.957])
    .box(MAT.plate, [0.2, 0.17, 0.008], [0, 0.6, 1.0], [-0.25, 0, 0]);
  for (const x of [-1, 1]) {
    s.pipe(MAT.steel, [[x * 0.09, 0.56, -0.2], [x * 0.11, 0.42, -0.34], [x * 0.14, 0.24, -0.2], [x * 0.17, 0.22, 0.25]], 0.02)
      .tube(MAT.steel, [x * 0.17, 0.22, 0.2], [x * 0.19, 0.34, 0.92], 0.036, 14, 0.045)
      .box(MAT.frame, [0.035, 0.06, 0.55], [x * 0.12, 0.33, 0.45], [0, 0, 0], 0.02)
      .tube(MAT.steel, [x * 0.13, 0.34, 0.6], [x * 0.13, 0.7, 0.45], 0.013).tube(MAT.black, [x * 0.13, 0.4, 0.575], [x * 0.13, 0.62, 0.483], 0.03)
      .tube(MAT.frame, [x * 0.09, 0.72, 0.1], [x * 0.11, 0.3, 0.2], 0.018)
      .tube(MAT.rubber, [x * 0.16, 0.3, 0.2], [x * 0.26, 0.3, 0.2], 0.017)
      .ball(MAT.lampAmber, [0.03, 0.022, 0.022], [x * 0.17, 0.74, 0.88]);
  }
  const at = (p: V3): V3 => minus(p, head);
  const f = new Sketch();
  for (const x of [-0.1, 0.1]) f.tube(MAT.steel, at([x, 0.92, -0.42]), at([x, 0.46, -0.62]), 0.02).tube(MAT.dullSteel, at([x, 0.54, -0.585]), at([x, r - 0.03, zf]), 0.029);
  f.box(MAT.frame, [0.26, 0.035, 0.08], at([0, 0.9, -0.43])).box(MAT.frame, [0.26, 0.035, 0.08], at([0, 0.72, -0.5]))
    .ring(col, r + 0.035, 0.009, at([0, r, zf]), Math.PI * 0.75, 0.55, 26, 0.07)
    .ball(MAT.steel, [0.1, 0.1, 0.11], at([0, 0.83, -0.6]), undefined, 20).ball(MAT.lampWhite, [0.09, 0.09, 0.03], at([0, 0.83, -0.69]), undefined, 20)
    .pipe(MAT.black, [at([-0.38, 1.0, -0.26]), at([-0.22, 1.02, -0.36]), at([-0.08, 0.95, -0.42]), at([0.08, 0.95, -0.42]), at([0.22, 1.02, -0.36]), at([0.38, 1.0, -0.26])], 0.013);
  for (const x of [-1, 1]) {
    f.tube(MAT.rubber, at([x * 0.26, 1.02, -0.345]), at([x * 0.385, 1.0, -0.255]), 0.019).tube(MAT.steel, at([x * 0.24, 1.0, -0.4]), at([x * 0.38, 0.985, -0.32]), 0.006)
      .tube(MAT.black, at([x * 0.055, 0.97, -0.46]), at([x * 0.055, 0.985, -0.53]), 0.048, 16)
      .tube(MAT.black, at([x * 0.2, 1.0, -0.38]), at([x * 0.29, 1.17, -0.37]), 0.005).ball(MAT.black, [0.062, 0.042, 0.018], at([x * 0.3, 1.19, -0.37]))
      .ball(MAT.lampAmber, [0.03, 0.022, 0.022], at([x * 0.19, 0.8, -0.55]))
      .drum(MAT.steel, 0.14, 0.006, at([x * 0.075, r, zf]), 24);
  }
  const wheel = (wide: number): THREE.Object3D => {
    const w = new Sketch().ring(MAT.rubber, r - 0.05, 0.05, [0, 0, 0], Math.PI * 2, 0, 36, wide).ring(MAT.black, r - 0.105, 0.018, [0, 0, 0], Math.PI * 2, 0, 36, wide * 0.7).drum(MAT.black, 0.05, 0.14, [0, 0, 0], 14);
    for (let i = 0; i < 6; i++) w.box(MAT.black, [0.03, r - 0.12, 0.035], [0, Math.cos((i * Math.PI) / 3) * (r - 0.12) * 0.5, Math.sin((i * Math.PI) / 3) * (r - 0.12) * 0.5], [(i * Math.PI) / 3, 0, 0]);
    return w.build('wheel');
  };
  return twoWheelerView({
    id: 'motorbike', frame: s.build('frame'), front: f.build('front'), wheels: [wheel(0.055), wheel(0.075)], brakeLamp, stand: legStand(MAT.dullSteel, [-0.12, 0.26, 0.1], [-0.2, 0.02, 0.14], 0.012),
    seating: { hip: [0, 0.92, 0.36], crouch: 0.28, grip: [-0.325, 1.01, -0.3], bar: [-0.125, -0.02, 0.09], head, axis: [0, 0.92, 0.4], peg: [-0.2, 0.41, 0.28], toes: 0.1 },
  });
}
