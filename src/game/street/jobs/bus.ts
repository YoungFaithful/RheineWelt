// The bus on the road as a vehicle of a line (`LineVehicle`), and the turns of 2005 it can drive
// (lines.json, made by tools/jobs/lines.py), as far as they lie in the loaded world.
import { onGround, type Roads } from './addresses';
import { awayFrom, carryOn, wayBack } from './carry';
import type { LineTurn, LineVehicle } from './line';
import data from '@region/content/jobs/lines.json';

interface RawTurn {
  ref: string;
  to: string;
  ring: boolean;
  /** `h`: heading of the way there. */
  stops: { name: string; x: number; z: number; h: number; s: number }[];
  /** x0, z0, x1, z1, … */
  line: number[];
}
export interface BusStop {
  name: string;
  x: number;
  z: number;
  s: number;
  side: 'right';
  heading: number;
  due?: number;
}
export interface BusTurn extends LineTurn {
  mode: 'bus';
  stops: BusStop[];
  line: readonly number[];
  /** Taken over on the way: where that was. */
  from?: { x: number; z: number; s: number };
}
export const RAW_TURNS = data.turns as readonly RawTurn[];

/** Front to rear, and from the middle of the (front) body to the nose, by kind of vehicle: the 12 m bus and the jointed one. */
export const BUSES: Readonly<Record<string, { length: number; nose: number }>> = { bus_12m: { length: 12, nose: 6 }, bus: { length: 17.9, nose: 5.2 } };
/** Lines through streets that are tight for the jointed bus (Stralsunder Straße): the short one stands ready there. */
const TIGHT = ['778', '779'];
export const busOf = (ref?: string): 'bus' | 'bus_12m' => (ref !== undefined && TIGHT.includes(ref) ? 'bus_12m' : 'bus');
/** Fewer stops than this are no turn. */
const LEAST = 4;

export function pointAt(line: readonly number[], s: number): { x: number; z: number } {
  for (let i = 0; i + 3 < line.length; i += 2) {
    const [ax, az, bx, bz] = [line[i]!, line[i + 1]!, line[i + 2]!, line[i + 3]!];
    const len = Math.hypot(bx - ax, bz - az);
    if (s <= len && len > 0) return { x: ax + ((bx - ax) * s) / len, z: az + ((bz - az) * s) / len };
    s -= len;
  }
  return { x: line[line.length - 2]!, z: line[line.length - 1]! };
}

function wayOnGround(world: Roads, line: readonly number[], from: number, to: number): boolean {
  for (let i = 0, s = 0; i + 3 < line.length && s < to; i += 2) {
    const [a, b] = [{ x: line[i]!, z: line[i + 1]! }, { x: line[i + 2]!, z: line[i + 3]! }];
    s += Math.hypot(b.x - a.x, b.z - a.z);
    if (s > from && !onGround(world, a, b)) return false;
  }
  return true;
}

/** The turns in this world: the longest piece within its bounds with ground all along, stops at the kerb; a stop away from every road (inside a station loop) is left out. */
export function busTurns(world: Roads, raw: readonly RawTurn[] = RAW_TURNS): BusTurn[] {
  const b = world.bounds;
  return raw.flatMap((t): BusTurn[] => {
    let best: RawTurn['stops'] = [];
    let piece: RawTurn['stops'] = [];
    for (const s of t.stops) {
      if (s.x > b.x0 + 60 && s.x < b.x1 - 60 && s.z > b.z0 + 60 && s.z < b.z1 - 60 && onGround(world, s)) {
        const last = piece[piece.length - 1];
        if (last && !wayOnGround(world, t.line, last.s, s.s)) piece = [];
        piece.push(s);
      } else piece = [];
      if (piece.length > best.length) best = [...piece];
    }
    const stops = best.flatMap((s): BusStop[] => {
      const r = world.nearestRoad(s.x, s.z, { for: 'car', maxDistance: 12 });
      if (!r) return [];
      const out = Math.max(0.8, r.width / 2 - 1.6);
      // to the right of the way
      return [{ name: s.name, x: r.x + Math.cos(s.h) * out, z: r.z - Math.sin(s.h) * out, s: s.s, side: 'right', heading: s.h }];
    });
    return stops.length < LEAST ? [] : [{ ref: t.ref, to: t.to, mode: 'bus', length: BUSES[busOf(t.ref)]!.length, stops, line: t.line }];
  });
}

