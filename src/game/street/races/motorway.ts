// Races on the motorways, from their own list (content/races/motorway.json, made by tools/races/motorway.mjs from the baked
// motorways: run it again after each bake). Unlike a course of the town they bring their gates with them, far apart and as
// wide as the carriageway, the lanes along the way for the field, and road behind the finish to brake on.
import list from '@region/content/races/motorway.json';
import type { MotorwayWay, RaceDef, RaceType } from './rules';

export interface MotorwayCourse {
  id: string;
  kind: string;
  title: string;
  rivals?: number;
  traffic?: string;
  via: number[][];
  /** A point of the same motorway behind the finish, and how far the way goes on until there, metres. */
  after: number[] | null;
  runout: number;
  length: number;
  gates: { s: number; x: number; z: number; y: number; width: number }[];
  /** The gate that is the speed camera. */
  trap: number | null;
  lanes: number[][];
}

const KINDS: readonly RaceType[] = ['sprint', 'speedtrap', 'circuit'];

export function motorwayRaces(courses: readonly MotorwayCourse[]): RaceDef[] {
  return courses.filter((c) => (KINDS as readonly string[]).includes(c.kind) && c.via.length >= 2 && c.gates.length > 0).map((c) => {
    const motorway: MotorwayWay = {
      length: c.length, trap: c.trap, traffic: c.traffic === 'light' ? 'light' : 'off',
      after: c.after ? [c.after[0]!, c.after[1]!] : null, runout: c.after ? c.runout : 0,
      gates: c.gates.map(({ s, x, z, y, width }) => ({ s, x, z, y, half: width / 2 })),
      lanes: c.lanes.map(([s, left, count, width]) => ({ s: s!, left: left!, count: count!, width: width! })),
    };
    return {
      id: `autobahn-${c.id}`, type: c.kind as RaceType, name: c.title, tier: 3, rivals: c.rivals ?? 0, motorway,
      prize: 5000, // the career works out its own; without it
      via: c.via.map((p) => [p[0]!, p[1]!] as [number, number]),
    };
  });
}

export const MOTORWAY_RACES: readonly RaceDef[] = motorwayRaces(list as MotorwayCourse[]);
