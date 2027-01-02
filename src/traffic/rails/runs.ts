// Which trains are on the way. Far from the player a train is only a time on its timetable; near him,
// and where the ground is loaded, it becomes a vehicle of the traffic simulation, and afterwards a time again.
import type { SignalPlan } from '../../signals/plan';
import type { RoadGraph } from '../lanes';
import { boxDistance, type Mouth, type Surroundings, type TrackLight, type TrafficSim } from '../sim';
import endData from '@region/content/traffic/rails/ends.json';
import { blockSignals, type BlockSignal, type Mast } from './blocks';
import { Oncoming } from './against';
import { trackLights, trackMouths } from './lights';
import { RailPath, Timetable, type RailLine } from './path';
import type { StopAhead } from './ride/stops';
import { SharedTracks } from './shared';
import { Train, formationsOf, type Formation } from './train';

/** Seconds between two trains of a direction; in 2005 ten and twenty minutes, here a quarter of it. */
export const EVERY = { tram: 150, sbahn: 300 } as const;
const everyOf = (l: RailLine): number => l.every ?? EVERY[l.kind];
/** Metres from the player where a train becomes a vehicle, and where it stops being one. */
const ENTER = 450;
const LEAVE = 520;
/** A train that has not got on for so long unseen is taken away. */
const STUCK = 90;
/** Metres before the end of its track where a train stands. */
const AT_END = 3;
/** Where the other direction runs no farther from the end of a tram's track than this, it changes ends there and goes back, metres. */
const TURNS = 30;
/** So far into the other direction that place is looked for, metres. */
const TURNS_WITHIN = 500;
/** A train whose front is nearer to its mark than this stands at that stop, metres. */
const AT_MARK = 8;
/** Metres between two trains behind each other. */
const APART = 40;
/** A railway train that changes ends at the main station stands so long, seconds. */
const LAYOVER = 60;

/** At the end of its track a tram that is still seen stands this long, seconds, and is not taken away nearer than this, metres. */
const LAST_LOOK = 40;
const PLAIN = 60;
/** Metres before a closed piece of street where a tram stands, and two closed pieces nearer than this are one. */
const BEFORE = 12;
const JOINED = 60;

/** The track behind the last stop (tools/traffic/rail_ends.mjs); `onto`: it ends on the way back, so many metres along that. */
interface TrackEnd {
  ref: string;
  to: string;
  onto: number | null;
  line: number[];
  speed: number[];
}

/** The line with the track behind its last stop. */
function withEnd(line: RailLine, end: TrackEnd | undefined): RailLine {
  if (!end?.line.length) return line;
  const [x, z, nx, nz] = [line.line[line.line.length - 3]!, line.line[line.line.length - 1]!, end.line[0]!, end.line[2]!];
  if (Math.hypot(nx - x, nz - z) > 8) return line; // made for another way of this line
  return { ...line, line: [...line.line, ...end.line], speed: [...line.speed, ...end.speed] };
}

/** One type of train on one line. */
interface Plan {
  formation: Formation;
  /** Metres of the front end, and seconds. */
  stops: { s: number; stay: number }[];
  table: Timetable;
}
interface Run {
  plan: Plan;
  /** Seconds on the timetable; counts while it is not a vehicle. */
  t: number;
  train: Train | null;
  /** Where it and the player were when it was last looked at out of the world, and how many metres it was too far away then. */
  off?: { s: number; x: number; z: number; by: number };
}
export interface Track {
  line: RailLine;
  path: RailPath;
  plans: Plan[];
  /** The one farthest on the way first. */
  runs: Run[];
  next: number;
  /** The traffic lights it passes; the S-Bahn has none. */
  lights: TrackLight[];
  /** Of the S-Bahn, and in the tunnel of the light rail: the signals. Only the player heeds them: the others keep their distance anyway. */
  signals: BlockSignal[];
  /** Of a tram: the roads across the track. */
  mouths: Mouth[];
  /** Where a tram at the end of this track is on the track back. */
  back: { track: Track; s: number } | null;
  /** Without a loop: the track back begins beside this end, and the tram changes ends there. */
  other: Track | null;
}

