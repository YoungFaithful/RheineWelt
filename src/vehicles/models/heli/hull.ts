// The helicopter's hull: one skin lofted through cross sections from the nose over cabin and engine into the tail boom.
// It is cut while still unrolled: `q` = metres round the section (0 on top, positive to the right, ±HALF underneath), and z.
// So windows, gaps and stripes follow the curve, and the skin stays closed between them.
import * as THREE from 'three';
import { MAT, type Sketch, type V3 } from '../../sketch';
import { curve, cutSurface, even, rounded, strip, type Cut, type P2 } from '../../shell';

/** Rubber, gaps and openings: dark from both sides, for the skin is open to the cabin. */
export const DARK = new THREE.MeshStandardMaterial({ color: 0x1c1d1f, roughness: 0.95, side: THREE.DoubleSide });

const TIP = -1.77;
const END = 4.78;
/** A quarter turn is this many metres of `q`: about right in the cabin. */
const ROUND = 0.72;
export const HALF = Math.PI * ROUND;
/** Degrees from the top to `q`. */
export const deg = (d: number): number => (d / 180) * HALF;

/** Over z, worked out over the root of the distance from the tip: so the nose becomes round and not pointed. */
const over = (points: readonly P2[]): ((z: number) => number) => {
  const f = curve(points.map(([z, v]) => [Math.sqrt(z - TIP), v] as const));
  return (z) => f(Math.sqrt(Math.max(0, z - TIP)));
};
const boom = (z: number): number => 1.42 + (z - 0.95) * 0.0474;
const wide = over([[TIP, 0], [-1.7, 0.205], [-1.6, 0.35], [-1.45, 0.49], [-1.2, 0.62], [-0.9, 0.695], [-0.5, 0.725], [0, 0.71], [0.5, 0.635], [1, 0.47], [1.4, 0.315], [1.8, 0.215], [2.3, 0.168], [END, 0.085]]);
const middle = over([[TIP, 0.8], [-1.2, 0.84], [-0.5, 0.9], [0, 0.97], [0.6, 1.1], [1.2, 1.32], [1.8, 1.445], [2.3, boom(2.3)], [END, boom(END)]]);
const top = over([[TIP, 0.8], [-1.7, 1.04], [-1.6, 1.21], [-1.45, 1.375], [-1.25, 1.52], [-1, 1.655], [-0.7, 1.765], [-0.3, 1.845], [0.1, 1.88], [0.5, 1.865], [0.9, 1.8], [1.4, 1.705], [1.8, 1.67], [2.3, 1.655], [END, 1.695]]);
const under = over([[TIP, 0.8], [-1.7, 0.625], [-1.6, 0.53], [-1.45, 0.445], [-1.2, 0.365], [-0.8, 0.31], [-0.3, 0.3], [0.2, 0.33], [0.6, 0.45], [1, 0.72], [1.4, 1.03], [1.8, 1.24], [2.3, 1.315], [END, 1.505]]);
/** 1 = round, less = boxier. */
const upper = over([[TIP, 1], [-1.4, 0.95], [-0.8, 0.84], [0.4, 0.82], [1.6, 0.95], [2.3, 1]]);
const lower = over([[TIP, 1], [-1.4, 0.92], [-0.8, 0.76], [0.4, 0.78], [1.6, 0.95], [2.3, 1]]);

