// A small propeller plane with its wing on top. Arcade: gas like a car, the nose up and down, and it banks into its
// turns by itself. Hands off it flies on level at cruising speed; too slow, the nose drops gently until it flies again.
import { clamp, type CarControls } from '../../player/car';
import { G_ALL, G_BARRIER, G_CAR, G_KERB_FACE, G_WALKER, RAPIER, groups } from '../../player/physics';
import { AIR, Aircraft } from './aircraft';

export const PLANE = {
  /** m/s: below it the wing no longer carries; from `rotate` on it can be pulled off the ground. */
  stall: 20,
  rotate: 23,
  /** m/s² of the propeller at full gas, standing, and what is left of it at top speed. */
  pull: 6.5,
  fade: 0.5,
  /** Share of the gas it takes by itself in the air. */
  cruise: 0.5,
  /** Radians: nose up, nose down, into the turn. */
  up: 0.4,
  down: 0.5,
  bank: 0.9,
  /** Down faster than this (m/s) is a hard landing. */
  hard: 3.8,
  /** Turns tighter than a real one, by this factor. */
  nimble: 1.35,
  span: 5,
  wing: 2.05,
};
const G = 9.81;

export class Plane extends Aircraft {
  /** 0..1: the gas lever, and how fast the propeller turns. */
  lever = 0;
  prop = 0;
  stalling = false;
  /** The way it turns back at the edge of the world; 0 = it does not. */
  private back = 0;
  private mayBack = true;
  private airDrag = (PLANE.pull * PLANE.fade) / this.profile.maxSpeed ** 2;

  /** The wing stops at walls; people pass below it. */
  addWing(): void {
    this.physics.world.createCollider(
      RAPIER.ColliderDesc.cuboid(PLANE.span, 0.08, 0.6).setTranslation(0, PLANE.wing - this.rideHeight, -0.25).setMass(0).setFriction(0.2).setRestitution(0.05).setCollisionGroups(groups(G_CAR, G_ALL & ~G_WALKER & ~G_BARRIER)),
      this.body,
    );
  }

