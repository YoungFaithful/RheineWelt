// Driving a line, bus or tram: stop at the mark, the doors go by themselves, people out and in, by the timetable, and
// gently; every stop is paid at once. Begun at a first stop, or taken over on the way (`on`). Which
// of the two it is, only the `LineVehicle` knows (docs/dev/line-job-interface.md). Pure.
import { formatEuro, toCents } from '../../../core/money';
import { Care, type CareRule, type Rough } from './care';
import { payFactor } from './pay';
import { clock, type End, type Goal, type Me, type Out, type Work } from './work';

export interface LineStop {
  name: string;
  /** Where the FRONT belongs. */
  x: number;
  z: number;
  /** Metres from the start of the turn. */
  s: number;
  side: 'left' | 'right';
  /** The way the vehicle stands there. */
  heading?: number;
  /** Seconds from the departure at the first stop; left out: planned from the way. */
  due?: number;
  waiting?: number;
}
/** One turn on a line, from its first to its last stop. */
export interface LineTurn {
  ref: string;
  to: string;
  mode: 'bus' | 'tram';
  length: number;
  stops: LineStop[];
  /** Taken over on the way: metres where that was. */
  from?: { s: number };
  /** It begins at its first stop, though he sits in it already: the clock starts when he leaves there, and nobody is on board. */
  fresh?: boolean;
}
export interface LineVehicle {
  turns(): LineTurn[];
  begin(turn: LineTurn | null): void;
  driven(): boolean;
  speed(): number;
  way(): number;
  off(): number;
  doors(open: boolean, side: 'left' | 'right'): boolean;
  doorState(): 'closed' | 'opening' | 'open' | 'closing';
  hold(on: boolean): void;
  exchange?(n: number, inward: number, outward: number): void;
  /** The job makes for stop `n` now. */
  next?(n: number): void;
  /** Where the arrows lead first, when the shortest way to the stop is not the way of the line; null = to the stop. */
  lead?(): Goal | null;
  /** True once after a red light was run. */
  ranRed?(): boolean;
  /** The line this vehicle is on already, from here on; null = none, or no stop ahead. */
  onward?(): LineTurn | null;
  /** After the last stop of this turn: the one that goes back from here. */
  back?(turn: LineTurn): LineTurn | null;
  /** The way to stop `n` where the arrows must not look for one of their own (a bus lane, a track); null = they may. */
  path?(n: number): readonly { x: number; z: number; y?: number | null }[] | null;
  /** It stands across the lane at the stop, or the wrong way round. */
  askew?(): boolean;
  /** It has left its line for good. */
  lost?(): boolean;
}

/** More than this is a long vehicle, metres. */
const LONG = 15;
export const isLong = (t: Pick<LineTurn, 'length'>): boolean => t.length > LONG;
/** m/s between the stops and seconds at each: about 19 km/h over all, as in a real timetable. */
export const PACE = 6;
export const STAY = 14;
export const dueAt = (turn: LineTurn, n: number): number => turn.stops[n]!.due ?? Math.round((turn.stops[n]!.s - turn.stops[0]!.s) / PACE + n * STAY);
/** Seconds off the timetable: up to `good` it is punctual, from `late` on it costs, from `bad` on twice as much. */
export const PUNCTUAL = { good: 20, late: 30, bad: 90 };

