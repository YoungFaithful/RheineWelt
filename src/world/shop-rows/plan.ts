// Shop fronts by rule along a street (switch `shopRows`, docs/dev/shop-rows.md): which wall holds which shops, read from the
// region's content/shop-rows/, written there by the region's tools/shop-rows/. Only the ground floor is new; the baked house
// above stays. Pure, no three.js. A row runs along the wall from a to b, x along it, y above its pavement, z out into the street.
import file from '@region/content/shop-rows/rows.json';
import type { BoxCollision } from '../../core/types';
import { businessName } from '../../core/names';
import { Frame, type XZ } from '../boulevard/plan';
import { spots } from '../lines';
import type { LayerName } from '../boulevard/look';

export type LookName = 'ramen' | 'izakaya' | 'sushi' | 'cafe' | 'sweets' | 'market' | 'books' | 'tea' | 'travel' | 'salon' | 'pharmacy' | 'shop' | 'kiosk' | 'bar' | 'hotel' | 'glass' | 'door' | 'wall';
export interface UnitData {
  /** Width in metres. */
  w: number;
  look: LookName;
  /** Of the map; stays for good. */
  id?: string;
  /** Kind in the map: what is shown where there is no invented name. */
  type?: string;
  invented?: string;
  /** Name in the map, for private builds only. */
  real?: string;
  /** Generic Japanese words for lantern, curtain and banner. */
  sign?: string;
}
export interface RowData {
  id: string;
  house: string;
  a: XZ;
  b: XZ;
  /** Height of the pavement. */
  ground: number;
  /** Top of the ground floor above it. */
  high: number;
  /** A flat concrete roof over the pavement, with the names standing on its edge. */
  canopy: boolean;
  stone: readonly [LayerName, string];
  units: UnitData[];
}
export interface Unit extends UnitData {
  /** From … to along the row. */
  x0: number;
  x1: number;
  name: string | null;
  /** The same for good, 0 … 9972. */
  seed: number;
}
export interface Row extends Omit<RowData, 'units'> {
  frame: Frame;
  units: Unit[];
}

export const seedOf = (id: string): number => [...id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 9973, 7);
/** Those without a name of their own. */
const NAMELESS = new Set<LookName>(['glass', 'door', 'wall']);

const data = file as unknown as { rows: RowData[] };
export const ROWS: readonly Row[] = data.rows.map((r) => {
  const frame = new Frame(r.a, r.b);
  const sum = r.units.reduce((n, u) => n + u.w, 0);
  let at = 0;
  return {
    ...r, frame,
    units: r.units.map((u, i) => {
      const x0 = at;
      at += (u.w / sum) * frame.long;
      return { ...u, x0, x1: at, seed: seedOf(u.id ?? `${r.id}/${i}`), name: NAMELESS.has(u.look) ? null : businessName({ id: u.id, type: u.type ?? 'shop', invented: u.invented, name: u.real }) };
    }),
  };
});

/** How far the new front stands before the baked wall. */
export const SKIN = 0.5;
/** The canopy's edge. */
export const ROOF = 1.75;

// ---- what stands on the pavement
export type ThingKind = 'board' | 'banner' | 'crates' | 'lamp' | 'pot' | 'table' | 'rack';
export interface Thing {
  kind: ThingKind;
  /** Metres along the row and out of the wall. */
  x: number;
  out: number;
  unit: Unit;
  n: number;
}
/** Half sizes and height of what is solid of it. */
export const THING_SIZE: Record<ThingKind, readonly [number, number, number]> = { board: [0.32, 0.28, 1.05], banner: [0.2, 0.2, 2.3], crates: [0.75, 0.32, 0.8], lamp: [0.17, 0.17, 1.25], pot: [0.22, 0.22, 1.2], table: [0.35, 0.35, 0.74], rack: [0.6, 0.28, 1.1] };
const FURNITURE: Partial<Record<LookName, readonly ThingKind[]>> = {
  ramen: ['board', 'banner'], izakaya: ['lamp', 'board'], sushi: ['board', 'pot'], cafe: ['table', 'board', 'table'], sweets: ['board', 'banner'], market: ['crates', 'banner', 'crates'], books: ['rack'], tea: ['pot'], kiosk: ['rack', 'board'], bar: ['lamp'], hotel: ['pot', 'pot'], travel: ['board'],
};
/** Where the door of a unit is, from the row's start: left or right in its front. */
export const doorOf = (u: Unit): number => (u.x1 - u.x0 < 3 ? (u.x0 + u.x1) / 2 : u.look === 'hotel' || u.look === 'market' ? (u.x0 + u.x1) / 2 : u.seed % 2 ? u.x1 - 1.15 : u.x0 + 1.15);

