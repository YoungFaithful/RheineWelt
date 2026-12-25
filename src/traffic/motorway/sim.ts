// Traffic on the motorway: who drives where, keeps his distance, overtakes on the left and goes back to the right.
// Everything lies in fixed arrays, one slot per vehicle; nothing is made while it runs. No three.js, no physics.
import { CARS_BY_HOUR, DENSITY, LORRIES_BY_HOUR, type MotorKind } from './kinds';
import { bendAt, type Line, type MotorwayNet, type Pose, type Way } from './net';

/** Slots for traffic, and behind them for others who drive there (the player, rivals, patrol cars). */
export const MOST = 300;
export const GUESTS = 16;
const ALL = MOST + GUESTS;

/** Traffic is kept up so far round a point that runs ahead of the player: so many seconds, at most so many metres. */
const REACH = 1250;
const KEEP = 1400;
const LEAD = 8;
const MOST_LEAD = 750;
/** Pieces of the road that are filled and emptied as a whole, metres. */
const CELL = 100;
/** Nobody comes in at the edge of the world nearer than this to the player. */
const UNSEEN = 380;
/** Seconds between two decisions of one driver. */
const THINK = 0.2;
/** How far one looks ahead, metres. */
const AHEAD = 420;
/** Somebody that much faster, m/s (80 km/h), is only cut off when he needs so many seconds to get there. */
export const FAST = 80 / 3.6;
export const FAR_OFF = 12;
/** Under this speed, m/s, one may pass on the right (60 km/h). */
const JAM = 16.7;
/** Lane numbers begin below 0: bit 0 of a lane mask is lane −LOW. */
const LOW = 6;
/** Metres before a lane ends at which one leaves it, and does not enter it any more. */
const LEAVES = 700;
/** One that ends within this belongs to a slip road: there one may pass on the right. */
const PARTS = 1000;
const ENTERS = 1100;
/** Seconds of indicator before one moves, and for the way across. */
const SIGNALS = 1.6;
const ACROSS = 4;
/** … and the metres a car needs at least to get across, and a lorry; nobody slides sideways standing. */
const CROSSES = 16;
const CROSSES_HEAVY = 34;
/** Share of a carriageway's traffic on a lane of a slip road. */
const ON_LINKS = 0.3;
const HARD = 9;

/** Free metres one demands behind oneself in the other lane, bumper to bumper. `own`, `his`: m/s. `must` = its lane ends, and the other makes room. */
export function gapBehind(own: number, his: number, must = false): number {
  const closing = his - own;
  if (must) return 2 + 0.25 * his + (closing > 0 ? (closing * closing) / 7 : closing * 0.2);
  const still = 4 + 0.7 * his;
  if (closing <= 0) return Math.max(5, still + closing);
  const brakes = still + closing * 2.5 + (closing * closing) / 4.4;
  return closing > FAST ? Math.max(brakes, closing * FAR_OFF) : brakes;
}
/** … and before oneself. */
export function gapAhead(own: number, his: number, must = false): number {
  const closing = own - his;
  const still = (must ? 2 : 4) + (must ? 0.2 : 0.55) * own;
  return closing <= 0 ? Math.max(must ? 2.5 : 4, still + closing) : still + closing * (must ? 0.5 : 1) + (closing * closing) / 3.6;
}

/** One way across, 0–1: starts and ends softly. */
const ease = (t: number): number => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * t * (t * (6 * t - 15) + 10));

export interface Watcher {
  x: number;
  z: number;
  vx: number;
  vz: number;
}

export class MotorwaySim {
  readonly alive = new Uint8Array(ALL);
  readonly line = new Int16Array(ALL);
  /** Metres along the line of its middle. */
  readonly s = new Float64Array(ALL);
  readonly lane = new Int8Array(ALL);
  readonly v = new Float32Array(ALL);
  readonly a = new Float32Array(ALL);
  readonly kind = new Uint8Array(ALL);
  /** Number for colour and lamps, new for each one. */
  readonly seed = new Uint32Array(ALL);
  /** −1 left, 1 right: indicator. */
  readonly turning = new Int8Array(ALL);
  readonly length = new Float32Array(ALL);
  /** Metres rolled, for the wheels. */
  readonly rolled = new Float32Array(ALL);
  /** Fastest it likes to go, m/s; seconds of distance it keeps. */
  readonly likes = new Float32Array(ALL);
  private headway = new Float32Array(ALL);
  private pull = new Float32Array(ALL);
  /** Lanes it is in, as bits. */
  private mask = new Uint16Array(ALL);
  /** Changing lanes: metres it comes from (from the middle of its new lane), and how much of the way is done, 1 = there. */
  private from = new Float32Array(ALL);
  private done = new Float32Array(ALL);
  private old = new Int8Array(ALL);
  /** Seconds until the next thought; seconds the indicator has been on; how long it has been in this lane. */
  private next = new Float32Array(ALL);
  private signal = new Float32Array(ALL);
  private since = new Float32Array(ALL);
  /** It has to change: metres left for that, Infinity = no need. */
  private must = new Float32Array(ALL);
  /** Whom it lets in, or −1. */
  private yields = new Int16Array(ALL);
  /** Exit it takes: index in the line's `out`, or −1; and up to where it has decided. */
  private exit = new Int16Array(ALL);
  private asked = new Float32Array(ALL);
  /** Where it came from the line before: for the tail. */
  private wasLine = new Int16Array(ALL);
  private wasLane = new Int8Array(ALL);
  private wasAt = new Float32Array(ALL);
  private joinedAt = new Float32Array(ALL);
  /** Somebody faster waits behind it. */
  private hurry = new Uint8Array(ALL);
  /** Seconds of shock after somebody touched it: it slows down and stays in its lane. */
  readonly shock = new Float32Array(ALL);
  /** It lies about after a crash and only stands in the way. */
  private wrecked = new Uint8Array(ALL);
  /** Half the width of a guest, his place across the line, his height. */
  private half = new Float32Array(ALL);
  private side = new Float32Array(ALL);
  /** What begins at 0 and at −1 for a new one. */
  private zero = [this.a, this.from, this.turning, this.signal, this.rolled, this.shock, this.hurry, this.wrecked];
  private none = [this.yields, this.exit, this.asked, this.wasLine];

