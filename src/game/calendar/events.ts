// The dated events of a region: regions/<id>/content/events/<id>.json (docs/contracts/calendar.md). Pure.
import { spoken } from '../../core/names';
import { wrongClosed, type ClosedStreets } from '../../traffic/closure';
import type { DatedSky } from '../../world/weather/forecast';
import { STATES, type WeatherState } from '../../world/weather/states';
import { dayMatches, nextDay, numberOf } from './dates';

/** One event of the town, as its file says it. */
export interface TownEvent {
  /** Same as the file name. Saved games and phone messages refer to it: it stays for good. */
  id: string;
  /** Read by the player. Names in it are the invented ones. */
  title: string;
  /** The title with the real name, for private builds only (src/core/names.ts). */
  titleReal?: string;
  /** One or two sentences for the list in the settings and for the offer to go there. */
  text: string;
  /** For those who edit the file: what is real and what is invented. Shown nowhere. */
  note?: string;
  /** "2006-02-27" = that day; "11-11" = that day of every year. */
  days: string[];
  /** Hours on the town's clocks between which it is on. The end may pass midnight: [20, 25]. */
  hours: [number, number];
  /** Hours before the start at which it is set up, and after the end until it is taken down. Default 2 and 1. */
  ahead?: number;
  after?: number;
  /** World position [x, z], and metres round it within which the player counts as there. Default radius 300. */
  place: [number, number];
  radius?: number;
  /** Minutes of play the event lasts for a player who is there: the clock goes slower for him. Default 10. */
  minutes?: number;
  /** The part that shows it: its name in src/game/events/index.ts. */
  part: string;
  /** Streets that are closed to vehicles from when it is set up until it is taken down (docs/contracts/closed-streets.md). */
  closed?: ClosedStreets;
  /** The weather of its days, from midnight until it is taken down. Without it the day has the weather that comes. */
  weather?: WeatherState;
}

/** Defaults filled in. */
export type Dated = Required<Omit<TownEvent, 'titleReal' | 'note' | 'closed' | 'weather'>> & Pick<TownEvent, 'closed' | 'weather'>;

/** What does not fit in the files; empty = all is well. */
export function problemsOf(file: string, e: Partial<TownEvent>): string[] {
  const out: string[] = [];
  const say = (field: string, what: string): void => void out.push(`content/events/${file}.json, field "${field}": ${what}`);
  if (e.id !== file) say('id', `must be the same as the file name ("${file}")`);
  for (const f of ['title', 'text', 'part'] as const) if (typeof e[f] !== 'string' || !e[f]) say(f, 'is missing');
  if (!Array.isArray(e.days) || !e.days.length || !e.days.every((d) => typeof d === 'string' && (/^\d\d-\d\d$/.test(d) ? numberOf(`2004-${d}`) : numberOf(d)) !== null)) say('days', 'must be a list of days, "2006-02-27" or "11-11"');
  const h = e.hours;
  if (!Array.isArray(h) || h.length !== 2 || !h.every(Number.isFinite) || h[0] < 0 || h[0] >= 24 || h[1] <= h[0] || h[1] > 30) say('hours', 'must be [from, to], from below 24, to after it and at most 30');
  if (!Array.isArray(e.place) || e.place.length !== 2 || !e.place.every(Number.isFinite)) say('place', 'must be [x, z]');
  for (const f of ['ahead', 'after', 'radius', 'minutes'] as const) if (e[f] !== undefined && !(typeof e[f] === 'number' && e[f] >= 0)) say(f, 'must be a number from 0 on');
  if (e.closed !== undefined) for (const w of wrongClosed(e.closed)) say('closed', w);
  if (e.weather !== undefined && !Object.hasOwn(STATES, e.weather)) say('weather', `must be one of ${Object.keys(STATES).join(', ')}`);
  return out;
}

export const filled = (e: TownEvent): Dated => ({
  id: e.id, title: spoken(e.titleReal ?? e.title, e.title), text: e.text, days: e.days, hours: e.hours, ahead: e.ahead ?? 2, after: e.after ?? 1,
  place: e.place, radius: e.radius ?? 300, minutes: e.minutes ?? 10, part: e.part, ...(e.closed && { closed: e.closed }), ...(e.weather && { weather: e.weather }),
});

/** All events of the region; throws one error that lists everything wrong. A region without the folder has none. */
export function loadEvents(files: Record<string, unknown> = import.meta.glob('@region/content/events/*.json', { eager: true, import: 'default' })): Dated[] {
  const problems: string[] = [];
  const list = Object.keys(files).sort().flatMap((path) => {
    const e = files[path] as TownEvent;
    const wrong = problemsOf(path.split('/').pop()!.replace('.json', ''), e);
    problems.push(...wrong);
    return wrong.length ? [] : [filled(e)];
  });
  if (problems.length) throw new Error(`events do not fit together:\n- ${problems.join('\n- ')}`);
  return list;
}

/** Where a moment lies in an event: `day` it belongs to, hours since that day's midnight, and the phase. Null = nothing of it is there. */
export function runAt(e: Dated, day: number, hour: number): { day: number; hour: number; phase: 'before' | 'on' | 'after' } | null {
  // an event of yesterday may still be on after midnight, one of tomorrow may be set up before it
  for (const [d, h] of [[day, hour], [day - 1, hour + 24], [day + 1, hour - 24]] as const) {
    if (h < e.hours[0] - e.ahead || h >= e.hours[1] + e.after || !e.days.some((p) => dayMatches(p, d))) continue;
    return { day: d, hour: h, phase: h < e.hours[0] ? 'before' : h < e.hours[1] ? 'on' : 'after' };
  }
  return null;
}

/** The weather that the events of a day ask for; null = none does. Of several the first in the list decides, and the last to end says until when. */
export function skyOf(list: readonly Dated[], day: number): DatedSky | null {
  const asking = list.filter((e) => e.weather && e.days.some((p) => dayMatches(p, day)));
  return asking.length ? { state: asking[0]!.weather!, until: Math.max(24, ...asking.map((e) => e.hours[1] + e.after)) } : null;
}

/** The day to jump to: the next one from today on, else the first one from `first` on. */
export const dayFor = (e: Dated, today: number, first: number): number | null => nextDay(e.days, today) ?? nextDay(e.days, first);
