// Where the parts of a Christmas market stand: read from places.json. Pure, no three.js.
import { compassToHeading } from '../../core/coords';
import type { BoxCollision, GroundAt, ObjectCollision } from '../../core/types';
import data from '@region/content/market/places.json';

/** What a hut sells: the sign over its counter, and which goods lie in it. */
export const KINDS = {
  gluehwein: { sign: 'Glühwein', goods: 'drink', awning: null },
  kakao: { sign: 'Kakao & Punsch', goods: 'drink', awning: null },
  bratwurst: { sign: 'Bratwurst', goods: 'food', awning: 'red' },
  reibekuchen: { sign: 'Reibekuchen', goods: 'food', awning: 'green' },
  crepes: { sign: 'Crêpes', goods: 'food', awning: 'red' },
  maronen: { sign: 'Heiße Maronen', goods: 'food', awning: 'green' },
  mandeln: { sign: 'Gebrannte Mandeln', goods: 'sweet', awning: 'red' },
  lebkuchen: { sign: 'Lebkuchen', goods: 'sweet', awning: null },
  honig: { sign: 'Honig & Met', goods: 'sweet', awning: null },
  holz: { sign: 'Holzspielzeug', goods: 'toys', awning: null },
  schmuck: { sign: 'Christbaumschmuck', goods: 'toys', awning: null },
  kerzen: { sign: 'Kerzen', goods: 'toys', awning: null },
  strick: { sign: 'Mützen & Schals', goods: 'toys', awning: null },
} as const;
export type Kind = keyof typeof KINDS;
/** Plain wood; brick red like the town hall; white. */
export type Style = 'wood' | 'red' | 'white';

export interface Hut {
  x: number;
  z: number;
  /** Compass degrees the counter looks at. */
  to: number;
  /** Width along the counter, metres. */
  w: number;
  kind: Kind;
}
export interface MarketPlace {
  id: string;
  name: string;
  style: Style;
  tree?: { x: number; z: number; h: number };
  carousel?: { x: number; z: number; r: number };
  huts: Hut[];
  /** Standing tables: x and z in turn. */
  tables: number[];
  /** Strings of lights between two of them: `h0` = first hut, `tree`. */
  strings: [string, string][];
}

/** Measures of every hut, metres: half its depth, eaves, ridge, how far the roof stands out in front and at the sides. */
export const HUT = { half: 1.1, eaves: 2.3, ridge: 3.15, front: 0.75, side: 0.22 };
export const TABLE = { radius: 0.36, height: 1.1 };

export const MARKETS = (data as unknown as { markets: MarketPlace[] }).markets;

/** First and last day of the season, "11-22"; from December into January it may pass the end of the year. */
export const SEASON = data.season as [string, string];
let today: string | null = null;
/** main.ts tells the day by the game's calendar ("2005-12-25"); null = no calendar: then they stand. */
export const setMarketDay = (day: string | null): void => void (today = day?.slice(5) ?? null);
/** Are the markets there? One place to ask. */
export const marketsOpen = (): boolean => {
  const [from, to] = SEASON;
  return today === null || (from <= to ? today >= from && today <= to : today >= from || today <= to);
};

export const tableId = (m: MarketPlace, i: number): string => `market ${m.id} table ${i}`;

/** Middle of a market and the distance of its farthest part from there. */
export function extent(m: MarketPlace): { x: number; z: number; r: number } {
  const at = parts(m);
  const [x, z] = [mid(at.map((p) => p.x)), mid(at.map((p) => p.z))];
  return { x, z, r: Math.max(...at.map((p) => Math.hypot(p.x - x, p.z - z))) };
}
const mid = (v: number[]): number => (Math.min(...v) + Math.max(...v)) / 2;

/** Every place something stands on; the market shows only when the ground is there under all of them. */
export function parts(m: MarketPlace): { x: number; z: number }[] {
  const out: { x: number; z: number }[] = [...m.huts, ...(m.tree ? [m.tree] : []), ...(m.carousel ? [m.carousel] : [])];
  for (let i = 0; i < m.tables.length; i += 2) out.push({ x: m.tables[i]!, z: m.tables[i + 1]! });
  return out;
}

/** What stands fast: huts, the foot of the tree, the carousel. */
export function solids(m: MarketPlace, standAt: GroundAt): BoxCollision[] {
  const box = (x: number, z: number, hx: number, hz: number, height: number, rotation: number): BoxCollision => {
    const y = standAt(x, z) ?? 0;
    return { x, z, y0: y - 0.5, y1: y + height, hx, hz, rotation };
  };
  const out = m.huts.map((h) => box(h.x, h.z, h.w / 2, HUT.half, HUT.eaves, compassToHeading(h.to)));
  // round things: two boxes, one turned by 45 degrees
  const round = (x: number, z: number, r: number, height: number): void => {
    for (const turn of [0, Math.PI / 4]) out.push(box(x, z, r * 0.9, r * 0.9, height, turn));
  };
  if (m.tree) round(m.tree.x, m.tree.z, 0.95, m.tree.h * 0.8);
  if (m.carousel) round(m.carousel.x, m.carousel.z, m.carousel.r, 3);
  return out;
}

/** The standing tables fall over when a car touches them (src/player/knock.ts). */
export function tables(m: MarketPlace, standAt: GroundAt): ObjectCollision[] {
  const out: ObjectCollision[] = [];
  for (let i = 0; i < m.tables.length; i += 2) {
    const [x, z] = [m.tables[i]!, m.tables[i + 1]!];
    out.push({ id: tableId(m, i / 2), x, y: standAt(x, z) ?? 0, z, rotation: i * 0.7, shape: { kind: 'cylinder', ...TABLE }, knock: 'loose', mass: 16, light: true });
  }
  return out;
}

/** No furniture of the street kit is put here. */
export function keepFree(): { ax: number; az: number; bx: number; bz: number; r: number }[] {
  return MARKETS.flatMap((m) => [
    ...m.huts.map((h) => ({ ax: h.x, az: h.z, bx: h.x, bz: h.z, r: h.w / 2 + 0.9 })),
    ...[m.tree, m.carousel].flatMap((p) => (p ? [{ ax: p.x, az: p.z, bx: p.x, bz: p.z, r: 3.4 }] : [])),
  ]);
}
