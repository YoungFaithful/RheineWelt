// Bicycle, BMX, moped, motorbike: the car's running gear on a narrow strip, kept upright by the
// rider. It leans only in the picture; the slide of the locked rear wheel is the car's own.
import { Car, clamp, type CarControls } from '../player/car';
import { LEGS } from './profiles';

export interface TwoWheelTraits {
  /** Moved by legs (effort, back-pedal brake) instead of an engine. */
  pedals: boolean;
  /** m/s upwards of a hop on a short press of `extra`; 0 = cannot. */
  hop: number;
  /** Radians the nose comes up with `extra` and gas; 0 = cannot. */
  wheelie: number;
}

/** Somebody who rides it with more skill than usual, on a trail with jumps (src/game/trail/). */
export interface Skill {
  /** Before every step: what he does with bars and pedals. */
  controls(c: CarControls, dt: number): CarControls;
  /** In the air, instead of coming level by itself: from how it turns now to how it shall turn, radians per second. */
  air(turning: { x: number; y: number; z: number }, dt: number): { x: number; y: number; z: number };
  /** −1 = weight back, 1 = forward, for the picture; he stands on the pedals all the way. */
  readonly weight: number;
}

/** `extra` held shorter than this is a hop, longer a sprint or a wheelie. */
const TAP = 0.2;
/** Speed lost in one step (m/s) that throws the rider off; dropping onto the wheels is forgiven more. */
const THROWN = { across: 4.2, down: 7.5 };
/** Radians the tail may come round at speed before both go down. */
const LOW_SIDE = 1.25;

export class TwoWheeler extends Car {
  protected override unhooks = false;
  traits: TwoWheelTraits = { pedals: true, hop: 0, wheelie: 0 };
  /** Lies on its side after a fall, until somebody gets on again. */
  lying = false;
  /** Set for one step when the rider comes off: how he flies on. Whoever moves the rider takes it and clears it. */
  thrown: { x: number; y: number; z: number } | null = null;
  /** 1 = fresh legs, 0 = no sprint left. */
  stamina = 1;
  sprinting = false;
  /** Radians the cranks have turned, and how fast (per second). */
  crank = 0;
  cadence = 0;
  /** Radians the nose is up. */
  wheelie = 0;
  /** Somebody sits on it and it does not lie. */
  ridden = false;
  /** Null = ridden as everywhere else. */
  skill: Skill | null = null;
  private extraFor = 0;
  private before = { x: 0, y: 0, z: 0 };

  /** 0..1: how hard the legs or the engine work, for the picture and the sound. */
  effort = 0;

  override fixedUpdate(controls: CarControls | null, dt: number): void {
    this.ridden = controls !== null && !this.lying;
    const speed = this.forwardSpeed();
    let c = this.ridden && controls && this.skill ? this.skill.controls(controls, dt) : this.ridden ? controls : null;
    const { pedals, hop, wheelie } = this.traits;
    if (c) {
      if (pedals && c.handbrake) c = { ...c, throttle: Math.min(0, c.throttle) }; // one cannot pedal and back-pedal
      if (c.extra) this.extraFor += dt;
      else {
        if (this.extraFor > 0 && this.extraFor <= TAP && hop > 0 && this.wheelsOnGround() >= 2) {
          this.body.applyImpulse({ x: 0, y: this.profile.mass * hop, z: 0 }, true);
          this.hops++;
        }
        this.extraFor = 0;
      }
    } else this.extraFor = 0;
    const held = this.extraFor > TAP;
    const pushing = c ? clamp(c.throttle, 0, 1) : 0;
    this.sprinting = pedals && held && pushing > 0 && this.stamina > 0.02;
    if (pedals) {
      this.stamina = clamp(this.stamina + (this.sprinting ? -dt / LEGS.secondsOfSprint : dt / LEGS.secondsToRecover), 0, 1);
      const wanted = pushing > 0 && speed > -0.5 ? clamp(speed * 1.45, this.sprinting ? 5 : 3, this.sprinting ? 13 : 9.5) * pushing : c?.handbrake && speed > 1 ? -2 : 0;
      this.cadence += (wanted - this.cadence) * Math.min(1, dt * 8);
      this.crank -= this.cadence * dt;
    }
    this.effort = pushing * (pedals ? (this.sprinting ? 1 : 0.4) : 1);
    const up = held && pushing > 0.5 && speed > 2 && speed < 22 && this.wheelsOnGround() > 1 && !c?.handbrake ? wheelie : 0;
    this.wheelie += (up - this.wheelie) * Math.min(1, dt * (up ? 3.5 : 6));

    super.fixedUpdate(c, dt);
    this.stayUpright(dt);
    const v = this.body.linvel();
    this.before = { x: v.x, y: v.y, z: v.z };
  }

