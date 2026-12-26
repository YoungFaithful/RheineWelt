// City bus, made here: one curved body per part with the windows, doors, lamps and flaps cut into it, and an inside
// one can sit in. Silver flanks, red face, all black from the windows up to the roof (owner, 2026-12-22, and photographs
// of the time, docs/research/public-transport-looks.md); no emblem.
import * as THREE from 'three';
import { isOn } from '../../core/switches';
import { GAP } from '../coachwork';
import { CarGlass, CarMetal, carPaint } from '../paint';
import { even, oval, rect, rounded, run, shellSteps, strip, type Bend, type Cut, type P2, type Steps } from '../shell';
import { MAT, type Sketch, type V3 } from '../sketch';
import type { VehicleView } from '../view';
import { both, one } from './car-parts';

const two = THREE.DoubleSide; // the inside of the walls is seen as well
export const SILVER = carPaint(0xb2b6b9, true);
export const RED = Object.assign(carPaint(0xc0141b, false), { name: 'livery', userData: {} });
const BAND = new CarMetal({ name: 'trim', color: 0x0b0c0e, roughness: 0.1, side: two });
const RUBBER = new THREE.MeshStandardMaterial({ name: 'plastic', color: 0x131416, roughness: 0.85, side: two });
const SCREEN = new CarGlass({ name: 'glass', color: 0x101719, roughness: 0.03, transparent: true, opacity: 0.14, depthWrite: false, side: two });
const PANE = new CarGlass({ name: 'glass', color: 0x0c1213, roughness: 0.03, transparent: true, opacity: 0.38, depthWrite: false, side: two });
const LINING = new THREE.MeshStandardMaterial({ color: 0x8f9290, roughness: 0.8, side: two });
const CEILING = new THREE.MeshStandardMaterial({ color: 0xc4c4bd, roughness: 0.75, side: two });
const FLOOR = new THREE.MeshStandardMaterial({ color: 0x33363a, roughness: 0.92 });
const CLOTH = new THREE.MeshStandardMaterial({ color: 0x1c3f86, roughness: 0.97 });
const PIPING = new THREE.MeshStandardMaterial({ color: 0x9b2a22, roughness: 0.95 });
const SHELL = new THREE.MeshStandardMaterial({ color: 0x5d6267, roughness: 0.6 });
const POLE = new CarMetal({ color: 0xe0a01a, roughness: 0.32 });
export const DOTS = new THREE.MeshStandardMaterial({ color: 0x3a2000, roughness: 0.6, emissive: 0xff8a10, emissiveIntensity: 2.2, side: two });
const DIAL = new THREE.MeshStandardMaterial({ color: 0x0a0a0a, roughness: 0.4, emissive: 0xcfe6ff, emissiveIntensity: 0.35 });

const HALF = 1.265;
const [SILL, EDGE, CROWN] = [0.32, 2.88, 0.13];
/** Black band along the windows, and the panes in it. */
const [BAND0, BAND1, PANE0, PANE1] = [1.17, 2.79, 1.24, 2.4];
const FLOOR_Y = 0.38;

export interface Section {
  /** Front and rear end, z. */
  z0: number;
  z1: number;
  /** 'cab' = windscreen, 'tail' = rear wall, 'open' = joined to the other part. */
  front: 'cab' | 'open';
  rear: 'tail' | 'open';
  /** Middle of the doors on the right. */
  doors: readonly number[];
  axles: readonly number[];
  radius: number;
  line: string;
  to: string;
}
export interface BusLamps {
  head: THREE.MeshStandardMaterial;
  tail: THREE.MeshStandardMaterial;
  brake: THREE.MeshStandardMaterial;
}

const pinch = (away: number, reach: number): number => Math.max(0, 1 - away / reach) ** 2;

function bendOf(o: Section): Bend {
  const wall = (b: number): number => (b < 0.06 ? 0.985 + b * 0.25 : b < 0.86 ? 1 : 1 - 0.115 * ((b - 0.86) / 0.14) ** 2.4);
  return (a, b, c) => {
    const z = o.z0 + (o.z1 - o.z0) * c;
    const y = SILL + (EDGE - SILL) * b;
    let half = HALF * wall(b);
    let push = 0;
    if (o.front === 'cab') {
      half -= 0.17 * pinch(z - o.z0, 0.3);
      const lean = 0.05 * Math.max(0, 0.62 - y) + 0.075 * Math.max(0, y - 1.1) + 0.5 * Math.max(0, y - 2.6) ** 1.6;
      push += (lean + 0.1 * a * a + 0.09 * a ** 8) * Math.max(0, 1 - (z - o.z0) / 0.9);
    }
    if (o.rear === 'tail') {
      half -= 0.13 * pinch(o.z1 - z, 0.24);
      push -= (0.02 * Math.max(0, y - 1.4) + 0.4 * Math.max(0, y - 2.6) ** 1.6 + 0.05 * a * a + 0.06 * a ** 8) * Math.max(0, 1 - (o.z1 - z) / 0.7);
    }
    return [a * half, y + (b === 1 ? CROWN * (1 - Math.abs(a) ** 3.2) : 0), z + push];
  };
}

