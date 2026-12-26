// Where wheels run on a street, how old its asphalt is, and how worn its paint: one lane frame for
// both, worked out from the tile's roads when the tile loads. No three.js in here; the shader in
// streets.ts draws it. Everything follows from class, width, lanes and mapped smoothness, the rest
// from a number made of the street's name, so a street looks the same on every start.
import type { RoadLine } from '../../core/types';

/** What the map may say beyond RoadLine. */
export type WearRoad = RoadLine & { lanes?: number; smoothness?: string };

/** rank: who runs through at a junction; load: wear in the wheel track, 0..1; age: of the asphalt, 0 = new, 1 = very old. */
const CLASSES: Readonly<Record<string, { rank: number; load: number; age: number }>> = {
  trunk: { rank: 8, load: 1, age: 0.42 }, trunk_link: { rank: 7, load: 0.85, age: 0.45 },
  primary: { rank: 6, load: 1, age: 0.45 }, primary_link: { rank: 5, load: 0.85, age: 0.48 },
  secondary: { rank: 5, load: 0.95, age: 0.5 }, secondary_link: { rank: 4, load: 0.8, age: 0.52 },
  tertiary: { rank: 4, load: 0.85, age: 0.58 }, tertiary_link: { rank: 3, load: 0.7, age: 0.58 },
  unclassified: { rank: 2, load: 0.42, age: 0.64 }, residential: { rank: 2, load: 0.38, age: 0.66 },
  living_street: { rank: 1, load: 0.2, age: 0.5 }, service: { rank: 0, load: 0.22, age: 0.72 },
};
const SMOOTH: Readonly<Record<string, number>> = { excellent: -0.3, good: -0.1, intermediate: 0.18, bad: 0.32, very_bad: 0.36 };

