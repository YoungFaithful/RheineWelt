// The player in the cab of tram 701. The tram stays the one of the timetable: it keeps to its track by
// itself and the next one keeps its distance; only the lever is his (Vehicle.hand in sim.ts). For the
// player it is something else than his legs that moves him (Player.mover), as in flying.
import type { Vec3 } from '../../core/types';
import type { LineTurn, LineVehicle } from '../../game/street/jobs/line';
import { boxDistance } from '../sim';
import type { RailPath } from './path';
import type { Track } from './runs';
import type { Train } from './train';

/** Getting in: metres from any body of a tram at its stop; elsewhere from the front one. */
const ALONG = 4;
const REACH = 3;
/** At a stop it does not leave while he is so near its front body, metres, for so many seconds at most. The bell has not yet rung then. */
const NEAR = 5;
const WAITS = 40;
/** Beside the rest of it so many: whoever waits on the platform does not stop the line. */
const PASSES = 15;
const LAST = 5;
/** Standing still, m/s. */
const STILL = 0.3;
/** Seconds more than the timetable for whoever takes over. */
const SETTLE = 15;
/** Through a loop: m/s, seconds more for turning, and metres before the end of the track where it stands. */
const SLOWLY = 4;
const TURNS = 15;
const AT_END = 3;
/** Seconds the doors need. */
const DOORS = 1.6;
/** The front may be so far from its mark, metres. */
const MARK = 8;
/** Metres of the front body to the driver's seat, his eyes above the rail, and beside the tram where he gets out. */
const SEAT = 1.6;
const EYES = 2.1;
const ASIDE = 1.1;

type Doors = ReturnType<LineVehicle['doorState']>;

export interface CabWorld {
  /** Trams near the player that are vehicles now. */
  trains(): readonly Train[];
  trackOf(train: Train): Track | null;
  /** The tram at the end of its track goes on as this one of the way back, if there is a loop; null = not there yet, or no loop. */
  turn?(train: Train): Train | null;
  /** Height of the ground, null where there is none (the edge of the world). */
  ground?(x: number, z: number): number | null;
  /** A sound at the tram: 'tram_door', 'tram_bell'. */
  sound?(id: string): void;
}

/** What the display in the cab shows. */
export interface CabGauge {
  kmh: number;
  /** Speed limit here, and where it is lower ahead: how far. */
  limit: number;
  next: { kmh: number; metres: number } | null;
  /** The next traffic light within sight. */
  light: { colour: 'green' | 'yellow' | 'red'; metres: number } | null;
  doors: Doors;
  stop: { name: string; metres: number } | null;
}

export class Cab implements LineVehicle {
  train: Train | null = null;
  private turn: LineTurn | null = null;
  private from = 0;
  /** Where a turn driven on from between two stops begins, metres of the track. */
  private begun = new WeakMap<LineTurn, number>();
  private ahead: { stop: LineTurn['stops'][number]; points: { x: number; z: number; y: number | null }[] } | null = null;
  /** He drives through the loop behind the last stop: where it comes out. */
  private loop: Track['back'] = null;
  private loops = new WeakMap<LineTurn, NonNullable<Track['back']>>();
  private held = false;
  private state: Doors = 'closed';
  private left = 0;
  private red = false;
  private lit: { s: number; red: boolean } | null = null;
  /** Seconds a tram has waited for him at this stop. */
  private waited = new WeakMap<Train, number>();

  constructor(private world: CabWorld) {}

  /** The tram one could get into from here: it stands at a stop, at a red light or behind another tram, and one is beside it, at a light beside its front. */
  offer(x: number, z: number): Train | null {
    if (this.train) return null;
    let [best, least] = [null as Train | null, Infinity];
    for (const t of this.world.trains()) {
      if (t.line.kind !== 'tram' || t.v > STILL) continue;
      const waits = t.reason === 'signal' || (t.reason === 'ahead' && t.behind?.kind.rail === 'tram');
      const d = t.staying > 0 ? t.away(x, z) : waits ? boxDistance(t.boxes()[0]!, x, z) : Infinity;
      if (d < (t.staying > 0 ? ALONG : REACH) && d < least) [best, least] = [t, d];
    }
    return best;
  }

  /** Every step while nobody drives: a tram at its stop waits for whoever comes to it, though not for good. */
  wait(dt: number, x: number, z: number): void {
    for (const t of this.world.trains()) {
      if (t.v > 1) this.waited.delete(t);
      if (t.line.kind !== 'tram' || t.staying <= 0 || t.staying > LAST || t.away(x, z) > NEAR) continue;
      const waited = this.waited.get(t) ?? 0;
      if (waited >= (boxDistance(t.boxes()[0]!, x, z) > NEAR ? PASSES : WAITS)) continue;
      this.waited.set(t, waited + dt);
      t.staying = LAST;
    }
  }

