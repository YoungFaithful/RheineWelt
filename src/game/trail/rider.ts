// The rider on the trail: a light hand at the bars that keeps him on the line, his weight in the air, and the watch over
// take-off and landing. Physics only, no picture: the unit test rides the whole trail with it.
import type { CarControls } from '../../player/car';
import type { GroundAt } from '../../core/types';
import type { Skill, TwoWheeler } from '../../vehicles/two-wheeler';
import { Course, type Station } from './course';
import { landing, type Verdict } from './rules';

export const RIDER = {
  /** Metres ahead he looks, and more per m/s. */
  look: { least: 3.5, perSpeed: 0.45 },
  /** Share of the bars the line may have while the player steers nothing, and while he steers fully. */
  hand: { free: 0.85, held: 0.3 },
  /** Radians per second he can turn the machine in the air. */
  pitch: 2.9,
  yaw: 2.3,
  /** How far off the way he flies the nose goes at most, radians: who only keeps pedalling lands rough, who hangs back falls. */
  lean: { ahead: 0.34, back: 1.05 },
  /** Without a hand on it the nose follows the flight, softly (per second). */
  follow: { pitch: 2.4, yaw: 2.5 },
  /** How quickly the turning takes on what he wants (per second). */
  quick: 11,
  /** Wheels off the ground for this long are a flight, seconds. */
  flight: 0.1,
} as const;

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const turn = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

export interface Touch {
  seconds: number;
  verdict: Verdict;
  pitch: number;
  yaw: number;
  /** m/s against the ground. */
  hard: number;
}

export class Rider implements Skill {
  weight = 0;
  /** Seconds off the ground, 0 = on it. */
  aloft = 0;
  /** Where he is on the line, metres. */
  s: number;
  /** Metres to the right of its middle. */
  across = 0;
  /** Brakes held: the countdown, and behind the finish. */
  waits = false;
  /** The stick of a controller, −1 (back) .. 1 (ahead); null = the pedal keys shift the weight in the air. */
  stick: () => number | null = () => null;
  private nose = 0;
  private bars = 0;
  private fell = 0;

  constructor(readonly bike: TwoWheeler, readonly course: Course, private standAt: GroundAt, from = 0) {
    this.s = from;
  }

  get station(): Station {
    return this.course.at(this.s);
  }

  controls(c: CarControls, _dt: number): CarControls {
    // the same keys: up and down shift the weight in the air, on the ground they pedal and brake
    this.nose = clamp(this.stick() ?? c.throttle, -1, 1);
    this.bars = clamp(c.steer, -1, 1);
    const p = this.bike.position();
    const near = this.course.nearest(p.x, p.z, this.s);
    this.s = near.s;
    this.across = Course.across(near, p.x, p.z);
    if (this.waits && near.s > this.course.length - 3) return { throttle: -1, steer: 0, handbrake: false };
    if (Math.abs(this.across) > this.course.half + 2.5) return c; // beside the trail he is on his own
    const speed = Math.max(0, this.bike.forwardSpeed());
    if (this.waits && speed < 0.6) return { throttle: 0, steer: 0, handbrake: true };
    const to = this.course.at(Math.min(this.course.length, near.s + RIDER.look.least + speed * RIDER.look.perSpeed));
    // he keeps the side of the track he has chosen, not the middle
    const side = clamp(this.across, -0.6, 0.6) * this.course.half * 0.5;
    const want = Math.atan2(-(to.x - to.dz * side - p.x), -(to.z + to.dx * side - p.z));
    const hand = clamp(turn(want - this.bike.heading()) * 2.6, -1, 1);
    const share = RIDER.hand.free + (RIDER.hand.held - RIDER.hand.free) * Math.abs(this.bars);
    if (this.waits) return { throttle: -1, steer: hand, handbrake: false };
    return { ...c, steer: clamp(this.bars * 0.8 + hand * share, -1, 1) };
  }

  air(w: { x: number; y: number; z: number }, dt: number): { x: number; y: number; z: number } {
    const f = this.bike.forward();
    const v = this.bike.body.linvel();
    const flat = Math.hypot(f.x, f.z) || 1;
    const left = { x: f.z / flat, z: -f.x / flat }; // turning about it lifts (−) or drops (+) the nose
    const pitch = Math.asin(clamp(f.y, -1, 1));
    const over = Math.hypot(v.x, v.z);
    const arc = Math.atan2(v.y, Math.max(1, over));
    const drift = over > 1 ? turn(Math.atan2(-v.x, -v.z) - this.bike.heading()) : 0;
    const up = this.nose > 0.15 ? Math.max(-this.nose * RIDER.pitch, (arc - RIDER.lean.ahead - pitch) * 6) : this.nose < -0.15 ? Math.min(-this.nose * RIDER.pitch, (arc + RIDER.lean.back - pitch) * 6) : clamp((arc - pitch) * RIDER.follow.pitch, -1.2, 1.2);
    const round = Math.abs(this.bars) > 0.15 ? this.bars * RIDER.yaw : clamp(drift * RIDER.follow.yaw, -2, 2);
    const k = Math.min(1, dt * RIDER.quick);
    const now = w.x * left.x + w.z * left.z;
    // about `left` a positive turn drops the nose (right-handed frame, −z ahead)
    const change = (-up - now) * k;
    return { x: w.x + left.x * change, y: w.y + (round - w.y) * k, z: w.z + left.z * change };
  }

  /** After every physics step. Tells when he comes down. */
  step(dt: number): Touch | null {
    const { bike } = this;
    const flying = bike.wheelsOnGround() === 0 && !bike.lying;
    const v = bike.body.linvel();
    this.weight += ((flying ? this.nose : 0) - this.weight) * Math.min(1, dt * 8);
    if (flying) {
      this.aloft += dt;
      this.fell = v.y;
      return null;
    }
    const seconds = this.aloft;
    this.aloft = 0;
    if (seconds < RIDER.flight) return null;
    const p = bike.position();
    const f = bike.forward();
    const flat = Math.hypot(f.x, f.z) || 1;
    const [fx, fz] = [f.x / flat, f.z / flat];
    const y = p.y - bike.rideHeight + 0.6;
    const h = (d: number): number => this.standAt(p.x + fx * d, p.z + fz * d, y) ?? p.y - bike.rideHeight;
    const slope = Math.atan2(h(0.5) - h(-0.5), 1);
    const pitch = Math.asin(clamp(f.y, -1, 1)) - slope;
    const over = Math.hypot(v.x, v.z);
    const yaw = over > 2 ? turn(bike.heading() - Math.atan2(-v.x, -v.z)) : 0;
    return { seconds, verdict: bike.lying ? 'fall' : landing(pitch, yaw), pitch, yaw, hard: Math.max(0, over * Math.tan(slope) - this.fell) };
  }
}
