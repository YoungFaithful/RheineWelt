// Trams of several lines on the same tracks. Where two tracks come together, cross, or are one track for both
// directions, only one of the two may be: whoever comes first goes first. Behind each other on the same
// track they keep their distance by themselves, as the cars do.
import type { Vec3 } from '../../core/types';
import type { Vehicle } from '../sim';
import type { RailPath } from './path';

/** Metres between the middles of two tracks on which trams pass each other. */
const CLEAR = 2.55;
/** So near each other two lines run on the same track, metres; and for so long, before it counts as that. */
const SAME = 0.6;
const LONG = 12;
/** The track is looked at every so many metres. */
const STEP = 2;
/** Metres kept free before and behind such a place. */
const MARGIN = 3;
/** Metres kept free between two trams where one of them appears. */
const APART = 25;
/** Of two that come together the one on the branch waits: the other is not more than so many metres farther away. */
const TOGETHER = 10;
/** Radians it turns more than the other track, to be the branch. */
const BRANCH = 0.05;
/** Metres along a track that comes past the same place again. */
const LOOP = 60;

/** One track's stretch of such a place. */
export interface Side {
  path: RailPath;
  from: number;
  to: number;
  /** The other track's stretch: a tram there keeps this one out. */
  other: Side;
  /** How far the track turns here, radians: the straighter one is the main track. */
  bend: number;
}

interface Sample extends Vec3 {
  path: number;
  s: number;
  ux: number;
  uz: number;
}
interface Run {
  path: number;
  last: number;
  /** Of every sample: metres along the first track, along the other, and whether both run on one track. */
  at: { a: number; b: number; same: boolean }[];
}

const CELL = 4;
const key = (i: number, j: number): number => i * 1000003 + j;

function sample(path: RailPath, n: number): Sample[] {
  const out: Sample[] = [];
  for (let s = 0; s + 1 < path.length; s += STEP) {
    const [p, q] = [path.spot(s), path.spot(s + 1)];
    const len = Math.hypot(q.x - p.x, q.z - p.z) || 1;
    out.push({ path: n, s, x: p.x, z: p.z, y: p.y!, ux: (q.x - p.x) / len, uz: (q.z - p.z) / len });
  }
  return out;
}