  hops = 0;

  protected override engineForce(t: number, speed: number): number {
    if (!this.traits.pedals) return super.engineForce(t, speed);
    const watts = this.sprinting ? LEGS.sprint : LEGS.cruise;
    // standing on the pedals gives the most at the start; sitting it is four fifths of that
    return t * Math.min(this.profile.pull * (this.sprinting ? 1 : 0.8), watts / Math.max(1, speed));
  }

  /** The rider's balance: the frame never tips over by itself, whatever is under the wheels. */
  private stayUpright(dt: number): void {
    const q = this.body.rotation();
    const right = clamp(2 * (q.x * q.y + q.w * q.z), -1, 1);
    const f = this.forward();
    const w = this.body.angvel();
    const rate = clamp(Math.asin(right) * 9, -6, 6) - (w.x * f.x + w.y * f.y + w.z * f.z);
    let k = 0.7;
    const air = this.wheelsOnGround() === 0;
    let [x, y, z] = [w.x + f.x * rate * k, w.y + f.y * rate * k, w.z + f.z * rate * k];
    if (air && this.ridden && this.skill) ({ x, y, z } = this.skill.air({ x, y, z }, dt));
    else if (air) {
      // in the air it comes level again instead of diving over the front wheel
      const side = { x: f.z, z: -f.x }; // horizontal, to the left; turning about it lifts or drops the nose
      const pitching = (x * side.x + z * side.z) + clamp(-Math.asin(clamp(f.y, -1, 1)) * 5, -3, 3);
      k = 0.3;
      x -= side.x * pitching * k;
      z -= side.z * pitching * k;
    }
    this.body.setAngvel({ x, y, z }, true);
  }

  override afterStep(dt: number): boolean {
    const righted = super.afterStep(dt);
    if (this.ridden && !righted) {
      const v = this.body.linvel();
      const across = Math.hypot(v.x - this.before.x, v.z - this.before.z);
      const down = v.y - this.before.y;
      if (across > THROWN.across || down > THROWN.down || Math.abs(this.slipAngle()) > LOW_SIDE) this.fall();
    }
    return righted;
  }

  /** Off it: the rider flies on a little, the machine lies down. */
  fall(): void {
    const { x, z } = this.before;
    this.thrown = { x: x * 0.5, y: 1.5, z: z * 0.5 };
    this.lying = true;
    this.wheelie = 0;
    const v = this.body.linvel();
    this.body.setLinvel({ x: v.x * 0.4, y: Math.min(v.y, 1), z: v.z * 0.4 }, true);
  }

  pickUp(): void {
    this.lying = false;
    this.thrown = null;
  }

  override placeUpright(x: number, z: number, heading: number, nearY?: number): void {
    super.placeUpright(x, z, heading, nearY);
    this.before = { x: 0, y: 0, z: 0 };
  }

  /** The lean that balances the turn; on its stand it leans to the left. */
  protected override updateLean(dt: number): void {
    const v = this.forwardSpeed();
    const turn = this.wheelsOnGround() > 0 ? -Math.atan((v * this.body.angvel().y) / 9.81) : this.lean.roll;
    const roll = this.lying ? -1.32 : this.ridden ? clamp(turn, -0.88, 0.88) : -0.13;
    this.lean.roll += (roll - this.lean.roll) * Math.min(1, dt * (this.lying ? 6 : 9));
    this.lean.pitch = 0;
    const l = this.body.linvel();
    this.lastVel = { x: l.x, y: l.y, z: l.z };
  }
}
