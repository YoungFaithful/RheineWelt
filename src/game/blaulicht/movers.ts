// Minimal movers for the police: a car that follows a way along the road graph, and somebody on
// foot. Pure kinematics, no physics body and no drawing. When the shared traffic and townspeople
// movers arrive they can take over: `crew.ts` only uses `follow`/`goal`,
// `update` and the pose fields of these two classes.
import { apart, headingTo, type XZ } from '../../core/coords';
import { angle, turned } from './sight';

export interface WayPoint extends XZ {
  /** Height of a bridge deck, null = the ground there. */
  y?: number | null;
}

interface Step extends WayPoint {
  y: number | null;
  s: number;
  /** Fastest this spot can be passed with braking in time for what follows. */
  v: number;
}

export interface Driving {
  /** m/s on a straight road. */
  cruise: number;
  /** Metres free in front of the bumper. The car stops within them whatever the way says. */
  room: number;
  /** "Der Neue": takes corners too wide. */
  wide?: boolean;
}

const SPACING = 2;
const LATERAL = 5; // m/s² in bends
const BRAKE = 6;

export class CarMover {
  speed = 0;
  /** Negative while backing out of a turn. */
  gear: 1 | -1 = 1;
  steer = 0;
  /** Metres rolled, for the wheels. */
  rolled = 0;
  /** Deck height at the car, or null for the ground. */
  y: number | null = null;
  private way: Step[] = [];
  private index = 0;
  private backed = 0;

  constructor(
    public x: number,
    public z: number,
    public heading: number,
    /** Turning circle, and how far right of the middle line it drives. */
    private size: { radius: number; side: number } = { radius: 4.8, side: 1.5 },
  ) {}

  get remaining(): number {
    const end = this.way[this.way.length - 1];
    return end ? end.s - this.way[this.index]!.s : 0;
  }

  /** At the end of the way and standing. */
  get arrived(): boolean {
    return this.remaining < 3 && this.speed < 0.6;
  }

  /** Metres from the middle of the lane it should be on. */
  offWay(): number {
    const p = this.way[this.index];
    return p ? apart(p, this) : 0;
  }

  /** `side` = metres right of the line; default its own lane. */
  follow(points: readonly WayPoint[], side = this.size.side): void {
    const line = resample(points);
    const n = line.length;
    this.way = line.map((p, i) => {
      const a = line[Math.max(0, i - 2)]!;
      const b = line[Math.min(n - 1, i + 2)]!;
      const len = apart(a, b) || 1;
      return { x: p.x - ((b.z - a.z) / len) * side, z: p.z + ((b.x - a.x) / len) * side, y: p.y, s: p.s, v: Infinity };
    });
    this.index = 0;
    if (!n) return;
    for (let i = 0; i < n; i++) this.way[i]!.v = Math.max(3.2, Math.sqrt(LATERAL * bend(this.way, i)));
    this.way[n - 1]!.v = 0;
    for (let i = n - 2; i >= 0; i--) {
      const next = this.way[i + 1]!;
      this.way[i]!.v = Math.min(this.way[i]!.v, Math.sqrt(next.v ** 2 + 2 * (BRAKE - 1) * SPACING));
    }
  }

  update(dt: number, d: Driving): void {
    const way = this.way;
    // where on the way: only a little ahead, so that a way that crosses itself stays in order
    let best = Infinity;
    for (let i = this.index; i < Math.min(way.length, this.index + 9); i++) {
      const off = apart(way[i]!, this);
      if (off < best) {
        best = off;
        this.index = i;
      }
    }
    const here = way[this.index];
    let want = here ? Math.min(d.cruise, here.v) : 0;
    let turn = 0;
    if (here) {
      const ahead = Math.min(13, Math.max(4, 2.5 + this.speed * (d.wide ? 0.35 : 0.55)));
      const aim = way[Math.min(way.length - 1, this.index + Math.round(ahead / SPACING))]!;
      const off = angle(headingTo(this, aim) - this.heading);
      const reach = Math.max(2, apart(aim, this));
      // facing the wrong way: a turn in several goes, like everybody does it in a narrow street
      if (this.gear === 1 && Math.abs(off) > 1.75 && this.speed < 2 && this.remaining > 4) {
        this.gear = -1;
        this.backed = 0;
      } else if (this.gear === -1 && (Math.abs(off) < 0.9 || this.backed > 5) && this.speed < 2.6) {
        this.gear = 1;
        this.speed = Math.min(this.speed, 0.5);
      }
      const most = 1 / this.size.radius;
      turn = Math.max(-most, Math.min(most, (2 * Math.sin(off)) / reach));
      if (Math.abs(off) > Math.PI / 2) turn = Math.sign(off) * most;
      if (Math.abs(off) > 0.8) want = Math.min(want, 4.5);
      if (best > 3) want = Math.min(want, 6); // first back into the lane, then faster
      if (this.gear === -1) want = Math.min(want, 2.5);
      this.y = here.y;
    }
    if (this.gear === 1) want = Math.min(want, Math.sqrt(2 * BRAKE * Math.max(0, d.room)));
    const change = want - this.speed;
    this.speed += Math.max(-(BRAKE + 2) * dt, Math.min(3.4 * dt, change));
    if (this.speed < 0.05 && want < 0.05) this.speed = 0;
    this.steer += (Math.atan(turn * 2.6) * this.gear - this.steer) * Math.min(1, dt * 8);
    this.heading = angle(this.heading + turn * this.speed * dt);
    const go = this.speed * this.gear * dt;
    this.x -= Math.sin(this.heading) * go;
    this.z -= Math.cos(this.heading) * go;
    this.rolled += go;
    if (this.gear === -1) this.backed += Math.abs(go);
  }
}

