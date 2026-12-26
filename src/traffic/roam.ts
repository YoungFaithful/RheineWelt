// The bus lines of the whole city, driven only where the player is: a bus gets the piece of its line whose roads
// are read, drives on as more of them come, and is taken away where he has long left. The line in the middle of
// Benrath with its fixed timetable (lines.json) is not touched by this.
import type { Bounds } from '../core/types';
import type { Bus } from './bus';
import type { Lanes, Path } from './lanes';
import { extent, servicePath, type LineData } from './service';
import type { Service, Surroundings } from './sim';

/** A line in city-lines.json: `steps` = decimetres from point to point, the first from the world's zero. */
export interface CityLine {
  ref: string;
  mode: string;
  to: string;
  steps: number[];
  stops: { name: string; s: number; side: string }[];
}
export type Way = { path: Path; service: Service };

/** Metres from the player within which a bus is put onto its line, and from where it is taken away. */
const REACH = 380;
const GONE = 520;
/** Metres of the line behind a bus and before it that its way is made of; it grows when so little is left. */
const BEHIND = 70;
const AHEAD = 900;
const GROWS = 260;
/** Not worth a bus. */
const SHORT = 150;
/** Buses at a time beside those with the fixed timetable. */
const MOST = 6;
/** Seconds between two looks for a line without a bus, and until a line is tried again after a bus or in vain. */
const LOOK = 1;
const AGAIN = 75;
const VAIN = 8;
/** Places looked at in one go: every one costs a way. */
const TRIES = 2;
const STEP = 15;

interface Run {
  bus: Bus;
  line: Line;
  /** Metres of the line where the bus's way begins and ends. */
  from: number;
  to: number;
  retry: number;
}

class Line {
  readonly s: number[] = [];
  readonly x: number[] = [];
  readonly z: number[] = [];
  /** Seconds until it is tried again. */
  wait = 0;
  /** What it covers. */
  private box: Bounds;

  constructor(readonly data: CityLine) {
    let [x, z, s] = [0, 0, 0];
    for (let i = 0; i < data.steps.length; i += 2) {
      const [dx, dz] = [data.steps[i]! / 10, data.steps[i + 1]! / 10];
      x += dx;
      z += dz;
      if (i) s += Math.hypot(dx, dz);
      this.x.push(x);
      this.z.push(z);
      this.s.push(s);
    }
    this.box = extent(this.x.flatMap((x, i) => [x, this.z[i]!]));
  }

  get length(): number {
    return this.s[this.s.length - 1]!;
  }

  at(s: number): { x: number; z: number } {
    let i = 1;
    while (i < this.s.length - 1 && this.s[i]! < s) i++;
    const k = Math.max(0, Math.min(1, (s - this.s[i - 1]!) / (this.s[i]! - this.s[i - 1]! || 1)));
    return { x: this.x[i - 1]! + (this.x[i]! - this.x[i - 1]!) * k, z: this.z[i - 1]! + (this.z[i]! - this.z[i - 1]!) * k };
  }

  /** Places every few metres that lie within `r` of a point. */
  near(x: number, z: number, r: number): { s: number; x: number; z: number; away: number }[] {
    const out: { s: number; x: number; z: number; away: number }[] = [];
    const { x0, x1, z0, z1 } = this.box;
    if (x < x0 - r || x > x1 + r || z < z0 - r || z > z1 + r) return out;
    for (let i = 1; i < this.s.length; i++) {
      const len = this.s[i]! - this.s[i - 1]!;
      if (Math.hypot(this.x[i]! - x, this.z[i]! - z) > r + len) continue;
      for (let s = Math.ceil(this.s[i - 1]! / STEP) * STEP; s < this.s[i]!; s += STEP) {
        const p = this.at(s);
        const away = Math.hypot(p.x - x, p.z - z);
        if (away < r) out.push({ s, ...p, away });
      }
    }
    return out;
  }

  /** The piece between these two, as servicePath wants it. */
  piece(from: number, to: number): LineData {
    const [a, b] = [this.at(from), this.at(to)];
    const line = [a.x, a.z];
    this.s.forEach((s, i) => s > from + 0.1 && s < to - 0.1 && line.push(this.x[i]!, this.z[i]!));
    line.push(b.x, b.z);
    const { ref, mode, stops } = this.data;
    return { ref, mode, to: this.data.to, line, stops: stops.filter((q) => q.s > from && q.s < to).map((q) => ({ ...q, s: q.s - from })) };
  }
}

export class CityBuses {
  readonly runs: Run[] = [];
  private lines: Line[];
  private look = 0;

  constructor(private o: {
    lines: readonly CityLine[];
    lanes: Lanes;
    tracks: readonly Path[];
    /** Are the roads there read? */
    known(x: number, z: number): boolean;
    /** Does this straight piece lead into a street that is closed for a while? */
    closed?(ax: number, az: number, bx: number, bz: number): boolean;
    /** Here the fixed timetable is enough: buses come through, none begins. */
    quiet(x: number, z: number): boolean;
    /** Puts a bus with its front axle `from` metres on this way; null = somebody is there. */
    put(way: Way, from: number, fresh: boolean): Bus | null;
    /** A new way for this bus, which stands exactly on it. */
    onto(bus: Bus, way: Way): void;
    has(bus: Bus): boolean;
    leave(bus: Bus): void;
  }) {
    this.lines = o.lines.map((l) => new Line(l));
  }

  private way(line: Line, from: number, to: number): Way | null {
    const piece = line.piece(from, to);
    const { x0, x1, z0, z1 } = extent(piece.line);
    const { all, junction } = this.o.lanes;
    const reach = (a: number, b: number, c: number, d: number): boolean => Math.max(a, b) > c - 5 && Math.min(a, b) < d + 5;
    return servicePath(piece, { all: all.filter((e) => reach(e.ax, e.bx, x0, x1) && reach(e.az, e.bz, z0, z1)), junction }, this.o.tracks);
  }

