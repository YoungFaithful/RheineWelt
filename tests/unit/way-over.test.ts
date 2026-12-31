import { expect, test } from 'vitest';
import { wayOver } from '../../src/world/way-over';

// kerb and pavement along z, the slope behind the pavement at x = -3
const kerb = { line: [0, -40, 0, 0, 0, 40] };
const way = (kind: string, line: number[], width = 3.5): { class: string; line: number[]; width: number } => ({ class: kind, line, width });

test('a lane to a bridge keeps the slope behind the pavement paved, as wide as the lane', () => {
  // the lane ends on the pavement side, the bridge begins there: the Orangerie of Benrath
  const over = wayOver([way('service', [3, 0, -2.7, 0]), way('service', [-2.7, 0, -13, 0.3])], [kerb]);
  expect(over(-3, 0)).toBe(true);
  expect(over(-3, 1.6)).toBe(true);
  expect(over(-3, 2.2)).toBe(false);
});

test('a path along the street and a street leave the slope as it is', () => {
  const over = wayOver([way('footway', [-3, -40, -3, 40], 1.8), way('residential', [-20, 10, 0, 10])], [kerb]);
  expect(over(-3, 0)).toBe(false);
  expect(over(-3, 10.5)).toBe(false);
});

test('no kerb near, no answer', () => {
  expect(wayOver([way('path', [100, 0, 90, 0])], [kerb])(95, 0)).toBe(false);
});
