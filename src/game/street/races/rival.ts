// A rival in a race: drives along the line as fast as bends, brakes and engine allow, moves aside for
// what is in the way and never rams. Pure kinematics: no physics body, no drawing.
import { chooseLane, laneOf, lanesAt, laneSide, type Lanes, type Seen } from './lanes';
import { Line, SPACING } from './line';

/** What a rival's car can do. */
export interface Pace {
  /** m/s. */
  top: number;
  /** m/s² from a standstill; falls to nothing at `top`. */
  pull: number;
  /** m/s² in bends and on the brakes. */
  lateral: number;
  brake: number;
  /** A racing car: the air adds `more` of `lateral`, growing with the square of the speed up to `full` m/s (src/vehicles/racer.ts). */
  air?: { more: number; full: number };
}

export interface Obstacle {
  x: number;
  z: number;
  /** m/s along its own way. */
  speed: number;
  /** Half its width, and half its length. */
  halfWidth: number;
  halfLength: number;
  /** Another racer: never driven through, not even after a long wait. */
  firm?: boolean;
  /** Height of the road under it, where known: what is on a bridge above or below is not in the way. */
  y?: number | null;
  /** Where it points (the game's heading), where known: a long vehicle across the way is as wide as it is long. */
  heading?: number;
}

/** A rival's own half width and length. */
const HALF = { width: 0.95, length: 2.2 };
/** Metres kept free to the side when passing. */
const BESIDE = 0.5;
/** m/s the rival slides sideways at most. */
const SIDESTEP = 2.6;
/** No bend is driven tighter than this: the road is wider than the line. */
export const MIN_RADIUS = 13;
/** Fastest through a bend of this radius, m/s. */
export function bendSpeed({ top, lateral, air }: Pace, radius: number): number {
  let square = lateral * Math.max(MIN_RADIUS, radius);
  if (air) {
    // v² = square · (1 + more · v²/full²) up to `full`, from there on all of `more` is there
    const gain = (square * air.more) / air.full ** 2;
    const rising = gain < 1 ? square / (1 - gain) : Infinity;
    square = rising < air.full ** 2 ? rising : square * (1 + air.more);
  }
  return Math.min(top, Math.sqrt(square));
}

export class Rival {
  /** Metres from the start, laps counted on. */
  s: number;
  speed = 0;
  /** Metres right of the line. */
  side: number;
  x = 0;
  z = 0;
  y: number | null = null;
  heading = 0;
  /** Radians the front wheels are turned, for the picture. */
  steer = 0;
  rolled = 0;
  /** How it does compared with its best: the race holds the field together with this (0.9 … 1.06). */
  form = 1;
  finished: number | null = null;
  /** Metres behind the finish where it comes to a stop, at the right edge; the race gives each a place of its own. */
  out = 25;
  /** Duel, second run: whom it hunts. It sits on his tail instead of passing him; null = it races for itself. */
  follow: { s: number; speed: number } | null = null;
  /** Share of the dry grip the road gives right now (rain, snow): slower through bends, longer on the brakes. */
  grip = 1;
  private limit: Float32Array;
  private wantSide: number;
  /** Seconds it has stood behind something: after a while it squeezes past, then it goes whatever stands there (two who wait for each other would wait for ever). */
  /** The side it has chosen to pass on (+1 right, -1 left), kept for a moment after the last thing passed; and how fast it moves sideways, m/s. */
  private latch = 0;
  private latchFor = 0;
  private sideSpeed = 0;
  private waited = 0;
  /** Seconds it stays off the gas after touching somebody. */
  private lifted = 0;
  private through = 0;
  /** Motorway: the lane it is in or moving to, and seconds until it may think of another one. */
  private lane = -1;
  private laneMiddle: number | null = null;
  private settled = 0;

  constructor(
    readonly id: string,
    readonly line: Line,
    readonly pace: Pace,
    start: { s: number; side: number },
    /** On a motorway: it keeps to these lanes and passes by changing over. */
    private readonly lanes: Lanes | null = null,
  ) {
    this.s = start.s;
    this.side = this.wantSide = start.side;
    // fastest speed per point: the bend there, and braking in time for the bends that follow
    const pts = line.points;
    const n = pts.length;
    this.limit = new Float32Array(n);
    for (let i = 0; i < n; i++) this.limit[i] = bendSpeed(pace, pts[i]!.radius);
    for (let pass = 0; pass < (line.closed ? 2 : 1); pass++) {
      for (let i = n - 2 + (line.closed ? 1 : 0); i >= 0; i--) {
        const next = this.limit[(i + 1) % n]!;
        this.limit[i] = Math.min(this.limit[i]!, Math.sqrt(next * next + 2 * pace.brake * 0.8 * SPACING));
      }
    }
    this.place();
  }