/** Text as lit dots, 5 × 7 to a letter. `right` and `down` = steps of one dot in space. */
const FONT: Record<string, string> = {
  A: '01110100011000111111100011000110001', B: '11110100011000111110100011000111110', E: '11111100001000011110100001000011111', H: '10001100011000111111100011000110001',
  N: '10001110011010110011100011000110001', R: '11110100011000111110101001001010001', S: '01111100001000001110000010000111110', T: '11111001000010000100001000010000100',
  '0': '01110100011001110101110011000101110', '3': '11111000100010000010000011000101110', '7': '11111000010001000100010000100001000', '8': '01110100011000101110100011000101110', '9': '01110100011000101111000010001001100', '1': '00100011000010000100001000010001110', '2': '01110100010000100010001000100011111', '5': '11111100001111000001000011000101110',
};
export function lettering(s: Sketch, mat: THREE.Material, text: string, from: V3, right: V3, down: V3): void {
  const [r, d] = [new THREE.Vector3(...right), new THREE.Vector3(...down)];
  const spot: number[] = [];
  [...text].forEach((ch, n) =>
    [...(FONT[ch] ?? '')].forEach((on, i) => {
      if (on !== '1') return;
      const at = (u: number, v: number): THREE.Vector3 => new THREE.Vector3(...from).addScaledVector(r, n * 6 + (i % 5) + u).addScaledVector(d, Math.floor(i / 5) + v);
      const [a, b, c, e] = [at(0.1, 0.1), at(0.9, 0.1), at(0.9, 0.9), at(0.1, 0.9)];
      for (const p of [a, c, b, a, e, c]) spot.push(p.x, p.y, p.z);
    }),
  );
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(spot, 3));
  g.computeVertexNormals();
  s.add(mat, g);
}

/** Closer together where the body curves: metres from the ends that are round. */
function alongBus(o: Section): number[] {
  const len = o.z1 - o.z0;
  const near = [0, 0.04, 0.09, 0.15, 0.22, 0.3, 0.45, 0.65, 0.9];
  const cab = o.front === 'cab' ? near : [0];
  const tail = o.rear === 'tail' ? near : [0];
  const [a, b] = [cab[cab.length - 1]!, len - tail[tail.length - 1]!];
  return [...cab.slice(0, -1), ...even(a, b, Math.max(2, Math.round((b - a) / 1.1))), ...tail.slice(0, -1).reverse().map((t) => len - t)].map((z) => z / len);
}

/** Middle of the signs of a bus just before their boards, the size and the way they look (turn about the upright): front, beside the door, back. */
export function signPlaces(o: Section): { at: V3; size: P2; turn: number; whole: boolean }[] {
  const bend = bendOf(o);
  const z = (x: number, y: number, end: 0 | 1): number => bend(x / HALF, (y - SILL) / (EDGE - SILL), end)[2];
  const out: ReturnType<typeof signPlaces> = [];
  if (o.front === 'cab') out.push({ at: [0, 2.58, z(0.85, 2.58, 0) + 0.046], size: [1.8, 0.27], turn: Math.PI, whole: true });
  if (o.front === 'cab' && o.doors[0] !== undefined) out.push({ at: [HALF - 0.036, 2.58, o.doors[0] + 1.06], size: [0.48, 0.19], turn: Math.PI / 2, whole: false });
  if (o.rear === 'tail') out.push({ at: [0.56, 2.28, z(0.56, 2.28, 1) - 0.056], size: [0.48, 0.2], turn: 0, whole: false });
  return out;
}

/** How far forward the middle of the front stands at this height. */
export const busNose = (o: Section, y: number): number => bendOf(o)(0, (y - SILL) / (EDGE - SILL), 0)[2];

/** One part of a bus; the ones in the street have dark windows and nothing `within`. */
export const busSection = (s: Sketch, o: Section, lamps: BusLamps, within = true): void => run(busSteps(s, o, lamps, within));

