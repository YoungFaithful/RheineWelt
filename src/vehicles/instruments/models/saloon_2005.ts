// Two black dials in thin silver rings under one low hood: speed left with the fuel in its lower edge, revs right with the
// thirst of the moment in its lower edge. White needles on black caps, a dark window between them, orange light.
import type { Cluster } from '../format';
import { dial, disc, lamp, needle, row } from './parts';

const [FACE, HOT] = ['#1c1d1f', '#e4381f'];
const RIM = { colour: '#c9ccce', wide: 0.0015, shiny: true };
const BLADE = needle('#f5f5f0', { long: 0.9, wide: 0.05, tip: 0.032, cap: 0.155, capColour: '#0d0d0e' });
const big = { size: 0.115, out: 0.73, long: 0.86, short: 0.86, edge: 0.96, bold: [0.028, 0.016], r: 0.049, from: 214, to: -38, needle: BLADE } as const;
const SCREEN = { kind: 'crystal', ground: '#160a05', figures: '#ff7a2a' } as const;
const [L, R, Y] = [-0.0765, 0.0765, 0];
/** The small scale along the lower edge, its axle just under the big one. */
const low = { y: Y - 0.0165, r: 0.0315, from: 214, to: 326, size: 0.115, out: 0.72, long: 0.84, short: 0.89, edge: 0.98, bold: [0.05, 0.026], needle: needle('#f5f5f0', { long: 0.84, wide: 0.06, tip: 0.04, cap: 0.15, capColour: '#0d0d0e' }) } as const;

const panel = (most: number): Cluster => ({
  size: [0.27, 0.118],
  outline: { kind: 'arch', round: 0.03 },
  plate: '#222325',
  patches: [{ x: 0, y: -0.026, wide: 0.042, high: 0.044, colour: '#0c0d0e', round: 0.002 }, { x: 0, y: 0.0225, wide: 0.036, high: 0.026, colour: '#1a1b1d', round: 0.004 }],
  discs: [disc(L, Y, 0.0495, FACE, RIM), disc(R, Y, 0.0495, FACE, RIM)],
  dials: [
    dial({ shows: 'speed', x: L, y: Y, most, step: 20, fine: 2, ...big, size: 0.1, labels: Array.from({ length: most / 20 }, (_, i) => [(i + 1) * 20, `${(i + 1) * 20}`] as const), prints: [{ text: 'km/h', x: 0, y: 0.0185, high: 0.0034 }] }),
    dial({ shows: 'fuel', x: L, ...low, most: 1, step: 0.5, fine: 4, labels: [[0, '0'], [0.5, '1/2'], [1, '1/1']], bands: [{ from: 0, to: 0.1, colour: HOT, in: 0.84, out: 0.98 }], prints: [{ text: '', sign: 'fuel', x: 0, y: -0.0118, high: 0.0052 }] }),
    dial({ shows: 'revs', x: R, y: Y, most: 7, step: 1, fine: 2, ...big, size: 0.13, bands: [{ from: 6.5, to: 7, colour: HOT, in: 0.84, out: 0.96 }], prints: [{ text: '1/min x 1000', x: 0, y: 0.0185, high: 0.0032 }] }),
    dial({ shows: 'economy', x: R, ...low, most: 30, step: 10, fine: 5, labels: [[5, '5'], [10, '10'], [20, '20'], [30, '30']], scale: [[0, 214], [10, 270], [30, 326]], prints: [{ text: 'l/100km', x: 0, y: -0.0118, high: 0.0028 }] }),
  ],
  lamps: [
    lamp('left', -0.0145, 0.0435, 0.0088), lamp('right', 0.0145, 0.0435, 0.0088), ...row(['brake', 'abs', 'airbag'], -0.0115, 0.0285, 0.0115, 0.0072), ...row(['engine', 'stability', 'belt'], -0.0115, 0.0165, 0.0115, 0.0072),
    lamp('beam', L + 0.022, 0.0065, 0.0066), lamp('lights', L - 0.022, 0.0065, 0.0066), lamp('battery', R + 0.022, 0.0065, 0.0066), lamp('oil', R - 0.022, 0.0065, 0.0066),
  ],
  fields: [
    { shows: 'clock', x: -0.0092, y: -0.0105, wide: 0.0195, high: 0.0088, ...SCREEN, places: 4 }, { shows: 'outside', x: 0.0105, y: -0.0105, wide: 0.0185, high: 0.0088, ...SCREEN, places: 3 },
    { shows: 'odometer', x: 0, y: -0.0212, wide: 0.038, high: 0.0088, ...SCREEN, places: 6 }, { shows: 'trip', x: 0, y: -0.0305, wide: 0.038, high: 0.0088, ...SCREEN, places: 3, tenths: true }, { shows: 'gear', x: 0, y: -0.0408, wide: 0.038, high: 0.0098, ...SCREEN, places: 1 },
  ],
  type: 'narrow',
  night: { figures: '#ff8f3c', needles: '#fff1dc', fields: '#ff7a2a', lit: 'figures' },
  idle: 0.7, thirst: 8.3, tank: 60,
});
export const saloon_2005 = panel(260);
export const sport = panel(280);
