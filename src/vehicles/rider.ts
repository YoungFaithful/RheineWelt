// Puts the game's figure onto a two-wheeler or behind oars: starts from its seated pose, then hips,
// back, legs and arms go where the vehicle wants them (two-bone inverse kinematics by joint names).
import * as THREE from 'three';

export interface RiderPose {
  /** Everything in the coordinates of `frame` (the leaning body of the vehicle). */
  hip: THREE.Vector3;
  /** Radians the back leans forward. */
  crouch: number;
  /** Ankles and wrists, left and right. */
  feet: [THREE.Vector3, THREE.Vector3];
  hands: [THREE.Vector3, THREE.Vector3];
  /** Heading of the figure in the frame: 0 = forwards, π = a rower. */
  turn?: number;
  /** Radians the toes point down: both, or left and right. */
  toes?: number | [number, number];
  /** The hands close round a handlebar: the ways its grips run outwards, left and right. `hands` is then the middle of each grip. */
  bars?: [THREE.Vector3, THREE.Vector3];
  /** Radians the head turns to the left, into a corner. */
  look?: number;
}

/** Only the near body of a figure has them. */
const FINGERS = ['L_Finger1', 'L_Finger2', 'L_Finger4', 'R_Finger1', 'R_Finger2', 'R_Finger4'] as const;
const BONES = ['Pelvis', 'Spine', 'Head', 'L_Thigh', 'L_Calf', 'L_Foot', 'L_Toe0', 'R_Thigh', 'R_Calf', 'R_Foot', 'R_Toe0', 'L_UpperArm', 'L_Forearm', 'L_Hand', 'R_UpperArm', 'R_Forearm', 'R_Hand'] as const;
type BoneName = (typeof BONES)[number];
type Bones = Record<BoneName, THREE.Object3D> & Partial<Record<(typeof FINGERS)[number], THREE.Object3D>>;
const cache = new WeakMap<THREE.Object3D, Bones>();

function bonesOf(root: THREE.Object3D): Bones | null {
  // the body is not always the first child: something may be in his hand
  for (const child of root.children) {
    const found = cache.get(child);
    if (found) return found;
  }
  for (const child of root.children) {
    const map: Partial<Record<BoneName | (typeof FINGERS)[number], THREE.Object3D>> = {};
    for (const b of [...BONES, ...FINGERS]) {
      const o = child.getObjectByName(b);
      if (o) map[b] = o;
    }
    if (!BONES.every((b) => map[b])) continue; // the placeholder figure, or a thing
    cache.set(child, map as Bones);
    return map as Bones;
  }
  return null;
}

const at = (o: THREE.Object3D): THREE.Vector3 => new THREE.Vector3().setFromMatrixPosition(o.matrixWorld);
const q0 = new THREE.Quaternion();

/** Turns a joint by a rotation given in world axes. */
function turnWorld(o: THREE.Object3D, by: THREE.Quaternion): void {
  const parent = o.parent!.getWorldQuaternion(new THREE.Quaternion());
  o.quaternion.premultiply(q0.copy(parent).invert().multiply(by).multiply(parent));
  o.updateWorldMatrix(false, true);
}

function aim(o: THREE.Object3D, tip: THREE.Object3D, to: THREE.Vector3): void {
  const from = at(tip).sub(at(o)).normalize();
  turnWorld(o, new THREE.Quaternion().setFromUnitVectors(from, to.clone().sub(at(o)).normalize()));
}

/** Upper and lower part of a limb so that its end lies at `goal`; the middle joint bends towards `pole`. */
function limb(upper: THREE.Object3D, lower: THREE.Object3D, end: THREE.Object3D, goal: THREE.Vector3, pole: THREE.Vector3): void {
  const [a, b, c] = [at(upper), at(lower), at(end)];
  const [l1, l2] = [a.distanceTo(b), b.distanceTo(c)];
  const line = goal.clone().sub(a);
  const d = Math.min(Math.max(line.length(), Math.abs(l1 - l2) + 0.01), (l1 + l2) * 0.998);
  line.normalize();
  const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const side = pole.clone().addScaledVector(line, -pole.dot(line)).normalize();
  const middle = a.clone().addScaledVector(line, along).addScaledVector(side, Math.sqrt(Math.max(0, l1 * l1 - along * along)));
  aim(upper, lower, middle);
  aim(lower, end, a.addScaledVector(line, d));
}

/** Closes a hand round a grip: knuckles ahead and a little down, thumb and first finger inwards. */
function hold(bones: Bones, s: 'L' | 'R', ahead: THREE.Vector3, inward: THREE.Vector3): void {
  const hand = bones[`${s}_Hand`];
  const [first, middle, little] = [bones[`${s}_Finger1`], bones[`${s}_Finger2`], bones[`${s}_Finger4`]];
  if (!first || !middle || !little) return;
  aim(hand, middle, at(hand).add(ahead));
  const f = ahead.clone().normalize();
  const flat = (d: THREE.Vector3): THREE.Vector3 => d.addScaledVector(f, -d.dot(f)).normalize();
  const now = flat(at(first).sub(at(little)));
  turnWorld(hand, new THREE.Quaternion().setFromUnitVectors(now, flat(inward.clone())));
}

/** Adds to where a foot is now, in the coordinates of `frame`: the leg that swings over the saddle. */
export function moveFoot(person: THREE.Object3D, frame: THREE.Object3D, side: 'L' | 'R', by: THREE.Vector3): void {
  const bones = bonesOf(person);
  if (!bones) return;
  person.updateWorldMatrix(true, true);
  const q = frame.getWorldQuaternion(new THREE.Quaternion());
  const foot = bones[`${side}_Foot`];
  limb(bones[`${side}_Thigh`], bones[`${side}_Calf`], foot, at(foot).add(by.clone().applyQuaternion(q)), new THREE.Vector3(side === 'L' ? -0.8 : 0.8, 0.2, -1).applyQuaternion(q));
}

