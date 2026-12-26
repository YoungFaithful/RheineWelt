// Three trams of the 701: the long low-floor one of 2000, the old articulated one with its cream paint,
// and a newer low-floor one from after 2005.
import { DARK, GLASS, LAMP, Maker, panes, stations, upright, within, type Section, type Shape, type Station } from './maker';
import { LENGTH } from './parts';

const SILVER = '#a9adb0';
const PALE = '#c3c7c9';
const RED = '#d2231f';
const ROOF = '#94999c';
/** Seats and their head rests as seen through the windows: own choice, not after a photograph. */
const CLOTH = ['#2b3a55', '#364867'] as const;
const LEATHER = ['#543026', '#633b30'] as const;

interface Modern {
  length: number;
  cab: boolean;
  /** Middles of the double doors, and the sides they are on. */
  doors: number[];
  sides: readonly number[];
  bogie: number | null;
  collector?: boolean;
  /** The type after 2005: rounder, with a black mask and wide lamps. */
  round?: boolean;
}

const LOW: Section = [[1.13, 0.3], [1.2, 0.42], [1.2, 0.78], [1.2, 1.22], [1.2, 1.32], [1.2, 2.55], [1.19, 2.62], [1.17, 3], [1.06, 3.3], [0.84, 3.46], [0, 3.52]];
const DOOR = 0.65;

function modern({ length, cab, doors, sides, bogie, collector = false, round = false }: Modern): Shape {
  const m = new Maker();
  const half = length / 2;
  const back = half - 0.2;
  const lean = round ? 0.2 : 0.13;
  const face = -half + 0.32; // the bumper stands out before it
  const nose: Station[] = cab
    ? round
      ? [{ z: face, wide: 0.78, lean }, { z: face + 0.2, wide: 0.92, lean: lean * 0.8 }, { z: face + 0.6, wide: 1, lean: lean * 0.3 }]
      : [{ z: face, wide: 0.86, lean }, { z: face + 0.18, wide: 0.97, lean: lean * 0.7 }, { z: face + 0.45, wide: 1, lean: lean * 0.3 }]
    : [upright(-back)];
  const start = nose[nose.length - 1]!.z;
  const side: [number, number] = [start + 0.1, start + 0.95]; // the driver's window
  const panel: [number, number] = [start + 1, start + 1.72]; // the red field behind it
  const first = cab ? panel[1] + 0.12 : -back + 0.18;
  const last = back - 0.18;
  const windows: [number, number][] = [];
  const blind = panes(first, last, 1.65, 0.06);
  let z0 = first;
  for (const d of [...doors, Infinity]) {
    const z1 = d === Infinity ? last : d - DOOR - 0.12;
    if (z1 - z0 > 0.4) windows.push(...panes(z0, z1, 1.65, 0.06));
    z0 = d + DOOR + 0.12;
  }
  const cuts = [...windows, ...blind].flat().concat(cab ? [...side, ...panel] : [], doors.flatMap((d) => [d - DOOR - 0.05, d - DOOR, d - 0.04, d + 0.04, d + DOOR, d + DOOR + 0.05]), [back]);
  const at = stations(nose, cuts, back);
  m.skin(LOW, at, 1.2, (y, z, s) => {
    const door = sides.includes(s) ? doors.find((d) => Math.abs(z - d) < DOOR + 0.05) : undefined;
    if (door !== undefined && y > 0.4 && y < 2.62) {
      if (Math.abs(z - door) < 0.04 || Math.abs(z - door) > DOOR) return DARK;
      return y < 0.7 ? SILVER : GLASS;
    }
    if (y > 1.22 && y < 2.62) {
      if (cab && within([panel], z)) return RED;
      if (cab && within([side], z)) return y > 1.32 && y < 2.55 ? GLASS : DARK;
      if (z < side[0] && cab) return round ? DARK : SILVER;
      if (within(sides.includes(s) ? windows : blind, z)) return y > 1.32 && y < 2.55 ? GLASS : DARK;
      return z > first - 0.05 && z < last + 0.05 ? DARK : SILVER;
    }
    if (y < 0.42) return '#8b9093';
    return y > 3 ? ROOF : SILVER;
  });
  for (const s of [-1, 1]) {
    for (const [a, b] of sides.includes(s) ? windows : blind) m.room(s, 1.2, a, b, 1.32, 2.55, CLOTH);
    if (sides.includes(s)) for (const d of doors) for (const [a, b] of [[d - DOOR, d - 0.04], [d + 0.04, d + DOOR]] as const) m.room(s, 1.2, a, b, 1.22, 2.55, null);
  }
  if (cab) {
    const s = nose[0]!;
    m.cap(LOW, s, 1.2, 1, (y) => (y > 1.22 && y < (round ? 3.2 : 3)) ? GLASS : y < 1.22 ? PALE : ROOF);
    m.sign(s, 1.2, round ? 0.72 : 0.8, 2.62, 2.92, 'display');
    const front = -half;
    // the bumper runs round the corners and fades into the side
    m.block([[-0.95, front], [0.95, front], [1.2, front + 0.35], [1.21, front + 1.5], [-1.21, front + 1.5], [-1.2, front + 0.35]], 0.28, round ? 0.8 : 0.72, SILVER, 0.06);
    if (round) {
      m.block([[-0.55, front - 0.1], [0.55, front - 0.1], [0.65, front + 0.2], [-0.65, front + 0.2]], 0.36, 0.86, PALE, 0.05);
      for (const x of [-0.72, 0.72]) {
        m.box(x - 0.24, 0.93, face - 0.03, x + 0.24, 1.07, face + 0.1, DARK);
        m.box(x - 0.18, 0.95, face - 0.045, x + 0.18, 1.05, face, LAMP);
      }
    } else for (const x of [-0.84, 0.84]) {
      m.drum(x, 1.06, face - 0.01, 0.085, 0.05, 'z', DARK, LAMP);
      m.drum(x, 0.87, face - 0.01, 0.085, 0.05, 'z', DARK, '#d9dcdd');
    }
    for (const s of [-1, 1]) m.label(s, 1.2, 1.5, (panel[0] + panel[1]) / 2, 0.62, 0.13, 'name', '#c9cccd');
    m.plate(round ? 0.3 : 0.52, round ? 1 : 0.86, face, 0.3, 0.085, 'number', '#3a3d40');
    m.bar([0.05, 1.25, face - 0.05], [0.5, 1.9, face + lean * 0.7 - 0.05], 0.035, DARK);
    for (const x of [-1, 1]) {
      m.bar([x * 1.12, 2.75, start - 0.05], [x * 1.4, 2.6, start - 0.25], 0.04, DARK);
      m.box(x * 1.4 - 0.05, 1.9, start - 0.34, x * 1.4 + 0.05, 2.55, start - 0.18, DARK);
    }
    // the cover of the air conditioning
    m.block([[-0.7, face + 0.75], [0.7, face + 0.75], [0.82, face + 2.6], [-0.82, face + 2.6]], 3.4, 3.74, '#5d6872', 0.1);
  } else {
    m.cap(LOW, at[0]!, 1.2, 1, () => DARK);
    m.block([[-1.05, -half - 0.02], [1.05, -half - 0.02], [1.05, -back], [-1.05, -back]], 0.45, 3.2, '#2f3133');
  }
  m.cap(LOW, at[at.length - 1]!, 1.2, -1, () => DARK);
  m.box(-1.05, 0.45, back, 1.05, 3.2, half + 0.02, '#2f3133'); // bellows
  if (bogie !== null) m.bogie(bogie, 1.8, 0.3, 0.92);
  if (collector) m.collector(3.5, 0.2, 5.4);
  else if (!cab) m.box(-0.8, 3.46, -half + 0.9, 0.8, 3.72, half - 0.9, '#6f7679');
  return m.shape();
}

