// Rails and edges of a bridge do not lie on the ground under it: the listed metres go and nothing else.
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { type DeckRow, isRow, ON_DECKS, outside, withoutDecks } from '../../src/world/barriers/on-decks';
import type { BarrierFile, BarrierRun } from '../../src/world/barriers/plan';
import { worldDir } from './helpers';

const length = (l: readonly number[]): number => {
  let s = 0;
  for (let i = 0; i + 3 < l.length; i += 2) s += Math.hypot(l[i + 2]! - l[i]!, l[i + 3]! - l[i + 1]!);
  return s;
};

describe('outside', () => {
  const line = [0, 0, 10, 0, 10, 10];
  it('cuts one piece or several out of a line', () => {
    expect(outside(line, [[4, 12]])).toEqual([[0, 0, 4, 0], [10, 2, 10, 10]]);
    expect(outside(line, [[2, 4], [6, 15]])).toEqual([[0, 0, 2, 0], [4, 0, 6, 0], [10, 5, 10, 10]]);
  });
  it('cuts at a corner of the line', () => {
    expect(outside(line, [[0, 10]])).toEqual([[10, 0, 10, 10]]);
    expect(outside(line, [[10, 20]])).toEqual([[0, 0, 10, 0]]);
  });
  it('leaves nothing of a line that lies on the deck', () => {
    expect(outside(line, [[0, 20.1]])).toEqual([]);
  });
});

const run = (over: Partial<BarrierRun> = {}): BarrierRun => ({ t: 'guard', h: 0.75, from: 'map', why: 'map', line: [0, 0, 10, 0], ...over });
const row: DeckRow = ['guard', 0, 0, 10, 0, [[2, 20]]];

it('leaves every other run as it is, and all of them while the switch is off', () => {
  const f: BarrierFile = { version: 1, runs: [run(), run({ t: 'concrete' }), run({ line: [0, 0, 9, 1] })], pieces: [], hedges: [] };
  expect(withoutDecks('x', f, true, [row]).runs).toEqual([run({ line: [0, 0, 2, 0] }), f.runs[1], f.runs[2]]);
  expect(withoutDecks('x', f, false, [row])).toBe(f);
  expect(withoutDecks('x', f, true, [])).toBe(f);
});

describe.each(Object.entries(ON_DECKS))('tile %s', (tile, rows) => {
  const path = [`${worldDir()}/../world-full`, worldDir()].map((w) => `${w}/barriers/${tile}.json`).find((f) => existsSync(f));
  it.skipIf(!path)('has every run of the list once, from the map, and loses what the list says', () => {
    const f = JSON.parse(readFileSync(path!, 'utf8')) as BarrierFile;
    let gone = 0;
    for (const row of rows) {
      const own = f.runs.filter((r) => isRow(row, r));
      expect(own, row.slice(0, 3).join(' ')).toHaveLength(1);
      expect(own[0]!.from).toBe('map');
      for (const [from, to] of row[5]) gone += Math.min(to, length(own[0]!.line)) - from;
    }
    const metres = (g: BarrierFile): number => g.runs.reduce((s, r) => s + length(r.line), 0);
    expect(metres(f) - metres(withoutDecks(tile, f, true))).toBeCloseTo(gone, 3);
  });
});
