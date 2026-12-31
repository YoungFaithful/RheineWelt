// The doors of the modelled U-line car (switch `railBodies`): two on each side of a half, each with a button on both posts.
// While the train stands at its stop those on the side of the platform are free and their rings are green; one that is asked
// for opens, shuts again after a while and in any case before the train leaves. No three.js in here.
import { isOn } from '../../core/switches';
import type { Part } from './parts';

/** Middles of the doors along a half, its two buttons beside each, and the place where a leaf turns (tools/assets/vehicles/trams/lightrail.py). */
export const DOORS = [-1.1, 3.3] as const;
export const BUTTON = { beside: 0.78, out: 1.32 };
/** So much nearer to the middle lie the buttons of the room a passenger looks round in (rails/ride/coach.ts). */
export const INSIDE = 0.1;
export const LEAF = { out: 1.262, from: 0.655, wide: (80 * Math.PI) / 180 };

/** Seconds a leaf needs, seconds a door stays open, and seconds before the train leaves at which all shut. */
const MOVES = 1.1;
const STAYS = 9;
const SHUTS = 1.8;
/** Metres from which one reaches a button, and up or down from the floor he stands on to the rail. */
const REACH = 1.5;
const LEVEL = 2;

export type Light = 'locked' | 'free' | 'open';
/** What the doors have to know of a train. */
export interface Standing {
  readonly parts: readonly Part[];
  readonly v: number;
  readonly staying: number;
}
/** Side of the body as it is drawn: 1 = its right. */
interface Door {
  side: 1 | -1;
  at: number;
  /** 0 = shut, 1 = open. */
  open: number;
  /** Seconds it will still stay open. */
  left: number;
}
interface State {
  free: { 1: boolean; [-1]: boolean };
  doors: Door[];
}

const states = new WeakMap<Part, State>();
export const hasDoors = (p: Pick<Part, 'id'>): boolean => (p.id === 'u_front' || p.id === 'u_rear') && isOn('railBodies') && isOn('tramModels');
const stateOf = (p: Part): State => {
  let s = states.get(p);
  if (!s) states.set(p, (s = { free: { 1: false, [-1]: false }, doors: ([1, -1] as const).flatMap((side) => DOORS.map((at) => ({ side, at, open: 0, left: 0 }))) }));
  return s;
};

/** For the picture: every door of a half, and what the ring round its buttons shows; none for a body whose doors are a part of itself. */
export function doorsOf(p: Part): readonly (Readonly<Door> & { light: Light })[] {
  if (!hasDoors(p)) return [];
  const s = stateOf(p);
  return s.doors.map((d) => ({ ...d, light: d.left > 0 ? 'open' : s.free[d.side] ? 'free' : 'locked' }));
}

/** Moves the doors of a train on. `side` = where the platform is as the train travels; undefined = both sides are free. */
export function stepDoors(t: Standing, dt: number, side?: 'left' | 'right'): void {
  const free = t.v < 0.3 && t.staying > SHUTS;
  for (const p of t.parts) {
    if (!hasDoors(p)) continue;
    const s = stateOf(p);
    for (const k of [1, -1] as const) s.free[k] = free && (!side || (k === 1) === ((side === 'right') !== p.back));
    for (const d of s.doors) {
      d.left = s.free[d.side] ? Math.max(0, d.left - dt) : 0;
      d.open = Math.min(1, Math.max(0, d.open + ((d.left > 0 ? 1 : -1) * dt) / MOVES));
    }
  }
}

/** The free door whose button is nearest to somebody on foot, null = none within `reach`. */
export function doorAt(t: Standing, at: { x: number; y: number; z: number }, reach = REACH): { part: Part; door: Readonly<Door>; press: () => void } | null {
  let best: { part: Part; door: Door; state: State } | null = null;
  let least = reach;
  for (const part of t.parts) {
    if (!hasDoors(part) || Math.abs(at.y - part.y) > LEVEL) continue;
    const turn = part.heading + (part.back ? Math.PI : 0);
    const [dx, dz, sin, cos] = [at.x - part.x, at.z - part.z, Math.sin(turn), Math.cos(turn)];
    const [x, z] = [dx * cos - dz * sin, dx * sin + dz * cos];
    const state = stateOf(part);
    for (const door of state.doors) {
      if (!state.free[door.side]) continue;
      // before the door itself he is as near as at its post
      const d = Math.hypot(x - door.side * BUTTON.out, Math.max(0, Math.abs(z - door.at) - BUTTON.beside));
      if (d < least && x * door.side > 0) [best, least] = [{ part, door, state }, d];
    }
  }
  return best && { part: best.part, door: best.door, press: () => void (best!.door.left = STAYS) };
}
