// What stands where along the river wall: openings, recesses, tables, parasols, lamps. Pure, so that what is seen, what
// is solid and who sits where agree.
import type { Bank } from './bank';
import { FLIGHT } from './bank';

/** An opening or a recess in the wall, by its middle. */
export interface Hole {
  s: number;
  w: number;
  /** Lower and upper edge above the quay; an arch springs `rise` below the upper one. */
  y0: number;
  y1: number;
  rise: number;
  kind: 'room' | 'recess' | 'door';
  bar: number;
}

export const ARCH = { w: 2.7, top: 2.32, rise: 0.62 };

export function holes(b: Bank): Hole[] {
  const out: Hole[] = [];
  if (b.data.steps) return out;
  b.data.bars.forEach((bar, i) => {
    const n = Math.round((bar.to - bar.from) / 3.7);
    for (let k = 0; k < n; k++) out.push({ s: bar.from + ((k + 0.5) * (bar.to - bar.from)) / n, w: ARCH.w, y0: 0, y1: ARCH.top, rise: ARCH.rise, kind: 'room', bar: i });
  });
  // the bare wall: groups of three recesses, now and then a door
  const free = (s: number, half: number): boolean =>
    s - half > 0.5 && s + half < b.length - 0.5 && !b.data.bars.some((q) => s + half > q.from - 0.6 && s - half < q.to + 0.6) && (!b.data.clock || Math.abs(s - b.data.clock.at) > half + 3.2) &&
    !b.data.flights.some((f) => Math.abs(s - (f.top + f.to * 3)) < 4.4 + half);
  for (let s = 3, k = 0; s < b.length; s += 5.2, k++) {
    if (!free(s, 1.6)) continue;
    if (k % 4 === 3) out.push({ s, w: 1.2, y0: 0, y1: 2.15, rise: 0, kind: 'door', bar: -1 });
    else for (const e of [-1, 0, 1]) out.push({ s: s + e * 1.02, w: 0.74, y0: 0.42, y1: 2.12, rise: 0, kind: 'recess', bar: -1 });
  }
  return out.sort((a, c) => a.s - c.s);
}

export interface Item {
  kind: 'high' | 'table' | 'bistro' | 'parasol' | 'closed' | 'tall' | 'post' | 'palm' | 'heater' | 'planter' | 'board' | 'flag' | 'bollard' | 'lamp' | 'bench' | 'lantern';
  s: number;
  d: number;
  /** Turn against the wall's direction, radians. */
  turn: number;
  bar: number;
  /** A number of its own for colours and small differences. */
  n: number;
}

/** Somebody could sit here; `face` = the direction they look, by the wall: 0 = along s, π/2 = towards the river. */
export interface Seat {
  s: number;
  d: number;
  y: number;
  face: number;
  bar: number;
}

/** Distances from the wall: the roof strip, the parasols, the row of high tables at the walkway. */
export const ROOF = { d: 5.6, y: 2.75 };

export function items(b: Bank): { items: Item[]; seats: Seat[] } {
  const items: Item[] = [];
  const seats: Seat[] = [];
  let n = 0;
  const put = (kind: Item['kind'], s: number, d: number, bar = -1, turn = 0): void => void items.push({ kind, s, d, turn, bar, n: n++ });
  b.data.bars.forEach((bar, i) => {
    const long = bar.to - bar.from;
    const posts = Math.round(long / 5.4);
    for (let k = 0; k <= posts; k++) put('post', bar.from + 0.2 + ((long - 0.4) * k) / posts, ROOF.d, i);
    // under the awning: small tables with chairs, or long tables with benches
    const rows = Math.floor((long - 2) / 2.5);
    for (let k = 0; k < rows; k++) {
      const s = bar.from + 1.9 + k * ((long - 3.8) / Math.max(1, rows - 1));
      if (k % 4 === 2) continue; // the way in
      for (const d of [3.4, 7.1]) {
        if (i % 2 === 0) {
          put('bistro', s, d, i, (k * 1.3 + d) % 0.7);
          for (const [e, f] of [[0.62, 0], [-0.62, 0], [0, 0.62], [0, -0.62]] as const) if ((k + (e > 0 ? 1 : 0) + (f > 0 ? 2 : 0)) % 4 !== 3) seats.push({ s: s + e, d: d + f, y: 0.45, face: Math.atan2(-f, -e), bar: i });
        } else {
          put('table', s, d, i);
          for (const e of [-0.68, 0.68]) for (const f of [-0.6, 0, 0.6]) if ((k + Math.round(f * 2) + (e > 0 ? 1 : 0)) % 5 !== 1) seats.push({ s: s + e, d: d + f, y: 0.46, face: e > 0 ? Math.PI : 0, bar: i });
        }
      }
      if (k % 4 === 0) put('heater', s + 1.25, 6.4, i);
    }
    // high tables with portholes along the walkway
    const high = Math.floor(long / 2.9);
    for (let k = 0; k < high; k++) {
      const s = bar.from + 1.6 + (k * (long - 3.2)) / (high - 1);
      put('high', s, 9.5, i);
      for (const e of [-0.78, 0.78]) for (const f of [-0.35, 0.35]) if ((k + (e > 0 ? 1 : 0) + (f > 0 ? 2 : 0)) % 5 !== 3) seats.push({ s: s + e, d: 9.5 + f, y: 0.72, face: e > 0 ? Math.PI : 0, bar: i });
    }
    const shades = Math.floor(long / 4.6);
    for (let k = 0; k < shades; k++) put((i * 3 + k) % 6 === 4 ? 'closed' : 'parasol', bar.from + 2.3 + (k * (long - 4.6)) / Math.max(1, shades - 1), 8, i, 0.02 * ((k % 3) - 1));
    for (const e of [0.15, long - 0.15]) for (const d of [2.6, 7.6]) put('planter', bar.from + e, d, i, Math.PI / 2);
    put('palm', bar.from - 0.4, 9.9, i);
    put('palm', bar.to + 0.4, 9.9, i);
    put('board', bar.from + long * 0.55, 11, i, 0.2);
    put('flag', bar.from + long * 0.3, ROOF.d, i);
    put('flag', bar.from + long * 0.8, ROOF.d, i);
    const n = Math.round(long / 3.7);
    for (let k = 1; k < n; k++) put('lantern', bar.from + (k * long) / n, 0, i);
  });
  if (b.data.steps) stepSeats(b, seats);
  else {
    for (let s = 4; s < b.length; s += 13.5) put('lamp', s, -0.95);
    for (let s = 10; s < b.length - 4; s += 13.5) put('bench', s, -2.2);
  }
  for (const s of b.data.bollards) put('bollard', s, b.wide(s) - 1.1);
  return { items, seats };
}

