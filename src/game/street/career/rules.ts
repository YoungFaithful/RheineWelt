// The career's rules: which level (1 to 4) a race belongs to, what a level needs to open, and how a race is driven
// in the career (rivals, difficulty). Worked out from the list of courses alone: a new course falls into place, nothing
// is keyed on an id. All numbers: content/career.json.
import tuning from '../../../../content/career.json';
import list from '@region/content/races/candidates.json';
import { levelOf, type Level } from '../races/levels';
import type { RaceDef } from '../races/rules';

export type CareerLevel = 1 | 2 | 3 | 4;
export const TOP_LEVEL = 4;
/** Factor on what jobs pay, by level: about half of what its races bring in an hour. */
export const JOB_PAY: readonly number[] = tuning.jobs;
/** Races to win on a level until the next one opens. */
export const WINS = tuning.wins;

export interface LevelRule {
  name: string;
  /** What the racing mode calls the class of a race. */
  tier: 1 | 2 | 3;
  /** Difficulty its races have by themselves: leicht, mittel, schwer. */
  own: Level;
  /** Kinds of car the rivals drive, slowest first (a duel takes the last). */
  field: string[];
  /** One of these takes a place in the field of each race, spread over them by their ids; null = nobody. `last`: the one in the finale. */
  guests?: (string | null)[];
  last?: string;
  /** Euros for winning a sprint of 1.2 km. */
  prize: number;
  /** Checkpoint: m/s one has to average. */
  pace: number;
}
export const LEVELS = tuning.levels as readonly LevelRule[];
export const levelRule = (l: CareerLevel): LevelRule => LEVELS[l - 1]!;

/** What the list of checked courses says about a race. */
interface Facts {
  district: string;
  size: string;
  class: string;
  length: number;
  streets?: string[];
  star?: boolean;
  /** A showpiece with a name of its own. */
  title?: string;
}
interface Listed extends Facts {
  id: string;
  via: number[][];
}
const COURSES = list as readonly Listed[];
const LISTED = new Map(COURSES.map((c) => [`kurs-${c.id}`, c]));

/** A race that is not in the list (the few laid out by hand): measured from its points; its district is that of the nearest listed start. */
function factsOf(d: RaceDef): Facts {
  const known = LISTED.get(d.id);
  if (known) return known;
  let length = 0;
  for (let i = 0; i + 1 < d.via.length; i++) length += Math.hypot(d.via[i + 1]![0] - d.via[i]![0], d.via[i + 1]![1] - d.via[i]![1]);
  if (d.motorway) length = d.motorway.length;
  const [x, z] = d.via[0]!;
  const far = (c: Listed): number => Math.hypot(c.via[0]![0]! - x, c.via[0]![1]! - z);
  const near = COURSES.length ? COURSES.reduce((a, b) => (far(b) < far(a) ? b : a)) : null; // a region may have no list
  return { district: near?.district ?? '', size: d.narrow ? 'narrow' : 'wide', class: d.motorway ? 'motorway' : '', length };
}

export const districtOf = (d: RaceDef): string => factsOf(d).district;

/** How much a race asks of driver and car: its kind, its length (laps counted), the kind and width of its roads, and its difficulty. */
export function demand(d: RaceDef): number {
  const s = tuning.score;
  const f = factsOf(d);
  return (
    s.kind[d.type] +
    (s.perKm * f.length * Math.max(1, d.laps ?? 1)) / 1000 +
    ((s.class as Record<string, number>)[f.class] ?? 0) +
    ((s.size as Record<string, number>)[f.size] ?? 0) +
    s.perDifficulty * (levelOf(d) - 1)
  );
}

/**
 * The level of every race, by id: by its demand, with two rules on top.
 * The ★ races, on the region's featured streets, are spread: on each such street the least demanding is on level 1, the next
 * that runs along it on level 2 and so on. The long ones among them, from one part of the town to another, stay where their
 * demand puts them.
 * And so that there is something to begin with everywhere, a district without a race on level 1 gives its least demanding one,
 * never a narrow one.
 * A race on the motorway is for fast cars: never below level `motorway.from`, and no district counts it as its first.
 */
