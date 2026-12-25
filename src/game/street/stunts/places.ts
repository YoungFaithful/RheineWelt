// The marked jump places: natural ramps of the served world (embankments, crests, road ramps), each one found in the
// heights of the ground and driven headless with the first car, from a stand at the beginning of its run-up. A new bake of
// the ground, trees or fences there asks for a new drive.
import type { Place } from './rules';
import list from '@region/content/jumps/places.json';

export const PLACES = list as readonly Place[];