  private limitAt(s: number): number {
    const n = this.limit.length;
    const i = Math.round((this.line.closed ? ((s % this.line.length) + this.line.length) % this.line.length : Math.max(0, Math.min(this.line.length, s))) / SPACING);
    return this.limit[this.line.closed ? i % n : Math.min(n - 1, i)]!;
  }

  /** `end`: where it stops (the finish, or Infinity on laps while the race runs). `others`: everything solid around. */
  update(dt: number, end: number, others: readonly Obstacle[]): void {
    const { pace, line } = this;
    const here = line.point(this.s);
    const brake = pace.brake * this.grip;
    let want = this.limitAt(this.s) * this.form * Math.sqrt(this.grip);
    // what is ahead in its lane: pass it where there is room, else stay behind it
    this.waited = this.speed < 0.6 ? this.waited + dt : 0;
    if (this.waited > 20) this.through = 14; // the last way out of a jam that would last for ever; before that it goes round or waits
    const room = Math.max(0, here.half - HALF.width) + (this.waited > 2 ? 2.5 : 0);
    let block: { gap: number; speed: number; firm: boolean } | null = null;
    let push = 0;
    let beside = false;
    const around: Seen[] | null = this.lanes?.length ? [] : null;
    for (const seen of others) {
      if (seen.y != null && this.y != null && Math.abs(seen.y - this.y) > 3) continue;
      let o = seen;
      if (seen.heading !== undefined) {
        const c = Math.abs(-Math.sin(seen.heading) * here.ux - Math.cos(seen.heading) * here.uz);
        const s = Math.sqrt(Math.max(0, 1 - c * c));
        o = { ...seen, halfLength: c * seen.halfLength + s * seen.halfWidth, halfWidth: s * seen.halfLength + c * seen.halfWidth };
      }
      const [dx, dz] = [o.x - this.x, o.z - this.z];
      const along = dx * here.ux + dz * here.uz;
      const across = dx * -here.uz + dz * here.ux; // positive = to the right
      const gap = along - HALF.length - o.halfLength;
      const reach = 8 + this.speed * 0.5 + (this.speed * this.speed) / (2 * brake * 0.7); // far enough to stop
      if (around && Math.abs(along) < Math.max(reach, 120)) around.push({ side: this.side + across, gap, behind: -along - HALF.length - o.halfLength, speed: Math.max(0, o.speed), halfWidth: o.halfWidth });
      if (gap < -2 * (HALF.length + o.halfLength) || gap > reach) continue;
      const overlap = HALF.width + o.halfWidth + BESIDE - Math.abs(across);
      if (overlap <= 0) continue;
      // beside it already, or coming up behind it: aside. The side once chosen is kept (no weaving), the nearer side first
      const clear = HALF.width + o.halfWidth + BESIDE;
      for (const dir of around ? [] : this.latch ? [this.latch, -this.latch] : across <= 0 ? [1, -1] : [-1, 1]) {
        const move = clear + across * dir; // metres to that side until it is past
        if (move <= 0 || Math.abs(this.side + dir * move) > room) continue;
        if (!this.latch || dir === this.latch || !push) {
          if (Math.abs(move) > Math.abs(push) || Math.sign(push) !== dir) push = dir * move;
          this.latch = dir;
          this.latchFor = 2.5;
        }
        break;
      }
      beside = true;
      // door to door with another racer and no room to the side: the one whose nose is behind gives way
      if (o.firm && !push && along > 0 && gap <= -HALF.length && Math.abs(across) < HALF.width + o.halfWidth + 0.15) block = { gap: 0, speed: Math.max(0, o.speed - 2), firm: true };
      if (gap > -HALF.length && (!block || gap < block.gap) && overlap > BESIDE) block = { gap: Math.max(0, gap), speed: Math.max(0, o.speed), firm: o.firm === true };
    }
    if (!push && (this.latchFor -= dt) <= 0) this.latch = 0;
    if (push) this.wantSide = Math.max(-room, Math.min(room, this.side + push));
    else if (this.finished !== null) this.wantSide += (Math.max(1.2, room) - this.wantSide) * Math.min(1, dt * 0.8);
    else if (!beside && !this.latch) this.wantSide *= 1 - Math.min(1, dt * 0.25); // back to its line, slowly, when nobody is beside it any more
    if (this.finished === null) this.wantSide = Math.max(-room, Math.min(room, this.wantSide));
    if (around) this.wantSide = this.laneAhead(dt, around, want, brake);
    // sideways like a car, not like a crab: it swings over and settles
    this.sideSpeed += ((this.wantSide - this.side) * 5 - this.sideSpeed * 4.2) * dt;
    this.sideSpeed = Math.max(-SIDESTEP, Math.min(SIDESTEP, this.sideSpeed));
    // (one that has stood for a moment may edge sideways all the same: else two standing racers block each other for ever)
    const wish = this.sideSpeed * dt * Math.min(1, Math.max(this.speed, this.waited > 0.8 ? 1.6 : 0) / 4);
    let shift = wish;
    // never sideways into a racer who is level with it
    for (const o of others) {
      if (!o.firm || !shift) continue;
      const [dx, dz] = [o.x - this.x, o.z - this.z];
      if (Math.abs(dx * here.ux + dz * here.uz) > HALF.length + o.halfLength + 0.4) continue;
      const across = dx * -here.uz + dz * here.ux;
      const clear = HALF.width + o.halfWidth + 0.25;
      if (Math.sign(shift) === Math.sign(across) && Math.abs(across - shift) < clear) shift = Math.abs(across) > clear ? Math.sign(shift) * (Math.abs(across) - clear) : 0;
    }
    if (shift !== wish) this.sideSpeed = 0;
    this.side += shift;
    if (block && (this.through <= 0 || block.firm)) want = Math.min(want, Math.sqrt(block.speed * block.speed + 2 * brake * 0.7 * Math.max(0, block.gap - 1.5)));
    if (this.follow) want = Math.min(want, Math.sqrt(this.follow.speed * this.follow.speed + 2 * brake * 0.7 * Math.max(0, this.follow.s - this.s - 7)));
    if (end !== Infinity) want = Math.min(want, Math.sqrt(2 * brake * (this.out > 100 ? 0.85 : 0.5) * Math.max(0, end + this.out - this.s))); // rolls out behind the finish
    this.lifted -= dt;
    const pull = (this.lifted > 0 ? 0 : 1) * pace.pull * Math.min(1, this.grip + 0.15) * Math.max(0, 1 - (this.speed / (pace.top * this.form)) ** 2);
    this.speed = Math.max(0, this.speed + Math.max(-brake * dt, Math.min(pull * dt, want - this.speed)));
    const go = this.speed * dt;
    this.through -= go;
    this.s += go;
    this.rolled += go;
    const before = this.heading;
    this.place(shift / Math.max(go, 0.05));
    const turned = Math.atan2(Math.sin(this.heading - before), Math.cos(this.heading - before));
    this.steer += (Math.max(-0.5, Math.min(0.5, (turned / Math.max(go, 0.05)) * 2.6)) - this.steer) * Math.min(1, dt * 8);
  }

