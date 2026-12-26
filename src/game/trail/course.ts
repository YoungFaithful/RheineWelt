// The built trail by numbers: a smooth line, the height of its surface with every ramp, bank and bridge on it, and the
// solid mesh that is ridden on. No three.js, no physics: tests/unit/trail.test.ts. What is seen is drawn from the same
// stations (build.ts), so the eye and the wheels meet the same shape.
import type { GroundAt } from '../../core/types';

/** `at` = metres from the start along the line; for a jump that is its lip. Heights and lengths in metres. */
export type Feature =
  /** A wooden tower one rolls down from: `long` metres of level deck, then `down` metres of ramp. */
  | { kind: 'tower'; at: number; h: number; long: number; down: number }
  /** Earth jumps: `up` metres of ramp, `gap` metres to the landing, `down` metres of landing. A table is filled between, a double is open. */
  | { kind: 'table' | 'double'; at: number; h: number; up: number; gap: number; down: number }
  /** A wooden deck, `run` metres long, that ends in the air. */
  | { kind: 'drop'; at: number; h: number; run: number }
  | { kind: 'rollers'; at: number; h: number; n: number; each: number }
  /** A wooden bridge. */
  | { kind: 'bridge'; at: number; h: number; long: number; ramp: number }
  /** A bend made of boards, steeper than one of earth: `tilt` = rise per metre across. */
  | { kind: 'wall'; at: number; long: number; tilt: number };

export interface TrailSpec {
  id: string;
  /** Half the width that is ridden on. */
  half: number;
  line: readonly (readonly number[])[];
  features: readonly Feature[];
}

export interface Station {
  /** Metres from the start, the point, the way (unit vector) and the bend: 1 / radius, positive to the left. */
  s: number;
  x: number;
  z: number;
  dx: number;
  dz: number;
  bend: number;
  /** Heights: ground in the middle, the plain track, what a feature adds to it. */
  ground: number;
  base: number;
  lift: number;
  /** Rise per metre from the inner to the outer edge, and which edge is the outer one: 1 = right, −1 = left. */
  tilt: number;
  outer: 1 | -1;
  /** Boards under the wheels instead of earth. */
  wood: boolean;
}

export const STEP = 0.5;
/** Points across the ridden width. */
export const ACROSS = [-1, -0.7, -0.38, 0, 0.38, 0.7, 1] as const;
/** Points down the side of the track, as shares of its width. */
export const FLANK = [0.22, 0.5, 0.78, 1] as const;
/** Metres the worn line in the middle is lower than the edges. */
const WORN = 0.05;
/** Speed the banks are made for, m/s, and the share of the bend they take. */
const BANK = { speed: 9, share: 0.62, most: 0.5 };
/** The track lies this much above the highest ground under it. */
const CLEAR = 0.05;
/** Metres of slope at the back of the landing of a double. */
const BACK = 1.6;

const ease = (t: number): number => t * t * (3 - 2 * t);
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** −1 … 1 along the way, soft and always the same: nothing dug by hand is even. */
const uneven = (s: number, seed: number): number => (Math.sin(s * 0.9 + seed * 2.1) + Math.sin(s * 2.17 + seed * 5.3) * 0.7 + Math.sin(s * 4.7 + seed) * 0.4) / 2.1;

/** Mean over `r` neighbours to each side; the ends count again and again. */
function smooth(v: readonly number[], r: number): number[] {
  const at = (i: number): number => v[clamp(i, 0, v.length - 1)]!;
  let sum = 0;
  for (let i = -r; i <= r; i++) sum += at(i);
  return v.map((_, i) => {
    const mean = sum / (2 * r + 1);
    sum += at(i + r + 1) - at(i - r);
    return mean;
  });
}
const highest = (v: readonly number[], r: number): number[] => v.map((_, i) => Math.max(...v.slice(Math.max(0, i - r), i + r + 1)));

/** Points every `STEP` metres along a soft curve near the given ones. */
function softLine(line: TrailSpec['line']): { x: number; z: number }[] {
  const p = (i: number): readonly number[] => line[clamp(i, 0, line.length - 1)]!;
  const dense: { x: number; z: number }[] = [];
  for (let i = 0; i + 1 < line.length; i++) {
    for (let k = 0; k < 40; k++) {
      const t = k / 40;
      const f = (n: 0 | 1): number => {
        const [a, b, c, d] = [p(i - 1)[n]!, p(i)[n]!, p(i + 1)[n]!, p(i + 2)[n]!];
        return 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
      };
      dense.push({ x: f(0), z: f(1) });
    }
  }
  const last = line[line.length - 1]!;
  dense.push({ x: last[0]!, z: last[1]! });
  const even = (from: readonly { x: number; z: number }[]): { x: number; z: number }[] => {
    const out = [{ ...from[0]! }];
    let left = STEP;
    for (let i = 0; i + 1 < from.length; i++) {
      const [a, b] = [from[i]!, from[i + 1]!];
      const l = Math.hypot(b.x - a.x, b.z - a.z);
      let d = left;
      for (; d <= l; d += STEP) out.push({ x: a.x + ((b.x - a.x) * d) / l, z: a.z + ((b.z - a.z) * d) / l });
      left = d - l;
    }
    return out;
  };
  let pts = even(dense);
  for (let k = 0; k < 3; k++) {
    const [x, z] = [smooth(pts.map((q) => q.x), 7), smooth(pts.map((q) => q.z), 7)];
    pts = pts.map((_, i) => ({ x: x[i]!, z: z[i]! }));
  }
  return even(pts);
}

