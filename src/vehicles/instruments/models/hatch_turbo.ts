// Two wide dials in thin bright rings with large air between, a tall screen between them and two small gauges under it.
// Uneven speed scale, small numbers for the odd tens; red needles, blue light at night.
import type { Cluster } from '../format';
import { dial, disc, lamp, needle, row } from './parts';

const [FACE, RED, HOT] = ['#0f1012', '#f0342c', '#e8352c'];
const RIM = { colour: '#d4d7da', wide: 0.0011, shiny: true };
const BLADE = needle(RED, { long: 0.93, wide: 0.05, tip: 0.026, cap: 0.13, capColour: '#1c1d20' });
const STUB = needle(RED, { long: 0.95, wide: 0.075, tip: 0.05, cap: 0.24, capColour: '#1c1d20' });
const big = { long: 0.89, short: 0.93, edge: 0.98, bold: [0.026, 0.01], r: 0.0505, needle: BLADE } as const;
const small = { size: 0.17, out: 0.66, long: 0.8, short: 0.84, edge: 0.98, bold: [0.05, 0.03], r: 0.0205, from: 138, to: 42, fine: 6, half: true, needle: STUB } as const;
const SCREEN = { kind: 'crystal', ground: '#14080a', figures: '#ff4238' } as const;
const [L, R, Y] = [-0.09, 0.09, 0.0015];
const over = (at: number, signs: Parameters<typeof row>[0]) => row(signs, at - ((signs.length - 1) * 0.0125) / 2, Y - 0.0185, 0.0125, 0.0068);

export const hatch_turbo: Cluster = {
  size: [0.318, 0.13],
  outline: { kind: 'arch', round: 0.044 },
  plate: '#151618',
  patches: [{ x: 0, y: 0.0265, wide: 0.055, high: 0.05, colour: '#0a0a0c', round: 0.002 }],
  discs: [disc(L, Y, 0.0505, FACE, RIM), disc(R, Y, 0.0505, FACE, RIM), disc(-0.0205, -0.0305, 0.0188, FACE, { colour: '#08090a', wide: 0.0008 }), disc(0.0205, -0.0305, 0.0188, FACE, { colour: '#08090a', wide: 0.0008 })],
  dials: [
    dial({ shows: 'revs', x: L, y: Y, from: 226, to: -45, most: 8, step: 1, fine: 10, ...big, size: 0.12, out: 0.75, labels: Array.from({ length: 9 }, (_, i) => [i, i ? `${i}0` : '0'] as const), bands: [{ from: 6.5, to: 8, colour: HOT, in: 0.93, out: 0.98 }], prints: [{ text: '1/min x 100', x: 0, y: -0.0385, high: 0.0029 }] }),
    dial({ shows: 'speed', x: R, y: Y, from: 227, to: -45, most: 280, step: 20, fine: 4, scale: [[0, 227], [100, 95], [280, -45]], ...big, size: 0.105, out: 0.76, labels: [0, 20, 40, 60, 80, 100, 140, 180, 220, 260].map((v) => [v, `${v}`] as const), minor: { at: [10, 30, 50, 70, 120, 160, 200, 240, 280], size: 0.068, out: 0.775 }, prints: [{ text: 'km/h', x: 0, y: -0.0385, high: 0.0029 }] }),
    dial({ shows: 'water', x: -0.0205, y: -0.0385, ...small, least: 50, most: 130, step: 40, bands: [{ from: 122, to: 130, colour: HOT, in: 0.82, out: 0.98 }], prints: [{ text: '', sign: 'water', x: -0.0095, y: -0.0022, high: 0.005 }, { text: '°C', x: 0.0095, y: -0.0022, high: 0.0029 }] }),
    dial({ shows: 'fuel', x: 0.0205, y: -0.0385, ...small, most: 1, step: 0.5, labels: [[0, '0'], [0.5, '1/2'], [1, '1/1']], bands: [{ from: 0, to: 0.1, colour: HOT, in: 0.82, out: 0.98 }], prints: [{ text: '', sign: 'fuel', x: -0.0095, y: -0.0022, high: 0.0052 }] }),
  ],
  lamps: [lamp('left', -0.0355, 0.0395, 0.0088), lamp('right', 0.0355, 0.0395, 0.0088), ...over(L, ['engine', 'stability', 'airbag', 'beam']), ...over(R, ['brake', 'abs', 'battery', 'oil']), lamp('belt', -0.0195, 0.0068, 0.0066), lamp('lights', 0.0195, 0.0068, 0.0066)],
  fields: [
    { shows: 'outside', x: 0, y: 0.0425, wide: 0.05, high: 0.0112, ...SCREEN, places: 3 }, { shows: 'gear', x: 0, y: 0.0282, wide: 0.05, high: 0.0145, ...SCREEN, places: 1 },
    { shows: 'odometer', x: -0.0105, y: 0.0162, wide: 0.029, high: 0.0072, ...SCREEN, places: 6 }, { shows: 'trip', x: 0.0165, y: 0.0162, wide: 0.0195, high: 0.0072, ...SCREEN, places: 3, tenths: true }, { shows: 'clock', x: 0, y: 0.0068, wide: 0.026, high: 0.0082, ...SCREEN, places: 4 },
  ],
  type: 'narrow',
  night: { figures: '#5596ff', needles: '#ff3a2c', fields: '#ff4238', lit: 'figures' },
  idle: 0.75, thirst: 8.0, tank: 55,
};