  enter(train: Train): void {
    this.train = train;
    train.hand = { lever: 0, shut: false };
    this.state = train.staying > 0 ? 'open' : 'closed'; // as it stood
    train.staying = 0;
    this.lit = null;
    this.held = this.red = false;
  }

  /** Back to the timetable; false = not while it moves. */
  leave(force = false): Vec3 | null {
    const t = this.train;
    if (!t || (t.v > STILL && !force)) return null;
    const out = this.beside(t);
    t.hand = null;
    const { service } = t;
    if (service) while (service.stops.length && service.stops[0]!.s < t.end + 0.8) service.stops.shift();
    service?.stops.unshift({ s: t.end, stay: 3 }); // where it stands now; struck off when it leaves
    t.staying = 3;
    this.train = null;
    this.turn = null;
    return out;
  }

  /** Where he gets out: on the right, or on the left where the world ends on the right. */
  beside(t = this.train): Vec3 | null {
    if (!t) return null;
    const b = t.boxes()[0]!;
    const at = (side: number): Vec3 => ({ x: b.x + Math.cos(b.heading) * side, y: b.y, z: b.z - Math.sin(b.heading) * side });
    const [right, left] = [at(b.halfWidth + ASIDE), at(-b.halfWidth - ASIDE)];
    const { ground } = this.world;
    return ground && ground(right.x, right.z) === null && ground(left.x, left.z) !== null ? left : right;
  }

  /** Every step, before the simulation: `drive` −1 … 1, `hard` = emergency brake. */
  update(dt: number, drive: number, hard: boolean): void {
    const t = this.train;
    if (!t?.hand) return;
    // without a job nobody asks for the doors: they shut when he gives power
    if (!this.turn && this.state === 'open' && drive > 0.1) this.doors(false);
    if (this.left > 0 && (this.left -= dt) <= 0) this.state = this.state === 'opening' ? 'open' : 'closed';
    t.hand.shut = this.held || this.state !== 'closed';
    t.hand.lever = hard ? -2 : Math.max(-1, Math.min(1, drive));
    // through the loop: from here on it is a tram of the other direction
    const on = this.loop && t.v <= STILL && t.path.length - t.end <= AT_END ? this.world.turn?.(t) : null;
    if (on) {
      on.hand = t.hand;
      on.staying = 0;
      this.train = on;
      this.loop = this.lit = null;
      return;
    }
    // over the line at red
    const next = t.trackLights.find((l) => l.s > t.end);
    if (this.lit && this.lit.s <= t.end && this.lit.red && t.v > STILL) this.red = true;
    this.lit = next ? { s: next.s, red: next.light() === 'red' } : null;
  }

  /** The tram is still in the street. */
  there(): boolean {
    return this.train !== null && this.world.trains().includes(this.train);
  }

  /** The driver's seat, and his eyes. */
  seat(): { x: number; y: number; z: number; eye: number; heading: number } | null {
    const p = this.train?.parts[0];
    if (!p) return null;
    const ahead = this.train!.boxes()[0]!.halfLength - SEAT;
    return { x: p.x - Math.sin(p.heading) * ahead, y: p.y, z: p.z - Math.cos(p.heading) * ahead, eye: p.y + EYES, heading: p.heading };
  }

  gauge(): CabGauge | null {
    const t = this.train;
    if (!t) return null;
    const { points } = t.path;
    const i = t.path.index(t.end);
    const here = points[i]!.speed;
    const slower = points.slice(i + 1).find((p) => p.s - t.end > 250 || p.speed < here - 1);
    const light = t.trackLights.find((l) => l.s > t.end - 0.5);
    const stop = this.marks(t).find((m) => m.s > t.end - MARK);
    const round = (v: number): number => Math.max(10, Math.round((v * 3.6) / 5) * 5);
    return {
      kmh: t.v * 3.6,
      limit: round(here),
      next: slower && slower.s - t.end <= 250 ? { kmh: round(slower.speed), metres: slower.s - t.end } : null,
      light: light && light.s - t.end < 150 ? { colour: light.light(), metres: Math.max(0, light.s - t.end) } : null,
      doors: this.state,
      stop: stop ? { name: stop.name, metres: Math.max(0, stop.s - t.end) } : null,
    };
  }

  /** Where the front of this very tram belongs at each stop of its line. */
  private marks = (t: Train, path = t.path): { name: string; s: number }[] => path.marks(t.kind.length);

  /** One of those as a stop of a turn that begins at metre `from`. */
  private stopAt(path: RailPath, m: { name: string; s: number }, from: number, due: number): LineTurn['stops'][number] {
    const [p, q] = [path.spot(m.s), path.spot(m.s - 1)];
    return { name: m.name, x: p.x, z: p.z, s: m.s - from, side: 'right', heading: Math.atan2(q.x - p.x, q.z - p.z), due };
  }

