// Which layers a house front gets: wall, ground floor, socle, cornice, windows, bands round them, shutters, door.
// Pure and decided by the house alone (its id, storeys, windows) and by the houses next to it that were decided before,
// in the order of their ids: the same street every time.

export interface Opening {
  part: string;
  x: number;
  y: number;
  z: number;
  /** outward */
  nx: number;
  nz: number;
  w: number;
  h: number;
}
export interface House {
  id: string;
  x: number;
  z: number;
  /** height of the ground at the walls, and of the eaves */
  ground: number;
  eaves: number;
  openings: Opening[];
}
export type Era = 'old' | 'fifties' | 'seventies';
type Rgb = readonly [number, number, number];
export interface Front {
  id: string;
  era: Era;
  wall: string;
  /** colour of the wall, sRGB */
  paint: Rgb;
  /** other wall on the ground floor, up to `baseTop` metres above the ground */
  base: string | null;
  baseTop: number;
  socle: string;
  socleTop: number;
  cornice: boolean;
  /** 0 to 1 */
  dirt: number;
  frame: Rgb;
  windows: string[];
  /** share of the windows that keep the drawn frame and room */
  plain: number;
  band: string | null;
  shutters: Rgb | null;
  door: string[];
  doorBand: string | null;
  seed: number;
}

