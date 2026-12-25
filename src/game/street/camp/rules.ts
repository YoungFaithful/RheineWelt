// Camping, the rules without a picture: where one may pitch, when one wakes up, how a sausage is grilled.

export interface CampSite {
  id: string;
  name: string;
  /** The fire. */
  x: number;
  z: number;
  /** Compass bearing from the fire to the water. */
  water: number;
}

/** Flat, dry meadow near a track and near the water, each looked for in the world's own data. */
export const SITES: readonly CampSite[] = [
  { id: 'nordstrand', name: 'Unterbacher See, Nordstrand', x: 1546, z: -4906, water: 156 },
  { id: 'suedstrand', name: 'Unterbacher See, Südstrand', x: 860, z: -4610, water: 10 },
  { id: 'himmelgeist', name: 'Himmelgeister Rheinbogen', x: -4715, z: -2145, water: 259 },
  { id: 'itterdamm', name: 'Itterdamm, Himmelgeist', x: -3000, z: -495, water: 122 },
  { id: 'kaempe', name: 'Rheinufer in Benrath', x: -760, z: 140, water: 293 },
  { id: 'faehre', name: 'An der Fähre, Urdenbach', x: -1085, z: 2495, water: 283 },
  { id: 'volmerswerth', name: 'Rheinwiese Volmerswerth', x: -7865, z: -3625, water: 142 },
  { id: 'loerick', name: 'Rheinwiese Lörick', x: -9520, z: -11520, water: 53 },
];

/** Heading of the camp's own frame: its −z looks at the water. */
export const facing = (s: CampSite): number => (-s.water * Math.PI) / 180;

/** Metres in the camp's frame (x to the right, −z to the water), seen from the fire. */
export const LAYOUT = {
  tent: { x: -2.9, z: -2.2 },
  chair: { x: -0.9, z: 2.1 },
  crate: { x: -1.7, z: 1.7 },
  log: { x: 2.1, z: 0.3 },
  seat: { x: 0.9, z: 3.4 },
  car: { x: 4.3, z: -2.8 },
} as const;

export const place = (at: { x: number; z: number; heading: number }, local: { x: number; z: number }): { x: number; z: number } => {
  const [s, c] = [Math.sin(at.heading), Math.cos(at.heading)];
  return { x: at.x + c * local.x + s * local.z, z: at.z - s * local.x + c * local.z };
};

/** What keeps things off the pitches (trees by the street, parked cars, posts). */
export const campGround = (): { ax: number; az: number; bx: number; bz: number; r: number }[] => SITES.map((s) => ({ ax: s.x, az: s.z, bx: s.x, bz: s.z, r: 6 }));

/** Hours one can be woken at, in the order of the list. */
export const WAKE = [5, 7, 8, 9, 10, 12, 16, 18, 20, 22, 0] as const;

/**
 * The hour the alarm offers first, on the town's clocks. In the evening and at night the morning: seven, or the first full hour
 * with the sun up (at Christmas that is nine). By day the evening.
 */
export function wakeHour(now: number, sunUp: (hour: number) => boolean): number {
  if (now >= 5 && now < 17) return 20;
  for (let h = 7; h < 11; h++) if (sunUp(h)) return h;
  return 9;
}
export const nextWake = (hour: number): number => WAKE[(WAKE.indexOf(hour as (typeof WAKE)[number]) + 1) % WAKE.length]!;

/** Hours from `now` (hours since midnight before the first day) to the next time the clock shows `hour`; at least a quarter of an hour. */
export function hoursUntil(now: number, hour: number): number {
  const d = (((hour - now) % 24) + 24) % 24;
  return d < 0.25 ? d + 24 : d;
}

/** Steeper than this a tent does not stand, radians. */
export const LEVEL = (11 * Math.PI) / 180;
export function tilt(h: { front: number; back: number; left: number; right: number }, long: number, wide: number): number {
  return Math.atan(Math.hypot((h.front - h.back) / long, (h.left - h.right) / wide));
}

/** The one line why not now, or null. */
export const refusal = (s: { racing: boolean; job: boolean; chased: boolean }): string | null =>
  s.racing ? 'Mitten im Rennen zelten? Erst ins Ziel.' : s.job ? 'Erst den Job fertig machen. Dann Feierabend.' : s.chased ? 'Mit der Polizei im Nacken baust du kein Zelt auf.' : null;

/** Golden between these shares of the way from raw to charcoal. */
export const GOLD = [0.6, 0.86] as const;
export const SIDES = 6;
export type Side = 'pale' | 'gold' | 'burnt';

/** Three sausages with two sides each. One key turns the one over the fire; too soon it is pale, too late it is charcoal. */
export class Grill {
  /** How each side came out, in order. */
  readonly sides: Side[] = [];
  /** 0 = raw, 1 = charcoal: the side that lies in the heat now. */
  heat = 0;
  private pace: number;
  private flare = 0;
  constructor(private random: () => number = Math.random) {
    this.pace = this.next();
  }
  private next(): number {
    return 1 / (2.4 + this.random() * 1.6 - this.sides.length * 0.12);
  }
  get golden(): number {
    return this.sides.filter((s) => s === 'gold').length;
  }
  get over(): boolean {
    return this.sides.length >= SIDES;
  }
  /** The fat has caught fire: it goes twice as fast. */
  get flaring(): boolean {
    return this.flare > 0;
  }
  /** Returns 'burnt' when nobody turned it in time. */
  step(dt: number): Side | null {
    if (this.over) return null;
    this.flare -= dt;
    if (this.flare < -1 && this.random() < dt * 0.35) this.flare = 0.5;
    this.heat += dt * this.pace * (this.flaring ? 1.9 : 1);
    return this.heat >= 1 ? this.done('burnt') : null;
  }
  turn(): Side | null {
    return this.over ? null : this.done(this.heat < GOLD[0] ? 'pale' : this.heat <= GOLD[1] ? 'gold' : 'burnt');
  }
  private done(side: Side): Side {
    this.sides.push(side);
    this.heat = 0;
    this.pace = this.next();
    this.flare = 0;
    return side;
  }
}
