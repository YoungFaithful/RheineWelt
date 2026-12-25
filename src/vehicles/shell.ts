// Car bodies made in code: a box whose six faces are fine grids bent into shape by one function, so that
// it is closed by itself. Windows, lamps, grilles, door gaps and wheel arches are cut into the faces along their
// exact outlines, so they follow the curve of the metal.
import * as THREE from 'three';
import type { Sketch, V3 } from './sketch';

export type P2 = readonly [number, number];

/** Smooth curve through points [t, value], without overshooting; constant beyond its ends. */
export function curve(points: readonly P2[]): (t: number) => number {
  const n = points.length;
  const slope = points.slice(1).map((p, i) => (p[1] - points[i]![1]) / (p[0] - points[i]![0]));
  const tangent = points.map((_, i) => {
    const [a, b] = [slope[i - 1], slope[i]];
    if (a === undefined || b === undefined) return a ?? b ?? 0;
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  });
  return (t) => {
    if (t <= points[0]![0]) return points[0]![1];
    if (t >= points[n - 1]![0]) return points[n - 1]![1];
    let i = 0;
    while (t > points[i + 1]![0]) i++;
    const [[t0, a], [t1, b]] = [points[i]!, points[i + 1]!];
    const h = t1 - t0;
    const s = (t - t0) / h;
    return a * (1 + 2 * s) * (1 - s) ** 2 + tangent[i]! * h * s * (1 - s) ** 2 + b * s * s * (3 - 2 * s) + tangent[i + 1]! * h * s * s * (s - 1);
  };
}

/** The same outline with rounded corners. */
export function rounded(shape: readonly P2[], r: number, steps = 4): P2[] {
  const out: P2[] = [];
  shape.forEach((p, i) => {
    const [a, b] = [shape[(i + shape.length - 1) % shape.length]!, shape[(i + 1) % shape.length]!];
    const [la, lb] = [Math.hypot(a[0] - p[0], a[1] - p[1]), Math.hypot(b[0] - p[0], b[1] - p[1])];
    const k = Math.min(r, la * 0.45, lb * 0.45);
    const [s, e]: [P2, P2] = [[p[0] + ((a[0] - p[0]) / la) * k, p[1] + ((a[1] - p[1]) / la) * k], [p[0] + ((b[0] - p[0]) / lb) * k, p[1] + ((b[1] - p[1]) / lb) * k]];
    for (let j = 0; j <= steps; j++) {
      const t = j / steps;
      const [u, v, w] = [(1 - t) ** 2, 2 * t * (1 - t), t * t];
      out.push([s[0] * u + p[0] * v + e[0] * w, s[1] * u + p[1] * v + e[1] * w]);
    }
  });
  return out;
}
export const rect = (u0: number, v0: number, u1: number, v1: number, r = 0): P2[] => {
  const s: P2[] = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
  return r > 0 ? rounded(s, r) : s;
};
export const oval = (u: number, v: number, ru: number, rv = ru, sides = 28): P2[] =>
  Array.from({ length: sides }, (_, i) => [u + Math.cos((i / sides) * Math.PI * 2) * ru, v + Math.sin((i / sides) * Math.PI * 2) * rv] as const);
/** A thin strip from p to q (a door gap). */
export function strip(p: P2, q: P2, width = 0.011): P2[] {
  const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
  const [x, y] = [(-(q[1] - p[1]) / l) * width * 0.5, ((q[0] - p[0]) / l) * width * 0.5];
  return [[p[0] + x, p[1] + y], [q[0] + x, q[1] + y], [q[0] - x, q[1] - y], [p[0] - x, p[1] - y]];
}
export const mirrored = (shape: readonly P2[]): P2[] => shape.map(([u, v]) => [-u, v] as const);

export type Face = 'side' | 'front' | 'rear' | 'top';
export interface Cut {
  face: Face;
  /** Convex. In metres: side [z, y], front and rear [x, y], top [x, z]; with `share` in shares of the face (side [length, height], others [−1..1, height or length]). */
  shape: readonly P2[];
  /** null = a hole. */
  mat: THREE.Material | null;
  share?: boolean;
  /** Sides only: 1 = the right one, −1 = the left one; without it both. */
  only?: 1 | -1;
}

