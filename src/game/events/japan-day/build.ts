// What is put up for the Japan day: the drum stage, stalls, lanterns on lines, banners. Everything faces −z, its origin on the
// ground in the middle of its front edge; all of it is painted with one material (shine.ts).
import * as THREE from 'three';
import { toLinear } from '../shared/sculpt';
import type { Workshop } from '../shared/paint';
import { evenly } from './shine';

const RED = '#b3231d';
const CREAM = '#f1ead8';
const INK = '#1d1c22';
const WOOD = '#8a5f38';
const PALE = '#c79a63';
const STEEL = '#8d9298';

export const STAGE = { wide: 12.5, deep: 7.6, high: 1.15, top: 5.4 } as const;
/** Where the drummers stand on the stage: x, z from its front edge, step they stand on. The first one is the player's. */
export const DRUMMERS = [
  { x: 0, z: 2.3, y: 0 }, { x: -2.1, z: 2.5, y: 0 }, { x: 2.1, z: 2.5, y: 0 }, { x: -4.2, z: 2.8, y: 0 }, { x: 4.2, z: 2.8, y: 0 },
  { x: -3.15, z: 5.1, y: 0.45 }, { x: 3.15, z: 5.1, y: 0.45 },
] as const;
/** The big drum at the back and who plays it, with his back to the crowd. */
export const BIG = { x: 0, z: 6.2, r: 0.82, y: 1.75, player: { x: 0, z: 5.02 } } as const;
/** How far before a drummer the middle of his drum is, and how high its skin. */
export const DRUM = { before: 0.68, skin: 0.93, r: 0.36 } as const;

/** A barrel of staves with two nailed skins, standing upright, the upper skin at y = 0. */
export function buildDrum(w: Workshop, r: number, long: number): void {
  const line = Array.from({ length: 13 }, (_, i) => new THREE.Vector2(r * (0.98 + 0.2 * Math.sin((i / 12) * Math.PI)), -long + (i / 12) * long));
  w.add(new THREE.LatheGeometry(line, 28), (x, _, z) => (Math.floor(((Math.atan2(z, x) + Math.PI) / (2 * Math.PI)) * 14) % 2 ? '#6d2f1a' : '#7a3820'));
  for (const [y, d] of [[0, 1], [-long, -1]] as const) {
    w.add(new THREE.CylinderGeometry(r * 1.0, r * 1.0, 0.012, 28), '#e9dcbc', [0, y + d * 0.004, 0]);
    w.add(new THREE.CylinderGeometry(r * 1.035, r * 1.05, 0.06, 28, 1, true), '#dccda8', [0, y - d * 0.028, 0]);
    // three commas in a ring would be somebody's crest: here only a plain ring of ink
    if (d > 0) w.add(new THREE.RingGeometry(r * 0.3, r * 0.36, 24), '#4b423a', [0, y + 0.0115, 0], [-Math.PI / 2, 0, 0]);
    const n = Math.round(r * 62);
    for (let i = 0; i < n; i++) for (const k of [0, 1]) {
      const a = ((i + k * 0.5) / n) * 2 * Math.PI;
      w.add(new THREE.SphereGeometry(r * 0.028 + 0.004, 5, 3), INK, [Math.cos(a) * r * 1.05, y - d * (0.022 + k * 0.03), Math.sin(a) * r * 1.05]);
    }
  }
  for (const k of [-1, 1]) w.add(new THREE.TorusGeometry(0.05, 0.012, 5, 12), INK, [k * r * 1.2, -long / 2, 0], [0, Math.PI / 2, 0]);
}

/** A drum on its low trestle; it leans a little towards the drummer. */
function standingDrum(w: Workshop, x: number, y: number, z: number): void {
  const was = w.at.clone();
  w.at.multiply(new THREE.Matrix4().makeTranslation(x, y + DRUM.skin, z - DRUM.before)).multiply(new THREE.Matrix4().makeRotationX(0.16));
  buildDrum(w, DRUM.r, 0.62);
  w.at.copy(was);
  for (const k of [-1, 1]) {
    w.rod([x + k * 0.4, y, z - DRUM.before - 0.3], [x + k * 0.3, y + 0.5, z - DRUM.before + 0.24], 0.032, WOOD, 4);
    w.rod([x + k * 0.4, y, z - DRUM.before + 0.34], [x + k * 0.3, y + 0.5, z - DRUM.before - 0.2], 0.032, WOOD, 4);
    w.rod([x - 0.36, y + 0.12, z - DRUM.before + k * 0.24], [x + 0.36, y + 0.12, z - DRUM.before + k * 0.24], 0.025, WOOD, 4);
  }
}

