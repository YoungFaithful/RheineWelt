// The short messages that lead through the career: who writes what, and when. Texts and conditions are data
// (content/phone.json), in the order they are asked; here is only what the conditions mean and what is kept. Pure.
import phone from '@region/content/phone.json';
import { contactName } from '../../../core/names';
import type { StreichNews } from '../streich';
import type { CampNews } from '../camp';
import type { StevieNews } from './stevie';

/** All that is named has to hold. */
export interface When {
  /** The career has reached this level. */
  level?: number;
  /** So many different races won, on all levels. */
  wins?: number;
  /** [level, n]: so many different races won on this one. */
  on?: number[];
  /** Races lost or given up. */
  lost?: number;
  /** Minutes played since the career began, races and jobs included. */
  minutes?: number;
  /** Times the police came after the player. */
  chased?: number;
  /** Parts fitted, over all owned cars. */
  tuned?: number;
  /** In the pocket. */
  euros?: number;
  /** A dealer's car (kind) that he could pay now and does not own. */
  affords?: string;
  owns?: string;
  /** A kind of job that is on the map (its mark); one that is not built yet or switched off never is. */
  job?: string;
  /** This message has come before. */
  after?: string;
  /** The finale is open; the finale is won. */
  ready?: boolean;
  champion?: boolean;
  /** Races driven to the end or given up, won or not. */
  raced?: number;
  /** About the bus of Stevie (stevie.ts). */
  stevie?: StevieNews;
  /** Doorbells can be rung (`on`); the bet about them is won. */
  streich?: 'on' | StreichNews;
  /** About his tent (../camp): it stands; he has slept in it. */
  camp?: CampNews;
  /** One of these is enough. */
  any?: When[];
}

export interface Message {
  id: string;
  from: string;
  /** {rennen} = the nearest open race not won yet, {finale} = the last race, {wagen} = the name of `car`. */
  text: string;
  car?: string;
  when?: When;
  /** Once this holds the message has missed its moment and never comes. */
  until?: When;
  /** Does not wait for its turn: comes a moment after what it is about. */
  now?: boolean;
  /** Comes also while he drives Stevie's bus. */
  shift?: boolean;
  /** About an event of the town (its id, content/events/): comes only when it can be shown, and carries the way to its day. */
  event?: string;
  /** Comes again whenever its moment does: then it is new and at the top once more. */
  again?: boolean;
}

export const CONTACTS = phone.contacts as Readonly<Record<string, string>>;
export const MESSAGES = phone.messages as readonly Message[];

export interface Facts {
  level: number;
  wins: readonly number[];
  lost: number;
  minutes: number;
  chased: number;
  tuned: number;
  euros: number;
  owns(kind: string): boolean;
  /** Euros at a dealer's, or null. */
  price(kind: string): number | null;
  job(kind: string): boolean;
  ready: boolean;
  champion: boolean;
  stevie(what: StevieNews): boolean;
  streich?(what: 'on' | StreichNews): boolean;
  camp?(what: CampNews): boolean;
  /** This event of the town can be shown, and has a day ahead. */
  event?(id: string): boolean;
}

/** What the phone shows. */
export interface Sms {
  id: string;
  from: string;
  text: string;
  read: boolean;
  /** Id of the event it is about. */
  event?: string;
}

interface Got {
  id: string;
  read: boolean;
  /** What stood for {rennen} when it came. */
  race?: string;
}

/** Seconds of quiet driving before the first message (about 8 on the clock: the first pictures are slow and game time lags), between two, and before one that cannot wait. */
export const PACE = { first: 6, gap: 45, now: 4 } as const;

export class Story {
  private got: Got[] = [];
  /** Seconds since the last one came. */
  private since: number = PACE.gap - PACE.first;

  constructor(
    private messages: readonly Message[] = MESSAGES,
    /** Fills the marks in a text. */
    private fill: (mark: 'wagen' | 'finale', m: Message) => string = () => '',
  ) {}