/** What the road bus needs from the game. */
export interface Wheel {
  /** The bus he sits in: middle of its (front) body, its kind, and the line on its display if it came from the traffic; null = he sits in none. */
  bus(): { x: number; z: number; heading: number; kind: string; line?: string; to?: string } | null;
  /** m/s. */
  speed(): number;
  /** It stands and has no pull while the doors are open; called every step. */
  still(): void;
  /** The lamp ahead: metres from this point to its stop line (negative: past it) and whether it is red. `id` = the same crossing. */
  lamp?(x: number, z: number, heading: number): { id: unknown; before: number; red: boolean } | null;
}

/** Seconds a door takes. */
const DOOR = 1;
/** So far from its line the bus is no longer on it, metres. */
const LOST = 250;
/** Or farther than this for so many seconds of driving. */
const BESIDE = { metres: 60, seconds: 60 };
/** Metres past the stop line that count as having gone through. */
const THROUGH = 3;
const apart = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);

export class RoadBus implements LineVehicle {
  private turn: BusTurn | null = null;
  private n = 0;
  /** He has been at the stop he makes for. */
  private been = false;
  private door: ReturnType<LineVehicle['doorState']> = 'closed';
  private moves = 0;
  private held = false;
  private lamp: { id: unknown; before: number } | null = null;
  private red = false;
  /** Seconds driven beside the line. */
  private strayed = 0;
  /** The way of the line to the stop, where cars would go another; null = the usual one leads there. */
  private along: { x: number; z: number }[] | null = null;

  constructor(
    private world: Roads,
    private wheel: Wheel,
    private all: readonly BusTurn[],
  ) {}

  /** Of the bus he sits in; else of the one that stands ready for this line. */
  length(ref?: string): number {
    return BUSES[this.wheel.bus()?.kind ?? busOf(ref)]!.length;
  }

  /** Those with a stop within reach that leave enough stops after it, the nearest first. */
  turns(): BusTurn[] {
    const at = this.wheel.bus();
    if (!at) return [];
    const list: { turn: BusTurn; d: number }[] = [];
    for (const t of this.all) {
      let [best, least] = [-1, 500];
      t.stops.forEach((s, i) => {
        if (i <= t.stops.length - LEAST && apart(s, at) < least) [best, least] = [i, apart(s, at)];
      });
      if (best >= 0) list.push({ turn: { ...t, length: this.length(), stops: t.stops.slice(best) }, d: least });
    }
    return list.sort((a, b) => a.d - b.d).map((t) => t.turn);
  }

  onward(): BusTurn | null {
    const [at, nose] = [this.wheel.bus(), this.nose()];
    return at?.line && nose ? carryOn(this.world, { ...at, line: at.line }, nose) : null;
  }

  back(turn: LineTurn): BusTurn | null {
    const [at, nose] = [this.wheel.bus(), this.nose()];
    return at && nose ? wayBack(this.world, { ref: turn.ref, to: turn.to, kind: at.kind }, nose) : null;
  }

  lost(): boolean {
    const p = this.nose();
    return !!p && !!this.turn && (this.strayed > BESIDE.seconds || awayFrom(this.turn.line, p.x, p.z) > LOST);
  }

  begin(turn: LineTurn | null): void {
    this.turn = turn as BusTurn | null;
    this.n = 0;
    this.lamp = null;
    this.red = this.been = this.held = false;
    this.door = 'closed';
    this.moves = this.strayed = 0;
    this.along = null;
  }

  next(n: number): void {
    this.n = n;
    this.been = false;
    const { turn } = this;
    this.along = turn && (n > 0 || turn.from) && !leadsAlong(this.world, turn, n) ? lineTo(turn, n) : null;
  }

  path(): { x: number; z: number }[] | null {
    return this.along;
  }

  driven(): boolean {
    return this.wheel.bus() !== null;
  }

  speed(): number {
    return Math.abs(this.wheel.speed());
  }

  /** Where the nose is. */
  private nose(): { x: number; z: number; heading: number } | null {
    const p = this.wheel.bus();
    if (!p) return null;
    const { nose } = BUSES[p.kind] ?? BUSES.bus!;
    return { x: p.x - Math.sin(p.heading) * nose, z: p.z - Math.cos(p.heading) * nose, heading: p.heading };
  }

