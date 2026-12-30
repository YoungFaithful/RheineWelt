// The lattice masts of the railway's overhead line as models of the street kit: numbers for placing, physics and drawing. No three.js, the worker reads it.
import type { KitModel, StreetCatalogue } from '../dressing/catalogue';

export interface RailMast {
  high: number;
  /** Half the width across the track, at the foot and at the top, and half the depth along it. */
  foot: number;
  top: number;
  deep: number;
  /** Fields of the lattice from the foot up. */
  fields: number;
}
export const RAIL_MAST = 'rail-mast';
/** Beside a wide field of tracks, and where the foot lies far below the rail. */
export const TALL_RAIL_MAST = 'rail-mast-tall';
export const RAIL_MASTS: Record<string, RailMast> = {
  [RAIL_MAST]: { high: 9, foot: 0.24, top: 0.15, deep: 0.1, fields: 9 },
  [TALL_RAIL_MAST]: { high: 13.5, foot: 0.42, top: 0.2, deep: 0.2, fields: 11 },
};
/** A mast belongs to the tile of its track, wherever its foot is. */
export const isRailMast = (model: string): boolean => model in RAIL_MASTS;

const model = (m: RailMast): KitModel => ({
  size: [2 * m.deep, m.high, 2 * m.foot],
  min: [-m.deep, 0, -m.foot],
  collision: { shape: 'cylinder', radius: m.foot, height: m.high },
  // a mast that fell would leave its wires in the air
  knock: 'solid',
  mass: 1500,
  near: 60,
  far: 420,
  tall: true,
  tris: { near: 20 + m.fields * 8, far: 20 },
});

export const withRailMasts = (kit: StreetCatalogue, on: boolean): StreetCatalogue =>
  on ? { ...kit, models: { ...kit.models, ...Object.fromEntries(Object.entries(RAIL_MASTS).map(([k, m]) => [k, model(m)])) } } : kit;
