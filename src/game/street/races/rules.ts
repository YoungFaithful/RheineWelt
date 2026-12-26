// The rules of the six kinds of race, on top of a line and its rivals. Pure: the player comes in as a
// few numbers per frame, what happens goes out as the state for the panel and, at the end, a result.
import { BAND } from './levels';
import type { Lanes } from './lanes';
import type { Line } from './line';
import { bendSpeed, type Obstacle, type Rival } from './rival';

export type RaceType = 'sprint' | 'circuit' | 'drift' | 'speedtrap' | 'checkpoint' | 'duel';

export const TYPE_NAMES: Record<RaceType, string> = { sprint: 'Sprint', circuit: 'Rundkurs', drift: 'Drift', speedtrap: 'Blitzer', checkpoint: 'Checkpoint', duel: 'Duell' };
export const TYPE_RULES: Record<RaceType, string> = {
  sprint: 'Von A nach B. Wer zuerst ankommt, gewinnt.',
  circuit: 'Mehrere Runden. Wer zuerst durch ist, gewinnt.',
  drift: 'Quer fahren bringt Punkte. Je länger und schneller, desto mehr. Anecken kostet die Serie.',
  speedtrap: 'An jedem Blitzer zählt dein Tempo. Die höchste Summe gewinnt.',
  checkpoint: 'Gegen die Uhr von Punkt zu Punkt. Jeder Punkt gibt Zeit dazu.',
  duel: 'Zwei Läufe. Erst jagst du: nah dran bleiben gibt Punkte. Dann wirst du gejagt und verlierst sie.',
};

/** What a race on the motorway brings with it (races/motorway.ts). */
export interface MotorwayWay {
  /** Metres from start to finish. */
  length: number;
  /** Where its gates stand: metres from the start, the middle of the carriageway, half its width. The last one is the finish. */
  gates: { s: number; x: number; z: number; y: number; half: number }[];
  /** The gate that is the speed camera, or null. */
  trap: number | null;
  traffic: 'off' | 'light';
  /** The way goes on to this point behind the finish, `runout` metres on: there the field brakes. */
  after: [number, number] | null;
  runout: number;
  lanes: Lanes;
}

export interface RaceDef {
  id: string;
  type: RaceType;
  name: string;
  /** 1 = for the first car, 3 = for the fast ones. */
  tier: 1 | 2 | 3;
  /** Points the way goes through, world metres; the roads between them are found by the game. The first one is the start. */
  via: [number, number][];
  /** A lap: the way comes back to the start. */
  laps?: number;
  rivals?: number;
  /** Euros for winning. */
  prize: number;
  /** Drift: points for the medals. */
  drift?: { bronze: number; silver: number; gold: number };
  /** Carries a ★ (one of the region's featured streets, or a solo showpiece): first in lists. */
  star?: boolean;
  /** The race a new game's arrows lead to. */
  first?: boolean;
  /** The level it is driven at (levels.ts); left out = its own. */
  level?: 1 | 2 | 3;
  /** The level it has by itself, where the career says so; left out = worked out in levels.ts. */
  own?: 1 | 2 | 3;
  /** Kinds of car its rivals drive, where the career says so; left out = those of its tier. */
  field?: string[];
  /** A narrow street: a special, listed after the wide roads. */
  narrow?: boolean;
  /** Made up on the spot from where the player is: no place in the world, no best time kept, the full prize every time. */
  random?: boolean;
  /** Checkpoint: m/s one has to average, and seconds on the clock at the start beyond that. */
  clock?: { pace: number; spare: number };
  /** On the motorway: its gates, lanes and the rest. */
  motorway?: MotorwayWay;
}

export interface Me {
  x: number;
  z: number;
  /** m/s over ground. */
  speed: number;
  /** Radians the tail is out. */
  slip: number;
  riding: boolean;
  /** He hit something hard in this frame. */
  crashed: boolean;
}