export function* busSteps(s: Sketch, o: Section, lamps: BusLamps, within = true): Steps {
  const { z0, z1 } = o;
  const bend = bendOf(o);
  const cuts: Cut[] = [];
  const side = (shape: readonly P2[], mat: THREE.Material | null, only?: 1 | -1): void => void cuts.push({ face: 'side', shape, mat, ...(only && { only }) });
  const line = (p: P2, q: P2, only?: 1 | -1, w = 0.009): void => side(strip(p, q, w), GAP, only);

  // ---- sides: silver flank with its flaps, black from the windows up to the edge of the roof
  const cab = o.front === 'cab';
  side(rect(z0 - 1, 0.1, z1 + 1, 0.385), RUBBER);
  for (let z = z0 + 1.7; z < z1 - 0.5; z += 1.36) line([z, 0.385], [z, BAND0]);
  line([z0 - 1, 0.8], [z1 + 1, 0.8]);
  side(rect(z0 - 1, BAND0, z1 + 1, BAND1), BAND);
  line([z0 - 1, 2.44], [z1 + 1, 2.44], undefined, 0.006);
  if (cab) {
    // the red face comes a hand's breadth round the corner
    side(rect(z0 - 1, 0, z0 + 0.34, 3), RED);
    side(rect(z0 - 1, 0, z0 + 0.62, 0.56), BUMPER);
    line([z0 + 0.34, 0.56], [z0 + 0.34, 2.9]);
  }
  const panes = (from: number, to: number, only: 1 | -1): void => {
    if (to - from < 0.35) return;
    const n = Math.max(1, Math.round((to - from) / 1.42));
    for (let i = 0; i < n; i++) {
      const [a, b] = [from + ((to - from) * i) / n + 0.035, from + ((to - from) * (i + 1)) / n - 0.035];
      side(rect(a, PANE0, b, PANE1, 0.06), PANE, only);
      if (i % 2 === 0 && b - a > 0.9) for (const y of [2.1, 2.12]) side(rect(a, y, b, y + 0.012), RUBBER, only); // a window that tilts
    }
  };
  const [w0, w1] = [cab ? z0 + 1.42 : z0 + 0.06, o.rear === 'tail' ? z1 - 0.5 : z1 - 0.06];
  panes(w0, w1, -1);
  if (cab) side(rounded([[z0 + 0.42, 1.0], [z0 + 1.35, 1.0], [z0 + 1.35, PANE1], [z0 + 0.4, PANE1]], 0.06), PANE, -1); // the driver's window
  let from = w0;
  for (const d of o.doors) {
    panes(from, d - 0.72, 1);
    from = d + 0.72;
    side(rect(d - 0.66, 0.34, d + 0.66, 2.56, 0.03), RUBBER, 1);
    for (const m of [-0.325, 0.325]) {
      side(rect(d + m - 0.305, 0.37, d + m + 0.305, 2.53, 0.03), BAND, 1);
      side(rect(d + m - 0.25, 0.5, d + m + 0.25, 2.46, 0.05), PANE, 1);
    }
  }
  panes(from, w1, 1);
  for (const z of o.axles) side(oval(z, o.radius, o.radius + 0.115, o.radius + 0.1, 44), null);
  for (let z = z0 + 2.2; z < z1 - 0.8; z += 2.6) if (o.axles.every((q) => Math.abs(q - z) > 0.8) && o.doors.every((q) => Math.abs(q - z) > 0.85)) side(rect(z, 0.73, z + 0.12, 0.775, 0.01), MAT.lampAmber);

  // ---- front
  if (cab) {
    cuts.push(one('front', rect(-2, 0, 2, 3), RED), one('front', rect(-1.07, 1.0, 1.07, 2.77, 0.1), BAND), one('front', rect(-1.03, 1.05, 1.03, 2.36, 0.09), SCREEN), one('front', rect(-0.93, 2.42, 0.93, 2.74, 0.04), SCREEN));
    // dark bumper, its upper edge running down from the lamps to the plate
    cuts.push(one('front', rect(-2, 0, 2, 0.5), BUMPER), ...both('front', [[0.46, 0.4], [2, 0.4], [2, 0.6], [0.62, 0.6]], BUMPER), one('front', strip([-0.44, 0.93], [0.44, 0.93], 0.008), GAP));
    const lamp: P2[] = rounded([[0.68, 0.555], [1.3, 0.555], [1.3, 0.75], [0.8, 0.74]], 0.035);
    cuts.push(...both('front', grown(lamp, 0.012), RUBBER), ...both('front', lamp, LENS));
    cuts.push(...both('front', oval(0.83, 0.65, 0.068), CHROMED), ...both('front', oval(0.83, 0.65, 0.056), lamps.head), ...both('front', oval(0.97, 0.655, 0.064), CHROMED), ...both('front', oval(0.97, 0.655, 0.052), lamps.head));
    side(rounded([[z0 - 1, 0.555], [z0 + 0.3, 0.57], [z0 + 0.27, 0.74], [z0 - 1, 0.75]], 0.03), MAT.lampAmber);
    cuts.push(...both('front', oval(0.78, 0.43, 0.062), RUBBER), ...both('front', oval(0.78, 0.43, 0.05), LENS), one('front', rect(-0.3, 0.38, 0.3, 0.5, 0.02), GAP));
  }
  // ---- rear: engine lid with its grille, window above, lamps in two columns
  if (o.rear === 'tail') {
    cuts.push(one('rear', rect(-2, 0, 2, 0.5), BUMPER), one('rear', rect(-2, 1.5, 2, BAND1), BAND), one('rear', rect(-0.9, 1.6, 0.9, 2.42, 0.07), PANE));
    cuts.push(one('rear', rect(-0.8, 0.86, 0.8, 1.42, 0.03), GAP), one('rear', rect(-0.79, 0.87, 0.79, 1.41, 0.03), SILVER), one('rear', rect(-0.7, 0.92, 0.7, 1.16, 0.02), RUBBER));
    for (const y of [0.955, 0.995, 1.035, 1.075, 1.115]) cuts.push(one('rear', strip([-0.68, y], [0.68, y], 0.014), MAT.dullSteel));
    cuts.push(one('rear', strip([-2, 0.5], [2, 0.5], 0.012), GAP), one('rear', rect(-0.28, 0.6, 0.28, 0.74, 0.02), GAP));
    cuts.push(...both('rear', rect(0.86, 0.6, 1.07, 1.46, 0.05), RUBBER));
    for (const [y, mat] of [[0.71, lamps.tail], [0.885, lamps.brake], [1.06, MAT.lampAmber], [1.235, MAT.lampWhite], [1.385, lamps.tail]] as const) cuts.push(...both('rear', oval(0.965, y, 0.074, 0.074, 28), CHROMED), ...both('rear', oval(0.965, y, 0.066, 0.066, 28), mat));
    cuts.push(...both('rear', rect(0.7, 2.6, 0.94, 2.66, 0.015), lamps.brake));
  }
  if (o.front === 'open') cuts.push(one('front', rect(-1.02, 0.36, 1.02, 2.72), null));
  if (o.rear === 'open') cuts.push(one('rear', rect(-1.02, 0.36, 1.02, 2.72), null));

  const across = [0.25, 0.5, 0.7, 0.82, 0.9, 0.95, 0.98, 1];
  yield* shellSteps(s, { bend, a: [...across.map((v) => -v).reverse(), 0, ...across], b: [0, 0.03, 0.06, 0.2, 0.4, 0.6, 0.86, 0.885, 0.91, 0.935, 0.96, 0.98, 1], c: alongBus(o), mat: SILVER, cuts, crease: 50 });

  yield;
  outside(s, o, bend);
  if (within) inside(s, o);
}