export function buildStage(w: Workshop, text: { banner: string; front: string }): void {
  const { wide, deep, high, top } = STAGE;
  w.box(wide, 0.1, deep, '#5a4330', [0, high - 0.05, deep / 2]);
  for (let i = 0; i < 25; i++) w.box(wide / 25 - 0.02, 0.012, deep, i % 2 ? '#6d523b' : '#654b35', [-wide / 2 + ((i + 0.5) * wide) / 25, high + 0.004, deep / 2]);
  // cloth round it, red with a broad white band
  for (const [long, x, z, turn] of [[wide, 0, 0, 0], [deep, -wide / 2, deep / 2, Math.PI / 2], [deep, wide / 2, deep / 2, Math.PI / 2], [wide, 0, deep, 0]] as const) {
    const n = Math.round(long / 0.3);
    for (let i = 0; i < n; i++) {
      const at = -long / 2 + ((i + 0.5) * long) / n;
      w.box(long / n, high - 0.1, 0.03 + (i % 2) * 0.03, i % 2 ? '#a5201a' : RED, turn ? [x, (high - 0.1) / 2, z + at] : [at, (high - 0.1) / 2, z], [0, turn, 0]);
    }
  }
  w.sign({ text: text.front, ink: CREAM, ground: RED, wide: 11 }, 0.72, [0, 0.55, -0.05], [0, Math.PI, 0]);
  // the step for the second row, and steps up at the side
  w.box(wide - 1.6, 0.45, 2.9, '#4d3a2b', [0, high + 0.225, 5.55]);
  for (let i = 0; i < 4; i++) w.box(1.2, 0.26 * (i + 1), 0.32, WOOD, [wide / 2 - 1, 0.13 * (i + 1), deep + 1.2 - i * 0.32]);
  // truss, roof, cloth at the back with the red disc
  for (const x of [-wide / 2 + 0.2, wide / 2 - 0.2]) for (const z of [0.4, deep - 0.2]) {
    for (const [a, b] of [[-0.13, -0.13], [0.13, -0.13], [0, 0.13]] as const) w.rod([x + a, 0, z + b], [x + a, top + high, z + b], 0.024, STEEL, 5);
    for (let y = 0.4; y < top + high - 0.4; y += 0.5) w.rod([x - 0.13, y, z - 0.13], [x + 0.13, y + 0.5, z - 0.13], 0.012, STEEL, 4), w.rod([x + 0.13, y, z - 0.13], [x, y + 0.5, z + 0.13], 0.012, STEEL, 4);
  }
  w.box(wide + 0.9, 0.09, deep + 0.9, '#ddd6c6', [0, high + top, deep / 2 - 0.1]);
  for (const z of [0.4, deep - 0.2]) for (const y of [0, 0.3]) w.rod([-wide / 2, high + top - 0.12 - y, z], [wide / 2, high + top - 0.12 - y, z], 0.024, STEEL, 5);
  w.box(wide - 0.7, top - 0.5, 0.04, '#20264a', [0, high + (top - 0.5) / 2, deep - 0.08]);
  w.add(new THREE.CircleGeometry(1.75, 48), '#c3281f', [0, high + 2.9, deep - 0.12], [0, Math.PI, 0]);
  // rings round it like sound, each only as far as the cloth goes: it hangs from the floor to `top - 0.5`
  for (let i = 0; i < 9; i++) {
    const r = 2.05 + i * 0.42;
    const [low, up] = [Math.asin(Math.min(1, 2.85 / r)), Math.asin((top - 0.5 - 2.95) / r)];
    for (const side of [0, 1]) w.add(new THREE.TorusGeometry(r, 0.018, 4, 40, low + up), i % 2 ? '#39457c' : '#4b5a96', [0, high + 2.9, deep - 0.115], [0, side * Math.PI, -low], [1, 1, 0.3]);
  }
  w.sign({ text: text.banner, ink: CREAM, ground: '#20264a', wide: 13, frame: '#c3281f' }, 0.82, [0, high + top - 0.32, 0.18], [0, Math.PI, 0]);
  // lamps and loudspeakers
  for (let i = 0; i < 8; i++) {
    const x = -wide / 2 + 1.1 + (i * (wide - 2.2)) / 7;
    w.add(new THREE.CylinderGeometry(0.11, 0.16, 0.3, 10), INK, [x, high + top - 0.72, 0.5], [-0.6, 0, 0]);
  }
  for (const k of [-1, 1]) for (let i = 0; i < 3; i++) {
    w.box(0.8, 0.5, 0.6, '#222227', [k * (wide / 2 + 0.75), 2.6 + i * 0.52, 0.35], [0.1 * i, k * 0.18, 0]);
    w.box(0.74, 0.42, 0.02, '#34343a', [k * (wide / 2 + 0.75), 2.6 + i * 0.52, 0.03 + i * 0.03], [0.1 * i, k * 0.18, 0]);
  }
  for (const k of [-1, 1]) w.box(0.9, 2.35, 0.7, '#222227', [k * (wide / 2 + 0.75), 1.17, 0.35]);
  for (const d of DRUMMERS) standingDrum(w, d.x, high + d.y, d.z);
  // the big drum lies on its trestle, its skin towards the crowd
  const y = high + 0.45 + BIG.y;
  const was = w.at.clone();
  w.at.multiply(new THREE.Matrix4().makeTranslation(BIG.x, y, BIG.z - 0.55)).multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2));
  buildDrum(w, BIG.r, 1.15);
  w.at.copy(was);
  for (const k of [-1, 1]) {
    w.rod([k * 0.95, high + 0.45, BIG.z + 0.55], [k * 0.72, y - 0.35, BIG.z + 0.35], 0.06, RED, 4);
    w.rod([k * 0.95, high + 0.45, BIG.z - 0.45], [k * 0.72, y - 0.35, BIG.z - 0.2], 0.06, RED, 4);
    w.rod([k * 0.86, high + 0.9, BIG.z - 0.4], [k * 0.86, high + 0.9, BIG.z + 0.5], 0.045, RED, 4);
  }
}

