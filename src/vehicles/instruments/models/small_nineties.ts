// A small car of the nineties: revs left, speed right with its kilometres on drums, fuel and water small at the outer
// ends. White arrow needles, plain white marks, pale green light.
import type { Cluster } from '../format';
import { dial, disc, needle, lamp, row } from './parts';

const [FACE, HOT] = ['#17191c', '#e23a30'];
const BLADE = needle('#eef0ee', { long: 0.86, wide: 0.075, tip: 0.02, tail: 0.14, cap: 0.075, capColour: '#dfe2e0' });
const big = { size: 0.115, out: 0.72, long: 0.86, short: 0.9, edge: 0.97, bold: [0.03, 0.016], r: 0.043, needle: BLADE } as const;
const small = { size: 0.15, out: 0.72, long: 0.84, short: 0.9, edge: 1, bold: [0.045, 0.028], r: 0.0265, needle: needle('#eef0ee', { long: 0.92, wide: 0.1, tip: 0.03, cap: 0.1, capColour: '#dfe2e0' }) } as const;
const DRUM = { kind: 'drums', ground: '#101113', figures: '#f0f0ec' } as const;
const [L, R, Y] = [-0.0465, 0.0465, 0.005];

export const small_nineties: Cluster = {
  size: [0.286, 0.114],
  outline: { kind: 'arch', round: 0.046 },
  plate: '#24272b',
  patches: [{ x: 0, y: -0.0478, wide: 0.13, high: 0.0125, colour: '#0f1012', round: 0.002 }],
  discs: [disc(-0.1115, -0.0155, 0.0262, FACE), disc(0.1115, -0.0155, 0.0262, FACE), disc(L, Y, 0.0445, FACE), disc(R, Y, 0.0445, FACE)],
  dials: [
    dial({ shows: 'revs', x: L, y: Y, from: 222, to: -42, most: 7, step: 1, fine: 4, ...big, size: 0.135, bands: [{ from: 6.2, to: 7, colour: HOT, in: 0.8, out: 0.97 }], prints: [{ text: '1/min', x: 0, y: -0.0125, high: 0.0032 }, { text: 'x 1000', x: 0, y: -0.0175, high: 0.0032 }] }),
    dial({ shows: 'speed', x: R, y: Y, from: 222, to: -42, most: 200, step: 20, fine: 4, half: true, ...big, prints: [{ text: 'km', x: 0, y: 0.0195, high: 0.0027 }, { text: 'km/h', x: 0, y: -0.0275, high: 0.0033 }] }),
    dial({ shows: 'fuel', x: -0.1115, y: -0.0255, from: 146, to: 34, most: 1, step: 0.5, fine: 4, labels: [[0, '0'], [0.5, '1/2'], [1, '1/1']], ...small, bands: [{ from: 0, to: 0.12, colour: HOT, in: 0.9, out: 1 }], prints: [{ text: '', sign: 'fuel', x: 0.0125, y: 0.0005, high: 0.0055 }] }),
    dial({ shows: 'water', x: 0.1115, y: -0.0255, from: 146, to: 34, least: 60, most: 120, step: 20, fine: 2, labels: [[80, '80'], [100, '100']], ...small, marks: [{ at: 120, colour: HOT, in: 0.8, out: 1, wide: 0.13 }], prints: [{ text: '°C', x: -0.0145, y: 0.0005, high: 0.0036 }, { text: '', sign: 'water', x: 0.0125, y: 0.0005, high: 0.0055 }] }),
  ],
  lamps: [lamp('left', -0.0085, 0.0455, 0.0088), lamp('right', 0.0085, 0.0455, 0.0088), ...row(['beam', 'lights', 'oil', 'battery', 'brake', 'engine', 'abs', 'airbag'], -0.056, -0.0478, 0.016, 0.0086)],
  fields: [
    { shows: 'odometer', x: R, y: Y + 0.0128, wide: 0.0285, high: 0.0056, ...DRUM, places: 6 },
    { shows: 'trip', x: R, y: Y - 0.0165, wide: 0.0195, high: 0.0056, ...DRUM, places: 3, tenths: true, last: { ground: '#e9e9e4', figures: '#17181a' } },
  ],
  type: 'grotesque',
  night: { figures: '#bfe8b4', needles: '#f4fff0', fields: '#bfe8b4', lit: 'figures' },
  idle: 0.9, thirst: 6.6, tank: 46,
};
