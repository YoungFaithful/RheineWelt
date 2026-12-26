// Two round tubes of their own, each with a broad grey ring held by small screws. The figures stand out on the grey, the
// marks inside of them at the edge of a black heart. White needles, blue light.
import type { Cluster } from '../format';
import { dial, disc, lamp, needle, row } from './parts';

const [GREY, HEART, HOT] = ['#4b4e50', '#141517', '#e8402c'];
const RIM = { colour: '#a3a6a6', wide: 0.0026, shiny: true };
const [L, R] = [-0.0575, 0.0575];
const big = { size: 0.115, out: 0.79, long: 0.55, short: 0.59, edge: 0.65, bold: [0.028, 0.016], r: 0.0465, needle: needle('#f2f3ef', { long: 0.62, wide: 0.05, tip: 0.03, cap: 0.13, capColour: '#2b2d2f' }) } as const;
const GLASS = { kind: 'crystal', ground: '#9aa58c', figures: '#1c211c' } as const;
const screws = (x: number) => [18, 54, 90, 126, 162].map((a) => disc(x + Math.cos((a * Math.PI) / 180) * 0.0462, Math.sin((a * Math.PI) / 180) * 0.0462, 0.0013, '#0c0d0e'));

export const small_2000: Cluster = {
  size: [0.217, 0.1025],
  outline: { kind: 'tubes', round: 0 },
  plate: '#17181a',
  discs: [...[L, R].flatMap((x) => [disc(x, 0, 0.0484, GREY, RIM), ...screws(x), disc(x, 0, 0.0305, HEART)])],
  dials: [
    dial({ shows: 'revs', x: L, y: 0, from: 222, to: -42, most: 7, step: 1, fine: 2, ...big, labels: [1, 2, 3, 4, 5, 6, 7].map((n) => [n, `${n}0`] as const), bands: [{ from: 6, to: 7, colour: HOT, in: 0.57, out: 0.65 }], prints: [{ text: '1/min x 100', x: 0, y: 0.0115, high: 0.0026 }] }),
    dial({ shows: 'speed', x: R, y: 0, from: 222, to: -42, most: 220, step: 20, fine: 2, ...big, size: 0.095, marks: [30, 50].map((at) => ({ at, colour: HOT, in: 0.57, out: 0.65, wide: 0.036 })), prints: [{ text: 'km/h', x: 0, y: 0.0115, high: 0.0028 }] }),
    dial({ shows: 'fuel', x: L, y: -0.0125, r: 0.0125, from: 150, to: 30, most: 1, step: 0.5, fine: 2, labels: [], size: 0.2, out: 0.7, long: 0.7, short: 0.8, edge: 1, bold: [0.09, 0.05], marks: [{ at: 0.04, colour: HOT, in: 0.7, out: 1, wide: 0.13 }], prints: [{ text: '', sign: 'fuel', x: 0.0068, y: -0.0008, high: 0.004 }], needle: needle('#f2f3ef', { long: 0.92, wide: 0.1, tip: 0.06, cap: 0.2, capColour: '#2b2d2f' }) }),
  ],
  lamps: [
    lamp('left', R - 0.0125, 0.0045, 0.0064), lamp('right', R + 0.0125, 0.0045, 0.0064), ...row(['beam', 'brake', 'battery', 'oil'], R - 0.0112, -0.0085, 0.0075, 0.0056), ...row(['engine', 'airbag', 'water', 'abs'], R - 0.0112, -0.0158, 0.0075, 0.0056),
  ],
  fields: [
    { shows: 'clock', x: L, y: -0.0365, wide: 0.0265, high: 0.0088, ...GLASS, places: 4 },
    { shows: 'odometer', x: R, y: -0.0335, wide: 0.0265, high: 0.0062, ...GLASS, places: 6 }, { shows: 'trip', x: R, y: -0.0397, wide: 0.0265, high: 0.0062, ...GLASS, places: 3, tenths: true },
  ],
  type: 'grotesque',
  night: { figures: '#5596ff', needles: '#f4f6ff', fields: '#4a8cff', lit: 'figures' },
  idle: 0.75, thirst: 5.6, tank: 35,
};
