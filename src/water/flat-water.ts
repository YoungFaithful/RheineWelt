// A real level for every water (switch `waterLevel`). The world data has only the terrain, and the water painted on it
// tilts with the ground. Here each water gets the height its surface would have: a pond one, a stream one that falls
// along its course, flat from bank to bank, with a step only where the bed has one. A flat sheet is laid at that height
// (src/world/ground.ts), so a hollow in the bed is filled up and a rise of the bank stands out of the water.
// Pure maths, no three.js. `groundAt` stays the terrain; whoever walks, swims or drives is on the higher one of terrain and
// sheet (`World.surfaceTop`, src/world/ground.ts makes the sheet solid), and src/vehicles/water.ts asks here first where water is.
import type { GroundAt, WaterShape } from '../core/types';
import { sampleTile } from '../world/heightgrid';
import { boundsOf } from '../world/lines';

const FLOWS = new Set(['river', 'canal', 'stream', 'ditch', 'drain']);
/** Metres between two cross-sections of a stream, and between two looks along one. */
const ALONG = 2;
const ACROSS = 0.5;
/** A stream wider than twice this keeps its painted water: a big river is level by itself, and boats go on it. */
const HALF = 12;
/** Standing water larger than this (m²), too. */
const LARGEST = 60_000;
/** Standing water whose surveyed surface differs by more than this (m, from a tenth of it to nine tenths) is no longer what the map says: half filled in, or drained. */
const TORN = 1.5;
/** Nor may more than this share of it stand out of its level: where the survey tilts and the lowest bank keeps the level down, one end would lie dry. */
const DRY = 0.3;
/** Usual depth of a stream over the middle of its bed, in metres. */
const FILL = 0.5;
/** The water stays this far under the lowest crest of its banks. */
const FREE = 0.12;
/** Cross-sections looked at up and down the stream for the usual bed and the lowest bank; and to smooth the level. */
const LOOK = 15;
const SMOOTH = 20;
/** The usual bed drops by this much within a few cross-sections: a weir or a sill, the level steps with it. */
const STEP = 0.35;
const STEP_LOOK = 8;
/** A reach between two steps that is this short (cross-sections) and falls this little (metres) is one pool. */
const POOL = 125;
const POOL_FALL = 0.25;
/** Ground this near to a water knows its level. */
export const REACH = 9;
/** The sheet goes on this far beyond the mapped edge, or until the ground comes out of it. */
export const BEYOND = 0.7;
/** At a wall along the edge it ends inside the wall instead, or water would lie behind it. */
const IN_WALL = 0.12;
const BY_WALL = 3;
const AT_EDGE = 0.8;
/** m/s at which the waves of a stream drift along. */
const DRIFT = 0.35;

export interface WaterLevels {
  /** Per height sample: metres of the ground over the water's level, negative under water; 0 = no water near. */
  over: Float32Array;
  level: Float32Array;
  /** Metres to the mapped edge, negative inside, at most `REACH`. */
  edge: Float32Array;
  /** Two numbers per sample: the way the waves drift, m/s east and south. */
  flow: Float32Array;
  /** The cross-sections of the streams round the tile. */
  cuts: Cut[];
  /** 0 … 1 per sample: stirred water, stony bank (switch `calmWater`, bank-causes.ts). */
  rough?: Float32Array;
  stone?: Float32Array;
}
export interface Cut {
  x: number;
  z: number;
  dx: number;
  dz: number;
  /** Lowest ground across the stream; the lower one of its two banks. */
  low: number;
  bank: number;
  level: number;
  /** The height at which the water is as wide as the map says (with `open`). */
  fits?: number;
}
type Grid = { x0: number; z0: number; size: number; samples: number };

const quantile = (v: number[], q: number): number => v.sort((a, b) => a - b)[Math.min(v.length - 1, Math.max(0, Math.round(q * (v.length - 1))))]!;

