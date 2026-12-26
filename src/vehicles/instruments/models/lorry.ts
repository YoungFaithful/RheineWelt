// The lorry and the tipper: revs left, speed right on the recorder's face, both in bright rings, a dark screen between them
// and four small gauges below: fuel and water, the air of the two brake circuits. Broad red needles, light figures.
import type { Cluster } from '../format';
import { dial, disc, lamp, needle, row } from './parts';

const [FACE, RED, HOT] = ['#1a1d1d', '#e23a30', '#e0382e'];
const RIM = { colour: '#d6d9da', wide: 0.0014, shiny: true };
const big = { long: 0.84, short: 0.88, edge: 0.97, bold: [0.03, 0.018], r: 0.046, needle: needle(RED, { long: 0.88, wide: 0.055, tip: 0.035, cap: 0.15, capColour: '#0f1011' }) } as const;
const small = { size: 0.2, out: 0.6, long: 0.76, short: 0.82, edge: 0.96, bold: [0.06, 0.04], r: 0.0178, from: 150, to: 40, needle: needle(RED, { long: 0.8, wide: 0.12, tip: 0.09, cap: 0.27, capColour: '#0f1011' }) } as const;
const GLASS = { kind: 'crystal', ground: '#0a0c0c', figures: '#e4e9e2' } as const;
const [L, R, Y, LOW] = [-0.097, 0.097, 0.0225, -0.0415];
const four = [L - 0.0295, L + 0.0295, R - 0.0295, R + 0.0295] as const;
const air = (x: number, n: string) => dial({ shows: 'air', x, y: LOW - 0.0055, ...small, most: 12, step: 6, fine: 3, bands: [{ from: 0, to: 5, colour: HOT, in: 0.84, out: 0.96 }], prints: [{ text: '', sign: 'brake', x: 0.0088, y: 0, high: 0.0056 }, { text: n, x: 0, y: -0.0082, high: 0.0032 }] });

export const lorry: Cluster = {
  size: [0.302, 0.145],
  outline: { kind: 'box', round: 0.024 },
  plate: '#212425',
  patches: [{ x: 0, y: 0.026, wide: 0.078, high: 0.066, colour: '#0a0c0c', round: 0.003 }, { x: 0, y: -0.038, wide: 0.078, high: 0.044, colour: '#121414', round: 0.003 }],
  discs: [disc(L, Y, 0.0462, FACE, RIM), disc(R, Y, 0.0462, FACE, RIM), ...four.map((x) => disc(x, LOW, 0.018, FACE, { ...RIM, wide: 0.0011 }))],
  dials: [
    dial({ shows: 'revs', x: L, y: Y, from: 222, to: -45, most: 3.5, step: 0.5, fine: 5, ...big, size: 0.125, out: 0.68, labels: [5, 10, 15, 20, 25, 30].map((n) => [n / 10, `${n}`] as const), bands: [{ from: 2.6, to: 3.5, colour: HOT, in: 0.93, out: 0.97 }], prints: [{ text: '1/min', x: -0.0265, y: -0.0125, high: 0.0024 }, { text: 'x100', x: -0.0265, y: -0.0158, high: 0.0024 }] }),
    dial({ shows: 'speed', x: R, y: Y, from: 215, to: -35, most: 125, step: 20, fine: 4, ...big, size: 0.12, out: 0.69, prints: [{ text: 'km/h', x: 0, y: 0.0145, high: 0.0034 }] }),
    dial({ shows: 'fuel', x: four[0], y: LOW - 0.0055, ...small, most: 1, step: 0.5, labels: [[0, '0'], [0.5, '1/2'], [1, '1/1']], bands: [{ from: 0, to: 0.12, colour: HOT, in: 0.84, out: 0.96 }], prints: [{ text: '', sign: 'fuel', x: 0.0088, y: 0, high: 0.0056 }] }),
    dial({ shows: 'water', x: four[1], y: LOW - 0.0055, ...small, least: 40, most: 120, step: 40, bands: [{ from: 105, to: 120, colour: HOT, in: 0.84, out: 0.96 }], prints: [{ text: '', sign: 'water', x: 0.0088, y: 0, high: 0.0056 }] }),
    air(four[2], '1'), air(four[3], '2'),
  ],
  lamps: [
    lamp('left', -0.0265, 0.0525, 0.0095), lamp('right', 0.0265, 0.0525, 0.0095), lamp('beam', 0, 0.0525, 0.009),
    ...row(['brake', 'oil', 'battery', 'engine'], -0.0265, -0.0265, 0.0177, 0.0092), ...row(['water', 'abs', 'belt', 'lights'], -0.0265, -0.0385, 0.0177, 0.0092), ...row(['pads', 'fuel', 'glow', 'fogRear'], -0.0265, -0.0505, 0.0177, 0.0092),
  ],
  fields: [
    { shows: 'gear', x: 0, y: 0.0315, wide: 0.05, high: 0.0185, ...GLASS, places: 1 }, { shows: 'clock', x: -0.018, y: 0.0085, wide: 0.032, high: 0.0098, ...GLASS, places: 4 }, { shows: 'outside', x: 0.018, y: 0.0085, wide: 0.032, high: 0.0098, ...GLASS, places: 3 },
    { shows: 'trip', x: L, y: Y - 0.0245, wide: 0.033, high: 0.0098, ...GLASS, places: 3, tenths: true }, { shows: 'odometer', x: R, y: Y - 0.0205, wide: 0.042, high: 0.0098, ...GLASS, places: 6 },
  ],
  type: 'grotesque',
  night: { figures: '#dfe8dc', needles: '#ff4034', fields: '#dfe8dc', lit: 'figures' },
  idle: 0.6, thirst: 24, tank: 150,
};
