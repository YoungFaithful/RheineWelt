// The three racing cars. The twelve-cylinder has what its driver needed and no speed dial: a bare light-coloured sheet with
// a big rev counter turned so that the red mark stands on top, oil warmth and oil pressure beside it. The car of the
// sixties has a row of black clocks on a black board. The prototype has one grey screen on the steering wheel.
import type { Cluster } from '../format';
import { dial, disc, needle, lamp, row } from './parts';

const BLACK = '#131415';
const RING = { colour: '#2a2c2e', wide: 0.0032 };
const WHITE = '#f3f3ee';
const thin = needle(WHITE, { long: 0.88, tail: 0.16, wide: 0.05, tip: 0.018, cap: 0.14, capColour: '#232527' });
const small = { size: 0.17, out: 0.66, long: 0.82, short: 0.88, edge: 0.97, bold: [0.04, 0.022], r: 0.0238, needle: needle(WHITE, { long: 0.88, wide: 0.075, tip: 0.02, cap: 0.17, capColour: '#232527' }) } as const;

export const flat_twelve: Cluster = {
  size: [0.262, 0.114],
  outline: { kind: 'box', round: 0.004 },
  plate: '#c9c2ae',
  patches: [{ x: -0.088, y: 0.0475, wide: 0.05, high: 0.0075, colour: '#b52a22' }, { x: 0.088, y: 0.0475, wide: 0.05, high: 0.0075, colour: '#b52a22' }],
  discs: [disc(0, 0, 0.0505, BLACK, RING, 0.002), disc(-0.0885, 0.004, 0.0245, BLACK, RING, 0.002), disc(0.0885, 0.004, 0.0245, BLACK, RING, 0.002), disc(-0.107, -0.0415, 0.0058, '#b3251e', { colour: '#8d9194', wide: 0.0012, shiny: true }, 0), disc(0.107, -0.0415, 0.0058, '#1f5a36', { colour: '#8d9194', wide: 0.0012, shiny: true }, 0)],
  dials: [
    dial({ shows: 'revs', x: 0, y: 0, r: 0.0495, from: -12, to: -342, most: 10, step: 1, fine: 5, size: 0.155, out: 0.68, long: 0.83, short: 0.9, edge: 0.98, bold: [0.036, 0.02], labels: [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => [n, `${n}`] as const), bands: [{ from: 8.3, to: 8.5, colour: '#e0342a', in: 0.8, out: 0.98 }], prints: [{ text: '1/min', x: 0, y: -0.0125, high: 0.0035 }, { text: 'x1000', x: 0, y: -0.017, high: 0.0035 }], needle: thin }),
    dial({ shows: 'oilTemperature', x: -0.0885, y: 0.004, ...small, from: 160, to: 20, least: 40, most: 160, step: 40, fine: 4, prints: [{ text: '°C', x: 0, y: -0.0075, high: 0.0038 }] }),
    dial({ shows: 'oil', x: 0.0885, y: 0.004, ...small, from: 222, to: -42, most: 10, step: 2, fine: 2, prints: [{ text: 'bar', x: 0, y: -0.0125, high: 0.0036 }] }),
  ],
  lamps: [],
  fields: [],
  type: 'grotesque',
  night: { figures: '#ffe0a0', needles: '#fff1cc', fields: '#ffe0a0', lit: 'figures' },
  idle: 1, thirst: 42, tank: 120,
};

