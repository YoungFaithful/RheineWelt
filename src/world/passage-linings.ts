// The bake lines a passage through a house with a floor, two walls and a ceiling, and sets a pale frame before it. Where the
// opening in the house is larger, that lining stood in it like a crate, with the sky round it: it is moved out to fill the opening,
// and the frame goes (switch `passageLinings`). Which and how far says the region (content/passage-linings.json).
import type * as THREE from 'three';
import data from '@region/content/passage-linings.json';
import type { Carve } from './passages';

/** How far each side goes out and the ceiling up, metres. */
export interface Fit {
  out: number;
  up: number;
}
const FITS: Readonly<Record<string, Fit>> = data.linings;

/** The box cut out of the house reaches so far past the frame at both ends, metres: what lies there is the street outside. */
const PAST = 0.5;
/** The frame stands this far outside the sides of the lining. */
const FRAME = 0.2;
const NEAR = 0.05;

/** Moves the corners of one bridge part (world metres), in place. */
export function fitLinings(g: THREE.BufferGeometry, kind: string, carves: readonly Pick<Carve, 'structure' | 'centre' | 'along' | 'half' | 'y'>[], fits: Readonly<Record<string, Fit>> = FITS): void {
  for (const { structure, centre, along, half, y } of carves) {
    const fit = fits[structure];
    if (!fit) continue;
    const [P, U] = [g.getAttribute('position'), g.getAttribute('uv')];
    const wide = half[1];
    const inside = (k: number): number | null => {
      const [dx, dz] = [P.getX(k) - centre[0], P.getZ(k) - centre[1]];
      const across = dz * along[0] - dx * along[1];
      const there = Math.abs(dx * along[0] + dz * along[1]) < half[0] - PAST && Math.abs(across) < wide + FRAME && P.getY(k) > y[0] && P.getY(k) < y[1] + FRAME;
      return there ? across : null;
    };
    if (kind === 'concrete_light') {
      const I = g.index!;
      for (let k = 0; k < I.count; k += 3) {
        if ([0, 1, 2].every((c) => inside(I.getX(k + c)) !== null)) for (const c of [1, 2]) I.setX(k + c, I.getX(k));
      }
      I.needsUpdate = true;
      continue;
    }
    const more = fit.out / wide;
    for (let k = 0; k < P.count; k++) {
      const across = inside(k);
      if (across === null || Math.abs(across) > wide + NEAR) continue;
      P.setXYZ(k, P.getX(k) - along[1] * across * more, P.getY(k) + (kind === 'render_wall' && P.getY(k) > y[1] - NEAR ? fit.up : 0), P.getZ(k) + along[0] * across * more);
      if (kind !== 'render_wall') U?.setX(k, U.getX(k) * (1 + more)); // the stones keep their size
    }
    P.needsUpdate = true;
  }
}
