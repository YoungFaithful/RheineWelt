// The nineties: speed left, revs right, two small gauges cut into the lower corners, a black strip of lamps below. White
// needles, green screens, red ticks at 30 and 50.
import type { Cluster } from '../format';
import { dial, disc, lamp, needle, row } from './parts';

const [FACE, HOT] = ['#121213', '#e23a2c'];
const RIM = { colour: '#060606', wide: 0.0009 };
const BLADE = needle('#f3f3ef', { long: 0.95, wide: 0.04, tip: 0.03, cap: 0.11, capColour: '#2a2b2d' });
const big = { size: 0.115, out: 0.72, long: 0.84, short: 0.89, edge: 0.97, bold: [0.028, 0.014], from: 224, to: -44, needle: BLADE } as const;
const small = { size: 0.13, out: 0.74, long: 0.86, short: 0.92, edge: 1, bold: [0.04, 0.03], r: 0.0325, needle: needle('#f3f3ef', { long: 0.94, wide: 0.05, tip: 0.04, cap: 0.13, capColour: '#2a2b2d' }) } as const;
const GLASS = { kind: 'crystal', ground: '#8fb35e', figures: '#1a2412' } as const;
const [L, R, Y] = [-0.0517, 0.0517, 0.0085];

export const hatch_nineties: Cluster = {
  size: [0.278, 0.142],
  outline: { kind: 'arch', round: 0.04 },
  plate: '#2f3134',
  patches: [
    { x: 0, y: -0.0545, wide: 0.164, high: 0.0145, colour: '#0b0b0c', round: 0.001 }, { x: 0, y: 0.0495, wide: 0.0135, high: 0.011, colour: '#0b0b0c', round: 0.001 },
    ...[-0.1135, 0.1135].map((x) => ({ x, y: 0.0165, wide: 0.0165, high: 0.04, colour: '#26282a', round: 0.002 })),
  ],
  discs: [disc(L, Y, 0.0472, FACE, RIM), disc(R, Y, 0.0472, FACE, RIM), disc(-0.1155, -0.0445, 0.0218, FACE, RIM), disc(0.1155, -0.0445, 0.0218, FACE, RIM)],
  dials: [
    dial({ shows: 'speed', x: L, y: Y, r: 0.0472, most: 220, step: 20, fine: 2, ...big, marks: [30, 50].map((at) => ({ at, colour: HOT, in: 0.86, out: 0.97, wide: 0.026 })), prints: [{ text: 'km/h', x: 0, y: 0.0165, high: 0.0032 }, { text: 'km', x: 0.0115, y: -0.0225, high: 0.0026 }] }),
    dial({
      shows: 'revs', x: R, y: Y, r: 0.0472, most: 7, step: 1, fine: 5, ...big, labels: Array.from({ length: 8 }, (_, i) => [i, i ? `${i}0` : '0'] as const),
      marks: Array.from({ length: 9 }, (_, i) => ({ at: 6.2 + i / 10, colour: HOT, in: 0.86, out: 0.97, wide: 0.022 })), prints: [{ text: '1/min x 100', x: 0, y: 0.0165, high: 0.003 }],
    }),
    dial({ shows: 'water', x: -0.1105, y: -0.0625, from: 128, to: 66, least: 60, most: 120, step: 10, fine: 1, labels: [[70, '70'], [110, '110']], ...small, prints: [{ text: '', sign: 'water', x: 0.0085, y: 0.008, high: 0.005 }] }),
    dial({ shows: 'fuel', x: 0.1155, y: -0.0625, from: 124, to: 54, most: 1, step: 0.25, fine: 1, labels: [[0.5, '1/2'], [1, '1/1']], ...small, bands: [{ from: 0, to: 0.12, colour: HOT, in: 0.86, out: 1 }], prints: [{ text: '', sign: 'fuel', x: -0.0105, y: 0.0085, high: 0.0056 }] }),
  ],
  lamps: [lamp('left', -0.0145, 0.0495, 0.0092), lamp('right', 0.0145, 0.0495, 0.0092), lamp('beam', 0, 0.0495, 0.007), ...row(['airbag', 'abs', 'engine', 'oil', 'battery', 'brake', 'fogRear', 'lights', 'washer'], -0.068, -0.0545, 0.017, 0.0092)],
  fields: [
    { shows: 'odometer', x: L, y: Y - 0.0315, wide: 0.032, high: 0.0125, ...GLASS, places: 6 },
    { shows: 'clock', x: R, y: Y - 0.0315, wide: 0.032, high: 0.0125, ...GLASS, places: 4 },
  ],
  type: 'grotesque',
  night: { figures: '#a8d873', needles: '#f3f3ef', fields: '#9ccf62', lit: 'figures' },
  idle: 0.85, thirst: 7.6, tank: 55,
};
