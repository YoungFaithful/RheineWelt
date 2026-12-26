// Who sails where on the Rhine: barges that go through, white ships and party boats on tours between their stages.
// Rules only, no picture and no physics: every ship is a place on the fairway (`s`, `d`) and a heading.
//
// Upstream ships keep to the left bank's side of the middle and downstream ships to the right's, so the two never meet.
// Only a ship on a tour crosses the other lane: to its stage, away from it, and when it turns. It looks first and waits.
import type { Fairway } from './fairway';

export type Kind = 'barge' | 'convoy' | 'white' | 'party';
export type Dir = 1 | -1;

/** m/s over ground: against the current and with it (barges 8 to 10 and 18 to 20 km/h). */
export const PACE: Record<Kind, { up: readonly [number, number]; down: readonly [number, number] }> = {
  barge: { up: [2.25, 2.75], down: [5.0, 5.5] },
  convoy: { up: [2.2, 2.3], down: [4.8, 5.0] },
  white: { up: [3.6, 3.6], down: [5.9, 5.9] },
  party: { up: [2.2, 2.2], down: [3.6, 3.6] },
};

export const SAIL = {
  /** Metres between the stern of one and the bow of the next. */
  gap: 130,
  /** m/s²: they are heavy. */
  gain: 0.05,
  brake: 0.12,
  /** Metres along the river from the lane to the stage, and the speed on that way. */
  glide: 230,
  gliding: 1.9,
  turning: 1.7,
  /** Seconds a ship wants free before it crosses a lane; and metres to any other that crosses just then. */
  clear: 110,
  apart: 420,
  /** Two ships closer to each other sideways than this are in each other's way. */
  abreast: 24,
};

export type Stop = { stage: string; s: number; d: number; wait: number } | { turn: number };
export interface Tour {
  stops: Stop[];
  sails: 'day' | 'night';
}

type Doing = 'sail' | 'glideIn' | 'moored' | 'glideOut' | 'turn';

export class Ship {
  s = 0;
  d = 0;
  dir: Dir = 1;
  /** m/s along its way. */
  v = 0;
  /** Compass-free heading as everywhere in the code: radians, 0 = −z, positive to the left. */
  heading = 0;
  x = 0;
  y = 0;
  z = 0;
  doing: Doing = 'sail';
  /** Which stop of its tour it is bound for or lies at. */
  stop = 0;
  /** Seconds moored; share of the glide or the turn. */
  t = 0;
  /** Where the glide or the turn began. */
  from = { s: 0, d: 0 };

  constructor(
    readonly id: number,
    readonly kind: Kind,
    readonly model: string,
    readonly name: string,
    readonly length: number,
    readonly beam: number,
    readonly pace: { up: number; down: number },
    readonly tour: Tour | null = null,
  ) {}

  get cruise(): number {
    return this.dir > 0 ? this.pace.down : this.pace.up;
  }
}

const ease = (t: number): number => t * t * (3 - 2 * t);
const slope = (t: number): number => 6 * t * (1 - t);

export class ShipTraffic {
  readonly ships: Ship[] = [];
  /** Told when a ship casts off or comes in (for the horn). */
  onCall: ((ship: Ship, what: 'leaves' | 'arrives' | 'turns') => void) | null = null;

  constructor(readonly way: Fairway) {}

  add(ship: Ship, s: number, dir: Dir): Ship {
    ship.dir = dir;
    ship.s = s;
    ship.d = this.way.lane(s, dir);
    ship.v = ship.cruise;
    this.ships.push(ship);
    this.pose(ship);
    return ship;
  }

  /** Puts a ship on its lane there, under way. */
  put(ship: Ship, s: number, dir: Dir): void {
    Object.assign(ship, { s, dir, d: this.way.lane(s, dir), v: ship.cruise, doing: 'sail', t: 0 });
    this.pose(ship);
  }

  /** Puts a ship at a stop of its tour that is a stage. */
  moor(ship: Ship, stop: number): void {
    const q = ship.tour?.stops[stop];
    if (!q || 'turn' in q) return;
    Object.assign(ship, { s: q.s, d: q.d, dir: -1, v: 0, doing: 'moored', stop, t: 0 });
    this.pose(ship);
  }