const power = (v: number, e: number): number => Math.sign(v) * Math.abs(v) ** e;
export function skin(q: number, z: number): V3 {
  const [s, c] = [Math.sin(q / ROUND), Math.cos(q / ROUND)];
  const e = (c > 0 ? upper : lower)(z);
  const m = middle(z);
  return [wide(z) * power(s, e), m + (c > 0 ? top(z) - m : m - under(z)) * power(c, e), z];
}
const V = (p: V3): THREE.Vector3 => new THREE.Vector3(...p);
function outward(q: number, z: number): THREE.Vector3 {
  if (z < TIP + 1e-3) return new THREE.Vector3(0, 0, -1);
  const d = Math.min(1e-3, (z - TIP) / 2);
  return V(skin(q, z + d)).sub(V(skin(q, z - d))).cross(V(skin(q + 2e-3, z)).sub(V(skin(q - 2e-3, z)))).normalize();
}
/** Where on the right side the skin is `y` high at `z`. */
export function at(z: number, y: number): P2 {
  const m = middle(z);
  const c = y > m ? Math.min(1, (y - m) / (top(z) - m)) ** (1 / upper(z)) : -(Math.min(1, (m - y) / (m - under(z))) ** (1 / lower(z)));
  return [Math.acos(c) * ROUND, z];
}
/** Where on the upper right the skin is `x` from the middle. */
const beside = (z: number, x: number): P2 => [Math.asin(Math.min(1, x / wide(z)) ** (1 / upper(z))) * ROUND, z];
/** Half the width inside at this height. */
export const room = (z: number, y: number): number => skin(at(z, y)[0], z)[0];
/** Where along the nose the line `q` is `y` high. */
function level(q: number, y: number): P2 {
  let [a, b] = [TIP, -0.6];
  for (let i = 0; i < 30; i++) {
    const m = (a + b) / 2;
    if (skin(q, m)[1] < y) a = m;
    else b = m;
  }
  return [q, b];
}

/** The convex outline drawn in by `d` metres on all sides. */
function inset(shape: readonly P2[], d: number): P2[] {
  const turn = Math.sign(shape.reduce((sum, p, i) => sum + p[0] * shape[(i + 1) % shape.length]![1] - shape[(i + 1) % shape.length]![0] * p[1], 0));
  let out: P2[] = [...shape];
  shape.forEach((p, i) => {
    const n = shape[(i + 1) % shape.length]!;
    const l = Math.hypot(n[0] - p[0], n[1] - p[1]);
    if (l < 1e-6) return;
    const far = (o: P2): number => (turn * ((n[0] - p[0]) * (o[1] - p[1]) - (n[1] - p[1]) * (o[0] - p[0]))) / l - d;
    out = out.flatMap((o, k) => {
      const m = out[(k + 1) % out.length]!;
      const [a, b] = [far(o), far(m)];
      const keep: P2[] = a >= 0 ? [o] : [];
      if (a * b < 0) keep.push([o[0] + ((m[0] - o[0]) * a) / (a - b), o[1] + ((m[1] - o[1]) * a) / (a - b)]);
      return keep;
    });
  });
  return out;
}

const cut = (mat: THREE.Material | null, shape: readonly P2[]): Cut[] => [{ face: 'front', shape, mat }, { face: 'front', shape: shape.map(([q, z]) => [-q, z] as const), mat }];
/** Glass with its dark rubber edge. */
const pane = (shape: readonly P2[], edge = 0.02): Cut[] => [...cut(DARK, shape), ...cut(MAT.glass, inset(shape, edge))];
const gap = (points: readonly P2[], width = 0.009, closed = false): Cut[] => points.flatMap((p, i) => {
  const n = points[i + 1] ?? (closed ? points[0]! : null);
  return n && Math.hypot(n[0] - p[0], n[1] - p[1]) > 1e-4 ? cut(DARK, strip(p, n, width)) : [];
});

/** The door, its foremost lower corner first; z and height. */
const DOOR: readonly P2[] = [[-1.0, 0.54], [-1.06, 0.98], [-0.9, 1.38], [-0.73, 1.61], [-0.16, 1.7], [-0.12, 1.1], [-0.18, 0.54]];
export const GRILLE = { z0: 0.76, z1: 1.14, y0: 1.14, y1: 1.46 };

