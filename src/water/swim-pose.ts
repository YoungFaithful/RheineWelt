// How the figure looks in the water: treading it upright, or stretched out in the crawl. The pose is laid over the
// clips with the same joints as on a saddle (src/vehicles/rider.ts). The water is opaque: what is under it is not seen.
import * as THREE from 'three';
import { poseRider, type RiderPose } from '../vehicles/rider';

const v = (x = 0, y = 0, z = 0): THREE.Vector3 => new THREE.Vector3(x, y, z);
const TAU = 2 * Math.PI;

export class SwimPose {
  /** His hips on the water; its "up" runs from the hips to the head. */
  private frame = new THREE.Object3D();
  /** 0 = upright, 1 = stretched out. */
  private lie = 0;
  private pose: RiderPose = { hip: v(), crouch: 0, feet: [v(), v()], hands: [v(), v()], toes: 3 };

  /** For this picture: where the water's surface is, which way he swims, the strokes so far and how hard he works. */
  set(x: number, surface: number, z: number, heading: number, stroke: number, effort: number, under: number, dt: number): void {
    const out = Math.min(1, effort);
    this.lie += (out - this.lie) * Math.min(1, dt * 3.5);
    const lie = this.lie;
    const phase = stroke % 1;
    const bob = Math.sin(stroke * TAU) * 0.03 * (1 - lie);
    this.frame.position.set(x, surface - 0.5 + 0.37 * lie + bob - under, z);
    const roll = Math.sin(phase * TAU) * 0.3 * lie;
    this.frame.rotation.set(-0.12 - 1.3 * lie, heading, 0, 'YXZ');
    this.frame.rotateY(roll);
    this.frame.updateMatrixWorld(true);

    const p = this.pose;
    p.crouch = 0.05 - 0.5 * lie; // the head out of the water
    for (const i of [0, 1] as const) {
      const side = i ? 1 : -1;
      const t = (phase + i * 0.5) * TAU;
      // crawl: forward over the water, back through it (−z is down when he lies)
      const crawl = v(side * 0.23, 0.42 + 0.44 * Math.cos(t), -0.2 * Math.sin(t) - 0.08);
      // treading: both hands sweep to and fro in front of him
      const tread = v(side * (0.34 + 0.12 * Math.sin(stroke * TAU)), 0.3, -0.3);
      p.hands[i].lerpVectors(tread, crawl, lie);
      const kick = Math.sin(stroke * TAU * 3 + i * Math.PI);
      const swim = v(side * 0.1, -0.8, 0.02 + 0.1 * kick);
      const cycle = v(side * 0.17, -0.66 + 0.08 * Math.sin(stroke * TAU * 1.5 + i * Math.PI), -0.16 + 0.14 * Math.cos(stroke * TAU * 1.5 + i * Math.PI));
      p.feet[i].lerpVectors(cycle, swim, lie);
    }
  }

  readonly lay = (person: THREE.Object3D): void => {
    if (!poseRider(person, this.frame, this.pose)) person.position.y = this.frame.position.y - 0.9; // the placeholder without joints
  };

  get object(): THREE.Object3D {
    return this.frame;
  }

  /** The next time he starts upright. */
  rest(): void {
    this.lie = 0;
  }
}
