// Where a mapped lane or path crosses the slope behind a pavement. The slope is painted green where the ground under it grows
// (`banks` in streets.ts); without this a strip of lawn cuts the way between the pavement and a bridge or a drive. Pure.
import type { KerbLine, RoadLine } from '../core/types';

const SMALL = /^(service|track|pedestrian|path|footway|cycleway|bridleway|steps)$/;
/** The way crosses the kerb at least so steeply (sine); one along the street is the pavement itself. */
const STEEP = 0.5;
/** Kerbs further off say nothing about the slope, metres. */
const FAR = 15;
const CELL = 16;

type Piece = { x: number; z: number; ux: number; uz: number; long: number };

/** Pieces of line, found by the square they come near to. */
class Pieces<T extends object> {
  private cells = new Map<string, (Piece & T)[]>();

  add(line: readonly number[], near: number, more: T): void {
    for (let i = 0; i + 3 < line.length; i += 2) {
      const [x, z, dx, dz] = [line[i]!, line[i + 1]!, line[i + 2]! - line[i]!, line[i + 3]! - line[i + 1]!];
      const long = Math.hypot(dx, dz);
      if (long < 0.01) continue;
      const piece = { x, z, ux: dx / long, uz: dz / long, long, ...more };
      for (let a = Math.floor((Math.min(x, x + dx) - near) / CELL); a <= Math.floor((Math.max(x, x + dx) + near) / CELL); a++) {
        for (let b = Math.floor((Math.min(z, z + dz) - near) / CELL); b <= Math.floor((Math.max(z, z + dz) + near) / CELL); b++) {
          const at = `${a},${b}`;
          const list = this.cells.get(at);
          if (list) list.push(piece);
          else this.cells.set(at, [piece]);
        }
      }
    }
  }

  at(x: number, z: number): readonly (Piece & T)[] {
    return this.cells.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`) ?? [];
  }
}

function distance(p: Piece, x: number, z: number): number {
  const s = Math.min(p.long, Math.max(0, (x - p.x) * p.ux + (z - p.z) * p.uz));
  return Math.hypot(x - p.x - p.ux * s, z - p.z - p.uz * s);
}

export function wayOver(roads: readonly Pick<RoadLine, 'class' | 'line' | 'width'>[], kerbs: readonly Pick<KerbLine, 'line'>[]): (x: number, z: number) => boolean {
  const [ways, stones] = [new Pieces<{ half: number }>(), new Pieces<object>()];
  for (const { class: kind, line, width } of roads) if (SMALL.test(kind)) ways.add(line, width / 2, { half: width / 2 });
  for (const { line } of kerbs) stones.add(line, FAR, {});
  return (x, z) => {
    const over = ways.at(x, z).filter((w) => distance(w, x, z) < w.half);
    if (!over.length) return false;
    let [kerb, near]: [Piece | null, number] = [null, FAR];
    for (const k of stones.at(x, z)) {
      const off = distance(k, x, z);
      if (off < near) [kerb, near] = [k, off];
    }
    return !!kerb && over.some((w) => Math.abs(w.ux * kerb.uz - w.uz * kerb.ux) > STEEP);
  };
}