/** Cents for a stop served, `metres` after the one before, so many seconds off its time (null: the first one). */
export function stopPay(metres: number, off: number | null, long: boolean): number {
  const d = Math.abs(off ?? PUNCTUAL.late);
  const time = d <= PUNCTUAL.good ? 30 : d <= PUNCTUAL.late ? 0 : d <= PUNCTUAL.bad ? -20 : -40;
  return toCents(Math.max(10, Math.round((30 + 0.14 * metres + time) * (long ? 1.1 : 1) * payFactor())));
}
/** Share of the money that is left with this mood on board. */
export const moodFactor = (mood: number): number => 0.6 + 0.4 * mood;
/** What people who stand and hold on to a strap mind. */
const PEOPLE: CareRule = { hit: { free: 1.5, per: 0.03 }, landing: { free: 0.35, per: 0.3 }, brake: { free: 4.5, per: 0.02 }, corner: { free: 4.5, per: 0.02 }, time: 0 };
const COST = { red: 0.1, missed: 0.08, doors: 0.15 };
/** At every stop served some of the anger gets off too. */
const CALM = 0.03;
/** It stands: slower than this, m/s, for so many seconds. */
const STANDS = 3 / 3.6;
const STILL = 1;
/** Its front so far from the mark along the road, metres (a long vehicle more), and to the side. */
const ALONG = { short: 12, long: 15 };
const ASIDE = 4;
/** Metres before the stop from which the panel says how far it is; nearer than `SPEAK` whoever stands is told what is missing. */
const TELLS = 80;
const SPEAK = 45;
/** Seconds between two such words. */
const AGAIN = 6;
/** Seconds the doors stay open: about three. */
const openFor = (people: number): number => Math.min(4, 2.2 + 0.08 * people);
/** Seconds away from the wheel, or from the line, before a line taken over on the way is over. */
const GONE = 1.5;
/** Seconds in motion with open doors before it counts as driving off. */
const ROLLS = 0.7;
/** Seconds away from the wheel before the turn is over. */
const AWAY = 30;

const MOANS: Record<Rough | 'red', string> = {
  hit: 'Fahrgäste murren: „Festhalten hilft da auch nicht mehr!“',
  landing: 'Fahrgäste murren: „Wir sind kein Flugzeug!“',
  brake: 'Fahrgäste murren: „Sachte mit der Bremse!“',
  corner: 'Fahrgäste murren: „Das war eine Kurve, keine Rennstrecke!“',
  red: 'Fahrgäste murren: „Das war Rot!“',
};

/** What its display says, and once where it ends, if that is before the place on the display: "789 → Monheim (bis Kantstraße)". */
export function lineName(turn: Pick<LineTurn, 'ref' | 'to' | 'stops'>): string {
  const last = turn.stops[turn.stops.length - 1]!.name;
  const [a, b] = [turn.to, last].map((w) => w.toLowerCase().replace(/\bhbf\b/, 'hauptbahnhof')) as [string, string];
  return `Linie ${turn.ref} → ${turn.to}${a.includes(b) || b.includes(a) ? '' : ` (bis ${last})`}`;
}

export interface Aboard {
  /** With those who are getting in, without those who are getting out. */
  load: number;
  /** null = it is not at a stop. */
  change: { inward: number; outward: number } | null;
}

export class LineJob implements Work {
  readonly rule = 'An der Marke anhalten, die Türen gehen von allein. Pünktlich und sanft gibt mehr Geld.';
  readonly name: string;
  end: End | null = null;
  earned = 0;
  /** The stop he makes for, or stands at. */
  at = 0;
  /** On board. */
  load = 0;
  readonly mood = new Care(PEOPLE);
  /** Seconds since the first departure; null = still at the first stop. */
  time: number | null = null;
  served = 0;
  punctual = 0;
  /** Seconds the people still need; null = the stop has not counted yet. */
  private left: number | null = null;
  /** Seconds off the timetable when he came to stand; null = he has not. */
  private off: number | null = null;
  /** Seconds it has stood right at the stop. */
  private stood = 0;
  private doors: 'open' | 'shut' | null = null;
  private told = 0;
  private away = 0;
  /** Seconds in motion with open doors. */
  private rolls = 0;
  private quietFor = 0;
  private changing = { inward: 0, outward: 0 };
  private anger = 0;

