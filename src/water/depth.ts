// How deep the water is. The world data has no bed and no soundings: the terrain is the water's surface.
// So the depth is a rule: from the bank it gets deeper as such waters do, down to a usual depth; under a quay
// wall it is deep at once.
import type { GroundAt } from '../core/types';
import type { Water } from '../vehicles/water';
import { level as river } from './level';

interface Bed {
  /** Metres deeper per metre from the bank. */
  slope: number;
  most: number;
}

const BEDS: Record<string, Bed> = {
  river: { slope: 0.3, most: 5 },
  harbour: { slope: 1.2, most: 5 },
  canal: { slope: 0.6, most: 2.5 },
  lake: { slope: 0.3, most: 5 },
  pond: { slope: 0.25, most: 2 },
  oxbow: { slope: 0.25, most: 2 },
  reservoir: { slope: 0.3, most: 3 },
  stream: { slope: 0.3, most: 0.7 },
  basin: { slope: 0.5, most: 0.9 },
  reflecting_pool: { slope: 1, most: 0.6 },
  fountain: { slope: 1, most: 0.4 },
  wastewater: { slope: 1, most: 0.9 },
  pool: { slope: 0.4, most: 1.9 },
};
const OTHER: Bed = { slope: 0.25, most: 2.5 };

/** Metres of water at this distance from the bank. */
export function depthAt(type: string, fromBank: number): number {
  const { slope, most } = BEDS[type] ?? OTHER;
  return Math.min(most, slope * fromBank);
}

/** At the foot of a wall: deep enough to swim. */
const AT_A_WALL = 2.5;
/** The bank rises by this much within a step and a half: a wall. */
const WALL = 1.8;

/** Metres of water, walls at the bank seen from the terrain. */
export function depthUnder(water: Pick<Water, 'depth' | 'bank'>, groundAt: GroundAt, x: number, z: number): number {
  const depth = water.depth(x, z);
  if (depth <= 0 || depth >= AT_A_WALL || (river.now?.water(x, z) ?? null) !== null) return depth;
  const bank = water.bank(x, z, 10);
  if (!bank || bank.distance < 0.01) return depth;
  const [nx, nz] = [(bank.x - x) / bank.distance, (bank.z - z) / bank.distance];
  const [level, top] = [groundAt(x, z), groundAt(bank.x + nx * 1.5, bank.z + nz * 1.5)];
  return level !== null && top !== null && top - level > WALL ? Math.max(depth, AT_A_WALL) : depth;
}
