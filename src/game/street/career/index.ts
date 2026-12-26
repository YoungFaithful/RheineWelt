// The career (switch `career`): four levels of races, the first one open at the start, the next after three won races,
// and the messages on the phone that lead through it. The racing mode asks which races exist and which are offered now,
// and tells it how one ended. Rules: rules.ts, content/career.json. Messages: story.ts, content/phone.json.
import type { Events } from '../../../core/events';
import { isOn } from '../../../core/switches';
import { kindOf } from '../../../vehicles/kinds';
import { priceOf } from '../catalogue';
import { TYPE_NAMES, type RaceDef } from '../races/rules';
import { districtOf, finaleOf, JOB_PAY, levelsOf, prizeOn, reached, shaped, TOP_LEVEL, WINS, winsOn, type CareerLevel, type Results } from './rules';
import type { StreichNews } from '../streich';
import type { CampNews } from '../camp';
import type { StevieNews } from './stevie';
import { Story, type Facts, type Sms } from './story';

export interface CareerContext {
  events: Events;
  races: readonly RaceDef[];
  /** The racing mode's records: race id (`@` and a difficulty behind it) to how often it was won. */
  results(): Results;
  /** Kinds of vehicle he owns, and how many parts are fitted to them. */
  owned(): readonly string[];
  tuned(): number;
  /** Cents in the pocket. */
  money(): number;
  /** Is this kind of job on the map? */
  job(kind: string): boolean;
  position(): { x: number; z: number };
  /** Has he been there, does his map show it? Left out: he knows it all. */
  known?(x: number, z: number): boolean;
  /** Stevie's bus (stevie.ts). */
  stevie?(): { readonly riding: boolean; is(what: StevieNews): boolean; asked(): void } | null;
  /** The bet about the doorbells (streich/); null: there are none to ring. */
  streich?(): { is(what: StreichNews): boolean } | null;
  /** The tent (../camp). */
  camp?(what: CampNews): boolean;
}

/** Which events of the town can be told of; the calendar says so once it is there. */
export type EventNews = (id: string) => boolean;

export interface CareerSave {
  level: CareerLevel;
  lost: number;
  chased: number;
  seconds: number;
  sms: unknown;
}

/** For the pages of the pause menu. */
export interface CareerStand {
  level: CareerLevel;
  /** Different races won on the level that is open now, and how many it takes to go on. */
  won: number;
  need: number;
  /** The last level; the finale is won. */
  top: boolean;
  champion: boolean;
}

export interface Inbox {
  /** Newest first. */
  all(): Sms[];
  readonly unread: number;
  read(id: string): void;
  /** This one has come. */
  has(id: string): boolean;
  /** It may be taken out though a job runs. */
  readonly inJob: boolean;
}

export interface Career {
  /** All races as they are driven in the career: rivals, difficulty and prize by level. */
  readonly races: readonly RaceDef[];
  /** Is it open to the player now? A race made up on the spot always is. */
  offers(d: RaceDef): boolean;
  /** A race is over and stands in the records. */
  ended(won: boolean): void;
  /** `free`: no race, no job, no list and no talk; only then a message comes. `shift`: he drives Stevie's bus with no list open, and Stevie's own come. */
  update(dt: number, free: boolean, shift?: boolean): void;
  /** Counts up whenever `offers` answers differently. */
  readonly stamp: number;
  readonly phone: Inbox;
  /** Factor on what jobs pay on this level. */
  readonly jobPay: number;
  /** Euros one won race brings on this level, on average. */
  readonly racePay: number;
  stand(): CareerStand;
  save(): CareerSave;
  /** After the records were read. An older save has no level: it is worked out from its wins. */
  restore(raw: unknown): void;
  /** Cheat: this level is open. */
  setLevel(level: CareerLevel): void;
  /** Set by the calendar (src/game/index.ts). */
  tells: EventNews;
  debugState(): Record<string, unknown>;
}

/** "Sprint Forststraße"; names that say it themselves ("Allee-Sprint", "Runde durch …", "Carlstadt – Hamm") stay alone. */
export function called(d: RaceDef): string {
  const name = d.name.replace(/ \(.*\)$/, '');
  return name.includes(TYPE_NAMES[d.type]) || name.startsWith('Runde ') || name.includes(' – ') ? name : `${TYPE_NAMES[d.type]} ${name}`;
}

