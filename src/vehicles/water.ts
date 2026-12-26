// Where a boat may go: the water surfaces of the map, the way back from a bank, and the current of rivers.
import { isOn } from '../core/switches';
import type { WaterShape } from '../core/types';
import { depthAt } from '../water/depth';
import { level } from '../water/level';
import { StreamField } from '../water/stream';

type P = { x: number; z: number };
interface Edge {
  ax: number;
  az: number;
  bx: number;
  bz: number;
}
interface Surface {
  /** What the map calls it: river, harbour, lake, pond … */
  type: string;
  rings: number[][];
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  /** Banks only: the seam where the same water goes on in the next tile is none. */
  banks: Edge[];
}
interface River {
  line: number[];
  width: number;
  speed: number;
}

function insideRing(ring: readonly number[], x: number, z: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const [ax, az, bx, bz] = [ring[i]!, ring[i + 1]!, ring[j]!, ring[j + 1]!];
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
  }
  return inside;
}

function nearestOn(e: Edge, x: number, z: number): P {
  const [dx, dz] = [e.bx - e.ax, e.bz - e.az];
  const t = Math.max(0, Math.min(1, ((x - e.ax) * dx + (z - e.az) * dz) / (dx * dx + dz * dz || 1)));
  return { x: e.ax + dx * t, z: e.az + dz * t };
}

/** m/s in the middle of a small river: a brook ambles. The Rhine: src/water/stream.ts. */
export const currentOf = (width: number): number => (width >= 20 ? 0.8 : 0.3);

export class Water {
  private surfaces: Surface[] = [];
  private rivers: River[] = [];
  /** The Rhine: its current fills the whole bed, not only the surroundings of the map's line. */
  private stream = new StreamField({ typeAt: (x, z) => this.mapType(x, z), bank: (x, z, reach) => this.mapBank(x, z, reach) });

