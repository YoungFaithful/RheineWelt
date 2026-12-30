// The high-floor car of the U lines as in 2005: two bodies on three bogies, a cab at both ends, dark red with a white
// band. Both halves are the same but for the roof; the rear one is drawn turned round.
// Measures and sources: regions/de-0211-duesseldorf/docs/trains-2005.md.
import * as THREE from 'three';
import { DARK, GLASS, LAMP, Maker, stations, upright, within, type Look, type Section, type Shape, type Station } from './maker';
import { COLLECTOR, LENGTH, RAISED } from './parts';

const WINE = '#8e1526';
const SEAM = '#5c0c18';
const WHITE = '#dcdbd6';
const ROOF = '#4a4e51';
const GEAR = '#33373a';
const X = 1.325;
/** Sill and upper edge of the glass, and the bar of the part that tilts. */
const [SILL, BAR, TOP] = [1.9, 2.46, 2.76];
/** Lower edge of the white band. */
const WAIST = 1.3;
const BODY: Section = [[1.17, 0.55], [1.29, 0.74], [1.315, 1], [X, WAIST], [X, 1.84], [X, SILL], [X, BAR], [X, BAR + 0.05], [1.322, TOP], [1.32, 2.81], [1.315, 2.92], [1.31, 3], [1.29, 3.14], [1.22, 3.25], [0.95, 3.31], [0, 3.35]];
const DOOR = 0.68;
const DOORS = [-1.1, 3.3];
const WINDOWS: [number, number][] = [[-4.62, -3.36], [-3.24, -1.98], [-0.22, 1.04], [1.16, 2.42], [4.18, 5.5]];
const LEAVES = DOORS.flatMap((d) => [[d - 0.52, d - 0.12], [d + 0.12, d + 0.52]] as [number, number][]);
/** Seats as seen through the windows: own choice, not after a photograph. */
const CLOTH = ['#3b3f58', '#4a4f6c'] as const;