export interface Result {
  /** 1 = won; null = no ranking (given up, out of time). */
  place: number | null;
  of: number;
  won: boolean;
  /** Share of the prize: 1 for a win, less for second and third or a lesser medal. */
  share: number;
  /** What counts in this kind: seconds, points, km/h. */
  score: number;
  /** One line for the result. */
  text: string;
  medal?: 'bronze' | 'silver' | 'gold' | null;
  /** The police stopped him. */
  caught?: boolean;
}

/**
 * After an arrest in a race he wants to start it anew, on foot: why he cannot, in German, or null = his vehicle comes to the start.
 * `freed` = asks the police for a towed one; they also say no when nothing was towed, then it stands where he left it.
 */
export function startAnewBar(o: { arresting: boolean; own: boolean; freed: () => boolean }): string | null {
  if (o.arresting) return 'Erst ist die Polizei mit dir fertig.';
  return o.freed() || o.own ? null : 'Der Wagen war geklaut, den bekommst du nicht wieder. Komm mit einem eigenen zum Start.';
}

/** What the police overlook while a race runs (keys of `DEEDS`): bumps into things and wheels on the grass belong to it. People who are run into, speeding past a patrol and a blow against a police car count as always. */
export const OVERLOOKED: readonly string[] = ['blech', 'rasen'];

export interface Board {
  /** "2 / 4", or ''. */
  place: string;
  /** Rows for the panel. */
  bars: { id: string; label: string; value: number; text: string; alarm?: boolean }[];
  note: string;
}

const GATE_EVERY = 280;
/** Farther than this beside a gate nobody passes it. */
const NEAR = 22;
/** Metres: so far one has to have been from a gate before it can be passed (on a short lap the next one stands where the last one stood). */
const AWAY = 25;
/** Metres: a longer step was no driving but a putting back. */
const JUMP = 30;
/** Metres of the course behind a gate on which somebody is told that he left it out. */
const MISSED = { from: 15, speed: 2 };
const SHARES = [1, 0.5, 0.25];
const OFF_LIMIT = 12; // seconds without a vehicle
export const DUEL = { start: 5000, near: 12, far: 110, perSecond: 140, lead: 8, lost: 10, lostGap: 170 } as const;
export const DRIFT = { minSlip: 0.2, minSpeed: 7, rate: 9, hold: 1.2, combo: 4 } as const;

const clock = (s: number): string => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;
const kmh = (ms: number): number => Math.round(ms * 3.6);

export class Race {
  time = 0;
  /** Where the player is on the line, laps counted on. */
  s = 0;
  /** Gates as metres from the start, laps counted on; the last one is the finish. */
  readonly gates: number[] = [];
  next = 0;
  readonly total: number;
  over: Result | null = null;
  // ---- per kind
  /** Blitzer: km/h at the traps, the player's and each rival's. */
  trapped = 0;
  private rivalTrapped: number[];
  /** Drift: banked points, the running series, its factor. */
  points = 0;
  series = 0;
  factor = 1;
  private seriesFor = 0;
  private straight = 0;
  /** Checkpoint: seconds left. */
  left = 0;
  /** Motorway: km/h at the speed camera (0 = not there yet), and the fastest of the whole race. */
  camera = 0;
  top = 0;
  /** Duel: 1 = the player hunts, 2 = he is hunted. */
  leg: 1 | 2 = 1;
  private ahead = 0;
  private lost = 0;
  private walking = 0;
  /** Metres between him and the course. */
  off = 0;
  /** He drives on behind a gate that he has not passed: it has to be driven back to. */
  missed = false;
  /** Where he was a step ago, and whether he has been away from the next gate. */
  private was: { x: number; z: number } | null = null;
  private armed = false;
  /** Duel: the first run is through; the session puts both back to the start and calls `secondLeg`. */
  legOver = false;
  /** Something for the screen that happened in the last step: a gate, a trap, a series banked. */
  flash: string | null = null;