const BUMPER = new THREE.MeshStandardMaterial({ name: 'plastic', color: 0x2a2c2f, roughness: 0.6, side: two });
const LENS = new CarMetal({ color: 0x9aa3a8, roughness: 0.05, metalness: 0.7 });
const CHROMED = new CarMetal({ name: 'chrome', color: 0xd9dcde, roughness: 0.08, metalness: 1 });
const grown = (shape: readonly P2[], by: number): P2[] => {
  const [u, v] = [shape.reduce((a, p) => a + p[0], 0) / shape.length, shape.reduce((a, p) => a + p[1], 0) / shape.length];
  return shape.map((p) => {
    const l = Math.hypot(p[0] - u, p[1] - v);
    return [p[0] + ((p[0] - u) / l) * by, p[1] + ((p[1] - v) / l) * by] as const;
  });
};

/** Everything that stands on the body: wheel houses, mirrors, wipers, roof boxes, plates, displays. */
function outside(s: Sketch, o: Section, bend: Bend): void {
  const { z0, z1, radius: r } = o;
  const mid = (z0 + z1) / 2;
  s.box(MAT.bellows, [2.2, 0.12, z1 - z0 - 0.5], [0, 0.3, mid]);
  for (const z of o.axles) {
    const R = r + 0.1;
    const span = Math.PI + 0.5;
    for (const x of [-1, 1]) {
      s.add(RUBBER, new THREE.CylinderGeometry(R + 0.012, R + 0.012, 0.62, 28, 1, true, -0.25, span).rotateZ(Math.PI / 2), [x * 0.94, r, z]);
      s.add(RUBBER, new THREE.CircleGeometry(R + 0.012, 28, -0.25, span).rotateY(Math.PI / 2), [x * 0.63, r, z]);
      s.pipe(RUBBER, Array.from({ length: 19 }, (_, i): V3 => [x * (HALF - 0.004), r + Math.sin(-0.2 + ((Math.PI + 0.4) * i) / 18) * (r + 0.1), z - Math.cos(-0.2 + ((Math.PI + 0.4) * i) / 18) * (r + 0.115)]), 0.016, 6);
    }
    s.drum(MAT.frame, 0.09, 1.9, [0, r, z], 10);
  }
  // cooling unit and hatches
  const units: [number, number][] = o.front === 'cab' ? [[z0 + 2.6, 1.9], [z1 - 1.8, 0.8]] : [[z0 + 1.6, 0.8], [z1 - 1.9, 1.7]];
  for (const [z, l] of units) {
    s.box(SILVER, [1.7, 0.2, l], [0, 3.06, z], undefined, 0.09);
    if (l > 1) for (const x of [-0.42, 0.42]) s.add(MAT.black, new THREE.CylinderGeometry(0.25, 0.25, 0.012, 24), [x, 3.166, z]);
  }
  const at = (x: number, y: number, end: 0 | 1): number => {
    let a = 0;
    for (let i = 0; i < 8; i++) a += (x - bend(a, (y - SILL) / (EDGE - SILL), end)[0]) / HALF;
    return bend(a, (y - SILL) / (EDGE - SILL), end)[2];
  };
  if (o.front === 'cab') {
    const z = (x: number, y: number): number => at(x, y, 0);
    s.box(MAT.plate, [0.52, 0.11, 0.012], [0, 0.44, z(0, 0.44) - 0.008]);
    // two wipers that lie on the screen
    for (const [x, l] of [[-0.86, 0.95], [0.12, 0.95]] as const) {
      const [p, q]: [V3, V3] = [[x, 1.06, z(x, 1.06) - 0.03], [x + l * 0.75, 1.55, z(x + l * 0.75, 1.55) - 0.035]];
      s.tube(MAT.black, p, q, 0.012, 6).drum(MAT.black, 0.03, 0.05, p, 10);
      s.tube(MAT.bellows, [q[0] - 0.42, 1.3, z(q[0] - 0.42, 1.3) - 0.016], [q[0] + 0.32, 1.78, z(q[0] + 0.32, 1.78) - 0.016], 0.012, 5);
    }
    // mirrors on their arms, hanging from the corners of the roof
    for (const x of [-1, 1]) {
      s.pipe(MAT.black, [[x * 1.05, 2.66, z0 + 0.22], [x * 1.2, 2.7, z0 - 0.02], [x * 1.33, 2.62, z0 - 0.14], [x * 1.36, 2.4, z0 - 0.16]], 0.02, 8);
      s.box(MAT.black, [0.24, 0.46, 0.12], [x * 1.37, 2.14, z0 - 0.17], [0, x * 0.14, 0], 0.05).box(MAT.darkGlass, [0.2, 0.28, 0.006], [x * 1.362, 2.2, z0 - 0.108], [0, x * 0.14, 0]).box(MAT.darkGlass, [0.2, 0.11, 0.006], [x * 1.362, 1.98, z0 - 0.108], [0, x * 0.14, 0]);
    }
    // number and destination behind their own glass
    const step = 0.0205;
    const text = `${o.line} ${o.to}`;
    const wide = (text.length * 6 - 1) * step;
    const back = z(0.85, 2.58) + 0.05;
    s.box(MAT.bellows, [1.84, 0.28, 0.02], [0, 2.58, back + 0.03]);
    lettering(s, DOTS, text, [wide / 2, 2.58 + 3.5 * step * 1.15, back], [-step, 0, 0], [0, -step * 1.15, 0]); // seen from the front its right is on the left
  }
  // number beside the front door, and at the back
  if (o.front === 'cab' && o.doors[0] !== undefined) {
    const z = o.doors[0] + 0.86;
    s.box(MAT.bellows, [0.02, 0.2, 0.5], [HALF - 0.05, 2.58, z + 0.2]);
    lettering(s, DOTS, o.line, [HALF + 0.003, 2.66, z + 0.4], [0, 0, -0.022], [0, -0.022, 0]);
  }
  if (o.rear === 'tail') {
    s.box(MAT.bellows, [0.5, 0.22, 0.02], [0.56, 2.28, at(0.56, 2.28, 1) - 0.07]);
    lettering(s, DOTS, o.line, [0.39, 2.36, at(0.56, 2.28, 1) - 0.055], [0.021, 0, 0], [0, -0.023, 0]);
    s.box(MAT.plate, [0.52, 0.11, 0.012], [0, 0.67, at(0, 0.67, 1) + 0.008]).tube(MAT.dullSteel, [-0.75, 0.3, z1 - 0.5], [-0.75, 0.3, z1 - 0.02], 0.05, 12);
  }
}