  constructor(
    readonly turn: LineTurn,
    private vehicle: LineVehicle,
    private out: Out,
    private random: () => number = Math.random,
    /** Taken over on the way: no plate for getting out, the clock runs, people are on board. */
    readonly on = false,
  ) {
    this.name = lineName(turn);
    vehicle.begin(turn);
    vehicle.next?.(0);
    const { name, side } = turn.stops[0]!;
    if (!on) {
      out.say(`Linie ${turn.ref}: los geht es an der Haltestelle ${name}.`, 5);
      return;
    }
    // it was taken with its doors open
    if (vehicle.doorState() === 'open') vehicle.doors(false, side);
    if (turn.fresh) return;
    this.time = 0;
    this.load = 2 + Math.floor(random() * (isLong(turn) ? 18 : 10));
    out.say(`${this.name} · nächster Halt: ${name}`, 7);
  }

  goal(): Goal | null {
    const s = this.turn.stops[this.at];
    return this.end || !s ? null : { x: s.x, z: s.z, radius: 4 };
  }

  /** For whoever shows the people inside: how many are on board, and at a stop how many of them are getting in and out just now. */
  aboard(): Aboard {
    return { load: this.load, change: this.left === null ? null : { ...this.changing } };
  }

  /** Where people stand and wait for him. */
  crowd(): LineStop | null {
    return this.end ? null : (this.turn.stops[this.at] ?? null);
  }

  lead(): Goal | null {
    return this.end ? null : (this.vehicle.lead?.() ?? null);
  }

  trail(): ReturnType<NonNullable<Work['trail']>> {
    return this.end ? null : (this.vehicle.path?.(this.at) ?? null);
  }

  /** The stop he makes for, seen from the front of the vehicle: metres along (negative: still before it) and what keeps it from counting. */
  private seen(): { along: number; missing: string | null } {
    const v = this.vehicle;
    const along = v.way() - this.turn.stops[this.at]!.s;
    const reach = isLong(this.turn) ? ALONG.long : ALONG.short;
    const metres = `${Math.round(Math.abs(along))} m`;
    const missing =
      along < -reach ? `weiter vor, noch ${metres}`
      : along > reach ? `zu weit, ${metres} zurück`
      // where a turn begins he may still face the way he came
      : this.at > 0 && v.askew?.() ? 'gerade hinstellen, in Fahrtrichtung'
      : v.off() > ASIDE ? 'näher an den Bordstein'
      : v.speed() >= STANDS ? 'erst anhalten'
      : null;
    return { along, missing };
  }

  update(dt: number, me: Me): void {
    if (this.end) return;
    const v = this.vehicle;
    if (this.time !== null) this.time += dt;
    if (!v.driven()) {
      if ((this.away += dt) > (this.on ? GONE : AWAY)) this.leave('Abgestellt', 'Die Fahrgäste sind zu Fuß weiter.');
      return;
    }
    if (this.on && v.lost?.()) {
      if ((this.away += dt) > GONE) this.leave('Linie verlassen', 'Weit ab von der Strecke.');
      return;
    }
    this.away = 0;
    this.feel(dt, me);
    if (this.left === null) this.come(dt);
    else this.change(dt, this.left);
  }

  /** On the way to the stop: it counts once it stands there; one that is passed is gone. The first of a whole turn waits for him. */
  private come(dt: number): void {
    const v = this.vehicle;
    const { along, missing } = this.seen();
    if (missing === null) {
      if ((this.stood += dt) >= STILL) this.serve();
      return;
    }
    this.stood = 0;
    if ((this.at > 0 || this.on) && along > 25) return this.miss();
    this.told -= dt;
    if (Math.abs(along) < SPEAK && v.speed() < STANDS && this.told <= 0) {
      this.told = AGAIN;
      this.out.say(`${this.turn.stops[this.at]!.name}: ${missing}.`, 4);
    }
  }

