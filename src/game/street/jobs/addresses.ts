// Where a job leads: a place at the kerb of a real street, found on the game's own road network. The street is
// real, the door is made up and never a house number: nobody's home is meant.
import type { Manifest, RoadPoint, WorldApi } from '../../../core/types';
import type { Goal } from './work';

export interface Address extends Goal {
  street: string;
  /** What a player reads: door and street. */
  label: string;
  /** Metres of road from the place before. */
  metres: number;
  /** The way a car stands there. */
  heading: number;
}

const DOORS = ['zweite Klingel von oben', 'Hinterhaus, laut klopfen', 'die Tür mit dem Kranz', 'Erdgeschoss links', 'dritter Stock, kein Aufzug', 'bei der grünen Laterne', 'neben den Mülltonnen', 'das Haus mit dem Gartenzwerg', 'Klingel kaputt, hupen', 'wo der Hund bellt'];
/** Streets with houses where a car may stop. */
const CLASSES = /^(residential|living_street|unclassified|tertiary|secondary)$/;
const RING = 5;

/** A fixed row of numbers 0..1 for a word: a place always has the same rounds, so that a best time means something. */
export function seeded(word: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < word.length; i++) h = Math.imul(h ^ word.charCodeAt(i), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** `manifest`: the squares that exist; without it the whole world has ground. */
export type Roads = Pick<WorldApi, 'bounds' | 'nearestRoad' | 'roadSpots' | 'route'> & { readonly manifest?: Pick<Manifest, 'tiles' | 'tileSize'> | null };

/** Metres between two looks at the ground along a way. */
const LOOK = 2;
const squares = new WeakMap<object, Set<string>>();
/** Is there ground at both points and all the way between them? A square that is not in the world's list has none. */
export function onGround({ manifest: m }: Roads, a: { x: number; z: number }, b: { x: number; z: number } = a): boolean {
  if (!m) return true;
  const square = (x: number, z: number): string => `${Math.floor(x / m.tileSize)}_${Math.floor(z / m.tileSize)}`;
  let has = squares.get(m);
  if (!has) squares.set(m, (has = new Set(m.tiles.map((t) => square(t.x0 + 1, t.z0 + 1)))));
  const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / LOOK) || 1;
  for (let i = 0; i <= n; i++) if (!has.has(square(a.x + ((b.x - a.x) * i) / n, a.z + ((b.z - a.z) * i) / n))) return false;
  return true;
}

/**
 * Where a place meets its street: the middle of its house may lie nearer to a yard behind than to the street it
 * is named after. A little off the middle of the road, on the side of the house.
 */
export function atStreet(world: Roads, place: { x: number; z: number; street?: string }, reach = 300): { x: number; z: number } {
  const spots = world.roadSpots(place.x, place.z, { for: 'car', maxDistance: reach });
  const r = spots.find((s) => s.name && s.name === place.street) ?? spots.find((s) => s.name && CLASSES.test(s.class));
  if (!r) return { x: place.x, z: place.z };
  const d = Math.hypot(place.x - r.x, place.z - r.z) || 1;
  const off = Math.min(1, d);
  return { x: r.x + ((place.x - r.x) / d) * off, z: r.z + ((place.z - r.z) / d) * off };
}

/** The place at the kerb on the right, the way one arrives from `from`; null when no road leads there. */
export function kerb(world: Roads, from: { x: number; z: number }, road: RoadPoint, label: string): Address | null {
  const { points } = world.route({ x: from.x, z: from.z }, { x: road.x, z: road.z }, { for: 'car' });
  const [last, before] = [points[points.length - 1], points[points.length - 2]];
  if (!last || !before || Math.hypot(last.x - road.x, last.z - road.z) > 12) return null;
  let metres = 0;
  for (let i = 0; i + 1 < points.length; i++) metres += Math.hypot(points[i + 1]!.x - points[i]!.x, points[i + 1]!.z - points[i]!.z);
  const len = Math.hypot(last.x - before.x, last.z - before.z) || 1;
  const [ux, uz] = [(last.x - before.x) / len, (last.z - before.z) / len];
  const out = Math.max(0.8, road.width / 2 - 1.5);
  return { x: last.x - uz * out, z: last.z + ux * out, heading: Math.atan2(-ux, -uz), radius: RING, street: road.name ?? label, label, metres };
}

/** An address `near` to `far` metres of road from `from`, or null when none was found. `taken`: streets the round has already. */
export function addressFrom(world: Roads, from: { x: number; z: number }, near: number, far: number, random: () => number, taken: readonly string[] = []): Address | null {
  const b = world.bounds;
  for (let tries = 0; tries < 40; tries++) {
    const bearing = random() * Math.PI * 2;
    const air = (near + (far - near) * random()) * 0.75; // roads go round corners
    const [tx, tz] = [from.x + Math.sin(bearing) * air, from.z + Math.cos(bearing) * air];
    const pick = Math.floor(random() * DOORS.length);
    if (tx < b.x0 + 60 || tx > b.x1 - 60 || tz < b.z0 + 60 || tz > b.z1 - 60) continue;
    const road = world.nearestRoad(tx, tz, { for: 'car', maxDistance: 100 });
    if (!road?.name || !CLASSES.test(road.class) || taken.includes(road.name)) continue;
    const at = kerb(world, from, road, `${road.name}, ${DOORS[pick]!}`);
    if (at && at.metres >= near && at.metres <= far * 1.25) return at;
  }
  return null;
}

/** A round of `n` addresses, each from the one before; shorter when the town gives no more, empty when it gives none. */
export function roundFrom(world: Roads, from: { x: number; z: number }, n: number, near: number, far: number, random: () => number): Address[] {
  const list: Address[] = [];
  while (list.length < n) {
    const next = addressFrom(world, list[list.length - 1] ?? from, near, far, random, list.map((a) => a.street));
    if (!next) break;
    list.push(next);
  }
  return list;
}