function inside(rings: readonly (readonly number[])[], x: number, z: number): boolean {
  let is = false;
  for (const r of rings) {
    for (let i = 0, h = r.length - 2; i < r.length; h = i, i += 2) {
      if (r[i + 1]! > z !== r[h + 1]! > z && x < r[i]! + ((r[h]! - r[i]!) * (z - r[i + 1]!)) / (r[h + 1]! - r[i + 1]!)) is = !is;
    }
  }
  return is;
}
function toSegment(x: number, z: number, ax: number, az: number, bx: number, bz: number): number {
  const [dx, dz] = [bx - ax, bz - az];
  const l = dx * dx + dz * dz;
  const t = l ? Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / l)) : 0;
  return Math.hypot(x - ax - t * dx, z - az - t * dz);
}
const areaOf = (r: readonly number[]): number => {
  let a = 0;
  for (let i = 0, h = r.length - 2; i < r.length; h = i, i += 2) a += r[h]! * r[i + 1]! - r[i]! * r[h + 1]!;
  return Math.abs(a) / 2;
};

/** The pieces of watercourses joined to courses: tiles cut them, a tunnel ends them. Points of each, downstream. */
export function coursesOf(shapes: readonly WaterShape[]): { points: number[]; width: number }[] {
  const pieces = shapes.filter((s) => s.line && s.line.length >= 4 && !s.tunnel && !s.modelled && FLOWS.has(s.kind));
  const used = new Set<WaterShape>();
  const meets = (a: number[], b: number[]): boolean => Math.hypot(a.at(-2)! - b[0]!, a.at(-1)! - b[1]!) < 0.6;
  const out: { points: number[]; width: number }[] = [];
  const follow = (first: WaterShape): void => {
    const points: number[] = [];
    let width = 0;
    for (let s: WaterShape | undefined = first; s; ) {
      used.add(s);
      points.push(...(points.length ? s.line!.slice(2) : s.line!));
      width = Math.max(width, s.width ?? 2);
      const next: WaterShape[] = pieces.filter((o) => !used.has(o) && meets(s!.line!, o.line!));
      s = next.find((o) => o.id === s!.id) ?? next[0];
    }
    out.push({ points, width });
  };
  for (const p of pieces) if (!used.has(p) && !pieces.some((o) => o !== p && meets(o.line!, p.line!))) follow(p);
  for (const p of pieces) if (!used.has(p)) follow(p); // a ring
  return out;
}

/** A hump in the bed this high (metres) and at most so many cross-sections long is the fill of a small bridge or a path: the water goes through below it. */
const HUMP = 0.4;
const HUMP_LONG = 10;
/** Takes such humps out of the bed: water cannot climb over them, so the bed goes on between its two sides. A sill stays, it is low on one side only. */
export function openBed(cuts: Cut[]): number {
  const low = cuts.map((c) => c.low);
  let n = 0;
  cuts.forEach((c, i) => {
    const before = Math.min(...low.slice(Math.max(0, i - HUMP_LONG), i));
    const behind = Math.min(...low.slice(i + 1, i + 1 + HUMP_LONG));
    const bed = Math.max(before, behind);
    if (bed === Infinity || low[i]! - bed < HUMP) return;
    c.low = bed;
    n++;
  });
  return n;
}

/** Least water over the usual bed, and the share of the cross-sections round one that are filled to their mapped width. */
const LEAST = 0.15;
const FILLED = 0.7;
/** The survey mostly saw the water, not the bed: water put `FILL` over it runs up the banks. So it sinks until it is as wide as mapped. */
const asWide = (round: readonly Cut[], bed: readonly number[]): number => {
  const fits = round.flatMap((c) => (c.fits === undefined ? [] : [c.fits]));
  return fits.length ? Math.max(quantile(fits, FILLED), quantile([...bed], 0.5) + LEAST) : Infinity;
};

