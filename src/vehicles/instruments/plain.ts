// The panel on the screen of a vehicle that has none of its own yet (index.ts): the dials its cabin shows, in that
// cabin's colours; one dial for what has no rev counter, a small computer on the handlebar for what is pedalled or rowed.
import { classOf, STYLES } from '../../player/inside/styles';
import { speedStep } from '../../player/inside/dials';
import type { VehicleKind } from '../kinds';
import type { Cluster } from './format';
import { dial, disc, lamp, needle, row } from './models/parts';

const RIM = { colour: '#5d6266', wide: 0.0014 };
const REST = { patches: [], prints: [], idle: 0.8, thirst: 8, tank: 60 } as const;

/** `kind` = null: a tram, or whatever a mini-game puts there. */
export function plainCluster(kind: VehicleKind | null, scaleKmh: number): Cluster {
  if (kind && (kind.group === 'cycle' || kind.id === 'rowboat')) {
    const glass = { kind: 'crystal', ground: '#a3ad97', figures: '#171b17' } as const;
    return {
      ...REST, size: [0.092, 0.062], outline: { kind: 'box', round: 0.009 }, plate: '#25272a', discs: [], dials: [], lamps: [], type: 'narrow',
      patches: [{ x: 0, y: 0.002, wide: 0.08, high: 0.046, colour: glass.ground, round: 0.003 }],
      fields: [{ shows: 'speed', x: 0, y: 0.0085, wide: 0.05, high: 0.026, ...glass, places: 3 }, { shows: 'trip', x: -0.018, y: -0.0135, wide: 0.034, high: 0.011, ...glass, places: 3, tenths: true }, { shows: 'clock', x: 0.021, y: -0.0135, wide: 0.03, high: 0.011, ...glass, places: 4 }],
      night: { figures: '#cfe0c4', needles: '#ffffff', fields: '#a3ad97', lit: 'figures' },
    };
  }
  const air = kind?.group === 'air';
  const cls = kind && !air ? classOf(kind.profile, kind.group) : null;
  const style = cls ? STYLES[cls] : kind?.id === 'motorbike' ? STYLES.sport : null;
  const look = style?.look ?? STYLES.van.look;
  const colour = air ? '#f4f4ee' : `#${look.needle.toString(16).padStart(6, '0')}`;
  const face = '#111214';
  const step = speedStep(scaleKmh);
  const most = Math.ceil(scaleKmh / step) * step;
  const big = { figures: look.ink, ticks: look.ink, edge: 0.98, needle: needle(colour, { wide: 0.05 }) };
  const second = air || style !== null;
  const [x0, x1] = second ? [-0.056, 0.056] : [0, 0];
  const r = 0.0535;
  return {
    ...REST, size: [second ? 0.222 : 0.11, 0.11], outline: { kind: 'tubes', round: 0 }, plate: face, type: 'narrow',
    discs: [...(second ? [disc(x0, 0, r, face, RIM)] : []), disc(x1, 0, r, face, RIM)],
    dials: [
      ...(air ? [dial({ shows: 'height', x: x0, y: 0, r, from: 225, to: -45, most: 500, step: 100, fine: 5, ...big, prints: [{ text: 'm', x: 0, y: 0.018, high: 0.0035 }] })] : []),
      ...(style ? [dial({ shows: 'revs', x: x0, y: 0, r, from: 225, to: -45, most: style.revs[0], step: 1, fine: style.revs[0] < 5 ? 4 : 2, ...big, bands: [{ from: style.revs[1], to: style.revs[0], colour: '#d02a1c', in: 0.92, out: 0.98 }], prints: [{ text: '1/min x1000', x: 0, y: 0.018, high: 0.0028 }] })] : []),
      dial({ shows: 'speed', x: x1, y: 0, r, from: 225, to: -45, most, step, ...big, prints: [{ text: 'km/h', x: 0, y: 0.018, high: 0.0032 }] }),
    ],
    lamps: air ? [] : second ? [...row(['left', 'beam', 'right'], x0 - 0.011, -0.022, 0.011), ...row(['battery', 'oil', 'brake'], x0 - 0.011, -0.033, 0.011)] : kind ? [lamp('beam', 0, -0.021)] : [lamp('brake', 0, -0.021)],
    fields: kind ? [{ shows: 'odometer', x: x1, y: -0.031, wide: 0.032, high: 0.0068, kind: 'drums', ground: '#0c0d0e', figures: '#f2f2ee', places: 6 }] : [{ shows: 'gear', x: 0, y: -0.033, wide: 0.022, high: 0.01, kind: 'crystal', ground: '#0c0d0e', figures: '#ffd23e', places: 3 }],
    night: { figures: air ? '#ffb46a' : look.night, needles: colour, fields: air ? '#ffb46a' : look.night, lit: 'figures' },
    idle: style && style.revs[0] < 5 ? 0.6 : 0.8,
  };
}
