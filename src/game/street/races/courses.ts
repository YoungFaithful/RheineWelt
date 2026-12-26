// Races from the list of checked courses (content/races/candidates.json, made and verified by tools/races/
// from the road data: no step, no closure, wide enough, room at start and finish). A longer list replaces
// the file; names, classes and prizes are worked out here from what the list says, nothing is keyed on an id.
import list from '@region/content/races/candidates.json';
import type { RaceDef, RaceType } from './rules';

interface Course {
  id: string;
  kind: string;
  district: string;
  via: number[][];
  length: number;
  streets?: string[];
  /** Narrowest free width between parked cars and posts, metres. */
  free?: number;
  /** Runs along one of the region's featured streets: a ★ before the name, first among its district's. */
  star?: boolean;
  /** A road leads there from the south of the town. Asked of courses beyond the Rhine only. */
  reach?: boolean;
  /** The race a new game's arrows lead to: short, wide, easy. */
  first?: boolean;
  /** One car only, against the clock (too narrow for a field): the Rhine run. */
  solo?: boolean;
  /** Runs along the Rhine: named for it. */
  rhine?: boolean;
  /** The course agent's verdict on the road as a whole: a `wide` one may have one short tight spot. */
  size?: 'wide' | 'normal' | 'narrow';
  /** The name in the lists, where the first street does not say it ("Fleher Brücke"). */
  title?: string;
}

/** Courses held back by id; none now (the kerbs the old line cut are kept clear of by the line itself, see line.ts). */
const HELD = new Set<string>();

/** Where the first cars race; everything else is for the second class and up. */
const STARTERS = new Set(['Benrath', 'Urdenbach', 'Hassels', 'Garath']);
/** Beyond the Rhine: only with a road that leads there. */
const FAR = new Set(['Sankt Peter', 'Uedesheim', 'Stürzelberg']);
/** Under this free width (metres) a course is a narrow special: marked "eng", one rival at most, after the wide roads in every list. */
const NARROW = 6;
/** A narrow special by the road as a whole (`size`), not by its one tightest spot; lists without `size`: by the free width. */
const narrowOf = (c: Course): boolean => !c.solo && (c.size ? c.size === 'narrow' : (c.free ?? 9) < NARROW); // a solo showpiece (the Rhine run, the bridge run) is no special at the end of the list
const KINDS: readonly RaceType[] = ['sprint', 'circuit', 'drift', 'speedtrap', 'checkpoint', 'duel'];
const FACTOR: Record<RaceType, number> = { sprint: 1, circuit: 1.5, drift: 1.1, speedtrap: 1.2, checkpoint: 1.1, duel: 2.4 };
const BASE = { 1: 420, 2: 1600, 3: 4200 } as const;

export function tierOf(c: Pick<Course, 'kind' | 'district' | 'length' | 'star'>): 1 | 2 | 3 {
  if (c.star && STARTERS.has(c.district)) return 1; // races on the featured streets there are open to the first car
  const long = (c.kind === 'speedtrap' && c.length > 1700) || (c.kind === 'duel' && c.length > 1500) || (c.kind === 'checkpoint' && c.length > 3400) || (c.kind === 'sprint' && c.length > 1500);
  return Math.min(3, (STARTERS.has(c.district) ? 1 : 2) + (long ? 1 : 0)) as 1 | 2 | 3;
}

/** Race definitions from a list of courses; what the game cannot run is left out. */
export function racesFrom(courses: readonly Course[]): RaceDef[] {
  const out: RaceDef[] = [];
  const names = new Map<string, number>();
  const usable = courses.filter((c) => !HELD.has(c.id) && (KINDS as readonly string[]).includes(c.kind) && c.via.length >= 2 && c.via.every((p) => p.length >= 2) && (!FAR.has(c.district) || c.reach === true));
  // the ★ races first, so that they keep the plain name
  for (const c of [...usable].sort((a, b) => Number(b.star === true) - Number(a.star === true))) {
    const type = c.kind as RaceType;
    const tier = c.first || c.solo ? 1 : tierOf(c); // the Rhine run is open to the first car
    const street = c.title ?? (c.rhine ? 'Rheinlauf' : (c.streets?.[0] ?? c.district));
    const seen = names.get(`${type} ${street}`) ?? 0;
    names.set(`${type} ${street}`, seen + 1);
    const prize = c.first ? 300 : Math.max(100, Math.round((BASE[tier] * FACTOR[type] * Math.pow(Math.max(600, c.length) / 1200, 0.6)) / 50) * 50);
    out.push({
      id: `kurs-${c.id}`, type, tier, prize,
      name: `${seen ? `${street} (${c.district}${seen > 1 ? ` ${seen}` : ''})` : street}${narrowOf(c) && !c.rhine ? ' · eng' : ''}`,
      ...(narrowOf(c) ? { narrow: true } : {}),
      via: c.via.map((p) => [p[0]!, p[1]!] as [number, number]),
      ...(c.first ? { rivals: 1, first: true } : type === 'duel' ? { rivals: 1 } : type === 'drift' || type === 'checkpoint' ? {} : { rivals: (c.free ?? 9) < NARROW ? 1 : (c.free ?? 9) < 7 ? 2 : 3 }), // a full field only where two cars fit beside each other with room to spare; a narrow street takes one rival
      ...(c.star || c.solo ? { star: true } : {}), // the solo showpieces carry one too
      ...(c.solo && type !== 'checkpoint' ? { rivals: 0 } : {}),
      ...(type === 'circuit' || type === 'drift' ? { laps: 2 } : {}),
      ...(type === 'drift' ? { drift: { bronze: Math.round(c.length * 2.5), silver: Math.round(c.length * 6), gold: Math.round(c.length * 11) } } : {}),
      ...(type === 'checkpoint' ? { clock: { pace: tier === 1 ? 13 : tier === 2 ? 16 : 19, spare: 8 } } : {}),
    });
  }
  return out;
}

export const COURSES: readonly RaceDef[] = racesFrom(list as Course[]);
