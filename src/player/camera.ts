// Third-person camera with mouse look. It never dips below the ground (height grid)
// and pulls in when a wall or a hill is between it and the player (physics ray),
// and it stays out of tree crowns and hedges.
import * as THREE from 'three';
import { headingToDir } from '../core/coords';
import type { GroundAt } from '../core/types';
import { G_BUILDING, G_GROUND, G_KERB, G_KERB_FACE, Physics } from './physics';

/** Radians per pixel of mouse movement. */
export const SENSITIVITY = 0.0023;

export class FollowCamera {
  /** Direction the camera looks, as a heading: 0 = north, positive = left. */
  yaw = 0;
  /** Positive looks down on the player. */
  pitch = 0.22;
  /** Wanted distance behind the target; 0 = through the player's eyes. */
  distance = 5.5;
  /** Factor on the distance: the car runs ahead a little at speed. */
  stretch = 1;
  /** 1 = stays out of tree crowns, 0 = flies through (at speed under an avenue the camera must not jump at every tree). */
  shyOfLeaves = 1;
  private current = 5.5;
  private idle = 10;
  /** Driving: seconds without looking around until the camera swings behind the car, and how fast. */
  centreAfter = 0.9;
  centreRate = 2.2;
  /** Held "look behind": the picture shows what is behind, yaw stays. */
  behind = false;
  /** Radians the way goes up (aircraft): the picture tilts with it. */
  climb = 0;
  /** Radians it looks further down (a landing helicopter); never beyond what the mouse can reach. */
  down = 0;
  /** Metres added to the distance (the camera falls back, or closes up), and metres it sits lower; not through the eyes. */
  back = 0;
  low = 0;
  private target = new THREE.Vector3();

  constructor(
    readonly camera: THREE.PerspectiveCamera,
    private physics: Physics,
    private groundAt: GroundAt,
  ) {}

  /** Mouse movement in pixels. */
  look(dx: number, dy: number): void {
    if (dx === 0 && dy === 0) return;
    this.idle = 0;
    this.yaw -= dx * SENSITIVITY;
    this.pitch = Math.max(-0.45, Math.min(1.35, this.pitch + dy * SENSITIVITY));
  }

  /** Turning by the controller's stick, in radians; positive = right and down. */
  turn(right: number, down: number): void {
    if (right === 0 && down === 0) return;
    this.idle = 0;
    this.yaw -= right;
    this.pitch = Math.max(-0.45, Math.min(1.35, this.pitch + down));
  }

  /**
   * @param focus point to look at (head of the walker, roof of the car)
   * @param follow heading to drift behind when the mouse rests (driving), or null
   * @param feet height of the feet or wheels: the street above a tunnel does not lift the camera
   */
  update(focus: { x: number; y: number; z: number }, dt: number, follow: number | null, snap = false, feet = focus.y - 1.5): void {
    this.idle += dt;
    if (follow !== null && this.idle > this.centreAfter) {
      let d = follow - this.yaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.yaw += d * Math.min(1, dt * this.centreRate);
    }
    this.target.set(focus.x, focus.y, focus.z);
    const dir = headingToDir(this.behind ? this.yaw + Math.PI : this.yaw);
    let want = this.distance * this.stretch;
    if (want > 0.3) want = Math.max(1.5, want + this.back);
    // lower by a flatter look at the same point, so the car keeps its place in the picture; from far above it stays as it is
    const tilt = this.pitch + Math.min(this.down, Math.max(0, 1.35 - this.pitch)) - this.climb - (want > 0.3 && this.pitch > 0 ? Math.min(this.pitch, this.low / want) : 0);
    const cp = Math.cos(tilt);
    const sp = Math.sin(tilt);
    // unit vector from the target back to the camera
    const bx = -dir.x * cp;
    const by = sp;
    const bz = -dir.z * cp;

    if (want > 0.3) {
      const hit = this.physics.castRay(focus.x, focus.y, focus.z, bx, by, bz, want + 0.4, G_GROUND | G_KERB | G_KERB_FACE | G_BUILDING);
      if (hit !== null) want = Math.max(0.5, hit - 0.35);
      if (this.shyOfLeaves > 0) want += (this.physics.foliage.clear(focus, { x: bx, y: by, z: bz }, want) - want) * this.shyOfLeaves;
    }
    // pull in at once, ease back out
    if (snap || want < this.current) this.current = want;
    else this.current += (want - this.current) * Math.min(1, dt * 4);

    const cam = this.camera;
    cam.position.set(focus.x + bx * this.current, focus.y + by * this.current, focus.z + bz * this.current);
    const g = this.groundAt(cam.position.x, cam.position.z, feet);
    if (g !== null && cam.position.y < g + 0.35) cam.position.y = g + 0.35;

    if (this.distance <= 0.3) {
      cam.position.set(focus.x, focus.y, focus.z);
      cam.lookAt(focus.x + dir.x * cp, focus.y - sp, focus.z + dir.z * cp);
    } else {
      cam.lookAt(this.target);
    }
  }

  firstPerson(): boolean {
    return this.distance <= 0.3;
  }
}
