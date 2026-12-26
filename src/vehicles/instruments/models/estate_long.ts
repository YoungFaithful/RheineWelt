// The long estate and the taxi: two dials in bright rings whose marks hang on a fine line, water and fuel in small rings
// high between them. Revs of a diesel up to five thousand, uneven speed scale, red ticks at 30 and 50. Blue light, red needles.
import type { Cluster } from '../format';
import { dial, disc, lamp, needle, row } from './parts';

const [FACE, RED, HOT] = ['#17191b', '#ee3a30', '#e8352c'];
const RIM = { colour: '#dfe2e5', wide: 0.0017, shiny: true };
const BLADE = needle(RED, { long: 0.9, wide: 0.042, tip: 0.026, cap: 0.15, capColour: '#4a525b' });
const STUB = needle(RED, { long: 0.9, wide: 0.08, tip: 0.05, cap: 0.28, capColour: '#4a525b' });
const big = { long: 0.86, short: 0.91, edge: 0.96, line: 0.96, bold: [0.028, 0.012], r: 0.05, needle: BLADE } as const;
const small = { size: 0.185, out: 0.66, long: 0.8, short: 0.86, edge: 0.96, line: 0.96, bold: [0.05, 0.03], r: 0.0172, from: 140, to: 40, fine: 4, needle: STUB } as const;
const GLASS = { kind: 'crystal', ground: '#a9b6a2', figures: '#161d18' } as const;
const [L, R, Y, TOP] = [-0.078, 0.078, -0.007, 0.0355];

export const estate_long: Cluster = {
  size: [0.302, 0.128],
  outline: { kind: 'arch', round: 0.052 },
  plate: '#1c1e20',
  patches: [{ x: 0, y: -0.0145, wide: 0.043, high: 0.053, colour: '#101214', round: 0.002 }],
  discs: [disc(L, Y, 0.05, FACE, RIM), disc(R, Y, 0.05, FACE, RIM), disc(-0.0198, TOP, 0.0166, FACE, { ...RIM, wide: 0.0012 }), disc(0.0198, TOP, 0.0166, FACE, { ...RIM, wide: 0.0012 })],
  dials: [
    dial({ shows: 'revs', x: L, y: Y, from: 225, to: -20, most: 5, step: 1, fine: 10, half: true, ...big, size: 0.12, out: 0.72, labels: [1, 2, 3, 4, 5].map((n) => [n, `${n}0`] as const), bands: [{ from: 4.5, to: 5, colour: HOT, in: 0.86, out: 0.96 }], prints: [{ text: '1/min', x: -0.0305, y: -0.0165, high: 0.0027 }, { text: 'x100', x: -0.03, y: -0.0205, high: 0.0027 }] }),
    dial({ shows: 'speed', x: R, y: Y, from: 225, to: -43, most: 260, step: 20, fine: 2, scale: [[0, 225], [100, 91], [260, -43]], ...big, size: 0.105, out: 0.735, labels: [0, 20, 40, 60, 80, 100, 140, 180, 220, 260].map((v) => [v, `${v}`] as const), minor: { at: [10, 30, 50, 70, 90, 120, 160, 200, 240], size: 0.068, out: 0.745 }, marks: [30, 50].map((at) => ({ at, colour: HOT, in: 0.86, out: 0.96, wide: 0.03 })), prints: [{ text: 'km/h', x: 0, y: -0.0225, high: 0.0028 }] }),
    dial({ shows: 'water', x: -0.0198, y: TOP - 0.0066, ...small, least: 50, most: 130, step: 40, bands: [{ from: 122, to: 130, colour: HOT, in: 0.82, out: 0.96 }], prints: [{ text: '', sign: 'water', x: -0.0092, y: 0.0002, high: 0.0046 }, { text: '°C', x: 0.0092, y: 0.0002, high: 0.0027 }] }),
    dial({ shows: 'fuel', x: 0.0198, y: TOP - 0.0066, ...small, most: 1, step: 0.5, labels: [[0, '0'], [0.5, '1/2'], [1, '1/1']], bands: [{ from: 0, to: 0.11, colour: HOT, in: 0.82, out: 0.96 }], prints: [{ text: '', sign: 'fuel', x: -0.0092, y: 0.0002, high: 0.0048 }] }),
  ],
  lamps: [
    lamp('left', -0.0475, 0.0445, 0.0082), lamp('right', 0.0475, 0.0445, 0.0082), ...row(['engine', 'glow', 'airbag'], -0.0125, 0.0045, 0.0125, 0.0074), ...row(['battery', 'oil', 'abs'], -0.0125, -0.0085, 0.0125, 0.0074),
    ...row(['brake', 'lights', 'beam'], -0.0125, -0.0215, 0.0125, 0.0074), ...row(['stability', 'belt', 'washer'], -0.0125, -0.0335, 0.0125, 0.0074),
  ],
  fields: [
    { shows: 'clock', x: L, y: Y - 0.0335, wide: 0.032, high: 0.0118, ...GLASS, places: 4 },
    { shows: 'odometer', x: R, y: Y - 0.0305, wide: 0.032, high: 0.0072, ...GLASS, places: 6 }, { shows: 'trip', x: R, y: Y - 0.0377, wide: 0.032, high: 0.0072, ...GLASS, places: 3, tenths: true },
  ],
  type: 'grotesque',
  night: { figures: '#5596ff', needles: '#ff3a2c', fields: '#4a8cff', lit: 'figures' },
  idle: 0.85, thirst: 6.4, tank: 62,
};