export interface Stall { text: string; roof: string; goods: 'food' | 'tea' | 'toys' | 'cloth' | 'paper' }

/** A stall: a table under a roof of cloth with a curtain in strips, lettering, and what is sold. 4.4 m wide. */
export function buildStall(w: Workshop, s: Stall, seed: number): void {
  const [wide, deep] = [4.4, 2.8];
  for (const x of [-wide / 2, wide / 2]) for (const z of [0, deep]) w.rod([x, 0, z], [x, 2.35, z], 0.03, STEEL, 5);
  // roof: four slopes meeting in a short ridge
  const p = [[-wide / 2 - 0.2, 2.3, -0.35], [wide / 2 + 0.2, 2.3, -0.35], [wide / 2 + 0.2, 2.3, deep + 0.2], [-wide / 2 - 0.2, 2.3, deep + 0.2], [-0.9, 3.25, deep / 2], [0.9, 3.25, deep / 2]];
  const g = new THREE.BufferGeometry();
  const faces = [0, 5, 1, 0, 4, 5, 1, 5, 2, 2, 5, 4, 2, 4, 3, 3, 4, 0];
  g.setAttribute('position', new THREE.Float32BufferAttribute(faces.flatMap((i) => p[i]!), 3));
  g.computeVertexNormals();
  w.add(g, s.roof);
  const strips = 8;
  for (let i = 0; i < strips; i++) w.box((wide + 0.4) / strips - 0.03, 0.46, 0.012, i % 2 ? CREAM : s.roof, [-(wide + 0.4) / 2 + ((i + 0.5) * (wide + 0.4)) / strips, 2.08, -0.35], [0.05 * Math.sin(i * 2.1 + seed), 0, 0]);
  w.sign({ text: s.text, ink: CREAM, ground: INK, wide: 6.5, frame: s.roof }, 0.52, [0, 2.6, -0.42], [0, Math.PI, 0]);
  w.box(wide - 0.2, 0.06, 0.75, PALE, [0, 0.92, 0.35]);
  w.box(wide - 0.2, 0.86, 0.03, s.roof, [0, 0.46, 0.0]);
  w.box(wide - 0.2, 0.12, 0.034, CREAM, [0, 0.7, -0.003]);
  w.box(wide - 0.3, 1.9, 0.03, '#d9cfb8', [0, 1.0, deep - 0.02]);
  const spot = (i: number, n: number): [number, number] => [-wide / 2 + 0.35 + ((i + 0.5) * (wide - 0.7)) / n, 0.35 + 0.2 * Math.sin(i * 2.7 + seed)];
  const c = ['#c3281f', '#24479a', '#2f7a4d', '#e0a92c', '#8a3f86', '#d98aa5'];
  if (s.goods === 'food') for (let i = 0; i < 16; i++) {
    const [x, z] = spot(i, 16);
    w.add(new THREE.CylinderGeometry(0.1, 0.06, 0.09, 10), i % 3 ? INK : RED, [x, 0.995, z]);
    w.add(new THREE.SphereGeometry(0.075, 7, 4), ['#e9d6a4', '#d8a45a', '#e8e2d2'][i % 3]!, [x, 1.03, z], [0, 0, 0], [1, 0.5, 1]);
  }
  if (s.goods === 'tea') for (let i = 0; i < 13; i++) {
    const [x, z] = spot(i, 13);
    if (i % 4 === 0) w.add(new THREE.SphereGeometry(0.12, 10, 7), INK, [x, 1.05, z], [0, 0, 0], [1, 0.8, 1]).add(new THREE.TorusGeometry(0.09, 0.012, 5, 12, Math.PI), INK, [x, 1.13, z]);
    else w.add(new THREE.CylinderGeometry(0.045, 0.036, 0.09, 9), i % 2 ? '#7d9a78' : '#d8cfb9', [x, 0.995, z]);
  }
  if (s.goods === 'toys') for (let i = 0; i < 12; i++) {
    const [x, z] = spot(i, 12);
    w.add(new THREE.SphereGeometry(0.11, 9, 7), c[i % 6]!, [x, 1.05, z], [0, 0, 0], [1, 1.15, 1]).add(new THREE.SphereGeometry(0.07, 7, 5), CREAM, [x, 1.08, z - 0.06], [0, 0, 0], [1, 0.8, 0.8]);
  }
  if (s.goods === 'cloth') for (let i = 0; i < 9; i++) w.box(0.36, 1.05, 0.05, c[(i + seed) % 6]!, [-wide / 2 + 0.5 + i * 0.43, 1.45, deep - 0.3], [0, 0.12 * Math.sin(i * 3), 0]).box(0.38, 0.12, 0.06, c[(i * 2 + 1) % 6]!, [-wide / 2 + 0.5 + i * 0.43, 1.55, deep - 0.31]);
  if (s.goods === 'paper') for (let i = 0; i < 14; i++) {
    const [x, z] = spot(i, 14);
    w.add(new THREE.ConeGeometry(0.1, 0.14, 4), c[i % 6]!, [x, 1.02, z], [0, i, 0]);
    if (i % 2) w.add(new THREE.CylinderGeometry(0.01, 0.3, 0.12, 14, 1, true), c[(i + 2) % 6]!, [x, 1.9, 0.7], [0.5, i, 0.2]);
  }
}

