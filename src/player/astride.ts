// The player's figure on a two-wheeler: its pose is laid over the clips each time the library moves the joints, and
// getting on and off is one movement: up to the machine, a leg over the saddle, and back.
import * as THREE from 'three';
import type { Figure } from '../people/figure';
import { moveFoot } from '../vehicles/rider';

/** Seconds the leg takes over the saddle. */
export const SWING = 0.5;
/** m/s he walks up to it, and the longest that may take. */
const WALK = 2.6;
const LONGEST = 0.8;
/** Beside the machine, metres from its middle and behind it: from here the leg goes over. */
const BESIDE = { x: 0.46, z: 0.22 };

interface Place {
  x: number;
  y: number;
  z: number;
  heading: number;
}

/** The figure as last drawn: where, and every joint. */
class Still {
  private joints = new Map<string, { q: THREE.Quaternion; p: THREE.Vector3 }>();
  private q = new THREE.Quaternion();
  private p = new THREE.Vector3();
  taken = false;

  take(root: THREE.Object3D): void {
    this.p.copy(root.position);
    this.q.copy(root.quaternion);
    root.traverse((o) => {
      if (!(o as THREE.Bone).isBone) return;
      const j = this.joints.get(o.name);
      if (j) j.q.copy(o.quaternion), j.p.copy(o.position);
      else this.joints.set(o.name, { q: o.quaternion.clone(), p: o.position.clone() });
    });
    this.taken = true;
  }

  /** What is left of it in the pose of now: 1 = all, 0 = nothing. */
  mix(root: THREE.Object3D, share: number): void {
    root.position.lerp(this.p, share);
    root.quaternion.slerp(this.q, share);
    root.traverse((o) => {
      const j = (o as THREE.Bone).isBone && this.joints.get(o.name);
      if (j) o.quaternion.slerp(j.q, share), o.position.lerp(j.p, share);
    });
  }
}

const smooth = (t: number): number => t * t * (3 - 2 * t);

export class Astride {
  /** Seconds since he started to get on or off; null = neither. */
  private t: number | null = null;
  private on = false;
  private walk = 0;
  private from: Place | null = null;
  private to: Place | null = null;
  /** The side he stands on: -1 = left. */
  private side: -1 | 1 = -1;
  private still = new Still();
  private ride: ((person: THREE.Object3D) => void) | null = null;
  private frame: THREE.Object3D | null = null;
  private at = new THREE.Vector3();
  private facing = new THREE.Quaternion();

  constructor(private figure: Figure) {}

  /** Getting on, from where he stands. `bike` = the machine's middle on the ground. */
  mount(from: Place, bike: Place): void {
    const [c, s] = [Math.cos(bike.heading), Math.sin(bike.heading)];
    this.side = (from.x - bike.x) * c - (from.z - bike.z) * s > 0 ? 1 : -1;
    const x = this.side * BESIDE.x;
    this.from = from;
    this.to = { x: bike.x + c * x + s * BESIDE.z, y: from.y, z: bike.z - s * x + c * BESIDE.z, heading: bike.heading };
    this.walk = Math.min(LONGEST, Math.max(0.1, Math.hypot(this.to.x - from.x, this.to.z - from.z) / WALK));
    this.on = true;
    this.t = 0;
  }

  /** Getting off, to `at`. */
  dismount(at: { x: number; z: number }, bike: Place): void {
    this.side = (at.x - bike.x) * Math.cos(bike.heading) - (at.z - bike.z) * Math.sin(bike.heading) > 0 ? 1 : -1;
    this.walk = 0;
    this.on = false;
    this.t = 0;
  }

  /** Neither: he was put somewhere, or fell. */
  stop(): void {
    this.t = null;
    this.still.taken = false;
  }

  step(dt: number): void {
    if (this.t !== null && (this.t += dt) >= this.walk + SWING) this.t = null;
  }

  /** On the way up, not in the saddle yet: nobody pedals. */
  get busy(): boolean {
    return this.on && this.t !== null;
  }

  /** Where he is while he walks up to the machine, and how fast. */
  approach(): (Place & { speed: number }) | null {
    if (!this.busy || this.t! >= this.walk) return null;
    const [a, b] = [this.from!, this.to!];
    const k = this.t! / this.walk;
    const [dx, dz] = [b.x - a.x, b.z - a.z];
    const far = Math.hypot(dx, dz);
    // first the way he walks, at the end the way the machine stands
    const way = far > 0.4 ? Math.atan2(-dx, -dz) : b.heading;
    const turn = (p: number, q: number, s: number): number => p + Math.atan2(Math.sin(q - p), Math.cos(q - p)) * smooth(Math.max(0, Math.min(1, s)));
    return { x: a.x + dx * k, y: a.y, z: a.z + dz * k, heading: turn(turn(a.heading, way, k * 4), b.heading, k * 2.5 - 1.5), speed: far / this.walk };
  }

  /** Once per drawn frame, after the figure got its place. `ride` poses it on `frame`; null = it is on foot. */
  render(ride: ((person: THREE.Object3D) => void) | null, frame: THREE.Object3D): void {
    this.ride = ride;
    // the library may move the joints more than once before the next place is set: the pose starts from here each time
    this.at.copy(this.figure.root.position);
    this.facing.copy(this.figure.root.quaternion);
    if (ride || !this.frame) this.frame = frame;
    if (ride || this.t !== null) this.figure.over = this.lay;
    else {
      this.figure.over = null;
      this.still.taken = false;
    }
  }

  private lay = (): void => {
    const { root } = this.figure;
    const t = this.t === null ? 1 : (this.t - this.walk) / SWING;
    const swinging = t >= 0 && t < 1 && this.still.taken;
    root.position.copy(this.at);
    root.quaternion.copy(this.facing);
    this.ride?.(root);
    if (swinging) {
      this.still.mix(root, 1 - smooth(t));
      const over = Math.sin(Math.PI * t);
      if (over > 0) moveFoot(root, this.frame!, this.side < 0 ? 'R' : 'L', new THREE.Vector3(0, 0.62 * over, 0.5 * over));
    } else this.still.take(root);
  };
}