/** An event has these places for a while (`Riverside.keepOff`). */
export type Taken = (x: number, z: number) => boolean;

/** What is left of a stretch's things: `bars` = the numbers of the awnings that stay. An awning goes as a whole, with its posts and flags. */
export function loose(b: Bank, taken: Taken | null): { items: Item[]; seats: Seat[]; bars: number[] } {
  const all = items(b);
  const bars = b.data.bars.map((_, i) => i);
  if (!taken) return { ...all, bars };
  const off = (s: number, d: number): boolean => {
    const p = b.at(s, d);
    return taken(p.x, p.z);
  };
  const roofs = bars.filter((i) => {
    const { from, to } = b.data.bars[i]!;
    const n = Math.ceil(to - from);
    return !Array.from({ length: n + 1 }, (_, k) => from + ((to - from) * k) / n).some((s) => [1, 3, ROOF.d].some((d) => off(s, d)));
  });
  const left = all.items.filter((o) => o.kind === 'lantern' || (!off(o.s, o.d) && ((o.kind !== 'post' && o.kind !== 'flag') || roofs.includes(o.bar))));
  const tables = all.items.filter((o) => (o.kind === 'high' || o.kind === 'table' || o.kind === 'bistro') && !left.includes(o));
  // nobody sits at a table that is gone
  const seats = all.seats.filter((q) => !off(q.s, q.d) && !tables.some((o) => Math.hypot(o.s - q.s, o.d - q.d) < 1));
  return { items: left, seats, bars: roofs };
}

/** On the open steps one sits at the edge of a landing; the ways along the rails stay free. */
export const RAILS = { from: 7, step: 9.5 };
function stepSeats(b: Bank, seats: Seat[]): void {
  const { depth, groups } = b.data.steps!;
  for (let g = 1; g < groups; g++) for (let s = 1 + (g % 2) * 0.35; s < b.length - 0.8; s += 0.74) {
    const rail = (s - RAILS.from + 10 * RAILS.step) % RAILS.step;
    if (rail < 1 || rail > RAILS.step - 0.6) continue;
    seats.push({ s, d: (g * depth) / groups - 0.14, y: 0.05, face: Math.PI / 2, bar: -1 });
  }
}

/** The flight's lower end. */
export const footOf = (b: Bank, f: { top: number; to: number }): number => f.top + f.to * (FLIGHT.landing / 2 + b.steps(f) * FLIGHT.run);
/** Gaps in the parapet, where the flights start. */
export const gaps = (b: Bank): [number, number][] => b.data.flights.map((f) => [f.top - 0.85, f.top + 0.85]);

/** The stretches between gaps, cut where the wall bends: pieces of at most `most` metres. */
export function stretches(from: number, to: number, out: readonly (readonly [number, number])[], most = 4): [number, number][] {
  const parts: [number, number][] = [];
  let at = from;
  const add = (a: number, b: number): void => {
    if (b - a < 0.01) return;
    const n = Math.ceil((b - a) / most);
    for (let i = 0; i < n; i++) parts.push([a + ((b - a) * i) / n, a + ((b - a) * (i + 1)) / n]);
  };
  for (const [a, b] of [...out].sort((p, q) => p[0] - q[0])) {
    if (b <= at || a >= to) continue;
    add(at, Math.min(a, to));
    at = b;
  }
  add(at, to);
  return parts;
}
