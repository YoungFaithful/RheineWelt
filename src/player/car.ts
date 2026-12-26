// The car: Rapier's ray-cast vehicle on a dynamic body. Pure physics, no drawing.
//
// Verified in tests/unit/car.test.ts against Rapier 0.21:
// - up axis is y (index 1); wheels sit at the corners, suspension points down (−y);
// - with the axle along +x a POSITIVE engine force drives towards local −z (our "forward");
// - a POSITIVE steering angle turns LEFT (counter-clockwise seen from above);
// - currentVehicleSpeed() changes sign with the "forward axis" setting, so it is not used:
//   forward speed is measured from the body's velocity instead.
import type { Damage } from '../crash/rules';
import type { VehicleLook } from '../vehicles/street';
import type { GroundAt } from '../core/types';
import { floorNear } from './floor';
import { PROFILES, type CarProfile, type Frame, type Point } from './profiles';
import { FIXED_DT, G_ALL, G_BARRIER, G_BUILDING, G_CAR, G_KERB_FACE, G_WALKER, Physics, RAPIER, groups } from './physics';
import { AxleLock } from './tyres';
import { solidOf } from '../vehicles/solids';
import { isOn } from '../core/switches';

export interface CarControls {
  /** 1 = accelerate, −1 = brake / reverse. */
  throttle: number;
  /** 1 = left, −1 = right. */
  steer: number;
  handbrake: boolean;
  /** Held: sprint, wheelie, hop on a short press, the tipper's bed (two-wheelers and work vehicles, src/vehicles). */
  extra?: boolean;
  /** −1..1: up and down (helicopter). */
  rise?: number;
  /** `steer` comes from a stick: see EASY.stick. */
  stick?: boolean;
}

/** `Car.square`: radians per second for each radian it is out, and how fast that may change (radians per second squared). */
const SQUARE = { rate: 3.5, most: 7 };

/** Where a car was and how it moved, to put it back there. */
export interface CarMoment {
  at: { x: number; y: number; z: number };
  turn: { x: number; y: number; z: number; w: number };
  vel: { x: number; y: number; z: number };
  spin: { x: number; y: number; z: number };
  /** How fast the wheels turned (m/s at the tyre). */
  rolls: number;
}

/** What all cars share. Everything that differs from car to car is in profiles.ts. */
export const CAR = {
  /** Centre of mass below the middle of the body: the main guard against rolling over. */
  comY: -0.5,
  /** For 1200 kg; grows with the weight. */
  inertia: { x: 1700, y: 2000, z: 450 },
  halfExtents: { x: 0.9, y: 0.4, z: 2.0 },
  /** Body centre above the ground when standing. */
  rideHeight: 0.8,
  sideFriction: 1.0,
  /**
   * Tyres hold `profile.grip · grip ^ power`, front and rear: nothing changes on asphalt (grip 1), but on
   * gravel (0.7) or grass (0.6) the rear lets go before the front, so the tail swings round.
   */
  gripPower: { front: 1, rear: 2.5 },
  /**
   * How much of what rain and snow take from the road arrives at the player's vehicle: 0 = none, 1 = all of it, as for
   * the rivals. Both axles, the brakes and the lock the driver gets lose the same share, so the tail does not come round.
   */
  weatherGrip: 1,
  handbrake: 70,
  rollingBrake: 1.5,
  /** Foot off the gas: the engine slows the car. */
  engineBrake: 2.6,
  /** Slower than this (m/s) with nothing pressed, the car is held, also on a slope. */
  holdBelow: 0.8,
  /** The front wheels never turn less than this, however fast the car is. */
  steerMin: 0.012,
  /** Lock allowed beyond what the tyres can use: a little bite into understeer. */
  steerMargin: 1.35,
  /** m/s at which the full lock has halved: calm steering in town. Below walking pace (2.5 to 4.5 m/s) the lock opens up fully, for parking and tight turns. */
  steerCalm: 6.5,
  steerRate: 3.2, // radians per second at the wheels
  /** Share of the slide angle the front wheels turn into by themselves, so that a slide does not end in a spin. */
  catchSlide: 0.4,
  /** On loose ground the tail comes out further: radians more per share of grip that is missing. */
  slideLoose: 0.5,
  /** How firmly the tail is held at `profile.slideLimit`. */
  slideHold: 14,
  /** Handbrake and gas at full lock: the car spins on the spot, this fast (radians per second) … */
  donutRate: 2.6,
  /** … as long as it is slower than this (m/s). */
  donutSpeed: 9,
  angularDamping: 0.6,
  /** Air pressing the car down: share of its weight at 40 m/s, growing with the square of the speed up to twice that. Keeps the wheels on bumpy roads. */
  downforce: 0.3,
  /** The ordinary car's, for code that only wants to know "a car's speed". */
  maxSpeed: PROFILES.estate.maxSpeed,
  maxReverse: PROFILES.estate.maxReverse,
};

/**
 * A helping hand at the wheel, for the free-roam game (an arcade racer, not a simulation; it sets `on`). Off, the car
 * drives exactly as before. `fast` below = 0 at 22 km/h … 1 at 144 km/h: it helps from town speed on.
 */
export const EASY = {
  on: false,
  /** Seconds a held key takes to full lock: standing … fast. A tap at speed is a lane change, not a swerve. */
  rampSlow: 0.1,
  rampFast: 0.42,
  /** Letting go, or steering the other way, is quick at any speed (per second). */
  back: 7,
  /** Share of what the tyres can take that a held key asks for when fast (standing: `CAR.steerMargin`): the car is never steered past its grip. */
  marginFast: 0.82,
  /** What is left of a profile's power slide and lift-off slide: the tail stays in line unless the handbrake calls it. */
  loose: 0.4,
  /** The slide angle at which the tail is held shrinks to this share when fast. */
  holdFast: 0.45,
  /**
   * A stick is not a key: up to `fine` of its way it asks for 0 … all the tyres take (a little of it holds the car
   * neatly in a bend); the rest of the way it turns in steeper than the tyres take, up to `steep` times, and lets
   * the tail go as a held handbrake would not have to: full stick is for drifting.
   */
  stick: { fine: 0.72, steep: 2.1, /** Share of the rear grip that goes at full stick. */ tail: 0.45 },
};

