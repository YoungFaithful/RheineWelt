// What a house front gets, by rule: decided by the house alone (its id, its windows, its storeys, its wall) and by the
// neighbours that were decided before it, in the order of their ids. Pure: the same street every time.

export type Rgb = readonly [number, number, number];
/** old = tall windows of around 1900; prewar = small upright windows, bars, shutters; postwar = the broad windows since. */
export type Era = 'old' | 'prewar' | 'postwar';

export interface Facts {
  id: string;
  x: number;
  z: number;
  /** render, brick, clinker or concrete */
  wall: string;
  /** colour of the wall in the baked world, sRGB */
  paint: Rgb;
  era: Era;
  storeys: number;
  /** the baked house has painted bands round its windows, or shutters */
  bands: boolean;
  shutters: boolean;
}

export interface Look {
  /** colour of the wall, sRGB; the baked one unless a neighbour has nearly the same */
  paint: Rgb;
  socle: Rgb;
  /** painted band round the windows, and its width in metres */
  band: Rgb | null;
  bandWidth: number;
  sill: Rgb;
  /** box of the roller blind at the head of the opening */
  blindBox: Rgb | null;
  shutters: Rgb | null;
  /** panels between the windows of two storeys */
  panels: Rgb | null;
  eaves: Rgb;
  storeyBand: boolean;
  quoins: boolean;
  /** columns of balconies on a wall that had no windows */
  balconies: 'balcony_rail' | 'balcony_panel' | 'balcony_solid' | null;
  canopy: Rgb;
}

/** A number from 0 to 1 that belongs to a text for good. */
export function dice(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
export const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const linear = (c: Rgb): Rgb => c.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as unknown as Rgb;
export const srgb = (c: Rgb): Rgb => c.map((v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)) as unknown as Rgb;
const apart = (a: Rgb, b: Rgb): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const light = (c: Rgb): number => c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;

/** Plaster as it stands in the streets of the Rhineland: off-white, sand, grey, pale yellow, a little green and rose. */
const PLASTER: readonly Rgb[] = [
  [0.9, 0.89, 0.85], [0.86, 0.83, 0.75], [0.8, 0.74, 0.62], [0.75, 0.74, 0.71], [0.88, 0.81, 0.62], [0.83, 0.75, 0.55],
  [0.63, 0.63, 0.61], [0.79, 0.68, 0.59], [0.72, 0.74, 0.66], [0.7, 0.63, 0.53], [0.68, 0.71, 0.73], [0.84, 0.76, 0.7],
];
const BRICK: readonly Rgb[] = [[0.56, 0.37, 0.3], [0.5, 0.32, 0.26], [0.61, 0.44, 0.35], [0.47, 0.35, 0.3], [0.66, 0.53, 0.41]];
const WHITE: Rgb = [0.92, 0.91, 0.88];
const SOCLES: readonly Rgb[] = [[0.42, 0.41, 0.4], [0.34, 0.33, 0.33], [0.5, 0.47, 0.42], [0.4, 0.29, 0.25], [0.56, 0.54, 0.5]];
const STONES: readonly Rgb[] = [[0.62, 0.61, 0.58], [0.7, 0.68, 0.63], [0.36, 0.36, 0.37], [0.55, 0.56, 0.57]];
const SHUTTERS: readonly Rgb[] = [[0.2, 0.32, 0.25], [0.36, 0.25, 0.18], [0.3, 0.36, 0.42], [0.8, 0.79, 0.75], [0.42, 0.2, 0.17]];
const PANELS: readonly Rgb[] = [[0.52, 0.56, 0.58], [0.62, 0.49, 0.36], [0.5, 0.56, 0.48], [0.45, 0.44, 0.43], [0.72, 0.63, 0.45]];
/** Metres within which two houses are seen together, and how much their colours must differ. */
const SEEN = 34;
const DIFFER = 0.09;

export function looksOf(houses: readonly Facts[]): Map<string, Look> {
  const out = new Map<string, Look>();
  const done: { f: Facts; look: Look }[] = [];
  for (const f of [...houses].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    const roll = (what: string): number => dice(`${f.id}${what}`);
    const pick = (list: readonly Rgb[], what: string): Rgb => list[Math.floor(roll(what) * list.length)]!;
    const near = done.filter((o) => Math.hypot(o.f.x - f.x, o.f.z - f.z) < SEEN);
    const plaster = f.wall === 'render' || f.wall === 'concrete';
    const clash = (c: Rgb): number => near.filter((o) => apart(o.look.paint, c) < DIFFER).length;
    let paint = f.paint;
    if (clash(paint)) {
      // the colour of the list that is closest to the real one and still tells the house from its neighbours
      const list = (plaster ? PLASTER : BRICK).map((c, i) => ({ c: mix(c, f.paint, 0.2), i }));
      const cost = ({ c, i }: { c: Rgb; i: number }): number => clash(c) * 0.6 + apart(c, f.paint) + roll(`p${i}`) * 0.18;
      paint = list.sort((a, b) => cost(a) - cost(b))[0]!.c;
    }
    const pale = light(paint) > 0.76;
    const postwar = f.era === 'postwar';
    const block = postwar && f.storeys > 2;
    const band = plaster && !f.bands && !f.shutters && roll('band') < (postwar ? 0.42 : 0.7);
    const bandColour = pale ? mix(paint, roll('bc') < 0.5 ? [0.55, 0.53, 0.5] : [0.7, 0.62, 0.48], 0.5) : mix(paint, WHITE, 0.72);
    const panels = block && plaster && !band && roll('panel') < 0.55;
    const shutters = plaster && !f.shutters && !f.bands && !band && f.storeys <= 3 && !block && roll('shut') < 0.4;
    out.set(f.id, {
      paint,
      socle: plaster ? mix(pick(SOCLES, 'socle'), paint, 0.2) : mix(paint, [0.22, 0.2, 0.19], 0.5),
      band: band ? bandColour : null,
      bandWidth: postwar ? 0.09 : 0.14,
      sill: plaster ? pick(STONES, 'sill') : mix(paint, [0.3, 0.24, 0.21], 0.45),
      blindBox: postwar && roll('blind') < 0.6 ? (roll('bb') < 0.7 ? [0.84, 0.84, 0.82] : [0.5, 0.49, 0.47]) : null,
      shutters: shutters ? pick(SHUTTERS, 'sc') : null,
      panels: panels ? mix(pick(PANELS, 'pc'), paint, 0.25) : null,
      eaves: plaster ? mix(paint, WHITE, pale ? 0.3 : 0.6) : mix(paint, [0.3, 0.24, 0.21], 0.3),
      storeyBand: postwar ? roll('storey') < 0.15 : !f.bands && roll('storey') < 0.55,
      quoins: f.era === 'old' && plaster && roll('quoin') < 0.35,
      balconies: block ? (['balcony_rail', 'balcony_panel', 'balcony_solid', null] as const)[Math.floor(roll('balcony') * 4)]! : null,
      canopy: pick([[0.24, 0.25, 0.26], [0.3, 0.2, 0.17], [0.62, 0.62, 0.6]], 'canopy'),
    });
    done.push({ f, look: out.get(f.id)! });
  }
  return out;
}
