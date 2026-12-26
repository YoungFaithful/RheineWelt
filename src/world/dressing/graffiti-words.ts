// What is sprayed besides invented tags: the local club and slogans against the far right (region file content/graffiti.json).
// Lettering of our own, never a crest or a symbol. The real names stand only in a build with real names (src/core/names.ts).
import data from '@region/content/graffiti.json';
import { spoken } from '../../core/names';

const say = (w: { real: string; invented: string }): string => spoken(w.real, w.invented);
const hex = (c: string): number => parseInt(c.slice(1), 16);

/** Shares of all paint on walls, 0 to 1. */
export const CLUB_SHARE = data.club.share;
export const SLOGAN_SHARE = data.slogans.share;
/** The colours of the club: the dark one and the light one. */
export const CLUB_COLOURS = data.club.colours.map(hex) as [number, number];

export interface Words {
  /** Name with the founding year; `/` = next line. */
  short: string;
  long: string;
  /** Two wide ones and one of two lines. */
  plain: readonly string[];
  named: string;
  stacked: string;
}
export const words = (): Words => ({ short: say(data.club.short), long: say(data.club.long), plain: data.slogans.plain, named: say(data.slogans.named), stacked: say(data.slogans.stacked) });