/** Where a point of the box ends up: `a` −1..1 across, `b` 0..1 up, `c` 0..1 from front to back. */
export type Bend = (a: number, b: number, c: number) => V3;

interface Corner {
  p: THREE.Vector3;
  n: THREE.Vector3;
  metres: P2;
  share: P2;
}
interface Piece {
  mat: THREE.Material | null;
  poly: Corner[];
}

const mixCorner = (s: Corner, e: Corner, t: number): Corner => {
  const m = (x: P2, y: P2): P2 => [x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t];
  return { p: s.p.clone().lerp(e.p, t), n: s.n.clone().lerp(e.n, t), metres: m(s.metres, e.metres), share: m(s.share, e.share) };
};

/** Splits a convex piece at the line p→q: [left of it, right of it]. */
function split(poly: Corner[], key: 'metres' | 'share', p: P2, q: P2): [Corner[], Corner[]] {
  const side = poly.map((c) => (q[0] - p[0]) * (c[key][1] - p[1]) - (q[1] - p[1]) * (c[key][0] - p[0]));
  const left: Corner[] = [];
  const right: Corner[] = [];
  poly.forEach((c, i) => {
    const j = (i + 1) % poly.length;
    const [d, e] = [side[i]!, side[j]!];
    if (d >= 0) left.push(c);
    if (d <= 0) right.push(c);
    if (d * e < 0) {
      const at = mixCorner(c, poly[j]!, d / (d - e));
      left.push(at);
      right.push(at);
    }
  });
  return [left, right];
}

const area = (s: readonly P2[]): number => s.reduce((sum, p, i) => sum + p[0] * s[(i + 1) % s.length]![1] - s[(i + 1) % s.length]![0] * p[1], 0) / 2;
const flat = (poly: Corner[]): boolean => {
  if (poly.length < 3) return true;
  let most = 0;
  for (let i = 2; i < poly.length; i++) most = Math.max(most, new THREE.Vector3().crossVectors(poly[i - 1]!.p.clone().sub(poly[0]!.p), poly[i]!.p.clone().sub(poly[0]!.p)).length());
  return most < 1e-9;
};

/** A cut with its outline the right way round and how far it reaches, worked out once and not for every triangle. */
interface Knife {
  mat: THREE.Material | null;
  key: 'metres' | 'share';
  shape: readonly P2[];
  u0: number;
  u1: number;
  v0: number;
  v1: number;
}

function knifeOf(cut: Cut): Knife {
  const shape = area(cut.shape) < 0 ? [...cut.shape].reverse() : cut.shape;
  const [us, vs] = [shape.map((p) => p[0]), shape.map((p) => p[1])];
  return { mat: cut.mat, key: cut.share ? 'share' : 'metres', shape, u0: Math.min(...us), u1: Math.max(...us), v0: Math.min(...vs), v1: Math.max(...vs) };
}

/** The whole piece lies to one side of the cut's reach. */
function misses(poly: readonly Corner[], { key, u0, u1, v0, v1 }: Knife): boolean {
  let [left, right, below, above] = [true, true, true, true];
  for (const c of poly) {
    const p = c[key];
    left &&= p[0] < u0;
    right &&= p[0] > u1;
    below &&= p[1] < v0;
    above &&= p[1] > v1;
  }
  return left || right || below || above;
}

function cutOut(pieces: Piece[], cut: Knife): Piece[] {
  const { key, shape } = cut;
  if (pieces.every((p) => misses(p.poly, cut))) return pieces;
  const out: Piece[] = [];
  for (const piece of pieces) {
    if (misses(piece.poly, cut)) {
      out.push(piece);
      continue;
    }
    const rest: Piece[] = [];
    let inside = piece.poly;
    for (let i = 0; i < shape.length && !flat(inside); i++) {
      const [l, r] = split(inside, key, shape[i]!, shape[(i + 1) % shape.length]!);
      if (!flat(r)) rest.push({ mat: piece.mat, poly: r });
      inside = l;
    }
    if (flat(inside)) out.push(piece);
    else out.push(...rest, ...(cut.mat ? [{ mat: cut.mat, poly: inside }] : []));
  }
  return out;
}

