// How the figure looks in the air: leans into the flight, arms out like a child playing aeroplane,
// banks in turns. No recorded movement exists for this, so the joints are turned here, on top of the
// standing movement. A figure without these joints (the placeholder) just leans.
import * as THREE from 'three';
import type { Flight } from './flight';

/** Middle of the body above the feet: it turns about this point. */
const MIDDLE = 0.95;

interface Joint {
  bone: THREE.Object3D;
  /** As the movement left it, and as it was turned here. */
  raw: THREE.Quaternion;
  posed: THREE.Quaternion;
}

export class FlightPose {
  private joints = new Map<string, Joint>();
  private root: THREE.Object3D | null = null;
  private weight = 0;
  private lean = 0;
  private bank = 0;
  private lastHeading: number | null = null;
  private time = 0;
  private v = new THREE.Vector3();
  private u = new THREE.Vector3();
  private q = new THREE.Quaternion();
  private p = new THREE.Quaternion();

  draw(figure: THREE.Group, dt: number, flight: Flight): void {
    this.time += dt;
    const ease = 1 - Math.exp(-5 * dt);
    const fast = flight.pace();
    this.weight += ((flight.landing ? 0.35 : 1) - this.weight) * ease;
    this.lean += ((flight.landing ? 0.05 : 0.12 + 1.2 * Math.min(1, fast * 1.3)) - this.lean) * ease;
    const heading = figure.rotation.y;
    const turn = this.lastHeading === null || dt <= 0 ? 0 : wrap(heading - this.lastHeading) / dt;
    this.lastHeading = heading;
    this.bank += (Math.max(-0.7, Math.min(0.7, turn * 0.35)) - this.bank) * ease;

    // lean and bank about the middle of the body
    figure.quaternion.multiply(this.q.setFromEuler(new THREE.Euler(-this.lean, 0, this.bank, 'ZXY')));
    figure.position.y += MIDDLE;
    figure.position.sub(this.v.set(0, MIDDLE, 0).applyQuaternion(figure.quaternion));
    if (flight.landing === false && fast < 0.1) figure.position.y += Math.sin(this.time * 1.8) * 0.06;

    if (this.root !== figure.children[0]) this.find(figure);
    if (!this.joints.size) return;
    figure.updateWorldMatrix(true, true);
    const flutter = Math.sin(this.time * (3 + 9 * fast)) * 0.05;
    for (const [side, out] of [['L', -1], ['R', 1]] as const) {
      const sweep = 0.1 + 0.45 * fast;
      const rise = -0.45 + 0.4 * fast + flutter;
      this.point(figure, `${side}_UpperArm`, `${side}_Forearm`, this.u.set(out, rise, sweep));
      this.point(figure, `${side}_Forearm`, `${side}_Hand`, this.u.set(out, rise + 0.12, sweep + 0.1));
      this.point(figure, `${side}_Thigh`, `${side}_Calf`, this.u.set(out * 0.07, -1, side === 'L' ? 0.05 : -0.25 + 0.3 * fast));
      this.point(figure, `${side}_Calf`, `${side}_Foot`, this.u.set(0, -1, side === 'L' ? 0.12 : 0.75 - 0.6 * fast));
    }
    // the face looks where it goes, not at the street
    this.nod(figure, 'Neck', this.lean * 0.3);
    this.nod(figure, 'Head', this.lean * 0.35);
  }

  /** Gives the joints back to the recorded movement. */
  release(): void {
    for (const j of this.joints.values()) if (j.bone.quaternion.equals(j.posed)) j.bone.quaternion.copy(j.raw);
    this.joints.clear();
    this.root = null;
    this.weight = this.lean = this.bank = 0;
    this.lastHeading = null;
  }

  private find(figure: THREE.Group): void {
    this.release();
    this.root = figure.children[0] ?? null;
    for (const name of ['L_UpperArm', 'L_Forearm', 'L_Hand', 'R_UpperArm', 'R_Forearm', 'R_Hand', 'L_Thigh', 'L_Calf', 'L_Foot', 'R_Thigh', 'R_Calf', 'R_Foot', 'Neck', 'Head']) {
      const bone = figure.getObjectByName(name);
      if (bone) this.joints.set(name, { bone, raw: bone.quaternion.clone(), posed: new THREE.Quaternion(NaN) });
    }
  }

  /** The joint without what was done to it here in the picture before (a still movement does not write it again). */
  private fresh(name: string): Joint | null {
    const j = this.joints.get(name);
    if (!j) return null;
    if (j.bone.quaternion.equals(j.posed)) j.bone.quaternion.copy(j.raw);
    else j.raw.copy(j.bone.quaternion);
    return j;
  }

  /** Turns a joint so that the next one lies in direction `dir` (figure's frame: right x, up y, back z). */
  private point(figure: THREE.Group, name: string, next: string, dir: THREE.Vector3): void {
    const j = this.fresh(name);
    const end = this.joints.get(next)?.bone;
    if (!j || !end) return;
    j.bone.updateWorldMatrix(false, true);
    const now = end.getWorldPosition(this.v).sub(new THREE.Vector3().setFromMatrixPosition(j.bone.matrixWorld)).normalize();
    this.turn(j, this.q.setFromUnitVectors(now, dir.normalize().applyQuaternion(figure.quaternion)));
  }

  private nod(figure: THREE.Group, name: string, up: number): void {
    const j = this.fresh(name);
    if (!j) return;
    j.bone.updateWorldMatrix(false, false);
    this.turn(j, this.q.setFromAxisAngle(this.v.set(1, 0, 0).applyQuaternion(figure.quaternion), up));
  }

  /** Turns a joint by a rotation given in the world's axes, as far as the pose counts now. */
  private turn(j: Joint, world: THREE.Quaternion): void {
    const parent = j.bone.parent!.getWorldQuaternion(this.p);
    const local = parent.clone().invert().multiply(world).multiply(parent).multiply(j.raw);
    j.bone.quaternion.copy(j.raw).slerp(local, this.weight);
    j.posed.copy(j.bone.quaternion);
    j.bone.updateWorldMatrix(false, true);
  }
}

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
