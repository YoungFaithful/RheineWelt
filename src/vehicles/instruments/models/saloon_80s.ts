// Two large dials between two small ones on a grey plate, a strip of lamps below. The needle of the fuel use lies in the
// foot of the rev counter. White figures, amber light at night.
import type { Cluster } from '../format';
import { dial, disc, lamp, needle, row } from './parts';

const [FACE, WHITE] = ['#141517', '#f0efe8'];
const THIN = needle('#f2ede0', { long: 0.86, wide: 0.034, tip: 0.026, cap: 0.13, capColour: '#1b1c1e' });
const SMALL = needle('#f2ede0', { long: 0.92, wide: 0.06, tip: 0.05, cap: 0.2, capColour: '#1b1c1e' });
const [SPEED, REVS] = [-0.064, 0.05];

export const saloon_80s: Cluster = {
  size: [0.352, 0.136],
  outline: { kind: 'arch', round: 0.052 },
  plate: '#3a3b3e',
  patches: [{ x: 0, y: -0.054, wide: 0.326, high: 0.015, colour: '#1a1b1d', round: 0.002 }, ...[0, 1, 2, 3, 4].map((i) => ({ x: -0.0128 + i * 0.0064, y: -0.054, wide: 0.0052, high: 0.004, colour: i > 2 ? '#3a3216' : '#173626' }))],
  discs: [disc(-0.1455, -0.012, 0.0262, FACE), disc(SPEED, 0.011, 0.054, FACE), disc(REVS, 0.011, 0.054, FACE), disc(0.1318, -0.012, 0.0262, FACE)],
  dials: [
    dial({ shows: 'fuel', x: -0.1455, y: -0.022, r: 0.029, from: 150, to: 30, most: 1, step: 0.5, half: true, fine: 4, size: 0.19, out: 0.66, long: 0.8, short: 0.88, edge: 0.98, bold: [0.05, 0.03], labels: [[0, '0'], [0.5, '30'], [1, '60']],
      bands: [{ from: 0, to: 0.13, colour: '#d8321f', in: 0.86, out: 0.98 }], prints: [{ text: '', sign: 'fuel', x: 0, y: 0.0095, high: 0.0062 }], needle: SMALL }),
    dial({ shows: 'speed', x: SPEED, y: 0.011, r: 0.054, from: 236, to: -44, most: 240, step: 20, fine: 2, size: 0.13, out: 0.72, long: 0.86, short: 0.92, labels: [20, 40, 60, 80, 100, 120, 140, 160, 180, 200, 220, 240].map((v) => [v, String(v)] as const),
      prints: [{ text: 'km', x: 0, y: 0.026, high: 0.0024 }, { text: 'km/h', x: 0, y: -0.027, high: 0.0036 }], needle: THIN }),
    dial({ shows: 'revs', x: REVS, y: 0.011, r: 0.054, from: 212, to: -30, most: 7, step: 1, fine: 2, size: 0.13, out: 0.72, long: 0.86, short: 0.92,
      bands: [{ from: 6.4, to: 7, colour: '#d8321f', in: 0.9, out: 0.98 }], prints: [{ text: '1/min', x: 0, y: 0.022, high: 0.003 }, { text: 'x1000', x: 0, y: 0.017, high: 0.003 }], needle: THIN }),
    // blocks that grow with the thirst
    dial({ shows: 'economy', x: REVS, y: 0.011, r: 0.054, from: 238, to: 312, most: 30, step: 10, fine: 1, size: 0.075, out: 0.8, long: 0.9, short: 0.92, bold: [0.014, 0.01], labels: [[0, '0'], [10, '10'], [20, '20'], [30, '30']],
      bands: [[4, 0.4], [7, 0.8], [10, 1.2], [13, 1.7], [17, 2.4], [21.5, 3.2], [26.5, 4]].map(([v, w]) => ({ from: v! - w! / 2, to: v! + w! / 2, in: 0.88, out: 0.97 })), prints: [{ text: 'l/100km', x: 0, y: -0.0335, high: 0.0022 }],
      needle: { ...THIN, long: 0.84, cap: 0 } }),
    dial({ shows: 'water', x: 0.1318, y: -0.022, r: 0.029, from: 150, to: 30, least: 40, most: 130, step: 45, half: true, fine: 4, size: 0.19, out: 0.66, long: 0.8, short: 0.88, edge: 0.98, bold: [0.05, 0.03], labels: [],
      bands: [{ from: 40, to: 52, colour: '#2f7fd8', in: 0.8, out: 0.98 }, { from: 118, to: 130, colour: '#d8321f', in: 0.8, out: 0.98 }], prints: [{ text: '', sign: 'water', x: 0, y: 0.0115, high: 0.0078 }], needle: SMALL }),
  ],
  lamps: [lamp('left', -0.124, 0.034), lamp('beam', -0.007, 0.054), lamp('right', 0.112, 0.034), ...row(['fogRear', 'abs'], -0.142, -0.054, 0.018), ...row(['brake', 'pads', 'battery', 'oil'], 0.05, -0.054, 0.024)],
  fields: [
    { shows: 'odometer', x: SPEED, y: 0.0305 - 0.0105, wide: 0.03, high: 0.0052, kind: 'drums', ground: '#17181a', figures: WHITE, places: 6 },
    { shows: 'trip', x: SPEED + 0.004, y: -0.0045, wide: 0.02, high: 0.0052, kind: 'drums', ground: '#17181a', figures: WHITE, places: 3, tenths: true, last: { ground: '#e8d9a8', figures: '#1a1a1a' } },
  ],
  type: 'narrow',
  night: { figures: '#ff9a3c', needles: '#ffb060', fields: '#ff9a3c', lit: 'figures' },
  idle: 0.75, thirst: 8.4, tank: 60,
};