/** Call after the figure's own movement was advanced in this frame. False when it has no joints to pose. */
export function poseRider(person: THREE.Object3D, frame: THREE.Object3D, pose: RiderPose): boolean {
  const bones = bonesOf(person);
  if (!bones) return false;
  frame.updateWorldMatrix(true, false);
  const world = frame.getWorldQuaternion(new THREE.Quaternion());
  const dir = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z).applyQuaternion(world);
  const place = (v: THREE.Vector3): THREE.Vector3 => v.clone().applyMatrix4(frame.matrixWorld);
  const turn = pose.turn ?? 0;
  const back = Math.cos(turn) < 0 ? -1 : 1;

  person.quaternion.copy(world).multiply(q0.setFromAxisAngle(new THREE.Vector3(0, 1, 0), turn));
  person.updateWorldMatrix(true, true);
  person.position.add(place(pose.hip).sub(at(bones.Pelvis)));
  person.updateWorldMatrix(false, true);

  // the seated movement leans back a little; `crouch` counts from there
  const bend = new THREE.Quaternion().setFromAxisAngle(dir(-back, 0, 0), pose.crouch);
  turnWorld(bones.Spine, bend);
  turnWorld(bones.Head, bend.clone().slerp(new THREE.Quaternion(), 0.25).invert()); // eyes on the road

  // in a corner the eyes stay nearly level and look round it
  const roll = Math.asin(THREE.MathUtils.clamp(dir(1, 0, 0).y, -1, 1));
  turnWorld(bones.Head, new THREE.Quaternion().setFromAxisAngle(dir(0, 0, 1), -roll * 0.6));
  if (pose.look) turnWorld(bones.Head, new THREE.Quaternion().setFromAxisAngle(dir(0, 1, 0), pose.look));

  // too far to the handlebar for these arms: the back comes forward until they reach it
  const more = new THREE.Quaternion().setFromAxisAngle(dir(-back, 0, 0), 0.05);
  const reaches = (s: 'L' | 'R', goal: THREE.Vector3): boolean => {
    const [a, b, c] = [at(bones[`${s}_UpperArm`]), at(bones[`${s}_Forearm`]), at(bones[`${s}_Hand`])];
    return a.distanceTo(goal) < (a.distanceTo(b) + b.distanceTo(c)) * 0.97;
  };
  // round a grip the knuckles stand square to it and a little down; the wrist is behind and above
  const [aheadL, aheadR] = [0, 1].map((i) => {
    const b = pose.bars?.[i];
    return b && dir(i ? -b.z : b.z, -0.4 * Math.hypot(b.x, b.z), -Math.abs(b.x)).normalize();
  });
  const wrist = (p: THREE.Vector3, ahead?: THREE.Vector3): THREE.Vector3 => (ahead ? place(p).addScaledVector(ahead, -0.075).add(dir(0, 0.025, 0)) : place(p));
  const [left, right] = [wrist(pose.hands[0], aheadL), wrist(pose.hands[1], aheadR)];
  for (let i = 0; i < 14 && !(reaches('L', left) && reaches('R', right)); i++) {
    turnWorld(bones.Spine, more);
    turnWorld(bones.Head, more.clone().slerp(new THREE.Quaternion(), 0.25).invert());
  }

  const [out, knee] = [0.22, back];
  limb(bones.L_Thigh, bones.L_Calf, bones.L_Foot, place(pose.feet[0]), dir(-out * back, 0.35, -knee));
  limb(bones.R_Thigh, bones.R_Calf, bones.R_Foot, place(pose.feet[1]), dir(out * back, 0.35, -knee));
  const toes = pose.toes ?? 0.15;
  for (const s of ['L', 'R'] as const) {
    const toe = typeof toes === 'number' ? toes : toes[s === 'L' ? 0 : 1];
    const foot = bones[`${s}_Foot`];
    aim(foot, bones[`${s}_Toe0`], at(foot).add(dir(s === 'L' ? -0.08 * back : 0.08 * back, -0.45 - toe, -back)));
  }
  limb(bones.L_UpperArm, bones.L_Forearm, bones.L_Hand, left, dir(-0.9 * back, -0.7, 0.25 * back));
  limb(bones.R_UpperArm, bones.R_Forearm, bones.R_Hand, right, dir(0.9 * back, -0.7, 0.25 * back));
  if (aheadL) hold(bones, 'L', aheadL, dir(1, 0, 0));
  if (aheadR) hold(bones, 'R', aheadR, dir(-1, 0, 0));
  return true;
}

/** Puts one or both wrists of a standing figure at places in the world (null = that arm stays); `bend` = radians the back leans forward first. */
export function handsTo(person: THREE.Object3D, left: THREE.Vector3 | null, right: THREE.Vector3 | null, bend = 0): boolean {
  const bones = bonesOf(person);
  if (!bones) return false;
  person.updateWorldMatrix(true, true);
  const world = person.getWorldQuaternion(new THREE.Quaternion());
  const dir = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z).applyQuaternion(world);
  if (bend) turnWorld(bones.Spine, new THREE.Quaternion().setFromAxisAngle(dir(-1, 0, 0), bend));
  if (left) limb(bones.L_UpperArm, bones.L_Forearm, bones.L_Hand, left, dir(-0.7, -0.7, 0.4));
  if (right) limb(bones.R_UpperArm, bones.R_Forearm, bones.R_Hand, right, dir(0.7, -0.7, 0.4));
  return true;
}
