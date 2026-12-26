// Turning cartwheels: a pose laid over a figure's clips (as src/water/swim-pose.ts does for swimming). He faces across his way
// and rolls to his right: right foot, right hand, left hand, left foot, right foot. The arms are straight only while they carry him, pointing at
// the ground; in between they are bent beside the head, so that no stiff arm is ever raised.
import * as THREE from 'three';
import { poseRider, type RiderPose } from '../vehicles/rider';

type P = readonly [number, number];
const TAU = 2 * Math.PI;
const rad = (deg: number): number => (deg * Math.PI) / 180;
const smooth = (t: number): number => {
  const k = Math.min(1, Math.max(0, t));
  return k * k * (3 - 2 * k);
};
/** Metres, for a grown figure of 1.75. */
const SHOULDER: P = [0.18, 0.47];
const ARM = 0.5;
const HIP = 0.09;
const LEG = 0.82;
const ANKLE = 0.09;
const WRIST = 0.07;

/** Angle of the wheel at which each limb carries the most, and over how many degrees to either side it stays on the ground. */
const ON = { rightFoot: [0, 48], rightHand: [128, 46], leftHand: [186, 48], leftFoot: [306, 46] } as const;

export interface Limbs {
  hip: number;
  /** In the frame of the hips: right, up. */
  hands: [P, P];
  feet: [P, P];
}

/** Where everything is at angle `a` (radians; 0 = upright), for a wheel that covers `round` metres in one turn. */
export function limbsAt(a: number, round: number): Limbs {
  const angle = ((a % TAU) + TAU) % TAU;
  const hip = 0.9 - 0.075 * Math.cos(angle) - 0.03 * Math.abs(Math.sin(angle));
  // a point of the world, `along` metres before the hips and so high over the ground, in the turning frame
  const inFrame = (along: number, high: number): P => {
    const y = high - hip;
    return [along * Math.cos(angle) - y * Math.sin(angle), along * Math.sin(angle) + y * Math.cos(angle)];
  };
  const inWorld = ([x, y]: P): P => [x * Math.cos(angle) + y * Math.sin(angle), hip - x * Math.sin(angle) + y * Math.cos(angle)];
  /** How much it carries now, and how far the hips are past the middle of that time, in metres. */
  const load = ([middle, wide]: readonly [number, number]): { on: number; past: number } => {
    let off = angle - rad(middle);
    off -= Math.round(off / TAU) * TAU;
    return { on: smooth((rad(wide + 26) - Math.abs(off)) / rad(26)), past: (off / TAU) * round };
  };
  const reach = (root: P, to: P, most: number): P => {
    const [dx, dy] = [to[0] - root[0], to[1] - root[1]];
    const l = Math.hypot(dx, dy);
    return l <= most ? to : [root[0] + (dx / l) * most, root[1] + (dy / l) * most];
  };
  const mix = (p: P, q: P, t: number): P => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];

  const hand = (e: 1 | -1): P => {
    const root: P = [SHOULDER[0] * e, SHOULDER[1]];
    const { on, past } = load(e > 0 ? ON.rightHand : ON.leftHand);
    const middle = rad((e > 0 ? ON.rightHand : ON.leftHand)[0]);
    const under = root[0] * Math.cos(middle) + root[1] * Math.sin(middle);
    const bent: P = [e * 0.3, 0.55];
    return reach(root, mix(bent, inFrame(under - past, WRIST), on), ARM);
  };
  const foot = (e: 1 | -1): P => {
    const root: P = [HIP * e, -0.04];
    const o = e > 0 ? ON.rightFoot : ON.leftFoot;
    const { on, past } = load(o);
    const middle = rad(o[0]);
    // legs wide apart in the air
    const wide = 0.24 + 0.3 * Math.max(0, -Math.cos(angle)) + 0.16 * Math.abs(Math.sin(angle));
    const free: P = [e * wide, -Math.sqrt(LEG * LEG * 0.96 - (wide - HIP) ** 2) - 0.04];
    const under = free[0] * Math.cos(middle) + free[1] * Math.sin(middle) * 0.45;
    return reach(root, mix(free, inFrame(under - past, ANKLE), on), LEG * 0.99);
  };
  const out: Limbs = { hip, hands: [hand(-1), hand(1)], feet: [foot(-1), foot(1)] };
  // the lowest hand or foot just touches the ground
  const lowest = Math.min(...out.hands.map((p) => inWorld(p)[1] - WRIST), ...out.feet.map((p) => inWorld(p)[1] - ANKLE));
  out.hip -= lowest;
  return out;
}

export class Cartwheel {
  private frame = new THREE.Object3D();
  private pose: RiderPose = { hip: new THREE.Vector3(), crouch: 0, feet: [new THREE.Vector3(), new THREE.Vector3()], hands: [new THREE.Vector3(), new THREE.Vector3()], toes: 0.9 };

  /** `travel` = heading of his way; `size` 1 = a grown figure; `round` = metres of one turn. */
  set(x: number, ground: number, z: number, travel: number, angle: number, size: number, round: number): void {
    const l = limbsAt(angle, round / size);
    this.frame.position.set(x, ground + l.hip * size, z);
    this.frame.rotation.set(0, travel + Math.PI / 2, 0, 'YXZ');
    this.frame.rotateZ(-angle);
    this.frame.updateMatrixWorld(true);
    for (const i of [0, 1] as const) {
      this.pose.hands[i].set(l.hands[i][0] * size, l.hands[i][1] * size, -0.05 * size);
      this.pose.feet[i].set(l.feet[i][0] * size, l.feet[i][1] * size, 0);
    }
  }

  readonly lay = (person: THREE.Object3D): void => {
    if (!poseRider(person, this.frame, this.pose)) person.position.y = this.frame.position.y - 0.9; // the placeholder without joints
  };
}