export class RailRuns {
  readonly tracks: Track[];
  readonly shared: SharedTracks;
  /** Per track: the pieces of it that are closed for a while, metres. Trams end before them and go on behind them. */
  private cuts = new Map<Track, { from: number; to: number }[]>();

  constructor(
    private sim: TrafficSim,
    lines: readonly RailLine[],
    private loaded: (x: number, z: number) => boolean,
    private random: () => number = Math.random,
    ends: readonly TrackEnd[] = endData.ends,
    /** Signals in the tunnel of the light rail (src/world/underground/). */
    tunnel: readonly Mast[] = [],
  ) {
    const endOf = (l: RailLine): TrackEnd | undefined => (l.kind === 'tram' ? ends.find((e) => e.ref === l.ref && e.to === l.to) : undefined);
    this.tracks = lines.map((line, i) => {
      const path = new RailPath(withEnd(line, endOf(line)));
      const plans = formationsOf(line).map((formation): Plan => {
        const { length, pull } = formation.kind;
        const stops = path.marks(length).map(({ s }) => ({ s, stay: formation.stay }));
        return { formation, stops, table: new Timetable(path, stops, length, pull) };
      });
      const every = everyOf(line);
      // no two directions and no two lines on the same track start together
      const next = line.fed ? Infinity : every * ((0.25 + i * 0.381966) % 1);
      const track: Track = { line, path, plans, runs: [], next, lights: [], signals: [], mouths: [], back: null, other: null };
      if (line.kind === 'sbahn' || (line.under && tunnel.length)) track.signals = blockSignals(path, (from, to) => track.runs.some((r) => ((front) => front > from && front - r.plan.formation.kind.length < to)(r.train?.end ?? r.plan.table.placeAt(r.t))), line.under ? tunnel : undefined);
      if (!line.fed) for (let t = every - next; t < plans[0]!.table.seconds; t += every) track.runs.unshift({ plan: this.pick(track), t, train: null });
      return track;
    });
    // several lines share a tunnel: a signal is red for all of them
    const same = new Map<string, (() => ReturnType<TrackLight['light']>)[]>();
    const under = this.tracks.filter((k) => k.line.under).flatMap((k) => k.signals);
    for (const m of under) same.set(`${m.x} ${m.z}`, [...(same.get(`${m.x} ${m.z}`) ?? []), m.light]);
    for (const m of under) m.light = () => (same.get(`${m.x} ${m.z}`)!.some((f) => f() === 'red') ? 'red' : 'green');
    for (const k of this.tracks) {
      const s = endOf(k.line)?.onto;
      const track = this.tracks.find((o) => o !== k && o.line.kind === k.line.kind && o.line.ref === k.line.ref);
      if (s && track && sameTrack(k.path, track.path, s)) k.back = { track, s };
      // no loop: the driver walks to the other end
      else if ((k.line.kind === 'tram' || k.line.turns) && track && beside(k.path, k.path.length, track.path) !== null) k.other = track;
    }
    const trams = this.tracks.flatMap((k) => (k.line.kind === 'tram' ? [k.path] : []));
    // the S-Bahn lines share their tracks too, and part and join again
    this.shared = new SharedTracks([...trams, ...this.tracks.flatMap((k) => (k.line.kind === 'sbahn' ? [k.path] : []))]);
    sim.oncoming = new Oncoming(trams);
  }

  /** The trams keep the roads across their track free, and stop at the red lights there. */
  obey(plan: SignalPlan | null, graph: RoadGraph): void {
    for (const k of this.tracks) {
      if (k.line.kind !== 'tram') continue;
      k.mouths = trackMouths(graph, k.path);
      if (plan) k.lights = trackLights(plan, graph, k.path);
    }
  }

