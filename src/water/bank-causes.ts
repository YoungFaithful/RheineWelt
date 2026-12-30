// What makes a small water rough and its bank stony (switch `calmWater`): both only where something causes it. The water is
// ruffled below a sill and before the mouth of a pipe; stone lies at walls, sills and mouths. Everywhere else the water is
// calm and the bank is what grows beside it. Pure maths, no three.js.
import type { WaterShape } from '../core/types';
import { REACH, type Cut, type WaterLevels } from './flat-water';

type Grid = { x0: number; z0: number; size: number; samples: number };
const FLOWS = new Set(['river', 'canal', 'stream', 'ditch', 'drain']);
/** A drop of the level by this much from one cross-section to the next is a sill. */
const DROP = 0.12;
/** Metres round a cause: rough water below it, stone beside it. */
const ROUGH = { sill: 3.5, mouth: 2.5 };
const STONE = { wall: 1.4, sill: 3, mouth: 2.5 };

export interface Cause {
  x: number;
  z: number;
  /** The way the water goes on from here. */
  dx: number;
  dz: number;
  kind: 'sill' | 'mouth';
  /** A narrow pipe between still waters: nothing stirs before it. */
  still?: boolean;
}

/** Sills of the streams and the mouths where a stream comes out of a pipe or goes into one. */
export function causesOf(shapes: readonly WaterShape[], cuts: readonly Cut[]): Cause[] {
  const out: Cause[] = [];
  for (let i = 1; i < cuts.length; i++) {
    const [a, b] = [cuts[i - 1]!, cuts[i]!];
    if (a.level - b.level > DROP && Math.hypot(a.x - b.x, a.z - b.z) < 4) out.push({ x: b.x, z: b.z, dx: b.dx, dz: b.dz, kind: 'sill' });
  }
  const lines = shapes.filter((s) => s.line && s.line.length >= 4 && FLOWS.has(s.kind));
  for (const pipe of lines.filter((s) => s.tunnel)) {
    const l = pipe.line!;
    const n = l.length;
    for (const [x, z, bx, bz, into] of [[l[0]!, l[1]!, l[2]!, l[3]!, 1], [l[n - 2]!, l[n - 1]!, l[n - 4]!, l[n - 3]!, -1]] as const) {
      const open = lines.some((o) => !o.tunnel && [[0, 1], [o.line!.length - 2, o.line!.length - 1]].some(([i, j]) => Math.hypot(o.line![i!]! - x, o.line![j!]! - z) < 0.6));
      if (!open) continue;
      const r = Math.hypot(bx - x, bz - z) || 1;
      out.push({ x, z, dx: ((bx - x) / r) * into, dz: ((bz - z) / r) * into, kind: 'mouth', ...((pipe.width ?? 2) < 3 && { still: true }) });
    }
  }
  return out;
}

/** Fills `rough` and `stone` of a tile's levels, 0 … 1 per height sample. */
export function noteCauses(w: WaterLevels, shapes: readonly WaterShape[], walls: readonly (readonly number[])[], tile: Grid): void {
  const n = tile.samples;
  const step = tile.size / (n - 1);
  const rough = (w.rough = new Float32Array(n * n));
  const stone = (w.stone = new Float32Array(n * n));
  const each = (x0: number, z0: number, x1: number, z1: number, visit: (k: number, x: number, z: number) => void): void => {
    for (let j = Math.max(0, Math.ceil((z0 - tile.z0) / step)); j <= Math.min(n - 1, (z1 - tile.z0) / step); j++) {
      for (let i = Math.max(0, Math.ceil((x0 - tile.x0) / step)); i <= Math.min(n - 1, (x1 - tile.x0) / step); i++) {
        const k = j * n + i;
        if (w.edge[k]! < REACH) visit(k, tile.x0 + i * step, tile.z0 + j * step);
      }
    }
  };
  const raise = (a: Float32Array, k: number, v: number): void => void (a[k] = Math.max(a[k]!, Math.min(1, v)));
  for (const c of causesOf(shapes, w.cuts)) {
    const [r, s] = [ROUGH[c.kind], STONE[c.kind]];
    const far = 2 * Math.max(r, s) + step;
    each(c.x - far, c.z - far, c.x + far, c.z + far, (k, x, z) => {
      const along = (x - c.x) * c.dx + (z - c.z) * c.dz;
      const across = Math.abs((x - c.x) * c.dz - (z - c.z) * c.dx);
      // it runs out downstream, and hardly begins before
      if (!c.still) raise(rough, k, (along < 0 ? 1 + along / 1.5 : 1.4 - along / r) - Math.max(0, across - 3) / 2);
      raise(stone, k, 1.6 - Math.abs(along) / s - Math.max(0, across - 6) / 3);
    });
  }
  for (const l of walls) {
    for (let i = 0; i + 3 < l.length; i += 2) {
      const [ax, az, bx, bz] = [l[i]!, l[i + 1]!, l[i + 2]!, l[i + 3]!];
      const m = STONE.wall + step;
      const length = (bx - ax) ** 2 + (bz - az) ** 2;
      each(Math.min(ax, bx) - m, Math.min(az, bz) - m, Math.max(ax, bx) + m, Math.max(az, bz) + m, (k, x, z) => {
        const t = length ? Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / length)) : 0;
        raise(stone, k, 1.6 - Math.hypot(x - ax - t * (bx - ax), z - az - t * (bz - az)) / STONE.wall);
      });
    }
  }
}

/** Whether a mapped surface of water got a level on this tile; without one it keeps its painted look and its strip of gravel. */
export function hasLevel(w: WaterLevels | undefined, tile: Grid, shape: WaterShape): boolean {
  if (!w) return false;
  const step = tile.size / (tile.samples - 1);
  const ring = shape.rings?.[0] ?? [];
  for (let i = 0; i < ring.length; i += 2) {
    const [a, b] = [Math.round((ring[i]! - tile.x0) / step), Math.round((ring[i + 1]! - tile.z0) / step)];
    if (a >= 0 && b >= 0 && a < tile.samples && b < tile.samples && !Number.isNaN(w.level[b * tile.samples + a]!)) return true;
  }
  return false;
}