/** A number from 0 to 1 that belongs to a text for good. */
export function dice(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const PAINT = {
  ochre: [0.79, 0.72, 0.56], salmon: [0.79, 0.65, 0.57], greygreen: [0.69, 0.71, 0.65], bluegrey: [0.65, 0.69, 0.72], terracotta: [0.64, 0.47, 0.4],
  cream: [0.87, 0.82, 0.7], white: [0.86, 0.85, 0.81], grey: [0.63, 0.63, 0.61], sand: [0.76, 0.68, 0.57], moss: [0.6, 0.62, 0.5],
  brick: [0.54, 0.4, 0.35], darkClinker: [0.38, 0.32, 0.31], buff: [0.74, 0.67, 0.54], violet: [0.36, 0.3, 0.32], tiles: [0.77, 0.69, 0.58], washed: [0.66, 0.65, 0.62],
} as const satisfies Record<string, Rgb>;
type Look = { wall: string; paint: keyof typeof PAINT; base?: string; socle: string; cornice?: boolean };

const LOOKS: Record<Era, Look[]> = {
  old: [
    { wall: 'plaster', paint: 'ochre', socle: 'socle_basalt', cornice: true }, { wall: 'plaster_worn', paint: 'greygreen', socle: 'socle_sandstone', cornice: true },
    { wall: 'plaster', paint: 'salmon', socle: 'socle_plaster', cornice: true }, { wall: 'plaster', paint: 'bluegrey', socle: 'socle_basalt', cornice: true },
    { wall: 'plaster', paint: 'cream', base: 'ashlar', socle: 'socle_sandstone', cornice: true }, { wall: 'brick', paint: 'brick', socle: 'socle_basalt', cornice: true },
    { wall: 'plaster_worn', paint: 'terracotta', socle: 'socle_basalt', cornice: true },
  ],
  fifties: [
    { wall: 'roughcast', paint: 'white', base: 'clinker_dark', socle: 'socle_basalt' }, { wall: 'clinker_buff', paint: 'buff', socle: 'socle_clinker' },
    { wall: 'plaster_worn', paint: 'greygreen', socle: 'socle_clinker' }, { wall: 'clinker_dark', paint: 'darkClinker', socle: 'socle_basalt' },
    { wall: 'roughcast', paint: 'ochre', socle: 'socle_plaster' }, { wall: 'brick', paint: 'brick', socle: 'socle_plaster' },
    { wall: 'plaster', paint: 'salmon', socle: 'socle_clinker' }, { wall: 'plaster', paint: 'bluegrey', socle: 'socle_plaster' },
    { wall: 'roughcast', paint: 'cream', base: 'clinker_buff', socle: 'socle_clinker' }, { wall: 'plaster_worn', paint: 'sand', socle: 'socle_basalt' },
  ],
  seventies: [
    { wall: 'small_tiles', paint: 'tiles', socle: 'socle_tiles' }, { wall: 'clinker_violet', paint: 'violet', socle: 'socle_plaster' },
    { wall: 'roughcast', paint: 'white', base: 'clinker_violet', socle: 'socle_tiles' }, { wall: 'washed_concrete', paint: 'washed', socle: 'socle_tiles' },
    { wall: 'plaster', paint: 'cream', base: 'small_tiles', socle: 'socle_tiles' }, { wall: 'roughcast', paint: 'moss', socle: 'socle_plaster' },
    { wall: 'clinker_buff', paint: 'buff', socle: 'socle_tiles' }, { wall: 'plaster', paint: 'terracotta', socle: 'socle_plaster' }, { wall: 'roughcast', paint: 'sand', base: 'brick', socle: 'socle_clinker' },
  ],
};
const WHITE: Rgb = [0.9, 0.9, 0.88];
const BROWN: Rgb = [0.27, 0.19, 0.15];
const WINDOWS: Record<Era, { windows: string[]; frame: Rgb; plain: number }[]> = {
  old: [{ windows: ['w_transom', 'w_half_shade', 'w_drapes'], frame: WHITE, plain: 0.1 }, { windows: ['w_bars', 'w_drapes'], frame: WHITE, plain: 0.1 }],
  fifties: [
    { windows: ['w_plants', 'w_wide_net', 'w_kitchen', 'w_pvc'], frame: WHITE, plain: 0.3 }, { windows: ['w_bars', 'w_drapes', 'w_wide_net', 'w_kitchen'], frame: WHITE, plain: 0.15 },
    { windows: ['w_pvc', 'w_plants', 'w_frosted', 'w_shutter_white'], frame: WHITE, plain: 0.35 },
  ],
  seventies: [{ windows: ['w_brown', 'w_blinds', 'w_shutter_dark'], frame: BROWN, plain: 0.3 }, { windows: ['w_pvc', 'w_wide_net', 'w_plants'], frame: WHITE, plain: 0.35 }],
};
const SHUTTERS: Rgb[] = [[1, 1, 1], [1.5, 0.85, 0.75], [1.35, 1.2, 1.5], [2.1, 1.7, 1.75]];

const isWindow = (o: Opening): boolean => /^(win|strip)/.test(o.part);
/** Not a cellar light or a hatch. */
export const isRoomWindow = (o: Opening): boolean => isWindow(o) && o.w * o.h > 0.9;

export function eraOf(h: House): Era {
  const w = h.openings.filter(isRoomWindow);
  if (!w.length) return 'fifties';
  const tall = w.filter((o) => o.h / o.w >= 1.15).length / w.length;
  const wide = w.filter((o) => o.w >= 1.9).length / w.length;
  return tall > 0.55 && (h.openings.some((o) => o.part === 'surround' || o.part === 'door4') || dice(`${h.id}old`) < 0.5) ? 'old' : wide > 0.4 ? 'seventies' : 'fifties';
}

/** Heights of the sills of the storeys, from below: rows of windows at one height, not the odd ones of a staircase. */
export function storeysOf(h: House): number[] {
  const rows: { y: number; n: number }[] = [];
  for (const o of h.openings.filter(isRoomWindow).sort((a, b) => a.y - b.y)) {
    const last = rows.at(-1);
    if (last && o.y - last.y < 0.4) last.n++;
    else rows.push({ y: o.y, n: 1 });
  }
  const most = Math.max(0, ...rows.map((r) => r.n));
  return rows.filter((r) => r.n >= most * 0.4).reduce<number[]>((out, r) => (out.length && r.y - out.at(-1)! < 2.3 ? out : [...out, r.y]), []);
}

const near = (a: Rgb, b: Rgb): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

export function planFronts(houses: readonly House[]): Map<string, Front> {
  const all = [...houses].sort((a, b) => (a.id < b.id ? -1 : 1));
  const plans = new Map<string, Front>();
  // three rounds: in the first a house sees only those before it, in the others all round it
  for (let i = 0; i < 3; i++) for (const h of all) plans.set(h.id, planFront(h, all.filter((o) => o !== h && plans.has(o.id)).map((o) => ({ f: plans.get(o.id)!, close: Math.max(0, 1 - Math.hypot(o.x - h.x, o.z - h.z) / 55) ** 2 * 3 })).filter((o) => o.close > 0)));
  return plans;
}

function planFront(h: House, beside: readonly { f: Front; close: number }[]): Front {
  const era = eraOf(h);
  const choose = <T>(list: readonly T[], what: string, cost: (t: T, other: Front) => number): T =>
    list.map((t, i) => ({ t, p: dice(`${h.id}${what}${i}`) + beside.reduce((s, d) => s + d.close * cost(t, d.f), 0) })).sort((a, b) => a.p - b.p)[0]!.t;
  const look = choose(LOOKS[era], 'look', (l, o) => (l.wall === o.wall ? 1.5 : 0) + (l.base && l.base === o.base ? 1.5 : 0) + (l.base === o.wall || o.base === l.wall ? 0.8 : 0) + Math.max(0, 0.35 - near(PAINT[l.paint], o.paint)) * 7 + (l.socle === o.socle ? 0.3 : 0));
  const glass = choose(WINDOWS[era], 'windows', (g, o) => (g.windows[0] === o.windows[0] ? 1 : 0));
  const masonry = /brick|clinker/.test(look.wall);
  const bands = era === 'old' ? (masonry ? ['c_brick_arch'] : ['c_pediment', 'c_crown', 'c_keystone']) : masonry ? ['c_plain', 'c_brick_arch', null] : era === 'fifties' ? ['c_plain', 'c_keystone', null] : [null, 'c_plain'];
  const band = choose(bands, 'band', (b, o) => (b === o.band ? 0.7 : 0));
  const low = Math.min(...h.openings.filter(isRoomWindow).map((o) => o.y - h.ground), 1.2);
  const second = storeysOf(h)[1];
  const baseTop = second === undefined ? 0 : second - h.ground - 0.42;
  const old = era === 'old';
  const j = 0.96 + 0.07 * dice(`${h.id}tone`);
  return {
    id: h.id, era, wall: look.wall, paint: PAINT[look.paint].map((v) => Math.min(0.89, v * j)) as unknown as Rgb,
    base: look.base && baseTop > 2.2 && baseTop < 5 ? look.base : null, baseTop,
    // a socle ends below the lowest sill
    socle: look.socle, socleTop: Math.min(0.45 + 0.35 * dice(`${h.id}socle`), Math.max(0.25, low - 0.12)),
    cornice: !!look.cornice || (!masonry && dice(`${h.id}cornice`) < 0.25), dirt: 0.25 + 0.7 * dice(`${h.id}dirt`),
    frame: glass.frame, windows: glass.windows, plain: glass.plain, band,
    shutters: era !== 'seventies' && band !== 'c_pediment' && band !== 'c_crown' && dice(`${h.id}shutters`) < 0.55 ? choose(SHUTTERS, 'green', (s, o) => (s === o.shutters ? 1 : 0)) : null,
    door: old ? ['d_green', 'd_oak'] : era === 'fifties' ? ['d_grid', 'd_round', 'd_alu'] : ['d_alu', 'd_modern'],
    doorBand: old ? 'c_door_stucco' : masonry ? 'c_door_brick' : null, seed: dice(h.id),
  };
}