/** Of every track the stretches where only one of two trams may be, in the order of the track. */
export function sharedPlaces(paths: readonly RailPath[]): Map<RailPath, Side[]> {
  const tracks = paths.map(sample);
  const cells = new Map<number, Sample[]>();
  for (const p of tracks.flat()) {
    const k = key(Math.floor(p.x / CELL), Math.floor(p.z / CELL));
    const list = cells.get(k);
    if (list) list.push(p);
    else cells.set(k, [p]);
  }
  const sides = new Map<RailPath, Side[]>(paths.map((p) => [p, []]));
  const bend = (path: RailPath, from: number, to: number): number => {
    const track = tracks[paths.indexOf(path)]!;
    const [a, b] = [from, to].map((s) => track[Math.max(0, Math.min(track.length - 1, Math.round(s / STEP)))]!) as [Sample, Sample];
    return Math.acos(Math.max(-1, Math.min(1, a.ux * b.ux + a.uz * b.uz)));
  };
  const close = (n: number, r: Run): void => {
    // from where they are on one track for a while the one behind sees the one ahead, also where they part again
    let end = r.at.length;
    for (let i = 0, k = 0; i < r.at.length; i++) {
      k = r.at[i]!.same ? k + 1 : 0;
      if (k * STEP >= LONG) {
        end = i + 1 - k;
        break;
      }
    }
    if (!end) return;
    const part = r.at.slice(0, end);
    const [pa, pb] = [paths[n]!, paths[r.path]!];
    const bs = part.map((q) => q.b);
    const a = { path: pa, from: part[0]!.a - MARGIN, to: part[end - 1]!.a + MARGIN } as Side;
    const b = { path: pb, from: Math.min(...bs) - MARGIN, to: Math.max(...bs) + MARGIN, other: a } as Side;
    a.other = b;
    for (const q of [a, b]) {
      q.bend = bend(q.path, q.from, q.to);
      sides.get(q.path)!.push(q);
    }
  };
  tracks.forEach((track, n) => {
    let runs: Run[] = [];
    for (const p of track) {
      const [i, j] = [Math.floor(p.x / CELL), Math.floor(p.z / CELL)];
      const near: { q: Sample; d: number }[] = [];
      for (let a = i - 1; a <= i + 1; a++) {
        for (let b = j - 1; b <= j + 1; b++) {
          for (const q of cells.get(key(a, b)) ?? []) {
            if (q.path < n || (q.path === n && q.s < p.s + LOOP) || Math.abs(q.y - p.y) > 3) continue;
            const [dx, dz] = [q.x - p.x, q.z - p.z];
            // across its direction, not to the nearest sample
            const along = dx * q.ux + dz * q.uz;
            const d = Math.abs(along) <= STEP ? Math.abs(dx * q.uz - dz * q.ux) : Math.hypot(dx, dz);
            if (d > CLEAR) continue;
            const one = near.find((k) => k.q.path === q.path && Math.abs(k.q.s - q.s) < 12);
            if (!one) near.push({ q, d });
            else if (d < one.d) Object.assign(one, { q, d });
          }
        }
      }
      for (const { q, d } of near) {
        let run = runs.find((r) => r.path === q.path && r.last < p.s && Math.abs(r.at[r.at.length - 1]!.b - q.s) < 15);
        if (!run) runs.push((run = { path: q.path, last: p.s, at: [] }));
        run.at.push({ a: p.s, b: q.s, same: d < SAME && p.ux * q.ux + p.uz * q.uz > 0.75 });
        run.last = p.s;
      }
      runs = runs.filter((r) => r.last > p.s - 3 * STEP || void close(n, r));
    }
    for (const r of runs) close(n, r);
  });
  for (const list of sides.values()) list.sort((p, q) => p.from - q.from);
  return sides;
}

/** Who waits for whom there. */
export class SharedTracks {
  readonly sides: Map<RailPath, Side[]>;
  /** What a tram has been given and not yet left behind. */
  private given = new Map<Vehicle, Side[]>();
  /** Who stands before such a place or comes to it, since when, and what he wants: the lowest `turn` goes first. */
  private asked = new Map<Vehicle, { turn: number; wants: Side[]; free: boolean }>();

  constructor(paths: readonly RailPath[]) {
    this.sides = sharedPlaces(paths);
  }

  /** Metres to the place where this tram waits, Infinity if it may go on. */
  gate(v: Vehicle, reach: number, others: readonly Vehicle[], now: number): number {
    const front = v.s + v.nose;
    for (const m of [this.given, this.asked]) for (const o of m.keys()) if (o.hand || !others.includes(o)) m.delete(o);
    const given = (this.given.get(v) ?? []).filter((q) => q.to > v.s - v.tail);
    this.given.set(v, given);
    const next = (this.sides.get(v.path as RailPath) ?? []).find((q) => q.from > front - 0.5 && !given.includes(q));
    const d = next ? Math.max(0, next.from - front) : Infinity;
    // behind another one it is not its turn
    if (!next || d > reach || v.ahead.gap < d) {
      this.asked.delete(v);
      return Infinity;
    }
    const wants = this.chain(v, next.from, next.to);
    if (next.bend > next.other.bend + BRANCH && this.comes(next.other, d + TOGETHER, others)) {
      this.asked.delete(v);
      return d;
    }
    const mine = { turn: this.asked.get(v)?.turn ?? now + (v.id % 1000) * 1e-6, wants, free: this.roomBehind(v, wants, others) };
    this.asked.set(v, mine);
    if (!mine.free || this.held(v, wants, others) || [...this.asked].some(([o, his]) => o !== v && his.free && his.turn < mine.turn && meet(wants, his.wants))) return d;
    given.push(...wants);
    this.asked.delete(v);
    return Infinity;
  }

