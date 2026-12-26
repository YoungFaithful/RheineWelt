// One small round clock in the lamp's housing: a black face in a chrome ring, figures along a wide bow, a thin red-orange
// needle, the drums under the axle and two coloured glasses. The tuned one has a scale that goes further.
import type { Cluster } from '../format';
import { dial, disc, lamp, needle } from './parts';

const clock = (most: number, step: number): Cluster => ({
  size: [0.0785, 0.0785],
  outline: { kind: 'tubes', round: 0 },
  plate: '#1a1b1c',
  discs: [disc(0, 0, 0.0365, '#141516', { colour: '#dcdfe1', wide: 0.0026, shiny: true })],
  dials: [dial({ shows: 'speed', x: 0, y: 0, r: 0.036, from: 220, to: -40, most, step, fine: 4, half: true, size: 0.17, out: 0.66, long: 0.82, short: 0.89, edge: 0.98, bold: [0.036, 0.018], marks: [{ at: 45, colour: '#e2473f', in: 0.82, out: 0.98, wide: 0.04 }], prints: [{ text: 'km/h', x: 0, y: 0.0118, high: 0.0038 }], needle: needle('#f0572c', { long: 0.92, tail: 0.22, wide: 0.05, tip: 0.026, cap: 0.15, capColour: '#2a2c2e' }) })],
  lamps: [lamp('left', -0.0108, -0.0102, 0.0052), lamp('beam', 0, -0.0102, 0.0052), lamp('right', 0.0108, -0.0102, 0.0052)],
  fields: [{ shows: 'odometer', x: 0, y: -0.0205, wide: 0.0215, high: 0.0056, kind: 'drums', ground: '#0c0d0e', figures: '#f2f2ee', places: 5 }],
  type: 'grotesque',
  night: { figures: '#ffe2a6', needles: '#ff6a34', fields: '#ffe2a6', lit: 'figures' },
  idle: 1.3, thirst: 2.6, tank: 5.4,
});
export const moped = clock(80, 20);
export const moped_tuned = clock(120, 20);
