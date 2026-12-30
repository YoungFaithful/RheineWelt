// City buses around 2005: silver, with a red face and a band of windows. One of 12 m and one with
// a joint; the body is the one of the bus one can drive (src/vehicles/models/bus.ts).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { busNose, busSteps, type Section } from '../../vehicles/models/bus';
import { run, type Steps } from '../../vehicles/shell';
import { Sketch } from '../../vehicles/sketch';
import { whitePoints } from '../../vehicles/paint';
import { LAMP, Maker, panes, sorted, upright, within, type Look, type Section as Outline, type Shape, type Station, type Surface } from './maker';
import { LENGTH } from './parts';
import { driverIn, roomOf, seatsIn, type BusSeat } from './room';

const BLACK = '#1b1d1f';
const WHEEL = 0.48;
/** Tyres and rims do not shine like the lacquer. */
const matt = (colour: string): Look => ({ colour, surface: 'wheel' });

interface Plan {
  length: number;
  front: boolean;
  tail: boolean;
  /** Metres behind the front end of this body. */
  doors: number[];
  axles: number[];
}

/** The same from the middle of the body, and where the skin begins and ends. */
function placed({ length, front, tail, doors, axles }: Plan) {
  const half = length / 2;
  return { half, front, tail, doors: doors.map((v) => v - half), axles: axles.map((v) => v - half), from: front ? -half : -half + 0.35, to: tail ? half : half - 0.35 };
}

/** The body of the bus one can drive, in the pieces the street draws it with. */
function* bodyOf(o: Section): Steps<Shape> {
  const lamps = { head: new THREE.MeshStandardMaterial(), tail: new THREE.MeshStandardMaterial(), brake: new THREE.MeshStandardMaterial() };
  const s = new Sketch();
  yield* busSteps(s, o, lamps, false);
  yield;
  const bags: Partial<Record<Surface, THREE.BufferGeometry[]>> = {};
  const meshes: THREE.Mesh[] = [];
  s.build().traverse((q) => void ((q as THREE.Mesh).isMesh && (q as THREE.Mesh).geometry.getAttribute('position').count && meshes.push(q as THREE.Mesh)));
  for (const mesh of meshes) {
    yield;
    const m = mesh.material as THREE.MeshStandardMaterial;
    const surface: Surface = m === lamps.head ? 'lamp' : m === lamps.tail || m === lamps.brake ? 'tail' : m.name === 'glass' ? 'glass' : 'paint';
    const colour = surface === 'glass' ? new THREE.Color('#0d1215') : surface === 'lamp' ? WHITE : surface === 'tail' ? TAIL : m.color;
    const pane = surface === 'glass' ? (m.opacity < 0.3 ? SCREEN : PANE) : 1;
    const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
    for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
    (bags[surface] ??= []).push(coloured(g, () => colour, pane));
  }
  yield;
  return Object.fromEntries(Object.entries(bags).map(([k, list]) => [k, mergeGeometries(list)]));
}

const WHITE = new THREE.Color('#ffffff');
const TAIL = new THREE.Color('#ff2010');
/** How much the tint of the windows covers: the windscreen, all others. */
const [SCREEN, PANE] = [0.26, 0.5];
/** Four numbers a point, as all vehicle paint has them (src/vehicles/paint.ts); the fourth counts in glass only. */
function coloured(g: THREE.BufferGeometry, at: (i: number) => THREE.Color, solid = 1): THREE.BufferGeometry {
  const n = g.getAttribute('position').count;
  const c = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const { r, g: green, b } = at(i);
    c[i * 4] = r;
    c[i * 4 + 1] = green;
    c[i * 4 + 2] = b;
    c[i * 4 + 3] = solid;
  }
  g.setAttribute('color', new THREE.BufferAttribute(c, 4));
  return g;
}

function sectionOf(plan: Plan): Section {
  const { front, tail, doors, axles, from, to } = placed(plan);
  return { z0: from, z1: to, front: front ? 'cab' : 'open', rear: tail ? 'tail' : 'open', doors, axles, radius: WHEEL, line: '', to: '' };
}

