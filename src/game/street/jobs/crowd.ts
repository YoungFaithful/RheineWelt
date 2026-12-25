// Who waits at the next stop of a line: a few people beside the mark, off the lane, so that it reads as a stop from afar.
import type { WorldApi } from '../../../core/types';
import type { Figure } from '../../../people/figure';
import type { Waiting } from './work';

/** What it needs of the walkers (src/people/walkers.ts). */
export interface People {
  stand(id: string, spots: readonly { x: number; z: number; heading: number }[]): void;
  standDown(id: string): void;
  handOver(id: string, most: number): { figure: Figure; x: number; z: number; heading: number }[];
  /** Free ground for somebody there. */
  room(x: number, z: number, y: number, boxes: readonly never[]): boolean;
}

/** Metres back from the nose, one for each of them. */
const BACK = [0.4, 1.5, 3.4, 4.6, 6.8];
/** Metres to the right of the mark: past the side of a bus or a tram, and as far as a platform may be. */
const SIDE = { from: 2, to: 6.5, step: 0.5 };
/** Metres to the kerb. */
const KERB = 0.6;

/** Their places; empty = the ground is not there yet, or no free place. */
export function crowdAt(world: Pick<WorldApi, 'standAt' | 'roadLiftAt'>, people: Pick<People, 'room'>, at: Partial<Waiting> & { x: number; z: number }): { x: number; z: number; heading: number }[] {
  const h = at.heading;
  if (h === undefined) return [];
  const [fx, fz, rx, rz] = [-Math.sin(h), -Math.cos(h), Math.cos(h), -Math.sin(h)];
  return BACK.flatMap((back, i) => {
    for (let side = SIDE.from; side <= SIDE.to; side += SIDE.step) {
      // the lane, and the step from it
      const lane = (d: number): boolean => world.roadLiftAt(at.x - fx * back + rx * d, at.z - fz * back + rz * d) > 0;
      if (lane(side) || lane(side - KERB) || lane(side + KERB)) continue;
      const out = side + (i % 2) * 0.4;
      const [x, z] = [at.x - fx * back + rx * out, at.z - fz * back + rz * out];
      const y = world.standAt(x, z);
      if (y !== null && !lane(out) && people.room(x, z, y, [])) return [{ x, z, heading: h + Math.PI / 2 + (i % 3 - 1) * 0.4 }];
    }
    return [];
  });
}
