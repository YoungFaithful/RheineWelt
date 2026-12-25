// Travel coach of 12 m with a high floor, tall panel van, and a caravan to hang on a car.
import * as THREE from 'three';
import { CARAVAN, COACH, VAN, type Unit } from '../../../traffic/haulage';
import { Maker, type P3 } from '../../../traffic/stock/maker';
import { MAT, Sketch } from '../../sketch';
import { BRAKE, COL, HEAD, SHADE, TAIL, across, far, named, near, turn } from './parts';

type Outline = [number, number][];
/** The lower edge of a side view at height `y` from front to rear, with an arch over each axle. */
function edge(unit: Unit, z0: number, z1: number, y: number, r: number): Outline {
  const w = unit.wheel ?? 0.5;
  const arch = unit.axles.flatMap((a) => Array.from({ length: 11 }, (_, i): [number, number] => [a - Math.cos((i * Math.PI) / 10) * r, Math.max(y, w + Math.sin((i * Math.PI) / 10) * r)]));
  return [[z0, y], ...arch, [z1, y]];
}

// ------------------------------------------------------------------ coach
const [FRONT, REAR] = [-COACH.length / 2, COACH.length / 2];
const slope = (y: number): number => FRONT + Math.max(0, y - 1.3) * 0.16;
const PANES = [[-4.55, -3.05], [-3.0, -1.5], [-1.45, 0.05], [0.1, 1.6], [1.65, 3.15], [3.2, 4.7]] as const;
function coach(): THREE.Group {
  const s = new Sketch();
  const e = 0.12;
  const top = COACH.height - 0.05;
  s.slab(COL, [...edge(COACH, FRONT + 0.06 + e, REAR - e, 0.38 + e, 0.7), [REAR - e, 2.0], [REAR - 0.18 - e, top - 0.1 - e], [REAR - 0.5, top - e], [slope(3.4) + 0.75, top - e], [slope(3.3) + 0.12 + e, 3.32 - e], [slope(1.3) + e, 1.3]], 2.53, 0, e);
  const lean = Math.atan(0.16);
  s.box(MAT.darkGlass, [2.3, 1.78, 0.03], [0, 2.2, slope(2.2) - 0.006], [lean, 0, 0], 0.014)
    .box(MAT.black, [2.3, 0.12, 0.05], [0, 0.46, FRONT + 0.05], undefined, 0.02).box(MAT.black, [1.1, 0.16, 0.03], [0, 0.74, FRONT + 0.045], undefined, 0.01)
    .box(MAT.plate, [0.52, 0.11, 0.01], [0, 0.6, FRONT + 0.035])
    .box(MAT.darkGlass, [1.9, 0.95, 0.03], [0, 2.62, REAR - 0.09], [-0.12, 0, 0], 0.014).box(MAT.black, [1.7, 0.5, 0.03], [0, 1.35, REAR - 0.005], undefined, 0.01).box(MAT.black, [2.3, 0.14, 0.05], [0, 0.46, REAR - 0.02], undefined, 0.02)
    .box(MAT.plate, [0.52, 0.11, 0.01], [0, 0.8, REAR + 0.008]).box(SHADE, [1.5, 0.16, 2.2], [0, top + 0.03, 1.2], undefined, 0.07);
  for (const x of [-0.6, 0.3]) s.tube(MAT.black, [x, 1.36, FRONT - 0.02], [x + 0.62, 1.68, slope(1.68) - 0.035], 0.012, 5);
  for (const x of [-1, 1]) {
    const out = x * 1.262;
    for (const [a, b] of PANES) s.box(MAT.darkGlass, [0.014, 1.12, b - a], [out, 2.5, (a + b) / 2], undefined, 0.006);
    s.box(MAT.black, [0.008, 1.16, PANES[5][1] - PANES[0][0] + 0.06], [x * 1.264, 2.5, (PANES[5][1] + PANES[0][0]) / 2]);
    // window of the driver, the door on the right
    s.slab(MAT.darkGlass, [[slope(2.95) + 0.25, 2.95], [-4.75, 2.95], [-4.75, x > 0 ? 0.6 : 1.7], [slope(1.7) + 0.2, x > 0 ? 0.6 : 1.7]], 0.014, out);
    // hatches of the luggage room between the axles
    for (const z of [-2.35, -0.95, 0.45, 1.85]) s.box(MAT.black, [0.006, 0.72, 0.014], [x * 1.265, 0.86, z]);
    s.box(MAT.black, [0.006, 0.014, 4.2], [x * 1.265, 1.22, -0.25]).box(MAT.black, [0.02, 0.1, 11.2], [x * 1.255, 0.44, 0.1]);
    for (let i = 0; i < 5; i++) s.box(MAT.black, [0.012, 0.035, 1.2], [x * 1.264, 0.9 + i * 0.08, 4.9]);
    // mirrors that hang before the screen
    s.pipe(MAT.black, [[x * 1.1, 3.25, slope(3.25) - 0.02], [x * 1.32, 3.2, FRONT - 0.02], [x * 1.4, 2.85, FRONT - 0.08]], 0.025, 6).box(MAT.black, [0.24, 0.52, 0.12], [x * 1.4, 2.58, FRONT - 0.06], undefined, 0.05)
      .box(HEAD, [0.42, 0.19, 0.05], [x * 0.92, 0.82, FRONT + 0.045], undefined, 0.02).box(turn(x), [0.1, 0.19, 0.05], [x * 1.18, 0.82, FRONT + 0.06], undefined, 0.02)
      .box(TAIL, [0.16, 0.24, 0.03], [x * 1.08, 0.98, REAR + 0.0], undefined, 0.01).box(BRAKE, [0.16, 0.24, 0.03], [x * 1.08, 1.25, REAR + 0.0], undefined, 0.01).box(turn(x), [0.16, 0.16, 0.03], [x * 1.08, 1.48, REAR + 0.0], undefined, 0.01);
  }
  named(s, 1.272, 1.58, -0.4, 4.2);
  return near(s, COACH, { width: 0.3, twin: (i) => i > 0, x: 1.02 });
}
function farCoach(): THREE.Group {
  const [s, m] = [new Sketch(), new Maker()];
  const top = COACH.height;
  s.slab(COL, [[FRONT, 0.42], [REAR, 0.42], [REAR, 2.0], [REAR - 0.18, top], [slope(3.4) + 0.4, top], [slope(1.3), 1.3]], 2.52);
  const inside: P3 = [0, 1.8, 0];
  m.face([[-1.15, 1.34, slope(1.34) - 0.02], [1.15, 1.34, slope(1.34) - 0.02], [1.15, 3.05, slope(3.05) - 0.03], [-1.15, 3.05, slope(3.05) - 0.03]], '#0c1013', inside);
  m.face([[-0.95, 2.15, REAR + 0.0], [0.95, 2.15, REAR + 0.0], [0.95, 3.05, REAR - 0.09], [-0.95, 3.05, REAR - 0.09]], '#0c1013', inside);
  m.box(-0.75, top - 0.02, 0.1, 0.75, top + 0.05, 2.3, '#c9cbc8');
  for (const x of [-1, 1]) {
    m.face([[x * 1.27, 1.93, -4.6], [x * 1.27, 1.93, 4.7], [x * 1.27, 3.07, 4.7], [x * 1.27, 3.07, -4.6]], '#0c1013', inside);
    const low = x > 0 ? 0.6 : 1.7;
    m.face([[x * 1.27, low, FRONT + 0.3], [x * 1.27, low, -4.75], [x * 1.27, 2.95, -4.75], [x * 1.27, 2.95, slope(2.95) + 0.2]], '#101417', inside);
    m.face([[x * 1.26, 2.32, FRONT + 0.4], [x * 1.5, 2.32, FRONT + 0.4], [x * 1.5, 2.84, FRONT + 0.4], [x * 1.26, 2.84, FRONT + 0.4]], '#1b1c1e', [0, 2.4, 0]);
    across(s, HEAD, 0.42, 0.2, x * 0.92, 0.82, FRONT - 0.02);
    across(s, turn(x), 0.12, 0.2, x * 1.19, 0.82, FRONT - 0.02);
    across(s, TAIL, 0.16, 0.24, x * 1.1, 0.98, REAR + 0.02);
    across(s, BRAKE, 0.16, 0.24, x * 1.1, 1.25, REAR + 0.02);
    across(s, turn(x), 0.16, 0.16, x * 1.1, 1.48, REAR + 0.02);
  }
  m.box(-1.1, 0.25, -4, 1.1, 0.45, 4, '#232527');
  named(s, 1.275, 1.58, -0.4, 4.2);
  return far(s, m, COACH, 1.275);
}

