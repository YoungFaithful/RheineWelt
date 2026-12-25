// Who is out on the street, where and when: rules without three.js (tests/unit/people.test.ts).
import type { TileData } from '../core/types';

export type Group = 'pupil' | 'young' | 'adult' | 'senior' | 'worker' | 'sport';
export type Zone = 'school' | 'park' | 'station' | 'street';
export type Quality = 'low' | 'medium' | 'high';

/** Most walkers at once, whatever the place and the hour. */
export const BUDGET: Record<Quality, number> = { low: 25, medium: 40, high: 60 };

/** Figures of the pack per group. The pupils are the pack's teenagers in summer clothes of other colours. */
export const LOOKS: Record<Group, readonly string[]> = {
  pupil: ['teen_player_summer', 'teen_schulle_summer', 'teen_fips_summer', 'teen_kira_summer'],
  young: ['man_red', 'man_denim', 'man_sweater', 'woman_pink', 'woman_leather', 'woman_skirt', 'woman_dress'],
  adult: ['man_jacket', 'man_office', 'man_argyle', 'woman_coat', 'woman_blazer', 'woman_headscarf', 'woman_cardigan', 'man_vest'],
  senior: ['man_senior', 'woman_senior', 'man_argyle', 'man_vest'],
  worker: ['man_worker'],
  sport: ['woman_sport'],
};
/** Pace against the figure's natural walk. */
export const PACE: Record<Group, readonly [number, number]> = {
  pupil: [0.9, 1.1], young: [0.95, 1.12], adult: [0.9, 1.08], senior: [0.62, 0.78], worker: [0.9, 1.05], sport: [1, 1.1],
};

/** Shares at a place on an ordinary day; they need not add up to 1. */
const USUAL: Record<Zone, Record<Group, number>> = {
  school: { pupil: 0.15, young: 1, adult: 2, senior: 0.8, worker: 0.1, sport: 0.1 },
  park: { pupil: 0.1, young: 1, adult: 1.2, senior: 3, worker: 0, sport: 0.8 },
  station: { pupil: 0.4, young: 2, adult: 3, senior: 0.9, worker: 0.3, sport: 0.1 },
  street: { pupil: 0.15, young: 1, adult: 2, senior: 1.2, worker: 0.25, sport: 0.2 },
};
/** How full a place is by day, as a share of the budget. */
const FULL: Record<Zone, number> = { school: 0.55, park: 0.5, station: 1, street: 0.6 };

/** Morning rush to school and the way home at noon. */
const schoolRun = (hour: number): boolean => (hour >= 7.2 && hour < 8.2) || (hour >= 12.7 && hour < 13.8);

export function sharesAt(zone: Zone, hour: number): Record<Group, number> {
  const s = { ...USUAL[zone] };
  if (schoolRun(hour)) {
    if (zone === 'school') s.pupil = 14;
    else if (zone !== 'park') s.pupil = 1.2;
  }
  if (hour >= 20 || hour < 6.5) {
    // late: no pupils, hardly any old people, nobody at work outside
    s.pupil = 0;
    s.senior *= 0.15;
    s.worker = 0;
    s.sport *= 0.3;
    s.young *= 2;
  } else if (hour < 7 || hour >= 17.5) s.worker = 0;
  return s;
}

/** Share of the budget that is out at this hour. */
function hourShare(hour: number): number {
  if (hour < 5) return 0.05;
  if (hour < 7) return 0.35;
  if (hour < 19.5) return 1;
  if (hour < 22) return 0.45;
  return 0.12;
}

/** How many walkers there should be round the player. */
export function wantedCount(quality: Quality, zone: Zone, hour: number): number {
  const full = zone === 'school' && schoolRun(hour) ? 1 : FULL[zone];
  return Math.round(BUDGET[quality] * full * hourShare(hour));
}

/** One person for a place and hour. `random` gives numbers from 0 to 1. */
export function pickPerson(zone: Zone, hour: number, random: () => number): { group: Group; look: string; pace: number } {
  const shares = sharesAt(zone, hour);
  const groups = Object.keys(shares) as Group[];
  let r = random() * groups.reduce((sum, g) => sum + shares[g], 0);
  let group: Group = 'adult';
  for (const g of groups) {
    if (shares[g] <= 0) continue;
    group = g;
    r -= shares[g];
    if (r <= 0) break;
  }
  const looks = LOOKS[group];
  const [slow, fast] = PACE[group];
  return { group, look: looks[Math.min(looks.length - 1, Math.floor(random() * looks.length))]!, pace: slow + (fast - slow) * random() };
}

/** Finds the zone of a point from the map lists of the loaded tiles. */
export class Zones {
  private schools: { x: number; z: number; r: number }[] = [];
  private parks: number[][] = [];
  private stations: { x: number; z: number }[] = [];

  constructor(tiles: readonly TileData[]) {
    for (const t of tiles) {
      for (const a of t.areas ?? []) {
        const ring = a.rings?.[0];
        if (!ring) continue;
        if (a.kind === 'school_ground') {
          let [x, z, n] = [0, 0, 0];
          for (let i = 0; i < ring.length; i += 2, n++) {
            x += ring[i]!;
            z += ring[i + 1]!;
          }
          this.schools.push({ x: x / n, z: z / n, r: Math.sqrt(areaOf(ring) / Math.PI) + 90 });
        } else if (a.kind === 'park' && areaOf(ring) > 2000) this.parks.push(ring);
      }
      for (const p of t.points ?? []) if (p.kind === 'station') this.stations.push({ x: p.x, z: p.z });
    }
  }

  at(x: number, z: number): Zone {
    if (this.stations.some((s) => Math.hypot(s.x - x, s.z - z) < 110)) return 'station';
    if (this.schools.some((s) => Math.hypot(s.x - x, s.z - z) < s.r)) return 'school';
    return this.parks.some((r) => inside(r, x, z)) ? 'park' : 'street';
  }
}

function areaOf(ring: number[]): number {
  let sum = 0;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) sum += ring[j]! * ring[i + 1]! - ring[i]! * ring[j + 1]!;
  return Math.abs(sum) / 2;
}

function inside(ring: number[], x: number, z: number): boolean {
  let is = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const [ax, az, bx, bz] = [ring[j]!, ring[j + 1]!, ring[i]!, ring[i + 1]!];
    if (az > z !== bz > z && x < ax + ((bx - ax) * (z - az)) / (bz - az)) is = !is;
  }
  return is;
}