  /** Streets closed to trams from now on; null = none. A tram that is in there goes back to its timetable. */
  close(closed: ((x: number, z: number) => boolean) | null): void {
    this.cuts.clear();
    if (closed) for (const k of this.tracks) {
      if (k.line.kind !== 'tram') continue;
      const list: { from: number; to: number }[] = [];
      for (let s = 0; s <= k.path.length; s += 2) {
        const p = k.path.spot(s);
        if (!closed(p.x, p.z)) continue;
        const last = list[list.length - 1];
        if (last && s - last.to < JOINED) last.to = s;
        else list.push({ from: s, to: s });
      }
      if (list.length) this.cuts.set(k, list);
    }
    for (const k of this.tracks) for (const r of k.runs) {
      if (!r.train) continue;
      r.train.cut = null;
      if (!r.train.hand && !r.train.carries && this.inCut(k, r.train.end, r.train.kind.length)) this.drop(r);
    }
  }

  /** Is a train with its front there in a closed piece, or so near before it that it would not get on? */
  private inCut(k: Track, front: number, length: number): boolean {
    return this.cuts.get(k)?.some((c) => front > c.from - BEFORE - 1 && front - length < c.to) ?? false;
  }

  private pick(k: Track): Plan {
    let pick = this.random() * k.plans.reduce((n, p) => n + p.formation.share, 0);
    return k.plans.find((p) => (pick -= p.formation.share) <= 0) ?? k.plans[0]!;
  }

  get trains(): Train[] {
    return this.tracks.flatMap((k) => k.runs.flatMap((r) => r.train ?? []));
  }

  /** Before the simulation's step. `fresh`: the first picture or a jump, so things may appear in view. */
  update(dt: number, env: Surroundings, night = false, fresh = false): void {
    for (const k of this.tracks) {
      if ((k.next -= night ? dt / 2 : dt) <= 0) {
        // not while the last one still stands at the beginning
        const last = k.runs[k.runs.length - 1];
        if (!last || last.train || last.t > 20) k.runs.push({ plan: this.pick(k), t: 0, train: null });
        k.next = everyOf(k.line);
      }
      this.turnRound(k);
      let before = Infinity; // where the back end of the one ahead is
      k.runs = k.runs.filter((r) => {
        const { table, formation } = r.plan;
        let front = 0;
        if (r.train) {
          const { end, hand, carries } = r.train;
          r.train.cut = hand || carries ? null : ((c) => (c ? c.from - BEFORE : null))(this.cuts.get(k)?.find((c) => c.from - BEFORE > end - 1));
        }
        if (r.train && this.leaves(r, env)) return this.hand(k, r);
        if (!r.train) {
          const was = r.t;
          front = table.placeAt(was + dt);
          if (front < before - APART) r.t = was + dt;
          else front = table.placeAt(was);
          if (r.t >= table.seconds) return this.hand(k, r);
          if (!stillFar(r, front, env) && !this.enter(r, k, front, env, fresh)) {
            r.t = was; // it waits out of the world
            front = table.placeAt(was);
          }
        }
        before = (r.train?.end ?? front) - formation.kind.length;
        return true;
      });
    }
  }

  /** A run is over. At a terminus of the railway its train goes on the way back, also when nobody sees it. Always false, for the filter. */
  private hand(k: Track, r: Run): false {
    const { length } = r.plan.formation.kind;
    const end = r.plan.table.placeAt(r.t);
    if (k.line.turns && k.other && end > k.path.length - 8) {
      const plan = k.other.plans[0]!;
      const front = Math.max(length + 2, beside(k.path, end - length, k.other.path) ?? 0);
      k.other.runs.push({ plan, t: plan.table.timeAt(front), train: null });
    }
    return false;
  }

  /** All back to the timetable: the player has jumped to another place. */
  release(): void {
    for (const k of this.tracks) for (const r of k.runs) if (r.train && !r.train.carries) this.drop(r);
  }

  /** The stops ahead of this train; the one it stands at is none of them. */
  ahead(train: Train): StopAhead[] {
    const table = this.trackOf(train)?.plans.find((p) => p.formation === train.formation)?.table;
    if (!table) return [];
    const now = table.timeAt(train.end);
    return train.path.marks(train.kind.length).filter((m) => m.s > train.end + AT_MARK).map((m) => {
      const { x, z } = train.path.spot(m.s - train.kind.length / 2);
      return { name: m.name, s: m.s, seconds: Math.max(0, table.timeAt(m.s) - now), x, z };
    });
  }

