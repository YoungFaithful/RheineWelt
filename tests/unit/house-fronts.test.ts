import { expect, test } from 'vitest';
import { planFronts, storeysOf, type House } from '../../src/world/fronts/plan';

/** A row of twelve equal houses, 11 m apart, with three storeys and a stair window between two of them. */
const row = (n = 12): House[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `HOUSE${i * 37}`, x: 0, z: i * 11, ground: 40, eaves: 49.5,
    openings: [...[41.1, 43.9, 46.7].flatMap((y) => [-3, 0, 3].map((d) => ({ part: 'win2', x: 5, y, z: i * 11 + d, nx: 1, nz: 0, w: 1.5, h: 1.4 }))), { part: 'win1', x: 5, y: 42.5, z: i * 11, nx: 1, nz: 0, w: 1, h: 1.2 }],
  }));

test('the same street every time, whatever the order the houses come in', () => {
  expect([...planFronts(row().reverse())].sort()).toEqual([...planFronts(row())].sort());
});

test('no two neighbours alike, and at least eight different fronts in a row of equal houses', () => {
  const houses = row();
  const plans = planFronts(houses);
  const look = (h: House): string => ((f) => [f.wall, f.base, f.paint.map((v) => v.toFixed(1)), f.windows[0], f.band].join())(plans.get(h.id)!);
  for (let i = 1; i < houses.length; i++) expect(plans.get(houses[i]!.id)!.wall === plans.get(houses[i - 1]!.id)!.wall && look(houses[i]!) === look(houses[i - 1]!)).toBe(false);
  expect(new Set(houses.map(look)).size).toBeGreaterThanOrEqual(8);
});

test('a stair window is no storey, and a socle ends below the lowest sill', () => {
  const [h] = row(1);
  expect(storeysOf(h!)).toEqual([41.1, 43.9, 46.7]);
  expect(planFronts([h!]).get(h!.id)!.socleTop).toBeLessThan(1);
});
