// Three dials: tank, water and oil share the left one, the speed begins at 20, the clock has the right one; a diesel of its
// time has no rev counter. Orange needles, silver caps. The thin orange marks say up to where each gear goes.
import type { Cluster } from '../format';
import { dial, disc, lamp, needle, row } from './parts';

const [FACE, SILVER, ORANGE] = ['#26262a', '#c9cac8', '#f08a24'];
const RIM = { colour: '#0b0b0c', wide: 0.002 };
const LONG = needle(ORANGE, { long: 0.95, wide: 0.075, tip: 0.05, cap: 0.115, capColour: SILVER });
const SHORT = needle(ORANGE, { long: 0.88, wide: 0.12, tip: 0.1, cap: 0.17, capColour: '#17171a' });
const [L, R] = [-0.1115, 0.1115];
const small = { size: 0.165, out: 0.66, long: 0.84, short: 0.9, edge: 0.99, bold: [0.05, 0.035] } as const;

export const saloon_diesel: Cluster = {
  size: [0.336, 0.134],
  outline: { kind: 'arch', round: 0.034 },
  plate: '#2d2d30',
  discs: [disc(L, -0.007, 0.0465, FACE, RIM), disc(0, 0.001, 0.0575, FACE, RIM), disc(R, -0.007, 0.0465, FACE, RIM), disc(L, -0.007, 0.0076, '#8d8e8d', { colour: SILVER, wide: 0.0006, shiny: true }, 0)],
  dials: [
    dial({ shows: 'fuel', x: L, y: 0.0105, r: 0.0275, from: 148, to: 40, most: 1, step: 0.5, fine: 2, ...small, labels: [[0.06, 'R'], [0.5, '1/2'], [1, '1/1']], prints: [{ text: 'TANK', x: 0, y: 0.0085, high: 0.0027 }], needle: SHORT }),
    dial({ shows: 'water', x: L - 0.016, y: -0.0195, r: 0.0285, from: 272, to: 176, least: 40, most: 120, step: 40, fine: 2, ...small, bands: [{ from: 112, to: 120, colour: '#d8321f', in: 0.9, out: 0.99 }], prints: [{ text: 'TEMP', x: -0.0175, y: 0.0135, high: 0.0027, align: 'left' }], needle: SHORT }),
    dial({ shows: 'oil', x: L + 0.016, y: -0.0195, r: 0.0285, from: -68, to: 8, most: 3, step: 1, fine: 2, ...small, prints: [{ text: 'OEL', x: 0.0165, y: 0.0135, high: 0.0027, align: 'right' }], needle: SHORT }),
    dial({ shows: 'speed', x: 0, y: 0.001, r: 0.0575, from: 239, to: -51, least: 20, most: 200, step: 20, fine: 2, size: 0.128, out: 0.71, long: 0.87, short: 0.9, edge: 0.99, bold: [0.032, 0.026],
      bands: [{ from: 50, to: 60, colour: ORANGE, in: 0.9, out: 0.98 }], marks: [45, 82, 136].map((at) => ({ at, colour: ORANGE, in: 0.56, out: 0.61, wide: 0.05 })), prints: [{ text: 'km/h', x: 0.001, y: -0.0475, high: 0.0029 }], needle: { ...LONG, rest: 241 } }),
    dial({ shows: 'clock', x: R, y: -0.007, r: 0.0465, from: 90, to: -270, most: 12, step: 1, fine: 5, size: 0.13, out: 0.74, long: 0.88, short: 0.94, bold: [0.03, 0.012], labels: Array.from({ length: 12 }, (_, i) => [i + 1, String(i + 1)] as const),
      needle: needle(ORANGE, { long: 0.6, wide: 0.1, tip: 0.07, cap: 0.13, capColour: SILVER }), minute: needle(ORANGE, { long: 0.9, wide: 0.075, tip: 0.05, cap: 0.13, capColour: SILVER }) }),
  ],
  lamps: [lamp('left', -0.0605, 0.0475, 0.009), lamp('right', 0.0605, 0.0475, 0.009), ...row(['glow', 'beam'], -0.074, -0.0585, 0.013, 0.006), ...row(['battery', 'brake'], 0.061, -0.0585, 0.013, 0.006)],
  fields: [
    { shows: 'odometer', x: 0, y: 0.0145, wide: 0.0405, high: 0.0078, kind: 'drums', ground: '#0d0d0e', figures: '#f2f2ee', places: 6 },
    { shows: 'trip', x: 0.0025, y: -0.0125, wide: 0.031, high: 0.0074, kind: 'drums', ground: '#0d0d0e', figures: '#f2f2ee', places: 3, tenths: true, last: { ground: '#e6e0c8', figures: '#1a1a1a' } },
  ],
  type: 'narrow',
  night: { figures: '#d9e0b4', needles: '#ff9d3a', fields: '#d9e0b4', lit: 'figures' },
  idle: 0.75, thirst: 8.6, tank: 65,
};
