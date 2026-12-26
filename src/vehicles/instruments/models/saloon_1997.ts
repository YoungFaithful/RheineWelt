// The big sister of the small red-lit one: two more gauges low at the outer ends (oil warmth, volts), bright rings, revs in
// hundreds with long fine ticks, speed in uneven tens; a tall red screen in the middle.
import type { Cluster } from '../format';
import { dial, disc, lamp, needle } from './parts';

const [FACE, HOT] = ['#232424', '#e8402e'];
const RIM = { colour: '#c3c6c8', wide: 0.0011, shiny: true };
const BLADE = needle('#f6f6f2', { long: 0.86, wide: 0.05, tip: 0.036, cap: 0.155, capColour: '#121212' });
const STUB = needle('#f6f6f2', { long: 0.86, wide: 0.09, tip: 0.07, cap: 0.3, capColour: '#121212' });
const big = { size: 0.13, out: 0.72, long: 0.87, short: 0.89, edge: 0.975, bold: [0.032, 0.011] } as const;
const small = { size: 0.2, out: 0.63, long: 0.83, short: 0.87, edge: 1, bold: [0.07, 0.035], from: 137, to: 43, fine: 3, r: 0.019, needle: STUB } as const;
const SCREEN = { kind: 'crystal', ground: '#2a0509', figures: '#ff4a55' } as const;
const [L, R, Y] = [-0.0885, 0.0885, -0.0085];
const [TOP, END, LOW] = [[0.0215, 0.0405], [0.1575, -0.041], 0.0082] as const;
const inside = (x: number, sign: Parameters<typeof lamp>[0], u: number, v: number) => lamp(sign, x + u * 0.053, Y + v * 0.053, 0.0068);
const SPEEDS = [10, 30, 50, 70, 100, 140, 180, 220, 260];

export const saloon_1997: Cluster = {
  size: [0.372, 0.144],
  outline: { kind: 'arch', round: 0.052 },
  plate: '#111212',
  patches: [{ x: 0, y: -0.0215, wide: 0.044, high: 0.064, colour: '#2a0509', round: 0.0015 }, ...[-0.0085, -0.0255, -0.0425].map((y) => ({ x: 0, y, wide: 0.044, high: 0.0006, colour: '#ff5a62' }))],
  discs: [disc(L, Y, 0.053, FACE, RIM), disc(R, Y, 0.053, FACE, RIM), ...[TOP, END].flatMap(([x, y]) => [-1, 1].map((side) => disc(side * x, y, 0.0184, FACE, RIM)))],
  dials: [
    dial({
      shows: 'revs', x: L, y: Y, r: 0.053, from: 221, to: -40, most: 8, step: 1, fine: 5, ...big, labels: [1, 2, 3, 4, 5, 6, 7].map((n) => [n, `${n}0`] as const),
      marks: Array.from({ length: 9 }, (_, i) => ({ at: 7.1 + i * 0.1, colour: HOT, in: 0.88, out: 0.975, wide: 0.026 })), prints: [{ text: '1/min x 100', x: 0.0195, y: -0.0165, high: 0.0032 }], needle: BLADE,
    }),
    dial({
      shows: 'speed', x: R, y: Y, r: 0.053, from: 220, to: -40, most: 260, step: 10, fine: 2, scale: [[0, 220], [100, 103], [260, -40]], ...big, size: 0.108, bold: [0.024, 0.011], labels: SPEEDS.map((v) => [v, `${v}`] as const), minor: { at: [20, 40, 60, 80, 120, 160, 200, 240], size: 0.068, out: 0.765 },
      prints: [{ text: 'km/h', x: 0.0205, y: -0.016, high: 0.0032 }], needle: BLADE,
    }),
    dial({ shows: 'water', x: -TOP[0], y: TOP[1] - LOW, ...small, least: 60, most: 120, step: 30, prints: [{ text: '', sign: 'water', x: -0.0102, y: -0.001, high: 0.0052 }] }),
    dial({ shows: 'fuel', x: TOP[0], y: TOP[1] - LOW, ...small, most: 1, step: 0.5, fine: 2, labels: [[0.5, '1/2'], [1, '1/1']], bands: [{ from: 0, to: 0.12, colour: HOT, in: 0.84, out: 1 }], prints: [{ text: 'R', x: -0.009, y: 0.0066, high: 0.004 }, { text: '', sign: 'fuel', x: -0.0098, y: -0.001, high: 0.0052 }] }),
    dial({ shows: 'oilTemperature', x: -END[0], y: END[1] - LOW, ...small, least: 60, most: 180, step: 60, prints: [{ text: '', sign: 'oil', x: -0.01, y: -0.001, high: 0.0052 }, { text: '°C', x: 0.0102, y: 0.0006, high: 0.0032 }] }),
    dial({ shows: 'volts', x: END[0], y: END[1] - LOW, ...small, least: 8, most: 16, step: 4, prints: [{ text: '', sign: 'battery', x: -0.01, y: -0.001, high: 0.0046 }, { text: 'V', x: 0.0102, y: 0.0006, high: 0.0032 }] }),
  ],
  lamps: [
    lamp('left', -0.0495, 0.0445, 0.0092), lamp('right', 0.0495, 0.0445, 0.0092),
    inside(L, 'stability', -0.4, 0.05), inside(L, 'airbag', -0.28, 0.28), inside(L, 'lights', 0, 0.4), inside(L, 'beam', 0.28, 0.28), inside(L, 'belt', 0.4, 0.05),
    inside(R, 'engine', -0.4, 0.05), inside(R, 'abs', -0.28, 0.28), inside(R, 'brake', 0, 0.4), inside(R, 'battery', 0.28, 0.28), inside(R, 'oil', 0.4, 0.05),
  ],
  fields: [
    { shows: 'clock', x: L, y: Y - 0.0345, wide: 0.034, high: 0.0125, ...SCREEN, places: 4 },
    { shows: 'trip', x: R, y: Y - 0.0305, wide: 0.03, high: 0.0078, ...SCREEN, places: 3, tenths: true },
    { shows: 'odometer', x: R, y: Y - 0.0385, wide: 0.03, high: 0.0078, ...SCREEN, places: 6 },
    { shows: 'outside', x: 0, y: -0.017, wide: 0.04, high: 0.0112, ...SCREEN, places: 3 },
    { shows: 'trip', x: 0, y: -0.034, wide: 0.04, high: 0.0112, ...SCREEN, places: 3, tenths: true },
    { shows: 'gear', x: 0, y: -0.048, wide: 0.04, high: 0.0088, ...SCREEN, places: 1 },
  ],
  type: 'grotesque',
  night: { figures: '#ff4a40', needles: '#ffffff', fields: '#ff5a62', lit: 'figures' },
  idle: 0.7, thirst: 9.6, tank: 70,
};
