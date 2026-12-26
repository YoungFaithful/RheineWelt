// Six cream faces in a flat dark plate: revs and speed in the middle, each with a dark window in its foot, and two small
// gauges on either side: volts over fuel, oil over water. Thin black needles, black figures; the faces are lit at night.
import type { Cluster } from '../format';
import { dial, disc, lamp, needle, row } from './parts';

const [FACE, INK, HOT] = ['#e9e4d6', '#1d1c1a', '#d2332a'];
const RIM = { colour: '#0e0f11', wide: 0.0012 };
const big = { figures: INK, ticks: INK, size: 0.12, out: 0.77, long: 0.9, short: 0.93, edge: 0.99, bold: [0.024, 0.012], r: 0.0435, from: 201, to: -25, needle: needle('#191816', { long: 0.86, tail: 0.2, wide: 0.04, tip: 0.02, cap: 0.12, capColour: '#d9d3c4' }) } as const;
const small = { figures: INK, ticks: INK, size: 0.165, out: 0.67, long: 0.82, short: 0.87, edge: 0.98, bold: [0.05, 0.026], r: 0.0245, from: 142, to: 38, fine: 2, needle: needle('#191816', { long: 0.88, wide: 0.05, tip: 0.03, cap: 0.13, capColour: '#d9d3c4' }) } as const;
const WINDOW = { kind: 'crystal', ground: '#0e1412', figures: '#7fe0c8' } as const;
const [L, R, Y] = [-0.0462, 0.0462, 0.0015];
const [HIGH, DEEP, LOW] = [[0.1125, 0.0225], [0.1275, -0.0235], 0.0098] as const;
const hot = (from: number, to: number) => ({ from, to, colour: HOT, in: 0.88, out: 0.98 });

export const offroad: Cluster = {
  size: [0.312, 0.116],
  outline: { kind: 'arch', round: 0.034 },
  plate: '#2b2f37',
  discs: [disc(L, Y, 0.0437, FACE, RIM), disc(R, Y, 0.0437, FACE, RIM), ...[HIGH, DEEP].flatMap(([x, y]) => [-1, 1].map((side) => disc(side * x, y, 0.0203, FACE, RIM)))],
  dials: [
    dial({ shows: 'revs', x: L, y: Y, most: 7, step: 1, fine: 5, half: true, ...big, bands: [{ from: 5.8, to: 7, colour: HOT, in: 0.93, out: 0.99 }], line: 0.5, prints: [{ text: '1/min x 1000', x: 0, y: -0.0165, high: 0.003 }] }),
    dial({ shows: 'speed', x: R, y: Y, most: 260, step: 20, fine: 2, ...big, size: 0.088, line: 0.5, prints: [{ text: 'km/h', x: 0, y: -0.0165, high: 0.003 }] }),
    dial({ shows: 'volts', x: -HIGH[0], y: HIGH[1] - LOW, ...small, least: 9, most: 19, step: 5, bands: [hot(9, 11), hot(17, 19)], prints: [{ text: '', sign: 'battery', x: 0.0088, y: -0.0002, high: 0.0044 }] }),
    dial({ shows: 'fuel', x: -DEEP[0], y: DEEP[1] - LOW, ...small, most: 1, step: 0.5, labels: [[0, 'E'], [0.5, '1/2'], [1, 'F']], prints: [{ text: '', sign: 'fuel', x: 0.0088, y: -0.0002, high: 0.005 }] }),
    dial({ shows: 'oil', x: HIGH[0], y: HIGH[1] - LOW, ...small, most: 5.5, step: 2.75, labels: [[0, '0'], [2.75, '2,8'], [5.5, '5,5']], bands: [hot(0, 0.5)], prints: [{ text: '', sign: 'oil', x: -0.0095, y: -0.0002, high: 0.005 }, { text: 'bar', x: 0.0092, y: -0.0002, high: 0.0028 }] }),
    dial({ shows: 'water', x: DEEP[0], y: DEEP[1] - LOW, ...small, least: 40, most: 130, step: 45, labels: [[40, '40'], [100, '100'], [130, '130']], bands: [hot(118, 130)], prints: [{ text: '', sign: 'water', x: -0.0095, y: -0.0002, high: 0.005 }, { text: '°C', x: 0.0092, y: -0.0002, high: 0.0028 }] }),
  ],
  lamps: [lamp('left', -0.0085, 0.0455, 0.0085), lamp('right', 0.0085, 0.0455, 0.0085), ...row(['engine', 'oil', 'battery', 'belt', 'airbag', 'beam', 'brake', 'abs', 'fuel', 'fogRear'], -0.0585, -0.0508, 0.013, 0.0078)],
  fields: [
    { shows: 'odometer', x: R, y: Y - 0.0265, wide: 0.0475, high: 0.0082, ...WINDOW, places: 6 }, { shows: 'trip', x: R, y: Y - 0.0342, wide: 0.0355, high: 0.0072, ...WINDOW, places: 3, tenths: true },
    { shows: 'gear', x: L, y: Y - 0.0265, wide: 0.0475, high: 0.0082, ...WINDOW, places: 1 }, { shows: 'clock', x: L, y: Y - 0.0342, wide: 0.0355, high: 0.0072, ...WINDOW, places: 4 },
  ],
  type: 'wide',
  night: { figures: '#bfe6d8', needles: '#191816', fields: '#7fe0c8', lit: 'face' },
  idle: 0.7, thirst: 12.6, tank: 78,
};