function seat(s: Sketch, x: number, z: number, y: number, back = false): void {
  const d = back ? -1 : 1;
  s.box(SHELL, [0.43, 0.05, 0.42], [x, y, z]).box(CLOTH, [0.4, 0.07, 0.39], [x, y + 0.045, z], undefined, 0.03, 1)
    .box(SHELL, [0.43, 0.66, 0.04], [x, y + 0.37, z + d * 0.245], [d * -0.16, 0, 0], 0.018, 1).box(CLOTH, [0.4, 0.58, 0.05], [x, y + 0.38, z + d * 0.21], [d * -0.16, 0, 0], 0.022, 1)
    .box(PIPING, [0.36, 0.05, 0.054], [x, y + 0.56, z + d * 0.238], [d * -0.16, 0, 0])
    .tube(POLE, [x - 0.17, y + 0.73, z + d * 0.3], [x + 0.17, y + 0.73, z + d * 0.3], 0.013, 6).tube(POLE, [x - 0.17, y + 0.66, z + d * 0.29], [x - 0.17, y + 0.735, z + d * 0.3], 0.013, 6).tube(POLE, [x + 0.17, y + 0.66, z + d * 0.29], [x + 0.17, y + 0.735, z + d * 0.3], 0.013, 6);
}

function inside(s: Sketch, o: Section): void {
  const { z0, z1 } = o;
  const cab = o.front === 'cab';
  const [f0, f1] = [cab ? z0 + 0.3 : z0, o.rear === 'tail' ? z1 - 0.32 : z1];
  const mid = (f0 + f1) / 2;
  s.box(FLOOR, [2.42, 0.05, f1 - f0], [0, FLOOR_Y, mid]).box(CEILING, [2.0, 0.03, f1 - f0 - (cab ? 0.35 : 0)], [0, 2.78, mid + (cab ? 0.17 : 0)]);
  for (const x of [-1, 1]) {
    s.box(CEILING, [0.36, 0.03, f1 - f0 - (cab ? 0.35 : 0)], [x * 1.08, 2.68, mid + (cab ? 0.17 : 0)], [0, 0, x * -0.6]);
    s.box(TUBE, [0.12, 0.02, f1 - f0 - 1], [x * 0.62, 2.762, mid]);
    // lining below the windows, open where doors and wheels are
    let from = cab ? z0 + 1.42 : f0;
    const open: P2[] = [...(x > 0 ? o.doors.map((d) => [d - 0.7, d + 0.7] as const) : []), ...o.axles.map((q) => [q - o.radius - 0.16, q + o.radius + 0.16] as const)];
    for (const [to, next] of [...open.sort((p, q) => p[0] - q[0]), [f1, f1] as const]) {
      if (to - from > 0.05) s.box(LINING, [0.03, PANE0 - FLOOR_Y, to - from], [x * 1.215, (PANE0 + FLOOR_Y) / 2, (from + to) / 2]).box(MAT.black, [0.07, 0.03, to - from], [x * 1.2, PANE0, (from + to) / 2], undefined, 0.012);
      from = next;
    }
    // rails to hold on to
    s.tube(POLE, [x * 0.55, 2.42, (cab ? z0 + 1.7 : f0 + 0.2)], [x * 0.55, 2.42, f1 - 0.4], 0.016, 8);
  }
  for (const d of o.doors) for (const z of [d - 0.74, d + 0.74]) if (!cab || z > z0 + 0.9) s.tube(POLE, [0.86, FLOOR_Y, z], [0.86, 2.7, z], 0.018, 8).tube(POLE, [0.86, 1.25, z], [1.2, 1.25, z], 0.014, 8);
  // boxes over the wheels: a lid and an inner wall, the wheel stands below
  for (const z of o.axles) for (const x of [-1, 1]) s.box(LINING, [0.62, 0.05, (o.radius + 0.15) * 2], [x * 0.9, o.radius * 2 + 0.15, z], undefined, 0.02).box(LINING, [0.03, o.radius * 2 - 0.22, (o.radius + 0.15) * 2], [x * 0.6, o.radius + 0.26, z]);
  // seats in pairs, facing forwards; on the wheel boxes they stand higher
  const seatsFrom = cab ? z0 + 2.15 : z0 + 0.55;
  for (let z = seatsFrom; z < f1 - 0.45; z += 0.8) {
    for (const x of [-1, 1]) {
      if (x > 0 && o.doors.some((d) => Math.abs(z - d) < 1.0)) continue;
      const high = o.axles.some((q) => Math.abs(q - z) < o.radius + 0.35) ? 0.98 : 0.8;
      for (const q of [0.98, 0.54]) seat(s, x * q, z, high);
      if (high < 0.9) s.box(MAT.dullSteel, [0.05, high - FLOOR_Y, 0.06], [x * 0.76, (high + FLOOR_Y) / 2, z]);
      else s.box(LINING, [0.94, 0.2, 0.5], [x * 0.77, high - 0.12, z], undefined, 0.03);
      if (Math.round((z - seatsFrom) / 0.8) % 2 === 0) s.tube(POLE, [x * 0.34, FLOOR_Y, z + 0.28], [x * 0.34, 2.42, z + 0.28], 0.016, 8).tube(POLE, [x * 0.34, 2.42, z + 0.28], [x * 0.55, 2.42, z + 0.28], 0.014, 8);
    }
  }
  if (o.rear === 'tail') s.box(LINING, [2.3, 0.95, 0.05], [0, 0.9, f1 - 0.06]);
  if (isOn('carInteriors')) fittings(s, o, f0, f1);
}