  /** It stands right: it is held, the doors open, people get out and in. */
  private serve(): void {
    const n = this.at;
    const stop = this.turn.stops[n]!;
    this.vehicle.hold(true);
    // too early costs nothing: nobody has to wait with open doors
    if (this.time !== null) this.off = Math.max(0, this.time - dueAt(this.turn, n));
    const last = n === this.turn.stops.length - 1;
    const outward = last ? this.load : n === 0 && !this.on ? 0 : Math.round(this.load * (0.1 + 0.35 * this.random()));
    const inward = last ? 0 : (stop.waiting ?? 1 + Math.floor(this.random() * (isLong(this.turn) ? 9 : 6)));
    this.load += inward - outward;
    this.changing = { inward, outward };
    this.left = openFor(inward + outward);
    this.vehicle.exchange?.(n, inward, outward);
    this.out.say(`${stop.name}: ${[outward && `${outward} steigen aus`, inward && `${inward} steigen ein`].filter(Boolean).join(', ') || 'niemand steigt aus'}.`, 4);
  }

  /** While the stop is served. Doors that are busy, or refuse because it still rolls, are asked again. */
  private change(dt: number, left: number): void {
    const v = this.vehicle;
    const { side } = this.turn.stops[this.at]!;
    const state = v.doorState();
    const tram = this.turn.mode === 'tram';
    if (this.doors === null) {
      if (state !== 'open' && !v.doors(true, side)) return;
      this.doors = 'open';
      return this.out.sound?.(tram ? 'tram_door' : 'bus_door', 0.8);
    }
    if (this.doors === 'shut') {
      if (state === 'closed') this.depart();
      return;
    }
    if (state !== 'open') return;
    // a nudge from another car is not driving off; a vehicle that could not be held is
    this.rolls = v.speed() > 1 ? this.rolls + dt : 0;
    if (this.rolls > ROLLS) this.upset(COST.doors, 'Mit offenen Türen losgefahren!');
    this.left = this.rolls > ROLLS ? 0 : Math.max(0, left - dt);
    if (this.left > 0) return;
    if (this.at === this.turn.stops.length - 1) return this.depart();
    if (!v.doors(false, side)) return;
    this.doors = 'shut';
    this.out.sound?.(tram ? 'tram_door_close' : 'bus_door', 0.8);
  }

  /** Doors shut (or, at the last stop, everybody out): it counts, is paid, and on to the next. */
  private depart(): void {
    const n = this.at;
    const { stops, from } = this.turn;
    const metres = stops[n]!.s - (n ? stops[n - 1]!.s : (from?.s ?? stops[0]!.s));
    const pay = toCents(Math.round((stopPay(metres, this.off, isLong(this.turn)) / 100) * moodFactor(this.mood.value)));
    this.earned += pay;
    this.out.pay(pay, `Linie ${this.turn.ref}: ${stops[n]!.name}`);
    this.served++;
    if (this.off !== null && this.off <= PUNCTUAL.good) this.punctual++;
    this.mood.value = Math.min(1, this.mood.value + CALM);
    this.time ??= 0;
    this.next();
  }

  private miss(): void {
    this.upset(COST.missed, `Vorbeigefahren: ${this.turn.stops[this.at]!.name}. Da wollte jemand aussteigen.`);
    this.next();
  }

  private next(): void {
    this.left = this.off = this.doors = null;
    this.stood = this.told = this.rolls = 0;
    this.vehicle.hold(false);
    if (++this.at < this.turn.stops.length) {
      this.vehicle.next?.(this.at);
      return this.out.say(`Nächster Halt: ${this.turn.stops[this.at]!.name}`, 4);
    }
    const all = this.turn.stops.length;
    const mood = this.mood.value;
    const share = this.served / all;
    const good = share >= 0.6;
    this.finish(good ? 'Endstation' : 'Leerfahrt', good ? `${clock(this.time ?? 0)} unterwegs` : 'Zu viele Haltestellen ausgelassen', good, Math.round(100 * (0.5 * share + (0.25 * this.punctual) / Math.max(1, all - (this.on ? 0 : 1)) + 0.25 * mood)));
  }

