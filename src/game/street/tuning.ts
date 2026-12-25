// Tuning at the workshop: stages for engine, tyres and nitro per owned vehicle, and its paint. Pure.
// What a stage does is a factor on what the vehicle does anyway (src/player/car.ts: `power`, `gripAt`).
import type { VehicleKind } from '../../vehicles/kinds';
import { priceOf } from './catalogue';

export type Part = 'engine' | 'tyres' | 'brakes' | 'nitro';
export const PART_ORDER: readonly Part[] = ['engine', 'tyres', 'brakes', 'nitro'];

interface Stage {
  name: string;
  /** Euros: a fixed part, and a share of what the vehicle costs (a dear car has dear parts). */
  base: number;
  share: number;
  /** Engine: factor on the pull. Tyres: factor on the grip. Nitro: seconds in the bottle. */
  value: number;
}

export const PARTS: Record<Part, { name: string; unit: string; stages: readonly Stage[] }> = {
  engine: {
    name: 'Motor', unit: 'Leistung',
    stages: [
      { name: 'Sportluftfilter und Chip', base: 300, share: 0.05, value: 1.12 },
      { name: 'Fächerkrümmer und Sportauspuff', base: 700, share: 0.09, value: 1.25 },
      { name: 'Turbo-Umbau', base: 1600, share: 0.16, value: 1.4 },
    ],
  },
  tyres: {
    name: 'Reifen und Fahrwerk', unit: 'Grip',
    stages: [
      { name: 'Sportreifen', base: 250, share: 0.03, value: 1.07 },
      { name: 'Sportfahrwerk, tiefer', base: 600, share: 0.06, value: 1.14 },
      { name: 'Gewindefahrwerk und Semi-Slicks', base: 1300, share: 0.1, value: 1.22 },
    ],
  },
  brakes: {
    name: 'Bremsen', unit: 'Bremskraft',
    stages: [
      { name: 'Sportbeläge', base: 200, share: 0.02, value: 1.12 },
      { name: 'Gelochte Scheiben', base: 500, share: 0.04, value: 1.25 },
      { name: 'Große Bremsanlage', base: 1100, share: 0.07, value: 1.4 },
    ],
  },
  nitro: {
    name: 'Nitro', unit: 'Sekunden',
    stages: [
      { name: 'Kleine Flasche', base: 900, share: 0.02, value: 3 },
      { name: 'Große Flasche', base: 1900, share: 0.04, value: 5 },
      { name: 'Doppelflasche', base: 3800, share: 0.07, value: 8 },
    ],
  },
};

export const NITRO = {
  /** Factor on the engine's pull while it blows. */
  boost: 1.6,
  /** Seconds until an empty bottle is full again by itself. */
  refill: 30,
  /** Below this share of the bottle it does not start again (no stutter at the bottom). */
  restart: 0.12,
} as const;

export interface Paint {
  id: string;
  name: string;
  hex: string;
}
/** What stood at the tuning meets of 2005; the names are ours. */
export const PAINTS: readonly Paint[] = [
  { id: 'signalorange', name: 'Signalorange', hex: '#e2560c' },
  { id: 'giftgruen', name: 'Giftgrün', hex: '#6cc417' },
  { id: 'kobaltblau', name: 'Kobaltblau', hex: '#1238b8' },
  { id: 'feuerrot', name: 'Feuerrot', hex: '#a3150f' },
  { id: 'sonnengelb', name: 'Sonnengelb', hex: '#e2b40c' },
  { id: 'violett', name: 'Violett-Metallic', hex: '#4a1d7a' },
  { id: 'perlweiss', name: 'Perlweiß', hex: '#ecebe4' },
  { id: 'silber', name: 'Silber', hex: '#a9adb0' },
  { id: 'mattschwarz', name: 'Tiefschwarz', hex: '#0d0e10' },
  { id: 'tannengruen', name: 'Tannengrün', hex: '#12382a' },
  { id: 'babyblau', name: 'Babyblau', hex: '#7fb6e6' },
  { id: 'pink', name: 'Pink', hex: '#e0408a' },
];
export const PAINT_PRICE = 250;

