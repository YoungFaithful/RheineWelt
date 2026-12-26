// Floats: a farm trailer under a cloth, a figure from the content on top, and the tractor that pulls it. Everything
// faces −z; the wagon's middle is the origin, the ground y = 0.
import * as THREE from 'three';
import type { Sign, Workshop } from '../shared/paint';
import type { Sculpture, Skin } from '../shared/sculpt';

export interface FloatSign extends Sign {
  /** Height in metres; `at` from the middle of the deck; `turn` in degrees, 0 = read from behind (+z). */
  h: number;
  at: readonly number[];
  turn: readonly number[];
}
export interface FloatDef extends Sculpture {
  id: string;
  year: number;
  title: string;
  about: string;
  /** `base` = colour of a box 0.72 m high on the deck that the figure stands on. */
  wagon: { cloth: string; deck: string; length: number; width: number; base?: string };
  signs: FloatSign[];
}

/** Height of the deck. */
export const DECK = 1.18;
/** From the middle of a wagon to the middle of its tractor's rear axle, less half the wagon. */
export const DRAWBAR = 2.5;

const wheel = (w: Workshop, x: number, z: number, r: number, wide: number, rim: string): void => {
  const lie = [0, 0, Math.PI / 2];
  const tyre = new THREE.LatheGeometry([[r * 0.6, -wide / 2], [r * 0.93, -wide / 2], [r, -wide * 0.3], [r, wide * 0.3], [r * 0.93, wide / 2], [r * 0.6, wide / 2]].map(([a, b]) => new THREE.Vector2(a, b)), 24);
  w.add(tyre, '#201f21', [x, r, z], lie);
  w.add(new THREE.CylinderGeometry(r * 0.62, r * 0.62, wide * 0.6, 20), rim, [x, r, z], lie);
  w.add(new THREE.CylinderGeometry(r * 0.2, r * 0.24, wide * 0.85, 10), rim, [x, r, z], lie);
  // lugs
  if (r > 0.6) for (let i = 0; i < 22; i++) {
    const t = (i / 22) * 2 * Math.PI;
    w.add(new THREE.BoxGeometry(wide * 0.55, 0.035, 0.07), '#201f21', [x + (i % 2 ? 0.2 : -0.2) * wide, r + Math.cos(t) * r, z + Math.sin(t) * r], [t, (i % 2 ? 1 : -1) * 0.5, 0]);
  }
};

