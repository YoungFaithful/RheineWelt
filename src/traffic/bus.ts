// The buses of the lines: driven like every vehicle of the traffic; the long one bends at its joint.
import type { GroundAt } from '../core/types';
import type { Path } from './lanes';
import { Vehicle, type Box, type Kind, type Service } from './sim';
import { LENGTH, part, type Part, type Stock } from './stock/parts';

/** Metres from the front end to the front axle, and from there to the second one. */
const OVERHANG = 2.7;
const BASE = 5.9;
/** From the second axle to the joint, and from there to the last axle. */
const JOINT = LENGTH.bus_front - OVERHANG - BASE;
const REAR = 4.75;
/** How strongly the last axle steers along, 0 to 1. */
const STEERS = 0.5;

const kind = (id: string, length: number): Kind => ({ id, share: 0, length, width: 2.55, height: 3.05, front: BASE / 2, rear: BASE / 2, back: length / 2 - OVERHANG - BASE / 2, pull: 1, colours: null });
export const BUS = kind('bus_12m', LENGTH.bus);
export const LONG_BUS = kind('bus_18m', LENGTH.bus_front + LENGTH.bus_rear);

export class Bus extends Vehicle implements Stock {
  readonly parts: Part[];
  readonly display: string;
  /** Where the last axle is; it is pulled along. */
  private tx = 0;
  private tz = 0;
  private known = false;

  /** `from`: metres along the way where its front axle is at first; stops before that are done. */
  constructor(kind: Kind, path: Path, service: Service, from = 0) {
    super(kind, path, Math.max(from, kind.length - OVERHANG + 1), null, { ...service, stops: service.stops.filter((q) => q.s > from + OVERHANG + 1) });
    this.parts = kind === LONG_BUS ? [part('bus_front'), part('bus_rear')] : [part('bus')];
    this.display = [service.line, service.to].filter(Boolean).join(' ');
  }

  override place(ds: number, groundAt: GroundAt): void {
    super.place(ds, groundAt);
    const [dx, dz] = [-Math.sin(this.heading), -Math.cos(this.heading)];
    const [first, second] = this.parts;
    const ahead = BASE / 2 + OVERHANG - LENGTH[first!.id] / 2;
    Object.assign(first!, { x: this.x + dx * ahead, z: this.z + dz * ahead, y: this.y + Math.tan(this.pitch) * ahead, heading: this.heading, pitch: this.pitch });
    if (!second) return;
    const back = BASE / 2 + JOINT;
    const [jx, jz, jy] = [this.x - dx * back, this.z - dz * back, this.y - Math.tan(this.pitch) * back];
    if (!this.known) Object.assign(this, { tx: jx - dx * REAR, tz: jz - dz * REAR, known: true });
    const len = Math.hypot(jx - this.tx, jz - this.tz) || 1;
    let [ux, uz] = [(jx - this.tx) / len, (jz - this.tz) / len];
    // the last axle steers a little against the bend, or it would cut the corner and take a post with it
    const out = Math.sin(this.heading - Math.atan2(-ux, -uz)) * STEERS * ds;
    const [wx, wz] = [jx - ux * REAR - uz * out, jz - uz * REAR + ux * out];
    const far = Math.hypot(jx - wx, jz - wz);
    [ux, uz] = [(jx - wx) / far, (jz - wz) / far];
    this.tx = jx - ux * REAR;
    this.tz = jz - uz * REAR;
    const [s, on] = [Math.max(this.path.points[0]!.s, this.s - BASE - JOINT - REAR), { x: 0, z: 0, y: null as number | null }];
    this.path.at(s, on); // on a bridge its own height, not that of the ground below
    const pitch = Math.atan2(jy - (on.y ?? this.path.onGround(s, groundAt(this.tx, this.tz)) ?? jy), REAR);
    const half = LENGTH.bus_rear / 2;
    Object.assign(second, { x: jx - ux * half, z: jz - uz * half, y: jy - Math.tan(pitch) * half, heading: Math.atan2(-ux, -uz), pitch });
  }

  protected override keep(): number[] {
    return [...super.keep(), this.tx, this.tz];
  }

  protected override restore(k: readonly number[], groundAt: GroundAt): void {
    super.restore(k, groundAt);
    [this.tx, this.tz] = k.slice(-2) as [number, number];
    this.place(0, groundAt);
  }

  override boxes(): Box[] {
    const { width, height } = this.kind;
    return this.parts.map((p) => ({ x: p.x, y: p.y, z: p.z, heading: p.heading, halfLength: LENGTH[p.id] / 2, halfWidth: width / 2, speed: this.v, height, solid: true, model: p.id }));
  }
}
