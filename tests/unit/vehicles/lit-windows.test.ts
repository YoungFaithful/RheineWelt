import { expect, it } from 'vitest';
import { litWindows } from '../../../src/traffic/stock/buses';
import { tramShapes } from '../../../src/traffic/stock/trams';
import { whitePoints } from '../../../src/vehicles/paint';

/** Mean light of the windows between two places, metres behind the foremost pane. */
function light(id: keyof typeof tramShapes, cab: number, from: number, to: number): number {
  const glass = tramShapes[id]().glass!;
  whitePoints(glass);
  const lit = litWindows(glass, cab);
  const [p, c] = [glass.getAttribute('position'), lit.getAttribute('color')];
  let front = Infinity;
  for (let i = 0; i < p.count; i++) front = Math.min(front, p.getZ(i));
  const all: number[] = [];
  for (let i = 0; i < p.count; i++) if (p.getZ(i) - front >= from && p.getZ(i) - front < to) all.push(c.getX(i));
  return all.reduce((n, v) => n + v, 0) / all.length;
}

it('at night a tram driver sits in the dark, his passengers do not', () => {
  for (const id of ['low_head', 'new_head', 'old_front'] as const) expect(light(id, 1.7, 0, 1.6), id).toBeLessThan(0.2 * light(id, 1.7, 1.8, 9));
  for (const id of ['low_mid', 'new_long', 'old_middle'] as const) expect(light(id, 0, 0, 1.6), id).toBeGreaterThan(0.08);
});