  /** As far as the roads are read and open, from there on. A bus that comes to such an end leaves its line and drives out of sight (`driveOn`). */
  private readTo(line: Line, s: number, most: number, dir: 1 | -1): number {
    let to = s;
    while (Math.abs(to - s) < most) {
      const next = Math.max(0, Math.min(line.length, to + dir * 20));
      const p = line.at(next);
      if (next === to || !this.o.known(p.x, p.z)) break;
      const q = line.at(to);
      if (this.o.closed?.(q.x, q.z, p.x, p.z)) break;
      to = next;
    }
    return to;
  }

  /** Metres on the way where it is nearest to this point. */
  private static on(path: Path, x: number, z: number): { s: number; off: number } {
    const p = { x: 0, z: 0, y: null as number | null };
    let [best, off] = [0, Infinity];
    const try_ = (s: number): void => {
      path.at(s, p);
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < off) [best, off] = [s, d];
    };
    for (let s = 0; s <= path.length; s += 1) try_(s);
    for (let s = best - 1, end = best + 1; s <= end; s += 0.05) if (s >= 0 && s <= path.length) try_(s);
    return { s: best, off };
  }

  private begin(line: Line, env: Surroundings, fresh: boolean): boolean {
    const least = fresh ? 25 : 60;
    const places = line.near(env.x, env.z, REACH).filter((p) => p.away > least && !this.o.quiet(p.x, p.z) && this.o.known(p.x, p.z) && (fresh || !env.sees(p.x, p.z)));
    if (!places.length) return false;
    // where it comes towards the player first, not all at the same distance
    const middle = line.near(env.x, env.z, REACH).reduce((a, b) => (b.away < a.away ? b : a)).s;
    const order = places.map((p) => ({ p, rank: (p.s < middle ? 0 : 1000) + Math.random() * 300 })).sort((a, b) => a.rank - b.rank);
    for (const { p } of order.slice(0, fresh ? TRIES * 2 : TRIES)) {
      const [from, to] = [this.readTo(line, p.s, BEHIND, -1), this.readTo(line, p.s, AHEAD, 1)];
      if (to - from < SHORT) continue;
      const way = this.way(line, from, to);
      if (!way) continue;
      const at = CityBuses.on(way.path, p.x, p.z);
      if (at.off > 12) continue;
      const bus = this.o.put(way, at.s, fresh);
      if (!bus) continue;
      this.runs.push({ bus, line, from, to, retry: 0 });
      return true;
    }
    return false;
  }

  /** More of its line is read: on with it, without the bus noticing. */
  private grow(r: Run): boolean {
    const { bus, line } = r;
    if (bus.path.length - bus.s > GROWS || r.to > line.length - 1 || bus.staying > 0 || bus.backs > 0) return false;
    const here = line.near(bus.x, bus.z, 40).filter((p) => p.s > r.from - 40 && p.s < r.to + 40);
    if (!here.length) return false;
    const s = here.reduce((a, b) => (b.away < a.away ? b : a)).s;
    const to = this.readTo(line, s, AHEAD, 1);
    if (to < r.to + 60) return false;
    const from = this.readTo(line, s, BEHIND, -1);
    const way = this.way(line, from, to);
    if (!way) return false;
    // the same line under the whole bus, or it would jump aside
    const p = { x: 0, z: 0, y: null as number | null };
    bus.path.at(bus.s, p);
    const at = CityBuses.on(way.path, p.x, p.z);
    for (const d of [-bus.tail, 0, bus.nose, bus.nose + 4]) {
      if (at.s + d < 0) return false;
      const q = { x: 0, z: 0, y: null as number | null };
      bus.path.at(bus.s + d, p);
      way.path.at(at.s + d, q);
      if (Math.hypot(p.x - q.x, p.z - q.z) > 0.12) return false;
    }
    bus.s = at.s;
    this.o.onto(bus, way);
    [r.from, r.to] = [from, to];
    return true;
  }

  /** `fresh`: the player has just come here, buses may stand in the picture. */
  update(dt: number, env: Surroundings, fresh: boolean): void {
    for (let i = this.runs.length - 1; i >= 0; i--) {
      const { bus } = this.runs[i]!;
      if (this.o.has(bus)) {
        if (Math.hypot(bus.x - env.x, bus.z - env.z) < GONE || env.sees(bus.x, bus.z)) continue;
        this.o.leave(bus);
      }
      this.runs.splice(i, 1);
    }
    for (const r of this.runs) {
      if ((r.retry -= dt) > 0) continue;
      r.retry = 2;
      if (this.grow(r)) break; // one in a picture
    }
    for (const l of this.lines) l.wait -= dt;
    if ((this.look -= dt) > 0 && !fresh) return;
    this.look = LOOK;
    if (fresh) for (const l of this.lines) l.wait = 0;
    // the ones that wait longest first; at the start the nearest
    const free = this.lines.filter((l) => l.wait <= 0 && !this.runs.some((r) => r.line === l));
    const far = new Map(fresh ? free.map((l) => [l, Math.min(...l.near(env.x, env.z, REACH).map((p) => p.away))]) : []);
    free.sort((a, b) => (fresh ? far.get(a)! - far.get(b)! || 0 : a.wait - b.wait));
    for (const l of free) {
      if (this.runs.length >= MOST) return;
      if (!l.near(env.x, env.z, REACH).length) continue;
      const done = this.begin(l, env, fresh);
      l.wait = done ? AGAIN : VAIN;
      if (!fresh) return; // one in a picture
    }
  }
}
