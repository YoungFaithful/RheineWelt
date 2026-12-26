// Two deep black wells in polished rings, in each a small sunk face with tall thin figures over a flat half circle; the
// red of the revs is a wedge. Between them a square with four little gauges. Thin red needles on black slotted caps.
import type { Cluster, Needle } from '../format';
import { dial, disc, lamp, needle, row } from './parts';

const [FACE, WELL, RED, HOT] = ['#26282a', '#0a0b0c', '#f0322a', '#cf3038'];
const RIM = { colour: '#dde0e2', wide: 0.0026, shiny: true };
const thin = (cap: number, wide: number): Needle => needle(RED, { long: 0.95, wide, tip: 0.03, cap, capColour: '#131415' });
const big = { from: 182, to: -2, size: 0.21, out: 0.87, long: 0.56, short: 0.61, edge: 0.68, bold: [0.022, 0.014], r: 0.0365, needle: thin(0.2, 0.05) } as const;
const small = { size: 0.27, out: 1.02, long: 0.8, short: 0.84, edge: 1, bold: [0.05, 0.04], r: 0.0118, fine: 4, needle: thin(0.32, 0.09) } as const;
const SCREEN = { kind: 'crystal', ground: '#0a0b0b', figures: '#d9ecdf' } as const;
const [L, R, SX, UP, DOWN] = [-0.087, 0.087, 0.0122, 0.0122, -0.0145];

export const muscle_v8: Cluster = {
  size: [0.296, 0.121],
  outline: { kind: 'box', round: 0.03 },
  plate: '#8f9295',
  patches: [{ x: 0, y: 0, wide: 0.058, high: 0.0805, colour: '#dde0e2', round: 0.004 }, { x: 0, y: 0, wide: 0.054, high: 0.0765, colour: '#1c1d1f', round: 0.003 }],
  discs: [disc(L, 0, 0.0572, WELL, RIM, 0.004), disc(R, 0, 0.0572, WELL, RIM, 0.004), disc(L, -0.0035, 0.0395, FACE, null, 0.03), disc(R, -0.0035, 0.0395, FACE, null, 0.03)],
  dials: [
    dial({ shows: 'revs', x: L, y: -0.0035, most: 8, step: 1, fine: 4, ...big, bands: [{ from: 6.2, to: 7.4, colour: HOT, in: 0.24, out: 0.66 }], prints: [{ text: '1/min x 1000', x: -0.0105, y: -0.0078, high: 0.0024 }] }),
    dial({ shows: 'speed', x: R, y: -0.0035, most: 260, step: 20, fine: 2, ...big, size: 0.17, labels: [0, 20, 40, 60, 80, 100, 120, 140, 160, 180, 200, 220, 240, 260].filter((v) => v % 40 === 20 || !v).map((v) => [v, `${v}`] as const), prints: [{ text: 'km/h', x: -0.0125, y: -0.0078, high: 0.0026 }] }),
    dial({ shows: 'fuel', x: -SX, y: UP, from: 160, to: 62, most: 1, step: 0.5, labels: [], ...small, prints: [{ text: 'E', x: -0.0062, y: -0.0022, high: 0.0032 }, { text: 'F', x: 0.0078, y: 0.0062, high: 0.0032 }, { text: '', sign: 'fuel', x: 0.0092, y: 0.0002, high: 0.0044 }] }),
    dial({ shows: 'water', x: SX, y: UP, from: 160, to: 62, least: 50, most: 130, step: 80, labels: [], ...small, fine: 1, line: 0.9, bands: [{ from: 118, to: 130, colour: HOT, in: 0.84, out: 1 }], prints: [{ text: 'C', x: -0.0058, y: 0.0018, high: 0.0032 }, { text: 'H', x: 0.0078, y: 0.0062, high: 0.0032 }, { text: '', sign: 'water', x: -0.0085, y: -0.0048, high: 0.0042 }] }),
    dial({ shows: 'volts', x: -SX, y: DOWN, from: 242, to: 340, least: 9, most: 17, step: 8, labels: [], ...small, fine: 1, line: 0.9, bands: [{ from: 16, to: 17, colour: HOT, in: 0.84, out: 1 }], prints: [{ text: '', sign: 'battery', x: 0.0086, y: 0.0042, high: 0.0038 }, { text: 'H', x: 0.0078, y: -0.0018, high: 0.0032 }] }),
    dial({ shows: 'oil', x: SX, y: DOWN, from: 242, to: 340, most: 5.5, step: 5.5, labels: [], ...small, fine: 1, line: 0.9, prints: [{ text: '', sign: 'oil', x: -0.0088, y: 0.0002, high: 0.0042 }, { text: 'L', x: -0.0062, y: -0.0062, high: 0.0032 }, { text: 'H', x: 0.0088, y: -0.0008, high: 0.0032 }] }),
  ],
  lamps: [lamp('left', -0.0185, 0.0318, 0.0078), lamp('right', 0.0185, 0.0318, 0.0078), lamp('beam', 0, 0.0318, 0.0072), ...row(['engine', 'brake', 'abs', 'airbag', 'belt'], -0.0185, -0.0325, 0.00925, 0.0064)],
  fields: [{ shows: 'odometer', x: R, y: -0.0205, wide: 0.036, high: 0.0072, ...SCREEN, places: 6 }, { shows: 'trip', x: R, y: -0.0277, wide: 0.036, high: 0.0072, ...SCREEN, places: 3, tenths: true }],
  type: 'narrow',
  night: { figures: '#cfeee0', needles: '#ff3a30', fields: '#a8f0cc', lit: 'figures' },
  idle: 0.7, thirst: 13.4, tank: 61,
};