/** A stable number 0..1 from a text. */
export function seedOf(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

const clamp = (v: number, lo = 0, hi = 1): number => Math.min(hi, Math.max(lo, v));
const smooth = (a: number, b: number, v: number): number => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

export function lanesOf(road: Pick<WearRoad, 'lanes' | 'width' | 'oneway'>): number {
  // a lane is at least 2.3 m wide: "2 lanes" on a yard's 3.5 m is a slip of the map
  const most = Math.max(1, Math.floor(road.width / 2.3));
  return Math.min(most, road.lanes ?? (road.width >= 5.5 && !road.oneway ? 2 : 1));
}

/** Age of the asphalt, 0..1. */
export function ageOf(road: Pick<WearRoad, 'class' | 'smoothness'>, seed: number): number {
  return clamp((CLASSES[road.class]?.age ?? 0.6) + (SMOOTH[road.smoothness ?? ''] ?? 0) + (seed - 0.5) * 0.3, 0.05, 0.98);
}

/** Share of the paint that is gone in the middle of a wheel track. Busy streets are worn there and fresh between; quiet ones are evenly tired. */
export const paintLoss = (cls: string): number => 0.66 * (CLASSES[cls]?.load ?? 0.3) - 0.02;

interface Way {
  road: WearRoad;
  pts: number[];
  /** Length up to each corner. */
  at: number[];
  len: number;
  half: number;
  lanes: number;
  rank: number;
  load: number;
  seed: number;
  age: number;
  /** Junctions on this way: place along it, how far the other road reaches, how much stopping and turning there is. */
  mouths: { at: number; reach: number; hard: number }[];
  /** Ends where the lanes of the next way are not the same: the tracks fade out there. */
  breaks: number[];
  /** Ways that carry on where this one ends. */
  onward: Set<Way>;
  /** Painted lines beside where the map's middle line would have them: [along, metres]. */
  shifts: [number, number][];
}

/** The place of a point beside a way: metres to the right of its line, and along it. */
interface Foot { side: number; along: number }

function foot(w: Way, x: number, z: number): Foot & { off: number } {
  const p = w.pts;
  let [best, side, along] = [Infinity, 0, 0];
  const last = p.length / 2 - 2;
  for (let i = 0; i <= last; i++) {
    const [ax, az] = [p[i * 2]!, p[i * 2 + 1]!];
    const l = w.at[i + 1]! - w.at[i]!;
    if (l < 0.01) continue;
    const [ux, uz] = [(p[i * 2 + 2]! - ax) / l, (p[i * 2 + 3]! - az) / l];
    const t = (x - ax) * ux + (z - az) * uz;
    const s = clamp(t, 0, l);
    const d = Math.hypot(x - ax - ux * s, z - az - uz * s);
    if (d >= best) continue;
    best = d;
    const right = (z - az) * ux - (x - ax) * uz;
    // beyond an end the line goes on straight; round a corner the distance is kept, not the projection
    const open = (i === 0 && t < 0) || (i === last && t > l);
    side = open ? right : Math.sign(right || 1) * d;
    along = w.at[i]! + (open ? t : s);
  }
  return { side, along, off: best };
}

/** What the shader gets for a corner: lane number with fraction, metres along, and 0..1: wear in the wheel tracks, age of the asphalt, how much is braked and turned at a junction mouth. */
export interface Worn {
  lane: number;
  along: number;
  wear: number;
  age: number;
  mouth: number;
}

const CELL = 24;
/** Side roads begin their tracks this far outside the road they join. */
const FADE = 5;

export class StreetWear {
  readonly ways: Way[] = [];
  private grid = new Map<number, Way[]>();

  constructor(roads: readonly WearRoad[]) {
    const names = new Map<string, { sum: number; len: number }>();
    for (const road of roads) {
      const cls = CLASSES[road.class];
      if (!cls || road.tunnel || road.line.length < 4) continue;
      const at = [0];
      for (let i = 2; i < road.line.length; i += 2) at.push(at[at.length - 1]! + Math.hypot(road.line[i]! - road.line[i - 2]!, road.line[i + 1]! - road.line[i - 1]!));
      const len = at[at.length - 1]!;
      if (len < 0.5) continue;
      const key = road.name ? `${road.name}/${road.class}` : road.id;
      const seed = seedOf(key);
      const w: Way = { road, pts: road.line, at, len, half: road.width / 2, lanes: lanesOf(road), rank: cls.rank + (road.name ? 0.5 : 0), load: cls.load, seed, age: ageOf(road, seed), mouths: [], breaks: [], onward: new Set(), shifts: [] };
      const n = names.get(key) ?? { sum: 0, len: 0 };
      names.set(key, { sum: n.sum + w.age * len, len: n.len + len });
      this.ways.push(w);
      const cells = new Set<number>();
      const m = w.half + FADE + 1;
      for (let i = 0; i + 3 < road.line.length; i += 2) {
        const [ax, az, bx, bz] = road.line.slice(i, i + 4) as [number, number, number, number];
        for (let cx = Math.floor((Math.min(ax, bx) - m) / CELL); cx <= Math.floor((Math.max(ax, bx) + m) / CELL); cx++)
          for (let cz = Math.floor((Math.min(az, bz) - m) / CELL); cz <= Math.floor((Math.max(az, bz) + m) / CELL); cz++) cells.add(cx * 65536 + cz);
      }
      for (const c of cells) this.grid.set(c, [...(this.grid.get(c) ?? []), w]);
    }
    // a street is resurfaced as a whole: one age for all its pieces
    for (const w of this.ways) {
      const n = names.get(w.road.name ? `${w.road.name}/${w.road.class}` : w.road.id)!;
      w.age = n.sum / n.len;
    }
    this.join();
  }

  /** Junctions and ends, from corners the ways share. */
  private join(): void {
    const corners = new Map<string, { w: Way; i: number }[]>();
    for (const w of this.ways) for (let i = 0; i < w.at.length; i++) {
      const k = `${Math.round(w.pts[i * 2]! * 5)}_${Math.round(w.pts[i * 2 + 1]! * 5)}`;
      const list = corners.get(k);
      if (list) list.push({ w, i });
      else corners.set(k, [{ w, i }]);
    }
    /** Direction of travel along the way at a corner, for an end always away from the way. */
    const away = ({ w, i }: { w: Way; i: number }): [number, number] | null => {
      const e = i === 0 ? 1 : i === w.at.length - 1 ? i - 1 : -1;
      if (e < 0) return null;
      const [dx, dz] = [w.pts[i * 2]! - w.pts[e * 2]!, w.pts[i * 2 + 1]! - w.pts[e * 2 + 1]!];
      const l = Math.hypot(dx, dz) || 1;
      return [dx / l, dz / l];
    };
    for (const list of corners.values()) {
      if (list.length < 2) continue;
      for (const a of list) for (const b of list) {
        if (a.w === b.w) continue;
        const [da, db] = [away(a), away(b)];
        const on = !!da && !!db && da[0] * db[0] + da[1] * db[1] < -0.8;
        const at = a.w.at[a.i]!;
        if (on) {
          a.w.onward.add(b.w);
          if (Math.abs(a.w.half - b.w.half) > 0.3 || a.w.lanes !== b.w.lanes) a.w.breaks.push(at);
        } else if (b.w.rank >= 1 || a.w.rank < 1) a.w.mouths.push({ at, reach: b.w.half, hard: b.w.rank > a.w.rank ? 1 : clamp(0.25 + b.w.load * 0.6) });
      }
    }
  }

  /** Ways whose ground may reach to this point. */
  private near(x: number, z: number): readonly Way[] {
    return this.grid.get(Math.floor(x / CELL) * 65536 + Math.floor(z / CELL)) ?? [];
  }

  /** The way that owns a point: the most important one it lies on, else the nearest. Null where none is near. */
  ownerAt(x: number, z: number): Way | null {
    let [best, score] = [null as Way | null, -Infinity];
    for (const w of this.near(x, z)) {
      const f = foot(w, x, z);
      if (f.off > w.half + 4) continue;
      const s = f.off <= w.half ? 100 + w.rank * 10 - f.off / w.half : -(f.off - w.half);
      if (s > score) [best, score] = [w, s];
    }
    return best;
  }

  /** The way that runs across something long with the direction (ax, az): a stop line, a row of bars. */
  acrossAt(x: number, z: number, ax: number, az: number): Way | null {
    let [best, off] = [null as Way | null, Infinity];
    for (const w of this.near(x, z)) {
      const f = foot(w, x, z);
      if (f.off > w.half + 0.5 || f.off >= off || Math.abs(this.cosine(w, f.along, ax, az)) >= 0.5) continue;
      [best, off] = [w, f.off];
    }
    return best;
  }

  /** How far a direction agrees with the way's at a place along it: 1 = the same, 0 = across. */
  cosine(w: Way, along: number, ax: number, az: number): number {
    let i = 0;
    while (i < w.at.length - 2 && w.at[i + 1]! < along) i++;
    const [dx, dz] = [w.pts[i * 2 + 2]! - w.pts[i * 2]!, w.pts[i * 2 + 3]! - w.pts[i * 2 + 1]!];
    return (dx * ax + dz * az) / ((Math.hypot(dx, dz) || 1) * (Math.hypot(ax, az) || 1));
  }

  /** A painted line along the street lies here: the lanes follow the paint, not the map's middle line. */
  painted(x: number, z: number, ax: number, az: number): void {
    const w = this.ownerAt(x, z);
    if (!w || w.lanes < 2) return;
    const f = foot(w, x, z);
    if (Math.abs(this.cosine(w, f.along, ax, az)) < 0.94) return;
    const wide = (w.half * 2) / w.lanes;
    const k = Math.round((f.side + w.half) / wide);
    const d = f.side + w.half - k * wide;
    if (k > 0 && k < w.lanes && Math.abs(d) < 1) w.shifts.push([f.along, d]);
  }

  private shift(w: Way, along: number): number {
    let [sum, all] = [0, 0.15];
    for (const [at, d] of w.shifts) {
      const g = Math.exp(-(((at - along) / 14) ** 2));
      sum += g * d;
      all += g;
    }
    return sum / all;
  }

  private mouth(w: Way, along: number): number {
    let m = 0;
    for (const j of w.mouths) m = Math.max(m, j.hard * (1 - smooth(2, 26, Math.abs(along - j.at) - j.reach)));
    return m;
  }

  /** Age of the ground at a point: roads that meet blend into each other over some metres. */
  ageAt(x: number, z: number): number {
    let [sum, all] = [0, 1e-6];
    for (const w of this.near(x, z)) {
      const f = foot(w, x, z);
      const g = (1 - smooth(-0.5, 3.5, f.off - w.half)) * 6 ** Math.min(w.rank, 6);
      sum += g * w.age;
      all += g;
    }
    return all > 0.01 ? sum / all : 0.6;
  }

  /** The lane frame of a way at a point. `paint`: marks keep it up to and over the edge of the road they stop at. */
  at(w: Way, x: number, z: number, paint = false): Worn {
    const f = foot(w, x, z);
    const lane = ((f.side - this.shift(w, f.along) + w.half) / (w.half * 2)) * w.lanes;
    let wear = 1 - smooth(w.half - 0.1, w.half + 1.2, Math.abs(f.side));
    if (!paint) {
      for (const at of w.breaks) wear *= smooth(0.5, 7, Math.abs(f.along - at));
      for (const o of this.near(x, z)) {
        if (o === w || w.onward.has(o) || o.rank < w.rank) continue;
        // only where the other one really crosses or joins; a parallel carriageway takes nothing away
        const g = foot(o, x, z);
        if (o.rank === w.rank && g.off > o.half) continue;
        if (g.off < o.half + FADE && !this.parallel(w, f.along, o, g.along)) wear *= smooth(0, FADE, g.off - o.half);
      }
    }
    return { lane, along: f.along, wear: wear * w.load, age: paint ? w.age : this.ageAt(x, z), mouth: this.mouth(w, f.along) };
  }

  private parallel(a: Way, at: number, b: Way, bt: number): boolean {
    let i = 0;
    while (i < b.at.length - 2 && b.at[i + 1]! < bt) i++;
    return Math.abs(this.cosine(a, at, b.pts[i * 2 + 2]! - b.pts[i * 2]!, b.pts[i * 2 + 3]! - b.pts[i * 2 + 1]!)) > 0.92;
  }

  /** The four bytes that are the same for the whole way: lanes, lane width in 5 cm, seed, length in 4 m. */
  bytes(w: Way): [number, number, number, number] {
    return [w.lanes, Math.min(255, Math.round(((w.half * 2) / w.lanes) * 20)), Math.round(w.seed * 255), Math.min(255, Math.floor(w.len / 4))];
  }
}

export type { Way };
