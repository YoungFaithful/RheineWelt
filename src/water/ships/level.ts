// The river's level for the ships: the one place where they ask for it (src/water/level/, switch `riverLevel`).
import levels from '@region/content/water/levels.json';
import { level } from '../level';

/** Metres the river stands above or below the height in fairway.json, now. */
export const riverRise = (): number => level.now?.rise ?? 0;

/** Metres of rise from which ships lie in harbour: from mark I the tours, from mark II all (centimetres on the gauge: the region's docs/rhine-levels.md). */
export const CLOSED = { tours: (710 - levels.gauge.normal) / 100, all: (880 - levels.gauge.normal) / 100 };
