// A pavement ends where the plots begin (switch `streetLand`). The baked streets guess its depth from the photo, and where front
// gardens are paved or lie in the shade it runs over them up to the walls. The land register knows better (street-land.ts): beyond
// the border of the street lie garden, path and drive. The kerb is a guess as well, so a walk of LEAST metres stays in any case.
// Only where a front plot follows: not where the houses stand at the pavement, nor before a shop, whose forecourt is paved. Pure.
import type { KerbLine } from '../../core/types';
import { RingIndex } from '../lines';

/** Metres of pavement that stay, how deep a plot in front of a house is a front plot, and how far off that house may stand. */
export const LEAST = 1.5;
const PLOT = 1.5;
const HOUSE = 14;
/** The street's own land lies this far before the kerb, metres; where it does not, the way is a private one. */
const BEFORE = 1.5;
const STEP = 0.1;
/** Deeper than this no pavement is asked about. */
const FAR = 8;
/** Outlines sorted by strips so many metres wide. */
const STRIP = 2;

export interface PlotMap {
  buildings: readonly { ring: number[] }[];
  pois?: readonly { x: number; z: number }[] | undefined;
}

/** Street land by its outlines, holes among them. */
export class StreetLand {
  private strips = new Map<number, number[]>();
  constructor(rings: readonly (readonly number[])[], at: { x0: number; z0: number; size: number }) {
    const [lo, hi] = [at.z0 - 20, at.z0 + at.size + 20];
    for (const r of rings) {
      for (let i = 0, p = r.length - 2; i < r.length; p = i, i += 2) {
        const [az, bz] = [r[p + 1]!, r[i + 1]!];
        if (az === bz || Math.max(az, bz) < lo || Math.min(az, bz) > hi) continue;
        for (let s = Math.floor(Math.max(lo, Math.min(az, bz)) / STRIP); s <= Math.floor(Math.min(hi, Math.max(az, bz)) / STRIP); s++) {
          const l = this.strips.get(s);
          if (l) l.push(r[p]!, az, r[i]!, bz);
          else this.strips.set(s, [r[p]!, az, r[i]!, bz]);
        }
      }
    }
  }

  has(x: number, z: number): boolean {
    const l = this.strips.get(Math.floor(z / STRIP));
    let odd = false;
    for (let i = 0; l && i < l.length; i += 4) {
      const [az, bz] = [l[i + 1]!, l[i + 3]!];
      if (az > z !== bz > z && x < l[i]! + ((z - az) / (bz - az)) * (l[i + 2]! - l[i]!)) odd = !odd;
    }
    return odd;
  }
}

/** For every kerb how deep its pavement may be at each point, Infinity where nothing is said; null for a kerb without a limit. */
export function plotLimits(kerbs: readonly KerbLine[], rings: readonly (readonly number[])[], map: PlotMap, at: { x0: number; z0: number; size: number }): (number[] | null)[] {
  const land = new StreetLand(rings, at);
  const houses = new RingIndex(map.buildings.map((b) => b.ring));
  const shops = new Set((map.pois ?? []).map((p) => houses.at(p.x, p.z)).filter((h) => h >= 0));
  return kerbs.map((k) => {
    if (k.behind !== 'pavement') return null;
    const L = k.line;
    const n = L.length / 2;
    const raw = Array.from({ length: n }, (_, i): number => {
      const [a, b] = [Math.max(0, i - 1), Math.min(n - 1, i + 1)];
      const [dx, dz] = [L[b * 2]! - L[a * 2]!, L[b * 2 + 1]! - L[a * 2 + 1]!];
      const l = Math.hypot(dx, dz) || 1;
      const [nx, nz] = [-dz / l, dx / l]; // the pavement lies to the right
      const spot = (d: number): [number, number] => [L[i * 2]! + nx * d, L[i * 2 + 1]! + nz * d];
      if (!land.has(...spot(-BEFORE))) return Infinity;
      let line = 0;
      while (line < FAR && land.has(...spot(line))) line += STEP;
      if (line >= FAR) return Infinity;
      for (let d = line; d < line + HOUSE; d += 0.25) {
        const h = houses.at(...spot(d));
        if (h >= 0) return d - line < PLOT || shops.has(h) ? Infinity : Math.max(LEAST, line);
      }
      return Infinity;
    });
    // a single point that says something else than both its neighbours is a corner of an outline
    const even = raw.map((v, i) => [raw[i - 1] ?? v, v, raw[i + 1] ?? v].sort((a, b) => a - b)[1]!);
    return even.some((v) => v < Infinity) ? even : null;
  });
}

/** The kerbs with the depth of their pavements cut at the plots; one without a limit is the same object. */
export const setBack = (kerbs: readonly KerbLine[], limits: readonly (readonly number[] | null)[]): KerbLine[] =>
  kerbs.map((k, i) => (limits[i] ? { ...k, depth: k.depth.map((d, p) => Math.min(d, limits[i]![p]!)) } : k));
