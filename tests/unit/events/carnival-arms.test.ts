// The parade's own movements keep the crowd's rule: no arm is ever stretched out.
import { expect, it } from 'vitest';
import { COLUMN_MOVES } from '../../../src/game/events/carnival/column';
import { PHOTO_MOVES } from '../../../src/game/events/carnival/photo';
import { straightViews, wrongMoments } from '../../../src/game/events/shared/crowd/moves';

it.each(Object.entries({ ...COLUMN_MOVES, ...PHOTO_MOVES }))('%s: no raised arm is straight, at any moment', (_name, move) => {
  expect(wrongMoments(move)).toEqual([]);
  expect(straightViews(move)).toEqual([]);
});