/** Sets the level of the cross-sections of one course, in the order of its flow. */
export function levelCourse(cuts: Cut[]): void {
  const lows = (from: number, to: number): number[] => cuts.slice(Math.max(0, from), Math.max(0, to)).map((c) => c.low);
  // where the bed steps down for good
  const drop = cuts.map((_, i) => (i >= 3 && i + 3 <= cuts.length ? quantile(lows(i - STEP_LOOK, i), 0.5) - quantile(lows(i, i + STEP_LOOK), 0.5) : 0));
  // the sharpest place of such a stretch is the sill
  const sharp = (i: number): number => cuts[i - 1]!.low + cuts[i - 2]!.low - cuts[i]!.low - cuts[i + 1]!.low;
  const ends = [0];
  for (let i = 0; i < cuts.length; i++) {
    if (drop[i]! <= STEP) continue;
    let [sill, last] = [i, i];
    for (; last < cuts.length && drop[last]! > STEP; last++) if (sharp(last) > sharp(sill)) sill = last;
    if (sill - ends.at(-1)! > 5 && cuts.length - sill > 5) ends.push(sill);
    i = last;
  }
  ends.push(cuts.length);
  for (let e = 0; e + 1 < ends.length; e++) {
    const reach = cuts.slice(ends[e]!, ends[e + 1]!);
    if (!reach.length) continue;
    const wanted = reach.map((_, i) => {
      const round = reach.slice(Math.max(0, i - LOOK), i + LOOK + 1);
      const bed = round.map((c) => c.low);
      return Math.min(Math.max(quantile(bed, 0.5) + FILL, quantile(bed, 0.9) + 0.06), quantile(round.map((c) => c.bank), 0.1) - FREE, asWide(round, bed));
    });
    const smooth = wanted.map((_, i) => {
      let [sum, weight] = [0, 0];
      for (let k = Math.max(0, i - 2 * SMOOTH); k <= Math.min(wanted.length - 1, i + 2 * SMOOTH); k++) {
        const w = Math.exp((-2 * (k - i) ** 2) / SMOOTH ** 2);
        sum += w * wanted[k]!;
        weight += w;
      }
      return sum / weight;
    });
    // never uphill: neighbours that would rise run together to their mean
    const flat: [mean: number, count: number][] = [];
    for (const v of smooth) {
      flat.push([v, 1]);
      while (flat.length > 1 && flat.at(-1)![0] > flat.at(-2)![0]) {
        const [m, c] = flat.pop()!;
        const before = flat.at(-1)!;
        before[0] = (before[0] * before[1] + m * c) / (before[1] + c);
        before[1] += c;
      }
    }
    const falling = flat.flatMap(([m, c]) => Array<number>(c).fill(m));
    const [most, least] = [Math.max(...smooth), Math.min(...smooth)];
    const pool = reach.length <= POOL && most - least < POOL_FALL ? quantile([...smooth], 0.5) : null;
    reach.forEach((c, i) => (c.level = pool ?? falling[i]!));
  }
}

/** Standing water keeps the level it was first given, whichever tiles are loaded when the next one asks. */
const kept = new Map<string, number>();
export const forgetLevels = (): void => kept.clear();

/**
 * The height that much of a pond has in common, null if there is none. A survey from the air sees the water's surface, not the bed: where
 * it saw it, the heights agree to a few centimetres. Where it did not, the terrain model runs a ramp from bank to bank across the pond.
 */
export function seenSurface(heights: readonly number[]): number | null {
  const v = [...heights].sort((a, b) => a - b);
  let [most, from, i] = [0, 0, 0];
  for (let j = 0; j < v.length; j++) {
    while (v[j]! - v[i]! > SEEN.band) i++;
    if (j - i + 1 > most) [most, from] = [j - i + 1, i];
  }
  return v.length > 8 && most >= SEEN.share * v.length ? v[from + (most >> 1)]! : null;
}
/** Heights within this band (metres) are one surface, if this share of the pond has it. */
const SEEN = { band: 0.05, share: 0.2 };
/** How deep the bed of a pond is drawn: at its edge, per metre from it, at most. */
const BED = { edge: 0.1, slope: 0.3, most: 0.7 };
/** Inside a mapped stream ground up to this high over its level is a bar of mud, which the water passes; what is higher is a bank. */
const BAR = 0.55;

/** So far over the middle of the bed the level may go, even where a low spot of the bank is lower. */
const UNEVEN = 0.08;

