// What stands around the player, for his ears: read once from the map lists of the tiles (houses,
// parks, water, larger roads, rails, churches, schools, playgrounds), then asked twice a second.
// No three.js and no audio in here.
import type { TileData } from '../../core/types';
import type { Place } from './scene';

const CELL = 50;
/** How green an area sounds. */
const GREEN: Record<string, number> = { forest: 1, park: 0.9, nature_reserve: 0.8, cemetery: 0.8, garden: 0.6, allotments: 0.7, orchard: 0.8, scrub: 0.7, hedge_area: 0.5, meadow: 0.35, wetland: 0.5, grass: 0.25, farmland: 0.15 };
const LARGE = new Set(['primary', 'secondary', 'trunk', 'motorway', 'motorway_link', 'trunk_link']);
const FAST = new Set(['motorway', 'trunk']);
/** Houses within the nine cells around that count as closed rows. */
const FULL = 34;

type Kind = 'river' | 'pond' | 'road' | 'motorway' | 'tram' | 'rail' | 'church' | 'school' | 'playground';
const KINDS: Kind[] = ['river', 'pond', 'road', 'motorway', 'tram', 'rail', 'church', 'school', 'playground'];
/** The map's lists of points of interest are in the files but not in `TileData`. */
type Data = TileData & { pois?: { type: string; x: number; z: number; name?: string }[] };

const key = (x: number, z: number): number => (Math.floor(x / CELL) + 4096) * 8192 + Math.floor(z / CELL) + 4096;

export function insideRing(x: number, z: number, ring: readonly number[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const [ax, az, bx, bz] = [ring[i]!, ring[i + 1]!, ring[j]!, ring[j + 1]!];
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
  }
  return inside;
}

/** Points along a line, one at least every `step` metres. */
function along(line: readonly number[], step: number, out: number[], closed = false): void {
  const n = line.length;
  for (let i = 0; i + 1 < n; i += 2) {
    const last = i + 3 >= n;
    if (last && !closed) {
      out.push(line[i]!, line[i + 1]!);
      break;
    }
    const [ax, az] = [line[i]!, line[i + 1]!];
    const [bx, bz] = last ? [line[0]!, line[1]!] : [line[i + 2]!, line[i + 3]!];
    const parts = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / step));
    for (let k = 0; k < parts; k++) out.push(ax + ((bx - ax) * k) / parts, az + ((bz - az) * k) / parts);
  }
}

export interface Near {
  x: number;
  z: number;
  distance: number;
}

export class Places {
  private houses = new Map<number, number>();
  private green = new Map<number, number>();
  private woods = new Set<number>();
  private points = Object.fromEntries(KINDS.map((k) => [k, [] as number[]])) as Record<Kind, number[]>;
  /** Water surfaces: standing on a bridge or a boat is inside, not "to the bank". */
  private lakes: { kind: 'river' | 'pond'; ring: number[]; x0: number; x1: number; z0: number; z1: number }[] = [];
  private work: Generator<void>;
  ready = false;

  constructor(tiles: readonly TileData[]) {
    this.work = this.read(tiles as readonly Data[]);
  }

  /** Reads on for at most `ms`, so that no picture waits for it. */
  readOn(ms: number): boolean {
    const end = performance.now() + ms;
    while (!this.ready && performance.now() < end) if (this.work.next().done) this.ready = true;
    return this.ready;
  }

  private *read(tiles: readonly Data[]): Generator<void> {
    const p = this.points;
    for (const t of tiles) {
      for (const b of t.buildings) {
        const k = key(b.ring[0]!, b.ring[1]!);
        this.houses.set(k, (this.houses.get(k) ?? 0) + 1);
      }
      yield;
      for (const r of t.roads) {
        if (r.tunnel || !LARGE.has(r.class)) continue;
        along(r.line, 20, p.road);
        if (FAST.has(r.class)) along(r.line, 40, p.motorway);
      }
      for (const r of t.rails ?? []) {
        if (r.tunnel || r.class === 'disused') continue;
        along(r.line, 25, r.class === 'rail' && !r.embedded ? p.rail : p.tram);
      }
      yield;
      const streams = t.water.filter((w) => w.line && (w as { name?: string }).name === 'Rhein').map((w) => w.line!);
      for (const w of t.water) {
        if (w.tunnel) continue;
        const ring = w.rings?.[0];
        const large = ring ? extent(ring) : 0;
        if (ring && large > 12 && w.kind !== 'pool') {
          // a surface with the line of the Rhine in it is the river; brooks (the Itter is a "river" on the map), ponds and lakes are quiet water
          const kind = streams.some((l) => l.some((_, i) => i % 2 === 0 && insideRing(l[i]!, l[i + 1]!, ring))) ? 'river' : 'pond';
          along(ring, 12, p[kind], true);
          const xs = ring.filter((_, i) => i % 2 === 0);
          const zs = ring.filter((_, i) => i % 2 === 1);
          this.lakes.push({ kind, ring, x0: min(xs), x1: max(xs), z0: min(zs), z1: max(zs) });
        } else if (w.line && (w.kind === 'stream' || (w.kind === 'river' && !streams.includes(w.line)))) along(w.line, 12, p.pond);
      }
      yield;
      for (const a of t.areas ?? []) {
        const ring = a.rings[0];
        if (!ring) continue;
        if (a.kind === 'playground' || a.kind === 'school_ground') {
          const n = ring.length / 2;
          let [x, z] = [0, 0];
          for (let i = 0; i < ring.length; i += 2) [x, z] = [x + ring[i]! / n, z + ring[i + 1]! / n];
          p[a.kind === 'playground' ? 'playground' : 'school'].push(x, z);
        }
        const much = GREEN[a.kind];
        if (much) this.paint(ring, much, a.kind === 'forest');
        yield;
      }
      for (const q of t.pois ?? []) {
        // bells hang in churches; a mosque, a chapel of rest and a free church in a hall have none
        if (q.type === 'place_of_worship' && /^(St|Sankt|Schlosskapelle|\S*kirche)\b/i.test(q.name ?? '') && !/apostol|christliche|friedhof/i.test(q.name ?? '')) p.church.push(q.x, q.z);
      }
      yield;
    }
  }

