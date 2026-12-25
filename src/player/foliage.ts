// Where leaves are, for the camera behind the player: crowns, bushes and hedges have no body in
// the physics, but a camera inside them shows nothing but leaves. Pure maths.
import type { KeepOut } from '../core/types';

const CELL = 16;
/** Leaves pull the camera in to this share of its distance at most; beyond that the tree fades instead (forest.ts). */
const NEAREST = 0.6;
const STEP = 0.25;

interface P {
  x: number;
  y: number;
  z: number;
}

export function insideKeepOut(k: KeepOut, x: number, y: number, z: number): boolean {
  const dx = x - k.x;
  const dz = z - k.z;
  if (k.shape === 'cylinder') {
    if (y >= k.y0 && y <= k.y1) return dx * dx + dz * dz < k.radius * k.radius;
    return y >= k.foot && y < k.y0 && dx * dx + dz * dz < k.trunk * k.trunk;
  }
  if (y < k.y0 || y > k.y1) return false;
  const c = Math.cos(k.rotation);
  const s = Math.sin(k.rotation);
  return Math.abs(dx * c - dz * s) < k.hx && Math.abs(dx * s + dz * c) < k.hz;
}

export class Foliage {
  private cells = new Map<string, KeepOut[]>();
  private tiles = new Map<string, KeepOut[]>();

  add(tile: string, list: KeepOut[]): void {
    this.tiles.set(tile, [...(this.tiles.get(tile) ?? []), ...list]);
    for (const k of list) this.each(k, (key) => {
      const cell = this.cells.get(key);
      if (cell) cell.push(k);
      else this.cells.set(key, [k]);
    });
  }

  remove(tile: string): void {
    const gone = new Set(this.tiles.get(tile));
    for (const k of gone) this.each(k, (key) => this.cells.set(key, (this.cells.get(key) ?? []).filter((o) => !gone.has(o))));
    this.tiles.delete(tile);
  }

  /** How far the camera may go back from `focus` along the unit vector `dir`, at most `want`. */
  clear(focus: P, dir: P, want: number): number {
    // whoever stands in the leaves already cannot be helped by moving the camera
    const around = new Set<KeepOut>();
    for (const k of this.at(focus.x, focus.z)) if (insideKeepOut(k, focus.x, focus.y, focus.z)) around.add(k);
    for (let t = STEP; t < want + STEP; t += STEP) {
      const d = Math.min(t, want);
      const x = focus.x + dir.x * d;
      const y = focus.y + dir.y * d;
      const z = focus.z + dir.z * d;
      for (const k of this.at(x, z)) {
        if (around.has(k) || !insideKeepOut(k, x, y, z)) continue;
        // a trunk in between does no harm, only a camera inside it
        if (k.shape === 'cylinder' && y < k.y0 && d < want) continue;
        return Math.max(d - STEP * 1.5, want * NEAREST);
      }
    }
    return want;
  }

  /** Is there a crown over this point? (The helicopter does not see through leaves.) */
  covers(x: number, y: number, z: number): boolean {
    return this.at(x, z).some((k) => k.shape === 'cylinder' && k.y1 > y + 1 && Math.hypot(x - k.x, z - k.z) < k.radius);
  }

  private at(x: number, z: number): readonly KeepOut[] {
    return this.cells.get(`${Math.floor(x / CELL)}_${Math.floor(z / CELL)}`) ?? [];
  }

  private each(k: KeepOut, f: (key: string) => void): void {
    const r = k.shape === 'cylinder' ? Math.max(k.radius, k.trunk) : Math.hypot(k.hx, k.hz);
    for (let cx = Math.floor((k.x - r) / CELL); cx <= Math.floor((k.x + r) / CELL); cx++) {
      for (let cz = Math.floor((k.z - r) / CELL); cz <= Math.floor((k.z + r) / CELL); cz++) f(`${cx}_${cz}`);
    }
  }
}