export function levelsOf(races: readonly RaceDef[]): Map<string, CareerLevel> {
  const out = new Map<string, CareerLevel>();
  const all = races.map((d) => ({ id: d.id, asks: demand(d), narrow: d.narrow === true, first: d.first === true, motorway: !!d.motorway, district: districtOf(d) }));
  all.sort((a, b) => a.asks - b.asks || (a.id < b.id ? -1 : 1));
  /** The streets each ★ race so far runs along. */
  const stars: Set<string>[] = [];
  for (const o of all) {
    let level = o.first ? 1 : 1 + tuning.score.from.filter((from) => o.asks >= from).length;
    if (o.motorway) level = Math.max(level, tuning.motorway.from);
    const c = LISTED.get(o.id);
    const street = c?.star && c.length <= tuning.score.starTo ? c.streets?.[0] : undefined;
    if (street) {
      level = Math.min(TOP_LEVEL, 1 + stars.filter((s) => s.has(street)).length);
      stars.push(new Set(c!.streets));
    }
    out.set(o.id, level as CareerLevel);
  }
  // sorted: the first one asked is the least demanding of its district
  for (const o of all) if (!o.narrow && !o.motorway && !all.some((p) => p.district === o.district && out.get(p.id) === 1)) out.set(o.id, 1);
  return out;
}

/**
 * The last race of the career: a sprint or lap race of the top level on a road with room and against a field; one with a
 * name of its own before all others, then the most demanding; never one on the motorway. Open once that level is won.
 */
export function finaleOf(races: readonly RaceDef[], levels: ReadonlyMap<string, CareerLevel>): string | null {
  const last = races.filter((d) => levels.get(d.id) === TOP_LEVEL && (d.type === 'sprint' || d.type === 'circuit') && !d.narrow && !d.motorway && (d.rivals ?? 0) > 1);
  const named = (d: RaceDef): number => Number(!!factsOf(d).title);
  return last.sort((a, b) => named(b) - named(a) || demand(b) - demand(a) || (a.id < b.id ? -1 : 1))[0]?.id ?? null;
}

/** The race as it is driven in the career: difficulty, class, rivals and prize of its level. */
export function shaped(d: RaceDef, level: CareerLevel, finale = false): RaceDef {
  const { tier, own, prize, pace, guests, last: rival, ...rule } = levelRule(level);
  const guest = finale ? rival : guests?.[[...d.id].reduce((n, c) => n + c.charCodeAt(0), 0) % guests.length];
  // who drives: the last of the field in a duel, else from the second on (begin() in src/game/street/index.ts)
  const seat = d.type === 'duel' ? rule.field.length - 1 : 1;
  const field = guest ? rule.field.map((k, i) => (i === seat ? guest : k)) : rule.field;
  const { kind, perLength, finale: last } = tuning.prize;
  const most = d.motorway ? tuning.motorway.most : Infinity; // a ring of a hundred kilometres would pay more than the finale several times over
  const euros = finale ? last : d.first ? d.prize : Math.min(most, Math.round((prize * kind[d.type] * Math.pow(Math.max(600, factsOf(d).length) / 1200, perLength)) / 50) * 50);
  return { ...d, tier, own, field, prize: euros, ...(d.clock && { clock: { ...d.clock, pace } }), ...(finale && { name: `${d.name} (Finale)` }) };
}

/** Euros for one won race on a level, on average; the finale and the motorway left out (jobs are paid by it). */
export function prizeOn(level: CareerLevel, races: readonly RaceDef[], levels: ReadonlyMap<string, CareerLevel>, finale: string | null): number {
  const l = races.filter((d) => levels.get(d.id) === level && d.id !== finale && !d.motorway);
  return l.reduce((n, d) => n + shaped(d, level).prize, 0) / Math.max(1, l.length);
}

/** What the racing mode keeps of its races: under the id, or the id with `@` and another difficulty. */
export type Results = Readonly<Record<string, { wins: number }>>;

/** Races won per level. Each race counts once, however often and at whatever difficulty it was won. */
export function winsOn(levels: ReadonlyMap<string, CareerLevel>, results: Results): number[] {
  const won = new Set(Object.entries(results).flatMap(([key, r]) => (r.wins > 0 ? [key.split('@')[0]!] : [])));
  const out = LEVELS.map(() => 0);
  for (const id of won) {
    const l = levels.get(id);
    if (l) out[l - 1]!++;
  }
  return out;
}

/** The level that is open with these wins; never below `from`. */
export function reached(wins: readonly number[], from: CareerLevel = 1): CareerLevel {
  let level = from;
  while (level < TOP_LEVEL && wins[level - 1]! >= WINS) level++;
  return level;
}
