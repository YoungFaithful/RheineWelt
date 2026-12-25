// A bus keeps to its line, but not into what stands there: parked cars that reach into the lane, posts.
// At a stop it pulls in to the kerb, so that others get past it.
// Its way is looked at some metres ahead, as far as the solids are there (Lanes does the same for cars,
// edge by edge), and bent aside in time. Points it has reached are never moved.
import { LONG_BUS } from './bus';
import type { Clear, Path, PathPoint } from './lanes';
import type { Narrow, Service } from './sim';

/** Half a bus and a hand's breadth. */
export const BUS_HALF = 1.4;
/** Metres from the middle of a body to its axles. */
const BODY = 4;
/** Metres of the way ahead that are looked at, and points in one update: a whole line at once would be felt. */
const AHEAD = 140;
const AT_ONCE = 6;
/** The same before it is put down. */
export const START = 60;
/** Farthest to the left of its line, over the middle of the road if need be, in steps. */
const MOST = 2.6;
const STEP = 0.2;
/** Farthest to the right, at a stop. */
const PULL_IN = 1.6;
/** Metres sideways per metre driven. */
const SLOPE = 0.09;
/** So far behind the last point looked at nothing changes any more. */
const SETTLED = (MOST + PULL_IN) / SLOPE;

/** So far to the left it still meets a car; and narrow places nearer to each other than this are one. */
const MEETS = 0.45;
const JOINS = 25;

export class Aside {
  private points: readonly PathPoint[];
  /** Direction at each point as the line was made, and what it needs: the farthest it may be to the right, metres. */
  private dirs: { x: number; z: number; ux: number; uz: number }[];
  private need: number[] = [];
  /** Points that lie where they stay. */
  private done = 0;
  /** Where it stands at the kerb: metres along the way, and to the right. */
  private kerbs: { from: number; to: number; right: number }[];
  private last = 0;
  /** Places where the bus does not get past, however far it goes aside. */
  readonly shut: { x: number; z: number }[] = [];
  /** Where nobody can meet it, for `Vehicle.narrow`. */
  narrow: Narrow[] = [];

  constructor(path: Path, private clear: Clear, private known: (x: number, z: number) => boolean, stops: Service['stops'] = []) {
    this.kerbs = stops.map((p) => ({ from: p.s - LONG_BUS.length, to: p.s + 1, right: Math.min(PULL_IN, p.kerb ?? 0) }));
    this.points = [...path.points];
    this.dirs = this.points.map((p, i) => {
      const [a, b] = [this.points[Math.max(0, i - 1)]!, this.points[Math.min(this.points.length - 1, i + 1)]!];
      const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      return { x: p.x, z: p.z, ux: (b.x - a.x) / len, uz: (b.z - a.z) / len };
    });
  }

  private at(i: number, right: number): { x: number; z: number } {
    const d = this.dirs[i]!;
    return { x: d.x - d.uz * right, z: d.z + d.ux * right };
  }

  private free(i: number, right: number): boolean {
    // on a bridge nothing is parked, and the ground is far below
    if (this.points[i]!.y !== null) return true;
    const open = (i: number, j: number): boolean => {
      const [a, b] = [this.at(i, right), this.at(j, right)];
      return this.clear(a.x, a.z, b.x, b.z);
    };
    if (!open(i, i + 1)) return false;
    // in a bend the body lies straight between its axles, nearer to the inside than its line
    let [a, b] = [i, i + 1];
    while (a > 0 && this.points[i]!.s - this.points[a]!.s < BODY) a--;
    while (b < this.points.length - 1 && this.points[b]!.s - this.points[i]!.s < BODY) b++;
    return open(a, b);
  }

  private look(i: number): number {
    const s = this.points[i]!.s;
    const most = this.kerbs.find((k) => s >= k.from && s <= k.to)?.right ?? 0;
    if (this.free(i, 0)) {
      let right = 0;
      while (right < most && this.free(i, Math.min(most, right + STEP))) right = Math.min(most, right + STEP);
      return right;
    }
    for (let o = -STEP; o >= -MOST; o -= STEP) if (this.free(i, o)) return o;
    this.shut.push({ x: this.dirs[i]!.x, z: this.dirs[i]!.z });
    return 0;
  }

  private places(): Narrow[] {
    const out: { from: number; to: number }[] = [];
    this.need.forEach((o, i) => {
      if (o > -MEETS) return;
      const [from, to] = [this.points[i]!.s + o / SLOPE, this.points[i + 1]!.s - o / SLOPE];
      const last = out[out.length - 1];
      if (last && from < last.to + JOINS) [last.from, last.to] = [Math.min(last.from, from), Math.max(last.to, to)];
      else out.push({ from, to });
    });
    return out.map((n) => ({ ...n, line: this.dirs.filter((_, i) => this.points[i]!.s >= n.from && this.points[i]!.s <= n.to) }));
  }

  /** `s` = metres where its front is now. */
  update(s: number, many = AT_ONCE): void {
    const n = this.points.length;
    const had = this.need.length;
    for (let k = 0; k < many && this.need.length < n - 1; k++) {
      const i = this.need.length;
      const p = this.points[i]!;
      if (p.s > s + AHEAD) break;
      if (p.s < s) this.need.push(0); // passed already
      else if (this.known(p.x, p.z)) this.need.push(this.look(i));
      else break;
    }
    const seen = this.need.length;
    if (seen > had) this.narrow = this.places();
    const upTo = seen === n - 1 ? Infinity : seen ? this.points[seen - 1]!.s - SETTLED : -Infinity;
    for (; this.done < n && this.points[this.done]!.s <= upTo; this.done++) {
      const i = this.done;
      const p = this.points[i]!;
      const before = i ? p.s - this.points[i - 1]!.s : 0;
      let o = this.last + before * SLOPE;
      // both ends of a piece have to be as far aside as the piece needs
      for (let k = Math.max(0, i - 1); k < seen && this.points[k]!.s < p.s + SETTLED; k++) o = Math.min(o, this.need[k]! + Math.max(0, this.points[k]!.s - p.s) * SLOPE);
      if (p.s < s + 1) o = this.last;
      else o = Math.max(o, this.last - before * SLOPE * 2); // looked at late: no jump
      Object.assign(p, this.at(i, o));
      this.last = o;
    }
  }
}
