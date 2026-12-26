// Cream faces with black figures in a dark plate: the big speed dial in the middle has a round violet screen in its heart,
// so that its needle only runs around it; a clock on the left, revs on the right, and at both outer ends a bar for fuel and
// for water. Red needles; the faces are lit at night.
import type { Cluster } from '../format';
import { dial, disc, lamp, needle, row } from './parts';

const [FACE, INK, HOT] = ['#e4ddcf', '#1b1a19', '#d8321f'];
const RIM = { colour: '#c9c5bd', wide: 0.0016, shiny: true };
const VIOLET = { kind: 'crystal', ground: '#4b3a86', figures: '#f3f0ff' } as const;
const ring = { figures: INK, ticks: INK } as const;
const outer = (from: number): ReturnType<typeof needle> => needle(HOT, { tail: -from, long: 0.96, wide: 0.055, tip: 0.012, cap: 0 });
/** An upright bar: a scale with its axle far off, of which one sees only the end. */
const bar = (side: 1 | -1) => ({ x: side * 0.1495 - side * 0.16, y: 0.012, r: 0.16, from: side > 0 ? -7.4 : 187.4, to: side > 0 ? 7.4 : 172.6, size: 0.0205, out: side > 0 ? 1.055 : 0.94, long: 1.004, short: 1.008, edge: 1.02, bold: [0.0032, 0.0022] as const, needle: needle('#f1a03a', { tail: -0.968, long: 0.996, wide: 0.032, tip: 0.001, cap: 0 }) });
const [S, SY] = [0.0525, -0.002];

export const saloon_v8: Cluster = {
  size: [0.352, 0.134],
  outline: { kind: 'arch', round: 0.05 },
  plate: '#1d1c1c',
  patches: [{ x: -0.1523, y: 0.012, wide: 0.0055, high: 0.046, colour: '#0a0a0b', round: 0.0025 }, { x: 0.1472, y: 0.012, wide: 0.0055, high: 0.046, colour: '#0a0a0b', round: 0.0025 }],
  discs: [disc(-0.0935, -0.012, 0.0365, FACE, RIM), disc(0.0935, -0.012, 0.0365, FACE, RIM), disc(-0.0935, -0.012, 0.0195, '#1b1a1a'), disc(0, SY, S, FACE, RIM), disc(0, SY, 0.0305, VIOLET.ground, { colour: '#8f8a80', wide: 0.0007 })],
  dials: [
    dial({ shows: 'speed', x: 0, y: SY, r: S, from: 220, to: -36, most: 320, step: 20, fine: 4, ...ring, size: 0.088, out: 0.755, long: 0.88, short: 0.92, edge: 0.98, bold: [0.018, 0.008], prints: [{ text: 'km/h', x: -0.0215, y: -0.0375, high: 0.0032 }], needle: outer(0.6) }),
    dial({ shows: 'clock', x: -0.0935, y: -0.012, r: 0.0365, from: 90, to: -270, most: 12, step: 1, fine: 5, labels: [], ...ring, size: 0.1, out: 0.7, long: 0.82, short: 0.9, edge: 0.97, bold: [0.03, 0.01], needle: needle(HOT, { tail: -0.4, long: 0.74, wide: 0.075, tip: 0.02, cap: 0 }), minute: needle(HOT, { tail: -0.4, long: 0.94, wide: 0.06, tip: 0.015, cap: 0 }) }),
    dial({ shows: 'revs', x: 0.0935, y: -0.012, r: 0.0365, from: 220, to: -30, most: 7, step: 1, fine: 5, labels: [1, 2, 3, 4, 5, 6, 7].map((n) => [n, `${n}0`] as const), ...ring, size: 0.125, out: 0.7, long: 0.85, short: 0.9, edge: 0.97, bold: [0.025, 0.01], bands: [{ from: 6.2, to: 7, colour: HOT, in: 0.93, out: 0.97 }], prints: [{ text: 'x 100 1/min', x: 0.0085, y: -0.0215, high: 0.0027 }], needle: needle(HOT, { long: 0.9, wide: 0.06, tip: 0.025, cap: 0.17, capColour: '#1b1a1a' }) }),
    dial({ shows: 'fuel', ...bar(-1), most: 1, step: 0.5, fine: 2, labels: [[0, 'R'], [0.5, '1/2'], [1, '1/1']], out: 1.058, prints: [{ text: '', sign: 'fuel', x: -0.1605, y: -0.0305, high: 0.0062 }] }),
    dial({ shows: 'water', ...bar(1), least: 40, most: 120, step: 40, fine: 2, prints: [{ text: '°C', x: 0.167, y: 0.0275, high: 0.003 }, { text: '', sign: 'water', x: 0.1595, y: -0.0305, high: 0.0062 }] }),
  ],
  lamps: [
    lamp('left', -0.0625, 0.0405, 0.0092), lamp('right', 0.0625, 0.0405, 0.0092), ...row(['brake', 'abs', 'airbag'], -0.0145, -0.0608, 0.0145, 0.0068),
    lamp('stability', 0.0935, -0.0305, 0.007), lamp('beam', -0.0585, -0.0525, 0.0076), lamp('lights', -0.0465, -0.0575, 0.0072), lamp('engine', 0.0465, -0.0575, 0.0072), lamp('belt', 0.0585, -0.0525, 0.0076), lamp('fuel', -0.1475, -0.047, 0.0072), lamp('battery', 0.1475, -0.047, 0.0072), lamp('oil', 0.134, -0.052, 0.0072),
  ],
  fields: [
    { shows: 'speed', x: 0, y: 0.0062, wide: 0.032, high: 0.0135, ...VIOLET, places: 3 }, { shows: 'trip', x: 0, y: -0.0165, wide: 0.032, high: 0.0082, ...VIOLET, places: 3, tenths: true },
    { shows: 'odometer', x: 0, y: SY - 0.0415, wide: 0.028, high: 0.0072, ...VIOLET, places: 6 }, { shows: 'gear', x: 0.0935, y: -0.0415, wide: 0.0105, high: 0.0088, ...VIOLET, places: 1 },
  ],
  type: 'wide',
  night: { figures: '#efe6d2', needles: '#e8321f', fields: '#f3f0ff', lit: 'face' },
  idle: 0.65, thirst: 12.9, tank: 80,
};
