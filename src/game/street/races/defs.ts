// The races of the free-roam game. Each is a kind (rules.ts), a name and a handful of points on real
// streets; the game finds the roads between them. The first point is where one drives up to start it.
import hand from '@region/content/races/hand.json';
import { isOn } from '../../../core/switches';
import { COURSES } from './courses';
import { MOTORWAY_RACES } from './motorway';
import type { RaceDef } from './rules';

/** The races laid out by hand that are left: six with faults a player would meet (kerbs, steps, a bollard, parked cars on the line) made way for courses of the checked list. */
const FIRST = hand as unknown as readonly RaceDef[];

/** All races: the hand-made ones, those of the checked list (a longer list brings more), and with their switch those on the motorways. */
export const RACES: readonly RaceDef[] = [...FIRST, ...COURSES, ...(isOn('motorwayRaces') ? MOTORWAY_RACES : [])];