  constructor(
    readonly def: RaceDef,
    readonly line: Line,
    readonly rivals: Rival[],
  ) {
    const laps = line.closed ? Math.max(1, def.laps ?? 1) : 1;
    const { motorway } = def;
    if (motorway) {
      // the gates of the list, each at its place on the line; behind the last one the line goes on
      for (const g of motorway.gates) this.gates.push(line.project(g.x, g.z, g.s, 150, 150).s);
      this.total = this.gates[this.gates.length - 1]!;
      for (const r of rivals) r.out = Math.max(25, line.length - this.total - 30);
    } else {
      this.total = line.length * laps;
      const n = Math.max(1, Math.round(line.length / GATE_EVERY));
      for (let lap = 0; lap < laps; lap++) for (let i = 1; i <= n; i++) this.gates.push(lap * line.length + (line.length * i) / n);
    }
    this.rivalTrapped = rivals.map(() => 0);
    if (def.type === 'checkpoint') this.left = this.allowance(0) + (def.clock?.spare ?? 6);
    if (def.type === 'duel') this.points = DUEL.start;
  }

  /** Seconds the stretch before gate `i` is worth. */
  private allowance(i: number): number {
    return (this.gates[i]! - (i ? this.gates[i - 1]! : 0)) / (this.def.clock?.pace ?? 14);
  }

  get lap(): number {
    return Math.min(Math.max(1, this.def.laps ?? 1), Math.floor(this.s / this.line.length) + 1);
  }

  /** Where the next gate stands, or null after the last. `more` = the one after it. */
  gate(more = 0): { x: number; z: number; y: number | null; last: boolean; half: number; /** On the motorway: the way it is driven through, for a gate across the whole carriageway. */ across?: { ux: number; uz: number } } | null {
    const i = this.next + more;
    const s = this.gates[i];
    if (s === undefined) return null;
    const p = this.line.at(s);
    const last = i === this.gates.length - 1;
    const wide = this.def.motorway?.gates[i];
    if (wide) return { x: wide.x, z: wide.z, y: wide.y, last, half: wide.half, across: { ux: p.ux, uz: p.uz } };
    return { x: p.x, z: p.z, y: p.y, last, half: this.line.point(s).half };
  }

  /** The player's place among those still racing and those through. */
  place(): number {
    return 1 + this.rivals.filter((r) => (r.finished !== null ? true : r.s > this.s)).length;
  }

  /** One step. `others`: what the rivals have to drive round (the player's car, traffic). */
  update(dt: number, me: Me, others: readonly Obstacle[]): Result | null {
    if (this.over) return this.over;
    this.flash = null;
    this.time += dt;
    const { def, line, rivals } = this;
    const end = this.total;

    // ---- the field
    for (const [i, r] of rivals.entries()) {
      const before = r.s;
      r.form = this.formOf(r);
      // the hunter of the second run stays behind a player who drives; one who crawls is passed, and has lost
      r.follow = def.type === 'duel' && this.leg === 2 && me.speed > 9 ? { s: this.s, speed: me.speed } : null;
      r.update(dt, def.type === 'duel' && this.leg === 2 ? Infinity : end, [...others, ...rivals.filter((o) => o !== r).map((o) => o.obstacle())]);
      if (r.finished === null && r.s >= end) {
        // the first in goes furthest on, the others stop behind it with a gap
        r.out = def.motorway?.after ? Math.max(25, line.length - end - 30 - 14 * rivals.filter((o) => o.finished !== null).length) : 16 + 9 * rivals.filter((o) => o.finished === null).length;
        r.finished = this.time;
      }
      if (def.type === 'speedtrap') for (const g of this.gates) if (before < g && r.s >= g) this.rivalTrapped[i]! += kmh(r.speed);
    }

    // ---- the player on the line
    const at = line.project(me.x, me.z, this.s);
    // … but on the course nobody comes farther than the gate he still has to pass
    this.off = at.off;
    if (at.off < 60) this.s = Math.min(Math.max(this.s - 4, at.s), (this.gates[this.next] ?? Infinity) + 6);
    this.top = Math.max(this.top, kmh(me.speed));
    this.walking = me.riding ? 0 : this.walking + dt;
    if (this.walking > OFF_LIMIT) return this.end({ place: null, won: false, share: 0, score: 0, text: 'Zu Fuß gewinnt man kein Rennen.' });
    this.gateStep(me);

    switch (def.type) {
      case 'drift':
        this.drift(dt, me);
        break;
      case 'checkpoint':
        this.left -= dt;
        if (this.left <= 0 && this.next < this.gates.length) return this.end({ place: null, won: false, share: 0, score: 0, text: `Zeit um. ${this.next} von ${this.gates.length} Punkten.` });
        break;
      case 'duel': {
        const over = this.duel(dt);
        if (over) return over;
        break;
      }
      default:
    }
    return this.next >= this.gates.length ? this.finish() : null;
  }