/**
 * Slides that last (switch `longSlides`). A pulled handbrake CALLS a slide: for a while after it the hand that holds the
 * tail is softer and comes later. Without that call (gas or a full stick alone) the tail is held as firmly as ever; held
 * softly all the time, seven of the fast cars turned round on a dry road with the stick at its end. The front wheels
 * catch more of any slide by themselves, so it stays easy to hold.
 */
export const LONG = {
  on: isOn('longSlides'),
  hold: 3,
  catch: 0.75,
  /** Times `profile.slideLimit`, and never more radians than this. */
  limit: 1.6,
  most: 0.72,
  /** Seconds a call lasts after letting go of the handbrake, and until it is forgotten. */
  lasts: 0.8,
  fades: 0.6,
  /** Ground grip at which nothing of it is left (1 = all of it): on wet and loose ground a slide is long anyway. */
  loose: 0.7,
};

/** The body of an ordinary car; `profile.frame` replaces it for everything of another size. */
export function frameOf(p: CarProfile): Frame {
  if (p.frame) return p.frame;
  const heavy = p.mass / 1200;
  return { half: CAR.halfExtents, rideHeight: CAR.rideHeight, comY: CAR.comY, inertia: { x: CAR.inertia.x * heavy, y: CAR.inertia.y * heavy, z: CAR.inertia.z * heavy } };
}

export interface Pose {
  x: number;
  y: number;
  z: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
}

const NONE: readonly number[] = [];
/**
 * A flat tyre: the wheel stands `sinks` metres lower and holds `grip` of what it did; the car pulls to its side (share of the lock it
 * has at this speed: a front one, a rear one), answers the wheel later, and with so many flat ones runs no faster than `tops`, m/s.
 */
export const FLAT = { sinks: 0.055, grip: 0.62, pull: { front: 0.26, rear: 0.1 }, slower: 0.35, tops: [Infinity, 27, 21, 16, 12] } as const;

/** m/s lost within one step: only a wall does that. */
const WALL_BLOW = 8;

/**
 * Hooked: he gives gas, but with two wheels or fewer on the ground it stays within `within` metres for `after` seconds, or rides
 * along on top for `rides` seconds. Then it slides off, `reach` metres at most, to where `room` metres are free round it.
 */
const HOOK = { after: 1, rides: 2.2, gas: 0.3, within: 0.4, level: 1.5, reach: 3.8, room: 0.4, speed: 3, most: 1.8 };

/** No ditch, bank or steep edge within 3 m, on the storey of the height `from`. */
export function isLevelGround(groundAt: GroundAt, x: number, z: number, from?: number): boolean {
  const g = groundAt(x, z, from);
  if (g === null) return false;
  for (const [dx, dz] of [[3, 0], [-3, 0], [0, 3], [0, -3], [2, 2], [-2, 2], [2, -2], [-2, -2]] as const) {
    const h = groundAt(x + dx, z + dz, from);
    if (h === null || Math.abs(h - g) > 0.4) return false;
  }
  return true;
}

export const yawQuat = (heading: number): { x: number; y: number; z: number; w: number } => ({ x: 0, y: Math.sin(heading / 2), z: 0, w: Math.cos(heading / 2) });

export class Car {
  readonly body: RAPIER.RigidBody;
  readonly frame: Frame;
  /** Highest place above the terrain where the vehicle can sensibly be; above it the numbers blew up. */
  protected ceiling = 60;
  /** It hangs on a rope (src/vehicles/air/winch.ts): no spot to hold on to, no righting, no height too great. */
  hangs = false;
  private brakes: { hand: number; rolling: number; engine: number };
  /** The lower body; it carries the weight. */
  readonly collider: RAPIER.Collider;
  /** After the last step: m/s over the ground and downwards, turning about x and z. */
  private lastStep = { flat: 0, y: 0, pitch: 0, roll: 0 };
  /** Cabin and whatever else stands on it: solid, without weight. */
  readonly upper: readonly RAPIER.Collider[];
  readonly vehicle: RAPIER.DynamicRayCastVehicleController;
  steer = 0;
  /** The steering asked for, eased in (see EASY); −1 … 1. */
  private wheelIn = 0;
  /** Share of the engine's pull that is left: 1 = sound, 0 = the engine is dead (src/game/street/damage.ts). */
  power = 1;
  /** Factor on the pedal's braking force (tuned brakes). */
  brakeBoost = 1;
  /** Seconds the car has been lying on its side or roof. */
  tiltedFor = 0;
  /** Last pose that was upright with wheels on the ground. */
  /** `y`: height of the road there, so that a car on a bridge comes back onto the bridge. */
  safe: { x: number; z: number; heading: number; y?: number };
  recoveries = 0;
  /** Metres it is drawn lower than it stands: it is in the water (src/water/afloat.ts). */
  sunk = 0;
  /** Dents and worse, kept and saved; it only counts behind the switch `crash` (src/crash/). */
  damage: Damage | null = null;
  /** The wheels as they stand: which of them are flat. */
  private flats: readonly number[] = [];
  /** Paint, plate and bus line of this one vehicle, saved with it; null = as its kind comes. */
  look: VehicleLook | null = null;
  /** The blue lamps flash, on vehicles that have some. */
  beacon = false;
  /** How well tyres hold at a point: 1 = dry asphalt. Set by Player from World; default: asphalt everywhere. */
  gripAt: (x: number, z: number) => number = () => 1;
  /** What the weather leaves of that at a point: 1 = dry. Apart from `gripAt`, because loose ground lets the tail go and rain does not. */
  weatherAt: (x: number, z: number) => number = () => 1;
  /** The share that really arrives there (`CAR.weatherGrip`). */
  protected skyAt(x: number, z: number): number {
    return 1 - CAR.weatherGrip * (1 - this.weatherAt(x, z));
  }
  /** That share at the vehicle's middle in this step: for the brakes and the lock. Each wheel takes its own. */
  protected sky = 1;
  private safeTimer = 0;
  /** Vehicles that stand on four wheels: they come free when they lie on a guard rail or a wall. */
  protected unhooks = true;
  private hookedFor = 0;
  private hookedAt: { x: number; z: number; since: number } | null = null;
  /** Where it slides off to, and the seconds it has left for that. */
  private off: { x: number; z: number; y: number; left: number } | null = null;
  /** Where the car righted itself last, until it has driven on level ground again. */
  private rightedAt: { x: number; z: number } | null = null;
  private prev: Pose;
  private curr: Pose;

