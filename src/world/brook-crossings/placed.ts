// Small bridges that stand where the content of the region says (`placed` in content/bridges/small.json): each is the part of bridge.ts.
// Here its ground is made ready: the water is dug open along its course and under the way. Pure maths, no three.js.
import list from '@region/content/bridges/small.json';
import { type HeightTile, sampleTile } from '../heightgrid';
import { type SmallBridge, smallBridge } from './bridge';
import type { WaterShape } from '../../core/types';
import { covered, type XZ } from './plan';

export interface Placed {
  id: string;
  tile: string;
  at: XZ;
  along: XZ;
  width: number;
  span: number;
  /** Lowest ground of the brook, and the water that is dug open: points x, z in turn, half its width. */
  bed: number;
  course: readonly number[];
  half: number;
  only?: 'left' | 'right';
  grass?: boolean;
}
export const placedIn = (tile: string): Placed[] => (list.placed as unknown as Placed[]).filter((p) => p.tile === tile);

/** The banks rise so much a metre, from so far beside the water: before a bridge, before the outlet of a pipe (its side walls hold them),
 *  below the way. There the bed is wider, the walls hide it. */
const BANK = { bridge: 0.9, outlet: 1.5, under: 3 };
const [BESIDE, BELOW] = [0.4, 1];
/** Metres of way and slab beyond the last place that was dug. */
const MORE = 0.6;
/** The water stands so much over the lowest ground of the survey. */
const DEEP = 0.12;

const toLine = (l: readonly number[], x: number, z: number): number => {
  let best = Infinity;
  for (let i = 0; i + 3 < l.length; i += 2) {
    const [ax, az, dx, dz] = [l[i]!, l[i + 1]!, l[i + 2]! - l[i]!, l[i + 3]! - l[i + 1]!];
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(x - ax - t * dx, z - az - t * dz));
  }
  return best;
};

/** Digs the water of a bridge open in `heights` (changed) and builds it. `t`: the tile as it was before. */
export function place(p: Placed, t: HeightTile, heights: Float32Array): SmallBridge {
  const size = Math.hypot(...p.along);
  const [u, v] = [p.along[0] / size, p.along[1] / size];
  const step = t.size / (t.samples - 1);
  const before = (x: number, z: number): number => sampleTile(t, x, z) ?? NaN;
  let reach = p.span / 2;
  for (let k = 0; k < heights.length; k++) {
    const [x, z] = [t.x0 + (k % t.samples) * step, t.z0 + Math.floor(k / t.samples) * step];
    const off = toLine(p.course, x, z) - p.half;
    if (off > 4) continue;
    const [s, o] = [(x - p.at[0]) * u + (z - p.at[1]) * v, (z - p.at[1]) * u - (x - p.at[0]) * v];
    const under = Math.abs(o) < p.width / 2;
    // on the side without a wall nothing is dug that would show beside the way
    if (p.only && (p.only === 'right' ? o : -o) < step * Math.SQRT2 - p.width / 2) continue;
    const y = p.bed + (under ? BANK.under : p.only ? BANK.outlet : BANK.bridge) * Math.max(0, off - (under ? BELOW : BESIDE));
    if (y >= t.heights[k]! - 0.02) continue;
    heights[k] = Math.min(heights[k]!, y);
    // the ground between this point and its neighbours is lower as well
    if (Math.abs(o) < p.width / 2 + step) reach = Math.max(reach, Math.abs(s) + step * Math.max(Math.abs(u), Math.abs(v)));
  }
  const now = { ...t, heights };
  return smallBridge({
    id: p.id, at: p.at, along: p.along, width: p.width, span: p.span, water: p.bed + DEEP, deep: DEEP, top: before, groundAt: (x, z) => sampleTile(now, x, z),
    beyond: reach - p.span / 2 + MORE, ...(p.only && { only: p.only }), ...(p.grass && { grass: true }),
  });
}

/** The mapped pipe of an outlet becomes the open water before it, so that the level and its edge follow what was dug. */
export const opened = (water: readonly WaterShape[], placed: readonly Placed[]): WaterShape[] => water.map((w) => {
  const p = placed.find((o) => o.only && o.id === w.id);
  return p ? { ...w, line: [...p.course], width: 2 * p.half } : w;
});

/** Classes of `surface.png`. */
const [WATER, LAWN] = [8, 4];
/** Ground this much over the bed is no water; so far round a bridge the picture is looked at. */
const DRY = 0.45;
const ROUND = 14;
/**
 * The picture of the ground has the water where the map draws it: also over the pipe and across the way. Here it goes to where it was dug,
 * the way runs on over the bridge and the banks are lawn. `t`: the tile as it was before. Returns the pixels it changed.
 */
export function paint(layers: readonly Uint8Array[], placed: readonly Placed[], t: HeightTile): number[] {
  const n = Math.sqrt(layers[0]!.length);
  const m = t.size / n;
  const out = new Set<number>();
  for (const p of placed) {
    const heights = t.heights.slice();
    const { crossing: c } = place(p, t, heights);
    const now = { ...t, heights };
    const pixel = (x: number, z: number): number => Math.floor((z - t.z0) / m) * n + Math.floor((x - t.x0) / m);
    for (const a of layers) {
      const was = a.slice();
      for (let j = -ROUND; j <= ROUND; j += m) for (let i = -ROUND; i <= ROUND; i += m) {
        const [x, z] = [t.x0 + (Math.floor((p.at[0] + i - t.x0) / m) + 0.5) * m, t.z0 + (Math.floor((p.at[1] + j - t.z0) / m) + 0.5) * m];
        if (x < t.x0 || z < t.z0 || x >= t.x0 + t.size || z >= t.z0 + t.size) continue;
        const k = pixel(x, z);
        const o = (x - c.a[0]) * c.n[0] + (z - c.a[1]) * c.n[1];
        const s = (x - c.a[0]) * c.u[0] + (z - c.a[1]) * c.u[1];
        const on = o > c.sides[0].o && o < c.sides[1].o;
        let to = was[k]!;
        if (was[k] === WATER) {
          if (on && s > 0 && s < c.long) {
            // what lies beside it along the way goes on
            to = LAWN;
            for (let d = m; d < c.long; d += m) {
              const next = [-d, d].map((e) => was[pixel(x + c.u[0] * e, z + c.u[1] * e)] ?? WATER).find((e) => e !== WATER);
              if (next === undefined) continue;
              to = next;
              break;
            }
          } else if (covered(c, x, z) || (sampleTile(now, x, z) ?? Infinity) > p.bed + DRY) to = LAWN;
        } else if (!on && !covered(c, x, z) && toLine(p.course, x, z) < p.half) to = WATER;
        if (to !== a[k]) {
          a[k] = to;
          out.add(k);
        }
      }
    }
  }
  return [...out];
}