/** Points and directions by material. */
type Cloth = Map<THREE.Material, number[][]>;

/** Work in small portions, so that it can be spread over several pictures; `run` does all of it at once. */
export type Steps<T = void> = Generator<undefined, T, undefined>;
export function run<T>(work: Steps<T>): T {
  for (;;) {
    const step = work.next();
    if (step.done) return step.value;
  }
}

/** Triangles cut in one portion: about a millisecond. */
const PORTION = 24;

function* dice(byMat: Cloth, tris: readonly Corner[][], base: THREE.Material, cuts: readonly Cut[]): Steps {
  const knives = cuts.map(knifeOf);
  for (const [k, t] of tris.entries()) {
    if (k % PORTION === 0) yield;
    let pieces: Piece[] = [{ mat: base, poly: t }];
    for (const cut of knives) pieces = cutOut(pieces, cut);
    for (const { mat, poly } of pieces) {
      if (!mat) continue;
      let list = byMat.get(mat);
      if (!list) byMat.set(mat, (list = [[], []]));
      for (let i = 2; i < poly.length; i++) {
        for (const c of [poly[0]!, poly[i - 1]!, poly[i]!]) {
          list[0]!.push(c.p.x, c.p.y, c.p.z);
          const n = c.n.clone().normalize();
          list[1]!.push(n.x, n.y, n.z);
        }
      }
    }
  }
}

/** Cuts a finished surface that faces forwards or backwards, seen along the car; the result is in the coordinates `place` leads to. */
export function cutSurface(g: THREE.BufferGeometry, place: THREE.Matrix4, base: THREE.Material, cuts: readonly Cut[]): [THREE.Material, THREE.BufferGeometry][] {
  const [p, n] = [g.getAttribute('position'), g.getAttribute('normal')];
  const turn = new THREE.Matrix3().getNormalMatrix(place);
  const count = g.index?.count ?? p.count;
  const tris: Corner[][] = [];
  for (let i = 0; i + 2 < count; i += 3) {
    tris.push([0, 1, 2].map((k) => {
      const at = g.index ? g.index.getX(i + k) : i + k;
      const q = new THREE.Vector3().fromBufferAttribute(p, at).applyMatrix4(place);
      return { p: q, n: new THREE.Vector3().fromBufferAttribute(n, at).applyMatrix3(turn).normalize(), metres: [q.x, q.y] as const, share: [0, 0] as const };
    }));
  }
  const byMat: Cloth = new Map();
  run(dice(byMat, tris, base, cuts));
  return [...byMat].map(([mat, [at, dir]]) => {
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.Float32BufferAttribute(at!, 3));
    out.setAttribute('normal', new THREE.Float32BufferAttribute(dir!, 3));
    out.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((at!.length / 3) * 2), 2));
    return [mat, out];
  });
}

export interface Shell {
  bend: Bend;
  /** Grid lines: across (−1..1), up (0..1), along (0..1). */
  a: readonly number[];
  b: readonly number[];
  c: readonly number[];
  mat: THREE.Material;
  cuts: readonly Cut[];
  /** Edges sharper than this stay sharp, degrees. */
  crease?: number;
}

export const even = (from: number, to: number, n: number): number[] => Array.from({ length: n + 1 }, (_, i) => from + ((to - from) * i) / n);

/** Bends the box, cuts it and adds it to the sketch. */
export const shell = (s: Sketch, o: Shell): void => run(shellSteps(s, o));