  constructor(
    protected physics: Physics,
    protected groundAt: GroundAt,
    x: number,
    z: number,
    heading: number,
    readonly profile: CarProfile = PROFILES.estate,
  ) {
    this.frame = frameOf(profile);
    this.brakes = profile.brakes ?? { hand: CAR.handbrake, rolling: CAR.rollingBrake, engine: CAR.engineBrake };
    const { half, inertia } = this.frame;
    const y = (groundAt(x, z) ?? 0) + this.frame.rideHeight + 0.15;
    this.body = physics.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(x, y, z)
        .setRotation(yawQuat(heading))
        .setAngularDamping(CAR.angularDamping)
        .setCcdEnabled(true)
        .setCanSleep(false),
    );
    // the solid body is cut to the metal one sees (src/vehicles/solids.ts); weight and balance stay those of the block
    const [lower = RAPIER.ColliderDesc.cuboid(half.x, half.y, half.z), ...rest] = solidOf(profile.id, this.frame.rideHeight);
    this.collider = physics.world.createCollider(
      lower
        .setMassProperties(profile.mass, { x: 0, y: this.frame.comY, z: this.frame.comZ ?? 0 }, inertia, { x: 0, y: 0, z: 0, w: 1 })
        .setFriction(0.4)
        .setRestitution(0.05)
        .setCollisionGroups(groups(G_CAR, G_ALL)),
      this.body,
    );
    this.upper = rest.map((d) => physics.world.createCollider(d.setDensity(0).setFriction(0.4).setRestitution(0.05).setCollisionGroups(groups(G_CAR, G_ALL)), this.body));
    this.vehicle = physics.world.createVehicleController(this.body);
    this.vehicle.indexUpAxis = 1;
    this.vehicle.setIndexForwardAxis = 2;
    const { suspension } = profile;
    profile.wheels.forEach((w, i) => {
      this.vehicle.addWheel(w, { x: 0, y: -1, z: 0 }, { x: 1, y: 0, z: 0 }, suspension.rest, profile.wheelRadius);
      this.vehicle.setWheelSuspensionStiffness(i, suspension.stiffness);
      this.vehicle.setWheelSuspensionCompression(i, suspension.compression);
      this.vehicle.setWheelSuspensionRelaxation(i, suspension.relaxation);
      this.vehicle.setWheelMaxSuspensionForce(i, suspension.maxForce);
      this.vehicle.setWheelFrictionSlip(i, profile.grip);
      this.vehicle.setWheelSideFrictionStiffness(i, CAR.sideFriction);
    });
    // at top speed the engine has just enough power for the air and the wheels that only roll along
    const rolling = profile.driven === 'all' ? 0 : (this.brakes.rolling * 2) / FIXED_DT;
    this.drag = (profile.power / profile.maxSpeed - rolling) / profile.maxSpeed ** 2;
    this.wheelbase = profile.wheels[2]!.z - profile.wheels[0]!.z;
    this.safe = { x, z, heading };
    this.curr = this.readPose();
    this.prev = { ...this.curr };
  }

  /** Body centre above the ground when standing. */
  get rideHeight(): number {
    return this.frame.rideHeight;
  }

  /** Newtons the engine gives at `t` 0..1 of the pedal. */
  protected engineForce(t: number, speed: number): number {
    return t * Math.min(this.profile.pull, this.profile.power / Math.max(1, speed));
  }

  /** Takes the car out of the physics world. The object must not be used afterwards. */
  dispose(): void {
    this.physics.world.removeVehicleController(this.vehicle);
    this.physics.world.removeRigidBody(this.body);
  }

  /** Cheat: no air drag, and the engine pulls at any speed as hard as at the start. */
  unlimited = false;
  /** For the lamps: the driver is braking / has reverse engaged / has pulled the handbrake. */
  braking = false;
  reversing = false;
  handbrake = false;
  /** What the driver asks of the engine, −1..1. For the sound. */
  throttle = 0;
  /** Metres per second the driven wheels turn faster than the road goes by (burn-out, power slide). For drawing. */
  wheelSpin = 0;
  /** How the drawn body leans: radians, roll positive = to the right side down, pitch positive = nose up. */
  readonly lean = { roll: 0, pitch: 0 };
  protected leanRate = { roll: 0, pitch: 0 };
  protected lastVel = { x: 0, y: 0, z: 0 };
  private wheelbase: number;
  /** Air: Newtons per (m/s)². It alone sets the top speed, so the last km/h come slowly. */
  private drag: number;
  /** Where the car stands with its brakes on. */
  protected anchor: { x: number; z: number } | null = null;
  /** The handbrake works on the rear axle. */
  readonly rearLock = new AxleLock();
  /** Seconds since the handbrake called a slide (LONG). */
  private sinceCall = Infinity;
  /** Grip of the ground under the rear wheels in the last step. */
  private rearGround = 1;

  /** Is the wheel one the engine turns? */
  isDriven(wheel: number): boolean {
    return this.profile.driven === 'all' || (this.profile.driven === 'front') === wheel < 2;
  }

  /** How far the tail is out: angle from the nose to where the rear axle really goes, positive = to the left; 0 in clean cornering, when slow and in reverse. */
  slipAngle(): number {
    const v = this.body.linvel();
    const f = this.forward();
    const along = v.x * f.x + v.z * f.z;
    if (along < 3) return 0;
    const swing = this.body.angvel().y * this.profile.wheels[2]!.z;
    return Math.atan2(v.x * f.z - v.z * f.x - swing, along);
  }

  /** Call once per fixed step, BEFORE the physics step. `controls` null = parked with the brake on. */
  fixedUpdate(controls: CarControls | null, dt: number): void {
    this.deflate(this.damage?.flat ?? NONE);
    const p = this.profile;
    const speed = this.forwardSpeed();
    const abs = Math.abs(speed);
    const here = this.body.translation();
    this.sky = this.skyAt(here.x, here.z);
    const pedal = p.brake * this.sky;
    const t = controls ? clamp(controls.throttle, -1, 1) : 0;
    const asked = controls ? clamp(controls.steer, -1, 1) : 0;
    const fast = EASY.on ? clamp((abs - 6) / 34, 0, 1) : 0;
    if (EASY.on) {
      const rate = asked === 0 || asked * this.wheelIn < 0 ? EASY.back : 1 / (EASY.rampSlow + (EASY.rampFast - EASY.rampSlow) * fast);
      // the hand is the ramp. (The pad takes a quarter off the stick's way at top speed, src/player/pad.ts `steerAtSpeed`; that is put back
      // here, where the speed is handled anyway, so that full stick is full stick at any speed.)
      if (controls?.stick) this.wheelIn += (clamp(asked / (1 - 0.25 * clamp(abs / p.maxSpeed, 0, 1)), -1, 1) - this.wheelIn) * Math.min(1, dt * 14);
      else this.wheelIn += clamp(asked - this.wheelIn, -rate * dt, rate * dt);
    } else this.wheelIn = asked;
    // a stick beyond its fine part: 0 … 1 of the way to full
    const steep = EASY.on && controls?.stick ? clamp((Math.abs(this.wheelIn) - EASY.stick.fine) / (1 - EASY.stick.fine), 0, 1) : 0;
    const wheel = EASY.on && controls?.stick ? clamp(this.wheelIn / EASY.stick.fine, -1, 1) : this.wheelIn;
    const loose = EASY.on && !controls?.handbrake ? EASY.loose + (1 - EASY.loose) * steep : 1;
    this.throttle = t;
    this.handbrake = !!controls?.handbrake;
    this.braking = !!controls && ((t < 0 && speed > 0.8) || (t > 0 && speed < -0.8) || this.handbrake);
    this.reversing = !!controls && ((t < 0 && speed <= 0.8) || speed < -0.8);
    let engine = 0;
    let brake = t === 0 ? this.brakes.engine : this.brakes.rolling;
    let rearBrake = 0;
    let rearGrip = 1;
    let steerTarget = 0;
    let spin = 0;

    if (!controls) {
      brake = abs < 3 ? this.brakes.hand : pedal * 0.5;
    } else {
      if (t > 0) {
        if (speed < -0.8) brake = Math.max(this.brakes.rolling, t * pedal * this.brakeBoost);
        else engine = this.unlimited ? t * p.pull : this.engineForce(t, speed);
      } else if (t < 0) {
        if (speed > 0.8) brake = Math.max(this.brakes.rolling, -t * pedal * this.brakeBoost); // as hard as the pedal is pressed
        else engine = t * p.pull * 0.5 * clamp((p.maxReverse + speed) / 1.5, 0, 1);
      } else if (abs < CAR.holdBelow) {
        brake = this.brakes.hand;
      }
      engine *= this.power;
      if (this.flats.length) engine *= clamp((FLAT.tops[this.flats.length]! - abs) / 4, 0, 1);
      if (this.handbrake) {
        rearGrip = p.handbrakeGrip;
        if (t > 0.6 && abs < 1.5 && Math.abs(wheel) < 0.3 && !p.noDonut) {
          // burn-out: the brakes hold the car while the driven wheels spin
          brake = this.brakes.hand;
          engine = 0;
          spin = 14 * t;
        } else if (t > 0.3 && abs < CAR.donutSpeed && !p.noDonut) {
          // donut: the driven wheels spin, the tail goes round the nose
          engine *= 0.45;
          spin = 9 * t;
          rearGrip *= 0.6;
          this.turnTowards(wheel * CAR.donutRate * t, 10 * dt);
        } else {
          rearBrake = this.brakes.hand;
          // pulled straight ahead it is a brake; in a turn, or once sliding, it lets the tail go
          const turning = clamp(Math.abs(wheel) * 2 + Math.abs(this.slipAngle()) * 3, 0, 1);
          rearGrip += (1 - rearGrip) * (1 - turning);
          brake = Math.max(brake, pedal * 0.6 * (1 - turning));
        }
      } else if (t > 0 && speed > -0.8) {
        const hard = t * Math.min(1, p.power / Math.max(1, speed) / p.pull);
        if (p.driven !== 'front') rearGrip = 1 - p.powerSlide * loose * hard * Math.min(1, Math.abs(wheel) * 1.5) * clamp(1.4 - speed / 50, 0.4, 1);
        if (speed < 7) spin = (t > 0.9 ? 4 : 0) * (1 - Math.max(0, speed) / 7);
      } else if (p.liftSlide) rearGrip = 1 - p.liftSlide * loose * Math.min(1, Math.abs(wheel) * 1.5) * clamp((speed - 9) / 9, 0, 1);

      // a stick pushed all the way asks for a drift: the tail gives a little, whatever drives the car
      if (steep > 0 && !this.handbrake && abs > 6) rearGrip = Math.min(rearGrip, 1 - EASY.stick.tail * steep);
      // as much lock as the tyres can use at this speed, and more to catch a slide
      const usable = Math.atan((this.wheelbase * p.grip * this.sky * 9.81) / Math.max(1, speed * speed)) * (controls?.stick && EASY.on ? 1 + (EASY.stick.steep - 1) * steep : CAR.steerMargin + (EASY.marginFast - CAR.steerMargin) * fast);
      const slip = this.slipAngle();
      let lock = clamp(usable, CAR.steerMin, p.steerLock / (1 + (abs / CAR.steerCalm) * clamp((abs - 2.5) / 2, 0, 1)));
      if (wheel * slip > 0) lock = Math.min(p.steerLock, lock + Math.abs(slip));
      steerTarget = wheel * lock;
      if (!this.handbrake && Math.abs(slip) > 0.06) steerTarget = clamp(steerTarget + slip * (LONG.on ? LONG.catch : CAR.catchSlide), -p.steerLock, p.steerLock);
      this.sinceCall = this.handbrake ? 0 : this.sinceCall + dt;
      // 0 = held firmly … 1 = the slide the handbrake called runs its course
      const called = LONG.on ? clamp((LONG.lasts + LONG.fades - this.sinceCall) / LONG.fades, 0, 1) * clamp((this.rearGround - LONG.loose) / (1 - LONG.loose), 0, 1) : 0;
      const limit = p.slideLimit + (Math.max(p.slideLimit, Math.min(LONG.most, p.slideLimit * LONG.limit)) - p.slideLimit) * called;
      const over = Math.abs(slip) - limit * (1 - (1 - EASY.holdFast) * fast * (1 - steep)) - (1 - this.rearGround) * CAR.slideLoose;
      if (!this.handbrake && over > 0 && this.wheelsOnGround() > 2) {
        const yaw = this.body.angvel().y;
        const back = Math.sign(slip);
        const rate = Math.min(0.8, over * 2.5);
        if (yaw * back < rate) this.turnTowards(back * rate, (CAR.slideHold + (LONG.hold - CAR.slideHold) * called) * Math.min(1, over * 5) * dt);
      }
    }
    if (controls && this.flats.length) {
      const side = this.flats.reduce((sum, i) => sum + (i % 2 ? -1 : 1) * (i < 2 ? FLAT.pull.front : FLAT.pull.rear), 0);
      const lock = clamp(Math.atan((this.wheelbase * p.grip * this.sky * 9.81) / Math.max(1, speed * speed)), CAR.steerMin, p.steerLock);
      steerTarget = clamp(steerTarget + side * lock * clamp(speed / 6, 0, 1), -p.steerLock, p.steerLock);
      const over = abs - FLAT.tops[this.flats.length]!;
      const { x, y, z } = this.body.linvel();
      if (over > 0) this.body.setLinvel({ x: x * (1 - (Math.min(3.5, over) * dt) / abs), y, z: z * (1 - (Math.min(3.5, over) * dt) / abs) }, true);
    }
    const lockGrip = this.rearLock.step(this.handbrake, rearGrip, dt);
    rearGrip = this.handbrake ? lockGrip : Math.min(rearGrip, lockGrip);
    const v = this.body.linvel();
    const air = this.unlimited ? 0 : this.drag * Math.hypot(v.x, v.y, v.z) * dt;
    this.body.applyImpulse({ x: -v.x * air, y: -v.y * air, z: -v.z * air }, true);
    if (this.wheelsOnGround() > 0) {
      const press = CAR.downforce * Math.min(2, (speed / 40) ** 2);
      this.body.applyImpulse({ x: 0, y: -press * p.mass * 9.81 * dt, z: 0 }, true);
    }
    const maxStep = CAR.steerRate * dt * (1 - FLAT.slower * this.flats.filter((i) => i < 2).length);
    this.steer += clamp(steerTarget - this.steer, -maxStep, maxStep);
    this.wheelSpin += (spin - this.wheelSpin) * Math.min(1, dt * 8);

    const driven = p.driven === 'all' ? 4 : 2;
    for (let i = 0; i < 4; i++) {
      const front = i < 2;
      this.vehicle.setWheelSteering(i, front ? this.steer : 0);
      this.vehicle.setWheelEngineForce(i, this.isDriven(i) ? engine / driven : 0);
      this.vehicle.setWheelBrake(i, this.isDriven(i) && engine !== 0 ? 0 : Math.max(brake, front ? 0 : rearBrake));
      const at = this.vehicle.wheelContactPoint(i);
      const hold = at ? this.gripAt(at.x, at.z) : 1;
      if (i === 3) this.rearGround = hold;
      const ground = hold ** (front ? CAR.gripPower.front : CAR.gripPower.rear);
      this.vehicle.setWheelFrictionSlip(i, p.grip * ground * (at ? this.skyAt(at.x, at.z) : 1) * (front ? 1 : rearGrip) * (this.flats.includes(i) ? FLAT.grip : 1));
    }
    // wheel rays must not hit the person standing next to (or "in") the car, nor drive up an invisible barrier
    this.vehicle.updateVehicle(dt, undefined, groups(G_ALL, G_ALL & ~G_WALKER & ~G_CAR & ~G_BARRIER & ~G_KERB_FACE));
    this.hold(engine === 0 && brake >= this.brakes.hand || (this.handbrake && engine === 0));
  }

  /** Wheels lose their air, or get it back with the repair. */
  private deflate(flat: readonly number[]): void {
    if (flat === this.flats) return;
    this.flats = flat;
    for (let i = 0; i < 4; i++) this.vehicle.setWheelRadius(i, this.profile.wheelRadius - (flat.includes(i) ? FLAT.sinks : 0));
  }

  /**
   * Brakes alone let the car creep down a slope by a few centimetres per second (the solver adds one step of
   * gravity after the tyres). A car at rest with its brakes on is tied to its spot, until something pushes it hard.
   */
  protected hold(braked: boolean): void {
    const v = this.body.linvel();
    const p = this.body.translation();
    if (!braked || this.hangs || Math.hypot(v.x, v.z) > 0.4 || this.wheelsOnGround() < 3) this.anchor = null;
    else if (!this.anchor || Math.hypot(this.anchor.x - p.x, this.anchor.z - p.z) > 0.1) this.anchor = { x: p.x, z: p.z };
    if (this.anchor) this.body.setLinvel({ x: (this.anchor.x - p.x) * 6, y: v.y, z: (this.anchor.z - p.z) * 6 }, true);
  }

  /** Brings the turning speed about the upright axis closer to a wanted one, by at most `most` radians per second. */
  protected turnTowards(rate: number, most: number): void {
    const w = this.body.angvel();
    this.body.setAngvel({ x: w.x, y: w.y + clamp(rate - w.y, -most, most), z: w.z }, true);
  }

  /** The body hangs on soft springs above the wheels: it follows the acceleration a moment later. Drawing only. */
  protected updateLean(dt: number): void {
    const v = this.body.linvel();
    const f = this.forward();
    const ax = (v.x - this.lastVel.x) / dt / 9.81;
    const az = (v.z - this.lastVel.z) / dt / 9.81;
    this.lastVel = { x: v.x, y: v.y, z: v.z };
    const grounded = this.wheelsOnGround() > 1;
    const along = grounded ? clamp(ax * f.x + az * f.z, -1.6, 1.6) : 0;
    const left = grounded ? clamp(ax * f.z - az * f.x, -1.6, 1.6) : 0;
    const { roll, pitch } = this.profile.lean;
    // pushed to the left by the tyres, the body leans to the right
    for (const [key, target] of [['roll', left * roll], ['pitch', along * pitch]] as const) {
      this.leanRate[key] += ((target - this.lean[key]) * 110 - this.leanRate[key] * 11) * dt;
      this.lean[key] += this.leanRate[key] * dt;
    }
  }

  /** A blow: the body dips on its springs, against the change of speed it brought (m/s ahead and to the left). */
  nod(ahead: number, left: number): void {
    const { roll, pitch } = this.profile.lean;
    this.leanRate.pitch += clamp(ahead, -15, 15) * pitch * 3;
    this.leanRate.roll += clamp(left, -15, 15) * roll * 3;
  }

  /**
   * A wall that takes much speed at once must not also throw the car down or over: the ground is thin, and with a nose
   * that tapers it was pushed right through it (Sportwagen, 250 km/h, head-on). It may still be turned about the upright.
   */
  private holdDown(): void {
    const { x, y, z } = this.body.linvel();
    const w = this.body.angvel();
    const was = this.lastStep;
    this.lastStep = { flat: Math.hypot(x, z), y: Math.min(0, y), pitch: w.x, roll: w.z };
    if (was.flat - this.lastStep.flat <= WALL_BLOW) return;
    if (y < was.y) this.body.setLinvel({ x, y: was.y, z }, true);
    this.body.setAngvel({ x: was.pitch, y: w.y, z: was.roll }, true);
    this.lastStep = { ...was, flat: this.lastStep.flat };
  }

  /** Call once per fixed step, AFTER the physics step. Returns true when the car righted itself. */
  afterStep(dt: number): boolean {
    this.holdDown();
    this.prev = this.curr;
    this.curr = this.readPose();
    this.updateLean(dt);
    const p = this.curr;
    const up = this.upY();
    const g = this.groundAt(p.x, p.z, p.y - this.rideHeight);
    let righted = false;
    if (this.hangs && Number.isFinite(p.x + p.y + p.z)) return false;

    if (!Number.isFinite(p.x + p.y + p.z) || g === null || p.y < g - 1.5 || p.y > g + this.ceiling) {
      this.recover(); // fell through, left the area or the numbers blew up
      righted = true;
    } else {
      // on its side or roof, or wedged at an angle and going nowhere
      const lying = up < 0.35 || (up < 0.85 && this.speed() < 0.6);
      this.tiltedFor = lying ? this.tiltedFor + dt * (up < 0.35 ? 1 : 0.5) : 0;
      if (this.tiltedFor > 1.2) {
        // it fell over again right where it was righted (a bank): onto the nearest level ground instead
        const again = this.rightedAt && Math.hypot(p.x - this.rightedAt.x, p.z - this.rightedAt.z) < 4;
        this.rightedAt = again ? null : { x: p.x, z: p.z };
        const floor = p.y - this.rideHeight;
        if (!again) this.placeUpright(p.x, p.z, this.heading(), floor);
        else if (floor - g > 1.5) this.recover(); // on a deck: level ground would be the street below
        else {
          const spot = this.levelSpot(p.x, p.z, floor);
          this.placeUpright(spot.x, spot.z, this.heading(), spot.y);
        }
        righted = true;
      }
      if (this.unhooks && !lying) this.comeFree(dt);
      else [this.hookedFor, this.hookedAt, this.off] = [0, null, null];
      this.safeTimer += dt;
      if (this.safeTimer > 0.5 && this.onSafeGround()) {
        this.safeTimer = 0;
        this.rightedAt = null;
        this.safe = { x: p.x, z: p.z, heading: this.heading(), y: p.y - this.rideHeight };
      }
    }
    return righted;
  }

  /**
   * A car that came down on a guard rail lies there upright with its wheels in the air: it neither drives nor counts as
   * fallen over. It slides off sideways, to the side it came from if that is not much further.
   */
  private comeFree(dt: number): void {
    const p = this.curr;
    if (this.off) {
      const [dx, dz] = [this.off.x - p.x, this.off.z - p.z];
      const way = Math.hypot(dx, dz);
      this.off.left -= dt;
      if (way < 0.15) this.off = null;
      else if (this.off.left > 0) {
        const k = Math.min(HOOK.speed, way * 6) / way;
        // lifted a little first, so that it does not scrape along what it lies on
        this.body.setLinvel({ x: dx * k, y: this.off.left > HOOK.most - 0.3 ? 0.6 : this.body.linvel().y, z: dz * k }, true);
        // and levelled: leaning on the rail it would only slide along it
        const [q, turning] = [this.body.rotation(), this.body.angvel().y];
        this.body.setAngvel({ x: -8 * (q.y * q.z + q.w * q.x), y: turning * 0.9, z: 8 * (q.x * q.y - q.w * q.z) }, true);
      } else {
        this.body.setTranslation({ x: this.off.x, y: this.off.y + this.rideHeight + 0.1, z: this.off.z }, true);
        this.body.setRotation(yawQuat(this.heading()), true);
        this.off = null;
      }
      return;
    }
    if (Math.abs(this.throttle) <= HOOK.gas || this.wheelsOnGround() > 2 || Math.abs(this.body.linvel().y) > HOOK.level) {
      [this.hookedFor, this.hookedAt] = [0, null];
      return;
    }
    this.hookedFor += dt;
    if (!this.hookedAt || Math.hypot(this.hookedAt.x - p.x, this.hookedAt.z - p.z) > HOOK.within) this.hookedAt = { x: p.x, z: p.z, since: this.hookedFor };
    if (this.hookedFor - this.hookedAt.since < HOOK.after && this.hookedFor < HOOK.rides) return;
    [this.hookedFor, this.hookedAt] = [0, null];
    this.off = this.beside();
  }

  /** The nearest free ground for a hooked car, on about the same height. */
  private beside(): { x: number; z: number; y: number; left: number } | null {
    const p = this.curr;
    const { rideHeight } = this.frame;
    const half = { x: this.frame.half.x + HOOK.room, y: this.frame.half.y, z: this.frame.half.z + HOOK.room };
    const floor = p.y - rideHeight;
    let [best, least] = [null as { x: number; z: number; y: number; left: number } | null, Infinity];
    for (let r = 0.4; r <= HOOK.reach; r += 0.2) {
      for (let a = 0; a < 16; a++) {
        const [dx, dz] = [Math.cos(a * 0.3927) * r, Math.sin(a * 0.3927) * r];
        const cost = r + (dx * (this.safe.x - p.x) + dz * (this.safe.z - p.z) < 0 ? 1 : 0);
        if (cost >= least) continue;
        const y = this.groundAt(p.x + dx, p.z + dz, floor);
        if (y === null || Math.abs(y - floor) > 1.2 || !this.physics.standsFree(p.x + dx, y + rideHeight + 0.1, p.z + dz, half, yawQuat(this.heading()))) continue;
        [best, least] = [{ x: p.x + dx, z: p.z + dz, y, left: HOOK.most }, cost];
      }
    }
    return best;
  }

  /**
   * True where it is worth coming back to with R: upright, all wheels down and the
   * ground around the car nearly level — not in a ditch, on a bank or against a wall.
   */
  onSafeGround(): boolean {
    if (this.upY() < 0.97 || this.wheelsOnGround() < 4) return false;
    const p = this.body.translation();
    return isLevelGround(this.groundAt, p.x, p.z, p.y - this.rideHeight);
  }

  /** The nearest level ground with room for a car, at least 4 m away; the last safe position if there is none within 40 m. */
  protected levelSpot(x: number, z: number, floor?: number): { x: number; z: number; y?: number } {
    for (let r = 4; r <= 40; r += 3) {
      for (let a = 0; a < 12; a++) {
        const at = { x: x + Math.cos(a * 0.5236) * r, z: z + Math.sin(a * 0.5236) * r };
        const { half, rideHeight } = this.frame;
        if (!isLevelGround(this.groundAt, at.x, at.z, floor)) continue;
        const y = this.groundAt(at.x, at.z, floor)!;
        if (this.physics.boxFits(at.x, y + rideHeight + 0.1, at.z, half, yawQuat(this.heading()))) return y === this.groundAt(at.x, at.z) ? at : { ...at, y };
      }
    }
    return this.safe;
  }

  /** The middle of the body where it last stood. */
  lastRest(): { x: number; y: number; z: number } {
    const { x, z, y } = this.safe;
    return { x, z, y: (y ?? this.groundAt(x, z) ?? 0) + this.rideHeight };
  }

  /** R key: upright at the last safe position. */
  recover(): void {
    this.placeUpright(this.safe.x, this.safe.z, this.safe.heading, this.safe.y);
  }

  /** With `nearY`: on the floor nearest to that height (a bridge deck, a tunnel), else on the topmost street or the terrain. */
  placeUpright(x: number, z: number, heading: number, nearY?: number): void {
    let g = this.groundAt(x, z, nearY);
    if (g === null) {
      if (x !== this.safe.x || z !== this.safe.z) this.recover();
      return;
    }
    if (nearY !== undefined) g = Math.max(g, floorNear(this.physics, x, z, nearY) ?? g);
    this.body.setTranslation({ x, y: g + this.rideHeight + 0.25, z }, true);
    this.body.setRotation(yawQuat(heading), true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.steer = 0;
    this.wheelSpin = 0;
    this.rearLock.reset();
    this.sinceCall = Infinity;
    this.anchor = null;
    this.lastVel = { x: 0, y: 0, z: 0 };
    this.tiltedFor = 0;
    this.recoveries++;
    this.curr = this.readPose();
    this.prev = { ...this.curr };
  }

  /** This moment of the drive, to come back to (`goBack`). */
  moment(): CarMoment {
    const copy = ({ x, y, z }: { x: number; y: number; z: number }): { x: number; y: number; z: number } => ({ x, y, z });
    const q = this.body.rotation();
    return { at: copy(this.body.translation()), turn: { x: q.x, y: q.y, z: q.z, w: q.w }, vel: copy(this.body.linvel()), spin: copy(this.body.angvel()), rolls: this.wheelSpin };
  }

  /** Back to an earlier moment of this vehicle, as fast as it was then. */
  goBack(m: CarMoment): void {
    this.placeUpright(m.at.x, m.at.z, Math.atan2(2 * (m.turn.x * m.turn.z + m.turn.w * m.turn.y), 1 - 2 * (m.turn.x * m.turn.x + m.turn.y * m.turn.y)), m.at.y - this.rideHeight);
    this.body.setTranslation(m.at, true);
    this.body.setRotation(m.turn, true);
    this.body.setLinvel(m.vel, true);
    this.body.setAngvel(m.spin, true);
    this.wheelSpin = m.rolls;
    this.lastVel = { ...m.vel };
    this.lastStep = { flat: Math.hypot(m.vel.x, m.vel.z), y: Math.min(0, m.vel.y), pitch: m.spin.x, roll: m.spin.z };
    this.curr = this.readPose();
    this.prev = { ...this.curr };
  }

  /**
   * In the air: a hand under the car that turns it softly until its roof points along `up` (a unit vector), so that it
   * comes down on its wheels. Its turning about the upright is left alone.
   */
  square(up: { x: number; y: number; z: number }, dt: number): void {
    const q = this.body.rotation();
    const mine = { x: 2 * (q.x * q.y - q.w * q.z), y: this.upY(), z: 2 * (q.y * q.z + q.w * q.x) };
    // the axis to turn about, as long as the sine of the angle
    const ax = { x: mine.y * up.z - mine.z * up.y, z: mine.x * up.y - mine.y * up.x };
    const w = this.body.angvel();
    const most = SQUARE.most * dt;
    this.body.setAngvel({ x: w.x + clamp(ax.x * SQUARE.rate - w.x, -most, most), y: w.y, z: w.z + clamp(ax.z * SQUARE.rate - w.z, -most, most) }, true);
  }

  /** Speed along the car's nose (local −z), m/s. */
  forwardSpeed(): number {
    const v = this.body.linvel();
    const f = this.forward();
    return v.x * f.x + v.y * f.y + v.z * f.z;
  }

  speed(): number {
    const v = this.body.linvel();
    return Math.hypot(v.x, v.y, v.z);
  }

  /** World direction of the car's nose. */
  forward(): { x: number; y: number; z: number } {
    const q = this.body.rotation();
    return { x: -2 * (q.x * q.z + q.w * q.y), y: -2 * (q.y * q.z - q.w * q.x), z: -(1 - 2 * (q.x * q.x + q.y * q.y)) };
  }

  /** How upright the car is: 1 = on its wheels, 0 = on its side, −1 = on its roof. */
  upY(): number {
    const q = this.body.rotation();
    return 1 - 2 * (q.x * q.x + q.z * q.z);
  }

  heading(): number {
    const f = this.forward();
    return Math.atan2(-f.x, -f.z);
  }

  wheelsOnGround(): number {
    let n = 0;
    for (let i = 0; i < 4; i++) if (this.vehicle.wheelIsInContact(i)) n++;
    return n;
  }

  position(): { x: number; y: number; z: number } {
    return this.body.translation();
  }

  /** Pose between the last two physics steps, for drawing. */
  poses(): { prev: Pose; curr: Pose } {
    return { prev: this.prev, curr: this.curr };
  }

  /** What stands on the roof: solid, without weight. */
  private load: RAPIER.Collider[] = [];
  /** Replaces it; boxes in the body's frame (origin in its middle). */
  setLoad(boxes: readonly { half: Point; at: Point }[]): void {
    for (const c of this.load) this.physics.world.removeCollider(c, true);
    this.load = boxes.map(({ half, at }) =>
      this.physics.world.createCollider(RAPIER.ColliderDesc.cuboid(half.x, half.y, half.z).setTranslation(at.x, at.y, at.z).setDensity(0).setFriction(0.4).setCollisionGroups(this.collider.collisionGroups()), this.body),
    );
  }

  /** Metres from a point of the body's frame straight up to a roof or a bridge, at most `most`; null = nothing there. */
  headroom(at: Point, most: number): number | null {
    const p = this.position();
    const [s, c] = [Math.sin(this.heading()), Math.cos(this.heading())];
    return this.physics.castRay(p.x + c * at.x + s * at.z, p.y + at.y, p.z - s * at.x + c * at.z, 0, 1, 0, most, G_BUILDING | G_BARRIER);
  }

  setParkedCollisions(walkerCollides: boolean): void {
    for (const c of [this.collider, ...this.upper, ...this.load]) c.setCollisionGroups(groups(G_CAR, walkerCollides ? G_ALL : G_ALL & ~G_WALKER));
  }

  protected readPose(): Pose {
    const t = this.body.translation();
    const q = this.body.rotation();
    return { x: t.x, y: t.y, z: t.z, qx: q.x, qy: q.y, qz: q.z, qw: q.w };
  }
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}
