// What a floodlight in the paving looks like from close by: a disc of glass in a steel ring. It goes into the meshes of the
// square (index.ts); the places come from ../floodlights.
import { ceilingLamps, pavingLamps, treeLamps } from '../floodlights';
import { plain } from './build';
import type { Shape, V } from './shape';

type Spot = { x: number; z: number };

/** Lamps for the wall and lamps for the trees, as far as they lie in the area. */
export const floodLamps = (inside: (x: number, z: number) => boolean): Spot[] => [...pavingLamps(), ...treeLamps()].filter((l) => inside(l.x, l.z)).map(({ x, z }) => ({ x, z }));

export function buildFloods(m: Shape, lamps: readonly Spot[], inside: (x: number, z: number) => boolean, ground: (x: number, z: number) => number | null, back: (v: V) => V, halos: number[]): void {
  for (const l of lamps) {
    const y = ground(l.x, l.z);
    if (y === null) continue;
    m.warp = ([a, b, c]) => back([l.x + a, y + b, l.z + c]);
    m.turned(0, 0, [[0.23, 0], [0.225, 0.028], [0.17, 0.034]], 16, plain('#8b8e90'));
    m.turned(0, 0, [[0.17, 0.034], [0.09, 0.044], [0, 0.047]], 16, plain('#fff0cf'), 6);
    halos.push(...m.warp([0, 0.06, 0]));
  }
  for (const l of ceilingLamps()) {
    if (!inside(l.x, l.z)) continue;
    m.warp = ([a, b, c]) => back([l.x + a, l.y + b, l.z + c]);
    m.turned(0, 0, [[0, -0.03], [0.1, -0.02]], 12, plain('#ffffff'), 6);
    m.turned(0, 0, [[0.1, -0.03], [0.13, -0.03], [0.13, 0.08]], 12, plain('#8b8e90'));
  }
}
