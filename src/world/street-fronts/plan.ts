// House fronts of one street, each designed by hand (switch `streetFronts`): where they stand and what they are made of,
// read from the region's content/street-fronts/. Pure, no three.js. A front runs from a to b, x along it, y above its
// pavement, z out into the street; the baked wall is at z = 0.
import type { Carve } from '../passages';
import file from '@region/content/street-fronts/fronts.json';
import { businessName } from '../../core/names';
import { Frame, type XZ } from '../boulevard/plan';
import type { LayerName } from '../boulevard/look';

export type Surface = readonly [LayerName, string];
/** What one kind of house looks like above its ground floor. Lengths in metres. */
export interface LookData {
  wall: Surface;
  /** Sills, bands, cornices. */
  trim: Surface;
  /** Window bars. */
  frame: string;
  /** Width of a window axis. */
  axis: number;
  /** Width of the window in its axis, 0..1; 1 = a ribbon from end to end, with a mullion at every axis; 0 = a blind wall. */
  open: number;
  /** Height of the window's foot above the floor, and of the wall above its head. */
  sill: number;
  head: number;
  /** How deep the glass lies behind the wall. */
  deep?: number;
  /** Panel below each window. */
  panel?: Surface;
  /** Uprights between the axes that stand out of the wall by `out`. */
  pier?: { out: number; width: number; face?: Surface };
  /** A string course at every floor, standing out so far. */
  band?: number;
  /** A ledge under every window. */
  ledge?: boolean;
  /** How far the cornice stands out; 0 = a plain coping. */
  cornice: number;
  /** A glass storey on top, set back, with a thin roof that stands out over the wall. */
  attic?: { high: number; back: number; roof: string };
}
export type BayKind = 'shop' | 'cafe' | 'glass' | 'door' | 'wall' | 'window' | 'portal' | 'gate';
export interface BayData {
  /** Its share of the front's width. */
  w: number;
  kind: BayKind;
  /** Invented name over it; `real` = the name on the real house, for private builds only. */
  name?: string;
  real?: string;
  /** Colour of the board behind the name, and of the letters. */
  board?: string;
  ink?: string;
  awning?: string;
  /** A glass canopy on steel arms over it. */
  canopy?: boolean;
}
export interface GroundData {
  /** Up to the storeys, with the row of windows over the shops. */
  high: number;
  /** Height of a row of windows over the shops, between the same posts. */
  upper?: number;
  wall: Surface;
  frame: string;
  bays: BayData[];
}
export type ThingKind = 'table' | 'tub' | 'planter' | 'bench' | 'rack' | 'bollard';
/** A thing on the pavement: what, metres from a, metres before the wall. */
export type ThingData = readonly [ThingKind, number, number];
/** Makes the rounded bay a tower all of glass: so far above the wall's top, over a dark porch with this lettering. */
export interface GlassTower {
  over: number;
  porch?: string;
}
export interface FrontData {
  id: string;
  /** For readers: the address. */
  house: string;
  a: XZ;
  b: XZ;
  /** Top of the wall above the pavement. */
  high: number;
  look: string;
  storeys: number;
  ground: GroundData;
  /** A rounded bay up the storeys, its middle so far from a, with its radius. */
  oriel?: { at: number; r: number; glass?: GlassTower };
  /** A glass roof that leans out over the top of the wall, on steel arms, so high. */
  screen?: number;
  /** Lettering high on the wall. */
  lettering?: { text: string; real?: string; y: number; size: number; ink: string; at?: number };
  /** Pointed gables over the cornice: so many, so high. */
  gables?: { n: number; high: number };
  things?: ThingData[];
}
export interface Front extends FrontData {
  frame: Frame;
  style: LookData;
}

/** A glass bridge over the street, from house to house. The bake has it as a wall down to the ground, with a narrow way through. */
export interface SkybridgeData {
  id: string;
  /** Its middle line, from one house to the other. */
  a: XZ;
  b: XZ;
  /** Half its depth, the height of its floor above the street, and its own height. */
  half: number;
  deck: number;
  high: number;
}

const data = file as unknown as { looks: Record<string, LookData>; fronts: FrontData[]; skybridges?: SkybridgeData[] };
export const FRONTS: readonly Front[] = data.fronts.map((f) => ({ ...f, frame: new Frame(f.a, f.b), style: data.looks[f.look]! }));

export const SKYBRIDGES = (data.skybridges ?? []).map((b) => ({ ...b, frame: new Frame(b.a, b.b) }));

/** What of the baked wall is cut away for them: drawn and solid, from below the street to above the roofs. */
export const skybridgeCarves = (): Carve[] => SKYBRIDGES.map((s) => s.frame.box(`street fronts ${s.id}`, 0.5, s.frame.long - 0.5, -s.half - 0.4, s.half + 0.4, 25, 140));

export const signOf = (b: { name?: string; real?: string }, type = 'clothes'): string | null => (b.name ? businessName({ type, invented: b.name, name: b.real }) : null);

/** Thickness of the new wall before the baked one. */
export const SKIN = 0.32;

/** About the height of the Kasernenstraße above the sea. */
const STREET = 36.5;

/** Is a fitting of the baked front (window, door, sign, balcony) behind one of these? */
export function covered(x: number, z: number, y = -Infinity): boolean {
  const bridge = SKYBRIDGES.some((s) => {
    const [dx, dz] = [x - s.a[0], z - s.a[1]];
    const t = dx * s.frame.u[0] + dz * s.frame.u[1];
    return t > 0.3 && t < s.frame.long - 0.3 && Math.abs(dx * s.frame.n[0] + dz * s.frame.n[1]) < s.half + 0.5;
  });
  // what stands higher than a front stays: a gable or a top storey of the baked house
  return bridge || FRONTS.some((f) => {
    if (y > STREET + f.high + (f.screen ?? 0)) return false;
    const [dx, dz] = [x - f.a[0], z - f.a[1]];
    const out = dx * f.frame.n[0] + dz * f.frame.n[1];
    if (out < -0.75 || out > 1.2) return false;
    const t = dx * f.frame.u[0] + dz * f.frame.u[1];
    return t > -0.2 && t < f.frame.long + 0.2;
  });
}

/** Does a house outline (x, z, x, z …) have a wall behind one of these? */
export function behindFront(ring: readonly number[]): boolean {
  return ring.some((x, i) => i % 2 === 0 && covered((x + ring[(i + 2) % ring.length]!) / 2, (ring[i + 1]! + ring[(i + 3) % ring.length]!) / 2));
}

/** Half sizes and height of what is solid of a thing. */
export const THING_SIZE: Record<ThingKind, readonly [number, number, number]> = { table: [0.35, 0.35, 0.74], tub: [0.32, 0.32, 1.4], planter: [1.6, 0.6, 0.55], bench: [0.9, 0.3, 0.85], rack: [0.9, 0.35, 0.8], bollard: [0.08, 0.08, 0.9] };

/** Bins and other chance furniture stay away from these walls. */
export function keepFree(): { ax: number; az: number; bx: number; bz: number; r: number }[] {
  return FRONTS.map(({ frame: f }) => {
    const [a, b] = [f.at(0, 1.2), f.at(f.long, 1.2)];
    return { ax: a.x, az: a.z, bx: b.x, bz: b.z, r: 1.2 };
  });
}
