// One person who stands about or strolls, as `MarketPeople.lot` takes it. Pure data, no three.js.
import type { MoveName } from './moves';
import type { WearName } from './wear';

/** Figures of the pack whose arms and legs are covered. */
export const KINDS = ['man_jacket', 'man_denim', 'man_senior', 'man_sweater', 'man_vest', 'man_argyle', 'woman_coat', 'woman_leather', 'woman_senior', 'woman_cardigan', 'woman_blazer', 'woman_pink', 'teen_fips'] as const;

export interface Person {
  x: number;
  y: number;
  z: number;
  /** Radians, 0 = −z, positive to the left. */
  heading: number;
  /** One of KINDS. */
  kind: string;
  move: MoveName;
  size: number;
  /** How fast he moves; whoever strolls takes the pace of all the others. */
  pace: number;
  /** 0..1, where in the movement he begins. */
  phase: number;
  /** Jacket, trousers (0 = as in the figure's picture), scarf and cap. */
  top: number;
  legs: number;
  scarf: number;
  /** What he wears and holds: names from wear.ts, or what another part of the game brought along (`MarketPeople.bring`). */
  wear: readonly (WearName | (string & {}))[];
  /** Towards the light of the stalls or windows, and how strong it is there. */
  warm: readonly [number, number, number, number];
  /** Walks to and fro along this. */
  path?: { points: { x: number; y: number; z: number; s: number }[]; length: number; side: number; from: number; back: boolean };
}
