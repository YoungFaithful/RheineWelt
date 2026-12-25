// The S-Bahn of those years: orange and light grey coaches with a cab at one end and an electric engine
// at the other.
import { DARK, GLASS, LAMP, Maker, panes, sorted, stations, upright, within, type Look, type Section, type Shape, type Station } from './maker';
import { LENGTH } from './parts';

const ORANGE = '#e0531c';
const LIGHT = '#cfccc2';
const ROOF = '#a3a39d';

const COACH: Section = [[1.34, 0.9], [1.41, 1.08], [1.41, 1.66], [1.41, 2], [1.41, 2.85], [1.41, 3], [1.4, 3.12], [1.37, 3.26], [1.3, 3.42], [1.04, 3.76], [0.6, 3.98], [0, 4.05]];
const DOOR = 0.95;

function coach(cab: boolean): Shape {
  const m = new Maker();
  const half = LENGTH.coach / 2 - 0.3;
  const doors = [-7.6, 0, 7.6];
  const nose: Station[] = cab ? [{ z: -half, wide: 0.86, lean: 0.22 }, { z: -half + 0.3, wide: 0.96, lean: 0.17 }, upright(-half + 1)] : [upright(-half)];
  const start = nose[nose.length - 1]!.z;
  const from = cab ? -half + 2.7 : -half;
  const edges = [from, ...doors.flatMap((d) => [d - DOOR - 0.05, d + DOOR + 0.05]), half];
  const windows: [number, number][] = [];
  for (let i = 0; i < edges.length; i += 2) windows.push(...panes(edges[i]! + 0.3, edges[i + 1]! - 0.3, 1.7, 0.55));
  if (cab) windows.push([start + 0.12, start + 0.75]);
  const leaves = doors.flatMap((d) => [[d - 0.68, d - 0.26], [d + 0.26, d + 0.68]] as [number, number][]);
  const cuts = [...windows, ...leaves].flat().concat(doors.flatMap((d) => [d - DOOR - 0.05, d - DOOR, d - 0.03, d + 0.03, d + DOOR, d + DOOR + 0.05]), [half]);
  const at = stations(nose, cuts);
  m.skin(COACH, at, 1.66, (y, z) => {
    const door = doors.find((d) => Math.abs(z - d) < DOOR + 0.05);
    if (door !== undefined && y < 3.12) {
      if (Math.abs(z - door) < 0.03 || Math.abs(z - door) > DOOR) return DARK;
      return y > 1.9 && y < 2.85 && within(leaves, z) ? GLASS : LIGHT;
    }
    if (y < 1.08) return '#55585a';
    if (y < 1.66) return LIGHT;
    if (y < 3) return y > 2 && y < 2.85 && within(windows, z) ? GLASS : ORANGE;
    if (y < 3.12) return LIGHT;
    if (y < 3.26) return ORANGE;
    return y < 3.42 ? LIGHT : ROOF;
  });
  const wall = (y: number): Look => (y > 3.42 ? ROOF : y < 1.66 ? LIGHT : y < 3 ? ORANGE : LIGHT);
  if (cab) face(m, COACH, nose[0]!, 1.66, 2.85, 1.35);
  else m.cap(COACH, at[0]!, 1.66, 1, wall);
  m.cap(COACH, at[at.length - 1]!, 1.66, -1, wall);
  for (const z of [-9.5, 9.5]) m.bogie(z, 2.5, 0.46, 1.02);
  m.box(-1.15, 0.42, -5.2, 1.15, 0.95, -1.2, '#36383a');
  m.box(-1.15, 0.42, 0.6, 1.15, 0.95, 4.8, '#36383a');
  for (const end of [-1, 1]) {
    buffers(m, end * half, end, 0.2);
    if (!(cab && end < 0)) m.box(-0.6, 1.1, Math.min(end * half, end * (half + 0.32)), 0.6, 3.2, Math.max(end * half, end * (half + 0.32)), '#2a2c2e'); // the way through
  }
  return m.shape();
}