export interface Tune {
  engine: number;
  tyres: number;
  brakes: number;
  nitro: number;
  paint: string | null;
}
export const STOCK: Tune = { engine: 0, tyres: 0, brakes: 0, nitro: 0, paint: null };

/** Engines can be tuned; a bicycle has none. */
export const tunable = (k: VehicleKind): boolean => k.group === 'car' || k.group === 'heavy' || k.group === 'motorbike';

/** Euros for the next stage of a part, or null when the last one is in. */
export function stagePrice(k: VehicleKind, part: Part, has: number): number | null {
  const s = PARTS[part].stages[has];
  if (!s) return null;
  return Math.round((s.base + (priceOf(k) ?? 5000) * s.share) / 50) * 50;
}

export const engineFactor = (t: Tune): number => PARTS.engine.stages[t.engine - 1]?.value ?? 1;
export const gripFactor = (t: Tune): number => PARTS.tyres.stages[t.tyres - 1]?.value ?? 1;
export const brakeFactor = (t: Tune): number => PARTS.brakes.stages[t.brakes - 1]?.value ?? 1;
/** Seconds of nitro in a full bottle; 0 = none fitted. */
export const bottle = (t: Tune): number => PARTS.nitro.stages[t.nitro - 1]?.value ?? 0;
export const paintHex = (t: Tune): string | null => PAINTS.find((p) => p.id === t.paint)?.hex ?? null;

/** The bottle over one step: blows while asked for and not empty, else it takes what the driving earned (`earned`: share of a full bottle, see daring.ts; left out = the old plain refill). Returns the seconds left and whether it blows. */
export function nitroStep(left: number, size: number, wanted: boolean, blowing: boolean, dt: number, earned: number | null = null): { left: number; on: boolean } {
  if (size <= 0) return { left: 0, on: false };
  const on = wanted && left > 0 && (blowing || left >= size * NITRO.restart);
  return { left: Math.max(0, Math.min(size, on ? left - dt : left + (earned === null ? (dt * size) / NITRO.refill : earned * size))), on };
}

export function readTunes(raw: unknown, known: (kind: string) => boolean): Map<string, Tune> {
  const out = new Map<string, Tune>();
  if (!raw || typeof raw !== 'object') return out;
  for (const [kind, v] of Object.entries(raw as Record<string, Partial<Tune>>)) {
    if (!known(kind) || !v || typeof v !== 'object') continue;
    const stage = (n: unknown): number => (typeof n === 'number' && n >= 0 && n <= 3 ? Math.round(n) : 0);
    out.set(kind, { engine: stage(v.engine), tyres: stage(v.tyres), brakes: stage(v.brakes), nitro: stage(v.nitro), paint: PAINTS.some((p) => p.id === v.paint) ? v.paint! : null });
  }
  return out;
}

/**
 * What the vehicle does with what is fitted, for the workshop's list: top speed (km/h), seconds from 0 to 100 km/h,
 * and grip and brakes against the stock vehicle (1 = as built). Estimates from the same numbers the car drives with.
 */
export function figures(k: VehicleKind, t: Tune): { top: number; sprint: number | null; grip: number; brakes: number; nitro: number } {
  const p = k.profile;
  const f = engineFactor(t);
  // air drag as in src/player/car.ts: the engine's power is eaten up at the stock top speed
  const drag = p.power / p.maxSpeed ** 3;
  const top = p.maxSpeed * Math.cbrt(f);
  let v = 0;
  let s = 0;
  for (; v < 100 / 3.6 && s < 60; s += 0.02) v += ((Math.min(p.pull, p.power / Math.max(1, v)) * f - drag * v * v) / p.mass) * 0.02;
  return { top: Math.round((top * 3.6) / 5) * 5, sprint: s < 60 ? Math.round(s * 10) / 10 : null, grip: gripFactor(t), brakes: brakeFactor(t), nitro: bottle(t) };
}