  /** Slots in use, by line and metres, and where each line begins in there. */
  private order = new Int16Array(ALL);
  private place = new Int16Array(ALL).fill(-1);
  private used = 0;
  private first: Int16Array;

  private cellLine: Int16Array;
  private cellAt: Float32Array;
  private cellX: Float32Array;
  private cellZ: Float32Array;
  private active: Uint8Array;
  /** No world there. */
  private shut: Uint8Array;
  private cellOf: Int32Array;
  private wait = 0;
  private born = 0;
  private found = { who: -1, gap: Infinity };
  private p: Pose = { x: 0, y: 0, z: 0 };
  private q: Pose = { x: 0, y: 0, z: 0 };

  /** Hour of the day, 0–24. */
  hour = 12;
  /** Share of the full traffic: quality of the picture. */
  amount = 1;
  /** One in how many leaves at an exit. 0 = slip roads are empty. */
  leaving = 0.2;
  private limits: { id: string; line: number; from: number; to: number; v: number }[] = [];
  readonly count = { made: 0, gone: 0, full: 0, changes: 0, forced: 0 };

  constructor(
    readonly net: MotorwayNet,
    readonly kinds: readonly MotorKind[],
    private random: () => number = Math.random,
    /** Is there a world at this place? Elsewhere nobody drives. */
    open: (x: number, z: number) => boolean = () => true,
  ) {
    const n = net.lines.length;
    this.first = new Int16Array(n + 1);
    this.cellOf = new Int32Array(n + 1);
    let cells = 0;
    for (const l of net.lines) {
      this.cellOf[l.id] = cells;
      cells += Math.ceil(l.length / CELL);
    }
    this.cellOf[n] = cells;
    this.cellLine = new Int16Array(cells);
    [this.cellAt, this.cellX, this.cellZ] = [new Float32Array(cells), new Float32Array(cells), new Float32Array(cells)];
    this.active = new Uint8Array(cells);
    this.shut = new Uint8Array(cells);
    for (const l of net.lines) {
      for (let c = this.cellOf[l.id]!, at = 0; c < this.cellOf[l.id + 1]!; c++, at += CELL) {
        this.cellLine[c] = l.id;
        this.cellAt[c] = at;
        net.at(l, Math.min(l.length, at + CELL / 2), 0, this.p);
        this.cellX[c] = this.p.x;
        this.cellZ[c] = this.p.z;
        this.shut[c] = open(this.p.x, this.p.z) ? 0 : 1;
      }
    }
  }

  /** Bytes of all arrays, the net included. */
  get bytes(): number {
    let n = this.net.bytes;
    for (const v of Object.values(this)) if (ArrayBuffer.isView(v)) n += v.byteLength;
    return n;
  }

  /**
   * A limit of its own from–to on a line, metres and km/h: a display over the lanes, a building site. null takes it away.
   * The lower one of this and the sign beside the road counts.
   */
  setLimit(id: string, line: number, from: number, to: number, kmh: number | null): void {
    const k = this.limits.findIndex((q) => q.id === id);
    if (k >= 0) this.limits.splice(k, 1);
    if (kmh !== null) this.limits.push({ id, line, from, to, v: kmh / 3.6 });
  }

  /** Everybody gone, for a jump to another place: the next step fills the road again. */
  clear(): void {
    this.alive.fill(0, 0, MOST);
    this.active.fill(0);
    this.wait = 0;
    this.sort();
  }

  /** Fills the road anew where nobody sees it happen: the amount has changed. */
  refill(x: number, z: number): void {
    for (let c = 0; c < this.active.length; c++) if (Math.hypot(this.cellX[c]! - x, this.cellZ[c]! - z) > UNSEEN) this.active[c] = 0;
  }

  remove(i: number): void {
    if (!this.alive[i]) return;
    this.alive[i] = 0;
    this.count.gone++;
  }

  // ------------------------------------------------------------------ others who drive there

