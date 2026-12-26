// Five tubes that overlap, the rev counter in front in the middle: volts, speed, revs, water and fuel, oil pressure.
// Red needles; the speed stands a second time in amber figures.
import type { Cluster } from '../format';
import { dial, disc, needle, row, lamp } from './parts';

const [FACE, RED] = ['#131416', '#f0402a'];
const RIM = { colour: '#4a4c4f', wide: 0.0011 };
const BLADE = needle(RED, { long: 0.93, wide: 0.075, tip: 0.05, cap: 0.13, capColour: '#1e1f21' });
const STUB = needle(RED, { long: 0.92, wide: 0.13, tip: 0.09, cap: 0.22, capColour: '#1e1f21' });
const small = { size: 0.16, out: 0.66, long: 0.84, short: 0.9, bold: [0.045, 0.025] } as const;
const CRYSTAL = { kind: 'crystal', ground: '#160d06', figures: '#ff9226' } as const;

export const gt_track: Cluster = {
  size: [0.35, 0.124],
  outline: { kind: 'tubes', round: 0 },
  plate: '#1a1b1d',
  discs: [disc(-0.134, -0.014, 0.0375, FACE, RIM, 0.012), disc(0.134, -0.014, 0.0375, FACE, RIM, 0.012), disc(-0.078, -0.005, 0.0495, FACE, RIM, 0.009), disc(0.078, -0.005, 0.0495, FACE, RIM, 0.009), disc(0, 0, 0.0585, FACE, RIM)],
  dials: [
    dial({ shows: 'volts', x: -0.138, y: -0.014, r: 0.034, from: 238, to: 122, least: 10, most: 16, step: 2, fine: 2, ...small, out: 0.72, prints: [{ text: '', sign: 'battery', x: 0.002, y: -0.02, high: 0.0055 }], needle: { ...STUB, long: 0.8, wide: 0.1 } }),
    dial({ shows: 'oil', x: 0.138, y: -0.014, r: 0.034, from: -58, to: 58, most: 5, step: 1, fine: 2, ...small, out: 0.72, prints: [{ text: '', sign: 'oil', x: -0.003, y: -0.02, high: 0.0055 }, { text: 'bar', x: -0.003, y: 0.018, high: 0.0024 }], needle: { ...STUB, long: 0.8, wide: 0.1 } }),
    dial({ shows: 'speed', x: -0.08, y: -0.005, r: 0.0475, from: 240, to: 57, most: 350, step: 50, fine: 5, size: 0.115, out: 0.72, long: 0.85, short: 0.91, edge: 0.99, bold: [0.026, 0.018], labels: [0, 50, 100, 150, 200, 250, 300].map((v) => [v, String(v)] as const),
      marks: [{ at: 50, colour: '#ff3b2a', in: 0.94, out: 1, wide: 0.05 }], prints: [{ text: 'km/h', x: 0.004, y: 0.019, high: 0.003 }], needle: BLADE }),
    dial({ shows: 'revs', x: 0, y: 0, r: 0.057, from: 214, to: -28, most: 9, step: 1, fine: 5, half: true, size: 0.13, out: 0.73, long: 0.85, short: 0.92, edge: 0.99, bold: [0.026, 0.015],
      bands: [{ from: 8.2, to: 9, colour: '#ff3b2a', in: 0.9, out: 0.99 }], prints: [{ text: '1/min x1000', x: 0, y: 0.0155, high: 0.0026 }], needle: BLADE }),
    dial({ shows: 'water', x: 0.0885, y: -0.004, r: 0.028, from: 226, to: 130, least: 40, most: 130, step: 45, half: true, fine: 4, ...small, size: 0.13, out: 0.62, labels: [[40, '40'], [85, '80'], [130, '120']], bands: [{ from: 121, to: 130, colour: '#ff3b2a', in: 0.86, out: 0.98 }], needle: { ...STUB, cap: 0, wide: 0.1 } }),
    dial({ shows: 'fuel', x: 0.0885, y: -0.004, r: 0.036, from: -52, to: 52, most: 1, step: 0.5, half: true, fine: 4, ...small, size: 0.1, out: 0.64, labels: [[0, '0'], [0.5, '2/4'], [1, '4/4']], prints: [{ text: '', sign: 'fuel', x: 0.0095, y: -0.011, high: 0.005 }], needle: { ...STUB, long: 0.9, cap: 0.17, wide: 0.08 } }),
  ],
  lamps: [lamp('left', -0.0125, 0.0265, 0.0062), lamp('right', 0.0125, 0.0265, 0.0062), lamp('beam', 0, 0.0265, 0.0062), ...row(['brake', 'abs', 'engine', 'airbag'], -0.0165, -0.0195, 0.011, 0.0062), ...row(['battery', 'oil', 'belt'], -0.085, -0.0415, 0.0095, 0.0055)],
  fields: [
    { shows: 'speed', x: -0.0675, y: -0.0265, wide: 0.0235, high: 0.0105, ...CRYSTAL, places: 3 },
    { shows: 'odometer', x: 0, y: -0.033, wide: 0.036, high: 0.008, ...CRYSTAL, places: 6 },
    { shows: 'trip', x: 0, y: -0.0425, wide: 0.026, high: 0.0075, ...CRYSTAL, places: 3, tenths: true },
    { shows: 'clock', x: 0.0795, y: -0.036, wide: 0.024, high: 0.0085, ...CRYSTAL, places: 4 },
  ],
  type: 'wide',
  night: { figures: '#f4efe2', needles: '#ff4a30', fields: '#ff9226', lit: 'figures' },
  idle: 0.85, thirst: 11, tank: 89,
};
