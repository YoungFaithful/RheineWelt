// Who may use which way, and what a metre of it costs. A kind of movement is one row of this
// table; the search in roads.ts knows none of them by name.
import type { Movement, RoadLine, RoadUse } from '../../core/types';

export interface Profile {
  /** Cost per metre by road class; a missing class is closed. */
  cost: Readonly<Record<string, number>>;
  /** Cost factor against a one-way street. So high that it is used only when no legal way exists. 1 = one-way does not concern it. */
  wrongWay: number;
  /** `foot=no` closes a way. */
  obeysFootTag?: true;
  /** Cost factor of private ways. */
  private: number;
  /** Narrower ways are closed, metres. */
  minWidth?: number;
  /** Room needed under a bridge or in a passage, metres. */
  height?: number;
  /** Room needed between posts on the road, metres. */
  room?: number;
  /** Goes straight to the goal, roads do not matter. */
  straight?: true;
  /** Ends this close to the goal (metres, with a clear line) and calls it reached; farther off the rest is walked. */
  reach: number;
  /** Metres off the route that ask for a new one. */
  offRoute: number;
  /** Railway tracks are in the way off the roads. */
  stoppedByTracks?: true;
}

const CAR_COST = {
  motorway: 0.8, motorway_link: 0.9, trunk: 0.85, trunk_link: 0.9, primary: 0.9, primary_link: 0.95,
  secondary: 0.95, secondary_link: 1, tertiary: 1, tertiary_link: 1, unclassified: 1.1, residential: 1.1, road: 1.2,
  living_street: 1.4, service: 1.6, track: 3,
};
const FOOT_COST = {
  footway: 1, path: 1, pedestrian: 1, steps: 1.3, cycleway: 1.1, track: 1, bridleway: 1.1, living_street: 1,
  service: 1.1, residential: 1.1, unclassified: 1.2, road: 1.2, tertiary: 1.3, tertiary_link: 1.4,
  secondary: 1.5, secondary_link: 1.6, primary: 1.8, primary_link: 1.9, trunk: 4, trunk_link: 4,
};
const BICYCLE_COST = {
  cycleway: 0.9, path: 1.2, track: 1.1, living_street: 1, residential: 1, service: 1.2, unclassified: 1, road: 1.1,
  tertiary: 1.1, tertiary_link: 1.2, secondary: 1.3, secondary_link: 1.3, primary: 1.6, primary_link: 1.6, pedestrian: 2, bridleway: 2,
};
const HEAVY_COST = {
  motorway: 0.8, motorway_link: 0.9, trunk: 0.85, trunk_link: 0.9, primary: 0.9, primary_link: 0.95,
  secondary: 0.95, secondary_link: 1, tertiary: 1, tertiary_link: 1, unclassified: 1.2, residential: 1.6, road: 1.5, service: 3,
};
const WRONG_WAY = 1000;

export const PROFILES: Readonly<Record<Movement, Profile>> = {
  walk: { cost: FOOT_COST, wrongWay: 1, obeysFootTag: true, private: 4, reach: 25, offRoute: 10 },
  bicycle: { cost: BICYCLE_COST, wrongWay: WRONG_WAY, private: 4, reach: 12, offRoute: 12, stoppedByTracks: true },
  car: { cost: CAR_COST, wrongWay: WRONG_WAY, private: 4, room: 2.3, reach: 15, offRoute: 18, stoppedByTracks: true },
  heavy: { cost: HEAVY_COST, wrongWay: WRONG_WAY, private: 4, minWidth: 3.5, height: 3.8, room: 3, reach: 15, offRoute: 20, stoppedByTracks: true },
  // the baked map has water as areas and single brooks, no network of waterways: straight over the water
  boat: { cost: {}, wrongWay: 1, private: 1, straight: true, reach: 20, offRoute: 60 },
  fly: { cost: {}, wrongWay: 1, private: 1, straight: true, reach: 20, offRoute: 120 },
};

/** The kinds of movement that need the road graph. */
export const ON_ROADS = (Object.keys(PROFILES) as Movement[]).filter((m) => !PROFILES[m].straight);

export const movementOf = (use: RoadUse): Movement => (use === 'foot' ? 'walk' : use);

/** Cost per metre along (`[0]`) and against (`[1]`) the line of a road; Infinity = closed. */
export function costs(r: RoadLine, m: Movement): [number, number] {
  const p = PROFILES[m];
  let c = p.cost[r.class] ?? Infinity;
  if (r.access === 'no' || (p.obeysFootTag && r.foot === 'no') || (p.minWidth ?? 0) > r.width) c = Infinity;
  if (r.access === 'private') c *= p.private;
  return [r.onewayReversed ? c * p.wrongWay : c, r.oneway ? c * p.wrongWay : c];
}
