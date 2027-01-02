// A path goes on over a small bridge whose ground is filled up. The survey has a dam there instead of a deck over the brook, and the ground
// classes have the water running up to it from both sides: above its level that is drawn as lawn, so the asphalt of the path broke off in
// ragged pieces with grass between them. Between the railings of such a bridge, or as wide as the way is mapped, the ground is laid in one
// piece. The paving that the picture from the air has round its ends is laid again too: the ground plan (ground-reason.ts) had taken it away
// as paving without a reason, and the yard behind the bridge lay as an island in the lawn. That only at bridges the region names. Runs in the picture worker (tiles/worker.ts). Pure.
import data from '@region/content/bridges/small.json';
import type { BarrierLine, RoadLine } from '../core/types';
import { borders, GROWN, type Layers } from './laid-ground';
import { WATER } from './water-under-bridges';

const [ASPHALT, PAVED, GRAVEL, SOIL] = [1, 2, 3, 7];
/** Ground this many metres over the lowest within `ROUND` metres is a dam, as in barriers/over-water.ts. */
const FILLED = 0.9;
const ROUND = [4, 7, 10];
/** A railing this near to the middle line is the edge of the deck; without one the way is this much wider than mapped. */
const RAIL = 6;
const MORE = 0.4;
/** Metres the strip goes on beyond the mapped ends, where it meets no paving before. */
const ON = 5;
/** 0: planks and gratings are no ground, they come with the model of the bridge. */
const KINDS: [RegExp, number][] = [[/asphalt|concrete(?!:)/, ASPHALT], [/sett|paving|cobble|brick|concrete:/, PAVED], [/gravel|compacted|pebble|unpaved/, GRAVEL], [/ground|dirt|earth|sand|mud/, SOIL], [/wood|metal|grass/, 0]];
/** Bridges where the air photo shows that the paving round the ends is real. Elsewhere the picture also has shadows and fields as paving. */
const YARDS = new Set<string>(data.yards);

type Way = Partial<Pick<RoadLine, 'id'>> & Pick<RoadLine, 'line' | 'width'> & { bridge?: unknown; surface?: string };
type Fence = Pick<BarrierLine, 'line' | 'kind'>;

/** Paving of the picture comes back this far round the two ends of the way, in metres, where it hangs together with the strip. */
const AGAIN = 14;

type Heights = { at: Float32Array; samples: number };

/** The short bridges of the tile that lie on a dam with water of the picture beside it. */
function onDams(classes: Uint8Array, ways: readonly Way[], heights: Heights, x0: number, z0: number, metres: number): Way[] {
  const n = Math.sqrt(classes.length);
  const cell = (n * metres) / (heights.samples - 1);
  const high = (x: number, z: number): number => {
    const [i, j] = [Math.round((x - x0) / cell), Math.round((z - z0) / cell)];
    return i < 0 || j < 0 || i >= heights.samples || j >= heights.samples ? NaN : heights.at[j * heights.samples + i]!;
  };
  return ways.filter(({ bridge, line: l }) => {
    const e = l.length;
    const long = Math.hypot(l[e - 2]! - l[0]!, l[e - 1]! - l[1]!);
    if (!bridge || long < 1 || long > 30) return false;
    const [ux, uz] = [(l[e - 2]! - l[0]!) / long, (l[e - 1]! - l[1]!) / long];
    const [mx, mz] = [(l[0]! + l[e - 2]!) / 2, (l[1]! + l[e - 1]!) / 2];
    const y = high(mx, mz);
    if (!ROUND.some((r) => [0, 1, 2, 3, 4, 5, 6, 7].some((a) => y - high(mx + r * Math.cos((a * Math.PI) / 4), mz + r * Math.sin((a * Math.PI) / 4)) > FILLED))) return false;
    // a dam over a dry hollow is none of ours
    return [-1, 1].some((s) => [2, 4, 6, 8].some((o) => {
      const [i, j] = [Math.floor((mx - uz * s * o - x0) / metres), Math.floor((mz + ux * s * o - z0) / metres)];
      return i >= 0 && j >= 0 && i < n && j < n && classes[j * n + i] === WATER;
    }));
  });
}

/** Is there one at all? */
export const hasFill = (classes: Uint8Array, ...[ways, heights, x0, z0, metres]: [readonly Way[], Heights, number, number, number]): boolean => onDams(classes, ways, heights, x0, z0, metres).length > 0;

