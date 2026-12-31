import { expect, it } from 'vitest';
import { isReady } from '../../../src/game/street/ready';

it('room is looked for only where every tile a vehicle would make solid is solid already', () => {
  const world = { isSolid: (x: number): boolean => x < 200 }; // the tile from x = 200 on is still on its way
  expect(isReady(world, 100, 50)).toBe(true);
  expect(isReady(world, 180, 50)).toBe(false); // 20 m before it: a vehicle there would force it
  expect(isReady(world, 260, 50)).toBe(false);
  expect(isReady({}, 0, 0)).toBe(true); // a world without tiles
});
