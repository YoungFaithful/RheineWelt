// The rules of riding along as a passenger: which train, tram or bus takes him, what comes next, when he may get out and where.
// It knows nothing of him: it keeps to its timetable. No three.js in here.
import type { Vec3 } from '../../../core/types';
import type { Bus } from '../../bus';
import { boxDistance, type Box } from '../../sim';
import { Train } from '../train';
import { samePlatform } from '../../../world/stations/plan';

/** Metres from the side of any coach at which one can get in, and metres the rail may be above or below him: most platforms are not raised, some track lies on a bank. Less than from a street under the bridge. */
const REACH = 6;
/** … and from anywhere on the platform it stands at: some are 12 m wide. */
const ACROSS = 14;
/** … and from a bus on the road. */
const AT_BUS = 3.4;
const LEVEL = 4;
const STILL = 0.3;
/** Seconds before it leaves the last stop at which everybody has to be out. */
const SHUTS = 1;
/** The front may be so far from its mark at a stop, metres. */
const MARK = 8;
/** Metres beside the train where he gets out. */
const ASIDE = 1.1;

export type Carrier = Train | Bus;

export interface SeatWorld {
  /** Trains, trams and buses near the player that are vehicles now. */
  vehicles(): readonly Carrier[];
  /** Height of what one stands on, null where there is nothing. */
  ground(x: number, z: number, nearY?: number): number | null;
}

export interface Halt {
  name: string;
  /** Metres to go; 0 while the train stands there. */
  metres: number;
  here: boolean;
  last: boolean;
  /** Where the platform is, if that is known. */
  side?: 'left' | 'right';
}

/** The stop a train or bus stands at, or its next one. */
export function haltOf(t: Carrier): Halt | null {
  if (!(t instanceof Train)) {
    const [next, ...more] = t.service!.stops;
    if (!next) return null;
    const here = t.v <= STILL && t.staying > 0;
    return { name: next.name ?? '', metres: here ? 0 : Math.max(0, next.s - t.s - t.nose), here, last: !more.length && next.name === t.service!.last, side: 'right' };
  }
  const marks = t.path.marks(t.kind.length);
  const stands = t.v <= STILL && t.staying > 0;
  // a stop is struck off its list when it leaves there, not when its front comes to the mark
  const due = t.service?.stops[0]?.s ?? Infinity;
  const i = marks.findIndex((m) => m.s > due - MARK);
  if (i < 0) return null;
  const metres = Math.max(0, marks[i]!.s - t.end);
  const here = stands && metres <= MARK;
  return { name: marks[i]!.name, metres: here ? 0 : metres, here, last: i === marks.length - 1, side: t.line.stops[i]!.side };
}

export class Seat {
  train: Carrier | null = null;
  /** The body he sits in. */
  body = 0;

  constructor(private world: SeatWorld) {}

  /** What stands at a stop beside him, and the body nearest to him. */
  offer(at: Vec3): { train: Carrier; body: number } | null {
    if (this.train) return null;
    let best: { train: Carrier; body: number } | null = null;
    let least = ACROSS;
    for (const train of this.world.vehicles()) {
      const rail = train.kind.rail;
      if (train.hand || train.loose || train.v > STILL || train.staying <= 0 || this.haltOf(train)?.last) continue;
      train.boxes().forEach((b, body) => {
        const d = boxDistance(b, at.x, at.z);
        if (d >= least || !b.solid || Math.abs((b.y ?? at.y) - at.y) > LEVEL || (rail ? d >= REACH && !this.across(at, b) : d >= AT_BUS)) return;
        [best, least] = [{ train, body }, d];
      });
    }
    return best;
  }

  /** Does the coach stand at the platform he is on? */
  private across(at: Vec3, b: Box): boolean {
    for (let f = 0.02; f < 1; f += 0.02) {
      const [x, z] = [at.x + (b.x - at.x) * f, at.z + (b.z - at.z) * f];
      // the first place beside the coach
      if (boxDistance(b, x, z) < ASIDE) return samePlatform(at.x, at.z, x, z);
    }
    return false;
  }

  board(train: Carrier, body: number): void {
    this.train = train;
    // nobody rides in the engine: he takes the coach next to it
    this.body = train.parts[body]!.id === 'loco' ? body + (body ? -1 : 1) : body;
    train.carries = true;
  }

  haltOf(t: Carrier): Halt | null {
    return haltOf(t);
  }

  /** The stop it stands at, or the next one; null = none is left. */
  halt(): Halt | null {
    return this.train && this.haltOf(this.train);
  }

  mayLeave(): boolean {
    return !!this.halt()?.here;
  }

  /** At the last stop everybody gets out, before the train goes on to turn; also when it is gone from the street. */
  mustLeave(): boolean {
    if (!this.train) return false;
    const { train } = this;
    if (!this.world.vehicles().includes(train) || train.loose) return true;
    const h = this.halt();
    // a bus gets the rest of its line only when the roads there are read
    if (!h && !(train instanceof Train)) return train.path.length - train.s - train.nose < 8 && train.v < STILL;
    return !h || (h.here && h.last && this.train.staying <= SHUTS);
  }

  /** Where he sits: the middle of his body, y = top of the rail. */
  place(): { x: number; y: number; z: number; heading: number; halfWidth: number } | null {
    const p = this.train?.parts[this.body];
    // a body that is turned round looks the other way: the direction of travel is the same for all
    return p ? { x: p.x, y: p.y, z: p.z, heading: p.heading, halfWidth: this.train!.kind.width / 2 } : null;
  }

  /** Beside his body, on the side of the platform; where the line does not say which, the higher ground, and the right if both are alike. */
  beside(): Vec3 | null {
    const b = this.place();
    if (!b) return null;
    const side = (k: number): Vec3 | null => {
      const [x, z] = [b.x + Math.cos(b.heading) * (b.halfWidth + ASIDE) * k, b.z - Math.sin(b.heading) * (b.halfWidth + ASIDE) * k];
      const y = this.world.ground(x, z, b.y + 1);
      return y === null ? null : { x, y, z };
    };
    const [right, left] = [side(1), side(-1)];
    if (!right || !left) return right ?? left ?? { x: b.x, y: b.y, z: b.z };
    const h = this.halt();
    const platform = h?.here ? h.side : undefined;
    if (platform) return platform === 'left' ? left : right;
    return left.y > right.y + 0.15 ? left : right;
  }

  leave(): Vec3 | null {
    const out = this.beside();
    if (this.train) this.train.carries = false;
    this.train = null;
    return out;
  }
}
