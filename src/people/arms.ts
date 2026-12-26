// Nobody raises a stiff straight arm, in no frame of any movement: it looks like a salute nobody wants to see. The clips of
// the people pack do not know that rule (the fall holds one for half a second), so an arm passes through here last.
// Use: `figure.over = () => softenArms(figure.root)`; with a pose of your own, call it after that pose.
import * as THREE from 'three';

export type V3 = readonly [number, number, number];
const norm = ([x, y, z]: V3): V3 => {
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
};
const mix = (a: V3, b: V3, t: number): V3 => norm([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
const smooth = (v: number, from: number, to: number): number => {
  const t = Math.min(1, Math.max(0, (v - from) / (to - from)));
  return t * t * (3 - 2 * t);
};
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Straight and raised: the elbow bent by less than 45° and the hand higher than 30° under the shoulder's level.
 * Directions of upper arm and forearm in the figure's frame: it faces −z, y is up. */
export function stiff(upper: V3, fore: V3): boolean {
  const [u, f] = [norm(upper), norm(fore)];
  return dot(u, f) > 0.707 && norm([u[0] + f[0], u[1] + f[1], u[2] + f[2]])[1] > -0.5;
}

/** The same arm, bent the more the straighter and higher it is: elbow at the ribs, hand before the shoulder. */
export function softened(upper: V3, fore: V3): { upper: V3; fore: V3; by: number } {
  const [u, f] = [norm(upper), norm(fore)];
  const way = norm([u[0] + f[0], u[1] + f[1], u[2] + f[2]]);
  const by = smooth(dot(u, f), 0.3, 0.6) * smooth(way[1], -0.8, -0.6);
  if (!by) return { upper: u, fore: f, by };
  const flat = norm([way[0], 0, way[2] - 0.05]);
  const [low, bent] = [norm([flat[0] * 0.4, -0.9, flat[2] * 0.4]), norm([flat[0] * 0.75, 0.65, flat[2] * 0.75])];
  // half way between two poses an arm can be straight again: then further, until it is not
  for (let t = by; t < 1; t += 0.05) {
    const [upper2, fore2] = [mix(u, low, t), mix(f, bent, t)];
    if (!stiff(upper2, fore2)) return { upper: upper2, fore: fore2, by };
  }
  return { upper: low, fore: bent, by };
}

const [a, b, dir] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
const [turn, now, parent] = [new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion()];

/** Turns a joint so that the next one lies in this direction, in the figure's own frame. */
export function aimJoint(root: THREE.Object3D, joint: THREE.Object3D, next: THREE.Object3D, x: number, y: number, z: number): void {
  joint.updateWorldMatrix(true, true);
  a.setFromMatrixPosition(joint.matrixWorld);
  b.setFromMatrixPosition(next.matrixWorld).sub(a).normalize();
  dir.set(x, y, z).normalize().applyQuaternion(root.getWorldQuaternion(turn));
  joint.getWorldQuaternion(now).premultiply(turn.setFromUnitVectors(b, dir));
  joint.quaternion.copy(joint.parent!.getWorldQuaternion(parent).invert().multiply(now));
}
/** Where the next joint lies from this one, in the figure's own frame. */
function way(root: THREE.Object3D, joint: THREE.Object3D, next: THREE.Object3D): V3 {
  b.setFromMatrixPosition(next.matrixWorld).sub(a.setFromMatrixPosition(joint.matrixWorld)).normalize().applyQuaternion(root.getWorldQuaternion(turn).invert());
  return [b.x, b.y, b.z];
}
/** Both arms of a figure of the people pack, as they stand now. */
export function softenArms(root: THREE.Object3D): void {
  for (const side of ['L', 'R']) {
    const [u, f, h] = ['UpperArm', 'Forearm', 'Hand'].map((n) => root.getObjectByName(`${side}_${n}`));
    if (!u || !f || !h) continue;
    u.updateWorldMatrix(true, true);
    const s = softened(way(root, u, f), way(root, f, h));
    if (!s.by) continue;
    aimJoint(root, u, f, ...s.upper);
    aimJoint(root, f, h, ...s.fore);
  }
}