  /** The gates count in their order only, and only when driven through, from either side: whoever cuts the course has to come back to the one he left out. */
  private gateStep(me: Me): void {
    const { was } = this;
    this.was = { x: me.x, z: me.z };
    const g = this.gate();
    if (!g) return;
    const s = this.gates[this.next]!;
    const { ux, uz } = this.line.at(s);
    const along = (p: { x: number; z: number }): number => (p.x - g.x) * ux + (p.z - g.z) * uz;
    const beside = (p: { x: number; z: number }): number => (p.x - g.x) * -uz + (p.z - g.z) * ux;
    this.armed ||= Math.hypot(me.x - g.x, me.z - g.z) > AWAY;
    const [now, side, reach] = [along(me), beside(me), this.reach()];
    const step = was ? Math.hypot(me.x - was.x, me.z - was.z) : Infinity;
    let through = Math.abs(side) < reach && now >= -2 && now < 4;
    if (!through && was && step < JUMP && along(was) * now < 0) {
      const t = along(was) / (along(was) - now);
      through = Math.abs(beside(was) + (side - beside(was)) * t) < reach;
    }
    if (through && this.armed) {
      this.passed(me);
      this.next++;
      this.missed = false;
      if (Math.abs(this.s - s) > JUMP) this.s = s; // he came by another way
      const then = this.gate();
      this.armed = !then || Math.hypot(me.x - then.x, me.z - then.z) > AWAY;
    } else if (was && step < JUMP && !this.missed && me.speed > MISSED.speed && this.awayFromLeg(me, s, reach)) {
      // on the course behind the gate, and driving on along it (not towards the gate on a road the course comes back on)
      // however far along: up to the finish, on a lap up to where the way to this gate begins again
      const rest = this.line.closed ? this.line.length - (s - (this.gates[this.next - 1] ?? 0)) : this.total - s;
      const on = this.line.project(me.x, me.z, s, 0, rest);
      const way = this.line.at(on.s);
      this.missed = on.off < reach && on.s > s + MISSED.from && (me.x - was.x) * way.ux + (me.z - was.z) * way.uz > 0.7 * step;
    }
  }

  /** He is not on the stretch that leads to the next gate, at `s`. */
  private awayFromLeg(me: Me, s: number, reach: number): boolean {
    const from = this.gates[this.next - 1] ?? 0;
    return this.line.project(me.x, me.z, from, 0, s - from).off >= Math.min(reach, NEAR);
  }

  /** The course from the last gate (or the start) to the next one, in the shape of a way. */
  wayToGate(): { x: number; z: number; y: number | null }[] {
    const to = this.gates[this.next];
    if (to === undefined) return [];
    const from = this.gates[this.next - 1] ?? 0;
    const n = Math.max(1, Math.ceil((to - from) / 6));
    return Array.from({ length: n + 1 }, (_, k) => (({ x, z, y }) => ({ x, z, y }))(this.line.at(from + ((to - from) * k) / n)));
  }