  private holds(w: When, f: Facts): boolean {
    const least = (want: number | undefined, is: number): boolean => want === undefined || is >= want;
    const flag = (want: boolean | undefined, is: boolean): boolean => want === undefined || is === want;
    const price = w.affords === undefined ? 0 : f.price(w.affords);
    const won = f.wins.reduce((a, b) => a + b, 0);
    return (
      least(w.raced, won + f.lost) && (w.stevie === undefined || f.stevie(w.stevie)) && (w.streich === undefined || !!f.streich?.(w.streich)) && (w.camp === undefined || !!f.camp?.(w.camp)) && (!w.any || w.any.some((o) => this.holds(o, f))) &&
      least(w.level, f.level) && least(w.wins, won) && (!w.on || (f.wins[w.on[0]! - 1] ?? 0) >= w.on[1]!) &&
      least(w.lost, f.lost) && least(w.minutes, f.minutes) && least(w.chased, f.chased) && least(w.tuned, f.tuned) && least(w.euros, f.euros) &&
      (w.affords === undefined || (price !== null && f.euros >= price && !f.owns(w.affords))) &&
      (w.owns === undefined || f.owns(w.owns)) && (w.job === undefined || f.job(w.job)) &&
      (w.after === undefined || this.got.some((g) => g.id === w.after)) && flag(w.ready, f.ready) && flag(w.champion, f.champion)
    );
  }

  /** Time in which a message may come: the player drives or walks, no race, no job, no list. Returns the one that came. `race`: asked only when a text wants it. `shift`: he is in Stevie's bus, and only what belongs there comes. */
  step(dt: number, facts: () => Facts, race: () => string | null, shift = false): Sms | null {
    this.since += dt;
    if (this.since < PACE.now) return null;
    const f = facts();
    const due = this.messages.filter((m) => (!shift || m.shift) && (m.again || !this.got.some((g) => g.id === m.id)) && this.holds(m.when ?? {}, f) && (m.event === undefined || !!f.event?.(m.event)) && !(m.until && this.holds(m.until, f)));
    const m = due.find((o) => o.now) ?? (this.since >= PACE.gap ? due[0] : undefined);
    if (!m) return null;
    const street = m.text.includes('{rennen}') ? race() : undefined;
    if (street === null) return null; // everything open is won: nothing to send him to
    this.got = this.got.filter((g) => g.id !== m.id);
    this.got.push({ id: m.id, read: false, ...(street !== undefined && { race: street }) });
    this.since = 0;
    return this.inbox()[0]!;
  }

  /** Newest first. */
  inbox(): Sms[] {
    return this.got
      .flatMap((g) => {
        const m = this.messages.find((o) => o.id === g.id);
        if (!m) return [];
        const text = m.text.replace(/\{(\w+)\}/g, (_, mark: string) => (mark === 'rennen' ? (g.race ?? '') : this.fill(mark as 'wagen' | 'finale', m)));
        return [{ id: g.id, from: contactName(m.from, CONTACTS[m.from] ?? m.from), text, read: g.read, ...(m.event && { event: m.event }) }];
      })
      .reverse();
  }

  get unread(): number {
    return this.got.filter((g) => !g.read).length;
  }

  has(id: string): boolean {
    return this.got.some((g) => g.id === id);
  }

  read(id: string): void {
    const g = this.got.find((o) => o.id === id);
    if (g) g.read = true;
  }

  save(): Got[] {
    return this.got.map((g) => ({ ...g }));
  }

  restore(raw: unknown): void {
    const seen = new Set<string>();
    this.got = (Array.isArray(raw) ? (raw as Partial<Got>[]) : []).flatMap((g) => {
      if (!g || typeof g.id !== 'string' || seen.has(g.id) || !this.messages.some((m) => m.id === g.id)) return [];
      seen.add(g.id);
      return [{ id: g.id, read: g.read === true, ...(typeof g.race === 'string' && { race: g.race }) }];
    });
    this.since = PACE.gap - PACE.first;
  }
}