  private feel(dt: number, me: Me): void {
    this.quietFor -= dt;
    const cost = this.mood.update(dt, me);
    this.anger = cost > 0 ? this.anger + cost : Math.max(0, this.anger - dt * 0.02);
    if (this.mood.rough && this.anger > 0.03) this.moan(MOANS[this.mood.rough]);
    if (this.vehicle.ranRed?.()) this.upset(COST.red, MOANS.red);
  }

  private moan(text: string): void {
    this.anger = 0;
    if (this.quietFor > 0) return;
    this.quietFor = 7;
    this.out.say(text, 4);
  }

  private upset(cost: number, text: string): void {
    this.mood.value = Math.max(0, this.mood.value - cost);
    this.out.say(text, 4);
  }

  /** Given up; what the stops paid stays his. */
  quit(why: string): void {
    if (!this.end) this.leave('Abgebrochen', why);
  }

  /** Over before the last stop. Whoever only drove a line on gets a line of text, no plate. */
  private leave(title: string, text: string): void {
    this.finish(title, text, false);
    if (!this.on) return;
    this.end = { ...this.end!, quiet: true };
    this.out.say(`Linie ${this.turn.ref} – ${title}. ${this.served ? `${this.served} ${this.served === 1 ? 'Haltestelle' : 'Haltestellen'}, ${formatEuro(this.earned)}.` : 'Keine Haltestelle bedient.'}`, 5);
  }

  private finish(title: string, text: string, won: boolean, points?: number): void {
    const rides = Math.max(1, this.turn.stops.length - (this.on ? 0 : 1));
    this.end = {
      title, text, won, time: null,
      ...(won && points !== undefined && !this.on && { points }), // a piece of a line is no best result

      lines: points === undefined ? [] : [`1. Haltestellen  ${this.served} / ${this.turn.stops.length}`, `2. pünktlich  ${this.punctual} / ${rides}`, `3. Stimmung  ${Math.round(this.mood.value * 100)} %`, `4. zusammen  ${points} von 100 Punkten`],
    };
  }

  dispose(): void {
    this.vehicle.hold(false);
    this.vehicle.begin(null);
  }

  /** Behind the name of the next stop: how far, or what is missing. */
  private hint(): string {
    const { along, missing } = this.seen();
    if (missing === null || along < -TELLS) return '';
    return ` · ${this.vehicle.speed() >= STANDS && along < 0 && !missing.startsWith('erst') ? `${Math.round(-along)} m` : missing}`;
  }

  board(): ReturnType<Work['board']> {
    const n = Math.min(this.at, this.turn.stops.length - 1);
    const stop = this.turn.stops[n]!;
    const left = this.time === null ? null : dueAt(this.turn, n) - this.time;
    const mood = this.mood.value;
    return {
      bars: [
        { id: 'job-time', label: 'Fahrplan', value: left === null ? 1 : Math.max(0, Math.min(1, left / 90)), text: left === null ? 'Abfahrt' : left >= 0 ? clock(left) : `+${clock(-left)}`, alarm: left !== null && left < -PUNCTUAL.late },
        { id: 'job-care', label: 'Stimmung', value: mood, text: `${Math.round(mood * 100)} %`, alarm: mood < 0.3 },
        { id: 'job-open', label: 'Halt', value: 0, text: `${n + 1} / ${this.turn.stops.length}` },
        { id: 'job-load', label: 'Fahrgäste', value: 0, text: String(this.load) },
      ],
      note: this.left === null ? `${n === this.turn.stops.length - 1 ? 'Endstation' : 'Nächster Halt'}: ${stop.name}${this.end ? '' : this.hint()}` : this.doors === 'shut' ? 'Türen zu, dann weiter' : 'Fahrgastwechsel …',
    };
  }
}
