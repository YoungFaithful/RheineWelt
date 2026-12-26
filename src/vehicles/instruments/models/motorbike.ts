// Two round clocks in polished rings on the fork: speed left, revs right. The figures lie along the scale, inside it runs a
// silver ring round a dark heart with a big silver axle; the lamps sit in the foot of the rev counter. White needles.
import type { Cluster } from '../format';
import { dial, disc, lamp, needle } from './parts';

const [FACE, SILVER, HOT] = ['#2c343c', '#b9bec1', '#e2473f'];
const RIM = { colour: '#e4e7e9', wide: 0.0034, shiny: true };
const [L, R] = [-0.0465, 0.0465];
const big = { r: 0.0365, turned: true, size: 0.15, out: 0.88, long: 0.66, short: 0.68, edge: 0.77, bold: [0.024, 0.014], line: 0.63, needle: needle('#f6f6f2', { long: 0.86, wide: 0.075, tip: 0.045, cap: 0.13, capColour: '#e8eaec' }) } as const;
const heart = (x: number) => [disc(x, 0, 0.0375, FACE, RIM), disc(x, 0, 0.0208, SILVER, null, 0.006), disc(x, 0, 0.0122, FACE, null, 0.006)];

export const motorbike: Cluster = {
  size: [0.176, 0.0835],
  outline: { kind: 'tubes', round: 0 },
  plate: '#15171a',
  discs: [...heart(L), ...heart(R)],
  dials: [
    dial({ shows: 'speed', x: L, y: 0, from: 214, to: -34, most: 200, step: 20, fine: 2, ...big, size: 0.13, prints: [{ text: 'km/h', x: 0, y: 0.0077, high: 0.0027 }] }),
    dial({ shows: 'revs', x: R, y: 0, from: 214, to: -8, most: 9, step: 1, fine: 2, ...big, bands: [{ from: 7, to: 9, colour: HOT, in: 0.72, out: 0.77 }], prints: [{ text: 'x1000/min', x: 0, y: 0.0077, high: 0.0022 }] }),
  ],
  lamps: [lamp('left', R - 0.0185, -0.0212, 0.0052), lamp('beam', R - 0.0098, -0.0268, 0.0052), lamp('oil', R, -0.0288, 0.0052), lamp('fuel', R + 0.0098, -0.0268, 0.0052), lamp('right', R + 0.0185, -0.0212, 0.0052)],
  fields: [{ shows: 'odometer', x: L, y: -0.0212, wide: 0.0262, high: 0.0056, kind: 'crystal', ground: '#a7b4b4', figures: '#12181a', places: 6 }, { shows: 'trip', x: L, y: -0.0268, wide: 0.0262, high: 0.0056, kind: 'crystal', ground: '#a7b4b4', figures: '#12181a', places: 3, tenths: true }],
  type: 'narrow',
  night: { figures: '#eef2ea', needles: '#ffffff', fields: '#d6e2d8', lit: 'figures' },
  idle: 1.1, thirst: 4.8, tank: 14,
};