  /** Puts it at this stop ahead, as if it had driven there and just come to stand. Who was between on the same track is gone. */
  forward(train: Train, stop: Pick<StopAhead, 's'>): boolean {
    const k = this.trackOf(train);
    const run = k?.runs.find((r) => r.train === train);
    if (!k || !run || !Number.isFinite(stop.s) || stop.s <= train.end) return false;
    const { stops, table, formation } = run.plan;
    const own = stops.find((q) => Math.abs(q.s - stop.s) < 1);
    if (!own) return false;
    const was = train.end;
    k.runs = k.runs.filter((r) => {
      if (r === run) return true;
      const front = r.train?.end ?? r.plan.table.placeAt(r.t);
      if (front <= was || front - r.plan.formation.kind.length > stop.s + APART) return true;
      if (r.train) this.drop(r);
      return false;
    });
    train.service!.stops = stops.filter((q) => q.s >= own.s).map((q) => ({ ...q }));
    train.jumpTo(own.s - train.nose, () => null);
    train.staying = formation.stay;
    run.t = table.timeAt(own.s);
    // the places it now stands in are its own: whoever else was there is put back on his timetable with the jump
    this.shared.appears(train, 0, []);
    return true;
  }

  /** The track this tram runs on. */
  trackOf(train: Train): Track | null {
    return this.tracks.find((k) => k.runs.some((r) => r.train === train)) ?? null;
  }

  private drop(r: Run): void {
    const i = this.sim.vehicles.indexOf(r.train!);
    if (i >= 0) this.sim.vehicles.splice(i, 1);
    r.t = r.plan.table.timeAt(r.train!.end);
    r.train = null;
  }

  /** A train of this plan, its front so far on the track. What it stops at is its own, for stops are struck off: `first`, and those from `after` on. */
  private make(k: Track, { formation, stops }: Plan, front: number, after: number, first: Plan['stops'] = []): Train {
    const train = new Train(k.line, formation, k.path, front, { line: k.line.ref, to: k.line.to, stops: [...first, ...stops.filter((q) => q.s > after).map((q) => ({ ...q }))] }, this.loaded);
    [train.trackLights, train.mouths] = [k.lights, k.mouths];
    return train;
  }

  /** Who has come through the loop goes on as a tram of the other direction: it stands on that track already. */
  private turnRound(k: Track): void {
    if (k.back || k.other) for (const r of [...k.runs]) if (r.train && !r.train.hand && !r.train.carries) this.over(k, r);
  }

  /** The same for the player's tram, when he asks; null = it does not stand at an end where it can go back. */
  turn(train: Train): Train | null {
    const k = this.trackOf(train);
    return k?.back ? this.over(k, k.runs.find((r) => r.train === train)!) : null;
  }

  private over(k: Track, r: Run): Train | null {
    const old = r.train;
    const track = k.back?.track ?? k.other;
    if (!track || !old || old.v > 0 || k.path.length - old.end > AT_END) return null;
    const s = k.back?.s ?? null;
    // the railway's train is the same, seen from its other end
    const plan = track.plans.find((p) => p.formation === r.plan.formation) ?? track.plans[0]!;
    const { kind } = plan.formation;
    const stay = k.line.turns ? LAYOVER : plan.formation.stay;
    // changing ends: its new front is where its back end is, or with its whole length on the track
    const front = s === null ? Math.max(kind.length + 2, beside(k.path, old.end - kind.length, track.path) ?? 0) : s - (k.path.length - old.end);
    const train = this.make(track, plan, front, front + 20, [{ s: front, stay }]); // people get in where it stands now
    if (s === null && !this.shared.appears(train, 0, this.sim.vehicles.filter((v) => v !== old))) return null;
    train.gate = old.gate;
    train.fleet = old.fleet;
    train.staying = stay;
    this.sim.vehicles[this.sim.vehicles.indexOf(old)] = train;
    k.runs = k.runs.filter((o) => o !== r);
    const run: Run = { plan, t: plan.table.timeAt(front), train };
    const place = (o: Run): number => o.train?.end ?? o.plan.table.placeAt(o.t);
    const behind = track.runs.findIndex((o) => place(o) < front);
    track.runs.splice(behind < 0 ? track.runs.length : behind, 0, run);
    if (!track.line.fed) track.next = everyOf(track.line); // it is the next one of that direction
    return train;
  }