/** From where to where a feature reaches, metres along the line. */
export function extent(f: Feature): [from: number, to: number] {
  switch (f.kind) {
    case 'tower': return [f.at, f.at + f.long + f.down];
    case 'table':
    case 'double': return [f.at - f.up, f.at + f.gap + f.down];
    case 'drop': return [f.at - f.run, f.at];
    case 'rollers': return [f.at, f.at + f.n * f.each];
    case 'bridge': return [f.at, f.at + f.long];
    case 'wall': return [f.at, f.at + f.long];
  }
}

/** What a feature adds to the track at `s`; just at an edge the side before it counts. */
export function liftAt(f: Feature, s: number): number {
  const [from, to] = extent(f);
  if (s < from || s > to) return 0;
  switch (f.kind) {
    case 'tower': return s <= f.at + f.long ? f.h : f.h * (1 - ease((s - f.at - f.long) / f.down));
    case 'table':
    case 'double': {
      if (s <= f.at) return f.h * ((s - from) / f.up) ** 2;
      // who comes up short rolls up the back of the landing: nobody is stuck in the gap
      if (s < f.at + f.gap) return f.kind === 'table' ? f.h : f.h * ease(clamp(1 - (f.at + f.gap - s) / BACK, 0, 1));
      return f.h * (1 - ease((s - f.at - f.gap) / f.down)); // a round crest, a soft foot
    }
    case 'drop': return f.h * ease((s - from) / f.run);
    case 'rollers': return (f.h / 2) * (1 - Math.cos((2 * Math.PI * (s - from)) / f.each));
    case 'bridge': return f.h * ease(clamp(Math.min(s - from, to - s) / f.ramp, 0, 1));
    case 'wall': return 0;
  }
}

/** Where the height jumps: a second station stands right behind it. */
const edges = (f: Feature): number[] => (f.kind === 'drop' || f.kind === 'double' ? [f.at] : []);

const isWood = (f: Feature, s: number): boolean => {
  const [from, to] = extent(f);
  return s >= from && s <= to && (f.kind === 'tower' || f.kind === 'drop' || f.kind === 'bridge' || f.kind === 'wall');
};

export class Course {
  readonly stations: Station[] = [];
  readonly length: number;
  readonly half: number;

  constructor(readonly spec: TrailSpec, groundAt: GroundAt) {
    this.half = spec.half;
    const pts = softLine(spec.line);
    const n = pts.length;
    this.length = (n - 1) * STEP;
    const way = pts.map((_, i) => {
      const [a, b] = [pts[Math.max(0, i - 1)]!, pts[Math.min(n - 1, i + 1)]!];
      const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      return { dx: (b.x - a.x) / l, dz: (b.z - a.z) / l };
    });
    const bend = smooth(way.map((_, i) => {
      const [a, b] = [way[Math.max(0, i - 1)]!, way[Math.min(n - 1, i + 1)]!];
      return -(a.dx * b.dz - a.dz * b.dx) / (2 * STEP);
    }), 6);
    const ground = pts.map((p) => groundAt(p.x, p.z) ?? 0);
    // the highest ground under the whole width, then a soft line that never dips below it
    const top = pts.map((p, i) => Math.max(...ACROSS.map((u) => groundAt(p.x - way[i]!.dz * u * spec.half, p.z + way[i]!.dx * u * spec.half) ?? ground[i]!)) + CLEAR);
    const soft = smooth(smooth(top, 8), 8);
    const over = smooth(highest(top.map((t, i) => t - soft[i]!), 6), 6);
    const walls = spec.features.filter((f) => f.kind === 'wall');
    const tilt = smooth(bend.map((b, i) => {
      const s = i * STEP;
      const wall = walls.find((f) => s >= f.at && s <= f.at + f.long);
      return wall ? wall.tilt : clamp((Math.abs(b) * BANK.speed ** 2 * BANK.share) / 9.81 - 0.06, 0, BANK.most);
    }), 7);

    const cuts = spec.features.flatMap(edges);
    for (let i = 0; i < n; i++) {
      const put = (s: number, t: number, behind: boolean): void => {
        const k = Math.min(n - 1, i + 1);
        const mix = (a: number, b: number): number => a + (b - a) * t;
        const at = behind ? s + 1e-6 : s;
        this.stations.push({
          s, x: mix(pts[i]!.x, pts[k]!.x), z: mix(pts[i]!.z, pts[k]!.z), dx: way[i]!.dx, dz: way[i]!.dz, bend: bend[i]!,
          ground: mix(ground[i]!, ground[k]!), base: mix(soft[i]! + over[i]!, soft[k]! + over[k]!),
          lift: spec.features.reduce((sum, f) => sum + liftAt(f, at), 0), tilt: mix(tilt[i]!, tilt[k]!), outer: bend[i]! > 0 ? 1 : -1,
          wood: spec.features.some((f) => isWood(f, at)),
        });
      };
      const s = i * STEP;
      put(s, 0, cuts.includes(s) ? false : true);
      for (const c of cuts) if (c >= s && c < s + STEP) {
        if (c > s) put(c, (c - s) / STEP, false);
        put(c + 0.01, (c + 0.01 - s) / STEP, true);
      }
    }
  }

