// Who stands on the grid beside the player: the rivals' cars, and what each has of its own, so that no two look alike. Pure.
import type { RaceDef } from './rules';

export interface RivalLook {
  /** Paint, "#rrggbb"; null = as the car comes: it is the only one of its kind, and its kind has paints of its own. */
  colour: string | null;
  /** Its number: the cell in the plate picture of the models from files (`PLATES` in src/player/parked.ts) … */
  plate: number;
  /** … and the text for the models made in code. Nobody's: a real number never begins with a nought. */
  sign: string;
}

/** Of the street's paints (src/vehicles/palette.ts), far apart from each other. */
const PAINTS = ['#a3171b', '#d8ad1c', '#18294a', '#dddeda', '#1b3a2d', '#a9adb0'];
/** Not 1 and 7: these are on the player's first car and on every hatchback nobody dressed. */
const CELLS = [3, 10, 5, 12, 0, 9];
const SIGNS = ['D-QX 0318', 'ME-QX 046', 'D-QX 0772', 'NE-QX 029', 'D-QX 0604', 'D-QX 083'];
/** Models from files: without a paint of their own all are as white as the file. */
const FROM_FILE: ReadonlySet<string> = new Set(['estate', 'hatch', 'offroad']);
export const isFromFile = (kind: string): boolean => FROM_FILE.has(kind);

/** The cars of a race; `field` = the kinds of its class, slowest first. A duel takes the last, others begin with the second. */
export function kindsOf(def: Pick<RaceDef, 'type' | 'rivals'>, field: readonly string[], known: (kind: string) => boolean = () => true): string[] {
  return Array.from({ length: def.rivals ?? 0 }, (_, i) => (def.type === 'duel' ? field[field.length - 1]! : field[(i + 1) % field.length]!)).filter(known);
}

/** Always the same for the same cars, so that a restart changes nobody's paint. */
export function looksOf(kinds: readonly string[]): RivalLook[] {
  return kinds.map((k, i) => ({
    colour: FROM_FILE.has(k) || kinds.indexOf(k) !== kinds.lastIndexOf(k) ? PAINTS[i % PAINTS.length]! : null,
    plate: CELLS[i % CELLS.length]!,
    sign: SIGNS[i % SIGNS.length]!,
  }));
}