export function* shellSteps(s: Sketch, o: Shell): Steps {
  const faces: { face: Face; hand: number; tris: Corner[][] }[] = [];
  const at3 = (a: number, b: number, c: number): THREE.Vector3 => new THREE.Vector3(...o.bend(a, b, c));
  const corner = (face: Face, a: number, b: number, c: number): Corner => {
    const p = at3(a, b, c);
    const metres: P2 = face === 'side' ? [p.z, p.y] : face === 'top' ? [p.x, p.z] : [p.x, p.y];
    return { p, n: new THREE.Vector3(), metres, share: face === 'side' ? [c, b] : face === 'top' ? [a, c] : [a, b] };
  };
  const key = (p: THREE.Vector3): string => `${Math.round(p.x * 5000)},${Math.round(p.y * 5000)},${Math.round(p.z * 5000)}`;
  /** Directions of all faces that meet in a point. */
  const around = new Map<string, THREE.Vector3[]>();
  /** The surface's own direction, from the bent shape and not from the triangles: reflections run smoothly over it. */
  const grid = (face: Face, us: readonly number[], vs: readonly number[], place: (u: number, v: number) => [number, number, number], flip: boolean, hand = 0): void => {
    const step = (list: readonly number[], i: number): P2 => [i ? (list[i]! + list[i - 1]!) / 2 : list[0]!, i + 1 < list.length ? (list[i]! + list[i + 1]!) / 2 : list[i]!];
    const points = us.map((u, i) => vs.map((v, j) => {
      const c = corner(face, ...place(u, v));
      const [[u0, u1], [v0, v1]] = [step(us, i), step(vs, j)];
      c.n.crossVectors(at3(...place(u1, v)).sub(at3(...place(u0, v))), at3(...place(u, v1)).sub(at3(...place(u, v0))));
      if (c.n.lengthSq() < 1e-18) return c; // drawn together to a point: taken from its triangles below
      c.n.normalize().multiplyScalar(flip ? -1 : 1);
      return c;
    }));
    const tris: Corner[][] = [];
    for (let i = 0; i + 1 < us.length; i++) {
      for (let j = 0; j + 1 < vs.length; j++) {
        const q = [points[i]![j]!, points[i + 1]![j]!, points[i + 1]![j + 1]!, points[i]![j + 1]!];
        if (flip) q.reverse();
        for (const t of [[q[0]!, q[1]!, q[2]!], [q[0]!, q[2]!, q[3]!]]) if (!flat(t)) tris.push(t.map((c) => ({ ...c, n: c.n.clone() })));
      }
    }
    for (const t of tris) {
      for (const c of t) {
        if (!c.n.lengthSq()) c.n.crossVectors(t[1]!.p.clone().sub(t[0]!.p), t[2]!.p.clone().sub(t[0]!.p)).normalize();
        const k = key(c.p);
        const list = around.get(k);
        if (!list) around.set(k, [c.n.clone()]);
        else if (!list.some((m) => m.dot(c.n) > 0.99999)) list.push(c.n.clone());
      }
    }
    faces.push({ face, hand, tris });
  };
  grid('side', o.c, o.b, (c, b) => [1, b, c], true, 1);
  yield;
  grid('side', o.c, o.b, (c, b) => [-1, b, c], false, -1);
  yield;
  grid('front', o.a, o.b, (a, b) => [a, b, 0], true);
  grid('rear', o.a, o.b, (a, b) => [a, b, 1], false);
  grid('top', o.a, o.c, (a, c) => [a, 1, c], true);

  yield;
  // smooth across the edge between two faces wherever it is not sharp
  const sharp = Math.cos(((o.crease ?? 50) * Math.PI) / 180);
  for (const { tris } of faces) {
    for (const c of tris.flat()) {
      const own = c.n.clone();
      const met = around.get(key(c.p))!;
      if (met.length > 1) {
        c.n.set(0, 0, 0);
        for (const m of met) if (m.dot(own) >= sharp) c.n.add(m);
        c.n.normalize();
      }
    }
  }

  const byMat: Cloth = new Map();
  for (const { face, hand, tris } of faces) yield* dice(byMat, tris, o.mat, o.cuts.filter((c) => c.face === face && (!c.only || c.only === hand)));
  for (const [mat, [p, n]] of byMat) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p!, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(n!, 3));
    s.add(mat, g);
  }
}
