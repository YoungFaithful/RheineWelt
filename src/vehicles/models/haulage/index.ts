// Long vehicles of the motorway, made in code: no maker's shape, names of hauliers invented. Each one near (turning
// wheels, lamps marked with `night`) and as a very plain shape for the distance, under 200 triangles: hundreds are in the picture.
import type * as THREE from 'three';
import { COACH_SHAPES } from './coach';
import { LORRY_SHAPES } from './lorries';
import { TRAILER_SHAPES } from './trailers';

export const HAULAGE_SHAPES: Readonly<Record<string, () => { near: THREE.Group; far: THREE.Group }>> = { ...LORRY_SHAPES, ...TRAILER_SHAPES, ...COACH_SHAPES };
