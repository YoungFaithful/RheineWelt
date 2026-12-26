// Six round gauges in a graphite plate: revs and speed, water and fuel high between them, oil warmth and volts low at the
// outer ends. Red needles on grey caps, dots between the marks, red screens; white figures by day, all of it red at night.
import type { Cluster } from '../format';
import { dial, disc, lamp, needle } from './parts';

const [FACE, RED, HOT] = ['#262625', '#f03a26', '#e8402e'];
const RIM = { colour: '#0c0c0c', wide: 0.0012 };
const BLADE = needle(RED, { long: 0.88, wide: 0.062, tip: 0.036, cap: 0.165, capColour: '#4b4b49' });
const STUB = needle(RED, { long: 0.88, wide: 0.1, tip: 0.07, cap: 0.3, capColour: '#4b4b49' });
const big = { size: 0.14, out: 0.72, long: 0.86, short: 0.925, edge: 0.965, bold: [0.032, 0.026] } as const;
const small = { size: 0.205, out: 0.63, long: 0.83, short: 0.93, edge: 1, bold: [0.07, 0.05], from: 137, to: 43, fine: 3, r: 0.0195, needle: STUB } as const;
const SCREEN = { kind: 'crystal', ground: '#1d0605', figures: '#ff4632' } as const;
const [L, R, Y] = [-0.0866, 0.0866, -0.0065];
/** The small gauges: middle of the face; the axle sits lower. */
const [TOP, END, LOW] = [[0.022, 0.0415], [0.1545, -0.039], 0.0082] as const;
const inside = (x: number, sign: Parameters<typeof lamp>[0], u: number, v: number) => lamp(sign, x + u * 0.0525, Y + v * 0.0525, 0.0068);

export const estate: Cluster = {
  size: [0.366, 0.142],
  outline: { kind: 'arch', round: 0.05 },
  plate: '#373736',
  patches: [{ x: 0, y: -0.0085, wide: 0.046, high: 0.037, colour: '#0b0505', round: 0.002 }],
  discs: [
    disc(L, Y, 0.0525, FACE, RIM), disc(R, Y, 0.0525, FACE, RIM),
    ...[TOP, END].flatMap(([x, y]) => [-1, 1].map((side) => disc(side * x, y, 0.0188, FACE, RIM))),
  ],
  dials: [
    dial({
      shows: 'revs', x: L, y: Y, r: 0.0525, from: 221, to: -40, most: 8, step: 1, fine: 5, ...big,
      labels: [1, 2, 3, 4, 5, 6].map((n) => [n, `${n}`] as const),
      marks: [6.8, 7, 7.2, 7.4, 7.6, 7.8, 8].map((at) => ({ at, colour: HOT, in: 0.86, out: 0.97, wide: 0.032 })),
      prints: [{ text: '7', x: 0.0375, y: -0.0045, high: 0.0072, colour: HOT }, { text: '1/min x 1000', x: 0, y: 0.0225, high: 0.003 }], needle: BLADE,
    }),
    dial({ shows: 'speed', x: R, y: Y, r: 0.0525, from: 220, to: -41, most: 260, step: 20, fine: 2, ...big, size: 0.1, out: 0.74, prints: [{ text: 'km/h', x: 0.0205, y: -0.0125, high: 0.0036 }], needle: BLADE }),
    dial({ shows: 'water', x: -TOP[0], y: TOP[1] - LOW, ...small, least: 60, most: 120, step: 30, prints: [{ text: '', sign: 'water', x: -0.0105, y: -0.0012, high: 0.0052 }, { text: '°C', x: 0.0105, y: 0.0008, high: 0.0032 }] }),
    dial({ shows: 'fuel', x: TOP[0], y: TOP[1] - LOW, ...small, most: 1, step: 0.5, fine: 2, labels: [[0.5, '1/2'], [1, '1/1']], marks: [0, 0.06, 0.12].map((at) => ({ at, colour: HOT, in: 0.84, out: 1, wide: 0.06 })), prints: [{ text: 'R', x: -0.0088, y: 0.0068, high: 0.004, colour: HOT }, { text: '', sign: 'fuel', x: -0.0098, y: -0.0012, high: 0.0052 }] }),
    dial({ shows: 'oilTemperature', x: -END[0], y: END[1] - LOW, ...small, least: 60, most: 180, step: 60, marks: [{ at: 180, colour: HOT, in: 0.8, out: 1, wide: 0.08 }], prints: [{ text: '', sign: 'oil', x: -0.0103, y: -0.0012, high: 0.0052 }, { text: '°C', x: 0.0105, y: 0.0008, high: 0.0032 }] }),
    dial({ shows: 'volts', x: END[0], y: END[1] - LOW, ...small, least: 8, most: 16, step: 4, marks: [8, 16].map((at) => ({ at, colour: HOT, in: 0.8, out: 1, wide: 0.08 })), prints: [{ text: '', sign: 'battery', x: -0.0103, y: -0.0012, high: 0.0046 }, { text: 'Volt', x: 0.0102, y: 0.0006, high: 0.0031 }] }),
  ],
  lamps: [
    lamp('left', -0.0506, 0.0455, 0.0092), lamp('right', 0.0506, 0.0455, 0.0092),
    inside(R, 'engine', -0.42, -0.05), inside(R, 'abs', -0.34, 0.2), inside(R, 'oil', -0.13, 0.36), inside(R, 'brake', 0.13, 0.36), inside(R, 'battery', 0.34, 0.2),
    inside(L, 'stability', -0.42, 0.02), inside(L, 'airbag', -0.3, 0.25), inside(L, 'belt', 0.3, 0.25), inside(L, 'beam', 0.42, 0.02),
  ],
  fields: [
    { shows: 'clock', x: L, y: Y - 0.0335, wide: 0.034, high: 0.0125, ...SCREEN, places: 4 },
    { shows: 'odometer', x: R, y: Y - 0.0295, wide: 0.034, high: 0.0076, ...SCREEN, places: 6 },
    { shows: 'trip', x: R, y: Y - 0.0373, wide: 0.034, high: 0.0076, ...SCREEN, places: 3, tenths: true },
    { shows: 'outside', x: 0, y: -0.0085, wide: 0.038, high: 0.0115, ...SCREEN, places: 3 },
  ],
  type: 'grotesque',
  night: { figures: '#ff4a34', needles: '#ff5a3c', fields: '#ff4632', lit: 'figures' },
  idle: 0.8, thirst: 8.2, tank: 62,
};
