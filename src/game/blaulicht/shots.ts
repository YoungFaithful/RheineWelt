// Shots at the tyres (switch `tyreShots`): from four stars on, whoever sees the car from a patrol car or standing in the road
// takes aim for a moment and fires at a wheel. Never at people: nobody may be near the line, and only ever at a wheel. Pure.
import { apart, headingTo, type XZ } from '../../core/coords';
import type { Vec3 } from '../../core/types';
import type { Stage } from './rules';
import type { Unit } from './crew';
import { angle } from './sight';

export const SHOTS = {
  from: 4 as Stage,
  /** Metres to the car. */
  near: 7, far: 45,
  /** Seconds he aims, and until anybody aims again. */
  aim: 1.5, pause: 6,
  /** Seconds after the chase got that hot before the first one. */
  first: 5,
  /** Chance to hit when near and slow; what distance and speed (m/s) take from it. */
  hit: 0.75, byFar: 0.45, bySpeed: 0.012, least: 0.12,
  /** A car on this many flat tyres is left alone. */
  most: 2,
  /** Metres nobody may be beside the line, and radians beside his own way a driver can shoot. */
  room: 3, side: 1.1,
} as const;

export interface Target extends Vec3 {
  heading: number;
  speed: number;
  /** Middles of the four wheels in the car's own axes, x to the right, z backwards, and those that are flat. */
  wheels: readonly { x: number; z: number }[];
  flat: readonly number[];
}
export interface Shot {
  from: Vec3;
  /** Where it goes: a wheel, or the road beside it. */
  to: Vec3;
  /** The tyre it hit. */
  wheel: number | null;
}

/** Chance that a shot hits. */
export const chance = (metres: number, speed: number): number => Math.max(SHOTS.least, SHOTS.hit - (SHOTS.byFar * Math.max(0, metres - SHOTS.near)) / (SHOTS.far - SHOTS.near) - SHOTS.bySpeed * speed);

/** Where a wheel touches the road. */
export function wheelAt(t: Target, i: number): Vec3 {
  const { x, z } = t.wheels[i]!;
  const [s, c] = [Math.sin(t.heading), Math.cos(t.heading)];
  return { x: t.x + c * x + s * z, y: t.y + 0.25, z: t.z - s * x + c * z };
}

/** Metres of a point from the line between two others, seen from above; Infinity behind the first one. */
function beside(p: XZ, a: XZ, b: XZ): number {
  const [dx, dz] = [b.x - a.x, b.z - a.z];
  const k = ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1);
  // a miss flies on: some metres behind the car count too
  return k < 0 || k > 1.5 ? Infinity : Math.hypot(p.x - a.x - dx * k, p.z - a.z - dz * k);
}

export class Shooting {
  /** Who aims, and how long still. */
  aiming: { id: string; left: number; wheel: number } | null = null;
  private wait: number = SHOTS.first;

  constructor(private random: () => number = Math.random) {}

  rest(): void {
    this.aiming = null;
    this.wait = SHOTS.first;
  }

  /** The muzzle: at the window of the car, or in front of the officer's face. */
  private muzzle(u: Unit): Vec3 {
    const [s, c] = [Math.sin(u.heading), Math.cos(u.heading)];
    return u.kind === 'foot' ? { x: u.x - s * 0.7, y: u.y + 1.45, z: u.z - c * 0.7 } : { x: u.x - c * 1.0 - s * 0.5, y: u.y + 1.1, z: u.z + s * 1.0 - c * 0.5 };
  }

  private mayFire(u: Unit, t: Target, wheel: number, people: readonly XZ[], clear: (a: Vec3, b: Vec3) => boolean): boolean {
    const d = apart(u, t);
    if (!u.sees || (u.kind !== 'car' && u.kind !== 'foot') || d < SHOTS.near || d > SHOTS.far || Math.abs(u.y - t.y) > 5) return false;
    if (u.kind === 'car' && Math.abs(angle(headingTo(u, t) - u.heading)) > SHOTS.side) return false;
    const [from, to] = [this.muzzle(u), wheelAt(t, wheel)];
    return people.every((p) => beside(p, from, to) > SHOTS.room) && clear(from, { ...to, y: t.y + 0.9 });
  }

  /** `clear`: nothing solid between two points. Returns the shot that was fired in this step. */
  update(dt: number, stage: Stage, hunting: boolean, t: Target | null, units: readonly Unit[], people: readonly XZ[], clear: (a: Vec3, b: Vec3) => boolean): Shot | null {
    if (!hunting || stage < SHOTS.from || !t || t.flat.length >= SHOTS.most) {
      this.rest();
      return null;
    }
    const a = this.aiming;
    if (!a) {
      if ((this.wait -= dt) > 0) return null;
      this.wait = 0.4;
      const near = [...units].sort((p, q) => apart(p, t) - apart(q, t));
      for (const u of near) {
        // the wheel he sees best: the nearest one that still holds air
        const wheel = [0, 1, 2, 3].filter((i) => !t.flat.includes(i)).sort((i, j) => apart(wheelAt(t, i), u) - apart(wheelAt(t, j), u))[0]!;
        if (!this.mayFire(u, t, wheel, people, clear)) continue;
        this.aiming = { id: u.id, left: SHOTS.aim, wheel };
        break;
      }
      return null;
    }
    const u = units.find((k) => k.id === a.id);
    if (!u || !this.mayFire(u, t, a.wheel, people, clear)) {
      this.aiming = null;
      return null;
    }
    if ((a.left -= dt) > 0) return null;
    this.aiming = null;
    this.wait = SHOTS.pause;
    const hit = this.random() < chance(apart(u, t), t.speed);
    const at = wheelAt(t, a.wheel);
    const off = (): number => (0.6 + this.random()) * (this.random() < 0.5 ? -1 : 1);
    return { from: this.muzzle(u), to: hit ? at : { x: at.x + off(), y: t.y + 0.03, z: at.z + off() }, wheel: hit ? a.wheel : null };
  }
}