/** Arguments as in `wetUnder`; `picture`: the classes as baked. Changes the layers it is given; returns how many pixels. */
export function deckOnFill(g: Layers, ways: readonly Way[], fences: readonly Fence[], heights: Heights, x0: number, z0: number, metres: number, picture?: Uint8Array): number {
  const n = Math.sqrt(g.classes.length);
  const pixel = (x: number, z: number): number => {
    const [i, j] = [Math.floor((x - x0) / metres), Math.floor((z - z0) / metres)];
    return i < 0 || j < 0 || i >= n || j >= n ? -1 : j * n + i;
  };
  const touched = new Set<number>();
  for (const { id, line: l, width, surface } of onDams(g.classes, ways, heights, x0, z0, metres)) {
    const e = l.length;
    const long = Math.hypot(l[e - 2]! - l[0]!, l[e - 1]! - l[1]!);
    const [ux, uz] = [(l[e - 2]! - l[0]!) / long, (l[e - 1]! - l[1]!) / long];
    /** Metres to the railing on one side, at a distance along the way. */
    const rail = (m: number, side: number): number => {
      let near = Infinity;
      const [px, pz] = [l[0]! + ux * m, l[1]! + uz * m];
      for (const f of fences) if (f.kind === 'fence') for (let i = 0; i + 3 < f.line.length; i += 2) {
        const [ax, az, dx, dz] = [f.line[i]! - px, f.line[i + 1]! - pz, f.line[i + 2]! - f.line[i]!, f.line[i + 3]! - f.line[i + 1]!];
        const [nx, nz] = [-uz * side, ux * side];
        const det = dx * nz - dz * nx;
        if (Math.abs(det) < 1e-6) continue;
        const [o, t] = [(dx * az - dz * ax) / det, (nx * az - nz * ax) / det];
        if (o > 0.3 && o < RAIL && t >= 0 && t <= 1) near = Math.min(near, o);
      }
      return near;
    };
    const strip = new Set<number>();
    const half = (width || 2) / 2 + MORE;
    const edge = [-1, 1].map((side) => {
      const seen = [0.25, 0.5, 0.75].map((t) => rail(t * long, side)).filter((o) => o < RAIL).sort((a, b) => a - b);
      return seen.length ? Math.max(half, seen[seen.length >> 1]!) : half;
    });
    const layers = [g.classes, ...(g.drawn ? [g.drawn] : [])];
    const soft = (c: number): boolean => c === WATER || GROWN.has(c);
    /** What is drawn counts: the plan takes paving away that gives no reason. */
    const grown = (k: number): boolean => k >= 0 && layers.some((a) => soft(a[k]!));
    const step = metres / 2;
    // the surface the map names, else the one that is drawn along most of the way; a way of which nothing is seen stays as it is
    const drawn = [0, 0, 0, 0];
    for (let m = -ON; m <= long + ON; m += step) {
      const c = layers.at(-1)![pixel(l[0]! + ux * m, l[1]! + uz * m)] ?? 0;
      if (c <= GRAVEL) drawn[c]!++;
    }
    const most = [ASPHALT, PAVED, GRAVEL].sort((a, b) => drawn[b]! - drawn[a]!)[0]!;
    const kind = KINDS.find(([r]) => r.test(surface ?? ''))?.[1] ?? (drawn[most] ? most : 0);
    if (!kind) continue;
    [-1, 1].forEach((side, s) => {
      for (let o = step / 2; o < edge[s]!; o += step) {
        const at = (m: number): number => pixel(l[0]! + ux * m - uz * side * o, l[1]! + uz * m + ux * side * o);
        // beyond its ends only as far as the next paving, and not at all where there is none
        const reach = (from: number, way: number): number => {
          for (let d = 0; d <= ON; d += step) if (!grown(at(from + way * d))) return d;
          return 0;
        };
        const [first, last] = [-reach(0, -1), long + reach(long, 1)];
        for (let m = first; m <= last; m += step) {
          const k = at(m);
          if (k >= 0) strip.add(k);
          if (!grown(k)) continue;
          for (const a of layers) if (soft(a[k]!)) a[k] = kind;
          touched.add(k);
        }
      }
    });
    if (!picture || !YARDS.has(id ?? '')) continue;
    // by the larger part of the nine pixels round each, so that the edge is not frayed
    const paved = (k: number): boolean => {
      let c = 0;
      for (const b of [-n, 0, n]) for (const a of [-1, 0, 1]) if (picture[k + a + b] === ASPHALT || picture[k + a + b] === PAVED) c++;
      return c > 4;
    };
    const near = (k: number): boolean => {
      const [x, z] = [x0 + ((k % n) + 0.5) * metres, z0 + (Math.floor(k / n) + 0.5) * metres];
      return Math.min(Math.hypot(x - l[0]!, z - l[1]!), Math.hypot(x - l[e - 2]!, z - l[e - 1]!)) < AGAIN;
    };
    const queue = [...strip].filter(near);
    const seen = new Set(queue);
    for (let i = 0; i < queue.length; i++) for (const d of [1, -1, n, -n]) {
      const k = queue[i]! + d;
      if (k < 0 || k >= n * n || seen.has(k) || !near(k) || !paved(k)) continue;
      seen.add(k);
      queue.push(k);
      if (!grown(k)) continue;
      for (const a of layers) if (soft(a[k]!)) a[k] = kind;
      touched.add(k);
    }
  }
  borders(g, [...touched], metres);
  return touched.size;
}
