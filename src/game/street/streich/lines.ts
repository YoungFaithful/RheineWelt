// What the neighbours say (`content/streich/lines.json` of the region). Rough and cheeky, nobody is insulted for what he is.
import lines from '@region/content/streich/lines.json';
import type { Random } from './rules';

/**
 * Lines by situation: `who` opened, nobody there; `night` the same at night; `again` they have been up for him before;
 * `waiting` behind the door already; `seen`, `stood` (seen, and he just stands there), `chase`, `grabbed`, `puffed`
 * (gives up), `police` (goes to the telephone), `chorus` (from the windows of a block).
 */
export const LINES: typeof lines = lines;
export type Mood = keyof typeof LINES;

/** One of them, never the same twice running. */
export class Tongue {
  private last = new Map<Mood, number>();
  constructor(private random: Random) {}

  say(mood: Mood): string {
    const all = LINES[mood];
    let i = Math.floor(this.random() * all.length) % all.length;
    if (all.length > 1 && i === this.last.get(mood)) i = (i + 1) % all.length;
    this.last.set(mood, i);
    return all[i]!;
  }
}