// ------------------------------------------------------------------ tall panel van
const [VF, VR] = [-VAN.length / 2, VAN.length / 2];
function van(): THREE.Group {
  const s = new Sketch();
  const e = 0.08;
  const top = VAN.height;
  s.slab(COL, [...edge(VAN, VF + 0.1 + e, VR - e, 0.28 + e, 0.47), [VR - e, 1.6], [VR - 0.08 - e, top - e], [-1.35, top - e], [-1.75, 2.32], [-2.3, 1.42], [VF + 0.12 + e, 1.02], [VF + 0.03 + e, 0.7]], 1.96, 0, e);
  s.box(MAT.darkGlass, [1.6, 1.0, 0.03], [0, 1.9, -2.1], [0.55, 0, 0], 0.012)
    .box(MAT.black, [1.94, 0.24, 0.12], [0, 0.44, VF + 0.07], undefined, 0.05).box(MAT.black, [0.9, 0.17, 0.05], [0, 0.82, VF + 0.06], [0.25, 0, 0], 0.02).box(MAT.plate, [0.52, 0.11, 0.01], [0, 0.46, VF + 0.005])
    .box(MAT.black, [1.94, 0.2, 0.1], [0, 0.42, VR - 0.04], undefined, 0.04).box(MAT.black, [0.012, 1.9, 0.01], [0, 1.5, VR - 0.02]).box(MAT.plate, [0.52, 0.11, 0.01], [0.4, 0.86, VR + 0.005]);
  for (const x of [-1, 1]) {
    s.slab(MAT.darkGlass, [[-1.95, 1.36], [-0.95, 1.36], [-0.95, 2.02], [-1.62, 2.02]], 0.014, x * 0.985)
      .box(MAT.black, [0.01, 1.7, 0.012], [x * 0.982, 1.22, -0.85]).box(MAT.black, [0.01, 1.05, 0.012], [x * 0.982, 0.85, -1.96]).box(MAT.black, [0.03, 0.035, 0.14], [x * 0.985, 1.2, -1.02])
      .box(MAT.black, [0.02, 0.1, 2.0], [x * 0.98, 0.62, 0.35], undefined, 0.008).box(MAT.black, [0.16, 0.26, 0.1], [x * 1.08, 1.5, -1.92], undefined, 0.04)
      .box(HEAD, [0.3, 0.24, 0.06], [x * 0.76, 0.86, VF + 0.1], [0.25, 0, 0], 0.03).box(turn(x), [0.09, 0.22, 0.07], [x * 0.94, 0.86, VF + 0.14], [0.25, 0, 0], 0.02)
      .box(TAIL, [0.11, 0.2, 0.04], [x * 0.9, 0.95, VR - 0.0], undefined, 0.01).box(BRAKE, [0.11, 0.17, 0.04], [x * 0.9, 1.14, VR - 0.0], undefined, 0.01).box(turn(x), [0.11, 0.12, 0.04], [x * 0.9, 1.29, VR - 0.0], undefined, 0.01);
  }
  s.box(MAT.black, [0.01, 0.03, 1.6], [0.983, 1.42, 0.95]).box(MAT.black, [0.01, 1.7, 0.012], [0.982, 1.22, 0.35]);
  return near(s, VAN, { width: 0.21, twin: () => false, x: 0.85 });
}
function farVan(): THREE.Group {
  const [s, m] = [new Sketch(), new Maker()];
  s.slab(COL, [[VF, 0.32], [VR, 0.32], [VR, 1.6], [VR - 0.08, VAN.height], [-1.35, VAN.height], [-1.8, 2.32], [-2.36, 1.42], [VF, 1.0]], 1.94);
  const inside: P3 = [0, 1.2, 0];
  m.face([[-0.82, 1.48, -2.36], [0.82, 1.48, -2.36], [0.82, 2.28, -1.86], [-0.82, 2.28, -1.86]], '#0c1013', inside);
  m.box(-0.96, 0.3, VF - 0.02, 0.96, 0.54, VF + 0.1, '#232527');
  m.box(-0.96, 0.3, VR - 0.1, 0.96, 0.5, VR + 0.02, '#232527');
  for (const x of [-1, 1]) {
    m.face([[x * 0.98, 1.36, -2.05], [x * 0.98, 1.36, -0.95], [x * 0.98, 2.02, -0.95], [x * 0.98, 2.02, -1.7]], '#0c1013', inside);
    across(s, HEAD, 0.3, 0.22, x * 0.76, 0.84, VF - 0.02);
    across(s, turn(x), 0.08, 0.22, x * 0.93, 0.84, VF - 0.02);
    across(s, TAIL, 0.12, 0.2, x * 0.9, 0.95, VR + 0.02);
    across(s, BRAKE, 0.12, 0.17, x * 0.9, 1.14, VR + 0.02);
    across(s, turn(x), 0.12, 0.12, x * 0.9, 1.29, VR + 0.02);
  }
  return far(s, m, VAN, 0.985);
}