/** A tall banner on a pole with a cross-bar. */
export function buildBanner(w: Workshop, text: string, ground: string): void {
  w.rod([0, 0, 0], [0, 4.6, 0], 0.028, '#e6e2d8', 6);
  w.rod([0, 4.5, 0], [0.72, 4.5, 0], 0.016, '#e6e2d8', 5);
  for (const [z, turn] of [[-0.012, Math.PI], [0.012, 0]] as const) {
    w.box(0.66, 3.5, 0.008, ground, [0.37, 2.72, z * 0.3]);
    w.sign({ text: [...text].join('\n'), ink: CREAM, ground, wide: 0.19 }, 3.3, [0.37, 2.72, z], [0, turn, 0]);
  }
}

/** Paper lanterns: collects them into one mesh. Body, two dark rings and the ribs of the paper as shade. */
export class Lanterns {
  private p: number[] = [];
  private c: number[] = [];
  private static shape: THREE.BufferGeometry | null = null;
  count = 0;

  add(x: number, y: number, z: number, r: number, colour: string, tall = 1.25): void {
    const g = (Lanterns.shape ??= new THREE.LatheGeometry([[0.45, -1.08], [0.45, -0.96], [0.72, -0.8], [0.95, -0.4], [1, 0], [0.95, 0.4], [0.72, 0.8], [0.45, 0.96], [0.45, 1.08]].map(([a, b]) => new THREE.Vector2(a, b)), 10).toNonIndexed());
    const at = g.getAttribute('position');
    const full = toLinear(colour);
    for (let i = 0; i < at.count; i++) {
      const y0 = at.getY(i);
      this.p.push(x + at.getX(i) * r, y + y0 * r * tall, z + at.getZ(i) * r);
      const k = Math.abs(y0) > 0.93 ? 0.02 : 1 - 0.5 * Math.abs(y0);
      this.c.push(full[0]! * k, full[1]! * k, full[2]! * k);
    }
    this.count++;
  }