  /** The course from the next gate on, gate by gate: what the small map shows beyond the way there. */
  legs(count: number): { x: number; z: number }[][] {
    const out: { x: number; z: number }[][] = [];
    for (let i = this.next; i < this.next + count && i + 1 < this.gates.length; i++) {
      const [from, to] = [this.gates[i]!, this.gates[i + 1]!];
      const n = Math.max(1, Math.ceil((to - from) / 12));
      out.push(Array.from({ length: n + 1 }, (_, k) => (({ x, z }) => ({ x, z }))(this.line.at(from + ((to - from) * k) / n))));
    }
    return out;
  }

  /** How far beside the next gate it still counts: on the motorway anywhere on the carriageway and its hard shoulder, not on the other one. */
  private reach(): number {
    const wide = this.def.motorway?.gates[this.next];
    return wide ? wide.half + 5 : NEAR;
  }

  /** Holds the field together: the one in front eases off a little, the one behind finds a little more. Fades out over the last fifth. */
  private formOf(r: Rival): number {
    const gap = r.s - this.s; // positive = the rival leads
    const fade = Math.min(1, Math.max(0, (this.total - Math.max(r.s, this.s)) / (this.total * 0.2)));
    if (this.def.type === 'duel') {
      // the one in front waits a little for his hunter, the hunter does not let himself be shaken off easily
      return this.leg === 1 ? Math.max(0.7, 0.97 - Math.max(0, gap - 35) / 220) : Math.min(1.08, 0.97 + Math.max(0, -gap - 35) / 350);
    }
    const band = BAND[this.def.level ?? 2];
    return 0.95 + fade * band * Math.max(-0.12, Math.min(0.08, -gap / 600));
  }

  private passed(me: Me): void {
    const { def } = this;
    const last = this.next === this.gates.length - 1;
    const camera = def.motorway ? this.next === def.motorway.trap : false;
    if (camera) this.camera = kmh(me.speed);
    if (def.type === 'speedtrap' || camera) {
      if (def.type === 'speedtrap') this.trapped += kmh(me.speed);
      this.flash = camera ? `Topspeed-Blitzer: ${this.camera} km/h` : `Blitzer: ${kmh(me.speed)} km/h`;
    } else if (def.type === 'checkpoint' && !last) {
      const more = this.allowance(this.next + 1);
      this.left += more;
      this.flash = `+${more.toFixed(1)} s`;
    } else if (this.line.closed && !last && Math.abs(this.gates[this.next]! % this.line.length) < 1) this.flash = `Runde ${this.lap + 1}`;
  }

  // ---------------------------------------------------------------- drift
  private drift(dt: number, me: Me): void {
    const sliding = me.riding && Math.abs(me.slip) > DRIFT.minSlip && me.speed > DRIFT.minSpeed;
    if (me.crashed && this.series > 0) {
      this.series = 0;
      this.factor = 1;
      this.seriesFor = 0;
      this.flash = 'Angeeckt. Serie weg.';
      return;
    }
    if (sliding) {
      this.straight = 0;
      this.seriesFor += dt;
      this.factor = 1 + Math.min(4, Math.floor(this.seriesFor / DRIFT.combo));
      this.series += Math.min(1.1, Math.abs(me.slip)) * me.speed * DRIFT.rate * this.factor * dt;
    } else if (this.series > 0 && (this.straight += dt) > DRIFT.hold) this.bank();
  }

  /** For going back a few seconds (a missed drift): what was banked since then is taken back, the clock and the rivals run on. */
  keep(): () => void {
    const { points, s } = this;
    return () => {
      this.s = s;
      if (this.def.type !== 'drift') return;
      this.points = points;
      this.series = this.seriesFor = this.straight = 0;
      this.factor = 1;
    };
  }