function* bus(plan: Plan): Steps<Shape> {
  const { half, front, tail, axles, from, to } = placed(plan);
  const m = new Maker();
  const o = sectionOf(plan);
  if (front) {
    // line and destination before the dark glass over the windscreen
    const [low, high] = [busNose(o, 2.44) - 0.02, busNose(o, 2.72) - 0.02];
    m.face([[0.9, 2.44, low], [-0.9, 2.44, low], [-0.9, 2.72, high], [0.9, 2.72, high]], { colour: '#ffffff', surface: 'display' }, [0, 2.58, from + 3]);
    m.plate(0.74, 0.86, busNose(o, 0.86), 0.4, 0.118, 'number', '#f2f2ee');
    for (const side of [-1, 1]) m.label(side, 1.272, 2.57, from + 1.9, 1.24, 0.24, 'name', '#ffffff');
  } else {
    m.cap(ENDS, upright(from), 1.1, 1, () => BLACK);
    bellows(m, -half - 0.05, from);
  }
  if (!tail) {
    m.cap(ENDS, upright(to), 1.1, -1, () => BLACK);
    bellows(m, to, half + 0.05);
  }
  for (const z of axles) for (const x of [-1.12, 1.12]) {
    const out = Math.sign(x);
    // a matt tyre, a rim of painted steel with a deep bowl, hub and nuts
    m.drum(x, WHEEL, z, WHEEL, 0.28, 'x', matt('#0b0b0c'), matt('#111213'), 28);
    m.drum(x + out * 0.012, WHEEL, z, 0.29, 0.28, 'x', matt('#4a4e51'), matt('#686d70'), 24);
    m.drum(x + out * 0.016, WHEEL, z, 0.245, 0.28, 'x', matt('#1b1c1e'), matt('#303335'), 24);
    m.drum(x + out * 0.024, WHEEL, z, 0.185, 0.28, 'x', matt('#3c4043'), matt('#585d60'), 20);
    m.drum(x + out * 0.06, WHEEL, z, 0.095, 0.28, 'x', matt('#3c4043'), matt('#4a4e51'), 16);
    for (let k = 0; k < 8; k++) {
      const [y, w] = [WHEEL + Math.sin((k / 8) * 2 * Math.PI) * 0.145, z + Math.cos((k / 8) * 2 * Math.PI) * 0.145];
      const face = x + out * 0.164;
      m.box(Math.min(face, face + out * 0.02), y - 0.014, w - 0.014, Math.max(face, face + out * 0.02), y + 0.014, w + 0.014, matt('#7d8285'));
    }
  }
  const more = m.shape();
  const body = yield* bodyOf(o);
  yield;
  const all: Shape = { ...more, ...body, inside: roomOf(o) };
  if (more.paint && body.paint) {
    const g = more.paint;
    const was = g.getAttribute('color');
    g.deleteAttribute('uv');
    all.paint = mergeGeometries([body.paint, coloured(g, (i) => new THREE.Color(was.getX(i), was.getY(i), was.getZ(i)))]);
  }
  return all;
}
/** The same bus for the distance: flat sides, the same colours in the same places, a fraction of the triangles. */
function farBus(plan: Plan): Shape {
  const { half, front, tail, doors, axles, from, to } = placed(plan);
  const m = new Maker();
  const nose: Station[] = front ? [{ z: from, wide: 0.92, lean: 0.06 }, { z: from + 0.3, wide: 1, lean: 0.02 }] : [upright(from)];
  const start = nose[nose.length - 1]!.z;
  const arches = axles.map((a) => [a - 0.58, a + 0.58] as [number, number]);
  const leaves = doors.map((d) => [d - 0.65, d + 0.65] as [number, number]);
  const windows = panes(start + 0.6, to - 0.3, 1.6, 0.1);
  const at: Station[] = [...nose, ...sorted([...windows, ...arches, ...leaves].flat()).filter((z) => z > start + 0.01 && z < to - 0.01).map(upright), { z: to, wide: tail ? 0.96 : 1, lean: 0 }];
  m.skin(FAR, at, 1.1, (y, z, side) => {
    if (side > 0 && y < 2.4 && within(leaves, z)) return y > 0.4 ? CLOSED : BLACK;
    if (front && z < start) return y < 0.6 ? BLACK : RED;
    if (y < 0.4 || (y < 1.02 && within(arches, z))) return BLACK;
    if (y < 1.25) return SILVER;
    if (y < 2.4 && within(windows, z)) return CLOSED;
    return y < 2.85 ? BLACK : SILVER;
  });
  if (front) {
    m.cap(FAR, nose[0]!, 1.1, 1, (y) => (y < 0.6 ? BLACK : y < 1.02 ? RED : y < 2.4 ? '#343332' : y < 2.85 ? BLACK : RED));
    m.sign(nose[0]!, 1.1, 0.9, 2.44, 2.72, 'display');
    for (const x of [-0.85, 0.85]) {
      m.box(x - 0.14, 0.7, from - 0.02, x + 0.14, 0.82, from + 0.05, LAMP);
      m.box(x * 1.5 - 0.1, 1.85, from - 0.22, x * 1.5 + 0.1, 2.35, from - 0.08, BLACK);
    }
  } else {
    m.cap(FAR, at[0]!, 1.1, 1, () => BLACK);
    m.box(-1.17, 0.42, -half - 0.05, 1.17, 2.86, from, FOLDS);
  }
  m.cap(FAR, at[at.length - 1]!, 1.1, -1, (y) => (!tail || y < 0.4 ? BLACK : y > 1.25 && y < 2.4 ? CLOSED : SILVER));
  if (tail) for (const x of [-1.05, 1.05]) m.box(x - 0.07, 0.95, to - 0.02, x + 0.07, 1.45, to + 0.03, { colour: '#ff2010', surface: 'tail' });
  else m.box(-1.17, 0.42, to, 1.17, 2.86, half + 0.05, FOLDS);
  for (const z of axles) for (const x of [-1.12, 1.12]) {
    m.drum(x, WHEEL, z, WHEEL, 0.28, 'x', matt('#0b0b0c'), matt('#111213'), 12);
    m.drum(x + Math.sign(x) * 0.02, WHEEL, z, 0.28, 0.28, 'x', matt('#4a4e51'), matt('#55595c'), 10);
  }
  const shape = m.shape();
  for (const s of ['paint', 'glass', 'lamp', 'tail'] as const) if (shape[s]) whitePoints(shape[s]);
  return shape;
}
const FAR: Outline = [[1.2, 0.3], [1.26, 0.4], [1.275, 1.02], [1.27, 1.25], [1.26, 2.4], [1.22, 2.85], [1.02, 2.97], [0, 3.02]];
const RED = '#d01a22';
const SILVER = '#b4b7b9';
const FOLDS = '#6d7174';
/** Closed panes, as light as the clear ones look with the room behind them. */
const CLOSED: Look = { colour: '#343332', surface: 'glass' };