function half(end: 'front' | 'rear', far = false): Shape {
  const m = new Maker(far);
  const long = LENGTH.u_front / 2;
  const front = -long + 0.25;
  const back = long - 0.28;
  // seen from above it narrows from the driver's window on
  const driver: [number, number] = [front + 0.42, front + 1.32];
  const nose: Station[] = [{ z: front, wide: 0.875, lean: 0.075 }, { z: front + 0.14, wide: 0.91, lean: 0.07 }, { z: driver[0], wide: 0.93, lean: 0.055 }, { z: driver[1], wide: 0.985, lean: 0.01 }, upright(driver[1] + 0.25)];
  const glazed = WINDOWS.map(([a, b]): [number, number] => [a + 0.045, b - 0.045]);
  const cuts = [...WINDOWS, ...glazed, ...LEAVES].flat().concat(DOORS.flatMap((d) => [d - DOOR, d - DOOR + 0.03, d - 0.02, d + 0.02, d + DOOR - 0.03, d + DOOR]), [back]);
  const at = stations(nose, cuts, back);
  m.skin(BODY, at, WAIST, (y, z) => {
    if (y > 3.25) return ROOF;
    const door = DOORS.find((d) => Math.abs(z - d) < DOOR);
    if (door !== undefined && y > WAIST && y < 2.92) {
      if (Math.abs(z - door) < 0.02 || Math.abs(z - door) > DOOR - 0.03) return DARK;
      return y > 1.84 && y < TOP && within(LEAVES, z) ? GLASS : y < 1.84 ? WHITE : WINE;
    }
    if (y < WAIST) return WINE;
    if (y < 1.84) return WHITE;
    if (y < 2.81 && within([driver], z)) return y > SILL && y < TOP ? GLASS : DARK;
    if (y < 2.81 && within(WINDOWS, z)) return y > SILL && y < TOP && (y < BAR || y > BAR + 0.05) && within(glazed, z) ? GLASS : DARK;
    return y > 2.92 && y < 3 && z > front + 0.1 ? WHITE : WINE;
  });
  for (const side of [-1, 1]) {
    for (const [a, b] of glazed) m.room(side, X, a, b, SILL, TOP, CLOTH);
    for (const [a, b] of LEAVES) m.room(side, X, a, b, 1.84, TOP, null);
    for (const d of DOORS) {
      // the steps for low platforms fold out of the skirt
      m.box(side * 1.27, 0.6, d - 0.6, side * 1.332, 0.98, d + 0.6, SEAM);
      m.box(side * 1.27, 0.78, d - 0.56, side * 1.35, 0.81, d + 0.56, '#b59a3a');
      m.box(side * X, 1.62, d + DOOR + 0.08, side * (X + 0.012), 1.7, d + DOOR + 0.16, '#2f3335');
    }
    for (let y = 1.92; y < 2.72; y += 0.09) m.box(side * 1.3, y, -5.06, side * (X + 0.012), y + 0.045, -4.8, SEAM); // the grid behind the cab
    m.board(side, X, 1.1, 1.05, 2.84, 3.015, 'rollsign');
    m.label(side, X, 1.14, -4.2, 0.374, 0.11, 'number', WHITE);
    m.label(side, X, 1.14, 5, 0.6, 0.122, 'name', WHITE);
    // the mirror stands out before the driver's window
    m.bar([side * 1.2, 2.74, front + 0.3], [side * 1.47, 2.66, front + 0.1], 0.03, DARK);
    m.box(side * 1.41, 2.28, front + 0.06, side * 1.55, 2.62, front + 0.13, DARK);
    m.box(side * 0.5, 0.36, -0.9, side * 1.2, 0.72, 3.9, '#303437');
  }
  cab(m, nose[0]!);
  m.cap(BODY, at[at.length - 1]!, WAIST, -1, () => DARK);
  for (const [a, b, w] of [[0, 0.1, 1.2], [0.1, 0.18, 1.12], [0.18, 0.3, 1.2]] as const) m.box(-w, 0.75, back + a, w, 3.2 + (w - 1.2), back + b, w > 1.15 ? '#383b3d' : '#232527'); // bellows
  m.bogie(-3, 2.1, 0.37, 1);
  if (end === 'front') m.bogie(long, 2.1, 0.37, 1); // the joint rests on one bogie
  roof(m, end);
  return m.shape();
}

/** One wide pane with the sign behind it, white below, a red bumper with square lamps, the coupling. */
function cab(m: Maker, s: Station): void {
  m.cap(BODY, s, WAIST, 1, (y): Look => (y < WAIST || y > 1.84 ? (y > 3.25 ? ROOF : WINE) : WHITE));
  m.pane(s, WAIST, -1.09, 1.09, 1.86, 3.1, DARK, 0.008);
  m.pane(s, WAIST, -1.05, 1.05, 1.9, 3.06, GLASS, 0.016);
  m.pane(s, WAIST, -1.02, 1.02, 2.76, 3.04, '#15181a', 0.02);
  m.sign(s, WAIST, 0.78, 2.78, 3.02, 'rollsign', 0.026);
  for (const side of [-1, 1]) m.bar([side * 0.9, 1.86, s.z - 0.02], [side * 0.45, 2.02, s.z], 0.035, DARK);
  const z = s.z - 0.09;
  m.block([[-1.0, z], [1.0, z], [1.13, z + 0.12], [1.13, z + 0.3], [-1.13, z + 0.3], [-1.13, z + 0.12]], 0.72, 1.25, WINE, 0.015);
  for (const side of [-1, 1]) {
    m.box(side * 0.6, 0.94, z - 0.02, side * 0.95, 1.16, z + 0.05, '#b4b8ba');
    m.pane({ z: z - 0.02, wide: 1, lean: 0 }, 0, Math.min(side * 0.63, side * 0.92), Math.max(side * 0.63, side * 0.92), 0.965, 1.135, LAMP, 0.012);
  }
  m.plate(0, 1.05, z, 0.476, 0.14, 'number', WHITE);
  // the coupling reaches to the next car
  m.box(-0.13, 0.5, z - 0.02, 0.13, 0.74, z + 0.5, GEAR);
  m.box(-0.24, 0.42, -LENGTH.u_front / 2 + 0.01, 0.24, 0.82, z + 0.02, '#5a5f62');
}