  /** (`y` NaN = height not known.) The player, a rival: slot 0 … GUESTS − 1, where he is and how fast. Off the motorway he is forgotten. */
  guest(slot: number, x: number, y: number, z: number, vx: number, vz: number, length: number, width: number): void {
    const i = MOST + slot;
    let [line, at] = [-1, -1];
    if (this.alive[i]) {
      const l = this.net.lines[this.line[i]!]!;
      at = this.net.nearest(l, x, z, 22);
      if (at >= 0) line = l.id;
    }
    // looking through all lines is for whoever is not on one yet; and where he may have changed to another
    let best = line < 0 ? Infinity : Math.abs(this.across(line, at, x, z));
    if (line < 0 || best > 6) {
      for (const l of this.net.lines) {
        if (l.id === line) continue;
        const s = this.net.nearest(l, x, z, 22);
        if (s < 0) continue;
        const d = Math.abs(this.across(l.id, s, x, z));
        this.net.at(l, s, 0, this.p);
        if (d < best && !(Math.abs(this.p.y - y) > 4)) [best, line, at] = [d, l.id, s];
      }
    }
    if (line < 0) return this.forget(slot);
    const l = this.net.lines[line]!;
    this.net.at(l, at, 0, this.p);
    if (Math.abs(this.p.y - y) > 4) return this.forget(slot);
    this.net.at(l, at + 1, 0, this.q);
    const [dx, dz] = [this.q.x - this.p.x, this.q.z - this.p.z];
    this.alive[i] = 1;
    this.line[i] = line;
    this.s[i] = at;
    this.v[i] = vx * dx + vz * dz;
    this.length[i] = length;
    this.half[i] = width / 2;
    this.side[i] = this.across(line, at, x, z);
    this.maskGuest(i);
  }

  /** This one was knocked off its way and is at this place now. */
  wreck(i: number, x: number, z: number): void {
    const l = this.net.lines[this.line[i]!]!;
    const at = this.net.nearest(l, x, z, 40);
    this.wrecked[i] = 1;
    this.v[i] = 0;
    this.half[i] = 1.6; // it may lie across
    if (at < 0) this.mask[i] = 0;
    else {
      this.s[i] = at;
      this.side[i] = this.across(l.id, at, x, z);
      this.maskGuest(i);
    }
  }

  forget(slot: number): void {
    this.alive[MOST + slot] = 0;
  }

  private across(line: number, at: number, x: number, z: number): number {
    const l = this.net.lines[line]!;
    this.net.at(l, at, 0, this.p);
    this.net.at(l, at, 1, this.q);
    return (x - this.p.x) * (this.q.x - this.p.x) + (z - this.p.z) * (this.q.z - this.p.z);
  }

  private maskGuest(i: number): void {
    const l = this.net.lines[this.line[i]!]!;
    const c = this.net.cut(l, this.s[i]!);
    let m = 0;
    let near = -1;
    let least = Infinity;
    for (let a = l.lo[c]!; a < l.hi[c]!; a++) {
      const d = Math.abs(this.side[i]! - this.net.sideOf(l, this.s[i]!, a));
      if (d < 1.2 + this.half[i]!) m |= 1 << (a + LOW);
      if (d < least) [least, near] = [d, a];
    }
    this.mask[i] = m;
    this.lane[i] = near;
  }

  // ------------------------------------------------------------------ who is where

  private sort(): void {
    const { order, line, s, alive } = this;
    // those who are gone drop out, those who are new come at the end; then it is nearly in order already
    let n = 0;
    for (let k = 0; k < this.used; k++) {
      const i = order[k]!;
      if (alive[i]) order[n++] = i;
      else this.place[i] = -1;
    }
    for (let i = 0; i < ALL; i++) if (alive[i] && this.place[i]! < 0) order[n++] = i;
    this.used = n;
    for (let k = 1; k < n; k++) {
      const i = order[k]!;
      const key = line[i]! * 1e6 + s[i]!;
      let j = k - 1;
      while (j >= 0 && line[order[j]!]! * 1e6 + s[order[j]!]! > key) {
        order[j + 1] = order[j]!;
        j--;
      }
      order[j + 1] = i;
    }
    for (let k = 0, l = 0; l < this.first.length; l++) {
      while (k < n && line[order[k]!]! < l) k++;
      this.first[l] = k;
    }
    for (let k = 0; k < n; k++) this.place[order[k]!] = k;
  }

  /** The next one ahead in a lane from a place on, its slot in `found`, and the free metres from there to its back end. */
  private lookAhead(l: Line, s: number, lane: number, reach: number, self: number, depth = 0): void {
    const { found, order } = this;
    if (!depth) [found.who, found.gap] = [-1, Infinity];
    const bit = 1 << (lane + LOW);
    const end = this.first[l.id + 1]!;
    let k = self >= 0 && this.line[self] === l.id && this.s[self] === s ? this.place[self]! + 1 : this.after(l.id, s);
    const [stop, way] = [this.laneEnd(l, lane, s), this.way];
    for (; k < end; k++) {
      const j = order[k]!;
      const d = this.s[j]! - s;
      if (d > reach || this.s[j]! > stop) break;
      if (j === self || !(this.mask[j]! & bit)) continue;
      found.who = j;
      found.gap = d - this.length[j]! / 2;
      return;
    }
    if (way && stop - s < reach && depth < 3) {
      this.lookAhead(way.to, way.toAt, way.toLane, reach - (stop - s), self, depth + 1);
      if (found.who >= 0) found.gap += stop - s;
    }
  }