  /** Some of it, or the way just ahead of it, is on loaded ground. */
  private touches(train: Train): boolean {
    const p = { x: 0, z: 0, y: 0 as number | null };
    return train.parts.some((q) => q.shown) || [0, 20, 40, 60].some((d) => (train.path.at(train.end + d, p), this.loaded(p.x, p.z)));
  }

  /** Takes a train out of the simulation where it is no longer needed; true = the run is over. */
  private leaves(r: Run, env: Surroundings): boolean {
    const train = r.train!;
    if (train.hand || train.carries) return false; // the player's
    const away = train.away(env.x, env.z);
    if (away > LEAVE || !this.touches(train)) {
      this.drop(r);
      return false;
    }
    const cut = train.cut !== null && train.cut - train.end < AT_END;
    const ended = cut || train.path.length - train.end < AT_END;
    if (!ended && train.waited <= STUCK) return false;
    const seen = train.parts.some((p) => p.shown && env.sees(p.x, p.z));
    if (seen ? !ended || train.kind.rail !== 'tram' || train.waited < LAST_LOOK || away < PLAIN : away < 45) return false;
    this.drop(r);
    return !cut; // on through the closed piece by the timetable, unseen, and out again behind it
  }

  /** Becomes a vehicle if it is near; false = it would have to, but there is no room or it would be seen. */
  private enter(r: Run, k: Track, s: number, env: Surroundings, fresh: boolean): boolean {
    const { formation, table } = r.plan;
    if (this.inCut(k, s, formation.kind.length)) return true;
    const p = k.path.spot(s);
    const by = Math.hypot(p.x - env.x, p.z - env.z) - ENTER - formation.kind.length;
    if (by > 0) {
      r.off = { s, x: env.x, z: env.z, by };
      return true;
    }
    const train = this.make(k, r.plan, s, s + 1);
    const away = train.away(env.x, env.z);
    if (away > ENTER || !this.touches(train)) return true;
    const shown = train.boxes().filter((b) => b.solid);
    if (shown.length) {
      if (away < (fresh ? 15 : 45)) return false;
      if (!fresh && shown.some((b) => env.sees(b.x, b.z))) return false;
      const others = [...env.bodies, ...env.people, ...this.sim.vehicles.flatMap((v) => (v.kind.rail ? [] : v.boxes()))];
      if (shown.some((b) => others.some((o) => boxDistance(b, o.x, o.z) < 6))) return false;
    }
    train.v = Math.max(0, (table.placeAt(r.t + 0.5) - s) / 0.5);
    if (!this.shared.appears(train, train.v, this.sim.vehicles)) return false;
    train.gate = this.shared.gate.bind(this.shared);
    r.train = train;
    this.sim.enter(train);
    return true;
  }
}

/** Too far away to become a vehicle, as long as it and the player together have not moved as many metres as it was too far. */
const stillFar = ({ off }: Run, s: number, p: { x: number; z: number }): boolean => off !== undefined && Math.abs(s - off.s) + Math.hypot(p.x - off.x, p.z - off.z) < off.by;

/** Metres along the way back `b` at the place beside metre `s` of `a`; null = it does not run there. */
function beside(a: RailPath, s: number, b: RailPath): number | null {
  const p = a.spot(s);
  let best: number | null = null;
  for (let t = 0, near = TURNS; t <= Math.min(TURNS_WITHIN, b.length); t += 1) {
    const q = b.spot(t);
    const d = Math.hypot(q.x - p.x, q.z - p.z);
    if (d < near) [near, best] = [d, t];
  }
  return best;
}

/** The last forty metres of one track are the other one's up to `s`. */
function sameTrack(a: RailPath, b: RailPath, s: number): boolean {
  for (let d = 0.1; d < 42; d += 2) {
    if (s - d < 0) return false;
    const [p, q] = [a.spot(a.length - d), b.spot(s - d)];
    if (Math.hypot(p.x - q.x, p.z - q.z) > 0.4) return false;
  }
  return true;
}
