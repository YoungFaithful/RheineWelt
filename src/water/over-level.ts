// How far the ground lies over the water beside it (switch `waterBanks`). The world data has no water level: the painted
// water follows the terrain, up the sides of a channel too. So a level is worked out from the bed: for a stream the lowest
// point of each cross-section, for standing water the lowest ground close by. The ground's shader (src/world/surfaces.ts)
// draws water only up to a hand's breadth over it. Pure maths, no three.js; it changes nothing but the drawing.
import type { GroundAt, WaterShape } from '../core/types';
import { boundsOf } from '../world/lines';

/** Metres between two cross-sections, and between two looks along one. */
const ALONG = 2;
const ACROSS = 0.5;
/** A cross-section ends at the edge of the water, or here. */
const HALF = 8;
/** Ground up to this far from a watercourse takes its level. */
const REACH = 9;
/** Levels of neighbouring cross-sections run into each other over about this many metres. */
const BLEND = 2;
/** Standing water: the lowest ground within this many grid steps. */
const ROUND = 2;
const FLOWS = new Set(['river', 'canal', 'stream', 'ditch', 'drain']);
const BORDER = Math.ceil(REACH / 2) + ROUND;

const enum Wet {
  no,
  flowing,
  standing,
}

/**
 * One number per height sample of the tile: metres over the water's level, 0 where no water is near. null = no water here.
 * `shapes`: also those of the neighbours, so that a stream has the same level on both sides of a tile's border.
 */
