// Revs and speed with their marks on the bright rim, between them a small field for water and fuel over a dark screen.
// Red needles, blue light at night; red marks at 30 and 50.
import type { Cluster } from '../format';
import { dial, disc, lamp, needle, row } from './parts';

const [FACE, RED] = ['#212326', '#f2502e'];
const RIM = { colour: '#d6d9dc', wide: 0.0022, shiny: true };
const BLADE = needle(RED, { long: 0.9, wide: 0.055, tip: 0.036, cap: 0.2, capColour: '#17181a' });
const STUB = needle(RED, { long: 0.92, wide: 0.09, tip: 0.07, cap: 0.27, capColour: '#17181a' });
const big = { size: 0.125, out: 0.73, long: 0.86, short: 0.9, edge: 0.98, bold: [0.032, 0.016] } as const;
const small = { size: 0.175, out: 0.66, long: 0.8, short: 0.86, edge: 0.98, bold: [0.05, 0.028] } as const;
const GLASS = { kind: 'crystal', ground: '#9aa58c', figures: '#1c211c' } as const;
const [L, R] = [-0.0895, 0.0895];

export const hatch: Cluster = {
  size: [0.316, 0.13],
  outline: { kind: 'arch', round: 0.044 },
  plate: '#17181a',
  patches: [{ x: 0, y: 0.036, wide: 0.078, high: 0.0365, colour: '#2a2c30', round: 0.005 }, { x: 0, y: -0.0205, wide: 0.04, high: 0.056, colour: '#0b0b0d', round: 0.002 }],
  discs: [disc(L, -0.003, 0.0505, FACE, RIM), disc(R, -0.003, 0.0505, FACE, RIM)],
  dials: [
    dial({ shows: 'revs', x: L, y: -0.003, r: 0.0505, from: 225, to: -45, most: 7, step: 1, fine: 10, half: true, ...big, bands: [{ from: 6, to: 7, colour: '#e8412c', in: 0.93, out: 0.98 }], prints: [{ text: '1/min x1000', x: 0, y: -0.0175, high: 0.0027 }], needle: BLADE }),
    dial({ shows: 'speed', x: R, y: -0.003, r: 0.0505, from: 220, to: -46, most: 220, step: 20, fine: 10, half: true, ...big, marks: [30, 50].map((at) => ({ at, colour: '#ff4a30', in: 0.86, out: 0.98, wide: 0.036 })), prints: [{ text: 'km/h', x: 0, y: -0.0175, high: 0.0029 }], needle: BLADE }),
    dial({ shows: 'water', x: -0.0185, y: 0.0275, r: 0.0185, from: 142, to: 38, least: 50, most: 130, step: 40, half: true, fine: 6, ...small, bands: [{ from: 116, to: 130, colour: '#e8412c', in: 0.86, out: 0.98 }], prints: [{ text: '', sign: 'water', x: -0.0098, y: -0.0012, high: 0.0052 }, { text: '°C', x: 0.0098, y: -0.0012, high: 0.0027 }], needle: STUB }),
    dial({ shows: 'fuel', x: 0.0185, y: 0.0275, r: 0.0185, from: 142, to: 38, most: 1, step: 0.5, half: true, fine: 6, ...small, labels: [[0.5, '1/2'], [1, '1/1']], bands: [{ from: 0, to: 0.13, colour: '#e8412c', in: 0.8, out: 0.98 }], prints: [{ text: '', sign: 'fuel', x: -0.0098, y: -0.0012, high: 0.0052 }], needle: STUB }),
  ],
  lamps: [lamp('left', -0.0405, 0.0585, 0.0072), lamp('right', 0.0405, 0.0585, 0.0072), ...row(['engine', 'abs', 'airbag'], -0.0115, -0.0015, 0.0115, 0.0066), ...row(['battery', 'oil', 'belt'], -0.0115, -0.0135, 0.0115, 0.0066), ...row(['brake', 'lights', 'beam'], -0.0115, -0.0255, 0.0115, 0.0066)],
  fields: [
    { shows: 'clock', x: L, y: -0.0305, wide: 0.027, high: 0.011, ...GLASS, places: 4 },
    { shows: 'odometer', x: R, y: -0.0275, wide: 0.031, high: 0.0078, ...GLASS, places: 6 },
    { shows: 'trip', x: R, y: -0.0353, wide: 0.031, high: 0.0078, ...GLASS, places: 3, tenths: true },
  ],
  type: 'narrow',
  night: { figures: '#6f9dff', needles: '#ff3a26', fields: '#5f8cf0', lit: 'figures' },
  idle: 0.7, thirst: 6.1, tank: 45,
};