  step(dt: number, dark: boolean): void {
    for (const o of this.ships) {
      if (o.tour) this.onTour(o, o.tour, dt, dark);
      else this.through(o, dt);
      this.pose(o);
    }
  }

  /** Speed that keeps the distance to whoever is ahead in its way. */
  private follow(o: Ship, want: number): number {
    let v = want;
    for (const q of this.ships) {
      // one that turns or casts off counts as in this lane already
      if (q === o || q.doing === 'moored' || (Math.abs(q.d - o.d) > SAIL.abreast && q.doing !== 'turn' && q.doing !== 'glideOut')) continue;
      const ahead = (q.s - o.s) * o.dir;
      if (ahead <= 0 || (q.dir !== o.dir && q.doing === 'sail')) continue;
      const free = ahead - (q.length + o.length) / 2;
      v = Math.min(v, Math.max(0, (q.dir === o.dir ? q.v : 0) + (free - SAIL.gap) / 40));
    }
    return v;
  }

  private speed(o: Ship, want: number, dt: number): void {
    o.v += Math.max(-SAIL.brake * dt, Math.min(SAIL.gain * dt, want - o.v));
  }

  private through(o: Ship, dt: number): void {
    this.speed(o, this.follow(o, o.cruise), dt);
    o.s += o.dir * o.v * dt;
    o.d = this.way.lane(o.s, o.dir);
    // out of the world at one end: another one like it comes in at the other, when there is room
    const end = o.dir > 0 ? this.way.length : 0;
    if ((end - o.s) * o.dir > 0) return;
    const start = this.way.length - end;
    if (this.ships.some((q) => q !== o && !q.tour && q.dir === o.dir && Math.abs(q.s - start) < (q.length + o.length) / 2 + SAIL.gap)) o.s = end - o.dir * 0.01;
    else o.s = start + o.dir * 0.01;
    o.d = this.way.lane(o.s, o.dir);
  }

  /** Nobody who sails in that direction comes past between `a` and `b` (downstream order) in the next moments. */
  private clear(o: Ship, dir: Dir, a: number, b: number): boolean {
    return !this.ships.some((q) => {
      if (q === o || q.doing === 'moored') return false;
      if (q.doing !== 'sail') return Math.abs(q.s - (a + b) / 2) < SAIL.apart;
      if (q.dir !== dir) return false;
      const run = Math.max(q.v, q.cruise * 0.6) * SAIL.clear;
      const half = (q.length + o.length) / 2;
      return dir > 0 ? q.s > a - run - half && q.s < b + half : q.s < b + run + half && q.s > a - half;
    });
  }