  private lookBehind(l: Line, s: number, lane: number, reach: number, self: number, depth = 0): void {
    const { found, order } = this;
    if (!depth) [found.who, found.gap] = [-1, Infinity];
    const bit = 1 << (lane + LOW);
    const start = this.first[l.id]!;
    let k = (self >= 0 && this.line[self] === l.id && this.s[self] === s ? this.place[self]! : this.after(l.id, s)) - 1;
    let from = 0;
    const c = this.net.cut(l, s);
    for (let i = c; i >= 0; i--) if (lane < l.lo[i]! || lane >= l.hi[i]!) {
      from = l.cuts[i + 1] ?? s;
      break;
    }
    for (; k >= start; k--) {
      const j = order[k]!;
      const d = s - this.s[j]!;
      if (d > reach || this.s[j]! < from - 1) break;
      if (j === self || !(this.mask[j]! & bit)) continue;
      found.who = j;
      found.gap = d - this.length[j]! / 2;
      return;
    }
    if (s - from >= reach || depth >= 3) return;
    for (const w of l.in) {
      if (w.toLane !== lane || Math.abs(w.toAt - from) > 1) continue;
      this.lookBehind(w.from, w.at, w.lane, reach - (s - from), self, depth + 1);
      if (found.who >= 0) found.gap += s - from;
      return;
    }
  }

  /** First place in `order` on this line beyond s. */
  private after(line: number, s: number): number {
    let [a, b] = [this.first[line]!, this.first[line + 1]!];
    while (a < b) {
      const m = (a + b) >> 1;
      if (this.s[this.order[m]!]! <= s) a = m + 1;
      else b = m;
    }
    return a;
  }

  /** Metres along the line where this lane stops; `way` = where it goes on, null = nowhere. */
  private way: Way | null = null;
  private laneEnd(l: Line, lane: number, s: number): number {
    let c = this.net.cut(l, s) + 1;
    while (c < l.cuts.length && lane >= l.lo[c]! && lane < l.hi[c]!) c++;
    const at = c < l.cuts.length ? l.cuts[c]! : l.length;
    this.way = null;
    for (const w of l.out) if (w.lane === lane && Math.abs(w.at - at) < 1) this.way = w;
    return at;
  }

  // ------------------------------------------------------------------ driving

  step(dt: number, me: Watcher): void {
    this.wait -= dt;
    if (this.wait <= 0) {
      this.wait += 0.5;
      if (this.wait < 0) this.wait = 0.5;
      this.populate(me);
    }
    this.sort();
    const { order } = this;
    for (let k = 0; k < this.used; k++) {
      const i = order[k]!;
      if (i >= MOST || this.wrecked[i]) continue;
      this.next[i]! -= dt;
      if (this.next[i]! <= 0) {
        this.next[i] = THINK;
        this.think(i);
      }
    }
    for (let k = 0; k < this.used; k++) if (order[k]! < MOST && !this.wrecked[order[k]!]) this.a[order[k]!] = this.press(order[k]!);
    for (let k = 0; k < this.used; k++) if (order[k]! < MOST && !this.wrecked[order[k]!]) this.roll(order[k]!, dt);
  }

  /** How hard it presses the pedal, m/s². */
  private press(i: number): number {
    const l = this.net.lines[this.line[i]!]!;
    const [s, v, lane] = [this.s[i]!, this.v[i]!, this.lane[i]!];
    const nose = this.length[i]! / 2;
    let top = this.likes[i]!;
    const c = this.net.cut(l, s);
    if (l.limit[c]! < Infinity) top = Math.min(top, l.limit[c]! * (1 + (this.seed[i]! % 9) / 100));
    if (c + 1 < l.cuts.length && l.limit[c + 1]! < Infinity) top = Math.min(top, Math.sqrt(l.limit[c + 1]! ** 2 * 1.08 + 2 * Math.max(0, l.cuts[c + 1]! - s)));
    top = Math.min(top, bendAt(l, s));
    const stop = this.laneEnd(l, lane, s);
    const way = this.way;
    if (way && way.to.link && stop - s < 500) top = Math.min(top, Math.sqrt(bendAt(way.to, way.toAt) ** 2 + 2 * 1.4 * Math.max(0, stop - s)));
    for (const q of this.limits) if (q.line === l.id && s < q.to && s > q.from - 400) top = Math.min(top, s >= q.from ? q.v * (1 + (this.seed[i]! % 9) / 100) : Math.sqrt(q.v * q.v + 2 * (q.from - s)));
    if (this.shock[i]! > 0) top = Math.min(top, 17);
    const heavy = this.kinds[this.kind[i]!]!.heavy;
    // somebody faster waits behind it in an overtaking lane: it gets the thing over with
    if (this.hurry[i] && !heavy && lane + 1 < l.hi[c]!) top = Math.min(top * 1.15, l.limit[c]! * 1.12, 56);
    const pull = this.pull[i]!;
    const free = v <= top ? pull * (1 - (v / Math.max(top, 1)) ** 4) : -Math.min(1.6, (v - top) * 0.5);
    // whoever is in its lane, or still half in it
    let a = Math.min(free, this.trail(i, l, lane, AHEAD, free, pull));
    if (this.mask[i]! & ~(1 << (lane + LOW))) a = Math.min(a, this.trail(i, l, this.old[i]!, 200, free, pull));
    // the lane ends and does not go on
    if (!way && stop < l.length - 1) a = Math.min(a, this.follow(i, v, 0, stop - s - nose + 1, free, pull, stop - s > 250 ? 0 : HARD));
    // nobody passes on the right, except where the lanes part or in a jam
    const parts = stop < l.length - 1 && stop - s < PARTS;
    if (!parts && lane > l.lo[c]!) {
      this.lookAhead(l, s, lane - 1, 160, i);
      const j = this.found.who;
      // (also who is already half beside him falls back again)
      if (j >= 0 && this.v[j]! > JAM && v > JAM + 2) a = Math.min(a, this.follow(i, v, this.v[j]!, Math.max(1, this.found.gap - nose + 6), free, pull, this.found.gap > nose ? 3.5 : 1.2));
    }
    // lets somebody in who has to come over
    const y = this.yields[i]!;
    if (y >= 0 && this.alive[y] && this.line[y] === l.id) {
      // whoever is already beside it drives on, or the two would wait for each other
      const gap = this.s[y]! - s - nose - this.length[y]! / 2;
      if (gap > 0) a = Math.min(a, this.follow(i, v, this.v[y]!, gap, free, pull, 1.8));
    }
    // it has to come over itself: falls in behind the one ahead over there
    if (this.must[i]! < 260 && this.turning[i] && (this.exit[i]! < 0 || v > 20)) a = Math.min(a, this.trail(i, l, lane + this.turning[i]!, 200, free, pull, heavy || this.exit[i]! >= 0 ? 1.2 : 2));
    return Math.max(-HARD, a);
  }