  mesh(material: THREE.Material): THREE.Mesh {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((this.p.length / 3) * 2).map((_, i) => (i % 2 ? 0.996 : 0.004)), 2));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    const m = new THREE.Mesh(evenly(g, 2.6), material);
    m.name = 'paper lanterns';
    m.userData.shadow = 'none';
    return m;
  }
}

/** Lanterns on a line that hangs through between two poles. */
export function lanternLine(w: Workshop, l: Lanterns, a: readonly number[], b: readonly number[], colours: readonly string[], step = 1.5, sag = 0.5, r = 0.17): void {
  const n = Math.max(2, Math.round(Math.hypot(b[0]! - a[0]!, b[2]! - a[2]!) / step));
  const at = (t: number): [number, number, number] => [a[0]! + (b[0]! - a[0]!) * t, a[1]! + (b[1]! - a[1]!) * t - 4 * sag * t * (1 - t), a[2]! + (b[2]! - a[2]!) * t];
  for (let i = 0; i < n; i++) {
    w.rod(at(i / n), at((i + 1) / n), 0.009, INK, 3);
    const p = at((i + 0.5) / n);
    l.add(p[0], p[1] - r * 1.4, p[2], r, colours[i % colours.length]!);
  }
}

/** The firing desk on the meadow: a table with four switches under a small lamp, cables that go off into the grass, a sign. */
export function buildDesk(w: Workshop): void {
  for (const x of [-0.8, 0.8]) for (const z of [-0.3, 0.3]) w.rod([x, 0, z], [x, 0.86, z], 0.025, STEEL, 5);
  w.box(1.8, 0.05, 0.8, '#5a4a38', [0, 0.88, 0]);
  w.box(1.1, 0.16, 0.42, '#2c2f33', [0, 0.98, 0], [0.18, 0, 0]);
  for (let i = 0; i < 4; i++) {
    w.box(0.16, 0.05, 0.16, RED, [-0.39 + i * 0.26, 1.08, 0], [0.18, 0, 0]);
    w.rod([-0.39 + i * 0.26, 0.9, -0.2], [-1.2 + i * 0.8, 0.03, -1.6 - i * 0.2], 0.012, '#1c1c1e', 4);
  }
  w.rod([0.72, 0.9, 0.2], [0.72, 1.6, 0.3], 0.015, STEEL, 5);
  w.box(0.22, 0.06, 0.12, '#d8d2c2', [0.62, 1.6, 0.3]);
  w.sign({ text: 'ZÜNDPULT', ink: CREAM, ground: RED, wide: 5 }, 0.24, [0, 0.62, 0.36], [0, 0, 0]);
}