function levelOfPond(id: string, pieces: readonly WaterShape[], groundAt: GroundAt, tile: number, bySurface: boolean): number | null {
  const known = kept.get(id);
  if (known !== undefined) return known;
  const area = pieces.reduce((a, s) => a + areaOf(s.rings![0]!), 0);
  if (area > LARGEST || area < 4 || pieces[0]!.water === 'harbour') return null; // a harbour rises and falls with its river
  const step = Math.min(4, Math.max(0.7, Math.sqrt(area / 1500)));
  const [water, middle, bank]: [number[], number[], number[]] = [[], [], []];
  for (const s of pieces) {
    const b = boundsOf(s.rings![0]!);
    for (let x = b.x0 + step / 2; x < b.x1; x += step) {
      for (let z = b.z0 + step / 2; z < b.z1; z += step) {
        const g = groundAt(x, z);
        if (g === null || !inside(s.rings!, x, z)) continue;
        water.push(g);
        if ([[1.5, 0], [-1.5, 0], [0, 1.5], [0, -1.5]].every(([dx, dz]) => inside(s.rings!, x + dx!, z + dz!))) middle.push(g);
      }
    }
    for (const r of s.rings!) {
      for (let i = 0, h = r.length - 2; i < r.length; h = i, i += 2) {
        const [ax, az, bx, bz] = [r[h]!, r[h + 1]!, r[i]!, r[i + 1]!];
        if (alongTile(ax, az, bx, bz, tile)) continue;
        const l = Math.hypot(bx - ax, bz - az);
        for (let d = 1; d < l; d += 2) {
          const [x, z] = [ax + ((bx - ax) * d) / l, az + ((bz - az) * d) / l];
          let crest = -Infinity;
          for (const o of [1, 2, 3]) {
            for (const side of [-1, 1]) {
              const [px, pz] = [x - ((bz - az) / l) * o * side, z + ((bx - ax) / l) * o * side];
              if (!inside(s.rings!, px, pz)) crest = Math.max(crest, groundAt(px, pz) ?? -Infinity);
            }
          }
          if (crest > -Infinity) bank.push(crest);
        }
      }
    }
  }
  const from = middle.length > 8 ? middle : water;
  if (!from.length) return null;
  const seen = bySurface ? seenSurface(from) : null;
  if (seen !== null) {
    kept.set(id, seen + 0.02);
    return seen + 0.02;
  }
  if (quantile([...from], 0.9) - quantile([...from], 0.1) > TORN) return null;
  // the survey's bed is uneven by a few centimetres; a level in the middle of that leaves half the pond dry in patches
  const least = Math.min(quantile([...from], 0.98) + 0.02, quantile([...from], 0.5) + UNEVEN);
  const most = Math.min(quantile([...from], 0.75) + 0.05, bank.length ? quantile(bank, 0.1) - FREE : Infinity);
  const level = Math.max(least, most);
  if (from.filter((g) => g > level).length > DRY * from.length) return null;
  kept.set(id, level);
  return level;
}

/** A side along the border of a tile is a cut, not a shore. */
const alongTile = (ax: number, az: number, bx: number, bz: number, tile: number): boolean => {
  const on = (a: number, b: number): boolean => Math.abs(a - b) < 0.3 && Math.abs(a - Math.round(a / tile) * tile) < 0.15;
  return on(ax, bx) || on(az, bz);
};

