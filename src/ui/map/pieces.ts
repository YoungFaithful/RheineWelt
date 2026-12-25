// The prepared picture of the big map, piece by piece and by need: only what lies in the open is painted,
// the rest is under the cover anyway (cover.ts). What comes to light later is painted then.
import { CELL, type Explored } from '../../core/explored';
import type { Bounds } from '../../core/types';

/** Cells beyond the last uncovered one that still shimmer through the soft edge of the cover. */
const SOFT = 2;

/** Does anything of `b` show through the cover? Without a grid there is no cover. */
export function inTheOpen(grid: Explored | null, b: Bounds): boolean {
  if (!grid || grid.all) return true;
  const [i1, j1] = [Math.ceil(b.x1 / CELL) - grid.x + SOFT, Math.ceil(b.z1 / CELL) - grid.z + SOFT];
  for (let j = Math.floor(b.z0 / CELL) - grid.z - SOFT; j < j1; j++) {
    for (let i = Math.floor(b.x0 / CELL) - grid.x - SOFT; i < i1; i++) if (grid.cell(i, j)) return true;
  }
  return false;
}

export class Pieces {
  /** Not painted yet. */
  private open: Bounds[];
  /** Those of `open` that are to be painted now, the last one first. */
  private due: Bounds[] = [];
  private seen: number | null = null;

  constructor(
    parts: readonly Bounds[],
    private paint: (part: Bounds) => void,
    private grid: () => Explored | null,
  ) {
    this.open = [...parts].reverse();
  }

  /** How many are to be painted now. Cheap as long as nothing new came to light. */
  get waiting(): number {
    const grid = this.grid();
    const version = grid?.version ?? -1;
    if (this.seen !== version) {
      this.seen = version;
      this.due = this.open.filter((p) => inTheOpen(grid, p));
    }
    return this.due.length;
  }

  /** Paints the next one; false when there is none. */
  next(): boolean {
    if (!this.waiting) return false;
    const part = this.due.pop()!;
    this.open.splice(this.open.lastIndexOf(part), 1);
    this.paint(part);
    return true;
  }
}
