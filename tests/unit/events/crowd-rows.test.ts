// A table of movements that is too long for the graphics chip draws nobody and says nothing; the crowd has to say it.
import { expect, it } from 'vitest';
import { checkRows, MOST_ROWS } from '../../../src/game/events/shared/crowd/moves';

it('takes a table up to the limit', () => expect(() => checkRows(MOST_ROWS, 16, 20)).not.toThrow());
it('stops above it and names the count', () => {
  expect(() => checkRows(16_602, 16, 30)).toThrow(/16602 rows \(16 kinds of figures, 30 movements\), at most 16384/);
  expect(() => checkRows(MOST_ROWS + 1, 1, 1)).toThrow();
});
