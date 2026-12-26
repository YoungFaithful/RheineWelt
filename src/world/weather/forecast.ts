// What the weather will be: drawn per day from a seed, so that the same game always gets the same
// days, tomorrow's paper can be printed today, and a test can check a whole year.
// Pure maths.
import { STATES, type Season, type WeatherState } from './states';

export interface Spell {
  /** Hour of the day (0..24) at which it begins. */
  from: number;
  state: WeatherState;
}
export interface ForecastDay {
  /** Days since the first day of the game. */
  day: number;
  month: number;
  date: number;
  season: Season;
  /** Coldest (about 5 h) and warmest (about 15 h) air of the day, °C. */
  low: number;
  high: number;
  spells: Spell[];
}
/** The weather that a dated event asks for (docs/contracts/calendar.md): from midnight of its day for `until` hours, 24 or more. */
export interface DatedSky {
  state: WeatherState;
  until: number;
}
export interface CalendarStart {
  month: number;
  date: number;
  /** Winters as they are on the lower Rhine: grey, damp, snow only on a few days of January and February. */
  mild?: boolean;
}

const DAYS_IN = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
/** Mean coldest and warmest air per month in the lower Rhine area, °C, rounded. */
const AIR: [number, number][] = [[0, 5], [0, 6], [3, 10], [5, 15], [9, 19], [12, 22], [14, 24], [13, 24], [10, 20], [7, 15], [4, 9], [1, 6]];

/** What may follow what (only neighbours: never from a blue sky into a downpour), and how likely. */
const NEXT: Record<WeatherState, Partial<Record<WeatherState, number>>> = {
  clear: { clear: 3, fair: 4 },
  fair: { clear: 3, fair: 2, overcast: 4 },
  overcast: { fair: 3, overcast: 2, drizzle: 3, rain: 3, snow: 3 },
  drizzle: { overcast: 3, rain: 3, drizzle: 1 },
  rain: { drizzle: 2, clearing: 3, storm: 1.5, rain: 1.5 },
  storm: { rain: 3, clearing: 2 },
  fog: { overcast: 2, fair: 3, clear: 2 },
  snow: { overcast: 3, snow: 3 },
  clearing: { fair: 4, clear: 3 },
};
/** Factor on the table above by season; 0 = does not happen. */
const SEASONAL: Record<Season, Partial<Record<WeatherState, number>>> = {
  winter: { clear: 0.7, storm: 0, drizzle: 1.4 },
  spring: { snow: 0, storm: 0.6 },
  summer: { snow: 0, storm: 2.5, clear: 1.5, drizzle: 0.6 },
  autumn: { snow: 0, storm: 0.3, drizzle: 1.4, overcast: 1.3 },
};
/** The mild winter: closed or broken cloud most of the time, drizzle more than rain, now and then a clear day. */
const MILD_WINTER: Partial<Record<WeatherState, number>> = { clear: 0.45, fair: 0.8, overcast: 1, drizzle: 1.7, rain: 1.2, storm: 0, snow: 0 };
/** Chance of fog in the early morning. */
const FOG: Record<Season, number> = { winter: 0.25, spring: 0.15, summer: 0.06, autumn: 0.45 };
const MILD_FOG = 0.4;
/** Chance that a day has snow in a mild winter: none in December (the story's Christmas is grey), a few days after New Year. */
const MILD_SNOW: Partial<Record<number, number>> = { 1: 0.12, 2: 0.1 };

export function seasonOf(month: number): Season {
  return month === 12 || month <= 2 ? 'winter' : month <= 5 ? 'spring' : month <= 8 ? 'summer' : 'autumn';
}