/** Radius of the bend at a point of the way, over about 12 m. */
function bend(way: readonly Step[], i: number): number {
  const a = way[Math.max(0, i - 3)]!;
  const b = way[i]!;
  const c = way[Math.min(way.length - 1, i + 3)]!;
  // doubling back: the three points lie in one line, but it is the sharpest turn there is
  if ((b.x - a.x) * (c.x - b.x) + (b.z - a.z) * (c.z - b.z) < 0) return 1;
  const area = Math.abs((b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x));
  if (area < 0.01) return 1e4;
  return (apart(a, b) * apart(b, c) * apart(a, c)) / (2 * area);
}

function resample(points: readonly WayPoint[]): Step[] {
  const out: Step[] = [];
  let s = 0;
  let carry = 0;
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    const len = apart(a, b);
    if (len < 0.01) continue;
    for (let d = carry; d < len; d += SPACING) {
      const t = d / len;
      const y = a.y == null || b.y == null ? null : a.y + (b.y - a.y) * t;
      out.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, y, s: s + d, v: 0 });
    }
    carry = SPACING - ((len - carry) % SPACING || SPACING);
    s += len;
  }
  const last = points[points.length - 1];
  if (last && out.length) out.push({ x: last.x, z: last.z, y: last.y ?? null, s, v: 0 });
  return out;
}

// ------------------------------------------------------------------ on foot
/** Can a body walk straight from a to b? */
export type Free = (ax: number, az: number, bx: number, bz: number) => boolean;
type FootWay = (from: XZ, to: XZ) => readonly WayPoint[] | null;

/** The player's sprint (src/player/walker.ts); the officers' speeds are fixed shares of it. */
const SPRINT = 5.8;
export const OFFICER = {
  /** Out of breath after `breath` seconds. */
  young: { fast: 1.05 * SPRINT, breath: 15, tired: 0.8 * SPRINT },
  older: { fast: 0.9 * SPRINT, breath: Infinity, tired: 0.9 * SPRINT },
  walk: 1.5,
} as const;

export class FootMover {
  speed = 0;
  /** Seconds he can still run fast. */
  breath: number;
  private way: WayPoint[] = [];
  private asked = { x: Infinity, z: Infinity };
  private wait = 0;
  private side = 1;

  constructor(
    public x: number,
    public z: number,
    public heading: number,
    readonly kind: 'young' | 'older' = 'young',
  ) {
    this.breath = OFFICER[kind].breath;
  }

  /** What he can run right now. */
  get running(): number {
    return this.breath > 0 ? OFFICER[this.kind].fast : OFFICER[this.kind].tired;
  }

  update(dt: number, goal: XZ | null, want: number, near: number, free: Free, wayTo: FootWay): void {
    const { breath } = OFFICER[this.kind];
    this.breath = want > 4 && this.speed > 4 ? Math.max(0, this.breath - dt) : Math.min(breath, this.breath + dt * 0.5);
    const d = goal ? apart(goal, this) : 0;
    let vx = 0;
    let vz = 0;
    if (goal && d > near) {
      this.wait -= dt;
      if (this.wait <= 0) {
        this.wait = 0.3;
        if (free(this.x, this.z, goal.x, goal.z)) this.way = [goal];
        else if (apart(goal, this.asked) > 5 || this.way.length < 2) {
          this.asked = { x: goal.x, z: goal.z };
          this.way = [...(wayTo(this, goal) ?? []), goal];
          this.wait = 1;
        }
        // cut corners where nothing is in the way
        while (this.way.length > 1 && free(this.x, this.z, this.way[1]!.x, this.way[1]!.z)) this.way.shift();
      }
      while (this.way.length > 1 && apart(this.way[0]!, this) < 1) this.way.shift();
      const next = this.way[0] ?? goal;
      const to = headingTo(this, next);
      // round an obstacle always the same way, and the other way only when that is closed
      for (const turn of [0, 0.6, 1.2, 1.7, 2.2, -0.6, -1.2, -1.7, -2.2]) {
        const h = to + turn * this.side;
        const [dx, dz] = [-Math.sin(h), -Math.cos(h)];
        if (!free(this.x, this.z, this.x + dx * 0.9, this.z + dz * 0.9)) continue;
        if (turn < 0) this.side = -this.side as 1 | -1; // keeps going round the same way
        const v = Math.min(want, Math.max(1, d * 3));
        [vx, vz] = [dx * v, dz * v];
        break;
      }
    }
    const v = Math.hypot(vx, vz);
    this.speed += Math.max(-14 * dt, Math.min(9 * dt, v - this.speed));
    if (v > 0) {
      this.x += (vx / v) * this.speed * dt;
      this.z += (vz / v) * this.speed * dt;
      this.heading = turned(this.heading, Math.atan2(-vx, -vz), Math.min(1, dt * 10));
    } else if (goal) this.heading = turned(this.heading, headingTo(this, goal), Math.min(1, dt * 8));
  }
}