const CREAM = '#e4deb9';
const STRIPE = '#c8281c';
const OLD_ROOF = '#868d8b';
const OLD: Section = [[1.1, 0.42], [1.16, 0.6], [1.17, 0.88], [1.17, 0.94], [1.17, 1.58], [1.17, 1.7], [1.17, 1.76], [1.16, 2.52], [1.13, 2.66], [1.04, 2.86], [0.78, 3.04], [0, 3.14]];

function old(length: number, end: 'front' | 'middle' | 'rear'): Shape {
  const m = new Maker();
  const half = length / 2;
  const cab = end !== 'middle';
  const back = half - 0.16;
  const s = end === 'rear' ? -1 : 1; // the doors are on the right of the whole tram; the rear body is drawn turned
  // the front is a half round seen from above
  const nose: Station[] = cab ? [{ z: -half, wide: 0.6, lean: 0.16 }, { z: -half + 0.12, wide: 0.78, lean: 0.14 }, { z: -half + 0.35, wide: 0.92, lean: 0.1 }, { z: -half + 0.8, wide: 1, lean: 0.03 }] : [upright(-back)];
  const start = nose[nose.length - 1]!.z;
  const big: [number, number] = [start + 0.1, start + 1.35];
  const doors = cab ? [start + 2.05, 2.9] : [0];
  const first = cab ? big[1] + 0.25 : -back + 0.2;
  const all = panes(first, back - 0.2, 1.02, 0.14);
  // on the side of the doors the windows fill what is left between them
  const edges = [first, ...doors.filter((d) => d > first).flatMap((d) => [d - 0.8, d + 0.8]), back - 0.2];
  const beside: [number, number][] = [];
  for (let i = 0; i < edges.length; i += 2) if (edges[i + 1]! - edges[i]! > 0.4) beside.push(...panes(edges[i]!, edges[i + 1]!, 1.02, 0.14));
  const leaves = doors.flatMap((d) => [[d - 0.6, d - 0.33], [d - 0.27, d - 0.03], [d + 0.03, d + 0.27], [d + 0.33, d + 0.6]] as [number, number][]);
  const cuts = [...all, ...beside, ...leaves].flat().concat(cab ? big : [], doors.flatMap((d) => [d - 0.68, d + 0.68]), [back]);
  const at = stations(nose, cuts, back);
  m.skin(OLD, at, 1.7, (y, z, side) => {
    const door = side === s ? doors.find((d) => Math.abs(z - d) < 0.68) : undefined;
    if (door !== undefined && y > 0.5 && y < 2.52) {
      if (!within(leaves, z)) return DARK;
      return y > 0.9 ? GLASS : CREAM;
    }
    if (y > 1.76 && y < 2.52) {
      if (z < start) return z < start - 0.3 ? GLASS : CREAM; // the windscreen goes round the corner
      return (cab && within([big], z)) || within(side === s ? beside : all, z) ? GLASS : CREAM;
    }
    if (y > 1.58 && y < 1.7) return STRIPE;
    if ((y > 0.88 && y < 0.94) || (y > 0.6 && y < 0.88 && z < start)) return STRIPE;
    if (y < 0.6) return z < start ? DARK : CREAM;
    return y > 2.66 ? OLD_ROOF : CREAM;
  });
  for (const side of [-1, 1]) for (const [a, b] of side === s ? beside : all) m.room(side, 1.171, a, b, 1.76, 2.52, LEATHER);
  if (cab) {
    const f = nose[0]!;
    m.cap(OLD, f, 1.7, 1, (y) => (y < 0.6 ? DARK : y < 0.94 ? STRIPE : y > 1.76 && y < 2.52 ? GLASS : y > 1.58 && y < 1.7 ? STRIPE : y > 2.66 ? OLD_ROOF : CREAM));
    // the red stripe dips to a point under the windscreen
    m.face([[-0.42, 1.6, f.z - 0.012], [0.42, 1.6, f.z - 0.012], [0.05, 1.42, f.z - 0.012], [-0.05, 1.42, f.z - 0.012]], STRIPE, [0, 1.5, f.z + 3]);
    m.drum(0, 1.2, f.z - 0.03, 0.15, 0.1, 'z', '#c9cbc8', LAMP, 16);
    m.box(-0.2, 0.68, f.z - 0.1, 0.2, 0.78, f.z, DARK);
    m.plate(0.42, 0.77, f.z, 0.34, 0.11, 'number', '#f0efe8');
    m.sign({ ...f, lean: 0.12 }, 1.7, 0.45, 2.56, 2.76, 'rollsign', 0.04);
    m.bar([0, 1.78, f.z - 0.02], [0, 2.5, f.z + 0.1], 0.04, CREAM);
    for (const x of [-1, 1]) {
      m.bar([x * 0.85, 2.4, f.z + 0.4], [x * 1.35, 2.3, f.z + 0.05], 0.03, '#9a9c9a');
      m.box(x * 1.35 - 0.08, 2, f.z, x * 1.35 + 0.08, 2.3, f.z + 0.05, DARK);
    }
    m.bogie(-half + 2.3, 1.8, 0.33, 0.95);
  } else m.cap(OLD, at[0]!, 1.7, 1, () => DARK);
  m.cap(OLD, at[at.length - 1]!, 1.7, -1, () => DARK);
  m.box(-1.03, 0.6, back, 1.03, 2.8, half + 0.02, '#303231');
  if (end === 'middle') {
    m.box(-1.03, 0.6, -half - 0.02, 1.03, 2.8, -back, '#303231');
    for (const z of [-half + 0.1, half - 0.1]) m.bogie(z, 1.8, 0.33, 0.95); // the joints rest on a bogie each
  }
  if (end === 'front') {
    m.block([[-0.75, -half + 1.7], [0.75, -half + 1.7], [0.75, half - 0.8], [-0.75, half - 0.8]], 3.02, 3.3, '#767d7b', 0.08);
    m.scissors(3.3, -half + 3.4, 5.4);
  }
  return m.shape();
}

