// Four round gauges in black: revs and speed in hundreds and in uneven tens, water and fuel high between them over a tall
// red screen. White needles on black caps, a red field of ticks from seven thousand; white by day, red at night.
import type { Cluster } from '../format';
import { dial, disc, lamp, needle } from './parts';

const [FACE, HOT] = ['#33393a', '#e2433c'];
const RIM = { colour: '#0b0c0c', wide: 0.0012 };
const BLADE = needle('#f4f4f0', { long: 0.88, wide: 0.055, tip: 0.036, cap: 0.155, capColour: '#191a1a' });
const STUB = needle('#f4f4f0', { long: 0.88, wide: 0.09, tip: 0.07, cap: 0.29, capColour: '#191a1a' });
const big = { size: 0.125, out: 0.75, long: 0.89, short: 0.9, edge: 0.98, bold: [0.026, 0.01] } as const;
const small = { size: 0.205, out: 0.63, long: 0.84, short: 0.88, edge: 1, bold: [0.06, 0.035], from: 137, to: 43, r: 0.0195, needle: STUB } as const;
const SCREEN = { kind: 'crystal', ground: '#1c0508', figures: '#ff3246' } as const;
const [L, R, Y, TOP] = [-0.0866, 0.0866, -0.008, 0.0395];
const inside = (x: number, sign: Parameters<typeof lamp>[0], u: number, v: number) => lamp(sign, x + u * 0.0525, Y + v * 0.0525, 0.0068);

export const hatch_2000: Cluster = {
  size: [0.302, 0.138],
  outline: { kind: 'arch', round: 0.056 },
  plate: '#191b1a',
  patches: [{ x: 0, y: -0.0195, wide: 0.045, high: 0.062, colour: '#12070a', round: 0.0015 }, ...[-0.0085, -0.0245, -0.041].map((y) => ({ x: 0, y, wide: 0.042, high: 0.0006, colour: '#e8344a' }))],
  discs: [disc(L, Y, 0.0525, FACE, RIM), disc(R, Y, 0.0525, FACE, RIM), disc(-0.022, TOP, 0.0192, FACE, RIM), disc(0.022, TOP, 0.0192, FACE, RIM)],
  dials: [
    dial({
      shows: 'revs', x: L, y: Y, r: 0.0525, from: 221, to: -41, most: 8, step: 1, fine: 5, scale: [[0, 221], [1, 191], [8, -41]], ...big,
      labels: [1, 2, 3, 4, 5, 6].map((n) => [n, `${n}0`] as const),
      marks: Array.from({ length: 11 }, (_, i) => ({ at: 7 + i / 10, colour: HOT, in: 0.88, out: 0.98, wide: 0.026 })),
      prints: [{ text: '70', x: 0.0385, y: -0.0105, high: 0.0068, colour: HOT }, { text: '1/min x 100', x: 0.0255, y: -0.0145, high: 0.003 }], needle: BLADE,
    }),
    dial({ shows: 'speed', x: R, y: Y, r: 0.0525, from: 220, to: -41, most: 260, step: 20, fine: 2, ...big, size: 0.1, out: 0.755, prints: [{ text: 'km/h', x: 0.021, y: -0.0145, high: 0.0034 }], needle: BLADE }),
    dial({ shows: 'water', x: -0.022, y: TOP - 0.0085, ...small, least: 60, most: 120, step: 30, fine: 3, prints: [{ text: '', sign: 'water', x: -0.0105, y: -0.0006, high: 0.0054 }, { text: '°C', x: 0.0098, y: 0.0002, high: 0.0032 }] }),
    dial({ shows: 'fuel', x: 0.022, y: TOP - 0.0085, ...small, most: 1, step: 0.5, fine: 2, labels: [[0.5, '1/2'], [1, '1/1']], bands: [{ from: 0, to: 0.13, colour: HOT, in: 0.84, out: 1 }], prints: [{ text: 'R', x: -0.0092, y: 0.0068, high: 0.0042, colour: HOT }, { text: '', sign: 'fuel', x: -0.0098, y: -0.0006, high: 0.0054 }] }),
  ],
  lamps: [
    lamp('left', -0.0495, 0.0455, 0.0096), lamp('right', 0.0495, 0.0455, 0.0096),
    inside(L, 'lights', -0.1, 0.4), inside(L, 'beam', 0.14, 0.4), inside(L, 'stability', -0.36, 0.22), inside(L, 'abs', 0.36, 0.22), inside(L, 'airbag', -0.44, -0.04),
    inside(R, 'brake', 0.1, 0.4), inside(R, 'battery', -0.14, 0.4), inside(R, 'oil', -0.36, 0.22), inside(R, 'belt', 0.36, 0.22), inside(R, 'engine', -0.44, -0.04),
  ],
  fields: [
    { shows: 'clock', x: L, y: Y - 0.0345, wide: 0.034, high: 0.0125, ...SCREEN, places: 4 },
    { shows: 'trip', x: R, y: Y - 0.0305, wide: 0.034, high: 0.0078, ...SCREEN, places: 3, tenths: true },
    { shows: 'odometer', x: R, y: Y - 0.0385, wide: 0.034, high: 0.0078, ...SCREEN, places: 6 },
    { shows: 'outside', x: 0, y: -0.0165, wide: 0.04, high: 0.0112, ...SCREEN, places: 3 },
    { shows: 'trip', x: 0, y: -0.0328, wide: 0.04, high: 0.0112, ...SCREEN, places: 3, tenths: true },
  ],
  type: 'grotesque',
  night: { figures: '#ff4636', needles: '#fff0ea', fields: '#ff3246', lit: 'figures' },
  idle: 0.8, thirst: 7.9, tank: 55,
};