export function overWater(shapes: readonly WaterShape[], tile: { x0: number; z0: number; size: number; samples: number }, groundAt: GroundAt): Float32Array | null {
  const step = tile.size / (tile.samples - 1);
  const n = tile.samples + 2 * BORDER;
  const [x0, z0] = [tile.x0 - BORDER * step, tile.z0 - BORDER * step];
  const [x1, z1] = [x0 + (n - 1) * step, z0 + (n - 1) * step];
  const near = shapes.filter((s) => {
    const l = s.rings?.[0] ?? s.line;
    if (s.tunnel || !l?.length) return false;
    const b = boundsOf(l);
    return b.x1 >= x0 && b.x0 <= x1 && b.z1 >= z0 && b.z0 <= z1;
  });
  if (!near.length) return null;

  // which samples lie in a mapped water area
  const wet = new Uint8Array(n * n);
  const areas = near.filter((s) => s.rings);
  for (const s of areas) fill(s.rings!, x0, z0, step, n, wet, FLOWS.has(s.water ?? '') ? Wet.flowing : Wet.standing);
  const inArea = (x: number, z: number): boolean => {
    // the nearest sample is near enough for the width of a cross-section
    const [i, j] = [Math.round((x - x0) / step), Math.round((z - z0) / step)];
    return i >= 0 && j >= 0 && i < n && j < n && wet[j * n + i] !== Wet.no;
  };

  // streams: x, z and lowest ground of each cross-section
  const cuts: number[] = [];
  for (const s of near) {
    if (!s.line || !FLOWS.has(s.kind)) continue;
    const half = (s.width ?? 2) / 2;
    for (let k = 0; k + 3 < s.line.length; k += 2) {
      const [ax, az, bx, bz] = [s.line[k]!, s.line[k + 1]!, s.line[k + 2]!, s.line[k + 3]!];
      const length = Math.hypot(bx - ax, bz - az);
      if (length < 1e-6) continue;
      const [dx, dz] = [(bx - ax) / length, (bz - az) / length];
      const pieces = Math.ceil(length / ALONG);
      for (let p = 0; p <= pieces; p++) {
        const [x, z] = [ax + (dx * length * p) / pieces, az + (dz * length * p) / pieces];
        if (x < x0 || x > x1 || z < z0 || z > z1) continue;
        let low = groundAt(x, z) ?? Infinity;
        for (const side of [-1, 1]) {
          for (let d = ACROSS; d <= HALF; d += ACROSS) {
            const [px, pz] = [x - dz * side * d, z + dx * side * d];
            if (d > half && !inArea(px, pz)) break;
            low = Math.min(low, groundAt(px, pz) ?? Infinity);
          }
        }
        if (low < Infinity) cuts.push(x, z, low);
      }
    }
  }
  const nearest = new Float32Array(n * n).fill(REACH * REACH);
  const sum = new Float64Array(n * n);
  const weight = new Float64Array(n * n);
  const round = (visit: (k: number, d2: number, low: number) => void): void => {
    for (let c = 0; c < cuts.length; c += 3) {
      const [x, z, low] = [cuts[c]!, cuts[c + 1]!, cuts[c + 2]!];
      for (let j = Math.max(0, Math.ceil((z - REACH - z0) / step)); j <= Math.min(n - 1, (z + REACH - z0) / step); j++) {
        for (let i = Math.max(0, Math.ceil((x - REACH - x0) / step)); i <= Math.min(n - 1, (x + REACH - x0) / step); i++) {
          visit(j * n + i, (x0 + i * step - x) ** 2 + (z0 + j * step - z) ** 2, low);
        }
      }
    }
  };
  round((k, d2) => (nearest[k] = Math.min(nearest[k]!, d2)));
  round((k, d2, low) => {
    if (d2 > REACH * REACH) return;
    const w = Math.exp((nearest[k]! - d2) / (2 * BLEND * BLEND));
    sum[k]! += w * low;
    weight[k]! += w;
  });

  const heights = new Float32Array(n * n).fill(NaN);
  const height = (i: number, j: number): number => {
    const k = j * n + i;
    if (Number.isNaN(heights[k]!)) heights[k] = groundAt(x0 + i * step, z0 + j * step) ?? Infinity;
    return heights[k]!;
  };
  const out = new Float32Array(tile.samples * tile.samples);
  for (let j = 0; j < tile.samples; j++) {
    for (let i = 0; i < tile.samples; i++) {
      const [gi, gj] = [i + BORDER, j + BORDER];
      const k = gj * n + gi;
      let level = Infinity;
      if (weight[k]! > 0 && wet[k] !== Wet.standing) level = sum[k]! / weight[k]!;
      else {
        // a pond keeps its own level beside a lower stream
        const counts = (w: number): boolean => (wet[k] === Wet.standing ? w === Wet.standing : w !== Wet.no);
        for (let b = -ROUND; b <= ROUND; b++) {
          for (let a = -ROUND; a <= ROUND; a++) {
            if (a * a + b * b <= ROUND * ROUND && counts(wet[(gj + b) * n + gi + a]!)) level = Math.min(level, height(gi + a, gj + b));
          }
        }
      }
      if (level < Infinity) out[j * tile.samples + i] = height(gi, gj) - level;
    }
  }
  return out;
}

/** Marks the samples inside an outline with holes, row by row. */
function fill(rings: readonly (readonly number[])[], x0: number, z0: number, step: number, n: number, into: Uint8Array, mark: Wet): void {
  const b = boundsOf(rings[0]!);
  for (let j = Math.max(0, Math.ceil((b.z0 - z0) / step)); j <= Math.min(n - 1, (b.z1 - z0) / step); j++) {
    const z = z0 + j * step;
    const crossings: number[] = [];
    for (const r of rings) {
      for (let i = 0, h = r.length - 2; i < r.length; h = i, i += 2) {
        const [az, bz] = [r[i + 1]!, r[h + 1]!];
        if (az > z !== bz > z) crossings.push(r[i]! + ((r[h]! - r[i]!) * (z - az)) / (bz - az));
      }
    }
    crossings.sort((p, q) => p - q);
    for (let c = 0; c + 1 < crossings.length; c += 2) {
      for (let i = Math.max(0, Math.ceil((crossings[c]! - x0) / step)); i <= Math.min(n - 1, (crossings[c + 1]! - x0) / step); i++) into[j * n + i] = mark;
    }
  }
}