export const tramShapes = {
  low_head: () => modern({ length: LENGTH.low_head, cab: true, doors: [1.1], sides: [1], bogie: -0.6 }),
  low_tail: () => modern({ length: LENGTH.low_tail, cab: true, doors: [1.1], sides: [-1], bogie: -0.6 }),
  low_short: () => modern({ length: LENGTH.low_short, cab: false, doors: [], sides: [], bogie: 0 }),
  low_mid: () => modern({ length: LENGTH.low_mid, cab: false, doors: [], sides: [], bogie: 0, collector: true }),
  low_long: () => modern({ length: LENGTH.low_long, cab: false, doors: [-1.2, 1.2], sides: [1], bogie: null }),
  new_head: () => modern({ length: LENGTH.new_head, cab: true, doors: [-0.2, 2.2], sides: [-1, 1], bogie: -1.2, round: true }),
  new_short: () => modern({ length: LENGTH.new_short, cab: false, doors: [], sides: [], bogie: 0, round: true }),
  new_long: () => modern({ length: LENGTH.new_long, cab: false, doors: [0], sides: [-1, 1], bogie: null, collector: true, round: true }),
  old_front: () => old(LENGTH.old_front, 'front'),
  old_middle: () => old(LENGTH.old_middle, 'middle'),
  old_rear: () => old(LENGTH.old_rear, 'rear'),
};