  private bank(): void {
    if (this.series < 1) return;
    this.points += Math.round(this.series);
    this.flash = `+${Math.round(this.series)}`;
    this.series = 0;
    this.factor = 1;
    this.seriesFor = 0;
  }

  // ---------------------------------------------------------------- duel
  private duel(dt: number): Result | null {
    const r = this.rivals[0];
    if (!r) return null;
    const gap = this.leg === 1 ? r.s - this.s : this.s - r.s; // metres the hunted one is ahead
    const close = Math.max(0, Math.min(1, (DUEL.far - gap) / (DUEL.far - DUEL.near)));
    if (this.leg === 1) {
      this.points += DUEL.perSecond * close * dt;
      this.ahead = gap < -3 ? this.ahead + dt : 0;
      if (this.ahead > DUEL.lead) return this.end({ place: 1, won: true, share: 1, score: Math.round(this.points), text: 'Überholt und vorn geblieben. Das war es.' });
      this.lost = gap > DUEL.lostGap ? this.lost + dt : 0;
      if (this.lost > DUEL.lost) return this.end({ place: 2, won: false, share: 0, score: 0, text: 'Abgehängt worden.' });
    } else {
      this.points -= DUEL.perSecond * 1.25 * close * dt;
      if (this.points <= 0) return this.end({ place: 2, won: false, share: 0, score: 0, text: 'Er klebt dir an der Stoßstange. Punkte weg.' });
      this.lost = gap > DUEL.lostGap ? this.lost + dt : 0;
      if (this.lost > DUEL.lost) return this.end({ place: 1, won: true, share: 1, score: Math.round(this.points), text: 'Abgehängt. Er sieht dich nicht mehr.' });
      this.ahead = gap < -3 ? this.ahead + dt : 0;
      if (this.ahead > DUEL.lead) return this.end({ place: 2, won: false, share: 0, score: 0, text: 'Überholt worden.' });
    }
    return null;
  }

  /** The duel's second run begins: both are back at the start, the rival behind. */
  secondLeg(rival: Rival): void {
    this.leg = 2;
    this.legOver = false;
    this.rivals[0] = rival;
    this.s = 0;
    this.next = 0;
    this.ahead = this.lost = 0;
    this.missed = this.armed = false;
    this.was = null;
  }

  // ---------------------------------------------------------------- the end
  private finish(): Result | null {
    const { def, rivals } = this;
    const of = rivals.length + 1;
    if (def.type === 'duel') {
      if (this.leg === 1) {
        this.legOver = true;
        return null;
      }
      return this.end({ place: 1, won: true, share: 1, score: Math.round(this.points), text: `Durch, mit ${Math.round(this.points)} Punkten Vorsprung.` });
    }
    if (def.type === 'drift') {
      this.bank();
      const d = def.drift ?? { bronze: 1, silver: 2, gold: 3 };
      const medal = this.points >= d.gold ? 'gold' : this.points >= d.silver ? 'silver' : this.points >= d.bronze ? 'bronze' : null;
      const share = medal === 'gold' ? 1 : medal === 'silver' ? 0.6 : medal === 'bronze' ? 0.3 : 0;
      return this.end({ place: null, won: medal !== null, share, score: this.points, medal, text: medal ? `${this.points} Punkte.` : `${this.points} Punkte. Bronze gibt es ab ${d.bronze}.` });
    }
    if (def.type === 'checkpoint') {
      const spare = Math.max(0, this.left);
      return this.end({ place: 1, won: true, share: Math.min(1.5, 1 + spare / 100), score: Math.round(this.time * 10) / 10, text: `Alle Punkte in ${clock(this.time)}, ${spare.toFixed(1)} s übrig.` });
    }
    if (def.type === 'speedtrap') {
      // who is not through yet gets what he would still collect at his pace
      const sums = rivals.map((r, i) => this.rivalTrapped[i]! + this.gates.filter((g) => g > r.s).reduce((a, g) => a + kmh(this.rivalSpeedAt(r, g)), 0));
      const place = 1 + sums.filter((v) => v > this.trapped).length;
      return this.end({ place, of, won: place === 1, share: SHARES[place - 1] ?? 0, score: this.trapped, text: `${this.trapped} km/h zusammen. Bester Gegner: ${Math.max(0, ...sums)}.` });
    }
    const place = 1 + rivals.filter((r) => r.finished !== null).length;
    return this.end({ place, of, won: place === 1, share: SHARES[place - 1] ?? 0, score: Math.round(this.time * 10) / 10, text: `Zeit: ${clock(this.time)}.` });
  }

