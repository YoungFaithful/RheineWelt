// The small bus: the same hood, faces and screens as the small hatchback's, with a diesel's rev counter.
import type { Cluster } from '../format';
import { hatch } from './hatch';

export const van_small: Cluster = {
  ...hatch,
  dials: hatch.dials.map((d) => (d.shows === 'revs' ? { ...d, most: 5, labels: [[0, '0'], ...[1, 2, 3, 4, 5].map((n) => [n, `${n}0`] as const)], bands: [{ from: 4.4, to: 5, colour: '#e8412c', in: 0.93, out: 0.98 }], prints: [{ text: '1/min x100', x: 0, y: -0.0175, high: 0.0027 }] } : d)),
  idle: 0.8, thirst: 8.2, tank: 80,
};