export function buildFloat(w: Workshop, def: FloatDef, skin: Skin): void {
  const { length: l, width: b, cloth, deck } = def.wagon;
  const base = w.at.clone();
  w.box(b, 0.1, l, deck, [0, DECK - 0.05, 0]);
  if (def.wagon.base) w.box(b - 0.2, 0.72, l - 0.3, def.wagon.base, [0, DECK + 0.36, 0]);
  // the cloth hangs in folds almost to the ground
  const [n, low] = [Math.round((l + b) * 5), 0.3];
  const edge = (i: number): [number, number, number, number] => {
    const at = ((i / n) % 1) * 2 * (l + b);
    if (at < l) return [b / 2, -l / 2 + at, 1, 0];
    if (at < l + b) return [b / 2 - (at - l), l / 2, 0, 1];
    if (at < 2 * l + b) return [-b / 2, l / 2 - (at - l - b), -1, 0];
    return [-b / 2 + (at - 2 * l - b), -l / 2, 0, -1];
  };
  const [p, index]: [number[], number[]] = [[], []];
  for (let i = 0; i <= n; i++) {
    const [x, z, ox, oz] = edge(i);
    const f = 0.02 + (i % 2 ? 0.045 : 0);
    p.push(x + ox * 0.012, DECK + 0.005, z + oz * 0.012, x + ox * f, low, z + oz * f);
    if (i < n) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  w.add(g, cloth);
  for (const z of [-l * 0.33, l * 0.33]) for (const x of [-b / 2 + 0.28, b / 2 - 0.28]) wheel(w, x, z, 0.38, 0.26, '#8c8f92');
  w.rod([0, 0.55, -l / 2], [0, 0.55, -l / 2 - DRAWBAR + 0.7], 0.05, '#3a3a3c');

  w.at.multiply(new THREE.Matrix4().makeTranslation(0, DECK, 0));
  w.skin(skin);
  for (const s of def.signs) w.sign(s, s.h, s.at, s.turn.map((d) => (d * Math.PI) / 180));
  w.at.copy(base);
}

/** A farm tractor of the fifties without a cab: narrow bonnet, open engine, large thin rear wheels. The driver sits at `SEAT`. */
export function buildTractor(w: Workshop, paint: string, rim: string): void {
  const [iron, dark] = ['#34363a', '#222327'];
  const worn = (c: string): string => `#${new THREE.Color(c).multiplyScalar(0.72).getHexString()}`;
  const low = worn(paint);
  for (const k of [-1, 1]) {
    wheel(w, k * 0.76, 0, 0.78, 0.29, rim);
    wheel(w, k * 0.6, -2.0, 0.37, 0.15, rim);
    // mudguard: a band over the wheel and its cheek towards the seat
    const band = new THREE.CylinderGeometry(0.9, 0.9, 0.36, 18, 1, true, -0.25, Math.PI * 0.72);
    w.add(band, paint, [k * 0.76, 0.78, 0], [0, 0, Math.PI / 2]);
    const cheek = new THREE.CircleGeometry(0.9, 18, 0.32, Math.PI * 0.72);
    w.add(cheek, low, [k * 0.58, 0.78, 0], [0, Math.PI / 2, 0]);
    w.box(0.05, 0.05, 0.05, '#c22a1e', [k * 0.76, 1.28, 0.8]);
    // lamps stand on arms beside the radiator
    w.rod([k * 0.2, 1.05, -2.2], [k * 0.36, 1.12, -2.24], 0.016, iron, 5);
    w.add(new THREE.SphereGeometry(0.095, 14, 8, 0, 2 * Math.PI, 0, Math.PI / 2), paint, [k * 0.38, 1.13, -2.24], [Math.PI / 2, 0, 0]);
    w.add(new THREE.CylinderGeometry(0.093, 0.093, 0.02, 14), '#e9e6d6', [k * 0.38, 1.13, -2.25], [Math.PI / 2, 0, 0]);
    // front axle and steering
    w.rod([0, 0.5, -2.0], [k * 0.52, 0.38, -2.0], 0.04, iron, 6);
    w.rod([k * 0.18, 0.56, -1.0], [k * 0.5, 0.42, -1.86], 0.016, iron, 5);
    // foot plates
    w.box(0.3, 0.03, 0.55, iron, [k * 0.38, 0.56, -0.62]);
  }
  // gearbox, engine with its ribs, clutch housing
  w.add(new THREE.CylinderGeometry(0.2, 0.26, 0.9, 10), iron, [0, 0.72, -0.2], [Math.PI / 2, 0, 0]);
  w.add(new THREE.CylinderGeometry(0.13, 0.13, 1.25, 10), iron, [0, 0.78, 0], [0, 0, Math.PI / 2]);
  w.box(0.3, 0.42, 1.2, iron, [0, 0.72, -1.35]);
  for (let i = 0; i < 3; i++) for (let r = 0; r < 6; r++) w.box(0.4, 0.016, 0.26, r % 2 ? '#5a5d61' : '#45484c', [0, 0.72 + r * 0.05, -1.0 - i * 0.36]);
  w.add(new THREE.CylinderGeometry(0.07, 0.07, 0.24, 10), '#7a7d80', [0.24, 0.78, -1.6]);
  w.rod([0.21, 0.96, -1.85], [0.21, 0.96, -0.85], 0.03, '#6b3f2a', 7);
  // bonnet: narrow, its back round, a little lower in front
  const roof = new THREE.Shape();
  roof.moveTo(-0.2, 0);
  roof.lineTo(-0.23, 0.2);
  roof.absarc(0, 0.2, 0.23, Math.PI, 0, true);
  roof.lineTo(0.2, 0);
  w.add(new THREE.ExtrudeGeometry(roof, { depth: 1.55, bevelEnabled: false, curveSegments: 10 }), (_, y) => (y < 0.1 ? low : paint), [0, 1.0, -2.2], [0.035, 0, 0]);
  // radiator: a rounded frame with upright bars
  w.box(0.38, 0.62, 0.1, low, [0, 0.86, -2.24]);
  w.add(new THREE.CylinderGeometry(0.235, 0.235, 0.1, 18, 1, false, -Math.PI / 2, Math.PI), paint, [0, 1.17, -2.24], [Math.PI / 2, 0, 0]);
  w.box(0.3, 0.58, 0.02, dark, [0, 0.9, -2.3]);
  for (let i = -3; i <= 3; i++) w.box(0.012, 0.56, 0.025, '#b9bab6', [i * 0.043, 0.9, -2.31]);
  w.box(0.2, 0.06, 0.02, '#d8d4c4', [0, 1.29, -2.3]);
  // exhaust, air filter, steering wheel, sprung iron seat
  w.rod([0.13, 1.35, -1.55], [0.13, 1.62, -1.55], 0.045, '#4a3a32', 9).rod([0.13, 1.6, -1.55], [0.13, 2.05, -1.55], 0.022, '#4a3a32', 7);
  w.add(new THREE.CylinderGeometry(0.06, 0.06, 0.16, 10), dark, [-0.12, 1.5, -1.2]);
  w.rod([0, 1.3, -0.72], [0, 1.52, -0.42], 0.018, dark);
  w.add(new THREE.TorusGeometry(0.2, 0.014, 6, 24), dark, [0, 1.53, -0.41], [-0.7, 0, 0]);
  for (const a of [0, 2.1, 4.2]) w.rod([0, 1.53, -0.41], [Math.cos(a) * 0.2, 1.53 + Math.sin(a) * 0.15, -0.41 + Math.sin(a) * 0.13], 0.009, dark, 4);
  w.rod([0, 0.85, 0.2], [0, 1.0, 0.12], 0.03, iron);
  w.add(new THREE.SphereGeometry(0.24, 14, 6, 0, 2 * Math.PI, Math.PI * 0.62, Math.PI * 0.38), iron, [0, 1.22, 0.08], [0, 0, 0], [1, 0.75, 0.9]);
  // a garland over the bonnet, as everything in the column has one
  for (let i = 0; i < 20; i++) {
    const t = (i / 19) * Math.PI;
    w.add(new THREE.IcosahedronGeometry(0.055, 0), ['#d8232a', '#f4cf2a', '#f3f0e6', '#2a6fc0'][i % 4]!, [Math.cos(t) * 0.3, 1.02 + Math.sin(t) * 0.46, -2.0]);
  }
}
export const SEAT = { y: 0.6, z: 0.05 } as const;

/** A crowd-control barrier, 2.5 m, along x. */
export function buildBarrier(w: Workshop): void {
  const zinc = '#a9adb0';
  w.rod([-1.22, 1.08, 0], [1.22, 1.08, 0], 0.021, zinc);
  w.rod([-1.22, 0.24, 0], [1.22, 0.24, 0], 0.018, zinc);
  for (const x of [-1.22, 1.22]) w.rod([x, 0.05, 0], [x, 1.08, 0], 0.021, zinc).rod([x * 0.9, 0.03, -0.3], [x * 0.9, 0.03, 0.3], 0.018, zinc).rod([x * 0.9, 0.03, 0], [x * 0.9, 0.26, 0], 0.018, zinc);
  for (let i = 1; i < 20; i++) w.rod([-1.22 + i * 0.122, 0.24, 0], [-1.22 + i * 0.122, 1.08, 0], 0.008, zinc, 4);
}

/** A wagon of a society: a high deck behind a painted parapet, people on it who throw sweets. A jester's cap on the bow. */
export const GUESTS = { length: 7.4, width: 2.5, deck: 1.75, rail: 0.95 } as const;
export function buildGuestWagon(w: Workshop, text: string, a: string, b: string): void {
  const { length: l, width: wide, deck, rail } = GUESTS;
  w.box(wide, 0.1, l, '#5a4632', [0, deck - 0.05, 0]);
  const high = deck + rail;
  // the parapet: points of colour from the ground up
  for (const k of [-1, 1]) {
    const n = Math.round(l / 0.46);
    for (let i = 0; i < n; i++) w.box(0.05, high - 0.3, (l / n) * 0.99, i % 2 ? a : b, [k * (wide / 2 + (i % 2) * 0.02), (high + 0.3) / 2, -l / 2 + ((i + 0.5) * l) / n]);
    w.box(0.14, 0.1, l + 0.1, '#e8b526', [k * (wide / 2 + 0.03), high, 0]);
    w.sign({ text, ink: '#f7d23a', ground: a, wide: 6.4, frame: '#f3efe4', edge: '#3a0a0a' }, 0.78, [k * (wide / 2 + 0.09), deck + 0.05, 0], [0, (k * Math.PI) / 2, 0]);
    for (const z of [-l * 0.33, l * 0.33]) wheel(w, k * (wide / 2 - 0.25), z, 0.38, 0.26, '#8c8f92');
    for (let i = 0; i < 24; i++) w.add(new THREE.IcosahedronGeometry(0.1, 0), ['#d8232a', '#f3efe4', '#f0c419', '#2a6fc0'][i % 4]!, [k * (wide / 2 + 0.08), high + 0.03 - 0.16 * Math.abs(Math.sin((i / 24) * Math.PI * 4)), -l / 2 + ((i + 0.5) * l) / 24]);
  }
  for (const z of [-l / 2, l / 2]) w.box(wide, high - 0.3, 0.06, a, [0, (high + 0.3) / 2, z]);
  // the cap on the bow: three horns with bells
  const base = [0, high + 0.1, -l / 2 + 0.75];
  w.add(new THREE.SphereGeometry(0.85, 20, 12, 0, 2 * Math.PI, 0, Math.PI / 2), (x) => (x > 0 ? a : b), base, [0, 0, 0], [1.15, 0.9, 0.85]);
  for (const [k, c] of [[-1, b], [0, '#f0c419'], [1, a]] as const) {
    const horn = new THREE.CatmullRomCurve3([[k * 0.35, 0.5, 0], [k * 0.95, 1.25 + (k ? 0 : 0.5), 0], [k * 1.4 , 1.3 + (k ? 0 : 0.65), -0.2], [k * 1.6, 0.85 + (k ? 0 : 0.6), -0.55]].map((q) => new THREE.Vector3(q[0]! + base[0]!, q[1]! + base[1]!, q[2]! + base[2]!)));
    for (let i = 0; i < 12; i++) w.add(new THREE.SphereGeometry(0.44 * (1 - i / 14), 12, 8), c, horn.getPointAt(i / 11).toArray());
    w.add(new THREE.SphereGeometry(0.14, 10, 8), '#e8b526', horn.getPointAt(1).toArray());
  }
  w.rod([0, 0.55, -l / 2], [0, 0.55, -l / 2 - DRAWBAR + 0.7], 0.05, '#3a3a3c');
}