  /** `follow` for the next one ahead in that lane; Infinity = nobody there. */
  private trail(i: number, l: Line, lane: number, reach: number, free: number, pull: number, most = HARD): number {
    this.lookAhead(l, this.s[i]!, lane, reach, i);
    const { who, gap } = this.found;
    return who < 0 ? Infinity : this.follow(i, this.v[i]!, this.v[who]!, gap - this.length[i]! / 2, free, pull, most);
  }

  /** Keeps its distance to somebody ahead (the intelligent driver model). `most` = brakes for him no harder than this. */
  private follow(i: number, v: number, his: number, gap: number, free: number, pull: number, most = HARD): number {
    const closing = v - his;
    const wish = 3 + Math.max(0, v * this.headway[i]! + (v * closing) / (2 * Math.sqrt(pull * 2.2)));
    let a = free > 0 ? free - pull * (wish / Math.max(gap, 0.5)) ** 2 : Math.min(free, -pull * ((wish / Math.max(gap, 0.5)) ** 2 - 1));
    // the model brakes early and long; for somebody far away it is enough to brake as hard as it takes
    if (closing > 0 && gap > 30) {
      const takes = (closing * closing) / (2 * Math.max(1, gap - 8 - his * this.headway[i]! * 0.6));
      if (takes < 0.7) a = Math.max(a, Math.min(free, 0) - 0.4);
    }
    return Math.max(-most, a);
  }

  private crosses(i: number): number {
    return this.length[i]! > 7 ? CROSSES_HEAVY : CROSSES;
  }

  /** How far across the part of it is that lies `back` metres behind its middle. */
  private tail(i: number, back: number): number {
    return this.done[i]! - back / Math.max(this.crosses(i), this.v[i]! * ACROSS);
  }

  private roll(i: number, dt: number): void {
    const v = this.v[i]!;
    const now = Math.max(0, v + this.a[i]! * dt);
    const ds = ((v + now) / 2) * dt;
    let l = this.net.lines[this.line[i]!]!;
    const stop = this.laneEnd(l, this.lane[i]!, this.s[i]!);
    const way = this.way;
    this.v[i] = now;
    this.s[i]! += ds;
    this.rolled[i]! += ds;
    if (this.done[i]! < 1) {
      this.done[i] = Math.min(1, this.done[i]! + Math.min(dt / ACROSS, ds / this.crosses(i)));
      // the old lane is free when the tail is out of it
      if (this.done[i]! >= 1 || this.tail(i, this.length[i]! / 2) > 0.74) this.mask[i] = 1 << (this.lane[i]! + LOW);
      if (this.done[i]! >= 0.75) this.turning[i] = 0;
    }
    if (this.s[i]! < stop) return;
    if (way) {
      // a change that is not finished goes on over there: the tail keeps its place
      this.wasLine[i] = l.id;
      this.wasLane[i] = this.lane[i]!;
      this.wasAt[i] = way.at;
      this.joinedAt[i] = way.toAt;
      this.s[i] = way.toAt + (this.s[i]! - way.at);
      l = way.to;
      this.line[i] = l.id;
      const both = this.mask[i]! & ~(1 << (this.lane[i]! + LOW));
      this.old[i]! += way.toLane - this.lane[i]!;
      this.lane[i] = way.toLane;
      this.mask[i] = (1 << (way.toLane + LOW)) | (both ? 1 << (this.old[i]! + LOW) : 0);
      this.exit[i] = -1;
      this.asked[i] = way.toAt;
      this.since[i] = 0;
    } else if (this.s[i]! >= l.length) this.remove(i);
    else {
      // over the end of the lane after all: never by the rules above, but it may not vanish from the net either
      const c = this.net.cut(l, this.s[i]!);
      const to = this.lane[i]! < l.lo[c]! ? l.lo[c]! : this.lane[i]! >= l.hi[c]! ? l.hi[c]! - 1 : this.lane[i]!;
      if (to !== this.lane[i]) {
        this.count.forced++;
        this.cross(i, to);
      }
    }
  }

  // ------------------------------------------------------------------ deciding