/** The cross-sections of all narrow streams among `shapes`, with their levels. */
export function streamCuts(shapes: readonly WaterShape[], groundAt: GroundAt, open = false): Cut[] {
  const areas = shapes.filter((s) => s.rings && !s.modelled).map((s) => ({ rings: s.rings!, b: boundsOf(s.rings![0]!), flows: FLOWS.has(s.water ?? '') }));
  const wet = (x: number, z: number, flows: boolean): boolean => areas.some((a) => a.flows === flows && x >= a.b.x0 && x <= a.b.x1 && z >= a.b.z0 && z <= a.b.z1 && inside(a.rings, x, z));
  const all: Cut[] = [];
  for (const { points, width } of coursesOf(shapes)) {
    if (width > 2 * HALF) continue;
    const course: Cut[] = [];
    for (let k = 0; k + 3 < points.length; k += 2) {
      const [ax, az, bx, bz] = [points[k]!, points[k + 1]!, points[k + 2]!, points[k + 3]!];
      const length = Math.hypot(bx - ax, bz - az);
      if (length < 1e-6) continue;
      const [dx, dz] = [(bx - ax) / length, (bz - az) / length];
      const pieces = Math.ceil(length / ALONG);
      for (let p = 0; p < pieces; p++) {
        const [x, z] = [ax + (dx * length * p) / pieces, az + (dz * length * p) / pieces];
        const middle = groundAt(x, z);
        if (middle === null || wet(x, z, false)) continue; // in a pond, the pond's level counts
        let low = middle;
        let bank = Infinity;
        let wide = false;
        for (const side of [-1, 1]) {
          let d = ACROSS;
          const at = (o: number): number | null => groundAt(x - dz * side * o, z + dx * side * o);
          for (; d <= HALF && (d <= width / 2 || wet(x - dz * side * d, z + dx * side * d, true)); d += ACROSS) low = Math.min(low, at(d) ?? Infinity);
          wide ||= d > HALF;
          let crest = -Infinity;
          for (let o = 0.5; o <= 3; o += ACROSS) crest = Math.max(crest, at(d + o) ?? -Infinity);
          if (crest > -Infinity) bank = Math.min(bank, crest);
        }
        if (wide) continue;
        const cut: Cut = { x, z, dx, dz, low, bank, level: 0 };
        if (open) {
          const across: number[] = [];
          for (let o = -width / 2 - BEYOND; o <= width / 2 + BEYOND; o += ACROSS / 2) across.push(groundAt(x - dz * o, z + dx * o) ?? Infinity);
          cut.fits = quantile(across, width / (width + 2 * BEYOND));
        }
        course.push(cut);
      }
    }
    if (open) openBed(course);
    levelCourse(course);
    all.push(...course);
  }
  return all;
}

/**
 * `shapes`: the waters of the tile and its neighbours, so that both sides of a tile's border come to the same level; `walls`: lines of
 * the walls there; `beds`: ponds take the surface the survey saw and get a bed under it (switch `pondBeds`);
 * `known`: levels of single ponds by their id, where the survey is no guide; `open`: streams go on below small bridges whose
 * ground is filled up in the survey (switch `brookBridges`); `bars`: streams run on where the survey saw a low bar of mud
 * across them (switch `streamBeds`). null = no water here.
 */
/** The edge of a brook is no ruled line: it comes and goes by so many metres. */
const RAGGED = 0.3;
const uneven = (x: number, z: number): number => RAGGED * Math.sin(x * 1.37 + z * 0.61) * Math.cos(z * 1.13 - x * 0.47);