function cuts(): Cut[] {
  const list: Cut[] = [];
  // a light line that starts thin at the nose and runs up into the boom
  const mid = curve([[-1.6, 0.86], [-1, 0.79], [0, 0.8], [0.7, 0.94], [1.4, 1.27], [2.2, 1.45], [4.3, 1.585]]);
  const half = curve([[-1.6, 0.004], [-1, 0.026], [0.4, 0.05], [1.6, 0.042], [4.3, 0.022]]);
  const steps = even(-1.6, 4.3, 18);
  for (let i = 0; i + 1 < steps.length; i++) {
    const [a, b] = [steps[i]!, steps[i + 1]!];
    list.push(...cut(MAT.white, [at(a, mid(a) - half(a)), at(b, mid(b) - half(b)), at(b, mid(b) + half(b)), at(a, mid(a) + half(a))]));
  }
  // windscreen: along the middle post, over the nose at one height, up the door post, across the roof
  const edge = at(-1.13, 0.98);
  const post = even(-1.725, -0.9, 6).map((z) => beside(z, 0.02)).reverse();
  const from = post[post.length - 1]!;
  const sill = even(from[0], edge[0], 9).slice(1, -1).map((q) => level(q, 0.98));
  list.push(...pane(rounded([...post, ...sill, edge, at(-0.99, 1.36), at(-0.86, 1.585)], 0.04, 2), 0.022));
  // below the feet
  list.push(...pane(rounded([[deg(103), -1.6], [deg(100), -1.25], [deg(150), -1.25], [deg(156), -1.53]], 0.07, 2), 0.02));
  // door window, window beside the bench, two in the roof
  list.push(...pane(rounded([at(-0.985, 0.98), at(-0.84, 1.36), at(-0.7, 1.555), at(-0.215, 1.635), at(-0.185, 1.0)], 0.07, 2)));
  list.push(...pane(rounded([at(-0.03, 1.04), at(-0.05, 1.63), at(0.28, 1.6), at(0.5, 1.2), at(0.46, 1.06)], 0.08, 2)));
  list.push(...pane(rounded([[deg(11), -0.77], [deg(11), -0.28], [deg(33), -0.28], [deg(33), -0.74]], 0.05, 2), 0.016));
  // gaps: door, engine covers, joints of the boom, cover in the nose
  list.push(...gap(rounded(DOOR.map(([z, y]) => at(z, y)), 0.09, 2), 0.011, true));
  const ring = (z: number, from: number, to: number, n = 7): Cut[] => gap(even(from, to, n).map((d) => [deg(d), z] as const), 0.008);
  list.push(...ring(0.62, 0, 179), ...ring(1.36, 0, 179), ...ring(1.95, 0, 179, 5), ...ring(3.1, 0, 179, 5), ...ring(4.25, 0, 179, 5));
  list.push(...gap(even(0.62, 1.36, 3).map((z) => at(z, 1.02 + (z - 0.62) * 0.3)), 0.008), ...gap(even(0.62, 1.95, 4).map((z) => at(z, 1.62)), 0.008));
  const flap = rounded([at(0.2, 0.52), at(0.2, 0.68), at(0.5, 0.7), at(0.5, 0.58)], 0.03, 1);
  list.push(...gap(flap, 0.007, true));
  const g = GRILLE;
  list.push(...cut(DARK, rounded([at(g.z0, g.y0), at(g.z0, g.y1), at(g.z1, g.y1), at(g.z1, g.y0 + 0.06)], 0.04, 1)));
  return list;
}

const ROWS = 40;
const RINGS = 44;
/** The unrolled grid; closer rings at the nose. */
const qs = even(-HALF, HALF, ROWS);
const zs = even(0, Math.sqrt(END - TIP), RINGS).map((u) => TIP + u * u);

/** Cut once for all helicopters, for it takes the longest by far; null stands for the paint, which each has of its own. */
let known: readonly (readonly [THREE.Material | null, THREE.BufferGeometry])[] | null = null;
export function hull(s: Sketch, col: THREE.Material): void {
  for (const [mat, g] of (known ??= cutHull())) {
    if (mat === MAT.white) lineBehind(s, g);
    s.add(mat ?? col, g.clone());
  }
}

