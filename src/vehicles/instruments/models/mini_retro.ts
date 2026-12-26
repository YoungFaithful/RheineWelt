// Two round tubes in broad polished rings on the steering column: revs left, speed right. Silver faces with black figures
// that lie along the scale, orange needles on a silver knob, warning lamps in small dark holes around it, a wide dark
// window below. Amber light.
import type { Cluster, Sign } from '../format';
import { dial, disc, lamp, needle } from './parts';

const [FACE, INK, HOT] = ['#ccd0d2', '#191a1c', '#c4242a'];
const RIM = { colour: '#e3e6e8', wide: 0.0058, shiny: true };
const BLADE = needle('#f0521c', { long: 0.8, wide: 0.055, tip: 0.02, tail: 0.2, cap: 0.17, capColour: '#dfe2e4' });
const face = { figures: INK, ticks: INK, size: 0.125, out: 0.645, long: 0.76, short: 0.82, edge: 0.97, bold: [0.026, 0.014], turned: true, r: 0.049, needle: BLADE } as const;
const WINDOW = { kind: 'crystal', ground: '#17120d', figures: '#ff9a3a' } as const;
const [L, R] = [-0.0585, 0.0585];
const HOLES = [168, 136.8, 105.6, 74.4, 43.2, 12];
/** Around the axle, in holes of their own. */
const holes = (x: number): { x: number; y: number }[] => HOLES.map((a) => ({ x: x + Math.cos((a * Math.PI) / 180) * 0.0195, y: Math.sin((a * Math.PI) / 180) * 0.0195 }));
const lit = (x: number, signs: readonly Sign[]) => holes(x).map((p, i) => lamp(signs[i]!, p.x, p.y, 0.0062));

export const mini_retro: Cluster = {
  size: [0.232, 0.1125],
  outline: { kind: 'tubes', round: 0 },
  plate: '#1b1c1e',
  discs: [disc(L, 0, 0.0498, FACE, RIM), disc(R, 0, 0.0498, FACE, RIM), ...[L, R].flatMap((x) => holes(x).map((p) => disc(p.x, p.y, 0.0044, '#1c1d1f')))],
  dials: [
    dial({ shows: 'revs', x: L, y: 0, from: 205, to: -25, most: 8, step: 1, fine: 1, ...face, size: 0.15, marks: [6.75, 7, 7.25, 7.5, 7.75, 8].map((at) => ({ at, colour: HOT, in: at % 1 ? 0.82 : 0.76, out: 0.97, wide: at % 1 ? 0.014 : 0.03 })), prints: [{ text: 'x1000', x: -0.0285, y: -0.0228, high: 0.0036 }, { text: '1/min', x: -0.0262, y: -0.0278, high: 0.0036 }] }),
    dial({ shows: 'speed', x: R, y: 0, from: 205, to: -25, most: 240, step: 20, fine: 2, ...face, size: 0.088, out: 0.67, prints: [{ text: 'km/h', x: -0.0275, y: -0.0252, high: 0.0036 }] }),
  ],
  lamps: [...lit(L, ['left', 'oil', 'battery', 'brake', 'abs', 'engine']), ...lit(R, ['airbag', 'belt', 'stability', 'beam', 'fogRear', 'right'])],
  fields: [
    { shows: 'odometer', x: L, y: -0.0342, wide: 0.036, high: 0.0098, ...WINDOW, places: 6 }, { shows: 'clock', x: L, y: -0.0168, wide: 0.018, high: 0.0088, ...WINDOW, places: 4 },
    { shows: 'trip', x: R, y: -0.0342, wide: 0.036, high: 0.0098, ...WINDOW, places: 3, tenths: true }, { shows: 'outside', x: R, y: -0.0168, wide: 0.018, high: 0.0088, ...WINDOW, places: 3 },
  ],
  type: 'narrow',
  night: { figures: '#ff9d3e', needles: '#ff5a20', fields: '#ff9a3a', lit: 'figures' },
  idle: 0.8, thirst: 8.4, tank: 50,
};
