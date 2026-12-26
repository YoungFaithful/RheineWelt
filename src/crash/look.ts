// What a blow leaves on a vehicle to be seen, worked out from the blow itself: apart from the points it costs
// (rules.ts), which a race may halve or stop. Pure.
import { isOn } from '../core/switches';
import { CRASH, DENT, type Damage, MARKS_MOST, type Mark, type What, type Zone } from './rules';

/** Metres one blow of this strength (m/s) pushes the sheet metal in: 2.5 cm at 10 km/h, 9 at 30, 15 at 50, 20 at 80, never more than the limit. */
export function depthOf(strength: number, what: What, mass: number): number {
  if (strength <= DENT.from) return 0;
  const hard = Math.sqrt(CRASH.hardness[what]);
  const weight = Math.min(1.1, Math.max(0.6, (CRASH.damage.normalMass / mass) ** 0.25)); // a bus gives less
  return DENT.limit * hard * weight * (1 - Math.exp(-(strength - DENT.from) / DENT.soft)) || 0;
}

/** Two dents in one place: deeper than each, less than both together, and small ones never add up to a wreck. */
export const deeper = (was: number, more: number, limit: number): number => Math.min(limit, Math.max(was, Math.min(Math.hypot(was, more), more * 2.2)));

export interface Hit {
  zone: Zone;
  strength: number;
  what: What;
  mass: number;
  /** Where, from the middle of the vehicle in its own axes: x to the right, z backwards; `half` = half its width and length. */
  at?: { x: number; z: number };
  half?: { x: number; z: number };
  /** Which way it was pushed, in the same axes, level and of length 1. */
  way?: { x: number; z: number };
  /** Metres between the outermost places of the contact, when known. */
  spread?: number | null;
}

/** Half the width of what is left by it, metres; 0 = flat, it presses the whole side or corner. */
const WIDE: Record<What, number> = { house: 0, wall: 0, rail: 0, block: 0.7, ground: 0, car: 0.75, lamp: 0.3, signal: 0.3, sign: 0.25, tree: 0.38, fence: 0.8, wood: 0.8, hedge: 0.9, bin: 0.45, bicycle: 0.4, glass: 0.8, thing: 0.6 };
/** The same blow goes deeper where it is narrow. */
const NARROW = 1.35;

const cm = (v: number): number => Math.round(v * 1000) / 1000;
/** The list with one more blow: one that lands where another did makes that one deeper and draws it to its own side, or `worn` would steer by the first blow alone (never along the car: the broken window would change); the oldest shallow one makes room. */
export function withMark(list: readonly Mark[] | undefined, m: Mark, limit: number): Mark[] {
  const out = [...(list ?? [])];
  const i = out.findIndex((o) => o.wide === m.wide && o.nx * m.nx + o.nz * m.nz > 0.9 && (m.wide === 0 || Math.hypot(o.x - m.x, o.z - m.z) < m.wide));
  const o = out[i];
  if (o) out[i] = { ...o, x: cm(o.x + ((m.x - o.x) * m.deep) / (o.deep + m.deep)), deep: cm(deeper(o.deep, m.deep, limit)) };
  else out.push({ x: cm(m.x), z: cm(m.z), nx: cm(m.nx), nz: cm(m.nz), deep: cm(Math.min(limit, m.deep)), wide: m.wide });
  if (out.length > MARKS_MOST) out.splice(out.reduce((least, o, k) => (o.deep < out[least]!.deep ? k : least), 0), 1);
  return out;
}

/** m/s from which a headlight breaks: near the corner at once, by a blow in the middle of the nose only when hard. */
const LAMP = { corner: 6, middle: 11 };
/** The headlight this blow breaks, or null. */
export function lampOf(hit: Hit): 'left' | 'right' | null {
  if (!hit.at || !hit.half || hit.what === 'hedge') return null;
  const [x, z] = [hit.at.x / hit.half.x, hit.at.z / hit.half.z];
  const corner = Math.abs(x) > 0.35;
  if (z > -0.8 || hit.strength < (corner ? LAMP.corner : LAMP.middle)) return null;
  return x < 0 ? 'left' : 'right';
}

/** `after` (the points counted already) with the marks of this blow. */
export function looksAfter(before: Damage | null, after: Damage, hit: Hit): Damage {
  const lamp = isOn('crashFeel') && !before?.lamp ? lampOf(hit) : null;
  if (lamp) after = { ...after, lamp };
  if (!isOn('clearDents')) return after;
  if (isOn('dentPlace') && hit.at && hit.way) {
    const { x: nx, z: nz } = hit.way;
    // square on, but only a corner of the house met it: a hollow
    const edge = !WIDE[hit.what] && typeof hit.spread === 'number' && hit.spread < 0.6 && Math.min(Math.abs(nx), Math.abs(nz)) < 0.2;
    const wide = edge ? 0.55 : WIDE[hit.what];
    const most = DENT.side + (DENT.limit - DENT.side) * Math.abs(nz); // from the side there is less room before the seats
    const deep = Math.min(most, depthOf(hit.strength, hit.what, hit.mass) * Math.sqrt(most / DENT.limit)) * (wide && wide < 0.5 ? NARROW : 1);
    return deep < 0.005 ? after : { ...after, marks: withMark(before?.marks, { ...hit.at, nx, nz, deep, wide }, most) };
  }
  const end = hit.zone === 'front' || hit.zone === 'rear';
  const limit = end ? DENT.limit : DENT.side;
  const deep = depthOf(hit.strength, hit.what, hit.mass) * (limit / DENT.limit);
  if (!deep) return after;
  return { ...after, bent: { ...before?.bent, [hit.zone]: Math.round(1e4 * deeper(before?.bent?.[hit.zone] ?? 0, deep, limit)) / 1e4 } };
}