/** Small, fast, good enough (mulberry32). */
export function seeded(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Chance that a winter day is a snow day. The days before Christmas climb to certainty on
 * Christmas Eve (docs/TODO.md, item 21).
 */
export function snowChance(month: number, date: number): number {
  if (month === 12) return date >= 24 && date <= 26 ? 1 : date > 26 ? 0.5 : date < 15 ? 0.15 : 0.15 + 0.085 * (date - 15);
  return month === 1 ? 0.3 : month === 2 ? 0.22 : 0;
}

export function dateOf(start: CalendarStart, day: number): { month: number; date: number } {
  let month = start.month;
  let date = start.date + (((day % 365) + 365) % 365);
  while (date > DAYS_IN[month - 1]!) {
    date -= DAYS_IN[month - 1]!;
    month = (month % 12) + 1;
  }
  return { month, date };
}

export class Forecast {
  private days: ForecastDay[] = [];

  /** `dated`: what the town's events ask for on a day. The drawn days stay as they are, so that the days around it do not change. */
  constructor(readonly seed: number, readonly start: CalendarStart, private dated: (day: number) => DatedSky | null = () => null) {}

  day(n: number): ForecastDay {
    const drawn = this.drawn(n);
    const today = this.dated(drawn.day);
    if (today) return { ...drawn, spells: [{ from: 0, state: today.state }] };
    const before = this.dated(drawn.day - 1);
    if (!before || before.until <= 24) return drawn;
    // an event of yesterday that lasts past midnight keeps its weather until it is taken down
    const until = before.until - 24;
    const then = drawn.spells.filter((s) => s.from <= until).at(-1)!.state;
    return { ...drawn, spells: [{ from: 0, state: before.state }, { from: until, state: then }, ...drawn.spells.filter((s) => s.from > until)] };
  }

  private drawn(n: number): ForecastDay {
    const want = Math.max(0, Math.floor(n));
    while (this.days.length <= want) this.days.push(this.draw(this.days.length, this.days[this.days.length - 1] ?? null));
    return this.days[want]!;
  }

  /** State at a time; `hours` counts from midnight of the first day. */
  stateAt(hours: number): WeatherState {
    const d = this.day(hours / 24);
    const h = hours - d.day * 24;
    let state = d.spells[0]!.state;
    for (const s of d.spells) if (s.from <= h) state = s.state;
    return state;
  }

  /** Air temperature at a time, °C: coldest at 5 h, warmest at 15 h. */
  airAt(hours: number): number {
    const d = this.day(hours / 24);
    const h = hours - d.day * 24;
    const warm = h < 5 ? 0.5 + 0.5 * Math.cos((Math.PI * (h + 9)) / 14) : h < 15 ? 0.5 - 0.5 * Math.cos((Math.PI * (h - 5)) / 10) : 0.5 + 0.5 * Math.cos((Math.PI * (h - 15)) / 14);
    return d.low + (d.high - d.low) * warm;
  }

  private draw(day: number, before: ForecastDay | null): ForecastDay {
    const rnd = seeded(this.seed * 7919 + day * 104729);
    const { month, date } = dateOf(this.start, day);
    const season = seasonOf(month);
    const [l, h] = AIR[month - 1]!;
    const off = (rnd() + rnd() - 1) * 5;
    let low = l + off;
    let high = h + off + (rnd() - 0.5) * 2;
    // a new game begins under the sky it has always had, unless it must snow
    const mild = this.start.mild === true && season === 'winter';
    const calm = !before && (mild || snowChance(month, date) < 1);
    const white = !calm && (mild ? !!MILD_SNOW[month] && rnd() < MILD_SNOW[month]! : rnd() < snowChance(month, date));
    if (white) {
      high = Math.min(high, 0.4);
      low = Math.min(low, high - 3);
    }

    const factor = (s: WeatherState): number => {
      if (s === 'snow') return white ? 3 : 0;
      if (white && STATES[s].rain > 0) return 0;
      return (mild ? MILD_WINTER : SEASONAL[season])[s] ?? 1;
    };
    const follow = (s: WeatherState): WeatherState => {
      const options = Object.entries(NEXT[s]).map(([k, w]) => [k as WeatherState, w * factor(k as WeatherState)] as const).filter(([, w]) => w > 0);
      let r = rnd() * options.reduce((sum, [, w]) => sum + w, 0);
      for (const [k, w] of options) if ((r -= w) <= 0) return k;
      return options[0]?.[0] ?? 'overcast';
    };

    // the night carries on what the evening before ended with
    let state = before ? before.spells[before.spells.length - 1]!.state : mild ? 'fair' : 'clear';
    if (factor(state) === 0) state = 'overcast';
    const spells: Spell[] = [{ from: 0, state }];
    let at = calm ? 17 + rnd() * 2 : 3 + rnd() * 3;
    // fog comes out of a calm, moist night and is gone before noon
    if (!calm && rnd() < (mild ? MILD_FOG : FOG[season]) && state !== 'storm' && STATES[state].snow === 0) {
      spells.push({ from: at, state: (state = 'fog') });
      at = 8 + rnd() * 2.5;
    }
    while (at < 24) {
      const next = follow(state);
      if (next !== state) spells.push({ from: at, state: next });
      state = next;
      // clearing up is short; the rest lasts 4 to 10 hours of the game, 8 to 20 minutes of play
      at += state === 'clearing' ? 1.5 + rnd() * 1.5 : state === 'storm' ? 1.5 + rnd() * 2 : 4 + rnd() * 6;
    }
    if (white && !spells.some((s) => s.state === 'snow')) {
      // a snow day has snow in it: from the afternoon on, out of a closed sky
      const keep = spells.filter((s) => s.from < 11);
      const last = keep[keep.length - 1]!.state;
      if (last !== 'overcast') {
        if (last === 'clear' || last === 'clearing') keep.push({ from: 11, state: 'fair' });
        keep.push({ from: 13, state: 'overcast' });
      }
      keep.push({ from: 15, state: 'snow' });
      return { day, month, date, season, low, high, spells: keep };
    }
    return { day, month, date, season, low, high, spells };
  }

  /** One German sentence for the paper and the radio. */
  text(n: number): string {
    const d = this.day(n);
    const hours = new Map<WeatherState, number>();
    d.spells.forEach((s, i) => {
      const end = d.spells[i + 1]?.from ?? 24;
      const day = Math.max(0, Math.min(end, 22) - Math.max(s.from, 6)); // nobody asks about the night
      hours.set(s.state, (hours.get(s.state) ?? 0) + day);
    });
    const seen = (s: WeatherState): boolean => (hours.get(s) ?? 0) > 0.5;
    const main = [...hours].sort((a, b) => b[1] - a[1])[0]![0];
    const parts = [SENTENCE[main]];
    if (seen('fog') && main !== 'fog') parts.unshift('Morgens Nebel am Rhein');
    if (seen('storm') && main !== 'storm') parts.push('zwischendurch kracht es');
    else if ((seen('rain') || seen('drizzle')) && STATES[main].rain === 0) parts.push('ab und zu Regen');
    if (seen('snow') && main !== 'snow') parts.push('dazu Schnee');
    return `${parts.join(', ')}. ${Math.round(d.low)} bis ${Math.round(d.high)} Grad.`;
  }
}

const SENTENCE: Record<WeatherState, string> = {
  clear: 'Klarer Himmel',
  fair: 'Heiter bis wolkig',
  overcast: 'Grau in grau',
  drizzle: 'Den ganzen Tag Niesel',
  rain: 'Regen, nimm die Kapuze mit',
  storm: 'Schwere Gewitter',
  fog: 'Nebel, der nicht weggeht',
  snow: 'Schnee, und er bleibt liegen',
  clearing: 'Es klart auf',
};
