// How hard a race is: leicht, mittel, schwer. Every race has a level of its own, and before the start the player
// may take another one: easier for less money, harder for more. Numbers only; index.ts and rules.ts apply them.

export type Level = 1 | 2 | 3;

export const LEVEL_NAMES: Record<Level, string> = { 1: 'leicht', 2: 'mittel', 3: 'schwer' };
/** One to three marks, as the lists show a level. */
export const levelMarks = (l: Level): string => '●'.repeat(l) + '○'.repeat(3 - l);

/** How keenly the rivals drive (pull, bends, brakes), and how much of their car's top speed they use. */
export const KEEN: Record<Level, number> = { 1: 0.7, 2: 0.88, 3: 1.07 };
export const TOP: Record<Level, number> = { 1: 0.8, 2: 0.92, 3: 0.99 };
/** How strongly the field bends towards the player (ahead: eases off; behind: finds more). Little of it on schwer. */
export const BAND: Record<Level, number> = { 1: 1.4, 2: 1, 3: 0.4 };
/** Races against the clock: the pace asked for, as a share of the course's own. */
export const CLOCK: Record<Level, number> = { 1: 0.88, 2: 1, 3: 1.1 };

/** The level a race has by itself: the first race is easy, the classes get harder, the ★ races come in all three. */
export function levelOf(def: { id: string; tier: 1 | 2 | 3; first?: boolean; star?: boolean; own?: Level }): Level {
  if (def.own) return def.own;
  if (def.first) return 1;
  let h = 0;
  for (let i = 0; i < def.id.length; i++) h = (h * 31 + def.id.charCodeAt(i)) >>> 0;
  if (def.star) return ((h % 3) + 1) as Level;
  return def.tier === 1 ? (h % 3 === 0 ? 2 : 1) : def.tier === 2 ? ([1, 2, 2, 3] as const)[h % 4]! : h % 3 === 0 ? 2 : 3;
}

/** The prize for a level taken instead of the race's own: one step down 0.6, one up 1.6. */
export function prizeFactor(taken: Level, own: Level): number {
  return ({ '-2': 0.4, '-1': 0.6, '0': 1, '1': 1.6, '2': 2.4 } as Record<string, number>)[String(taken - own)]!;
}

/** Records are kept per level: the race's own level under its plain id, another one beside it. */
export const recordKey = (id: string, taken: Level, own: Level): string => (taken === own ? id : `${id}@${taken}`);