  /** The nose, seen from a stop: along its way and to the side. */
  private from(stop: BusStop): { along: number; off: number; d: number; against: boolean } | null {
    const p = this.nose();
    if (!p) return null;
    const [dx, dz] = [p.x - stop.x, p.z - stop.z];
    const [ux, uz] = [-Math.sin(stop.heading), -Math.cos(stop.heading)];
    // the wrong way round nobody can get in
    const against = Math.cos(p.heading - stop.heading) < 0.8;
    return { along: dx * ux + dz * uz, off: Math.abs(dx * uz - dz * ux), d: Math.hypot(dx, dz), against };
  }

  way(): number {
    const stop = this.turn?.stops[this.n];
    const at = stop && this.from(stop);
    if (!stop || !at) return 0;
    if (at.d < 25) this.been = true;
    if (at.d < 60) return stop.s + at.along;
    if (this.been) return stop.s + at.d;
    // never came by, but is at the one after it
    const after = this.turn!.stops[this.n + 1];
    const there = after && this.from(after);
    return there && there.d < 25 ? Math.max(after.s, stop.s + 26) : stop.s - at.d;
  }

  off(): number {
    const stop = this.turn?.stops[this.n];
    return (stop && this.from(stop)?.off) ?? Infinity;
  }

  askew(): boolean {
    const stop = this.turn?.stops[this.n];
    return (stop && this.from(stop)?.against) ?? false;
  }

  doors(open: boolean): boolean {
    if (this.door !== (open ? 'closed' : 'open') || (open && this.speed() > 0.5)) return false;
    this.door = open ? 'opening' : 'closing';
    this.moves = DOOR;
    return true;
  }

  doorState(): ReturnType<LineVehicle['doorState']> {
    return this.door;
  }

  hold(on: boolean): void {
    this.held = on;
  }

  ranRed(): boolean {
    const was = this.red;
    this.red = false;
    return was;
  }

  /** Every step, by the host. */
  step(dt: number): void {
    if (!this.turn) return;
    if (this.moves > 0 && (this.moves -= dt) <= 0) this.door = this.door === 'opening' ? 'open' : 'closed';
    if (this.held) this.wheel.still();
    const p = this.nose();
    if (p && this.speed() > 1) this.strayed = awayFrom(this.turn.line, p.x, p.z) > BESIDE.metres ? this.strayed + dt : 0;
    const now = p && (this.wheel.lamp?.(p.x, p.z, p.heading) ?? null);
    if (now?.red && this.lamp && now.id === this.lamp.id && this.lamp.before > -THROUGH && now.before <= -THROUGH && this.speed() > 2) this.red = true;
    this.lamp = now;
  }
}

/** Does the way a car would take to stop `n` run as the line does: as long, and coming in from the right side? Not over a bus lane, for one. */
export function leadsAlong(world: Roads, turn: BusTurn, n: number): boolean {
  const [a, b] = [turn.stops[n - 1] ?? turn.from!, turn.stops[n]!];
  const { points } = world.route({ x: a.x, z: a.z }, { x: b.x, z: b.z }, { for: 'car' });
  let metres = 0;
  for (let i = 0; i + 1 < points.length; i++) metres += apart(points[i + 1]!, points[i]!);
  const last = points[points.length - 1];
  // the direction over the last few metres: the very end may be a step to the side
  const before = last && [...points].reverse().find((p) => apart(p, last) > 6);
  const len = last && before ? apart(last, before) : 0;
  const right = len > 0 && ((last!.x - before!.x) * -Math.sin(b.heading) + (last!.z - before!.z) * -Math.cos(b.heading)) / len > 0.7;
  return right && Math.abs(metres - (b.s - a.s)) < 60;
}

/** The line itself from the stop before to stop `n`, and its mark. */
export function lineTo(turn: BusTurn, n: number): { x: number; z: number }[] {
  const [a, b] = [turn.stops[n - 1] ?? turn.from!, turn.stops[n]!];
  const out = [pointAt(turn.line, a.s)];
  for (let i = 2, s = 0; i + 1 < turn.line.length; i += 2) {
    s += Math.hypot(turn.line[i]! - turn.line[i - 2]!, turn.line[i + 1]! - turn.line[i - 1]!);
    if (s > a.s + 0.5 && s < b.s - 0.5) out.push({ x: turn.line[i]!, z: turn.line[i + 1]! });
  }
  return [...out, pointAt(turn.line, b.s), { x: b.x, z: b.z }];
}