export function waterLevels(shapes: readonly WaterShape[], tile: Grid, groundAt: GroundAt, walls: readonly (readonly number[])[] = [], beds = false, known: Readonly<Record<string, number>> = {}, bars = false, open = false): WaterLevels | null {
  const n = tile.samples;
  const step = tile.size / (n - 1);
  const margin = REACH + 2;
  const near = (line: readonly number[]): boolean => {
    const b = boundsOf(line);
    return b.x1 >= tile.x0 - margin && b.x0 <= tile.x0 + tile.size + margin && b.z1 >= tile.z0 - margin && b.z0 <= tile.z0 + tile.size + margin;
  };
  const usable = shapes.filter((s) => !s.tunnel && !s.modelled && s.water !== 'fountain');
  if (!usable.some((s) => near(s.rings?.[0] ?? s.line ?? []))) return null;

  const edge = new Float32Array(n * n).fill(REACH);
  const level = new Float32Array(n * n).fill(NaN);
  const flow = new Float32Array(n * n * 2);
  /** Distance to standing water with a level; decides which water a point belongs to. */
  const standing = new Float32Array(n * n).fill(REACH);
  const streams = new Float32Array(n * n).fill(REACH);
  const each = (x0: number, z0: number, x1: number, z1: number, visit: (k: number, x: number, z: number) => void): void => {
    for (let j = Math.max(0, Math.ceil((z0 - tile.z0) / step)); j <= Math.min(n - 1, (z1 - tile.z0) / step); j++) {
      for (let i = Math.max(0, Math.ceil((x0 - tile.x0) / step)); i <= Math.min(n - 1, (x1 - tile.x0) / step); i++) visit(j * n + i, tile.x0 + i * step, tile.z0 + j * step);
    }
  };
  const area = (rings: number[][], into: Float32Array, then?: (k: number) => void): void => {
    const b = boundsOf(rings[0]!);
    const away = new Map<number, number>();
    for (const r of rings) {
      for (let i = 0, h = r.length - 2; i < r.length; h = i, i += 2) {
        const [ax, az, bx, bz] = [r[h]!, r[h + 1]!, r[i]!, r[i + 1]!];
        if (alongTile(ax, az, bx, bz, tile.size)) continue;
        each(Math.min(ax, bx) - REACH, Math.min(az, bz) - REACH, Math.max(ax, bx) + REACH, Math.max(az, bz) + REACH, (k, x, z) => {
          const d = toSegment(x, z, ax, az, bx, bz);
          if (d < (away.get(k) ?? REACH)) away.set(k, d);
        });
      }
    }
    each(b.x0 - REACH, b.z0 - REACH, b.x1 + REACH, b.z1 + REACH, (k, x, z) => {
      const d = (away.get(k) ?? REACH) * (inside(rings, x, z) ? -1 : 1);
      if (d < into[k]!) {
        into[k] = d;
        then?.(k);
      }
    });
  };

  const ponds = new Map<string, WaterShape[]>();
  for (const s of usable) if (s.rings && !FLOWS.has(s.water ?? '')) ponds.set(s.id, [...(ponds.get(s.id) ?? []), s]);
  for (const [id, pieces] of ponds) {
    if (!pieces.some((s) => near(s.rings![0]!))) continue;
    const height = known[id] ?? levelOfPond(id, pieces, groundAt, tile.size, beds);
    if (height !== null) for (const s of pieces) if (near(s.rings![0]!)) area(s.rings!, standing, (k) => (level[k] = height));
  }

  const cuts = streamCuts(usable, groundAt, open);
  const nearest = new Float32Array(n * n).fill(Infinity);
  const round = (c: Cut, visit: (k: number, d2: number) => void): void => each(c.x - HALF, c.z - HALF, c.x + HALF, c.z + HALF, (k, x, z) => visit(k, (x - c.x) ** 2 + (z - c.z) ** 2));
  for (const c of cuts) round(c, (k, d2) => (nearest[k] = Math.min(nearest[k]!, d2)));
  const [weight, sum] = [new Float64Array(n * n), new Float64Array(n * n * 3)];
  for (const c of cuts) {
    round(c, (k, d2) => {
      const w = Math.exp((nearest[k]! - d2) / 8);
      weight[k]! += w;
      sum[k * 3]! += w * c.level;
      sum[k * 3 + 1]! += w * c.dx;
      sum[k * 3 + 2]! += w * c.dz;
    });
  }
  if (cuts.length) {
    for (const s of usable) if (s.rings && FLOWS.has(s.water ?? '') && near(s.rings[0]!)) area(s.rings, streams);
    for (const s of usable) {
      if (!s.line || !FLOWS.has(s.kind) || !near(s.line)) continue;
      const half = (s.width ?? 2) / 2;
      for (let i = 0; i + 3 < s.line.length; i += 2) {
        const [ax, az, bx, bz] = [s.line[i]!, s.line[i + 1]!, s.line[i + 2]!, s.line[i + 3]!];
        each(Math.min(ax, bx) - REACH, Math.min(az, bz) - REACH, Math.max(ax, bx) + REACH, Math.max(az, bz) + REACH, (k, x, z) => {
          streams[k] = Math.min(streams[k]!, toSegment(x, z, ax, az, bx, bz) - half + (open ? uneven(x, z) : 0));
        });
      }
    }
  }

  const over = new Float32Array(n * n);
  let any = false;
  for (let k = 0; k < n * n; k++) {
    const stream = weight[k]! > 0 && streams[k]! < REACH;
    if (stream && !(standing[k]! < 0) && !(standing[k]! < streams[k]!)) {
      level[k] = sum[k * 3]! / weight[k]!;
      flow[k * 2] = (sum[k * 3 + 1]! / weight[k]!) * DRIFT;
      flow[k * 2 + 1] = (sum[k * 3 + 2]! / weight[k]!) * DRIFT;
    }
    if (Number.isNaN(level[k]!)) continue;
    edge[k] = Math.min(standing[k]!, stream ? streams[k]! : REACH);
    const g = groundAt(tile.x0 + (k % n) * step, tile.z0 + Math.floor(k / n) * step);
    if (g === null) {
      level[k] = NaN;
      continue;
    }
    over[k] = g - level[k]! || 1e-4;
    if (beds && standing[k]! < 0 && !(stream && streams[k]! <= standing[k]!)) over[k] = Math.min(over[k]!, -Math.min(BED.most, BED.edge - BED.slope * standing[k]!));
    if (bars && stream && streams[k]! < 0 && over[k]! < BAR) over[k] = Math.min(over[k]!, -Math.min(BED.most, 0.04 - BED.slope * streams[k]!));
    any = true;
  }
  // walls that stand at the edge of the water
  const shift = new Map<number, number>();
  for (const l of any ? walls.filter(near) : []) {
    for (let i = 0; i + 3 < l.length; i += 2) {
      const [ax, az, bx, bz] = [l[i]!, l[i + 1]!, l[i + 2]!, l[i + 3]!];
      const pieces = Math.ceil(Math.hypot(bx - ax, bz - az) / ALONG);
      for (let p = 0; p <= pieces; p++) {
        const [x, z] = [ax + ((bx - ax) * p) / (pieces || 1), az + ((bz - az) * p) / (pieces || 1)];
        const at = sampleTile({ ...tile, heights: edge }, x, z);
        if (at === null || Math.abs(at) > AT_EDGE) continue;
        each(x - BY_WALL, z - BY_WALL, x + BY_WALL, z + BY_WALL, (k) => shift.set(k, BEYOND - IN_WALL - at));
      }
    }
  }
  for (const [k, by] of shift) edge[k]! += by;
  return any ? { over, level, edge, flow, cuts } : null;
}