/** What makes a bus out of a room with seats: loops to hold on to, stop buttons, ticket stamps, a bin, door leaves with their rods, edges of the floor, hatches. */
function fittings(s: Sketch, o: Section, f0: number, f1: number): void {
  const cab = o.front === 'cab';
  for (const x of [-1, 1]) {
    for (let z = (cab ? o.z0 + 2.3 : f0 + 0.5); z < f1 - 0.7; z += 0.62) {
      s.box(MAT.black, [0.012, 0.16, 0.026], [x * 0.55, 2.33, z]).tube(POLE, [x * 0.55 - 0.06, 2.15, z], [x * 0.55 + 0.06, 2.15, z], 0.011, 6)
        .tube(POLE, [x * 0.55 - 0.06, 2.15, z], [x * 0.55, 2.255, z], 0.008, 5).tube(POLE, [x * 0.55 + 0.06, 2.15, z], [x * 0.55, 2.255, z], 0.008, 5);
    }
    // the row of panels over the windows, with the slot the air comes out of
    s.box(MAT.black, [0.012, 0.022, f1 - f0 - (cab ? 1.6 : 0.3)], [x * 1.02, 2.62, (f0 + f1) / 2 + (cab ? 0.6 : 0)], [0, 0, x * -0.6]);
    for (let z = f0 + 1.4; z < f1 - 0.4; z += 1.42) s.box(SHELL, [0.3, 0.036, 0.008], [x * 1.075, 2.678, z], [0, 0, x * -0.6]);
  }
  for (const d of o.doors) {
    for (const z of [d - 0.74, d + 0.74]) if (!cab || z > o.z0 + 0.9) s.box(SHELL, [0.05, 0.13, 0.05], [0.86, 1.42, z], undefined, 0.014, 1).add(PIPING, new THREE.CylinderGeometry(0.017, 0.019, 0.014, 14).rotateZ(Math.PI / 2), [0.829, 1.44, z]);
    s.box(POLE, [0.05, 0.006, 1.0], [1.13, FLOOR_Y + 0.027, d + (cab && d < o.z0 + 1.6 ? 0.15 : 0)]).box(LINING, [0.16, 0.14, 1.36], [1.12, 2.62, d], undefined, 0.03, 1);
    for (const m of [-0.6, -0.05, 0.05, 0.6]) if (!cab || d + m > o.z0 + 0.95) s.tube(POLE, [1.17, 0.75, d + m], [1.17, 1.9, d + m], 0.013, 6);
  }
  // the stamp for the tickets on the first free pole, a bin, the hammer beside a window, hatches in the roof
  const stamp = (o.doors[0] ?? f0 + 1.5) + 0.74;
  s.box(PIPING, [0.12, 0.24, 0.1], [0.86, 1.2, stamp + 0.08], undefined, 0.02, 1).box(MAT.black, [0.08, 0.012, 0.012], [0.86, 1.24, stamp + 0.133]);
  s.box(SHELL, [0.17, 0.3, 0.14], [1.1, 0.66, stamp + 0.12], undefined, 0.02, 1);
  s.box(PIPING, [0.012, 0.05, 0.16], [-1.19, 1.95, (f0 + f1) / 2]);
  for (const z of [f0 + 2.6, f1 - 2.2]) if (z > f0 + 1 && z < f1 - 0.6) s.box(LINING, [0.76, 0.02, 0.76], [0, 2.762, z], undefined, 0.008).box(MAT.black, [0.3, 0.02, 0.03], [0, 2.746, z]);
}
const TUBE = new THREE.MeshStandardMaterial({ color: 0xf4f4ee, roughness: 0.5, emissive: 0xfff4dc, emissiveIntensity: 0.5 });

