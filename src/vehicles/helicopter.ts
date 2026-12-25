// A small civil helicopter. On the ground it stands on its skids (the car's running gear with the brakes
// on); in the air it holds its height and comes level by itself when nothing is pressed. `hard` takes
// that help away: the tilt stays where it was put and the height follows the lift.
import { clamp, type CarControls } from '../player/car';
import { G_ALL, G_BARRIER, G_CAR, G_KERB_FACE, G_WALKER, RAPIER, groups } from '../player/physics';
import type { Bounds } from '../core/types';
import { isOn } from '../core/switches';
import { AIR, Aircraft } from './air/aircraft';

export const FLIGHT = {
  /** m/s up and down with full lift. */
  climb: 7,
  sink: 6,
  /** Radians of tilt forwards and to the side. */
  tilt: 0.38,
  bank: 0.4,
  /** Radians per second about the mast. */
  yaw: 1.15,
  /** Seconds until the rotor carries. */
  spinUp: 2.6,
  /** Metres above the terrain: no higher. */
  ceiling: AIR.ceiling,
  /** Metres from the edge of the area where it stops at the latest, and how hard (m/s²) it is braked on the way there. */
  border: 12,
  borderBrake: 11,
  /** Where squares are missing it stops this far (m) before them, braked this hard (m/s²). */
  margin: 130,
  marginBrake: 6,
  /** m/s it sinks without its engine. */
  dead: 4.4,
  rotor: 4.6,
  /** Below this height (m) the air under the rotor carries. */
  cushion: 7,
  /** Down faster than this (m/s) is a hard landing. */
  hard: 3.5,
};

/** How it flies with the switch `heliAgile` (not in the hard mode). */
export const AGILE = {
  /** Share of the body's own turn that the way over the ground turns with it. */
  follow: 0.92,
  /** Wanted speed backwards, as a share of the top speed forwards. */
  back: 0.36,
  /** m/s² per m/s that is missing, and at most: pulling away, braking, stopping a slide to the side. */
  eager: 1.75,
  pull: 7,
  brake: 10,
  side: 8,
  /** m/s² for one radian of lean, the lean of steady top speed, and the most (radians). */
  perLean: 22,
  cruise: 0.13,
  lean: 0.46,
  bank: 0.5,
  /** The lean is a spring: rad/s and damping, so that it dips and settles. */
  spring: 5.6,
  damping: 0.8,
  /** m/s² against the last bit of way out of the world, more than the rotor pulls. */
  stop: 10,
};

export class Helicopter extends Aircraft {
  /** The harder mode: no height hold, no levelling. */
  hard = false;
  agile = isOn('heliAgile');
  /** 0 = standing still, 1 = full turns. */
  rotor = 0;
  private want = { pitch: 0, bank: 0 };
  /** Radians per second at which the lean changes (agile). */
  /** 0..1: how heavy the load on the hook is (src/vehicles/air/winch.ts). It climbs, pulls and turns less with it. */
  cargo = 0;
  private leaning = { pitch: 0, bank: 0 };
  /** The height it holds, hands off. */
  private holdY: number | null = null;
  bounds: () => Bounds | null = () => null;

  /** 0..1, for the ear: how hard the rotor works, and how much the blades slap their own wash. */
  work = 0;
  slap = 0;

  /** The rotor disc keeps clear of walls. */
  addRotor(): void {
    this.physics.world.createCollider(
      RAPIER.ColliderDesc.cylinder(0.06, FLIGHT.rotor).setTranslation(0, 2.75 - this.rideHeight, 0).setMass(0).setFriction(0).setRestitution(0.2).setCollisionGroups(groups(G_CAR, G_ALL & ~G_WALKER & ~G_BARRIER & ~G_CAR)),
      this.body,
    );
  }

  override fixedUpdate(controls: CarControls | null, dt: number): void {
    this.measure(FLIGHT.hard, dt);
    const m = this.profile.mass;
    const feet = this.wheelsOnGround();
    // in the air the rotor goes on turning by itself, without the engine too
    const turns = controls && (this.vigour() > 0 || (feet === 0 && !this.ditched));
    this.rotor = clamp(this.rotor + dt / (turns ? FLIGHT.spinUp : -6), 0, 1);
    const rise = controls ? clamp(controls.rise ?? 0, -1, 1) : 0;
    this.handbrake = this.braking = this.reversing = false;

    for (let i = 0; i < 4; i++) {
      this.vehicle.setWheelBrake(i, 60);
      this.vehicle.setWheelFrictionSlip(i, this.profile.grip);
    }
    const settled = (feet >= 3 || this.rests()) && rise <= 0.05;

    if (settled || this.rotor < 0.85) {
      this.level();
    } else this.fly(controls, rise, m, dt);
    this.listen(settled, dt);
    this.vehicle.updateVehicle(dt, undefined, groups(G_ALL, G_ALL & ~G_WALKER & ~G_CAR & ~G_BARRIER & ~G_KERB_FACE));
    this.hold(settled);
  }