function cutHull(): [THREE.Material | null, THREE.BufferGeometry][] {
  const grid = qs.map((q) => zs.map((z) => V(skin(q, z))));
  const flat: number[] = [];
  for (let i = 0; i < ROWS; i++) {
    for (let j = 0; j < RINGS; j++) {
      const c = (a: number, b: number): number[] => [qs[i + a]!, zs[j + b]!, 0];
      flat.push(...c(0, 0), ...c(0, 1), ...c(1, 1), ...c(0, 0), ...c(1, 1), ...c(1, 0));
    }
  }
  const sheet = new THREE.BufferGeometry();
  sheet.setAttribute('position', new THREE.Float32BufferAttribute(flat, 3));
  sheet.setAttribute('normal', new THREE.Float32BufferAttribute(flat.map((_, i) => (i % 3 === 2 ? 1 : 0)), 3));
  const p = new THREE.Vector3();
  const paint = new THREE.Material(); // only a mark
  return cutSurface(sheet, new THREE.Matrix4(), paint, cuts()).map(([mat, g]) => {
    const [pos, nor] = [g.getAttribute('position'), g.getAttribute('normal')];
    for (let k = 0; k < pos.count; k++) {
      const [q, z] = [pos.getX(k), pos.getY(k)];
      // onto the flat triangle it was cut from, not onto the true curve: no slit opens towards the uncut neighbour
      const i = Math.max(0, Math.min(ROWS - 1, Math.floor(((q + HALF) / (2 * HALF)) * ROWS)));
      const j = Math.max(0, Math.min(RINGS - 1, Math.floor((Math.sqrt(Math.max(0, z - TIP)) / Math.sqrt(END - TIP)) * RINGS)));
      const [a, b] = [(q - qs[i]!) / (qs[i + 1]! - qs[i]!), (z - zs[j]!) / (zs[j + 1]! - zs[j]!)];
      p.copy(grid[i]![j]!).multiplyScalar(1 - Math.max(a, b)).addScaledVector(grid[i + 1]![j + 1]!, Math.min(a, b));
      if (b > a) p.addScaledVector(grid[i]![j + 1]!, b - a);
      else p.addScaledVector(grid[i + 1]![j]!, a - b);
      pos.setXYZ(k, p.x, p.y, p.z);
      const n = outward(q, z);
      nor.setXYZ(k, n.x, n.y, n.z);
    }
    return [mat === paint ? null : mat, g];
  });
}

/** Everything else in the skin shows both faces, the stripe only one: in the nose, before the lining begins, it gets a dark back. */
function lineBehind(s: Sketch, g: THREE.BufferGeometry): void {
  const [p, n] = [g.getAttribute('position'), g.getAttribute('normal')];
  const [pos, nor]: [number[], number[]] = [[], []];
  for (let k = 0; k < p.count; k += 3) {
    if (p.getZ(k) > -1.1) continue;
    for (const i of [k, k + 2, k + 1]) {
      pos.push(p.getX(i) - n.getX(i) * 0.002, p.getY(i) - n.getY(i) * 0.002, p.getZ(i) - n.getZ(i) * 0.002);
      nor.push(-n.getX(i), -n.getY(i), -n.getZ(i));
    }
  }
  const back = new THREE.BufferGeometry();
  back.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  back.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  s.add(DARK, back);
}

/** Puts a shape onto the skin: its y points outwards, its z along the hull to the back. */
export function onSkin(s: Sketch, mat: THREE.Material, g: THREE.BufferGeometry, [q, z]: P2, out = 0): void {
  const n = outward(q, z);
  const back = V(skin(q, z + 0.01)).sub(V(skin(q, z - 0.01))).normalize();
  s.add(mat, g.applyMatrix4(new THREE.Matrix4().makeBasis(n.clone().cross(back), n, back).setPosition(V(skin(q, z)).addScaledVector(n, out))));
}

/** Lining inside the skin, `deep` metres from it, seen from inside; `from` and `to` = its upper and lower edge over z. */
export function lining(s: Sketch, mat: THREE.Material, z0: number, z1: number, from: (z: number) => number, to: (z: number) => number, deep: number, n: P2 = [8, 12]): void {
  const [pos, nor, index]: [number[], number[], number[]] = [[], [], []];
  for (let j = 0; j <= n[1]; j++) {
    const z = z0 + ((z1 - z0) * j) / n[1];
    for (let i = 0; i <= n[0]; i++) {
      const q = from(z) + ((to(z) - from(z)) * i) / n[0];
      const o = outward(q, z);
      pos.push(...V(skin(q, z)).addScaledVector(o, -deep).toArray());
      nor.push(-o.x, -o.y, -o.z);
      const k = j * (n[0] + 1) + i;
      if (i < n[0] && j < n[1]) for (const v of to(z) > from(z) ? [k, k + 1, k + n[0] + 2, k, k + n[0] + 2, k + n[0] + 1] : [k, k + n[0] + 2, k + 1, k, k + n[0] + 1, k + n[0] + 2]) index.push(v);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(index);
  s.add(mat, g);
}