/** The windows as one sees them at night: warm light, brighter under the ceiling, seats and people dark before it, no two metres alike.
 *  `cab` = so many metres behind the foremost pane sits the driver of a tram, in the dark behind his wall. */
export function litWindows(glass: THREE.BufferGeometry, cab = 0): THREE.BufferGeometry {
  const g = glass.clone();
  const [p, n] = [g.getAttribute('position') as THREE.BufferAttribute, g.getAttribute('normal')];
  const c = new THREE.Color();
  let front = Infinity;
  if (cab) for (let i = 0; i < p.count; i++) front = Math.min(front, p.getZ(i));
  for (let i = 0; i < p.count; i++) {
    const [y, z] = [p.getY(i), p.getZ(i)];
    const up = Math.min(1, Math.max(0, (y - 0.9) / 1.5));
    const seats = y < 1.55 ? 0.45 + 0.25 * Math.sin(z * 7.1) : 1;
    const strength = (0.07 + 0.3 * up * up) * seats * (0.82 + 0.18 * Math.sin(z * 2.3 + 1) * Math.sin(z * 0.9)) * (cab && z < front + cab ? 0.08 : 1);
    c.setRGB(1, 0.74, 0.42).multiplyScalar(strength);
    (g.getAttribute('color') as THREE.BufferAttribute).setXYZW(i, c.r, c.g, c.b, 1);
    p.setXYZ(i, p.getX(i) + n.getX(i) * 0.006, y + n.getY(i) * 0.006, z + n.getZ(i) * 0.006);
  }
  return g;
}

/** Where two bodies meet. */
const ENDS: Outline = [[1.2, 0.36], [1.24, 1.2], [1.24, 2.7], [1.1, 2.9], [0, 2.98]];

/** Half of the folds between the two bodies. */
function bellows(m: Maker, a: number, b: number): void {
  const n = 6;
  for (let i = 0; i < n; i++) {
    const out = i % 2 ? 1.21 : 1.13;
    m.box(-out, 0.42, a + ((b - a) * i) / n, out, i % 2 ? 2.92 : 2.84, a + ((b - a) * (i + 1)) / n, i % 2 ? '#85898c' : '#55595c');
  }
}

const PLANS = {
  bus: { length: LENGTH.bus, front: true, tail: true, doors: [1.45, 6], axles: [2.7, 8.6] },
  bus_front: { length: LENGTH.bus_front, front: true, tail: false, doors: [1.45, 6], axles: [2.7, 8.6] },
  bus_rear: { length: LENGTH.bus_rear, front: false, tail: true, doors: [2.6], axles: [4.75] },
} satisfies Record<string, Plan>;
const each = <T>(make: (p: Plan) => T): Record<keyof typeof PLANS, () => T> => ({ bus: () => make(PLANS.bus), bus_front: () => make(PLANS.bus_front), bus_rear: () => make(PLANS.bus_rear) });
export const busShapes = each((p) => run(bus(p)));
/** The same in portions: a whole body takes longer than a picture lasts. */
export const busWork: Readonly<Record<string, () => Steps<Shape>>> = each(bus);
/** Who sits in a body of a bus, in its own frame: behind the windows that are clear from near by. */
export const busSeats: Readonly<Record<string, { seats: readonly BusSeat[]; driver: BusSeat | null }>> = Object.fromEntries(Object.entries(PLANS).map(([id, p]) => [id, { seats: seatsIn(sectionOf(p)), driver: driverIn(sectionOf(p)) }]));
export const farBuses: Readonly<Record<string, () => Shape>> = each(farBus);
/** Where the axles of a body are, from its middle, metres; none for what runs on rails. */
export const axlesOf = (id: string): readonly number[] => (id in PLANS ? placed(PLANS[id as keyof typeof PLANS]).axles : []);
/** The simple shape takes over at so many times the distance of a car: the bus is then about 26 drawn pixels high. */
export const FAR_FROM = 3.3;
/** Drawn in full it stays so until it is so much farther away. */
export const FAR_BAND = 1.08;
