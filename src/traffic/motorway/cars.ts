// The motorway's traffic as the rest of the game knows vehicles: the picture draws them, near ones are solid, can be run
// into and are heard. An articulated lorry is two of them. Where they are says the simulation (sim.ts).
import { wrapAngle } from '../../people/gait';
import { streetColour } from '../../vehicles/palette';
import { hangOn, type Unit } from '../haulage';
import type { Path } from '../lanes';
import { Vehicle, type Kind } from '../sim';
import type { MotorKind } from './kinds';
import type { Pose } from './net';
import type { MotorwaySim } from './sim';

/** They follow no path of the town's. */
const NOWHERE = { points: [{ x: 0, z: 0, y: 0, s: 0, speed: 0 }], crossings: [], passed: [], edges: [], length: Infinity, at() {}, forget() {} } as unknown as Path;

const [f, r]: [Pose, Pose] = [{ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }];

export class Motorist extends Vehicle {
  override readonly guided = true;
  override readonly rigid: boolean;
  /** Among the vehicles of the town's traffic. */
  near = false;

  constructor(
    kind: Kind,
    colour: string | null,
    /** Its slot in the simulation, and the number it has there: another number = this one is gone. */
    readonly slot: number,
    readonly seed: number,
    /** Metres from the middle of the whole train back to the front and the rear point that lead this part. */
    private lead: number,
    private rest: number,
    /** Something hangs on it. */
    pulls: boolean,
    /** What this one hangs on, and how far behind its middle. */
    private on: Motorist | null = null,
    private hitch = 0,
  ) {
    super(kind, NOWHERE, 0, colour);
    this.rigid = pulls || !!on || !!kind.heavy;
  }

  /** Takes its place from the simulation; what it hangs on has done so before. */
  take(sim: MotorwaySim): void {
    const i = this.slot;
    const { front, rear } = this.kind;
    sim.spot(i, this.lead, f);
    sim.spot(i, this.rest, r);
    const base = front + rear;
    const [dx, dz] = [f.x - r.x, f.z - r.z];
    const heading = Math.atan2(-dx, -dz);
    // the wheels turn into the bend
    const turned = wrapAngle(heading - this.heading);
    const ds = sim.rolled[i]! - this.rolled;
    if (ds > 0.01 && this.shown) this.steer += (Math.max(-0.4, Math.min(0.4, (turned / ds) * base)) - this.steer) * Math.min(1, ds * 0.2);
    this.shown = true;
    this.heading = heading;
    if (this.on) {
      const at = hangOn(this.on, { hitch: this.hitch } as Unit, this.kind as Unit, heading);
      this.x = at.x;
      this.z = at.z;
    } else {
      this.x = r.x + (dx * rear) / base;
      this.z = r.z + (dz * rear) / base;
    }
    this.y = r.y + ((f.y - r.y) * rear) / base;
    this.pitch = Math.atan2(f.y - r.y, base);
    this.rolled = sim.rolled[i]!;
    this.v = sim.v[i]!;
    this.a = sim.a[i]!;
    this.braking = this.a < -1.1 || this.v < 0.5;
    this.turning = sim.turning[i]!;
  }
}

const pick = (of: readonly string[] | null, n: number): string | null => of && of[n % of.length]!;

/** The one or two vehicles of a slot. */
export function motorists(sim: MotorwaySim, i: number): Motorist[] {
  const { puller, trailer, hitch, length }: MotorKind = sim.kinds[sim.kind[i]!]!;
  const seed = sim.seed[i]!;
  const mid = -(length - puller.length) / 2;
  const own = puller.heavy ? pick(puller.colours, seed * 7) : puller.colours && streetColour(`motorway ${seed}`).hex;
  const first = new Motorist(puller, own, i, seed, mid - puller.front, mid + puller.rear, !!trailer);
  if (!trailer) return [first];
  // tractor and trailer of one haulier have one colour; a container or a caravan has its own
  const same = own !== null && !!trailer.colours?.includes(own);
  const at = mid + hitch;
  return [first, new Motorist(trailer, same ? own : pick(trailer.colours, seed * 11), i, seed, at, at - trailer.pin! + trailer.rear, false, first, hitch)];
}
