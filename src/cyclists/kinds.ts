// Who rides: four kinds put together from figures and the bicycle that exist. No names, no company look.
import type { Zone } from '../people/mix';
import type { Kind } from '../traffic/sim';

export type RiderId = 'school' | 'senior' | 'carrier' | 'racer';

export interface RiderKind extends Kind {
  id: RiderId;
  bicycle: true;
  /** m/s, slowest and fastest of this kind. */
  pace: readonly [number, number];
  /** Radians the back leans forward. */
  crouch: number;
  /** Metres rolled per radian of the cranks. */
  gear: number;
  looks: readonly string[];
  size: number;
  colours: readonly string[];
  /** Box and bags on the bicycle. */
  load?: true;
  /** A rucksack on his back. */
  rucksack?: true;
}

const kmh = (a: number, b: number): [number, number] => [a / 3.6, b / 3.6];
// the bicycle's file at 0.9 of its size: axles 0.5 m before and 0.48 m behind the middle
const BIKE = { share: 0, length: 1.65, width: 0.6, height: 1.65, front: 0.5, rear: 0.48, back: 0, bicycle: true } as const;

export const RIDERS: readonly RiderKind[] = [
  { ...BIKE, id: 'school', pull: 0.9, pace: kmh(14, 19), crouch: 0.26, gear: 0.72, looks: ['teen_schulle_summer', 'teen_fips_summer'], size: 0.95, colours: ['#1d4f8a', '#8a1f24', '#2f7a3d', '#3a3c40', '#c2761a'], rucksack: true },
  { ...BIKE, id: 'senior', pull: 0.5, pace: kmh(12, 14), crouch: 0.08, gear: 0.75, looks: ['man_senior', 'woman_senior', 'man_argyle'], size: 0.98, colours: ['#5b1f26', '#24382c', '#1f2b3f', '#77736a'] },
  { ...BIKE, id: 'carrier', pull: 0.6, pace: kmh(15, 19), crouch: 0.18, gear: 0.75, looks: ['man_denim', 'man_jacket', 'woman_leather', 'man_sweater'], size: 1, colours: ['#3f4a3c', '#4a4c50', '#6b4a2c'], load: true },
  { ...BIKE, id: 'racer', pull: 1.2, pace: kmh(24, 28), crouch: 0.95, gear: 0.95, looks: ['woman_sport', 'man_red'], size: 1, colours: ['#c8ccd0', '#b3202a', '#16181c', '#1f6fb0'] },
];

/** The way to school and home again. */
export const schoolRun = (hour: number): boolean => (hour >= 7.5 && hour < 8) || (hour >= 13 && hour < 14);

const SHARES: Record<Zone, Record<RiderId, number>> = {
  school: { school: 1, senior: 1, carrier: 0.7, racer: 0.4 },
  street: { school: 0.7, senior: 1.2, carrier: 1, racer: 0.6 },
  station: { school: 0.7, senior: 0.8, carrier: 1, racer: 0.5 },
  park: { school: 0.6, senior: 2, carrier: 0.3, racer: 1 },
};

export function sharesOf(zone: Zone, hour: number): Record<RiderId, number> {
  const s = { ...SHARES[zone] };
  if (schoolRun(hour)) s.school = zone === 'school' ? 9 : 2;
  if (hour >= 20 || hour < 6) Object.assign(s, { school: 0, senior: s.senior * 0.2 });
  return s;
}

export function pickRider(zone: Zone, hour: number, random: () => number): RiderKind {
  const shares = sharesOf(zone, hour);
  let pick = random() * RIDERS.reduce((n, k) => n + shares[k.id], 0);
  return RIDERS.find((k) => shares[k.id] > 0 && (pick -= shares[k.id]) <= 0) ?? RIDERS[2]!;
}

/** Share of the most that are out, by hour and place. */
export function fullness(zone: Zone, hour: number): number {
  if (zone === 'school' && schoolRun(hour)) return 1;
  if (hour < 5 || hour >= 23) return 0.09;
  if (hour < 6.5 || hour >= 20) return 0.3;
  return schoolRun(hour) || (hour >= 16 && hour < 18.5) ? 0.85 : 0.65;
}