/** The sheets that are drawn now: per tile, for its height samples at and near water, the level, the ground over it and the metres to the edge. */
const laid = new Map<string, { tile: Grid; at: Map<number, readonly [level: number, over: number, edge: number]> }>();
/** A triangle that the edge of the sheet runs through has corners this far outside at most. */
const CORNER = 4;

/** Notes a tile's sheet for `sheetAt`; the answer forgets it again. */
export function noteSheet(w: WaterLevels, tile: Grid): () => void {
  const at = new Map<number, readonly [number, number, number]>();
  w.level.forEach((y, k) => {
    if (!Number.isNaN(y) && w.edge[k]! < BEYOND + CORNER) at.set(k, [y, w.over[k]!, w.edge[k]!]);
  });
  const key = `${tile.x0}_${tile.z0}`;
  const { x0, z0, size, samples } = tile;
  const own = { tile: { x0, z0, size, samples }, at };
  laid.set(key, own);
  return () => void (laid.get(key) === own && laid.delete(key));
}

/** Height of the drawn sheet of water at or right beside a point, null without one. For what is drawn on top of it, such as lamp light. */
export function sheetAt(x: number, z: number): number | null {
  for (const { tile, at } of laid.values()) {
    const step = tile.size / (tile.samples - 1);
    const [i, j] = [Math.floor((x - tile.x0) / step), Math.floor((z - tile.z0) / step)];
    if (i < 0 || j < 0 || i >= tile.samples - 1 || j >= tile.samples - 1) continue;
    const k = j * tile.samples + i;
    const y = Math.max(...[k, k + 1, k + tile.samples, k + tile.samples + 1].map((c) => ((at.get(c)?.[2] ?? Infinity) < BEYOND ? at.get(c)![0] : -Infinity)));
    return y === -Infinity ? null : y;
  }
  return null;
}

/**
 * The drawn water exactly at a point: its level, and the metres the ground lies over it (negative = that deep under water, positive
 * = the ground stands out of it). Null where no sheet reaches: there the map alone knows of water.
 */
