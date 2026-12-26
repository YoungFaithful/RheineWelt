// What the region says about its breweries, windows and pub lanes (content/pubs/places.json), and where things stand
// before a front. Pure. `front` = the foot of the wall, from the left end to the right end as somebody sees it who stands
// before the house: everything else follows from this line.
import file from '@region/content/pubs/places.json';
import { businessName } from '../../../core/names';
import type { BoxCollision, GroundAt, ObjectCollision } from '../../../core/types';

export type Line = readonly [number, number, number, number];
export interface Named {
  /** Shown by the public build. */
  name: string;
  /** Shown only by a private build (src/core/names.ts). */
  nameReal: string;
}
export interface Look {
  /** Cloth of the awning, letters and the board under them. */
  awning: string;
  board: string;
  letters: string;
  /** Metres: how far the awning comes out, its height at the wall; height of the lettering's middle. */
  reach: number;
  high: number;
  sign: number;
  lanterns: number;
  /** Metres along the front to the middle of the name; default: the middle. */
  name?: number;
  /** Metres along the front to the middle of the door; colours of the ground floor and of its window frames. */
  door: number;
  wall: string;
  frame: string;
}
export interface Brewery extends Named {
  id: string;
  front: Line;
  look: Look;
  /** Standing tables: metres along the front, metres before it. The first is the player's. */
  tables: [number, number][];
  /** Long tables with benches, the same way. */
  benches: [number, number][];
  barrels: [number, number][];
  /** Metres before the front: where the waiters pass outside the tables, and between which the crowd stands beyond them. */
  aisle: number;
  crowd: [number, number];
  /** People before it on a full evening, at the highest quality. */
  guests: number;
  board: [number, number];
  /** The word on the chalk board, line by line. */
  chalk: string[];
}
export interface Hatch extends Named {
  id: string;
  front: Line;
  /** Metres along the front. */
  at: number;
  drink: string;
  drinkReal: string;
  letters: string;
  no: string[];
}
export interface Lane {
  id: string;
  line: number[];
  /** Metres between two chains of lights over the lane; 0 = none. */
  chains: number;
  /** Small pubs: metres along the line, side (1 = left of the way), number in `words`. */
  pubs: [number, 1 | -1, number][];
}
export interface PubPlaces {
  breweries: Brewery[];
  hatches: Hatch[];
  lanes: Lane[];
  /** What stands over the doors of the small pubs: words, no names. */
  words: string[];
  talk: Record<'greet' | 'serve' | 'next' | 'ignore' | 'koelsch' | 'chase' | 'grabbed' | 'lost' | 'guests', string[]>;
  /** `event`: the dated evening of the round; `start` = its board [x, z, heading]. */
  round: { event: string; start: [number, number, number]; seconds: number; prize: number; chalk: string[] };
}
export const PLACES = file as unknown as PubPlaces;

export const nameOf = (n: Named): string => businessName({ type: 'pub', invented: n.name, name: n.nameReal });
export const drinkOf = (h: Hatch): string => businessName({ type: 'pub', invented: h.drink, name: h.drinkReal });

export interface Frame {
  length: number;
  /** Along the front, and out of it. */
  dx: number;
  dz: number;
  nx: number;
  nz: number;
  /** Heading of somebody who stands with his back to the wall; the same number turns a model that faces −z. */
  heading: number;
  at(along: number, out: number): { x: number; z: number };
}
export function frameOf([ax, az, bx, bz]: Line): Frame {
  const length = Math.hypot(bx - ax, bz - az);
  const [dx, dz] = [(bx - ax) / length, (bz - az) / length];
  const [nx, nz] = [-dz, dx];
  return { length, dx, dz, nx, nz, heading: Math.atan2(-nx, -nz), at: (u, o) => ({ x: ax + dx * u + nx * o, z: az + dz * u + nz * o }) };
}

export const TABLE = { radius: 0.36, height: 1.08 };
export const BENCH = { half: 1.1, deep: 0.62, height: 0.76 };
export const BARREL = { radius: 0.3, height: 0.86 };

/** Middle of a house's place outside, and the radius that holds all of it. */
export function extentOf(b: Brewery): { x: number; z: number; r: number } {
  const f = frameOf(b.front);
  return { ...f.at(f.length / 2, 2), r: f.length / 2 + 6 };
}
export const tableId = (b: Brewery, i: number): string => `pub ${b.id} table ${i}`;