  /** Motorway: where its lane lies a moment ahead, metres right of the line; held up, it changes over where that helps. Lanes that begin and end are followed to the nearest one. */
  private laneAhead(dt: number, around: readonly Seen[], want: number, brake: number): number {
    const l = lanesAt(this.lanes!, this.s + 10 + this.speed * 1.2);
    this.lane = laneOf(l, this.laneMiddle ?? this.side);
    this.settled -= dt;
    if (this.finished !== null) this.lane = l.count - 1; // through: to the right
    else if (this.settled <= 0) {
      const to = chooseLane(l, this.lane, around, this.speed, want, brake);
      if (to !== this.lane) this.settled = 1.6;
      this.lane = to;
    }
    return (this.laneMiddle = laneSide(l, this.lane));
  }

  /** It touched another car: it loses `along` m/s, is shoved `across` m/s to its right (negative: left), and lifts off for a moment instead of pushing on. Pushed from behind (`lift` false) it stays on the gas: else whoever leans on its tail would hold it at a crawl. */
  bumped(along: number, across: number, lift = true): void {
    this.speed = Math.max(0, this.speed - Math.max(0, along));
    this.sideSpeed = Math.max(-SIDESTEP, Math.min(SIDESTEP, this.sideSpeed + across));
    this.wantSide = this.side + Math.sign(across) * Math.min(1.5, Math.abs(across) * 0.6);
    if (lift) this.lifted = 0.7;
  }

  /** `drift`: sideways metres per metre driven, so that the nose points where it goes. */
  private place(drift = 0): void {
    const p = this.line.at(this.s);
    this.x = p.x - p.uz * this.side;
    this.z = p.z + p.ux * this.side;
    this.y = p.y;
    const [ux, uz] = [p.ux - p.uz * drift, p.uz + p.ux * drift];
    this.heading = Math.atan2(-ux, -uz);
  }

  obstacle(): Obstacle {
    return { x: this.x, z: this.z, speed: this.speed, halfWidth: HALF.width, halfLength: HALF.length, firm: true, y: this.y };
  }
}