export const gt_sixties: Cluster = {
  size: [0.396, 0.106],
  outline: { kind: 'box', round: 0.008 },
  plate: '#1b1b1a',
  discs: [disc(-0.147, 0, 0.0425, BLACK, { colour: '#3a3c3d', wide: 0.0028 }, 0.002), disc(-0.0555, 0, 0.0425, BLACK, { colour: '#3a3c3d', wide: 0.0028 }, 0.002), ...[0.0205, 0.0707, 0.1209, 0.1711].map((x) => disc(x, 0, 0.0208, BLACK, { colour: '#3a3c3d', wide: 0.002 }, 0.002))],
  dials: [
    dial({ shows: 'speed', x: -0.147, y: 0, r: 0.042, from: 225, to: -45, most: 340, step: 20, fine: 2, size: 0.11, out: 0.7, long: 0.84, short: 0.9, edge: 0.98, bold: [0.026, 0.014], labels: [0, 40, 80, 120, 160, 200, 240, 280, 320].map((v) => [v, `${v}`] as const), prints: [{ text: 'km/h', x: 0, y: 0.0145, high: 0.0034 }], needle: thin }),
    dial({ shows: 'revs', x: -0.0555, y: 0, r: 0.042, from: 225, to: -45, most: 8, step: 1, fine: 5, size: 0.155, out: 0.68, long: 0.84, short: 0.9, edge: 0.98, bold: [0.034, 0.018], bands: [{ from: 6.5, to: 8, colour: '#d8342a', in: 0.91, out: 0.98 }], prints: [{ text: '1/min x1000', x: 0, y: 0.0145, high: 0.0029 }], needle: thin }),
    dial({ shows: 'oil', x: 0.0205, y: 0, ...small, r: 0.0202, from: 222, to: -42, most: 8, step: 2, prints: [{ text: '', sign: 'oil', x: 0, y: -0.0105, high: 0.0055 }] }),
    dial({ shows: 'oilTemperature', x: 0.0707, y: 0, ...small, r: 0.0202, from: 222, to: -42, least: 40, most: 160, step: 40, prints: [{ text: '°C', x: 0, y: -0.0105, high: 0.0036 }] }),
    dial({ shows: 'water', x: 0.1209, y: 0, ...small, r: 0.0202, from: 222, to: -42, least: 40, most: 120, step: 40, fine: 4, prints: [{ text: '', sign: 'water', x: 0, y: -0.0105, high: 0.0052 }] }),
    dial({ shows: 'fuel', x: 0.1711, y: 0, ...small, r: 0.0202, from: 222, to: -42, most: 1, step: 0.5, labels: [[0, 'E'], [0.5, '1/2'], [1, 'F']], prints: [{ text: '', sign: 'fuel', x: 0, y: -0.0105, high: 0.0052 }] }),
  ],
  lamps: [lamp('left', -0.111, 0.038, 0.0072), lamp('right', -0.0915, 0.038, 0.0072), ...row(['battery', 'beam'], 0.0205, 0.035, 0.0502, 0.007)],
  fields: [{ shows: 'odometer', x: -0.147, y: -0.0205, wide: 0.0245, high: 0.0062, kind: 'drums', ground: '#0c0d0e', figures: WHITE, places: 6 }],
  type: 'narrow',
  night: { figures: '#ffd58a', needles: '#fff1cc', fields: '#ffd58a', lit: 'figures' },
  idle: 0.9, thirst: 32, tank: 140,
};

const LCD = { kind: 'crystal', ground: '#a4ae9e', figures: '#101410' } as const;
export const proto_silver: Cluster = {
  size: [0.172, 0.098],
  outline: { kind: 'box', round: 0.014 },
  plate: '#161718',
  patches: [{ x: 0, y: -0.002, wide: 0.146, high: 0.07, colour: LCD.ground, round: 0.002 }],
  discs: [],
  dials: [
    dial({ shows: 'revs', x: 0, y: -0.0515, r: 0.0835, from: 142, to: 38, most: 8, step: 1, fine: 5, figures: LCD.figures, ticks: LCD.figures, size: 0.062, out: 0.85, long: 0.915, short: 0.94, edge: 0.98, bold: [0.014, 0.008], line: 0.98, labels: [1, 2, 3, 4, 5, 6, 7].map((n) => [n, `${n}`] as const), bands: [{ from: 6.8, to: 8, in: 0.94, out: 0.98 }], needle: needle('#c3271f', { long: 0.98, tail: -0.78, wide: 0.022, tip: 0.018, cap: 0 }) }),
  ],
  lamps: [...row(['oil', 'water', 'fuel', 'battery', 'engine'], -0.03, 0.041, 0.015, 0.0066)],
  fields: [
    { shows: 'gear', x: 0, y: -0.012, wide: 0.032, high: 0.032, ...LCD, places: 1 }, { shows: 'speed', x: -0.044, y: -0.012, wide: 0.045, high: 0.021, ...LCD, places: 3 },
    { shows: 'trip', x: 0.046, y: -0.006, wide: 0.04, high: 0.0125, ...LCD, places: 3, tenths: true }, { shows: 'clock', x: 0.046, y: -0.0195, wide: 0.04, high: 0.0125, ...LCD, places: 4 },
  ],
  type: 'narrow',
  night: { figures: '#101410', needles: '#c3271f', fields: '#b8d6ff', lit: 'figures' },
  idle: 1.2, thirst: 40, tank: 90,
};
