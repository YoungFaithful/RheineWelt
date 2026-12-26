// Cuts upright openings into the flat walls of a mesh: every triangle of the wall loses the part inside the opening.
import * as THREE from 'three';

/** In the wall's own metres: t to the right as seen from outside, y up. */
export interface Hole {
  t0: number;
  t1: number;
  y0: number;
  y1: number;
}
/** A corner with everything the shader wants to know about it: t, y, then the numbers of all attributes. */
type Corner = readonly number[];
type Piece = readonly Corner[];

/** The part of a flat piece on one side of an upright or level line: axis 0 = t, 1 = y; `side` 1 keeps what lies beyond `at`. */
function half(piece: Piece, axis: 0 | 1, at: number, side: number): Piece {
  const out: Corner[] = [];
  piece.forEach((a, i) => {
    const b = piece[(i + 1) % piece.length]!;
    const [da, db] = [(a[axis]! - at) * side, (b[axis]! - at) * side];
    if (da >= 0) out.push(a);
    if ((da > 0 && db < 0) || (da < 0 && db > 0)) {
      const f = da / (da - db);
      out.push(a.map((v, k) => v + (b[k]! - v) * f));
    }
  });
  return out.length > 2 ? out : [];
}

export function areaOf(piece: Piece): number {
  let sum = 0;
  piece.forEach((a, i) => {
    const b = piece[(i + 1) % piece.length]!;
    sum += a[0]! * b[1]! - b[0]! * a[1]!;
  });
  return Math.abs(sum) / 2;
}

export const insideHole = (piece: Piece, h: Hole): Piece => half(half(half(half(piece, 0, h.t0, 1), 0, h.t1, -1), 1, h.y0, 1), 1, h.y1, -1);

export function outsideHole(piece: Piece, h: Hole): Piece[] {
  const out: Piece[] = [];
  let rest = piece;
  for (const [axis, at, side] of [[0, h.t0, -1], [0, h.t1, 1], [1, h.y0, -1], [1, h.y1, 1]] as const) {
    const away = half(rest, axis, at, side);
    if (areaOf(away) > 1e-5) out.push(away);
    rest = half(rest, axis, at, -side);
  }
  return out;
}

const NAMES = ['position', 'normal', 'uv', 'color'] as const;
const SIZES = { position: 3, normal: 3, uv: 2, color: 4 } as const;
export interface Cut {
  /** where a corner of the mesh lies in the wall: t, y */
  at: (corner: number) => readonly [number, number];
  holes: readonly Hole[];
}

/** The mesh's geometry with openings: `cuts` says for the number of a triangle what is cut out of it. */
export function cutHoles(g: THREE.BufferGeometry, cuts: ReadonlyMap<number, Cut>): THREE.BufferGeometry {
  const from = NAMES.map((n) => g.getAttribute(n) as THREE.BufferAttribute);
  const index = g.index!.array;
  const keep: number[] = [];
  const added: Corner[] = [];
  const base = from[0]!.count;
  for (let k = 0; k < index.length; k += 3) {
    const cut = cuts.get(k / 3);
    if (!cut) {
      keep.push(index[k]!, index[k + 1]!, index[k + 2]!);
      continue;
    }
    const whole = [0, 1, 2].map((q) => {
      const i = index[k + q]!;
      return [...cut.at(i), ...NAMES.flatMap((n, a) => Array.from({ length: SIZES[n] }, (_, c) => from[a]!.getComponent(i, c)))];
    });
    for (const p of cut.holes.reduce<Piece[]>((pieces, h) => pieces.flatMap((x) => outsideHole(x, h)), [whole])) {
      const first = base + added.length;
      added.push(...p);
      for (let q = 1; q + 1 < p.length; q++) keep.push(first, first + q, first + q + 1);
    }
  }
  const out = new THREE.BufferGeometry();
  let at = 2;
  NAMES.forEach((n, a) => {
    const f = from[a]!;
    const Kind = f.array.constructor as new (n: number) => THREE.TypedArray;
    const width = SIZES[n] === 3 ? 4 : SIZES[n]; // corners stay on full words
    const to = new THREE.BufferAttribute(new Kind((base + added.length) * width), width, f.normalized);
    const whole = !f.normalized && !(f.array instanceof Float32Array);
    for (let i = 0; i < base; i++) for (let c = 0; c < SIZES[n]; c++) to.setComponent(i, c, f.getComponent(i, c));
    added.forEach((corner, i) => {
      for (let c = 0; c < SIZES[n]; c++) to.setComponent(base + i, c, whole ? Math.round(corner[at + c]!) : corner[at + c]!);
    });
    out.setAttribute(n, to);
    at += SIZES[n];
  });
  return out.setIndex(keep);
}