  private onTour(o: Ship, tour: Tour, dt: number, dark: boolean): void {
    const { way } = this;
    const q = tour.stops[o.stop]!;
    switch (o.doing) {
      case 'moored': {
        o.t += dt;
        if ('turn' in q || o.t < q.wait || dark !== (tour.sails === 'night')) return;
        if (!this.clear(o, 1, o.s - SAIL.glide, o.s) || !this.clear(o, -1, o.s - SAIL.glide, o.s)) return;
        this.onCall?.(o, 'leaves');
        o.stop = (o.stop + 1) % tour.stops.length;
        return this.begin(o, 'glideOut');
      }
      case 'glideOut':
      case 'glideIn': {
        const out = o.doing === 'glideOut';
        const to = out ? { s: o.from.s - SAIL.glide, d: way.lane(o.from.s - SAIL.glide, -1) } : (q as { s: number; d: number });
        const length = o.from.s - to.s;
        // gently away from the stage and gently up to it
        const want = out ? 0.25 + (o.pace.up - 0.25) * Math.min(1, o.t * 2) : Math.max(0.12, Math.min(SAIL.gliding, 0.12 + (1 - o.t) * 4));
        this.speed(o, want, dt * 3);
        o.t = Math.min(1, o.t + (Math.max(0.1, o.v) * dt) / length);
        o.s = o.from.s - length * o.t;
        o.d = o.from.d + (to.d - o.from.d) * ease(o.t);
        if (o.t < 1) return;
        if (out) return void (o.doing = 'sail');
        o.doing = 'moored';
        o.t = o.v = 0;
        return;
      }
      case 'turn': {
        this.speed(o, SAIL.turning, dt);
        const r = Math.abs(o.from.d);
        o.t = Math.min(1, o.t + (o.v * dt) / (Math.PI * r));
        const a = o.t * Math.PI;
        o.s = o.from.s + o.dir * r * Math.sin(a);
        const to = way.lane(o.from.s, -o.dir as Dir);
        o.d = (o.from.d + to) / 2 + ((o.from.d - to) / 2) * Math.cos(a);
        if (o.t < 1) return;
        o.dir = -o.dir as Dir;
        o.doing = 'sail';
        return;
      }
      case 'sail': {
        const stage = 'turn' in q ? null : q;
        const goal = 'turn' in q ? q.turn : q.s;
        // a stage is always taken against the current, from below
        const from = stage ? stage.s + SAIL.glide : goal;
        const rest = o.dir > 0 ? (stage ? from + 40 : goal) - o.s : o.s - from;
        const wrong = stage && o.dir < 0 && rest < -30;
        if (!wrong && rest > 0) {
          this.speed(o, this.follow(o, Math.min(o.cruise, SAIL.turning + rest / 30)), dt);
          o.s += o.dir * o.v * dt;
          o.d = way.lane(o.s, o.dir);
          return;
        }
        if (stage && o.dir < 0 && !wrong) {
          const taken = this.ships.some((p) => p !== o && p.tour && Math.abs(p.d - stage.d) < 40 && Math.abs(p.s - stage.s) < (p.doing === 'moored' ? 85 : p.doing === 'sail' ? 0 : SAIL.glide * 0.8));
          if (taken || !this.clear(o, 1, stage.s, from)) return this.speed(o, 0, dt); // holds its place against the current
          this.onCall?.(o, 'arrives');
          return this.begin(o, 'glideIn');
        }
        const r = Math.abs(o.d);
        const back = -o.dir as Dir;
        const [a, b] = o.dir > 0 ? [o.s, o.s + r] : [o.s - r, o.s];
        if (!this.clear(o, back, a - 30, b + 30)) return this.speed(o, 0, dt);
        if (!stage) o.stop = (o.stop + 1) % tour.stops.length;
        this.onCall?.(o, 'turns');
        return this.begin(o, 'turn');
      }
    }
  }

  private begin(o: Ship, doing: Doing): void {
    o.doing = doing;
    o.t = 0;
    o.from = { s: o.s, d: o.d };
  }

  /** Place and heading in the world. A long ship lies on the river's bend like a chord. */
  private pose(o: Ship): void {
    const { way } = this;
    let [ds, dd] = [o.dir as number, 0];
    if (o.doing === 'turn') {
      const a = o.t * Math.PI;
      ds = o.dir * Math.cos(a);
      dd = -Math.sign(o.from.d) * Math.sin(a);
    } else if (o.doing === 'glideIn' || o.doing === 'glideOut') {
      const q = o.doing === 'glideOut' ? way.lane(o.from.s - SAIL.glide, -1) : (o.tour!.stops[o.stop] as { d: number }).d;
      dd = ((q - o.from.d) * slope(o.t)) / SAIL.glide;
    } else if (o.doing === 'sail') {
      dd = ((way.lane(o.s + 60, o.dir) - way.lane(o.s - 60, o.dir)) / 120) * o.dir;
    }
    const p = way.at(o.s, o.d);
    const h = o.length * 0.35;
    // the river's own bend counts only along the river
    const [a, b] = [way.at(o.s - h), way.at(o.s + h)];
    const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const [tx, tz] = [(b.x - a.x) / l, (b.z - a.z) / l];
    const [fx, fz] = [tx * ds - tz * dd, tz * ds + tx * dd];
    o.heading = Math.atan2(-fx, -fz);
    [o.x, o.y, o.z] = [p.x, p.y, p.z];
  }
}