  /** May this tram, not yet on the way, appear where it is, `v` m/s fast? It then has the places it stands in or cannot stop before. */
  appears(v: Vehicle, speed: number, others: readonly Vehicle[]): boolean {
    const front = v.s + v.nose;
    const rear = v.s - v.tail;
    const trams = others.filter((o) => o !== v && o.kind.rail === 'tram' && Math.hypot(o.x - v.x, o.z - v.z) < 200);
    if (this.onWay(v, rear - APART, front + APART + speed * speed, trams)) return false;
    const wants = this.chain(v, rear, front + 5 + speed * speed);
    if (this.held(v, wants, others)) return false;
    this.given.set(v, wants);
    return true;
  }

  /** One on the main track is on its way to this place and as near, and nothing holds it up. */
  private comes(q: Side, near: number, others: readonly Vehicle[]): boolean {
    return others.some((o) => {
      const d = q.from - o.s - o.nose;
      return o.path === q.path && d > 0 && d < near && o.v > 1 && o.staying <= 0 && o.reason !== 'signal' && o.ahead.gap > d && !o.service?.stops.some((p) => p.s > o.s + o.nose && p.s < q.from);
    });
  }

  /** The places between here and there, and those behind them until there is room for the whole tram to stand. */
  private chain(v: Vehicle, from: number, to: number): Side[] {
    const out: Side[] = [];
    for (const q of this.sides.get(v.path as RailPath) ?? []) {
      if (q.to <= from) continue;
      if (q.from >= to + (out.length ? v.kind.length + 2 : 0)) break;
      out.push(q);
      to = Math.max(to, q.to);
    }
    return out;
  }

  /** A tram stands or drives on the other track of one of these places, or has been given it. */
  private held(v: Vehicle, wants: readonly Side[], others: readonly Vehicle[]): boolean {
    return wants.some(({ other: q }) => others.some((o) => o !== v && o.path === q.path && ((o.s + o.nose > q.from && o.s - o.tail < q.to) || !!this.given.get(o)?.includes(q))));
  }

  /** Nobody is in there on the same track, nor where this one will stand when it is through. */
  private roomBehind(v: Vehicle, wants: readonly Side[], others: readonly Vehicle[]): boolean {
    const to = Math.max(...wants.map((q) => q.to)) + v.kind.length + 2;
    const trams = others.filter((o) => o !== v && o.kind.rail === 'tram' && !this.givenAcross(o, wants));
    return !this.onWay(v, wants[0]!.from, Math.min(to, v.path.length), trams);
  }

  /** Is this one inside on the other track? Then it is `held` that says so. */
  private givenAcross(o: Vehicle, wants: readonly Side[]): boolean {
    return wants.some(({ other: q }) => o.path === q.path && o.s + o.nose > q.from && o.s - o.tail < q.to);
  }

  private onWay(v: Vehicle, from: number, to: number, trams: readonly Vehicle[]): boolean {
    if (!trams.length) return false;
    const p = { x: 0, z: 0, y: 0 as number | null };
    const boxes = trams.flatMap((o) => o.boxes());
    for (let s = Math.max(0, from); s < to; s += 4) {
      v.path.at(s, p);
      for (const b of boxes) {
        const [dx, dz] = [p.x - b.x, p.z - b.z];
        const [sin, cos] = [Math.sin(b.heading), Math.cos(b.heading)];
        // on the same track, not on the one beside
        if (Math.abs(dx * cos - dz * sin) < 1.3 && Math.abs(dx * sin + dz * cos) < b.halfLength + 2 && Math.abs((b.y ?? p.y!) - p.y!) < 3) return true;
      }
    }
    return false;
  }
}

const meet = (a: readonly Side[], b: readonly Side[]): boolean => a.some((q) => b.includes(q.other));