  // ---- for the line job (LineVehicle in docs/dev/line-job-interface.md)
  turns(): LineTurn[] {
    const t = this.train;
    const track = t && this.world.trackOf(t);
    if (!t || !track || t.v > STILL) return [];
    const marks = this.marks(t);
    const first = marks.findIndex((m) => Math.abs(m.s - t.end) <= MARK);
    if (first < 0 || first > marks.length - 2) return [];
    const plan = track.plans.find((p) => p.formation === t.formation)!;
    // the time of a place is when the tram gets there; it leaves after its stay
    const leaves = plan.table.timeAt(marks[first]!.s) + t.formation.stay;
    const stops = marks.slice(first).map((m, i) => this.stopAt(t.path, m, marks[first]!.s, i ? plan.table.timeAt(m.s) - leaves : 0));
    return [{ ref: t.line.ref, to: t.line.to, mode: 'tram', length: t.kind.length, stops }];
  }

  /** The line this tram is on, with the stops ahead of it, wherever it is; null = it is at the last one. */
  onward(): LineTurn | null {
    const t = this.train;
    const track = t && this.world.trackOf(t);
    if (!t || !track) return null;
    const ahead = this.marks(t).filter((m) => m.s > t.end + MARK);
    const table = track.plans.find((p) => p.formation === t.formation)?.table;
    if (!ahead.length || !table) return null;
    const now = table.timeAt(t.end);
    const stops = ahead.map((m) => this.stopAt(t.path, m, t.end, Math.round(table.timeAt(m.s) - now) + SETTLE));
    const turn: LineTurn = { ref: t.line.ref, to: t.line.to, mode: 'tram', length: t.kind.length, stops, from: { s: 0 } };
    this.begun.set(turn, t.end);
    return turn;
  }

  /** Behind the last stop through the loop and back; null = the line has none, or it does not begin here. */
  back(): LineTurn | null {
    const t = this.train;
    const loop = t && this.world.turn && this.world.trackOf(t)?.back;
    const table = loop && loop.track.plans.find((p) => p.formation === t.formation)?.table;
    if (!t || !loop || !table) return null;
    const { track, s } = loop;
    const left = t.path.length - t.end;
    const now = table.timeAt(s) - left / SLOWLY - TURNS;
    const stops = this.marks(t, track.path).filter((m) => m.s > s + MARK).map((m) => this.stopAt(track.path, m, s - left, Math.round(table.timeAt(m.s) - now) + SETTLE));
    if (!stops.length) return null;
    const turn: LineTurn = { ref: track.line.ref, to: track.line.to, mode: 'tram', length: t.kind.length, stops, from: { s: 0 } };
    this.begun.set(turn, s - left);
    this.loops.set(turn, loop);
    return turn;
  }

  begin(turn: LineTurn | null): void {
    this.turn = turn;
    this.loop = (turn && this.loops.get(turn)) ?? null;
    this.ahead = null;
    if (turn && this.train) this.from = this.begun.get(turn) ?? this.marks(this.train).find((m) => m.name === turn.stops[0]!.name)?.s ?? this.train.end;
  }

  /** Along the track; asked every picture, made once for a stop. */
  path(n: number): { x: number; z: number; y: number | null }[] | null {
    const [t, stop] = [this.train, this.turn?.stops[n]];
    if (!t || !stop) return null;
    if (this.ahead?.stop === stop) return this.ahead.points;
    const mark = this.from + stop.s;
    const piece = (path: RailPath, from: number, to: number): { x: number; z: number; y: number | null }[] => [path.spot(from), ...path.points.filter((q) => q.s > from && q.s < to).map(({ x, z, y }) => ({ x, z, y })), path.spot(to)];
    const { loop } = this;
    const points = loop ? [...piece(t.path, t.end, t.path.length), ...piece(loop.track.path, loop.s, mark)] : piece(t.path, Math.min(t.end, mark - 1), mark);
    this.ahead = { stop, points };
    return points;
  }

  driven(): boolean {
    return this.train !== null;
  }

  speed(): number {
    return this.train?.v ?? 0;
  }

  way(): number {
    const { train, loop } = this;
    if (!train || !this.turn) return 0;
    return (loop ? loop.s - (train.path.length - train.end) : train.end) - this.from;
  }

  off(): number {
    return 0;
  }

  /** All doors are on the right: these trams run in one direction and turn in loops. */
  doors(open: boolean, side: 'left' | 'right' = 'right'): boolean {
    if (!this.train || side === 'left' || this.train.v > STILL || this.left > 0) return false;
    if (this.state === (open ? 'open' : 'closed')) return true;
    this.state = open ? 'opening' : 'closing';
    this.left = DOORS;
    if (!this.turn) this.world.sound?.('tram_door'); // the job has its own
    return true;
  }

  doorState(): Doors {
    return this.state;
  }

  hold(on: boolean): void {
    this.held = on;
  }

  /** True once after a red light was run. */
  ranRed(): boolean {
    const was = this.red;
    this.red = false;
    return was;
  }

  bell(): void {
    if (this.train) this.world.sound?.('tram_bell');
  }
}
