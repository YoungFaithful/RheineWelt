// Revs left, speed right, thin bright rims; between them water and fuel over a red screen. White figures by day, all of it
// red at night.
import type { Cluster } from '../format';
import { dial, disc, lamp, needle, row } from './parts';

const [FACE, RED] = ['#121315', '#f0452a'];
const RIM = { colour: '#b9bcbf', wide: 0.0009, shiny: true };
const BLADE = needle(RED, { long: 0.93, wide: 0.05, tip: 0.03, cap: 0.16, capColour: '#2a2b2e' });
const STUB = needle(RED, { long: 0.9, wide: 0.1, tip: 0.06, cap: 0.27, capColour: '#2a2b2e' });
const big = { size: 0.13, out: 0.72, long: 0.86, short: 0.9, edge: 0.98, bold: [0.034, 0.02] } as const;
const small = { size: 0.2, out: 0.62, long: 0.8, short: 0.87, edge: 0.98, bold: [0.06, 0.04] } as const;
const SCREEN = { kind: 'crystal', ground: '#1d0605', figures: '#ff4632' } as const;
const [L, R] = [-0.094, 0.094];

export const estate: Cluster = {
  size: [0.336, 0.136],
  outline: { kind: 'arch', round: 0.046 },
  plate: '#191a1c',
  patches: [{ x: 0, y: -0.021, wide: 0.048, high: 0.062, colour: '#0c0506', round: 0.002 }],
  discs: [disc(L, -0.003, 0.054, FACE, RIM), disc(R, -0.003, 0.054, FACE, RIM), disc(-0.0215, 0.038, 0.0205, FACE, RIM), disc(0.0215, 0.038, 0.0205, FACE, RIM)],
  dials: [
    dial({ shows: 'revs', x: L, y: -0.003, r: 0.054, from: 220, to: -40, most: 7, step: 1, fine: 4, half: true, ...big, bands: [{ from: 6.4, to: 7, colour: '#e8412c', in: 0.9, out: 0.98 }], prints: [{ text: '1/min x 1000', x: 0, y: 0.0205, high: 0.0029 }], needle: BLADE }),
    dial({ shows: 'speed', x: R, y: -0.003, r: 0.054, from: 220, to: -40, most: 260, step: 20, fine: 4, half: true, ...big, size: 0.1, out: 0.74, prints: [{ text: 'km/h', x: 0, y: 0.0205, high: 0.0031 }], needle: BLADE }),
    dial({ shows: 'water', x: -0.0215, y: 0.0345, r: 0.0205, from: 146, to: 34, least: 50, most: 130, step: 40, half: true, fine: 4, ...small, bands: [{ from: 118, to: 130, colour: '#e8412c', in: 0.84, out: 0.98 }], prints: [{ text: '', sign: 'water', x: -0.0092, y: -0.0035, high: 0.0052 }, { text: '°C', x: 0.0092, y: -0.0035, high: 0.0028 }], needle: STUB }),
    dial({ shows: 'fuel', x: 0.0215, y: 0.0345, r: 0.0205, from: 146, to: 34, most: 1, step: 0.5, half: true, fine: 4, ...small, labels: [[0.02, 'R'], [0.5, '1/2'], [1, '1/1']], bands: [{ from: 0, to: 0.13, colour: '#e8412c', in: 0.84, out: 0.98 }], prints: [{ text: '', sign: 'fuel', x: -0.0092, y: -0.0035, high: 0.0052 }], needle: STUB }),
  ],
  lamps: [lamp('left', -0.0465, 0.052, 0.0072), lamp('right', 0.0465, 0.052, 0.0072), ...row(['engine', 'glow', 'beam'], L - 0.014, 0.0115, 0.014, 0.0066), ...row(['battery', 'belt', 'brake'], R - 0.014, 0.0115, 0.014, 0.0066), ...row(['abs', 'airbag', 'oil'], -0.0135, 0.0025, 0.0135, 0.007)],
  fields: [
    { shows: 'clock', x: L, y: -0.031, wide: 0.031, high: 0.0125, ...SCREEN, places: 4 },
    { shows: 'odometer', x: R, y: -0.0272, wide: 0.033, high: 0.0082, ...SCREEN, places: 6 },
    { shows: 'trip', x: R, y: -0.0358, wide: 0.033, high: 0.0082, ...SCREEN, places: 3, tenths: true },
    { shows: 'outside', x: 0, y: -0.032, wide: 0.036, high: 0.0105, ...SCREEN, places: 3 },
  ],
  type: 'grotesque',
  night: { figures: '#ff4a34', needles: '#ff5a3c', fields: '#ff4632', lit: 'figures' },
  idle: 0.8, thirst: 8.2, tank: 62,
};
