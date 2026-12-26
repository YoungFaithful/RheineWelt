// The buses: the big speed dial in the middle of a low black desk, revs small at its left with the air of the two brake
// circuits beyond, fuel and water at its right, a long row of lamps below. White needles, green light.
import type { Cluster } from '../format';
import { dial, disc, lamp, needle, row } from './parts';

const [FACE, WHITE, HOT, OK] = ['#141617', '#f4f4ee', '#e0382e', '#2fae5a'];
const RIM = { colour: '#4c5153', wide: 0.0014 };
const small = { size: 0.19, out: 0.62, long: 0.78, short: 0.84, edge: 0.97, bold: [0.055, 0.035], r: 0.0225, from: 225, to: -45, needle: needle(WHITE, { long: 0.86, wide: 0.09, tip: 0.045, cap: 0.22 }) } as const;
const GLASS = { kind: 'crystal', ground: '#94a27c', figures: '#161c12' } as const;
const [FAR, NEAR, UP, DOWN] = [0.128, 0.0785, 0.0315, -0.0195];
const air = (y: number, n: string) => dial({ shows: 'air', x: -FAR, y, ...small, most: 12, step: 4, fine: 4, bands: [{ from: 0, to: 5.5, colour: HOT, in: 0.9, out: 0.97 }, { from: 7, to: 10, colour: OK, in: 0.9, out: 0.97 }], prints: [{ text: `bar ${n}`, x: 0, y: -0.0125, high: 0.0036 }] });

export const bus: Cluster = {
  size: [0.312, 0.128],
  outline: { kind: 'box', round: 0.012 },
  plate: '#1d2021',
  patches: [{ x: 0, y: -0.0535, wide: 0.288, high: 0.0145, colour: '#0c0d0e', round: 0.002 }, { x: -NEAR, y: DOWN, wide: 0.044, high: 0.034, colour: '#0c0d0e', round: 0.002 }, { x: NEAR, y: DOWN, wide: 0.044, high: 0.034, colour: '#0c0d0e', round: 0.002 }],
  discs: [disc(0, 0.0065, 0.049, FACE, RIM), disc(-NEAR, UP, 0.0232, FACE, RIM), disc(-FAR, UP, 0.0232, FACE, RIM), disc(-FAR, DOWN, 0.0232, FACE, RIM), disc(NEAR, UP, 0.0232, FACE, RIM), disc(FAR, UP, 0.0232, FACE, RIM), disc(FAR, DOWN, 0.0232, FACE, RIM)],
  dials: [
    dial({ shows: 'speed', x: 0, y: 0.0065, r: 0.0485, from: 225, to: -45, most: 125, step: 20, fine: 4, size: 0.13, out: 0.7, long: 0.84, short: 0.9, edge: 0.97, bold: [0.028, 0.014], marks: [{ at: 50, colour: HOT, in: 0.84, out: 0.97, wide: 0.034 }], prints: [{ text: 'km/h', x: 0, y: 0.0165, high: 0.0042 }], needle: needle(WHITE, { long: 0.88, tail: 0.18, wide: 0.05, tip: 0.026, cap: 0.13 }) }),
    dial({ shows: 'revs', x: -NEAR, y: UP, ...small, most: 3, step: 1, fine: 4, bands: [{ from: 2.4, to: 3, colour: HOT, in: 0.86, out: 0.97 }, { from: 1, to: 1.7, colour: OK, in: 0.9, out: 0.97 }], prints: [{ text: 'x1000', x: 0, y: -0.0125, high: 0.0032 }] }),
    air(UP, '1'), air(DOWN, '2'),
    dial({ shows: 'fuel', x: NEAR, y: UP, ...small, most: 1, step: 0.5, fine: 2, labels: [[0, '0'], [0.5, '1/2'], [1, '1/1']], bands: [{ from: 0, to: 0.12, colour: HOT, in: 0.86, out: 0.97 }], prints: [{ text: '', sign: 'fuel', x: 0, y: -0.0125, high: 0.006 }] }),
    dial({ shows: 'water', x: FAR, y: UP, ...small, least: 40, most: 120, step: 40, fine: 4, bands: [{ from: 105, to: 120, colour: HOT, in: 0.86, out: 0.97 }], prints: [{ text: '', sign: 'water', x: 0, y: -0.0125, high: 0.006 }] }),
    dial({ shows: 'volts', x: FAR, y: DOWN, ...small, least: 10, most: 16, step: 2, fine: 2, labels: [[10, '20'], [12, '24'], [14, '28'], [16, '32']], prints: [{ text: '', sign: 'battery', x: 0, y: -0.0125, high: 0.006 }] }),
  ],
  lamps: [lamp('left', -0.0395, 0.0555, 0.0095), lamp('right', 0.0395, 0.0555, 0.0095), ...row(['brake', 'pads', 'abs', 'oil', 'battery', 'water', 'engine', 'beam', 'lights', 'fogRear', 'belt', 'fuel'], -0.1265, -0.0535, 0.023, 0.0095)],
  fields: [
    { shows: 'odometer', x: 0, y: -0.024, wide: 0.04, high: 0.0098, ...GLASS, places: 6 }, { shows: 'gear', x: -NEAR, y: DOWN, wide: 0.036, high: 0.021, ...GLASS, places: 1 },
    { shows: 'clock', x: NEAR, y: DOWN + 0.0075, wide: 0.036, high: 0.0125, ...GLASS, places: 4 }, { shows: 'outside', x: NEAR, y: DOWN - 0.0075, wide: 0.036, high: 0.0125, ...GLASS, places: 3 },
  ],
  type: 'grotesque',
  night: { figures: '#9be88a', needles: '#fff4e0', fields: '#8fdc7e', lit: 'figures' },
  idle: 0.6, thirst: 40, tank: 300,
};
