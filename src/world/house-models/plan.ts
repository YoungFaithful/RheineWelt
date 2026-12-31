// Single houses with a model of their own (switch `houseModels`, docs/dev/house-models.md): which baked house each one stands
// for, and the ground before it that it lays itself. Pure, no three.js: the workers read it too.
import bodies from '@region/content/house-models/bodies.json';
import data from '@region/content/house-models/houses.json';
import { insideRing } from '../lines';
import type { NearFiles } from '../tiles/near';
import type { Trodden } from '../vegetation/trodden';

export interface HouseModel {
  id: string;
  /** Origin of the model: a corner of the house, height above the sea. */
  at: number[];
  /** Files in `public/models/house-models/`. */
  far: string;
  near: string;
  /** The baked house on this outline (x, z, x, z …) is not drawn; it stays solid, unless the model is `whole`. */
  instead: number[];
  /** The model stands in for the whole house: nothing of the baked one is left, and the simple level is what is solid. */
  whole?: boolean;
  /** Metres from which it shows, if not the usual ones. */
  seen?: number;
  /** Ground the model lays out itself: no garden by rule, no mapped trees and bushes. */
  front: number[];
  /** Mapped and invented fences that are not there, by the number of their building. */
  runs: string[];
  /** Middle lines of what is paved, and half their widths: no grass. */
  paved: number[][];
  pavedWide: number[];
  solid: { a: number[]; b: number[]; half: number; high: number }[];
  /** Bushes, drawn as those of the gardens. */
  shrubs: { x: number; z: number; h: number; r: number; seed: number }[];
}

export const HOUSES: readonly HouseModel[] = data.houses;

/** Buildings with the body the city's building model has for them (switch `cityBodies`): no front garden, nothing laid on the ground. */
export const BODIES: readonly HouseModel[] = bodies.houses.map((h) => ({ ...h, whole: true, front: [], runs: [], paved: [], pavedWide: [], solid: [], shrubs: [] }));

const inFront = (x: number, z: number): boolean => HOUSES.some((h) => insideRing(x, z, h.front));

/** Takes out of a tile's files what stands before such a house on the map and not in the street. */
export function clearFronts(f: Pick<NearFiles, 'fences' | 'trees' | 'shrubs'>): void {
  const kept = (p: { x: number; z: number }): boolean => !inFront(p.x, p.z);
  f.trees = f.trees.filter(kept);
  f.shrubs = f.shrubs.filter(kept);
  if (f.fences) f.fences = { ...f.fences, runs: f.fences.runs.filter((r) => !HOUSES.some((h) => h.runs.includes(r.id ?? ''))) };
}

/** Circles along the paving. */
export function trodden(h: HouseModel): Trodden[] {
  return h.paved.flatMap((line, n) => {
    const [ax, az, bx, bz] = line as [number, number, number, number];
    const [long, half] = [Math.hypot(bx - ax, bz - az), h.pavedWide[n]!];
    const [ux, uz] = [(bx - ax) / long, (bz - az) / long];
    const out: Trodden[] = [];
    // rows of small circles: one large circle would bare the lawn beside it
    const [r, rows, steps] = [0.36, Math.max(1, Math.round((half - 0.25) / 0.25)), Math.ceil(long / 0.5)];
    for (let i = 0; i <= steps; i++) {
      for (let j = -rows; j <= rows; j++) {
        const [t, o] = [(long * i) / steps, (j / rows) * Math.max(0, half - 0.25)];
        out.push({ x: ax + ux * t - uz * o, z: az + uz * t + ux * o, r });
      }
    }
    return out;
  });
}

/** Bins, lamps and parked bicycles stay out of the front garden. */
export const keepFree = (): { ax: number; az: number; bx: number; bz: number; r: number }[] =>
  HOUSES.flatMap(({ front: [ax, az, bx, bz, cx, cz, dx, dz] }) => [{ ax: (ax! + bx!) / 2, az: (az! + bz!) / 2, bx: (cx! + dx!) / 2, bz: (cz! + dz!) / 2, r: Math.hypot(bx! - ax!, bz! - az!) / 2 - 0.3 }]);