export function createCareer(c: CareerContext): Career | null {
  if (!isOn('career')) return null;
  const levels = levelsOf(c.races);
  const finale = finaleOf(c.races, levels);
  const races = c.races.map((d) => shaped(d, levels.get(d.id)!, d.id === finale));
  const prizes = ([1, 2, 3, 4] as const).map((l) => prizeOn(l, c.races, levels, finale));
  let level: CareerLevel = 1;
  let ready = false;
  let stamp = 0;
  let [lost, chased, seconds] = [0, 0, 0];
  let hunted = false;
  let look = 0;
  const offers = (d: RaceDef): boolean => d.random === true || (d.id === finale ? ready : (levels.get(d.id) ?? 1) <= level);
  const won = (id: string): boolean => Object.entries(c.results()).some(([key, r]) => r.wins > 0 && key.split('@')[0] === id);
  const champion = (): boolean => finale !== null && won(finale);
  const wins = (): number[] => winsOn(levels, c.results());
  const last = races.find((d) => d.id === finale);
  const story = new Story(undefined, (mark, m) => (mark === 'finale' ? (last ? called(last) : '') : m.car ? kindOf(m.car).name : ''));

  function count(): void {
    const w = wins();
    const [now, open] = [reached(w, level), w[TOP_LEVEL - 1]! >= WINS];
    if (now !== level || (now === TOP_LEVEL && open) !== ready) stamp++;
    level = now;
    ready = now === TOP_LEVEL && open;
  }

  const facts = (): Facts => ({
    event: (id) => career.tells(id),
    level, wins: wins(), lost, chased, minutes: seconds / 60, tuned: c.tuned(), euros: c.money() / 100,
    owns: (kind) => c.owned().includes(kind), price: (kind) => priceOf(kindOf(kind)), job: c.job,
    ready, champion: champion(), stevie: (what) => c.stevie?.()?.is(what) ?? false, camp: (what) => c.camp?.(what) ?? false,
    streich: (what) => { const s = c.streich?.(); return !!s && (what === 'on' || s.is(what)); },
  });

  /**
   * The nearest race that is open, wide, not won yet and on his map, the open level's first: "Sprint Forststraße in Benrath".
   * Is there none, the nearest one he has not found, with a word that it lies off his map.
   */
  function nextRace(): string | null {
    const p = c.position();
    const far = (d: RaceDef): number => Math.hypot(d.via[0]![0] - p.x, d.via[0]![1] - p.z);
    const all = races.filter((d) => offers(d) && !d.narrow && !won(d.id));
    const found = all.filter((d) => c.known?.(d.via[0]![0], d.via[0]![1]) ?? true);
    const open = found.length ? found : all;
    const here = open.filter((d) => levels.get(d.id) === level);
    const d = (here.length ? here : open).sort((a, b) => far(a) - far(b))[0];
    return d ? `${called(d)} in ${districtOf(d)}${found.length ? '' : ' (da warst du noch nie)'}` : null;
  }

  c.events.on('pursuit.changed', ({ stage }) => {
    if (stage >= 2 && !hunted) chased++;
    hunted = stage >= 2 || (hunted && stage > 0);
  });

  const career: Career = {
    tells: () => false,
    races,
    offers,
    ended(victory) {
      if (!victory) lost++;
      count();
    },
    update(dt, free, shift = false) {
      seconds += dt;
      look += free || shift ? dt : 0;
      if (look < 1) return;
      if (hunted) return;
      const sms = story.step(look, facts, nextRace, !free);
      look = 0;
      if (sms?.id === 'stevie-wieder') c.stevie?.()?.asked();
      if (sms) c.events.emit('phone.message', { from: sms.from, text: sms.text, unread: story.unread });
    },
    get stamp() {
      return stamp;
    },
    phone: {
      all: () => story.inbox(),
      has: (id) => story.has(id),
      get inJob() {
        return c.stevie?.()?.riding ?? false;
      },
      get unread() {
        return story.unread;
      },
      read(id) {
        story.read(id);
        c.events.emit('phone.read', { unread: story.unread });
      },
    },
    get jobPay() {
      return JOB_PAY[level - 1]!;
    },
    get racePay() {
      return prizes[level - 1]!;
    },
    stand: () => ({ level, won: Math.min(WINS, wins()[level - 1]!), need: WINS, top: level === TOP_LEVEL, champion: champion() }),
    save: () => ({ level, lost, chased, seconds: Math.round(seconds), sms: story.save() }),
    restore(raw) {
      const s = (raw && typeof raw === 'object' ? raw : {}) as Partial<CareerSave>;
      const n = (v: unknown): number => (typeof v === 'number' && v >= 0 ? v : 0);
      level = s.level !== undefined && s.level >= 1 && s.level <= TOP_LEVEL && Number.isInteger(s.level) ? s.level : 1;
      [lost, chased, seconds] = [n(s.lost), n(s.chased), n(s.seconds)];
      story.restore(s.sms);
      stamp++;
      count();
      c.events.emit('phone.read', { unread: story.unread });
    },
    setLevel(to) {
      level = to;
      stamp++;
      count();
    },
    debugState: () => ({ level, wins: wins(), finale, ready, open: races.filter(offers).length, sms: story.inbox(), unread: story.unread }),
  };
  return career;
}
