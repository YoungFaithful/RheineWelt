// Five tubes in broad bright rims. In the middle, behind the others, a screen over water and fuel; at its sides revs and
// speed, right outside the oil's warmth and the turbo's pressure. The speed counts in thirties, with red marks at 30 and 50.
import type { Cluster } from '../format';
import { dial, disc, lamp, needle, row } from './parts';

const [FACE, RED] = ['#141518', '#e0352a'];
const RIM = { colour: '#e4e6e8', wide: 0.0032, shiny: true };
const BLADE = needle(RED, { long: 0.93, wide: 0.05, tip: 0.028, cap: 0.14, capColour: '#a9acae' });
const STUB = needle(RED, { long: 0.93, wide: 0.075, tip: 0.045, cap: 0.17, capColour: '#a9acae' });
const small = { size: 0.105, out: 0.72, long: 0.82, short: 0.9, bold: [0.036, 0.022] } as const;
const SCREEN = { kind: 'crystal', ground: '#101215', figures: '#eef0f2' } as const;

export const suv_turbo: Cluster = {
  size: [0.392, 0.142],
  outline: { kind: 'tubes', round: 0 },
  plate: '#0f1012',
  discs: [disc(-0.155, -0.0275, 0.0365, FACE, RIM, 0.014), disc(0.155, -0.0275, 0.0365, FACE, RIM, 0.014), disc(0, 0.0055, 0.061, '#1c1d20', RIM, 0.016), disc(-0.0905, -0.0075, 0.053, FACE, RIM), disc(0.0905, -0.0075, 0.053, FACE, RIM)],
  dials: [
    dial({ shows: 'oilTemperature', x: -0.1635, y: -0.0405, r: 0.036, from: 138, to: 74, least: 30, most: 150, step: 60, half: true, fine: 4, ...small, prints: [{ text: '°C', x: 0.0085, y: 0.003, high: 0.0028 }, { text: '', sign: 'oil', x: -0.0105, y: 0.003, high: 0.0052 }], needle: STUB }),
    dial({ shows: 'boost', x: 0.1635, y: -0.0405, r: 0.036, from: 106, to: 42, most: 1.2, step: 0.4, fine: 2, ...small, labels: [[0, '0'], [0.4, '0,4'], [0.8, '0,8'], [1.2, '1,2']], prints: [{ text: 'bar', x: 0.0095, y: 0.002, high: 0.0028 }], needle: STUB }),
    dial({ shows: 'revs', x: -0.0905, y: -0.0075, r: 0.0515, from: 231, to: -51, most: 8, step: 1, fine: 5, size: 0.108, out: 0.73, long: 0.84, short: 0.9, edge: 0.98, bold: [0.026, 0.016],
      bands: [{ from: 6.2, to: 8, colour: '#d8321f', in: 0.94, out: 0.98 }], prints: [{ text: '1/min', x: 0, y: 0.0215, high: 0.0025 }, { text: 'x1000', x: 0, y: 0.0172, high: 0.0025 }], needle: BLADE }),
    dial({ shows: 'speed', x: 0.0905, y: -0.0075, r: 0.0515, from: 220, to: -40, most: 300, step: 30, fine: 3, size: 0.1, out: 0.7, long: 0.86, short: 0.91, edge: 0.98, bold: [0.026, 0.018],
      marks: [30, 50].map((at) => ({ at, colour: '#ff3b2a', in: 0.86, out: 0.98, wide: 0.034 })), prints: [{ text: 'km/h', x: 0, y: 0.019, high: 0.0027 }], needle: BLADE }),
    dial({ shows: 'water', x: -0.0185, y: -0.044, r: 0.0215, from: 148, to: 40, least: 40, most: 120, step: 40, fine: 2, size: 0.135, out: 0.67, long: 0.82, short: 0.9, bold: [0.05, 0.03], bands: [{ from: 113, to: 120, colour: '#ff3b2a', in: 0.82, out: 0.98 }], prints: [{ text: '', sign: 'water', x: 0.0105, y: -0.0015, high: 0.0052 }], needle: { ...STUB, cap: 0.2 } }),
    dial({ shows: 'fuel', x: 0.0185, y: -0.044, r: 0.0215, from: 140, to: 32, most: 1, step: 0.5, half: true, fine: 4, size: 0.135, out: 0.67, long: 0.82, short: 0.9, bold: [0.05, 0.03], labels: [[0, '0'], [0.5, '2/4'], [1, '4/4']], prints: [{ text: '', sign: 'fuel', x: -0.0105, y: -0.0015, high: 0.0052 }], needle: { ...STUB, cap: 0.2 } }),
  ],
  lamps: [lamp('left', -0.034, 0.0365, 0.0075), lamp('right', 0.034, 0.0365, 0.0075), ...row(['engine', 'abs', 'airbag'], -0.1015, -0.0315, 0.011, 0.0062), ...row(['battery', 'oil'], -0.096, -0.0425, 0.011, 0.0062), ...row(['beam', 'brake', 'belt'], 0.0795, -0.0265, 0.011, 0.0062)],
  fields: [
    { shows: 'speed', x: 0, y: 0.031, wide: 0.044, high: 0.0215, ...SCREEN, places: 3 },
    { shows: 'clock', x: -0.0125, y: 0.0145, wide: 0.019, high: 0.0075, ...SCREEN, places: 4 },
    { shows: 'outside', x: 0.0125, y: 0.0145, wide: 0.019, high: 0.0075, ...SCREEN, places: 3 },
    { shows: 'gear', x: 0, y: 0.0025, wide: 0.044, high: 0.0125, ...SCREEN, places: 1 },
    { shows: 'odometer', x: 0.0905, y: -0.0385, wide: 0.036, high: 0.0085, ...SCREEN, places: 6 },
    { shows: 'trip', x: 0.0905, y: -0.0475, wide: 0.026, high: 0.0075, ...SCREEN, places: 3, tenths: true },
  ],
  type: 'wide',
  night: { figures: '#f2f4f6', needles: '#ff3c2c', fields: '#eef0f2', lit: 'figures' },
  idle: 0.7, thirst: 14.5, tank: 100,
};
