// The save section `game`, version 2 (docs/contracts/content.md): reading old and new saves.
// Everything is written together in one go, so money and progress can never drift apart.
import { isNumber, recordOf } from '../core/check';
import type { Content } from '../core/content';
import { toCents } from '../core/money';
import type { RunningEffect } from './inventory';

export interface GameSave {
  v: 2;
  /** Cents. */
  money: number;
  ruf: number;
  aerger: number;
  items: Record<string, number>;
  effect: RunningEffect | null;
  /** Filled spots per pick-up file; missing = fill anew. */
  pickups: Record<string, number[]>;
  playedSeconds: number;
  stats: { jobs: number; caught: number; earned: number };
}

/**
 * Reads any save: none (new game), version 1 (no `v`, from before money existed: gets the starting money), version 2.
 * What older versions of the game wrote besides (missions, mini-games) is left out.
 */
export function readSave(raw: unknown, content: Content): GameSave {
  const s = recordOf(raw) as Partial<GameSave>;
  const stats = recordOf(s.stats);
  return {
    v: 2,
    money: s.v === 2 ? num(s.money) : toCents(content.balance.startMoney),
    ruf: num(s.ruf),
    aerger: num(s.aerger),
    items: recordOf(s.items) as Record<string, number>,
    effect: s.effect ?? null,
    pickups: recordOf(s.pickups) as Record<string, number[]>,
    playedSeconds: num(s.playedSeconds),
    stats: { jobs: num(stats.jobs), caught: num(stats.caught), earned: num(stats.earned) },
  };
}

function num(v: unknown): number {
  return isNumber(v) && v > 0 ? v : 0;
}
