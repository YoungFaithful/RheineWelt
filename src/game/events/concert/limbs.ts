// Arms put where they belong, on the joints of the people pack: a hand goes to a point, the elbow to the side asked for.
import * as THREE from 'three';

const [s, t, d, e, now, want] = Array.from({ length: 6 }, () => new THREE.Vector3());
const [turn, parent] = [new THREE.Quaternion(), new THREE.Quaternion()];

/** Turns a joint so that the next one lies towards `goal` (world). */
function point(joint: THREE.Object3D, next: THREE.Object3D, goal: THREE.Vector3): void {
  joint.updateWorldMatrix(false, true);
  const from = s.setFromMatrixPosition(joint.matrixWorld);
  now.setFromMatrixPosition(next.matrixWorld).sub(from).normalize();
  want.copy(goal).sub(from).normalize();
  turn.setFromUnitVectors(now, want);
  joint.parent!.getWorldQuaternion(parent);
  joint.quaternion.premultiply(parent.clone().invert().multiply(turn).multiply(parent));
  joint.updateWorldMatrix(false, true);
}

export type Hand = 'L' | 'R';
/** In the figure's own frame: right x, up y, behind z, metres. */
export type Spot3 = readonly [number, number, number];

const RAISED = -0.3;
const BENT = Math.cos((55 * Math.PI) / 180);
/**
 * Nobody stretches an arm out forwards or upwards, near or far, not for one picture: a single straight raised arm is a
 * Nazi salute to whoever sees it. An arm raised to the shoulder or higher is bent by 55 degrees at least.
 */
export function stretched(shoulder: Spot3, elbow: Spot3, hand: Spot3): boolean {
  const [u, f] = [[0, 1, 2].map((i) => elbow[i]! - shoulder[i]!), [0, 1, 2].map((i) => hand[i]! - elbow[i]!)] as [number[], number[]];
  const [a, b] = [Math.hypot(...u), Math.hypot(...f)];
  return (u[1]! / a + f[1]! / b) / 2 > RAISED && (u[0]! * f[0]! + u[1]! * f[1]! + u[2]! * f[2]!) / (a * b) > BENT;
}

/** `elbow`: the side to which the elbow goes. The hand never goes farther than `most` of the arm's length, so the arm stays bent. */
export function reach(root: THREE.Object3D, hand: Hand, at: Spot3, elbow: Spot3, most = 0.84): void {
  const [upper, fore, end] = ['UpperArm', 'Forearm', 'Hand'].map((n) => root.getObjectByName(`${hand}_${n}`));
  if (!upper || !fore || !end) return;
  root.updateWorldMatrix(true, true);
  const goal = root.localToWorld(t.set(...at)).clone();
  const a = new THREE.Vector3().setFromMatrixPosition(upper.matrixWorld);
  const b = new THREE.Vector3().setFromMatrixPosition(fore.matrixWorld);
  const c = new THREE.Vector3().setFromMatrixPosition(end.matrixWorld);
  const [l1, l2] = [a.distanceTo(b), b.distanceTo(c)];
  const far = Math.min(goal.distanceTo(a), (l1 + l2) * most);
  d.subVectors(goal, a).normalize();
  e.set(...elbow).transformDirection(root.matrixWorld);
  e.addScaledVector(d, -e.dot(d)).normalize();
  const along = (l1 * l1 - l2 * l2 + far * far) / (2 * far);
  const out = Math.sqrt(Math.max(0, l1 * l1 - along * along));
  const bend = a.clone().addScaledVector(d, along).addScaledVector(e, out);
  point(upper, fore, bend);
  point(fore, end, a.clone().addScaledVector(d, far));
}

/** Closes a hand. Only the near figures have joints in their fingers; the others keep the flat hand. */
export function fist(root: THREE.Object3D, hand: Hand): void {
  const at = (n: string): THREE.Vector3 => new THREE.Vector3().setFromMatrixPosition(root.getObjectByName(`${hand}_Finger${n}`)!.matrixWorld);
  if (!root.getObjectByName(`${hand}_Finger1`)) return;
  root.updateWorldMatrix(true, true);
  const across = at('4').sub(at('1')).normalize();
  // fingers at rest are bent a little already: that tells the side of the palm
  let side = 0;
  for (const f of [1, 2, 3, 4]) side += at(`${f}1`).sub(at(`${f}`)).normalize().cross(at(`${f}2`).sub(at(`${f}1`)).normalize()).dot(across);
  const by = Math.sign(side) || 1;
  const bend = (name: string, angle: number): void => {
    const joint = root.getObjectByName(`${hand}_Finger${name}`);
    if (!joint) return;
    joint.updateWorldMatrix(true, false);
    turn.setFromAxisAngle(across, by * angle);
    joint.parent!.getWorldQuaternion(parent);
    joint.quaternion.premultiply(parent.clone().invert().multiply(turn).multiply(parent));
    joint.updateWorldMatrix(false, true);
  };
  for (const f of [1, 2, 3, 4]) bend(`${f}`, 1.2), bend(`${f}1`, 1.5), bend(`${f}2`, 0.9);
  bend('0', 0.5), bend('01', 0.6);
}

/** Turns a joint about an axis of the figure's frame. */
export function lean(root: THREE.Object3D, name: string, axis: Spot3, by: number): void {
  const joint = root.getObjectByName(name);
  if (!joint) return;
  root.updateWorldMatrix(true, true);
  turn.setFromAxisAngle(want.set(...axis).transformDirection(root.matrixWorld), by);
  joint.parent!.getWorldQuaternion(parent);
  joint.quaternion.premultiply(parent.clone().invert().multiply(turn).multiply(parent));
}