/** What the lamps on the ceiling light up, and how strongly each thing shows it. */
const LIT = new Map<THREE.Material, number>([[TUBE, 1.6], [CEILING, 0.6], [LINING, 0.5], [CLOTH, 0.6], [SHELL, 0.5], [PIPING, 0.5], [FLOOR, 0.3]]);

/** The light inside goes with the tail lamps, like in the buses of the traffic; every bus has its own. */
export function lightInside(view: VehicleView): VehicleView {
  const own = new Map<THREE.Material, THREE.MeshStandardMaterial>();
  view.root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || Array.isArray(mesh.material) || !LIT.has(mesh.material)) return;
    let m = own.get(mesh.material);
    if (!m) {
      m = (mesh.material as THREE.MeshStandardMaterial).clone();
      if (mesh.material !== TUBE) m.emissive.copy(m.color).multiply(WARM);
      m.emissiveIntensity = 0;
      own.set(mesh.material, m);
    }
    mesh.material = m;
  });
  const strengths = [...own].map(([was, m]) => [m, LIT.get(was)!] as const);
  const lamp = view.setLamp.bind(view);
  view.setLamp = (name, level) => {
    lamp(name, level);
    if (name === 'tail') for (const [m, strong] of strengths) m.emissiveIntensity = level * strong;
  };
  return view;
}
const WARM = new THREE.Color(1, 0.82, 0.56);

