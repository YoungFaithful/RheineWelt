// What the police can see: a cone, a range by light and weather, and the time a glimpse needs to
// become a sighting. Pure; walls are the caller's business.

import { apart, headingTo, type Pose, type XZ } from '../../core/coords';

type EyeKind = 'car' | 'foot';
/** Metres; `lit` = at night, a vehicle with its lights on or somebody under a lamp. */
const SIGHT = {
  car: { deg: 110, day: 60, night: 35, lit: 60, bad: 25, near: 8, parked: 6 },
  foot: { deg: 120, day: 40, night: 18, lit: 40, bad: 15, near: 4, parked: 6 },
} as const;
/** Times as far on a motorway or expressway: nothing stands in the way, and at 160 km/h 60 m pass before a glimpse is a sighting. */
const OPEN = 2.5;

export interface Conditions {
  night: boolean;
  /** Fog or a downpour. */
  bad: boolean;
}

/** Fog (thick: 120 m) or a downpour (0.85 and up), not a snowfall (480 m) or common rain, which swells to 0.7. */
export const poorSight = (w: { rain: number; visibility: number }): boolean => w.visibility < 250 || w.rain > 0.78;

export interface Target extends XZ {
  lit: boolean;
  /** A car that has been standing with nobody visibly at the wheel. */
  parked: boolean;
  /** On a motorway or expressway. */
  open?: boolean;
}

export function sightRange(kind: EyeKind, c: Conditions, t: Pick<Target, 'lit' | 'parked' | 'open'>): number {
  const s = SIGHT[kind];
  if (t.parked) return c.bad ? s.parked / 2 : s.parked;
  if (c.bad) return s.bad;
  if (c.night && !t.lit) return s.night;
  return (c.night ? s.lit : s.day) * (t.open ? OPEN : 1);
}

/** Share of the range at which the target stands (0 = right here, 1 = at the edge), or null when it is outside. */
export function inView(eye: Pose, kind: EyeKind, t: Target, c: Conditions): number | null {
  const s = SIGHT[kind];
  const d = apart(t, eye);
  const range = sightRange(kind, c, t);
  if (d > range) return null;
  if (d <= s.near) return d / range;
  const off = Math.abs(angle(headingTo(eye, t) - eye.heading));
  return off <= (s.deg * Math.PI) / 360 ? d / range : null;
}

/** 0.4 s close up, 1 s at the edge of the range. */
const glimpseSeconds = (share: number): number => 0.4 + 0.6 * Math.min(1, Math.max(0, share));

/** Fills while the target is in view; full = seen. A post passing by does not lose it at once. */
export class Glimpse {
  fill = 0;
  seen = false;

  /** `keen`: how much faster than usual they notice. */
  update(dt: number, share: number | null, keen = 1): boolean {
    this.fill = share === null ? Math.max(0, this.fill - dt * 2) : Math.min(1, this.fill + (dt * keen) / glimpseSeconds(share));
    if (this.fill >= 1) this.seen = true;
    else if (this.fill <= 0) this.seen = false;
    return this.seen;
  }
}

export const angle = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
/** Turned from one heading towards another by a share of the way. */
export const turned = (from: number, to: number, share: number): number => angle(from + angle(to - from) * share);