  /** The station nearest to a point, looked for near `from` metres (a trail that comes back past itself). */
  nearest(x: number, z: number, from: number | null = null, reach = 12): Station {
    let best = this.stations[0]!;
    let least = Infinity;
    for (const t of this.stations) {
      if (from !== null && Math.abs(t.s - from) > reach) continue;
      const d = (t.x - x) ** 2 + (t.z - z) ** 2;
      if (d < least) [best, least] = [t, d];
    }
    return best;
  }

  at(s: number): Station {
    let [lo, hi] = [0, this.stations.length - 1];
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (this.stations[m]!.s < s) lo = m + 1;
      else hi = m;
    }
    return this.stations[lo]!;
  }

  /** Metres to the right of the line. */
  static across(t: Station, x: number, z: number): number {
    return (x - t.x) * -t.dz + (z - t.z) * t.dx;
  }

  /** A point of the surface, `u` from −1 (left edge) to 1 (right edge). */
  point(t: Station, u: number): [number, number, number] {
    const out = u * this.half;
    return [t.x - t.dz * out, this.height(t, u), t.z + t.dx * out];
  }

  /** The bank rises from the inner edge, a little hollow; earth has a worn line in its middle as well. */
  height(t: Station, u: number): number {
    const share = (1 + u * t.outer) / 2;
    const worn = t.wood ? 0 : WORN * (1 - Math.exp(-((u / 0.38) ** 2)));
    return t.base + t.lift + worn + t.tilt * 2 * this.half * (0.55 * share + 0.45 * share * share);
  }

  /** The way down beside the track, from its edge to the ground: earth lies there as a rounded heap, never quite even; boards stand upright. */
  private flank(t: Station, side: -1 | 1, groundAt: GroundAt): [number, number, number][] {
    const [, y] = this.point(t, side);
    const rise = y - t.ground;
    const wide = t.wood ? 0.06 : clamp(rise * 0.95, 0.4, 2) * (1 + 0.22 * uneven(t.s, side));
    const at = (out: number): [number, number] => [t.x - t.dz * (this.half + out) * side, t.z + t.dx * (this.half + out) * side];
    const [fx, fz] = at(wide);
    const foot = Math.min(y - 0.02, (groundAt(fx, fz) ?? t.ground) - 0.12);
    return FLANK.map((k) => {
      const [x, z] = at(wide * k);
      const bump = t.wood || k === 1 ? 0 : 0.05 * uneven(t.s * 2.3 + k * 9, side) * Math.min(1, rise);
      return [x, y + (foot - y) * ease(k) + bump * k, z];
    });
  }

  /** All points across the way at a station, from the left foot to the right one: what is drawn and what is solid. */
  row(t: Station, groundAt: GroundAt): [number, number, number][] {
    return [...this.flank(t, -1, groundAt).reverse(), ...ACROSS.map((u) => this.point(t, u)), ...this.flank(t, 1, groundAt)];
  }

  /** Everything that is ridden on, with its sides, as triangles seen from above. */
  solid(groundAt: GroundAt): { vertices: Float32Array; indices: Uint32Array } {
    const wide = ACROSS.length + 2 * FLANK.length;
    const v = this.stations.flatMap((t) => this.row(t, groundAt).flat());
    const index: number[] = [];
    for (let i = 0; i + 1 < this.stations.length; i++) {
      for (let k = 0; k + 1 < wide; k++) {
        const [a, b, c, d] = [i * wide + k, i * wide + k + 1, (i + 1) * wide + k, (i + 1) * wide + k + 1];
        index.push(a, b, c, b, d, c);
      }
    }
    return { vertices: Float32Array.from(v), indices: Uint32Array.from(index) };
  }
}
