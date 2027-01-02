// What the bridges built here change in a tile as it is read (tiles/stream.ts): their floors, and the mapped railings that stood
// for theirs. The files of the world stay as they are.
import { isOn } from '../../core/switches';
import { join } from '../riverside/bank';
import type { NearFiles } from '../tiles/near';
import type { Triangles } from '../tiles/solids';
import { floors, MOUTH, MOUTH_AXIS, onBridge, PAVILION, PAVILION_AXIS } from './plan';

const tileOf = (x: number, z: number): string => `${Math.floor(x / 500)}_${Math.floor(z / 500)}`;

/** The floors that lie in a tile, as solid ground one can also be asked about. */
export function floorsIn(tile: string): Triangles | null {
  const vertices: number[] = [];
  const indices: number[] = [];
  for (const { axis, corners } of floors()) {
    const at = corners.map(([s, y, o]) => [axis.at(s, o), y] as const);
    const middle = (i: 0 | 1): number => at.reduce((m, [p]) => m + p[i], 0) / at.length;
    if (tileOf(middle(0), middle(1)) !== tile) continue;
    const n = vertices.length / 3;
    for (const [[x, z], y] of at) vertices.push(x, y, z);
    for (let i = 2; i < at.length; i++) indices.push(n, n + i - 1, n + i);
  }
  return indices.length ? { vertices: Float32Array.from(vertices), indices: Uint32Array.from(indices) } : null;
}

/** The survey from the air could not see the water below a deck: its heights lie up to this far over it there, and shine through as a shoal. */
const SHOAL = 0.35;
const BESIDE = 10;

function smoothWater(t: NearFiles['heights']): void {
  const step = t.size / (t.samples - 1);
  for (const [axis, { water, deck }] of [[PAVILION_AXIS, PAVILION], [MOUTH_AXIS, MOUTH]] as const) {
    for (let j = 0; j < t.samples; j++) for (let i = 0; i < t.samples; i++) {
      const k = j * t.samples + i;
      const over = t.heights[k]! - water;
      if (over <= 0 || over > SHOAL) continue;
      const [s, o] = axis.of(t.x0 + i * step, t.z0 + j * step);
      if (s > deck.from && s < deck.to && o > Math.min(...deck.edges) - BESIDE && o < Math.max(...deck.edges) + BESIDE) t.heights[k] = water;
    }
  }
}

export function editTile(tile: string, f: NearFiles): void {
  if (!isOn('harbourBridges')) return;
  const own = floorsIn(tile);
  if (!own) return;
  if (f.heights) smoothWater(f.heights);
  if (f.road) f.road.solid = join(f.road.solid, own);
  if (f.fences) f.fences = { ...f.fences, runs: f.fences.runs.filter((r) => !onBridge(r.line)) };
}