  private fly(controls: CarControls | null, rise: number, m: number, dt: number): void {
    const p = this.body.translation();
    const v = this.body.linvel();
    const h = this.heading();
    const [fx, fz] = [-Math.sin(h), -Math.cos(h)];
    const ahead = v.x * fx + v.z * fz;
    const left = v.x * fz - v.z * fx;
    const t = controls ? clamp(controls.throttle, -1, 1) : 0;
    const steer = controls ? clamp(controls.steer, -1, 1) : 0;
    const quick = clamp(ahead / 25, 0, 1);
    const stick = -t * FLIGHT.tilt;
    const g = 9.81;
    const agile = this.agile && !this.hard;
    const near = clamp(this.height / 2.5, 0.15, 1); // close to the ground it stays level
    const push = agile ? this.push(ahead, left, t, near) : null;

    // attitude: pitch positive = nose up, bank positive = right side down
    if (push) {
      const cruise = AGILE.cruise * clamp(ahead / this.profile.maxSpeed, -1, 1);
      this.sway('pitch', clamp(-push.ahead / AGILE.perLean - cruise, -AGILE.lean, AGILE.lean) * near, dt);
      this.sway('bank', clamp(-steer * FLIGHT.bank * quick - push.left / AGILE.perLean, -AGILE.bank, AGILE.bank) * near, dt);
    } else if (this.hard) {
      this.want.pitch = clamp(this.want.pitch - t * 0.7 * dt, -0.55, 0.45);
      this.want.bank = clamp(this.want.bank - steer * 0.8 * dt, -0.6, 0.6);
    } else {
      this.want.pitch = t !== 0 ? stick : clamp(ahead * 0.05, -0.3, 0.3); // hands off: it brakes to a hover
      this.want.bank = -steer * FLIGHT.bank * quick + clamp(left * 0.05, -0.25, 0.25) * (1 - Math.abs(steer) * quick);
    }
    const [pitch, bank] = push ? [this.want.pitch, this.want.bank] : [this.want.pitch * near, this.want.bank * near];

    // lift
    const above = this.aboveGround();
    const lost = 1 - this.vigour();
    let up: number;
    const cushion = clamp(1 - this.height / FLIGHT.cushion, 0, 1);
    if (this.hard) up = g * (1 + 0.32 * rise + 0.14 * cushion * (v.y < 0 ? 1 : 0.3)) * Math.cos(pitch) * Math.cos(bank) - 0.18 * v.y - (above > FLIGHT.ceiling ? (above - FLIGHT.ceiling) * 0.4 : 0) - 0.25 * g * lost;
    else {
      let vy = rise > 0 ? rise * FLIGHT.climb * (1 - 0.35 * this.cargo) : rise * FLIGHT.sink * (1 - 0.35 * this.cargo);
      if (rise !== 0 || Math.abs(v.y) > 0.6) this.holdY = null;
      else this.holdY ??= p.y;
      if (this.holdY !== null) vy = clamp((this.holdY - p.y) * 1.2, -1, 1);
      if (rise === 0 && this.height < 0.7) vy = -0.6; // hands off a hand's breadth above the ground: it sits down
      vy = Math.max(vy, -(0.9 + this.height * 0.75)); // the cushion: soft at the bottom, whoever flies
      // a tired engine climbs less, a dead one comes down hard
      if (lost > 0) vy = Math.min(vy, FLIGHT.climb - (FLIGHT.climb + FLIGHT.dead) * lost);
      if (above > FLIGHT.ceiling) vy = Math.min(vy, (FLIGHT.ceiling - above) * 0.5);
      up = g + clamp((vy - v.y) * 2.6, -7, 7);
    }

    // moving: the tilted rotor pulls, the air holds back
    const air = (g * Math.tan(FLIGHT.tilt)) / this.profile.maxSpeed;
    const pull = -g * Math.tan(pitch);
    const slide = -g * Math.tan(bank);
    let ax = fx * pull + fz * slide - v.x * air;
    let az = fz * pull - fx * slide - v.z * air;
    if (push) {
      ax = fx * push.ahead + fz * push.left;
      az = fz * push.ahead - fx * push.left;
      // the way turns with the nose
      const turn = clamp(this.body.angvel().y, -FLIGHT.yaw, FLIGHT.yaw) * AGILE.follow;
      ax += v.z * turn;
      az -= v.x * turn;
    }
    // a quick turn carries the way along with the nose, so that it does not skid like a puck
    if (!this.hard && !push) {
      ax -= fz * left * 0.6 * quick;
      az += fx * left * 0.6 * quick;
    }
    const stop = push ? AGILE.stop : 5;
    const b = this.bounds();
    if (b) {
      // the edge of the area: never faster towards it than it can still stop
      const outwards = (speed: number, room: number): number => Math.max(0, speed - Math.sqrt(2 * FLIGHT.borderBrake * Math.max(0, room - FLIGHT.border))) * 6 + (room < FLIGHT.border ? stop : 0);
      ax += outwards(-v.x, p.x - b.x0) - outwards(v.x, b.x1 - p.x);
      az += outwards(-v.z, p.z - b.z0) - outwards(v.z, b.z1 - p.z);
    }
    const flat = Math.hypot(v.x, v.z);
    if (this.room < Infinity && flat > 0.1) {
      const room = this.room - FLIGHT.margin;
      const slow = Math.min(push ? 32 : 16, Math.max(0, flat - Math.sqrt(2 * FLIGHT.marginBrake * Math.max(0, room))) * 6 + (room < 0 ? stop : 0));
      ax -= (v.x / flat) * slow;
      az -= (v.z / flat) * slow;
    }
    this.body.applyImpulse({ x: ax * m * dt, y: up * m * dt, z: az * m * dt }, true);

    // turn the body towards the wanted attitude
    const yaw = steer * FLIGHT.yaw * (this.hard ? 0.8 : 1) * (1 - 0.35 * quick) * (1 - 0.3 * this.cargo);
    // agile: the body goes at the spring's own speed, and 5 per second of what is still missing
    if (push) this.attitude(pitch + this.leaning.pitch / 5, bank + this.leaning.bank / 5, yaw, 5, dt);
    else this.attitude(pitch, bank, yaw, 3.2, dt);
  }