// ------------------------------------------------------------------ caravan: white with one coloured band
/** The body begins behind the drawbar. */
const [CF, CR] = [-CARAVAN.length / 2 + 1.25, CARAVAN.length / 2];
const SHELL: Outline = [[CR - 0.02, 0.55], [CR, 1.3], [CR - 0.15, 2.3], [CR - 0.5, CARAVAN.height], [CF + 0.7, CARAVAN.height], [CF + 0.25, 2.2], [CF, 1.15], [CF + 0.05, 0.55]];
const WHITE = MAT.white.clone();
WHITE.name = 'trim';
WHITE.color.set('#e8e8e2');
function caravan(): THREE.Group {
  const s = new Sketch();
  const e = 0.06;
  const shell = SHELL.map(([z, y]): [number, number] => [z + (z < 0 ? e : -e), y + (y < 1 ? e : y > 2.4 ? -e : 0)]);
  s.slab(WHITE, shell, 2.2, 0, e);
  for (const x of [-1, 1]) {
    s.box(COL, [0.012, 0.16, CR - CF - 0.2], [x * 1.104, 1.05, (CF + CR) / 2]);
    for (const [z, w] of [[CF + 1.15, 1.0], [CR - 0.95, 1.0]] as const) s.box(MAT.darkGlass, [0.02, 0.6, w], [x * 1.102, 1.72, z], undefined, 0.009);
    s.slab(WHITE, [[CARAVAN.axles[0]! - 0.42, 0.5], [CARAVAN.axles[0]! - 0.3, 0.78], [CARAVAN.axles[0]! + 0.3, 0.78], [CARAVAN.axles[0]! + 0.42, 0.5]], 0.05, x * 1.12)
      .tube(MAT.frame, [x * 0.55, 0.45, CF + 0.3], [0, 0.45, CARAVAN.pin! + 0.15], 0.035, 8)
      .box(TAIL, [0.13, 0.2, 0.03], [x * 0.96, 0.85, CR], undefined, 0.01).box(BRAKE, [0.13, 0.16, 0.03], [x * 0.96, 1.04, CR + 0.005], undefined, 0.01).box(turn(x), [0.13, 0.12, 0.03], [x * 0.96, 1.19, CR + 0.01], undefined, 0.01);
  }
  s.box(MAT.black, [0.012, 1.75, 0.012], [1.106, 1.45, 0.45]).box(MAT.black, [0.012, 1.75, 0.012], [1.106, 1.45, 1.05]).box(MAT.black, [0.012, 0.012, 0.6], [1.106, 2.32, 0.75])
    .box(MAT.darkGlass, [1.7, 0.62, 0.02], [0, 1.72, CF + 0.115], [0.235, 0, 0], 0.009).box(MAT.darkGlass, [1.5, 0.6, 0.02], [0, 1.78, CR - 0.065], [-0.15, 0, 0], 0.009)
    .box(MAT.plate, [0.52, 0.11, 0.01], [0, 0.8, CR + 0.005]).box(MAT.frame, [0.1, 0.1, 0.3], [0, 0.45, CARAVAN.pin! + 0.1], undefined, 0.03).tube(MAT.dullSteel, [0.12, 0.15, CF - 0.5], [0.12, 0.8, CF - 0.5], 0.025, 8)
    .box(WHITE, [1.2, 0.3, 0.45], [0, 0.68, CF - 0.18], undefined, 0.05).box(SHADE, [0.6, 0.09, 0.6], [0, CARAVAN.height + 0.03, 0.4], undefined, 0.03);
  return near(s, CARAVAN, { width: 0.18, twin: () => false, x: 1.0 });
}
function farCaravan(): THREE.Group {
  const [s, m] = [new Sketch(), new Maker()];
  const white = '#e8e8e2';
  const inside: P3 = [0, 1.5, (CF + CR) / 2];
  const n = SHELL.length;
  SHELL.forEach(([z, y], i) => {
    const [z2, y2] = SHELL[(i + 1) % n]!;
    m.face([[-1.1, y, z], [1.1, y, z], [1.1, y2, z2], [-1.1, y2, z2]], white, inside);
  });
  for (const x of [-1, 1]) {
    for (const [i, j, k, l] of [[7, 0, 1, 6], [6, 1, 2, 5], [5, 2, 3, 4]] as const) m.face([i, j, k, l].map((q): P3 => [x * 1.1, SHELL[q]![1], SHELL[q]![0]]) as [P3, P3, P3, P3], white, inside);
    s.add(COL, new THREE.PlaneGeometry(CR - CF - 0.2, 0.16), [x * 1.11, 1.05, (CF + CR) / 2], [0, (x * Math.PI) / 2, 0]);
    m.face([[x * 1.11, 1.42, CF + 0.5], [x * 1.11, 1.42, CR - 0.45], [x * 1.11, 2.02, CR - 0.45], [x * 1.11, 2.02, CF + 0.5]], '#15191c', inside);
    across(s, TAIL, 0.13, 0.2, x * 0.96, 0.85, CR + 0.02);
    across(s, BRAKE, 0.13, 0.16, x * 0.96, 1.04, CR + 0.02);
    across(s, turn(x), 0.13, 0.12, x * 0.96, 1.19, CR + 0.02);
  }
  m.face([[-0.75, 1.5, CR + 0.0], [0.75, 1.5, CR + 0.0], [0.75, 2.05, CR - 0.08], [-0.75, 2.05, CR - 0.08]], '#15191c', inside);
  m.box(-0.06, 0.38, CARAVAN.pin! - 0.05, 0.06, 0.5, CF + 0.1, '#2b2d30');
  return far(s, m, CARAVAN, 1.115);
}

export const COACH_SHAPES = {
  [COACH.id]: () => ({ near: coach(), far: farCoach() }),
  [VAN.id]: () => ({ near: van(), far: farVan() }),
  [CARAVAN.id]: () => ({ near: caravan(), far: farCaravan() }),
};
