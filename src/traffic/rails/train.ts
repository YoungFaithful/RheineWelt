// The rail vehicles: a row of bodies on one track, driven by the same rules as the cars.
import type { GroundAt } from '../../core/types';
import { Vehicle, boxDistance, type Box, type Kind, type Service } from '../sim';
import { COLLECTOR, LENGTH, part, reachAt, type Part, type PartId, type Stock } from '../stock/parts';
import type { RailLine, RailPath } from './path';

/** Metres from the middle of a body to where it sits on the track: bogies of the coaches; a tram is held at its joints. */
const PIVOT: Partial<Record<PartId, number>> = { loco: 4.25, coach: 8.75, control: 8.75 };
/** Metres from the front end to the point the driving rules count from. */
const NOSE = 2;

export interface Formation {
  kind: Kind;
  bodies: readonly { id: PartId; back?: boolean }[];
  /** Seconds at a stop. */
  stay: number;
  /** How often it is chosen among those of its line. */
  share: number;
}

function formation(id: string, rail: 'tram' | 'sbahn', share: number, stay: number, bodies: Formation['bodies'], more: Pick<Kind, 'width' | 'height' | 'pull'>): Formation {
  const length = bodies.reduce((n, p) => n + LENGTH[p.id], 0);
  return { bodies, stay, share, kind: { ...more, id, share: 0, length, front: length / 2 - NOSE, rear: length / 2 - NOSE, back: 0, colours: null, rail } };
}

/** The long low-floor tram of 2000: seven bodies, 40 m, one direction. */
export const LOW = formation('tram_low', 'tram', 0.62, 12, [{ id: 'low_head' }, { id: 'low_short' }, { id: 'low_long' }, { id: 'low_mid' }, { id: 'low_long' }, { id: 'low_short' }, { id: 'low_tail', back: true }], { width: 2.4, height: 3.6, pull: 1 });
/** The old articulated one: three bodies, 26 m. */
export const OLD = formation('tram_old', 'tram', 0.28, 14, [{ id: 'old_front' }, { id: 'old_middle' }, { id: 'old_rear', back: true }], { width: 2.35, height: 3.2, pull: 0.85 });
/** Two high-floor cars coupled, 56 m: what runs on the U lines through the tunnel. */
const CAR = [{ id: 'u_front' }, { id: 'u_rear', back: true }] as const;
export const PAIR = formation('tram_pair', 'tram', 1, 22, [...CAR, ...CAR], { width: 2.65, height: 3.4, pull: 0.9 });
/** One from after 2005: five bodies, 30 m. */
export const NEW = formation('tram_new', 'tram', 0.1, 12, [{ id: 'new_head' }, { id: 'new_short' }, { id: 'new_long' }, { id: 'new_short' }, { id: 'new_head', back: true }], { width: 2.4, height: 3.6, pull: 1.05 });
const COACHES = { width: 2.87, height: 3.9, pull: 0.7 };
const PULLED = formation('sbahn', 'sbahn', 1, 20, [{ id: 'loco' }, { id: 'coach' }, { id: 'coach', back: true }, { id: 'control', back: true }], COACHES);
const PUSHED = formation('sbahn', 'sbahn', 1, 20, [{ id: 'control' }, { id: 'coach' }, { id: 'coach', back: true }, { id: 'loco', back: true }], COACHES);

/** What runs on a line. The railway's engine is at the Cologne end: it pulls one way and pushes the other. */
const SOUTH: readonly string[] = ['Köln', 'Aachen', 'Koblenz', 'Langenfeld', 'Solingen', 'Düsseldorf']; // Düsseldorf: it comes in from the north or west and ends here
export const formationsOf = (line: RailLine): readonly Formation[] => (line.under ? [PAIR] : line.kind === 'tram' ? [LOW, OLD, NEW] : [SOUTH.includes(line.to) ? PULLED : PUSHED]);

export class Train extends Vehicle implements Stock {
  declare path: RailPath;
  readonly parts: Part[];
  /** Goes on with the tram of the other direction when it turns round. */
  fleet = this.id;
  readonly display: string;

  constructor(
    readonly line: RailLine,
    readonly formation: Formation,
    path: RailPath,
    /** Metres of the front end. */
    front: number,
    service: Service,
    private loaded: (x: number, z: number) => boolean = () => true,
  ) {
    super(formation.kind, path, front - NOSE, null, service);
    this.display = `${line.ref} ${line.to}`;
    this.parts = formation.bodies.map((b) => part(b.id, b.back, false));
    this.place(0);
  }

  /** Metres of the front end. */
  get end(): number {
    return this.s + this.nose;
  }

  /** Every body sits on the track with both its bogies or joints. */
  override place(ds: number): void {
    const [a, b] = [{ x: 0, z: 0, y: 0 as number | null }, { x: 0, z: 0, y: 0 as number | null }];
    let u = this.end;
    for (const p of this.parts) {
      const half = LENGTH[p.id] / 2;
      const pivot = PIVOT[p.id] ?? half;
      this.path.at(u - half + pivot, a);
      this.path.at(u - half - pivot, b);
      const [dx, dz, dy] = [a.x - b.x, a.z - b.z, a.y! - b.y!];
      const [x, z] = [(a.x + b.x) / 2, (a.z + b.z) / 2];
      Object.assign(p, { x, z, y: (a.y! + b.y!) / 2, heading: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)), shown: this.loaded(x, z) });
      if (p.id === 'u_front') p.reach = reachAt(this.line.under, u - half - COLLECTOR.u_front!);
      u -= half * 2;
    }
    // the driving rules look from the front body
    const { x, y, z, heading, pitch } = this.parts[0]!;
    Object.assign(this, { x, y, z, heading, pitch });
    this.rolled += ds;
  }

  protected override restore(k: readonly number[], groundAt: GroundAt): void {
    super.restore(k, groundAt);
    this.place(0);
  }

  override boxes(): Box[] {
    const { width, height } = this.kind;
    return this.parts.map((p) => ({ x: p.x, y: p.y, z: p.z, heading: p.heading, halfLength: LENGTH[p.id] / 2, halfWidth: width / 2, speed: this.v, height, solid: p.shown, model: p.id, turned: p.back }));
  }

  /** Metres from a point to its nearest body. */
  away(x: number, z: number): number {
    return Math.min(...this.boxes().map((b) => boxDistance(b, x, z)));
  }

  /** Somebody on foot or the player's car is on the track: the bell or the horn sounds. */
  get warns(): boolean {
    return this.staying <= 0 && (this.reason === 'person' || (this.reason === 'ahead' && !this.behind && this.ahead.gap < 40));
  }
}