/** All that stands before a row. Doors stay free. */
export function thingsOf(row: Row): Thing[] {
  return row.units.flatMap((unit) => {
    const kinds = FURNITURE[unit.look] ?? [];
    const wide = unit.x1 - unit.x0;
    const door = doorOf(unit);
    const out: Thing[] = [];
    kinds.forEach((kind, n) => {
      if (kind === 'banner' && !unit.sign) return;
      const x = unit.x0 + (wide * (n + 0.5)) / kinds.length;
      const half = THING_SIZE[kind][0] + 0.55;
      // out of the way of the door, to the side with more room
      const free = Math.abs(x - door) >= half + 0.2 ? x : door - unit.x0 > unit.x1 - door ? door - half - 0.2 : door + half + 0.2;
      if (free < unit.x0 + 0.3 || free > unit.x1 - 0.3) return;
      if (out.some((o) => Math.abs(o.x - free) < THING_SIZE[o.kind][0] + THING_SIZE[kind][0] + 0.1)) return;
      out.push({ kind, x: free, out: SKIN + (kind === 'crates' || kind === 'rack' ? 0.4 : kind === 'table' ? 1.25 : 0.75), unit, n: unit.seed + n });
    });
    return out;
  });
}

const FACING = (f: Frame): number => Math.atan2(-f.u[1], f.u[0]);
/** What is solid of a row: the new front, and what stands before it. `ground` = height of the pavement there. */
export function solidsOf(row: Row, things: readonly Thing[], ground: (x: number, z: number) => number): BoxCollision[] {
  const { frame } = row;
  const rotation = FACING(frame);
  const mid = frame.at(frame.long / 2, SKIN / 2);
  const base = ground(mid.x, mid.z);
  const box = (p: { x: number; z: number }, y0: number, [hx, hz, h]: readonly [number, number, number]): BoxCollision => ({ x: p.x, z: p.z, y0, y1: y0 + h, hx, hz, rotation });
  return [box(mid, base - 0.5, [frame.long / 2, SKIN / 2, row.high]), ...things.map((t) => {
    const p = frame.at(t.x, t.out);
    return box(p, ground(p.x, p.z), THING_SIZE[t.kind]);
  })];
}

/** Where any of them can be: a tile asks for each of its thousands of fittings, and nearly all are elsewhere. */
const near = spots(ROWS.map(({ frame: f }) => ({ points: [f.at(0), f.at(f.long)], more: 2 })));

/** Is a fitting of the baked front (window, door, sign, awning) behind one of these? What stands on the first floor stays. */
export function covered(x: number, z: number, y: number): boolean {
  if (!near(x, z)) return false;
  return ROWS.some((r) => {
    if (y > r.ground + r.high - 0.05) return false;
    const [dx, dz] = [x - r.a[0], z - r.a[1]];
    const out = dx * r.frame.n[0] + dz * r.frame.n[1];
    if (out < -0.6 || out > 1.4) return false;
    const t = dx * r.frame.u[0] + dz * r.frame.u[1];
    return t > -0.1 && t < r.frame.long + 0.1;
  });
}

const HOUSES = new Set(ROWS.map((r) => r.house));
/** A house with shops stands on the pavement: no garden before it. */
export const isShopHouse = (id: string | undefined): boolean => id !== undefined && HOUSES.has(id);

/** Is there a row in this square of the world? */
export const inSquare = (x0: number, z0: number, size: number): boolean => ROWS.some(({ frame: f }) => [f.at(0), f.at(f.long / 2), f.at(f.long)].some((p) => p.x >= x0 && p.x < x0 + size && p.z >= z0 && p.z < z0 + size));

/** Bins, bicycles and other chance furniture stay away from doors and windows. */
export function keepFree(): { ax: number; az: number; bx: number; bz: number; r: number }[] {
  return ROWS.map(({ frame: f }) => {
    const [a, b] = [f.at(0, 1.3), f.at(f.long, 1.3)];
    return { ax: a.x, az: a.z, bx: b.x, bz: b.z, r: 1.3 };
  });
}
