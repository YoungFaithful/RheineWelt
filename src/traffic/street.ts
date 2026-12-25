// One step of everything that moves in the street besides the player, in the order that keeps cars
// and people apart: people see the cars where they are now and move, then the cars see the people
// where they are now and move. Each side refuses a step into the other.
import type { MovingBox } from '../people/sense';
import { gapBetween } from './bodies';
import type { Body, Person } from './sim';

/** Everybody within this of the player is braked for: farther than people are ever seen (REACH in src/people/walkers.ts). */
export const PEOPLE = 260;

interface Moves {
  update(dt: number): void;
}
type Near<T> = (x: number, z: number, radius: number) => T[];
export interface Street {
  walkers: (Moves & { near: Near<Person>; setBoxes(boxes: readonly MovingBox[]): void; setOthers(people: readonly Person[]): void }) | null;
  signals?: Moves | null;
  traffic: (Moves & { near: Near<Body & { y: number }>; more?(): Body[]; rivals?(): readonly Body[]; setOthers(bodies: readonly Body[], people: readonly Person[]): void }) | null;
  cyclists?: (Moves & { near: Near<Person> }) | null;
  /** The police (src/game/blaulicht/), who drive by their own rules. */
  patrol?: { units: readonly { id?: string; blue?: boolean; kind: string; x: number; y: number; z: number; heading: number; speed: number }[]; setPeople(people: readonly Person[]): void } | null;
}

/** The boxes of the police: a car, and their motorbike. */
export const patrolSize = (bike: boolean): { halfLength: number; halfWidth: number } => (bike ? { halfLength: 1.1, halfWidth: 0.4 } : { halfLength: 2.35, halfWidth: 0.95 });

export function stepStreet(dt: number, at: { x: number; z: number }, { walkers, signals, traffic, cyclists, patrol }: Street): void {
  const units = patrol?.units ?? [];
  const cars = units.filter((u) => u.kind === 'car' || u.kind === 'block' || u.kind === 'bike').map((u) => ({
    x: u.x, y: u.y, z: u.z, heading: u.heading, speed: u.speed, ...patrolSize(u.kind === 'bike'), police: true,
  }));
  const officers: Person[] = units.filter((u) => u.kind === 'foot').map((u) => ({ x: u.x, y: u.y, z: u.z, radius: 0.35 }));
  if (walkers) {
    walkers.setBoxes([...(traffic?.near(at.x, at.z, PEOPLE) ?? []), ...(traffic?.more?.() ?? []), ...cars]);
    walkers.setOthers([...(cyclists?.near(at.x, at.z, PEOPLE) ?? []), ...officers]);
    walkers.update(dt);
  }
  signals?.update(dt);
  traffic?.setOthers(cars, officers);
  traffic?.update(dt);
  cyclists?.update(dt);
  if (!units.length) return void stood.clear();
  patrol!.setPeople([...(walkers?.near(at.x, at.z, PEOPLE) ?? []), ...(cyclists?.near(at.x, at.z, PEOPLE) ?? []), ...(traffic ? outlines(dt, units, cars, traffic) : [])]);
}

/** Metres round a patrol car in which it sees the traffic. */
const AHEAD = 45;
/** Seconds a patrol car stands behind the traffic before it takes no notice of it for a while: in a chase, else. */
const PATIENCE = [15, 45] as const;
const PAST = 4;
/** Seconds each patrol car has been standing; below zero: it takes no notice. */
const stood = new Map<string, number>();

const level = (a: { y?: number }, b: { y?: number }): boolean => a.y === undefined || b.y === undefined || Math.abs(a.y - b.y) < 2.5;

/** The police brake for people, which are points: so the traffic and the rivals of a race near them are given to them as the outlines of its vehicles. */
function outlines(dt: number, units: NonNullable<Street['patrol']>['units'], cars: readonly Body[], traffic: { near: Near<Body & { y: number }>; rivals?(): readonly Body[] }): Person[] {
  const out = new Set<Body>();
  for (const u of units) {
    if (u.kind !== 'car' && u.kind !== 'bike') continue;
    const id = u.id ?? '';
    let t = Math.abs(u.speed) > 0.3 ? Math.min(0, (stood.get(id) ?? 0) + dt) : (stood.get(id) ?? 0) + dt;
    if (t > PATIENCE[u.blue ? 0 : 1]) t = -PAST;
    stood.set(id, t);
    if (t < 0) continue;
    const near: Body[] = [...traffic.near(u.x, u.z, AHEAD), ...(traffic.rivals?.() ?? []).filter((b) => Math.hypot(b.x - u.x, b.z - u.z) < AHEAD)];
    // inside one already: out of it first, not braking for the next one meanwhile
    const me = { ...u, ...patrolSize(u.kind === 'bike') };
    if (!near.some((b) => level(u, b) && gapBetween(me, b) <= 0)) for (const b of near) out.add(b);
  }
  return [...out].filter((b) => !cars.some((c) => level(c, b) && gapBetween(c, b) <= 0)).flatMap((b) => {
    const [s, c] = [Math.sin(b.heading), Math.cos(b.heading)];
    const points: Person[] = [];
    const n = Math.ceil(b.halfLength / 0.6);
    for (let i = -n; i <= n; i++) {
      const v = (i / n) * b.halfLength;
      for (const u of Math.abs(i) === n ? [-b.halfWidth, 0, b.halfWidth] : [-b.halfWidth, b.halfWidth]) points.push({ x: b.x + c * u + s * v, z: b.z - s * u + c * v, y: b.y, radius: 0 });
    }
    return points;
  });
}