  private think(i: number): void {
    const l = this.net.lines[this.line[i]!]!;
    const [s, v, lane] = [this.s[i]!, this.v[i]!, this.lane[i]!];
    this.since[i]! += THINK;
    if (this.yields[i]! >= 0) {
      const y = this.yields[i]!;
      if (!this.alive[y] || !this.turning[y] || this.done[y]! < 1) this.yields[i] = -1;
    }
    this.must[i] = Infinity;
    if (this.done[i]! < 1 || this.shock[i]! > 0) return;
    const c = this.net.cut(l, s);
    this.choose(i, l, s);
    const need = this.needs(i, l, s, lane);
    if (need) return this.change(i, l, c, need, true);
    const kind = this.kinds[this.kind[i]!]!;
    const likes = Math.min(this.likes[i]!, l.limit[c]! * 1.08);
    this.lookAhead(l, s, lane, AHEAD, i);
    const nose = this.length[i]! / 2;
    const [who, gap] = [this.found.who, this.found.gap - nose];
    const his = who < 0 ? Infinity : this.v[who]!;
    // somebody faster comes up behind: he is let by as soon as there is room
    this.lookBehind(l, s, lane, 500, i);
    const closing = this.found.who < 0 ? 0 : this.v[this.found.who]! - v;
    const pressed = closing > 6 && this.found.gap - nose < closing * 11;
    this.hurry[i] = pressed || (this.found.who >= 0 && this.found.gap - nose < 1.2 * v && this.likes[this.found.who]! > this.likes[i]! + 2) ? 1 : 0;
    // back to the right
    if (lane + 1 < l.hi[c]! && this.since[i]! > (pressed ? 0.8 : 2.5) && this.stays(l, lane + 1, s)) {
      this.lookAhead(l, s, lane + 1, AHEAD, i);
      const slower = this.found.who < 0 ? 0 : Math.max(0.1, likes - this.v[this.found.who]!);
      const free = this.found.gap - nose - gapAhead(v, v - slower * 0.5);
      if (this.found.who < 0 || slower < 1.5 || free / slower > (pressed || this.hurry[i] ? 2 : 7)) return this.change(i, l, c, 1, false, pressed);
    }
    // somebody has to come over into its lane from the right: it makes room if it can
    const y = this.yields[i]!;
    if (y >= 0 && this.lane[y]! > lane && !kind.heavy && lane - 1 >= l.lo[c]! && this.stays(l, lane - 1, s)) {
      this.change(i, l, c, -1, false);
      if (this.turning[i]) return;
    }
    // out to overtake
    const slow = likes - his;
    if (slow > (kind.heavy ? 1.6 : 1.8) && gap < Math.max(1.6 * v + 15, (v - his) * 7 + v) && lane - 1 >= l.lo[c]! && this.since[i]! > 2 && this.stays(l, lane - 1, s)) {
      const lanes = l.hi[c]! - l.lo[c]!;
      // lorries: not at all where there are fewer than three lanes (the signs say so), never in the left one, and most of them never
      if (!kind.heavy || (lanes > 2 && lane - 1 > l.lo[c]! && this.seed[i]! % 5 === 0)) {
        this.lookAhead(l, s, lane - 1, AHEAD, i);
        if (this.found.who < 0 || this.v[this.found.who]! > his + 1.5 || this.found.gap > gap + 120) return this.change(i, l, c, -1, false);
      }
    }
    if (this.turning[i]) this.blink(i, 0);
  }

  /** At every exit ahead it is decided once whether to take it. */
  private choose(i: number, l: Line, s: number): void {
    const e = this.exit[i]!;
    // passed, or no chance any more to get over: he takes the next one
    if (e >= 0 && (l.out[e]!.at < s || (l.out[e]!.at - s < 140 && !l.out.some((w) => w.at === l.out[e]!.at && w.lane === this.lane[i])))) this.exit[i] = -1;
    if (this.exit[i]! >= 0) return;
    for (let k = 0; k < l.out.length; k++) {
      const w = l.out[k]!;
      if (w.at <= this.asked[i]! || w.at > l.length - 1) continue;
      if (w.at - s > 1200 || w.at - s < 350) return;
      this.asked[i] = w.at;
      if (this.leaving > 0 && this.random() < this.leaving) this.exit[i] = k;
      return;
    }
  }

  /** Has it to leave its lane? −1 to the left, 1 to the right, 0 = no. Sets `must`. */
  private needs(i: number, l: Line, s: number, lane: number): number {
    const e = this.exit[i]!;
    if (e >= 0) {
      const at = l.out[e]!.at;
      let [lo, hi] = [Infinity, -Infinity];
      for (const w of l.out) if (w.at === at) [lo, hi] = [Math.min(lo, w.lane), Math.max(hi, w.lane)];
      if (lane >= lo && lane <= hi) return 0;
      // not all of them a kilometre before: that only makes a queue in the right lane
      if (lane < lo && at - s > 300 + 220 * (lo - lane)) return 0;
      this.must[i] = at - s;
      const c = this.net.cut(l, s);
      // the lane that leads out may only begin further on
      if (lane < lo && lane + 1 < l.hi[c]!) return 1;
      return 0;
    }
    const stop = this.laneEnd(l, lane, s);
    if (stop > l.length - 1 || stop - s > LEAVES) return 0;
    if (this.way && this.leaving > 0 && stop - s < 60) return 0; // too late: it goes along
    this.must[i] = stop - s;
    const c = this.net.cut(l, stop + 1);
    return lane >= l.hi[c]! ? -1 : lane < l.lo[c]! ? 1 : 0;
  }

  /** Does that lane go on for long enough to enter it? */
  private stays(l: Line, lane: number, s: number): boolean {
    const stop = this.laneEnd(l, lane, s);
    return stop > l.length - 1 || stop - s > ENTERS;
  }