export function drawnWater(x: number, z: number): { level: number; over: number } | null {
  for (const { tile, at } of laid.values()) {
    const { samples: n } = tile;
    const step = tile.size / (n - 1);
    const gx = (x - tile.x0) / step;
    const gz = (z - tile.z0) / step;
    if (!(gx >= 0 && gz >= 0 && gx < n - 1 && gz < n - 1)) continue;
    const [i, j] = [Math.floor(gx), Math.floor(gz)];
    const [fx, fz] = [gx - i, gz - j];
    const k = j * n + i;
    const first = fx + fz <= 1; // the two triangles of a cell, as in `waterSheet`
    const [a, b, c] = [at.get(first ? k : k + n + 1), at.get(k + 1), at.get(k + n)];
    if (!a || !b || !c) return null;
    const [u, v] = first ? [fx, fz] : [1 - fz, 1 - fx];
    const mix = (q: 0 | 1 | 2): number => a[q] + u * (b[q] - a[q]) + v * (c[q] - a[q]);
    return mix(2) < BEYOND ? { level: mix(0), over: mix(1) } : null;
  }
  return null;
}

/**
 * The flat sheet of water: the ground's own triangles laid at the level, as far as `BEYOND` over the mapped edge, without those
 * that lie wholly under the ground. So where it meets the ground is exactly where the ground reaches the level.
 * Numbers per point: x y z, over the bed (negative) | 1 (up to 2 where the water is stirred), drift x, drift z, depth to be shown.
 */
export function waterSheet(w: WaterLevels, tile: Grid): { position: number[]; over: number[]; sheet: number[]; index: number[] } | null {
  const n = tile.samples;
  const step = tile.size / (n - 1);
  const position: number[] = [];
  const over: number[] = [];
  const sheet: number[] = [];
  const index: number[] = [];
  const made = new Map<number, number>();
  // the terrain has no bed of a pond, so its depth grows with the distance from the shore
  const values = (k: number): number[] => [tile.x0 + (k % n) * step, w.level[k]!, tile.z0 + Math.floor(k / n) * step, w.over[k]!, w.flow[k * 2]!, w.flow[k * 2 + 1]!, Math.min(1.6, Math.max(0, -w.over[k]!) + 0.3 * Math.max(0, -w.edge[k]! - 0.5)), w.rough?.[k] ?? 0];
  const put = (v: number[]): number => {
    position.push(v[0]!, v[1]!, v[2]!);
    over.push(v[3]!);
    sheet.push(1 + v[7]!, v[4]!, v[5]!, v[6]!);
    return over.length - 1;
  };
  const corner = (k: number): number => {
    let i = made.get(k);
    if (i === undefined) made.set(k, (i = put(values(k))));
    return i;
  };
  const crossing = (a: number, b: number): number => {
    const key = n * n * (Math.min(a, b) + 1) + Math.max(a, b);
    let i = made.get(key);
    if (i === undefined) {
      const t = (BEYOND - w.edge[a]!) / (w.edge[b]! - w.edge[a]!);
      const [p, q] = [values(a), values(b)];
      made.set(key, (i = put(p.map((v, c) => v + (q[c]! - v) * t))));
    }
    return i;
  };
  const triangle = (...c: [number, number, number]): void => {
    if (c.some((k) => Number.isNaN(w.level[k]!)) || c.every((k) => w.over[k]! > 0.02) || c.every((k) => w.edge[k]! >= BEYOND)) return;
    const out: number[] = [];
    c.forEach((a, i) => {
      const b = c[(i + 1) % 3]!;
      const [ia, ib] = [w.edge[a]! < BEYOND, w.edge[b]! < BEYOND];
      if (ia) out.push(corner(a));
      if (ia !== ib) out.push(crossing(a, b));
    });
    for (let i = 1; i + 1 < out.length; i++) index.push(out[0]!, out[i]!, out[i + 1]!);
  };
  for (let j = 0; j + 1 < n; j++) {
    for (let i = 0; i + 1 < n; i++) {
      const a = j * n + i;
      triangle(a, a + n, a + 1);
      triangle(a + 1, a + n, a + n + 1);
    }
  }
  return index.length ? { position, over, sheet, index } : null;
}