/** The face of a cab: two windscreens in a dark mask, orange below, lamps, display. */
function face(m: Maker, section: Section, s: Station, waist: number, top: number, lamps: number): void {
  m.cap(section, s, waist, 1, (y) => (y < 1.08 ? DARK : y < waist ? ORANGE : y > waist + 0.3 && y < top ? GLASS : y > waist && y < 3.42 ? '#5b5f63' : ROOF));
  const z = (y: number): number => s.z + s.lean * (y - waist);
  m.bar([0, waist + 0.34, z(waist + 0.34)], [0, top, z(top)], 0.07, '#5b5f63');
  for (const x of [-0.86, 0.86]) m.drum(x, lamps, s.z - 0.02, 0.12, 0.08, 'z', DARK, LAMP);
  m.sign(s, waist, 0.55, 3.02, 3.24, 'display');
}

function buffers(m: Maker, z: number, end: number, r: number): void {
  for (const x of [-0.87, 0.87]) {
    m.drum(x, 1.05, z + end * 0.14, 0.09, 0.28, 'z', DARK, DARK, 8);
    m.drum(x, 1.05, z + end * 0.29, r, 0.05, 'z', DARK, DARK, 10);
  }
}

const LOCO: Section = [[1.38, 0.95], [1.46, 1.12], [1.46, 1.72], [1.46, 2.1], [1.45, 2.6], [1.44, 2.72], [1.42, 3.28], [1.34, 3.5], [1, 3.76], [0, 3.86]];

function loco(): Shape {
  const m = new Maker();
  const half = LENGTH.loco / 2 - 0.3;
  const ends: Station[] = [{ z: -half, wide: 0.86, lean: 0 }, { z: -half + 0.3, wide: 0.96, lean: 0 }, upright(-half + 0.9)];
  const windows: [number, number][] = [[-half + 1, -half + 1.5], [half - 1.5, half - 1]];
  const vents = panes(-4.7, 4.7, 1.55, 0.35);
  const cuts = sorted([...windows, ...vents].flat());
  const at: Station[] = [...ends, ...cuts.map(upright), ...ends.map((e) => ({ ...e, z: -e.z })).reverse()];
  m.skin(LOCO, at, 5, (y, z) => {
    if (y < 1.12) return DARK;
    if (y < 1.72) return LIGHT;
    if (y < 2.6) return ORANGE;
    if (y < 2.72) return LIGHT;
    if (y < 3.28) return within(windows, z) ? GLASS : within(vents, z) ? '#5a5d5f' : LIGHT;
    return y < 3.5 ? LIGHT : ROOF;
  });
  for (const end of [-1, 1] as const) {
    const s = end < 0 ? at[0]! : at[at.length - 1]!;
    m.cap(LOCO, s, 5, end < 0 ? 1 : -1, (y) => (y < 1.12 ? DARK : y < 1.72 ? LIGHT : y < 2.6 ? ORANGE : y > 2.72 && y < 3.28 ? GLASS : y < 3.5 ? LIGHT : ROOF));
    m.bar([0, 2.7, s.z + end * 0.01], [0, 3.3, s.z + end * 0.01], 0.1, LIGHT);
    buffers(m, end * half, end, 0.22);
    // only the outer end is ever seen with its lamps on: the other one is coupled to the coaches
    for (const x of [-0.86, 0.86]) m.drum(x, 1.42, s.z + end * 0.02, 0.13, 0.08, 'z', DARK, end < 0 ? LAMP : '#8c8e8c');
    m.drum(0, 2.45, s.z + end * 0.02, 0.1, 0.08, 'z', DARK, end < 0 ? LAMP : '#8c8e8c');
    m.bogie(end * 3.9, 3.4, 0.62, 1.05);
    m.block([[-0.75, end * 4.7 - 0.9], [0.75, end * 4.7 - 0.9], [0.75, end * 4.7 + 0.9], [-0.75, end * 4.7 + 0.9]], 3.74, 3.98, '#3f4244', 0.05);
  }
  m.plate(0, 1.42, at[0]!.z, 0.9, 0.14, 'number', '#33363a');
  m.box(-1.2, 0.4, -1.9, 1.2, 0.95, 1.9, '#36383a');
  m.box(-0.85, 3.7, -3, 0.85, 3.96, 3, '#8b8c87');
  m.collector(3.96, 4.7, 5.45);
  return m.shape();
}

export const sbahnShapes = { loco, coach: () => coach(false), control: () => coach(true) };