  /** Free metres it finds behind and ahead in a lane, and is that enough? */
  private room(i: number, l: Line, to: number, must: boolean, soon: boolean): boolean {
    const [s, v] = [this.s[i]!, this.v[i]!];
    const nose = this.length[i]! / 2;
    // beside it: whoever is there now
    this.lookAhead(l, s, to, AHEAD, i);
    const ahead = this.found.who < 0 || this.found.gap - nose >= gapAhead(v, this.v[this.found.who]!, must || soon);
    if (!ahead && !must) return false;
    this.lookBehind(l, s, to, 1000, i);
    if (this.found.who < 0) return ahead;
    const gap = this.found.gap - nose;
    const who = this.found.who;
    // a guest does not make room by himself
    if (ahead && gap >= gapBehind(v, this.v[who]!, must && who < MOST)) return true;
    if (must && who < MOST && gap > 1 && gap < 250) this.yields[who] = i;
    return false;
  }

  /** A guest who comes from behind much faster will pass on the left, whatever lane he is in now. */
  private cutsOff(i: number, l: Line, to: number): boolean {
    for (let g = MOST; g < ALL; g++) {
      if (!this.alive[g] || this.line[g] !== l.id) continue;
      const d = this.s[i]! - this.s[g]! - (this.length[i]! + this.length[g]!) / 2;
      if (d < -this.length[i]! || this.lane[g]! > to + 1) continue;
      const closing = this.v[g]! - this.v[i]!;
      if (closing > 3 && d < gapBehind(this.v[i]!, this.v[g]!)) return true;
    }
    return false;
  }

  /** Indicator on, and over as soon as it has blinked and there is room. */
  private change(i: number, l: Line, c: number, dir: number, must: boolean, soon = false): void {
    const to = this.lane[i]! + dir;
    if (to < l.lo[c]! || to >= l.hi[c]!) return;
    const free = this.room(i, l, to, must, soon) && !(dir < 0 && this.cutsOff(i, l, to));
    // without need one only signals when it can go
    if (!free && !must) return this.blink(i, 0);
    if (this.turning[i] !== dir) this.blink(i, dir);
    this.signal[i]! += THINK;
    if (free && this.signal[i]! >= SIGNALS) this.cross(i, to);
  }

  private blink(i: number, dir: number): void {
    this.turning[i] = dir;
    this.signal[i] = 0;
  }

  private cross(i: number, to: number): void {
    const l = this.net.lines[this.line[i]!]!;
    const s = this.s[i]!;
    this.from[i] = this.net.sideOf(l, s, this.lane[i]!) - this.net.sideOf(l, s, to);
    this.old[i] = this.lane[i]!;
    this.lane[i] = to;
    this.done[i] = 0;
    this.since[i] = 0;
    this.mask[i]! |= 1 << (to + LOW);
    this.count.changes++;
  }

  // ------------------------------------------------------------------ coming and going

  private populate(me: Watcher): void {
    const pace = Math.hypot(me.vx, me.vz);
    const lead = Math.min(MOST_LEAD, pace * LEAD) / (pace || 1);
    const [x, z] = [me.x + me.vx * lead, me.z + me.vz * lead];
    this.sort();
    for (let c = 0; c < this.active.length; c++) {
      const d = Math.hypot(this.cellX[c]! - x, this.cellZ[c]! - z);
      const on = !this.shut[c] && d < (this.active[c] ? KEEP : REACH);
      if (on && !this.active[c]) {
        this.active[c] = 1;
        this.fill(c);
      } else if (!on) this.active[c] = 0;
    }
    for (let i = 0; i < MOST; i++) {
      if (!this.alive[i]) continue;
      const c = this.cellOf[this.line[i]!]! + Math.floor(this.s[i]! / CELL);
      if (!this.active[Math.min(c, this.cellOf[this.line[i]! + 1]! - 1)]) this.remove(i);
    }
    // where the kept stretch begins others come in as they would from further back
    this.sort();
    for (let c = 0; c < this.active.length; c++) {
      if (!this.active[c]) continue;
      const l = this.net.lines[this.cellLine[c]!]!;
      const start = this.cellAt[c] === 0;
      if (start ? l.in.length > 0 : this.active[c - 1]) continue;
      if (Math.hypot(this.cellX[c]! - me.x, this.cellZ[c]! - me.z) < UNSEEN) continue;
      this.lanesIn(l, this.cellAt[c]! + 12, (lane, cars, lorries) => {
        const heavy = this.random() < lorries / (cars + lorries || 1);
        const often = ((cars * 34 + lorries * 23.5) / 1000) * 0.5;
        if (this.random() < often) this.put(l, this.cellAt[c]! + 12, lane, heavy);
      });
    }
  }

  /** How many cars and lorries per kilometre belong into each lane there. */
  private lanesIn(l: Line, s: number, each: (lane: number, cars: number, lorries: number) => void): void {
    if (this.amount <= 0 || (l.link && this.leaving <= 0)) return;
    const c = this.net.cut(l, s);
    const h = Math.floor(this.hour) % 24;
    const cars = CARS_BY_HOUR[h]! * this.amount;
    const lorries = LORRIES_BY_HOUR[h]! * this.amount;
    let [lo, hi] = [l.lo[c]!, l.hi[c]!];
    // lanes that end soon stay empty
    while (hi - 1 > lo && !this.stays(l, hi - 1, s)) hi--;
    while (lo + 1 < hi && !this.stays(l, lo, s)) lo++;
    for (let lane = lo; lane < hi; lane++) {
      const right = hi - 1 - lane;
      // a carriageway that only feeds slip roads is no busier than they are
      this.laneEnd(l, lane, s);
      const k = l.link || this.way?.to.link ? ON_LINKS : 1;
      if (right === 0) each(lane, DENSITY.right * cars * k, DENSITY.lorries * lorries * k);
      else if (lane === lo && hi - lo > 1) each(lane, (hi - lo === 2 ? DENSITY.middle * 0.7 : DENSITY.left) * cars * k, 0);
      else each(lane, DENSITY.middle * cars * k, 0.25 * lorries * k);
    }
  }

