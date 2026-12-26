// Four silver-grey faces cut off flat below, in bright rings: fuel, speed, revs, water. The warmth of the oil has a scale
// of its own in the lower part of the revs. Orange needles on black caps, dots between the marks, amber light; under them
// a row of dark windows with lamps and an orange screen.
import type { Cluster } from '../format';
import { dial, disc, lamp, needle, row } from './parts';

const [FACE, ORANGE] = ['#868d95', '#ff4a1e'];
const RIM = { colour: '#d9dcdf', wide: 0.0014, shiny: true };
const BLADE = needle(ORANGE, { long: 0.9, wide: 0.05, tip: 0.03, tail: 0.24, cap: 0.17, capColour: '#161618' });
const STUB = needle(ORANGE, { long: 0.86, wide: 0.075, tip: 0.05, cap: 0.24, capColour: '#161618' });
const big = { size: 0.125, out: 0.74, long: 0.86, short: 0.915, edge: 0.96, bold: [0.028, 0.022], r: 0.0449, needle: BLADE } as const;
const SCREEN = { kind: 'crystal', ground: '#1b0a05', figures: '#ff6a2a' } as const;
const [L, R, Y] = [-0.0476, 0.0476, 0.0075];

export const coupe_six: Cluster = {
  size: [0.318, 0.124],
  outline: { kind: 'arch', round: 0.066 },
  plate: '#1f2022',
  patches: [
    { x: 0, y: 0.0482, wide: 0.0375, high: 0.0105, colour: '#141516', round: 0.002 }, { x: 0, y: -0.0265, wide: 0.0165, high: 0.0105, colour: '#17181a', round: 0.002 },
    { x: 0, y: -0.0482, wide: 0.06, high: 0.017, colour: '#131416', round: 0.001 }, ...[-0.0535, 0.0535].map((x) => ({ x, y: -0.0482, wide: 0.0435, high: 0.017, colour: '#141517', round: 0.001 })),
    ...[-0.1085, 0.1085].map((x) => ({ x, y: -0.0482, wide: 0.063, high: 0.017, colour: '#141517', round: 0.004 })),
  ],
  discs: [
    { ...disc(L, Y, 0.0449, FACE, RIM), flat: 0.86 }, { ...disc(R, Y, 0.0449, FACE, RIM), flat: 0.86 },
    { ...disc(-0.1187, Y - 0.0155, 0.0245, FACE, RIM), flat: 0.92 }, { ...disc(0.1187, Y - 0.0155, 0.0245, FACE, RIM), flat: 0.92 },
  ],
  dials: [
    dial({ shows: 'fuel', x: -0.1187, y: Y - 0.0287, r: 0.0265, from: 135, to: 45, most: 1, step: 0.5, fine: 2, labels: [[0, '0'], [0.5, '1/2'], [1, '1/1']], size: 0.15, out: 0.98, long: 0.7, short: 0.76, edge: 0.84, bold: [0.05, 0.04], prints: [{ text: '', sign: 'fuel', x: 0.0008, y: 0.0145, high: 0.0068 }], needle: STUB }),
    dial({
      shows: 'speed', x: L, y: Y, from: 228, to: -48, most: 300, step: 20, fine: 2, ...big, size: 0.108, labels: [20, 40, 60, 80, 100, 120, 140, 160, 180, 200, 220, 240, 260, 280, 300].map((v) => [v, `${v}`] as const),
      prints: [{ text: 'km/h', x: 0, y: -0.0295, high: 0.0036 }],
    }),
    dial({ shows: 'revs', x: R, y: Y, from: 211, to: -34, most: 9, step: 1, fine: 2, ...big, size: 0.135, prints: [{ text: '1/min', x: 0, y: 0.0205, high: 0.0034 }, { text: 'x1000', x: 0, y: 0.0158, high: 0.0034 }] }),
    dial({
      shows: 'oilTemperature', x: R + 0.001, y: Y - 0.0305, r: 0.0215, from: 168, to: 30, least: 50, most: 150, step: 50, fine: 2, size: 0.155, out: 0.66, long: 0.82, short: 0.88, edge: 1, bold: [0.05, 0.04],
      prints: [{ text: '°C', x: 0.0185, y: 0.0006, high: 0.0032 }, { text: '', sign: 'oil', x: -0.0185, y: -0.0035, high: 0.0056 }], needle: needle(ORANGE, { long: 0.8, wide: 0.07, tip: 0.05, cap: 0.23, capColour: '#161618' }),
    }),
    dial({
      shows: 'water', x: 0.1187, y: Y - 0.0287, r: 0.0265, from: 127, to: 55, least: 50, most: 130, step: 80, fine: 4, labels: [], size: 0.1, out: 0.7, long: 0.8, short: 0.84, edge: 0.92, bold: [0.05, 0.04],
      bands: [{ from: 47, to: 60, colour: '#2f8fe0', in: 0.78, out: 0.98 }, { from: 120, to: 133, colour: '#e23326', in: 0.78, out: 0.98 }], prints: [{ text: '', sign: 'water', x: 0, y: 0.0145, high: 0.0065 }], needle: STUB,
    }),
  ],
  lamps: [
    lamp('left', -0.1035, 0.0232, 0.009), lamp('right', 0.1035, 0.0232, 0.009), lamp('battery', -0.0125, 0.0482, 0.0084), lamp('beam', 0, 0.0482, 0.0078), lamp('oil', 0.0125, 0.0482, 0.0084),
    ...row(['engine', 'fogRear', 'lights', 'washer'], -0.131, -0.0482, 0.0145, 0.0084), ...row(['brake', 'abs', 'airbag', 'belt'], 0.0875, -0.0482, 0.0145, 0.0084), lamp('stability', 0, -0.0265, 0.0078),
  ],
  fields: [
    { shows: 'odometer', x: -0.0125, y: -0.0445, wide: 0.031, high: 0.0078, ...SCREEN, places: 6 }, { shows: 'trip', x: 0.0165, y: -0.0445, wide: 0.022, high: 0.0078, ...SCREEN, places: 3, tenths: true },
    { shows: 'outside', x: 0, y: -0.0522, wide: 0.05, high: 0.0074, ...SCREEN, places: 3 }, { shows: 'gear', x: 0.0535, y: -0.0482, wide: 0.022, high: 0.0125, ...SCREEN, places: 1 },
  ],
  type: 'narrow',
  night: { figures: '#ff9d4a', needles: '#ff5a26', fields: '#ff6a2a', lit: 'figures' },
  idle: 0.9, thirst: 11.9, tank: 63,
};