  override fixedUpdate(controls: CarControls | null, dt: number): void {
    this.measure(PLANE.hard, dt);
    const m = this.profile.mass;
    const v = this.body.linvel();
    const f = this.forward();
    const along = v.x * f.x + v.y * f.y + v.z * f.z;
    const feet = this.wheelsOnGround();
    const ground = feet >= 2;
    const t = controls ? clamp(controls.throttle, -1, 1) : 0;
    const rise = controls ? clamp(controls.rise ?? 0, -1, 1) : 0;
    let steer = controls ? clamp(controls.steer, -1, 1) : 0;

    const idle = ground || !controls ? 0 : PLANE.cruise;
    const wanted = t >= 0 ? idle + (1 - idle) * t : idle * (1 + t);
    this.lever += clamp(wanted - this.lever, -1.4 * dt, 1.4 * dt);
    this.throttle = this.lever;
    const engine = this.vigour();
    this.prop += clamp((controls && engine > 0 ? 1 : 0) - this.prop, -dt / 3, dt / 1.4);
    this.handbrake = this.braking = this.reversing = false;

    const flies = !ground || (rise > 0.1 && along > PLANE.rotate) || along > PLANE.rotate * 1.45;
    // ---- the engine and the air along the fuselage
    let push = this.lever * engine * this.prop * PLANE.pull * (1 - ((1 - PLANE.fade) * Math.max(0, along)) / this.profile.maxSpeed) - this.airDrag * along * Math.abs(along);
    if (!ground && t < 0) push -= 1.8 * -t * Math.min(1, along / PLANE.stall); // flaps out
    let brake = 0;
    // backwards only after the brake was let go once while it stood
    if (along > 2) this.mayBack = false;
    else if (Math.abs(along) < 0.6 && t >= 0) this.mayBack = true;
    if (ground) {
      if (!controls) brake = 60;
      else if (t < 0 && !this.mayBack) {
        brake = 40 * -t;
        this.braking = true;
      } else if (t < 0) {
        // pushed back out of a corner, at walking pace
        push -= along > -2 ? 2.5 * -t : 0;
        this.reversing = true;
      } else if (t === 0 && Math.abs(along) < 1) brake = 40;
      else if (t === 0) brake = 3;
    }

    // ---- lift
    const carries = clamp((Math.max(0, along) / PLANE.stall) ** 2, 0, 1);
    this.stalling = !ground && along < PLANE.stall * 0.95;
    let [ax, ay, az] = [f.x * push, f.y * push, f.z * push];
    if (flies) {
      ay += G * carries;
      const heavy = G * f.y * carries; // uphill it costs speed, downhill it gives some
      ax -= f.x * heavy;
      ay -= f.y * heavy;
      az -= f.z * heavy;
      // the wings make the way follow the nose
      const k = 3 * carries;
      ax -= (v.x - f.x * along) * k;
      ay -= (v.y - f.y * along) * k;
      az -= (v.z - f.z * along) * k;
      // close to the ground the air under the wing softens the way down, as long as it still flies
      const sink = -(0.9 + this.height * 0.42);
      if (this.height < 14 && v.y < sink) ay += (sink - v.y) * 5 * carries;
    } else ay += G * carries * 0.4;
    this.body.applyImpulse({ x: ax * m * dt, y: ay * m * dt, z: az * m * dt }, true);

    // ---- the edge of the world: it flies a turn by itself until there is room ahead again
    if (flies && controls) {
      if (!this.back && this.room < 650) this.back = this.roomTowards(f.x * 0.5 + f.z, f.z * 0.5 - f.x) >= this.roomTowards(f.x * 0.5 - f.z, f.z * 0.5 + f.x) ? 1 : -1;
      else if (this.back && this.room > 950) this.back = 0;
      if (this.back) steer = this.back;
    } else this.back = 0;

    if (flies) {
      const over = clamp((this.aboveGround() - AIR.ceiling) / 40, 0, 1);
      let pitch = (rise > 0 ? rise * PLANE.up : rise * PLANE.down) * (1 - (rise > 0 ? over : 0)) - 0.12 * over;
      pitch -= (0.12 * Math.max(0, PLANE.cruise - this.lever)) / PLANE.cruise; // less gas: it goes down by itself
      pitch = Math.max(pitch, -0.03 - this.height * 0.03); // it does not land on its nose
      const s = clamp((along / PLANE.stall - 0.85) / 0.3, 0, 1);
      pitch = pitch * s - 0.24 * (1 - s) * Math.min(1, this.height / 8);
      const lowest = this.height < 0.6 ? 0.06 : clamp(0.1 + this.height * 0.07, 0, PLANE.bank);
      const bank = clamp(-steer * PLANE.bank, -lowest, lowest);
      const yaw = (-G * Math.tan(clamp(this.rollAngle(), -1.1, 1.1)) * PLANE.nimble * Math.max(0.35, carries)) / Math.max(PLANE.stall, along);
      // low above the ground, where it must not bank, the rudder alone turns it a little
      this.attitude(pitch, bank, yaw + (steer * 0.25 * (PLANE.bank - lowest)) / PLANE.bank, 2.6, dt);
    }
    const want = steer * this.profile.steerLock * clamp(1.15 - along / 26, 0.08, 1);
    this.steer += clamp(want - this.steer, -2.5 * dt, 2.5 * dt);
    for (let i = 0; i < 4; i++) {
      this.vehicle.setWheelSteering(i, i < 2 ? this.steer : 0);
      this.vehicle.setWheelBrake(i, brake);
      this.vehicle.setWheelFrictionSlip(i, this.profile.grip);
    }
    this.vehicle.updateVehicle(dt, undefined, groups(G_ALL, G_ALL & ~G_WALKER & ~G_CAR & ~G_BARRIER & ~G_KERB_FACE));
    this.hold(ground && brake >= 40 && !flies);
  }

  /** It turns back by itself at the edge. */
  get turningBack(): boolean {
    return this.back !== 0;
  }

  override placeUpright(x: number, z: number, heading: number, nearY?: number): void {
    super.placeUpright(x, z, heading, nearY);
    this.lever = 0;
    this.back = 0;
  }
}