  private paint(ring: readonly number[], much: number, wood: boolean): void {
    let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (let i = 0; i < ring.length; i += 2) {
      x0 = Math.min(x0, ring[i]!);
      x1 = Math.max(x1, ring[i]!);
      z0 = Math.min(z0, ring[i + 1]!);
      z1 = Math.max(z1, ring[i + 1]!);
    }
    for (let x = Math.floor(x0 / CELL) * CELL + CELL / 2; x < x1 + CELL / 2; x += CELL) {
      for (let z = Math.floor(z0 / CELL) * CELL + CELL / 2; z < z1 + CELL / 2; z += CELL) {
        if (!insideRing(x, z, ring)) continue;
        const k = key(x, z);
        this.green.set(k, Math.max(this.green.get(k) ?? 0, much));
        if (wood) this.woods.add(k);
      }
    }
  }

  nearest(kind: Kind, x: number, z: number): Near {
    const l = this.points[kind];
    const best: Near = { x, z, distance: Infinity };
    let d2 = Infinity;
    for (let i = 0; i < l.length; i += 2) {
      const d = (l[i]! - x) ** 2 + (l[i + 1]! - z) ** 2;
      if (d < d2) [d2, best.x, best.z] = [d, l[i]!, l[i + 1]!];
    }
    best.distance = Math.sqrt(d2);
    return best;
  }

  /** A point of that kind between `from` and `to` metres away, or null (a tram is heard somewhere on its track). */
  somewhere(kind: Kind, x: number, z: number, from: number, to: number, random: number): Near | null {
    const l = this.points[kind];
    const n = l.length / 2;
    const start = Math.floor(random * n);
    for (let i = 0; i < n; i++) {
      const j = ((start + i) % n) * 2;
      const distance = Math.hypot(l[j]! - x, l[j + 1]! - z);
      if (distance >= from && distance <= to) return { x: l[j]!, z: l[j + 1]!, distance };
    }
    return null;
  }

  at(x: number, z: number): Place {
    let [houses, green, woods] = [0, 0, 0];
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const k = key(x + dx * CELL, z + dz * CELL);
        const w = dx || dz ? 0.09 : 0.28;
        houses += this.houses.get(k) ?? 0;
        green += w * (this.green.get(k) ?? 0);
        woods += w * (this.woods.has(k) ? 1 : 0);
      }
    }
    const d = (k: Kind): number => this.nearest(k, x, z).distance;
    const on = (kind: 'river' | 'pond'): boolean => this.lakes.some((l) => l.kind === kind && x > l.x0 && x < l.x1 && z > l.z0 && z < l.z1 && insideRing(x, z, l.ring));
    return {
      built: Math.min(1, houses / FULL), green: Math.min(1, green), forest: Math.min(1, woods),
      river: on('river') ? 0 : d('river'), pond: on('pond') ? 0 : d('pond'), road: d('road'), motorway: d('motorway'), tram: d('tram'), rail: d('rail'),
      church: d('church'), school: d('school'), playground: d('playground'),
    };
  }
}

const min = (l: readonly number[]): number => l.reduce((a, b) => Math.min(a, b), Infinity);
const max = (l: readonly number[]): number => l.reduce((a, b) => Math.max(a, b), -Infinity);
/** Longer side of the box around a ring, metres. */
function extent(ring: readonly number[]): number {
  const xs = ring.filter((_, i) => i % 2 === 0);
  const zs = ring.filter((_, i) => i % 2 === 1);
  return Math.max(max(xs) - min(xs), max(zs) - min(zs));
}