/** The standing tables fall when a car touches them (src/player/knock.ts); the player's own stands fast. */
export function thingsOf(b: Brewery, standAt: GroundAt): ObjectCollision[] {
  const f = frameOf(b.front);
  return b.tables.slice(1).map(([u, o], i) => {
    const p = f.at(u, o);
    return { id: tableId(b, i + 1), ...p, y: standAt(p.x, p.z) ?? 0, rotation: f.heading, shape: { kind: 'cylinder', ...TABLE }, knock: 'loose', mass: 18, light: true };
  });
}
export function solidsOf(b: Brewery, standAt: GroundAt): BoxCollision[] {
  const f = frameOf(b.front);
  const box = ([u, o]: readonly [number, number], hx: number, hz: number, height: number): BoxCollision => {
    const p = f.at(u, o);
    const y = standAt(p.x, p.z) ?? 0;
    return { ...p, y0: y - 0.4, y1: y + height, hx, hz, rotation: f.heading };
  };
  return [box(b.tables[0]!, 0.3, 0.3, TABLE.height), ...b.benches.map((t) => box(t, BENCH.half, BENCH.deep, BENCH.height)), ...b.barrels.map((t) => box(t, BARREL.radius, BARREL.radius, BARREL.height)), box(b.board, 0.32, 0.22, 1)];
}

/** A point so many metres along a line of points, with its direction. */
export function pointAt(line: readonly number[], s: number): { x: number; z: number; dx: number; dz: number } {
  for (let i = 0; ; i += 2) {
    const [ax, az, bx, bz] = [line[i]!, line[i + 1]!, line[i + 2]!, line[i + 3]!];
    const l = Math.hypot(bx - ax, bz - az);
    if (s > l && i + 5 < line.length) {
      s -= l;
      continue;
    }
    return { x: ax + ((bx - ax) * s) / l, z: az + ((bz - az) * s) / l, dx: (bx - ax) / l, dz: (bz - az) / l };
  }
}

/** Points at equal distances along a line, the first after half of one. */
export function alongLine(line: readonly number[], every: number): { x: number; z: number; dx: number; dz: number }[] {
  const out: { x: number; z: number; dx: number; dz: number }[] = [];
  let next = every / 2;
  let s = 0;
  for (let i = 0; i + 3 < line.length; i += 2) {
    const [ax, az, bx, bz] = [line[i]!, line[i + 1]!, line[i + 2]!, line[i + 3]!];
    const l = Math.hypot(bx - ax, bz - az);
    if (l < 0.01) continue;
    for (; next <= s + l; next += every) out.push({ x: ax + ((bx - ax) * (next - s)) / l, z: az + ((bz - az) * (next - s)) / l, dx: (bx - ax) / l, dz: (bz - az) / l });
    s += l;
  }
  return out;
}

/** What does not fit in the file; empty = all is well. */
export function problemsOf(p: PubPlaces): string[] {
  const out: string[] = [];
  const ids = new Set<string>();
  for (const b of [...p.breweries, ...p.hatches]) {
    if (ids.has(b.id)) out.push(`${b.id}: twice`);
    ids.add(b.id);
    if (!b.name || !b.nameReal || b.name === b.nameReal) out.push(`${b.id}: needs an invented name beside the real one`);
    if (frameOf(b.front).length < 3) out.push(`${b.id}: the front is too short`);
  }
  for (const b of p.breweries) {
    const { length } = frameOf(b.front);
    if (!b.tables.length) out.push(`${b.id}: no table to order at`);
    for (const [u, o] of [...b.tables, ...b.benches, ...b.barrels, b.board]) if (u < 0 || u > length || o < 0.3 || o > 8) out.push(`${b.id}: ${u}, ${o} does not lie before the front (${length.toFixed(1)} m)`);
  }
  for (const l of p.lanes) for (const [, side, word] of l.pubs) if (Math.abs(side) !== 1 || !p.words[word]) out.push(`${l.id}: side ${side}, word ${word}`);
  if (p.words.length > 8) out.push('words: the picture has room for eight');
  for (const [k, lines] of Object.entries(p.talk)) if (!lines.length) out.push(`talk.${k}: empty`);
  return out;
}
