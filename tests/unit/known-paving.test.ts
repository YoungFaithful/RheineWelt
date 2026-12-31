import { expect, it } from 'vitest';
import type { KerbLine } from '../../src/core/types';
import { insideRing } from '../../src/world/lines';
import { bandsAlong, filled } from '../../src/world/mend/known-paving';
import { STONES } from '../../src/world/paving';
import listed from '@region/content/ground/paving.json';

/** A kerb round a corner of 10 m radius; the pavement lies inside the bend. */
const line = Array.from({ length: 19 }, (_, i) => [10 * Math.cos((i * Math.PI) / 36), 10 * Math.sin((i * Math.PI) / 36)]).flat();
const kerb = { behind: 'pavement', line } as KerbLine;

it('bands follow the bend, one behind the other from the kerb on', () => {
  const pieces = bandsAlong([kerb], { ring: [-20, -20, 20, -20, 20, 20, -20, 20], bands: [['a', 3], ['b', 2], ['c', 4]] });
  const at = (r: number, w: number): string => pieces.find((p) => insideRing(r * Math.cos(w), r * Math.sin(w), p.outline.flat()))?.kind ?? '';
  for (const w of [0.2, 0.7, 1.3]) expect([9, 6, 4, 2].map((r) => at(r, w))).toEqual(['a', 'b', 'c', 'c']);
});
it('nothing is laid outside the ring, or where the kerb has no pavement', () => {
  const bands = [['a', 3]] as const;
  expect(bandsAlong([kerb], { ring: [50, 50, 60, 50, 60, 60, 50, 60], bands })).toHaveLength(0);
  expect(bandsAlong([{ ...kerb, behind: 'bank' }], { ring: [-20, -20, 20, -20, 20, 20, -20, 20], bands })).toHaveLength(0);
});
it('every known band is a kind of stone the streets can draw', () => {
  for (const k of listed.known) for (const [kind] of k.bands) expect(STONES[kind as string], String(kind)).toBeDefined();
});
it('the whole ring is filled, also where the bands of a bend do not reach', () => {
  const ring = [0, 0, 10, 0, 10, 10, 5, 4, 0, 10];
  const sum = filled({ ring, bands: [['pave_slabs', 2], ['pave_blocks', 3]] }).reduce((s, { outline: [a, b, c], kind }) => {
    expect(kind).toBe('pave_blocks');
    return s + Math.abs((b![0] - a![0]) * (c![1] - a![1]) - (c![0] - a![0]) * (b![1] - a![1])) / 2;
  }, 0);
  expect(sum).toBeCloseTo(70);
});