  private rivalSpeedAt(r: Rival, s: number): number {
    return bendSpeed(r.pace, this.line.point(s).radius) * 0.93;
  }

  /** Given up, or thrown out. */
  abandon(text = 'Aufgegeben.', caught = false): Result {
    return this.end({ place: null, won: false, share: 0, score: 0, text, ...(caught && { caught }) });
  }

  private end(r: Omit<Result, 'of'> & { of?: number }): Result {
    if (this.def.motorway && !this.over && this.next >= this.gates.length) r = { ...r, text: `${r.text} ${this.camera ? `Topspeed-Blitzer: ${this.camera} km/h, ` : ''}${this.camera ? 'Spitze' : 'Spitze:'} ${this.top} km/h.` };
    return (this.over ??= { of: this.rivals.length + 1, ...r });
  }

  // ---------------------------------------------------------------- for the panel
  board(me: Me): Board {
    const { def } = this;
    const way = Math.min(1, this.s / this.total);
    const laps = def.laps && def.laps > 1 ? `Runde ${this.lap} / ${def.laps}` : `${Math.max(0, Math.round(this.total - this.s))} m`;
    const bars: Board['bars'] = [{ id: 'way', label: def.laps && def.laps > 1 ? 'Runden' : 'Strecke', value: way, text: laps }];
    let place = this.rivals.length ? `${this.place()} / ${this.rivals.length + 1}` : '';
    let note = '';
    switch (def.type) {
      case 'drift': {
        const gold = def.drift?.gold ?? 1;
        bars.push({ id: 'points', label: 'Punkte', value: Math.min(1, this.points / gold), text: String(this.points) });
        bars.push({ id: 'series', label: `Serie ×${this.factor}`, value: Math.min(1, this.series / (gold / 4)), text: this.series >= 1 ? `+${Math.round(this.series)}` : '' });
        place = '';
        break;
      }
      case 'speedtrap':
        bars.push({ id: 'sum', label: 'Summe', value: Math.min(1, this.next / this.gates.length), text: `${this.trapped} km/h` });
        note = `Nächster Blitzer: ${Math.max(0, Math.round((this.gates[this.next] ?? this.total) - this.s))} m · jetzt ${kmh(me.speed)} km/h`;
        break;
      case 'checkpoint':
        bars.push({ id: 'time', label: 'Zeit', value: Math.min(1, this.left / 30), alarm: this.left < 6, text: `${Math.max(0, this.left).toFixed(1)} s` });
        place = `Tor ${this.next} / ${this.gates.length}`;
        break;
      case 'duel':
        bars.push({ id: 'points', label: this.leg === 1 ? 'Punkte sammeln' : 'Punkte halten', value: Math.min(1, this.points / (DUEL.start * 2)), alarm: this.leg === 2 && this.points < DUEL.start * 0.3, text: String(Math.max(0, Math.round(this.points))) });
        place = this.leg === 1 ? 'Lauf 1: du jagst' : 'Lauf 2: du wirst gejagt';
        break;
      default:
        bars.push({ id: 'time', label: 'Zeit', value: 0, text: clock(this.time) });
    }
    return { place, bars, note: this.flash ?? (this.missed ? 'Punkt ausgelassen! Umdrehen, die Pfeile führen zurück.' : note) };
  }
}