  private fill(c: number): void {
    const l = this.net.lines[this.cellLine[c]!]!;
    const from = this.cellAt[c]!;
    const to = Math.min(from + CELL, l.length - 5);
    this.lanesIn(l, from + 1, (lane, cars, lorries) => {
      const every = 1000 / Math.max(0.01, cars + lorries);
      // evenly spread with luck, a third of it as the least distance
      for (let s = from + -Math.log(1 - this.random()) * every * 0.7; s < to; s += every * (0.35 - 0.65 * Math.log(1 - this.random()))) {
        if (this.net.cut(l, s) !== this.net.cut(l, from + 1)) continue;
        if (this.put(l, s, lane, this.random() < lorries / (cars + lorries))) this.sort();
      }
    });
  }

  /** One vehicle there, if it fits; it has been driving for a while. */
  put(l: Line, s: number, lane: number, heavy: boolean): boolean {
    let i = 0;
    while (i < MOST && (this.alive[i] || this.place[i]! >= 0)) i++;
    if (i === MOST) {
      this.count.full++;
      return false;
    }
    let pick = this.random() * this.kinds.reduce((n, k) => n + (k.heavy === heavy ? k.share : 0), 0);
    let k = this.kinds.findIndex((q) => q.heavy === heavy && (pick -= q.share) <= 0);
    if (k < 0) k = this.kinds.findIndex((q) => q.heavy === heavy);
    const kind = this.kinds[k]!;
    const c = this.net.cut(l, s);
    const [left, lanes] = [lane === l.lo[c], l.hi[c]! - l.lo[c]!];
    // quick ones are found on the left, slow ones on the right
    const t = heavy ? this.random() : left && lanes > 1 ? 0.55 + 0.45 * this.random() : lane === l.hi[c]! - 1 ? 0.45 * this.random() : 0.15 + 0.6 * this.random();
    let likes = (kind.from + (kind.to - kind.from) * t) / 3.6;
    if (!heavy && left && lanes > 2) likes = Math.max(likes, (148 + 50 * this.random() ** 2) / 3.6);
    let v = Math.min(likes, l.limit[c]!, bendAt(l, s));
    const nose = kind.length / 2;
    this.lookAhead(l, s, lane, AHEAD, -1);
    if (this.found.who >= 0) {
      const gap = this.found.gap - nose;
      const his = this.v[this.found.who]!;
      if (gap < 8 + 0.9 * his) return false;
      if (gap < 100) v = Math.min(v, his);
      if (gap < gapAhead(v, his) + 0.5 * v) return false;
    }
    this.lookBehind(l, s, lane, 600, -1);
    if (this.found.who >= 0) {
      const gap = this.found.gap - nose;
      if (gap < gapBehind(v, this.v[this.found.who]!) + 0.4 * v) return false;
    }
    this.alive[i] = 1;
    this.kind[i] = k;
    this.seed[i] = ++this.born;
    this.line[i] = l.id;
    this.s[i] = s;
    this.lane[i] = this.old[i] = lane;
    this.v[i] = v;
    this.length[i] = kind.length;
    this.likes[i] = likes;
    this.headway[i] = heavy ? 1.5 + 1.1 * this.random() : 0.9 + 0.7 * this.random();
    this.pull[i] = kind.pull * (0.9 + 0.3 * this.random());
    this.mask[i] = 1 << (lane + LOW);
    this.done[i] = 1;
    this.since[i] = 3;
    this.next[i] = this.random() * THINK;
    this.must[i] = Infinity;
    for (const q of this.zero) q[i] = 0;
    for (const q of this.none) q[i] = -1;
    this.count.made++;
    return true;
  }

  // ------------------------------------------------------------------ where it is

  /** The place `back` metres behind the middle of a vehicle (ahead: negative), on the track it has driven. */
  spot(i: number, back: number, out: Pose): void {
    let l = this.net.lines[this.line[i]!]!;
    let s = this.s[i]! - back;
    let lane = this.lane[i]!;
    if (this.wasLine[i]! >= 0 && s < this.joinedAt[i]!) {
      s += this.wasAt[i]! - this.joinedAt[i]!;
      l = this.net.lines[this.wasLine[i]!]!;
      lane = this.wasLane[i]!;
    } else if (s > l.length && l.out.length) {
      for (const w of l.out) if (w.at > l.length - 1 && w.lane === lane) {
        s = w.toAt + (s - w.at);
        l = w.to;
        lane = w.toLane;
        break;
      }
    }
    // the tail was where the front is now a moment ago
    const t = this.tail(i, back);
    this.net.at(l, s, this.net.sideOf(l, s, lane) + (this.done[i]! < 1 || t < 1 ? this.from[i]! * (1 - ease(t)) : 0), out);
  }
}
