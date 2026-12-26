// Where the parts of a Christmas market stand: read from places.json. Pure, no three.js.
import { compassToHeading } from '../../core/coords';
import type { BoxCollision, GroundAt, ObjectCollision } from '../../core/types';
import data from '@region/content/market/places.json';

/** What a hut sells: the sign over its counter if the place gives it no name, and which goods lie in it. */
export const KINDS = {
  gluehwein: { sign: 'Glühwein', goods: 'drink', awning: null },
  kakao: { sign: 'Kakao & Punsch', goods: 'drink', awning: null },
  bratwurst: { sign: 'Bratwurst', goods: 'food', awning: 'red' },
  reibekuchen: { sign: 'Reibekuchen', goods: 'food', awning: 'green' },
  champignons: { sign: 'Champignons', goods: 'food', awning: 'green' },
  crepes: { sign: 'Crêpes', goods: 'food', awning: 'red' },
  waffeln: { sign: 'Waffeln', goods: 'food', awning: 'red' },
  maronen: { sign: 'Heiße Maronen', goods: 'nuts', awning: 'green' },
  mandeln: { sign: 'Gebrannte Mandeln', goods: 'nuts', awning: 'red' },
  lebkuchen: { sign: 'Lebkuchen', goods: 'sweet', awning: null },
  stollen: { sign: 'Stollen & Printen', goods: 'sweet', awning: null },
  honig: { sign: 'Honig & Met', goods: 'honey', awning: null },
  holz: { sign: 'Holzspielzeug', goods: 'toys', awning: null },
  krippen: { sign: 'Krippenfiguren', goods: 'toys', awning: null },
  keramik: { sign: 'Töpferwaren', goods: 'pots', awning: null },
  glas: { sign: 'Glasbläser', goods: 'balls', awning: null },
  schmuck: { sign: 'Christbaumschmuck', goods: 'balls', awning: null },
  kerzen: { sign: 'Kerzen', goods: 'candles', awning: null },
  strick: { sign: 'Mützen & Schals', goods: 'knit', awning: null },
  leder: { sign: 'Lederwaren', goods: 'knit', awning: null },
} as const;
export type Kind = keyof typeof KINDS;
export type Goods = (typeof KINDS)[Kind]['goods'];
/**
 * wood = plain boards; red = brick red boards; white = white boards; timber = beams and plaster under a steep roof; house = the
 * fronts of old town houses with stepped gables; angel = white and gold pavilions; star = sky blue with stars.
 */
export type Style = 'wood' | 'red' | 'white' | 'timber' | 'house' | 'angel' | 'star';

export interface Hut {
  x: number;
  z: number;
  /** Compass degrees the counter looks at. */
  to: number;
  /** Width along the counter, metres. */
  w: number;
  kind: Kind;
  /** On the sign instead of what the kind says: an invented name. */
  name?: string;
  style?: Style;
}
export interface MarketPlace {
  id: string;
  name: string;
  /** For people: what this market is like in reality. Not used by the game. */
  about?: string;
  style: Style;
  /** Stone setts are laid here as long as the world has only plain ground: x and z from, x and z to. */
  paving?: [number, number, number, number];
  tree?: { x: number; z: number; h: number };
  /** A wooden pyramid with turning floors. */
  pyramid?: { x: number; z: number; h: number };
  carousel?: { x: number; z: number; r: number };
  /** The big wheel: `r` of the rim, `to` = compass degrees its axle points to. */
  wheel?: { x: number; z: number; r: number; to: number };
  huts: Hut[];
  /** Standing tables: x and z in turn. */
  tables: number[];
  /** Old gas lanterns: x, z. */
  lanterns?: [number, number][];
  /** The arch over the way in: its middle, compass degrees it looks at, metres between the pillars. */
  arch?: { x: number; z: number; to: number; w: number };
  /** House fronts lit warm from below: x and z from, x and z to (the square lies on the right hand going along), height of the row of bulbs, which is for pictures only. */
  fronts?: [number, number, number, number, number][];
  /** Free posts that carry strings of lights: x, z, height. */
  posts?: [number, number, number][];
  /** Strings of lights between two of them: `h0` = first hut, `p0` = first post, `tree`; `star` = with a large star in the middle. */
  strings: [string, string, 'star'?][];
  /** Where people stroll: x and z in turn, how wide, walkers per metre (0.7). */
  lanes?: { at: number[]; w: number; walkers?: number }[];
  /** Nobody stands here: x, z, radius. */
  keepClear?: [number, number, number][];
}

/** Measures of every hut, metres: half its depth, eaves, how far the roof stands out in front and at the sides. */
export const HUT = { half: 1.1, eaves: 2.3, front: 0.75, side: 0.22 };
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

/** The two feet of the arch. */
export function pillars(m: MarketPlace): { x: number; z: number }[] {
  if (!m.arch) return [];
  const a = compassToHeading(m.arch.to);
  return [-1, 1].map((k) => ({ x: m.arch!.x + (Math.cos(a) * k * m.arch!.w) / 2, z: m.arch!.z - (Math.sin(a) * k * m.arch!.w) / 2 }));
}

/** Every place something stands on; the market shows only when the ground is there under all of them. */
export function parts(m: MarketPlace): { x: number; z: number }[] {
  const out: { x: number; z: number }[] = [...m.huts, ...(m.tree ? [m.tree] : []), ...(m.carousel ? [m.carousel] : []), ...(m.pyramid ? [m.pyramid] : []), ...(m.wheel ? [m.wheel] : []), ...(m.posts ?? []).map(([x, z]) => ({ x, z })), ...(m.lanterns ?? []).map(([x, z]) => ({ x, z })), ...pillars(m)];
  for (let i = 0; i < m.tables.length; i += 2) out.push({ x: m.tables[i]!, z: m.tables[i + 1]! });
  return out;
}

/** Metres round one of the `parts` that is no hut in which nobody can stand. */
export function reachOf(m: MarketPlace, p: { x: number; z: number }): number {
  const at = (o?: { x: number; z: number }): boolean => o?.x === p.x && o.z === p.z;
  return at(m.tree) ? 1.5 : at(m.carousel) ? m.carousel!.r + 0.4 : at(m.pyramid) ? m.pyramid!.h * 0.2 + 0.5 : at(m.wheel) ? 5 : [...(m.posts ?? []), ...(m.lanterns ?? [])].some(([x, z]) => at({ x, z })) || pillars(m).some(at) ? 0.4 : TABLE.radius;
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
  if (m.pyramid) round(m.pyramid.x, m.pyramid.z, m.pyramid.h * 0.2, m.pyramid.h * 0.6);
  if (m.wheel) out.push(box(m.wheel.x, m.wheel.z, 2.2, m.wheel.r * 0.55, 2, compassToHeading(m.wheel.to)));
  for (const [x, z, h] of m.posts ?? []) out.push(box(x, z, 0.12, 0.12, h, 0));
  for (const [x, z] of m.lanterns ?? []) out.push(box(x, z, 0.12, 0.12, 3.8, 0));
  for (const { x, z } of pillars(m)) out.push(box(x, z, 0.3, 0.3, 3.4, 0));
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
    ...[m.tree, m.carousel, m.pyramid].flatMap((p) => (p ? [{ ax: p.x, az: p.z, bx: p.x, bz: p.z, r: 3.4 }] : [])),
  ]);
}