  /** m/s² ahead and to the left that the stick asks for: the stick means a speed, and a slide to the side is stopped. */
  private push(ahead: number, left: number, t: number, near: number): { ahead: number; left: number } {
    const want = t * this.profile.maxSpeed * (1 - 0.35 * this.cargo) * (t < 0 ? AGILE.back : 1);
    const miss = want - ahead;
    const strength = (0.4 + 0.6 * this.vigour()) * (1 - 0.45 * this.cargo);
    const slower = ahead * miss < 0;
    const most = slower ? AGILE.brake * (1 - 0.45 * this.cargo) : AGILE.pull * strength * near;
    return { ahead: clamp(miss * AGILE.eager, -most, most), left: clamp(-left * AGILE.eager, -AGILE.side, AGILE.side) };
  }

  private sway(axis: 'pitch' | 'bank', to: number, dt: number): void {
    const { spring, damping } = AGILE;
    this.leaning[axis] += ((to - this.want[axis]) * spring * spring - 2 * damping * spring * this.leaning[axis]) * dt;
    this.want[axis] += this.leaning[axis] * dt;
  }

  /** Climbing and pulling away are work; sinking fast and steep curves make the blades slap. */
  private listen(settled: boolean, dt: number): void {
    const v = this.body.linvel();
    const pull = Math.abs(this.want.pitch) / AGILE.lean;
    const work = settled ? 0.1 : clamp(0.45 + (v.y / FLIGHT.climb) * 0.4 + 0.3 * pull, 0, 1);
    const sinks = clamp((-v.y - 1.5) / 3.5, 0, 1);
    const leans = clamp((Math.abs(this.rollAngle()) - 0.28) / 0.18, 0, 1);
    const slap = settled || this.wheelsOnGround() > 0 ? 0 : Math.max(sinks, leans);
    this.work += (work - this.work) * (1 - Math.exp(-3 * dt));
    this.slap += (slap - this.slap) * (1 - Math.exp(-(slap > this.slap ? 7 : 4) * dt));
  }

  /** Put somewhere by hand: no old height, no old lean. */
  placeAgain(): void {
    this.level();
  }

  private level(): void {
    this.want = { pitch: 0, bank: 0 };
    this.leaning = { pitch: 0, bank: 0 };
    this.holdY = null;
  }

  override placeUpright(x: number, z: number, heading: number, nearY?: number): void {
    super.placeUpright(x, z, heading, nearY);
    this.level();
  }
}