/** The driver's place: `wheel` = middle of the steering wheel. */
export function busCab(s: Sketch, z0: number, wheel: V3): void {
  const [wx, wy, wz] = wheel;
  // dashboard: a sloping top right across, the hump with the dials in front of the driver, switches beside
  s.slab(MAT.black, [[z0 + 0.2, 0.4], [z0 + 0.2, 1.06], [z0 + 0.34, 1.08], [z0 + 0.62, 0.98], [z0 + 0.66, 0.86], [z0 + 0.5, 0.4]], 2.2, 0, 0.012)
    .slab(MAT.black, [[z0 + 0.36, 1.0], [z0 + 0.42, 1.2], [z0 + 0.5, 1.21], [z0 + 0.66, 1.05], [z0 + 0.68, 0.92]], 0.66, wx, 0.02)
    .box(SHELL, [0.3, 0.34, 0.5], [wx + 0.52, 0.98, wz + 0.12], undefined, 0.05).box(MAT.black, [0.24, 0.03, 0.4], [wx + 0.52, 1.16, wz + 0.12], [0.1, 0, 0], 0.012);
  const face = (x: number, up: number): V3 => [x, 1.232 - up * 0.16, z0 + 0.52 + up * 0.16];
  const tilt = new THREE.Matrix4().makeRotationX(-Math.PI / 4);
  for (const [x, r] of [[-0.13, 0.062], [0.05, 0.062], [0.19, 0.036], [-0.25, 0.036]] as const) {
    const p = face(wx + x, 0.5);
    s.add(DIAL, new THREE.RingGeometry(r * 0.82, r, 28).applyMatrix4(tilt), p);
    for (let i = 0; i < 9; i++) {
      const a = -0.75 + (i / 8) * (Math.PI + 1.5);
      s.add(DIAL, new THREE.PlaneGeometry(r * 0.2, 0.0035).translate(-r * 0.68, 0, 0).rotateZ(-a).applyMatrix4(tilt), p);
    }
    s.add(PIPING, new THREE.PlaneGeometry(r * 0.66, 0.005).translate(-r * 0.3, 0, 0).rotateZ(0.35).applyMatrix4(tilt), [p[0], p[1] + 0.002, p[2] + 0.002]);
  }
  for (let i = 0; i < 10; i++) s.box(i % 4 === 1 ? PIPING : SHELL, [0.03, 0.012, 0.026], [wx + 0.42 + (i % 5) * 0.046, 1.182, wz + 0.03 + Math.floor(i / 5) * 0.09], undefined, 0.004);
  // ticket printer and the shelf where one pays
  s.box(MAT.black, [0.24, 0.28, 0.2], [wx + 0.62, 1.3, wz - 0.18], [0, -0.35, 0], 0.03).box(DIAL, [0.13, 0.06, 0.004], [wx + 0.6, 1.36, wz - 0.078], [0, -0.35, 0]);
  // steering wheel, low and flat
  const at = new THREE.Matrix4().makeRotationX(-1.05);
  s.add(MAT.black, new THREE.TorusGeometry(0.225, 0.016, 10, 40).applyMatrix4(at), wheel).add(MAT.black, new THREE.CylinderGeometry(0.06, 0.07, 0.05, 20).rotateX(Math.PI / 2).applyMatrix4(at), wheel);
  for (const a of [0.35, Math.PI - 0.35, Math.PI * 1.5]) s.add(MAT.black, new THREE.BoxGeometry(0.17, 0.03, 0.014).translate(0.13, 0, 0).rotateZ(a - Math.PI).applyMatrix4(at), wheel);
  s.tube(MAT.black, [wx, wy - 0.02, wz - 0.02], [wx, 0.5, wz - 0.3], 0.045, 12);
  // seat on its spring, half wall and door of the cab
  const [y, z] = [wy - 0.5, wz + 0.5];
  s.box(MAT.black, [0.4, 0.3, 0.4], [wx, y - 0.24, z], undefined, 0.06).box(CLOTH, [0.52, 0.13, 0.5], [wx, y, z], undefined, 0.05).box(CLOTH, [0.5, 0.72, 0.13], [wx, y + 0.4, z + 0.27], [-0.14, 0, 0], 0.05).box(CLOTH, [0.27, 0.2, 0.1], [wx, y + 0.86, z + 0.34], [-0.1, 0, 0], 0.04);
  s.box(LINING, [0.04, 0.8, 0.95], [wx + 0.72, 0.8, wz + 0.45], undefined, 0.015).box(LINING, [1.06, 1.1, 0.04], [wx - 0.04, 0.93, z + 0.62], undefined, 0.015).box(PANE, [1.02, 0.95, 0.012], [wx - 0.04, 1.96, z + 0.62]);
  s.tube(POLE, [wx + 0.7, FLOOR_Y, z + 0.62], [wx + 0.7, 2.72, z + 0.62], 0.018, 8);
  // blind behind the top of the screen
  s.box(MAT.black, [1.9, 0.14, 0.02], [0, 2.3, z0 + 0.34], [0.09, 0, 0]);
}
