// Water goes on under a bridge. The picture from the air sees the deck there, so the ground classes of the baked world have a strip of
// paving or asphalt across the river, at the height of the water: seen from below it was a floor of concrete. Where a mapped bridge has
// water on both sides at one place, the ground between is water too. Runs in the picture worker (tiles/worker.ts), so nothing of
// its own is drawn for it. Pure.
import type { RoadLine } from '../core/types';
import { borders, type Layers } from './laid-ground';

export const WATER = 8;
/** Metres beside the mapped width where the picture may still have seen the deck, a second deck beside it or a parapet. */
const BESIDE = 9;
/** Ground that stands this far over the water beside it is no water: a dam with a pipe through it, or the foot of a pier. */
const STANDS = 0.3;
/** What the air picture takes for a deck. Grown ground and houses are seen beside it or stand there. */
const DECK = new Set([0, 1, 2, 3, 9, 10, 11]);

const HOUSE = 11;
/** An island of other ground in the water: so far beside the deck it is looked for, and so many square metres it may have. */
const ISLAND = { beside: 8, area: 500 };

type Crossing = Pick<RoadLine, 'line' | 'width'> & { bridge?: unknown };

/**
 * `heights`: the terrain of the tile, `samples` a side, its rows from north to south like those of the classes. `x0`, `z0`: corner of the
 * tile, `metres`: size of a pixel. Changes the layers it is given; returns how many pixels.
 */
export function wetUnder(g: Layers, ways: readonly Crossing[], heights: { at: Float32Array; samples: number }, x0: number, z0: number, metres: number): number {
  const n = Math.sqrt(g.classes.length);
  const was = g.classes.slice();
  const cell = (n * metres) / (heights.samples - 1);
  const pixel = (x: number, z: number): number => {
    const [i, j] = [Math.floor((x - x0) / metres), Math.floor((z - z0) / metres)];
    return i < 0 || j < 0 || i >= n || j >= n ? -1 : j * n + i;
  };
  const high = (x: number, z: number): number => {
    const [i, j] = [Math.round((x - x0) / cell), Math.round((z - z0) / cell)];
    return heights.at[Math.max(0, Math.min(heights.samples - 1, j)) * heights.samples + Math.max(0, Math.min(heights.samples - 1, i))]!;
  };
  const touched = new Set<number>();
  const looked = new Set<number>();
  /** The pixels of a small low island round one of them, or none. */
  const island = (start: number): number[] => {
    const found = [start];
    const own = new Set(found);
    let [is, water] = [true, Infinity];
    for (let i = 0; i < found.length; i++) {
      const k = found[i]!;
      if (!is || found.length > ISLAND.area / (metres * metres) || was[k] === HOUSE) {
        is = false;
        break;
      }
      for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const [x, z] = [(k % n) + a, Math.floor(k / n) + b];
        const q = z * n + x;
        if (x < 0 || z < 0 || x >= n || z >= n || looked.has(q)) is = false; // also: beside one that was judged already
        else if (was[q] === WATER || touched.has(q)) water = Math.min(water, high(x0 + (x + 0.5) * metres, z0 + (z + 0.5) * metres));
        else if (!own.has(q)) own.add(q), found.push(q);
      }
    }
    found.forEach((k) => looked.add(k));
    return is && found.every((k) => high(x0 + ((k % n) + 0.5) * metres, z0 + (Math.floor(k / n) + 0.5) * metres) < water + STANDS) ? found : [];
  };
  const step = metres * 0.7;
  for (const { bridge, line, width } of ways) {
    if (!bridge) continue;
    const reach = (width || 3) / 2 + BESIDE;
    for (let s = 0; s + 3 < line.length; s += 2) {
      const [ax, az, dx, dz] = [line[s]!, line[s + 1]!, line[s + 2]! - line[s]!, line[s + 3]! - line[s + 1]!];
      const long = Math.hypot(dx, dz);
      const [nx, nz] = [-dz / long, dx / long];
      for (let m = 0; m <= long; m += step) {
        const [x, z] = [ax + (dx * m) / long, az + (dz * m) / long];
        // across the bridge: every stretch of deck with water at both ends, also one beside the middle line
        let from = NaN;
        let dry = false;
        for (let o = -reach; o <= reach; o += step) {
          const k = pixel(x + nx * o, z + nz * o);
          if (k < 0 || (was[k] !== WATER && !DECK.has(was[k]!))) from = NaN;
          else if (was[k] !== WATER) dry = true;
          else {
            if (dry && from === from) {
              const top = Math.max(high(x + nx * from, z + nz * from), high(x + nx * o, z + nz * o)) + STANDS;
              for (let q = from; q < o; q += step) {
                const [px, pz] = [x + nx * q, z + nz * q];
                const i = pixel(px, pz);
                if (i >= 0 && was[i] !== WATER && high(px, pz) < top) touched.add(i);
              }
            }
            from = o;
            dry = false;
          }
        }
      }
    }
  }
  // what is left beside a bridge as an island, low and small, is a shadow or a bush on the deck
  for (const { bridge, line, width } of ways) {
    if (!bridge) continue;
    const far = (width || 3) / 2 + BESIDE + ISLAND.beside;
    for (let s = 0; s + 3 < line.length; s += 2) {
      const [ax, az, dx, dz] = [line[s]!, line[s + 1]!, line[s + 2]! - line[s]!, line[s + 3]! - line[s + 1]!];
      const long = Math.hypot(dx, dz);
      for (let m = 0; m <= long; m += metres * 2) for (let o = -far; o <= far; o += metres * 2) {
        const k = pixel(ax + (dx * m - dz * o) / long, az + (dz * m + dx * o) / long);
        if (k >= 0 && was[k] !== WATER && !touched.has(k) && !looked.has(k)) island(k).forEach((q) => touched.add(q));
      }
    }
  }
  const list = [...touched];
  for (const k of list) {
    g.classes[k] = WATER;
    if (g.drawn) g.drawn[k] = WATER;
  }
  borders(g, list, metres);
  return list.length;
}
