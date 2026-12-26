// Two deep tubes with broad silver walls in a silver plate, a dark screen under the hood between them, water and fuel small
// and low at the outer ends. Marks hang between two fine lines like rungs; broad red needles; the eight is yellow.
import type { Cluster } from '../format';
import { dial, disc, lamp, needle, row } from './parts';

const [FACE, RED, HOT] = ['#1b1b1c', '#e63a34', '#e5322a'];
const RIM = { colour: '#a9acae', wide: 0.0045, shiny: true };
const big = { long: 0.86, short: 0.9, edge: 0.98, line: 0.98, bold: [0.026, 0.012], r: 0.046, needle: needle(RED, { long: 0.92, tail: 0.14, wide: 0.07, tip: 0.035, cap: 0.13, capColour: '#5c5e61' }) } as const;
const small = { size: 0.19, out: 0.64, long: 0.8, short: 0.86, edge: 0.98, line: 0.98, bold: [0.05, 0.03], r: 0.0205, from: 138, to: 42, fine: 4, needle: needle(RED, { long: 0.88, wide: 0.1, tip: 0.05, cap: 0.2, capColour: '#5c5e61' }) } as const;
const SCREEN = { kind: 'crystal', ground: '#0a0b0d', figures: '#e8ecf0' } as const;
const [L, R, Y, END, EY] = [-0.0835, 0.0835, 0.0055, 0.1535, -0.037];

export const wedge_v10: Cluster = {
  size: [0.358, 0.126],
  outline: { kind: 'arch', round: 0.052 },
  plate: '#7d8083',
  patches: [{ x: 0, y: 0.012, wide: 0.096, high: 0.092, colour: '#141516', round: 0.012 }, { x: 0, y: 0, wide: 0.048, high: 0.052, colour: '#0a0b0d', round: 0.002 }, { x: 0, y: -0.0535, wide: 0.084, high: 0.0088, colour: '#141516', round: 0.002 }],
  discs: [disc(L, Y, 0.0465, FACE, RIM), disc(R, Y, 0.0465, FACE, RIM), disc(-END, EY, 0.0195, FACE, { ...RIM, wide: 0.0018 }), disc(END, EY, 0.0195, FACE, { ...RIM, wide: 0.0018 })],
  dials: [
    dial({ shows: 'revs', x: L, y: Y, from: 222, to: -28, most: 9, step: 1, fine: 2, ...big, size: 0.13, out: 0.7, labels: [1, 2, 3, 4, 5, 6, 7].map((n) => [n, `${n}`] as const), bands: [{ from: 8.2, to: 9, colour: HOT, in: 0.86, out: 0.98 }], marks: [{ at: 8, colour: '#f0c02c', in: 0.84, out: 0.98, wide: 0.03 }], prints: [{ text: '8', x: 0.0322, y: 0.0002, high: 0.006, colour: '#f0c02c' }, { text: '1/min x 1000', x: 0, y: 0.0195, high: 0.0027 }] }),
    dial({ shows: 'speed', x: R, y: Y, from: 222, to: -40, most: 340, step: 20, fine: 2, ...big, size: 0.1, out: 0.72, labels: [20, 60, 100, 140, 180, 220, 260, 300, 340].map((v) => [v, `${v}`] as const), minor: { at: [40, 80, 120, 160, 200, 240, 280, 320], size: 0.064, out: 0.74 }, prints: [{ text: 'km/h', x: 0, y: 0.0185, high: 0.003 }] }),
    dial({ shows: 'water', x: -END, y: EY - 0.0082, ...small, least: 50, most: 130, step: 40, bands: [{ from: 120, to: 130, colour: HOT, in: 0.82, out: 0.98 }], prints: [{ text: '', sign: 'water', x: -0.0098, y: 0, high: 0.005 }, { text: '°C', x: 0.0098, y: 0, high: 0.0028 }] }),
    dial({ shows: 'fuel', x: END, y: EY - 0.0082, ...small, most: 1, step: 0.5, labels: [[0, '0'], [0.5, '1/2'], [1, '1/1']], bands: [{ from: 0, to: 0.12, colour: HOT, in: 0.82, out: 0.98 }], prints: [{ text: '', sign: 'fuel', x: -0.0098, y: 0, high: 0.0052 }] }),
  ],
  lamps: [lamp('left', -0.0135, 0.049, 0.0088), lamp('right', 0.0135, 0.049, 0.0088), ...row(['engine', 'oil', 'battery'], -0.0145, 0.0355, 0.0145, 0.0074), ...row(['brake', 'abs', 'airbag', 'stability', 'belt', 'beam', 'lights'], -0.033, -0.0535, 0.011, 0.0068)],
  fields: [
    { shows: 'gear', x: 0, y: 0.0125, wide: 0.044, high: 0.0205, ...SCREEN, places: 1 }, { shows: 'outside', x: 0, y: -0.0045, wide: 0.044, high: 0.0092, ...SCREEN, places: 3 }, { shows: 'clock', x: 0, y: -0.0168, wide: 0.044, high: 0.0092, ...SCREEN, places: 4 },
    { shows: 'odometer', x: R, y: Y - 0.0255, wide: 0.0285, high: 0.0068, ...SCREEN, places: 6 }, { shows: 'trip', x: R, y: Y - 0.0323, wide: 0.0285, high: 0.0068, ...SCREEN, places: 3, tenths: true },
  ],
  type: 'narrow',
  night: { figures: '#f2f3f5', needles: '#ff3a30', fields: '#e8ecf0', lit: 'figures' },
  idle: 0.95, thirst: 16.8, tank: 90,
};
