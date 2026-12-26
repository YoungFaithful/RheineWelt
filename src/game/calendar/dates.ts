// Days and seasons. Pure: no clock, no region, no world. A day is written "2006-02-27" everywhere outside this file.
import { dateOfDay, dayNumber } from '../../world/sun';
import { seasonOf } from '../../world/weather/forecast';
import type { Season } from '../../world/weather/states';

export type { Season };

/** "2006-02-27". */
export type Day = string;

/** The first day a player may choose in the settings. */
export const FIRST_DAY: Day = '2005-01-01';
/** The last one: the end of the year after the present one, so that every season has a next day ahead. */
export const lastDay = (today: number): number => dayNumber(dateOfDay(today).year + 1, 12, 31);

/** The day a season stands for when the player picks only a season: the middle of its look, not its first day. */
export const SEASON_DAY: Readonly<Record<Season, string>> = { winter: '01-15', spring: '05-05', summer: '07-15', autumn: '10-20' };

export const SEASON_NAMES: Readonly<Record<Season, string>> = { winter: 'Winter', spring: 'Frühling', summer: 'Sommer', autumn: 'Herbst' };

const FULL = /^(\d{4})-(\d\d)-(\d\d)$/;
const two = (n: number): string => String(n).padStart(2, '0');

export const dayOf = (n: number): Day => {
  const { year, month, day } = dateOfDay(n);
  return `${year}-${two(month)}-${two(day)}`;
};

/** Days since 1 January 1970, or null when there is no such day. */
export function numberOf(day: Day): number | null {
  const m = FULL.exec(day);
  if (!m) return null;
  const n = dayNumber(Number(m[1]), Number(m[2]), Number(m[3]));
  return Number.isFinite(n) && dayOf(n) === day ? n : null;
}

/** Winter = December to February, and so on by whole months. The one rule for the whole game. */
export const seasonOfDay = (n: number): Season => seasonOf(dateOfDay(n).month);

/** "2006-02-27" is that day alone; "11-11" is that day of every year. Null = not a day. */
export function dayMatches(pattern: string, n: number): boolean {
  return pattern.length === 5 ? dayOf(n).slice(5) === pattern : dayOf(n) === pattern;
}

/** The first day from `from` on that fits one of the patterns, at most two years ahead; null = none. */
export function nextDay(patterns: readonly string[], from: number): number | null {
  for (let n = from; n < from + 731; n++) if (patterns.some((p) => dayMatches(p, n))) return n;
  return null;
}

const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
export const monthName = (month: number): string => MONTHS[month - 1]!;
/** Monday first, as on a German calendar sheet. */
export const WEEKDAYS = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
/** 0 = Monday; 1 January 1970 was a Thursday. */
export const weekday = (n: number): number => (((n + 3) % 7) + 7) % 7;

/** "Montag, 27. Februar 2006". */
export function longDay(day: Day): string {
  const n = numberOf(day)!;
  const { year, month, day: d } = dateOfDay(n);
  return `${WEEKDAYS[weekday(n)]}, ${d}. ${monthName(month)} ${year}`;
}
