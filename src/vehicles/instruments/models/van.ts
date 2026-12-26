// The delivery van and the ambulance: a plain dark hood, speed left and the diesel's revs right on grey faces without
// bright rings, a screen between them, fuel under it. Fine white marks, the red ones from forty-two hundred on.
import type { Cluster } from '../format';
import { dial, disc, lamp, needle, row } from './parts';

const [FACE, HOT] = ['#33383a', '#e8503c'];
const RIM = { colour: '#5c6365', wide: 0.0016 };
const big = { long: 0.84, short: 0.89, edge: 0.97, bold: [0.032, 0.016], r: 0.0475, needle: needle('#f2592c', { long: 0.9, wide: 0.05, tip: 0.028, cap: 0.13, capColour: '#6a7072' }) } as const;
const GLASS = { kind: 'crystal', ground: '#8f9c8c', figures: '#141a16' } as const;
const [L, R, Y] = [-0.082, 0.082, -0.002];

export const van: Cluster = {
  size: [0.282, 0.122],
  outline: { kind: 'arch', round: 0.046 },
  plate: '#23282a',
  patches: [{ x: 0, y: 0.0065, wide: 0.05, high: 0.04, colour: '#101314', round: 0.002 }],
  discs: [disc(L, Y, 0.048, FACE, RIM), disc(R, Y, 0.048, FACE, RIM)],
  dials: [
    dial({ shows: 'speed', x: L, y: Y, from: 222, to: -42, most: 180, step: 20, fine: 4, half: true, ...big, size: 0.12, out: 0.68, marks: [30, 50].map((at) => ({ at, colour: HOT, in: 0.84, out: 0.97, wide: 0.034 })), prints: [{ text: 'km/h', x: 0, y: -0.0205, high: 0.0036 }] }),
    dial({ shows: 'revs', x: R, y: Y, from: 222, to: -27, most: 5, step: 1, fine: 5, ...big, size: 0.12, out: 0.69, labels: [[0, '0'], ...[1, 2, 3, 4, 5].map((n) => [n, `${n}0`] as const)], bands: [{ from: 4.2, to: 5, colour: HOT, in: 0.89, out: 0.97 }], prints: [{ text: '1/min x100', x: 0, y: -0.0205, high: 0.0032 }] }),
    dial({ shows: 'fuel', x: 0, y: -0.0455, r: 0.0205, from: 148, to: 32, most: 1, step: 0.5, fine: 2, size: 0.17, out: 0.66, long: 0.8, short: 0.86, edge: 1, bold: [0.05, 0.035], labels: [[0, '0'], [1, '1/1']], bands: [{ from: 0, to: 0.12, colour: HOT, in: 0.86, out: 1 }], prints: [{ text: '', sign: 'fuel', x: 0, y: 0.0102, high: 0.0046 }], needle: needle('#f2592c', { long: 0.94, wide: 0.08, tip: 0.05, cap: 0.17, capColour: '#6a7072' }) }),
  ],
  lamps: [
    lamp('left', -0.0205, 0.0365, 0.0088), lamp('right', 0.0205, 0.0365, 0.0088), lamp('beam', 0, 0.0365, 0.008), ...row(['brake', 'abs', 'airbag', 'belt'], -0.0165, 0.0475, 0.011, 0.0072),
    ...row(['oil', 'battery', 'engine'], L - 0.0115, -0.034, 0.0115, 0.0072), ...row(['glow', 'water', 'washer'], R - 0.0115, -0.034, 0.0115, 0.0072),
  ],
  fields: [
    { shows: 'odometer', x: 0, y: 0.0195, wide: 0.044, high: 0.0105, ...GLASS, places: 6 }, { shows: 'trip', x: 0, y: 0.009, wide: 0.044, high: 0.0105, ...GLASS, places: 3, tenths: true },
    { shows: 'clock', x: -0.0115, y: -0.0045, wide: 0.021, high: 0.0105, ...GLASS, places: 4 }, { shows: 'outside', x: 0.0115, y: -0.0045, wide: 0.021, high: 0.0105, ...GLASS, places: 3 },
  ],
  type: 'wide',
  night: { figures: '#ffc27a', needles: '#ff5a34', fields: '#ffb060', lit: 'figures' },
  idle: 0.75, thirst: 10.4, tank: 75,
};