  constructor(shapes: readonly WaterShape[]) {
    for (const s of shapes) {
      if (s.tunnel) continue;
      if (s.rings?.[0]?.length) {
        const xs = s.rings[0].filter((_, i) => i % 2 === 0);
        const zs = s.rings[0].filter((_, i) => i % 2 === 1);
        this.surfaces.push({ type: s.water ?? (s.kind === 'pool' ? 'pool' : ''), rings: s.rings, x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs), banks: [] });
      } else if (s.line && s.line.length >= 4 && (s.kind === 'river' || s.kind === 'canal' || s.kind === 'stream')) {
        const width = s.width ?? 4;
        // some bakes give the Rhine the default width of a brook, so its name counts too
        if (s.name === 'Rhein' || width >= 100) this.stream.lines.push(s.line);
        else this.rivers.push({ line: s.line, width, speed: s.kind === 'canal' ? 0 : currentOf(width) });
      }
    }
    for (const s of this.surfaces) {
      for (const ring of s.rings) {
        for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
          const e = { ax: ring[j]!, az: ring[j + 1]!, bx: ring[i]!, bz: ring[i + 1]! };
          const len = Math.hypot(e.bx - e.ax, e.bz - e.az);
          if (len < 1e-6) continue;
          const [nx, nz] = [(-(e.bz - e.az) / len) * 0.4, ((e.bx - e.ax) / len) * 0.4];
          const seam = [0.25, 0.5, 0.75].every((t) => {
            const [x, z] = [e.ax + (e.bx - e.ax) * t, e.az + (e.bz - e.az) * t];
            return this.onMap(x + nx, z + nz) && this.onMap(x - nx, z - nz);
          });
          if (!seam) s.banks.push(e);
        }
      }
    }
  }

  private on(s: Surface, x: number, z: number): boolean {
    return x >= s.x0 && x <= s.x1 && z >= s.z0 && z <= s.z1 && s.rings.reduce((n, r) => n + (insideRing(r, x, z) ? 1 : 0), 0) % 2 === 1;
  }

  /** By the map alone, whatever the level of the river. */
  private onMap(x: number, z: number): boolean {
    return this.surfaces.some((s) => this.on(s, x, z));
  }

  private mapType(x: number, z: number): string | null {
    return this.surfaces.find((s) => this.on(s, x, z))?.type ?? null;
  }

  /** Is there water now? The river may be over its banks, or its bed may lie dry (src/water/level/). */
  readonly at = (x: number, z: number): boolean => {
    const deep = level.now?.water(x, z) ?? null;
    return deep === null ? this.onMap(x, z) : deep > 0;
  };

  /** Away from its ordinary level the river's bank has to be searched for, which takes long. */
  readonly searched = (): boolean => !!level.now && level.now.rise !== 0;

  /** The map's word for the water there; null on land. */
  typeAt(x: number, z: number): string | null {
    const deep = level.now?.water(x, z) ?? null;
    return deep === null ? this.mapType(x, z) : deep > 0 ? (this.mapType(x, z) ?? 'river') : null;
  }

  /** Metres of water over the bed; 0 on land. The map knows no depths: they are worked out from the kind of water and the bank (src/water/depth.ts). */
  depth(x: number, z: number): number {
    const deep = level.now?.water(x, z) ?? null;
    if (deep !== null) return Math.max(0, deep);
    const type = this.mapType(x, z);
    return type === null ? 0 : depthAt(type, this.bank(x, z, 20)?.distance ?? 20);
  }

  /** The nearest bank within `reach`, whichever side of it the point is on. */
  bank(x: number, z: number, reach = 30): (P & { distance: number }) | null {
    return level.now?.moves(x, z) ? level.now.bank(x, z, reach, this.at) : this.mapBank(x, z, reach);
  }

  private mapBank(x: number, z: number, reach = 30): (P & { distance: number }) | null {
    let best: (P & { distance: number }) | null = null;
    for (const s of this.surfaces) {
      if (x < s.x0 - reach || x > s.x1 + reach || z < s.z0 - reach || z > s.z1 + reach) continue;
      for (const e of s.banks) {
        const p = nearestOn(e, x, z);
        const distance = Math.hypot(p.x - x, p.z - z);
        if (distance <= reach && (!best || distance < best.distance)) best = { ...p, distance };
      }
    }
    return best;
  }

  /** The nearest place with at least `room` metres of water all round. */
  nearestOpen(x: number, z: number, room: number, reach = 60): P | null {
    const free = (px: number, pz: number): boolean => this.at(px, pz) && (this.bank(px, pz, room)?.distance ?? room) >= room;
    if (free(x, z)) return { x, z };
    for (let r = 1; r <= reach; r += 1) {
      const n = Math.max(12, Math.round(r * 4));
      for (let i = 0; i < n; i++) {
        const [px, pz] = [x + Math.cos((i / n) * 2 * Math.PI) * r, z + Math.sin((i / n) * 2 * Math.PI) * r];
        if (free(px, pz)) return { x: px, z: pz };
      }
    }
    return null;
  }

  /** How the water moves there, m/s. Lakes and ponds stand still; map lines of rivers run downstream. Switch `current`. */
  current(x: number, z: number): P {
    if (!isOn('current')) return { x: 0, z: 0 };
    const wide = this.stream.at(x, z);
    if (wide.x || wide.z) {
      const pace = level.now?.pace ?? 1;
      return pace === 1 ? wide : this.at(x, z) ? { x: wide.x * pace, z: wide.z * pace } : { x: 0, z: 0 };
    }
    for (const r of this.rivers) {
      const reach = r.width / 2 + 6;
      for (let i = 0; i + 3 < r.line.length; i += 2) {
        const e = { ax: r.line[i]!, az: r.line[i + 1]!, bx: r.line[i + 2]!, bz: r.line[i + 3]! };
        const p = nearestOn(e, x, z);
        const d = Math.hypot(p.x - x, p.z - z);
        if (d > reach) continue;
        const len = Math.hypot(e.bx - e.ax, e.bz - e.az) || 1;
        const v = r.speed * (1 - 0.6 * (d / reach) ** 2); // slower at the banks
        return { x: ((e.bx - e.ax) / len) * v, z: ((e.bz - e.az) / len) * v };
      }
    }
    return { x: 0, z: 0 };
  }
}