function roof(m: Maker, end: 'front' | 'rear'): void {
  /** A cover with sloping sides from z0 to z1. */
  const cover = (z0: number, z1: number, w: number, high: number, colour: string, inset = 0.12): void => m.block([[-w, z0], [w, z0], [w, z1], [-w, z1]], 3.28, 3.32 + high, colour, inset);
  for (const side of [-1, 1]) m.box(side * 1.08, 3.27, -5.6, side * 1.12, 3.33, 6.5, '#6a6f72'); // gutters
  m.box(-0.12, 3.32, -6.1, 0.12, 3.46, -5.85, '#c27a1c'); // the yellow lamp, off
  m.box(0.45, 3.3, -6.2, 0.62, 3.42, -5.9, GEAR);
  m.bar([-0.55, 3.3, -5.9], [-0.55, 3.72, -5.8], 0.025, DARK);
  if (end === 'rear') {
    cover(-3.6, -2.1, 0.62, 0.24, GEAR);
    cover(0.4, 2.2, 0.8, 0.2, '#5d6265');
    cover(3.6, 5, 0.62, 0.26, GEAR);
    return;
  }
  cover(-1.6, 0.1, 0.72, 0.28, GEAR);
  for (const z of [-1.25, -0.75, -0.25]) m.box(-0.45, 3.55, z - 0.14, 0.45, 3.612, z + 0.14, '#1d2022');
  cover(0.5, 1.2, 0.34, 0.24, '#5d6265', 0.05);
  // the collector on its insulators, arrester and cables beside it
  for (const x of [-0.7, 0.7]) for (const z of [2.75, 4.05]) m.bar([x, 3.28, z], [x, 3.5, z], 0.1, '#5a3d32');
  for (const x of [-0.7, 0.7]) m.box(x - 0.04, 3.48, 2.5, x + 0.04, 3.54, 4.3, '#3b3d3e');
  for (const z of [2.75, 4.05]) m.box(-0.7, 3.48, z - 0.04, 0.7, 3.54, z + 0.04, '#3b3d3e');
  for (const x of [-0.35, 0, 0.35]) m.box(x - 0.09, 3.3, 5.0, x + 0.09, 3.5, 5.5, '#26292b');
  m.bar([0.35, 3.46, 4.2], [0.35, 3.44, 6.6], 0.035, DARK);
  m.bar([-0.35, 3.46, 4.2], [-0.35, 3.44, 6.6], 0.035, DARK);
}

/** The arms of the collector on their own, raised, with their foot at 0: `collectorAt` moves them. */
export const ARMS = { y: 3.54, z: COLLECTOR.u_front! };
/** From there to the middle of the bars on top when raised. */
const HIGH = RAISED - 0.03 - ARMS.y;
export function collectorArms(): Shape {
  const m = new Maker();
  m.scissors(0, 0, HIGH);
  return m.shape();
}
/** Half of one arm between its foot and its knee: across, and up when raised (maker.ts, scissors). */
const [OUT, BACK] = [1.15, 0.45];
const LONG = Math.hypot(OUT - BACK, HIGH / 2);
/** Its size when it reaches so high over the rail: the knees go apart as it comes down, for the arms keep their length. */
export function collectorAt(reach: number, out: THREE.Matrix4): THREE.Matrix4 {
  const up = Math.max(0.1, (reach - 0.03 - ARMS.y) / HIGH);
  const knee = BACK + Math.sqrt(LONG ** 2 - (up * HIGH * 0.5) ** 2);
  return out.makeScale(1, up, knee / OUT).setPosition(0, ARMS.y, ARMS.z);
}

export const lightRailShapes = { u_front: (far?: boolean) => half('front', far), u_rear: (far?: boolean) => half('rear', far) };
