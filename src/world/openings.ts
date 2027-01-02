// Openings in the ground: where a stair goes down, the terrain, the streets on it and what is solid of both are left out.
// Pure, so that what is seen and what is solid is cut by the same lines.
import * as THREE from 'three';
import type { HeightTile } from './heightgrid';
import { Squares } from './lines';
import type { Pit } from './levels';
import type { Carve } from './passages';
import { RaisedGround } from './raised';
import type { Triangles } from './tiles/solids';

/** Corners of a convex outline: x, z. */
export type Outline = readonly (readonly [number, number])[];

/** A corner of a cut triangle as shares of the three old ones. */
type Share = [number, number, number];

const cross = (ax: number, az: number, bx: number, bz: number, x: number, z: number): number => (bx - ax) * (z - az) - (bz - az) * (x - ax);
const turn = (o: Outline): number => Math.sign(o.reduce((s, [x, z], i) => s + x * o[(i + 1) % o.length]![1] - o[(i + 1) % o.length]![0] * z, 0));

export function inside(o: Outline, x: number, z: number): boolean {
  const t = turn(o);
  return o.every(([ax, az], i) => cross(ax, az, ...o[(i + 1) % o.length]!, x, z) * t >= 0);
}

interface Box {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}
const boxes = new WeakMap<Outline, Box>();
export function boxOf(o: Outline): Box {
  let b = boxes.get(o);
  if (!b) {
    const [x, z] = [o.map((p) => p[0]), o.map((p) => p[1])];
    boxes.set(o, (b = { x0: Math.min(...x), x1: Math.max(...x), z0: Math.min(...z), z1: Math.max(...z) }));
  }
  return b;
}
/** Whether two boxes have something in common. */
export const meet = (a: Box, b: Box): boolean => a.x1 > b.x0 && a.x0 < b.x1 && a.z1 > b.z0 && a.z0 < b.z1;
const beside = (t: readonly number[], b: Box): boolean => Math.max(t[0]!, t[2]!, t[4]!) <= b.x0 || Math.min(t[0]!, t[2]!, t[4]!) >= b.x1 || Math.max(t[1]!, t[3]!, t[5]!) <= b.z0 || Math.min(t[1]!, t[3]!, t[5]!) >= b.z1;

/**
 * What is left of a triangle outside the outlines, as triangles of shares; null = it is not touched.
 * `under`: only what lies lower than `top` is taken away; the heights of the three corners.
 */
export function leftOf(t: readonly [number, number, number, number, number, number], outlines: readonly Outline[], under?: { y: Share; top: number }): Share[][] | null {
  if (outlines.every((o) => beside(t, boxOf(o)))) return null;
  const at = (s: Share): [number, number] => [s[0] * t[0] + s[1] * t[2] + s[2] * t[4], s[0] * t[1] + s[1] * t[3] + s[2] * t[5]];
  let pieces: Share[][] = [[[1, 0, 0], [0, 1, 0], [0, 0, 1]]];
  let touched = false;
  for (const o of outlines) {
    if (beside(t, boxOf(o))) continue;
    const way = turn(o);
    const next: Share[][] = [];
    for (const piece of pieces) {
      const outside: Share[][] = [];
      let rest = piece;
      for (let i = 0; i < o.length + (under ? 1 : 0) && rest.length > 2; i++) {
        const [a, c] = [o[i % o.length]!, o[(i + 1) % o.length]!];
        const long = Math.hypot(c[0] - a[0], c[1] - a[1]);
        const [out, within]: [Share[], Share[]] = [[], []];
        // metres inside of this side, the last one being the top
        const d = rest.map((s) => (i === o.length ? under!.top - s.reduce((sum, v, q) => sum + v * under!.y[q]!, 0) : (cross(a[0], a[1], c[0], c[1], ...at(s)) * way) / long));
        rest.forEach((s, k) => {
          const n = (k + 1) % rest.length;
          if (d[k]! <= 1e-5) out.push(s);
          if (d[k]! >= -1e-5) within.push(s);
          if ((d[k]! > 1e-5 && d[n]! < -1e-5) || (d[k]! < -1e-5 && d[n]! > 1e-5)) {
            const f = d[k]! / (d[k]! - d[n]!);
            const mid = s.map((v, q) => v + (rest[n]![q]! - v) * f) as Share;
            out.push(mid);
            within.push(mid);
          }
        });
        if (out.length > 2 && d.some((v) => v < -1e-5)) outside.push(out);
        rest = d.some((v) => v > 1e-5) ? within : [];
      }
      if (rest.length > 2) {
        touched = true;
        next.push(...outside);
      } else next.push(piece);
    }
    pieces = next;
  }
  return touched ? pieces.flatMap((p) => p.slice(2).map((_, i) => [p[0]!, p[i + 1]!, p[i + 2]!])) : null;
}

/** From so many outlines on, and for so many triangles, they are found by squares of so many metres; one that reaches over more squares than that is always looked at. */
const MANY = 8;
const TRIANGLES = 200;
const SIDE = 16;
const WIDE = 64;
const NONE: readonly Outline[] = [];

/** Gives the outlines whose box a triangle reaches into, in their order: with hundreds of them, asking each for every triangle takes longer than the cutting. */
function outlinesAt(outlines: readonly Outline[], triangles: number): (ax: number, az: number, bx: number, bz: number, cx: number, cz: number) => readonly Outline[] {
  const n = outlines.length;
  const box = new Float64Array(n * 4);
  const squares = n > MANY && triangles > TRIANGLES ? new Squares<number>(SIDE) : null;
  const always: number[] = [];
  outlines.forEach((o, i) => {
    const { x0, x1, z0, z1 } = boxOf(o);
    box.set([x0, x1, z0, z1], i * 4);
    if (squares && (squares.of(x1) - squares.of(x0) + 1) * (squares.of(z1) - squares.of(z0) + 1) <= WIDE) squares.add(x0, x1, z0, z1, i);
    else always.push(i);
  });
  const found: number[] = [];
  return (ax, az, bx, bz, cx, cz) => {
    const [x0, x1, z0, z1] = [Math.min(ax, bx, cx), Math.max(ax, bx, cx), Math.min(az, bz, cz), Math.max(az, bz, cz)];
    found.length = 0;
    const look = (i: number): void => {
      if (x1 > box[i * 4]! && x0 < box[i * 4 + 1]! && z1 > box[i * 4 + 2]! && z0 < box[i * 4 + 3]! && !found.includes(i)) found.push(i);
    };
    for (const i of always) look(i);
    if (squares) for (let p = squares.of(x0); p <= squares.of(x1); p++) for (let q = squares.of(z0); q <= squares.of(z1); q++) for (const i of squares.in(p, q)) look(i);
    return found.length ? found.sort((a, b) => a - b).map((i) => outlines[i]!) : NONE;
  };
}

/** So many metres, and at most so many squares, of the sheet on which every triangle looks first. */
const SHEET = 4;
const MOST = 1 << 16;

/** Says for a triangle's box whether it can reach into any outline at all. Nearly every triangle of a tile reaches into none. */
function sheetOf(outlines: readonly Outline[]): (x0: number, x1: number, z0: number, z1: number) => boolean {
  const all = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity };
  for (const o of outlines) {
    const b = boxOf(o);
    all.x0 = Math.min(all.x0, b.x0);
    all.x1 = Math.max(all.x1, b.x1);
    all.z0 = Math.min(all.z0, b.z0);
    all.z1 = Math.max(all.z1, b.z1);
  }
  const side = Math.max(SHEET, Math.sqrt(((all.x1 - all.x0 + SHEET) * (all.z1 - all.z0 + SHEET)) / MOST));
  const [i0, j0] = [Math.floor(all.x0 / side), Math.floor(all.z0 / side)];
  const [wide, deep] = [Math.floor(all.x1 / side) - i0 + 1, Math.floor(all.z1 / side) - j0 + 1];
  const taken = new Uint8Array(wide * deep);
  for (const o of outlines) {
    const b = boxOf(o);
    for (let j = Math.floor(b.z0 / side) - j0; j <= Math.floor(b.z1 / side) - j0; j++) for (let i = Math.floor(b.x0 / side) - i0; i <= Math.floor(b.x1 / side) - i0; i++) taken[j * wide + i] = 1;
  }
  return (x0, x1, z0, z1) => {
    if (x1 <= all.x0 || x0 >= all.x1 || z1 <= all.z0 || z0 >= all.z1) return false;
    const [left, right] = [Math.max(0, Math.floor(x0 / side) - i0), Math.min(wide - 1, Math.floor(x1 / side) - i0)];
    const last = Math.min(deep - 1, Math.floor(z1 / side) - j0);
    for (let j = Math.max(0, Math.floor(z0 / side) - j0); j <= last; j++) for (let i = left; i <= right; i++) if (taken[j * wide + i]) return true;
    return false;
  };
}

type Attribute = THREE.BufferAttribute | THREE.InterleavedBufferAttribute;
/** The numbers of an attribute corner by corner in a list of their own with room for `more` corners: the file may hold several lists in one. */
function roomier(a: Attribute, more: number): THREE.BufferAttribute {
  const n = a.itemSize;
  const old = a.array;
  const array = new (old.constructor as Float32ArrayConstructor)((a.count + more) * n);
  if (a instanceof THREE.InterleavedBufferAttribute) {
    const { stride } = a.data;
    for (let i = 0; i < a.count; i++) for (let q = 0; q < n; q++) array[i * n + q] = old[i * stride + a.offset + q]!;
  } else array.set(old.subarray(0, a.count * n) as Float32Array);
  return new THREE.BufferAttribute(array, n, a.normalized);
}

/** Cuts a drawn mesh; `top`: only below this height. A triangle that is touched stays in its place as nothing, the rest of it comes at the end: others count the triangles. */
export function cutGeometry(g: THREE.BufferGeometry, outlines: readonly Outline[], top?: number): void {
  if (!outlines.length || !g.index) return;
  const P = g.getAttribute('position');
  const old = g.index.array;
  const at = outlinesAt(outlines, old.length / 3);
  const reaches = sheetOf(outlines);
  // straight from the list: getX and getZ for every corner of a tile take longer than the cutting
  const inOne = P instanceof THREE.InterleavedBufferAttribute;
  const [list, stride, first] = P.normalized ? [null, 0, 0] : inOne ? [P.data.array, P.data.stride, P.offset] : [P.array, P.itemSize, 0];
  const X = (i: number): number => (list ? list[i * stride + first]! : P.getX(i));
  const Z = (i: number): number => (list ? list[i * stride + first + 2]! : P.getZ(i));
  const from: [number, number, number, Share][] = [];
  const gone: number[] = [];
  const more: number[] = [];
  for (let k = 0; k < old.length; k += 3) {
    const a = old[k]!;
    const b = old[k + 1]!;
    const c = old[k + 2]!;
    const ax = X(a);
    const az = Z(a);
    const bx = X(b);
    const bz = Z(b);
    const cx = X(c);
    const cz = Z(c);
    if (!reaches(Math.min(ax, bx, cx), Math.max(ax, bx, cx), Math.min(az, bz, cz), Math.max(az, bz, cz))) continue;
    const near = at(ax, az, bx, bz, cx, cz);
    const left = near.length ? leftOf([ax, az, bx, bz, cx, cz], near, top === undefined ? undefined : { y: [P.getY(a), P.getY(b), P.getY(c)], top }) : null;
    if (!left) continue;
    gone.push(k);
    for (const t of left) for (const s of t) {
      more.push(P.count + from.length);
      from.push([a, b, c, s]);
    }
  }
  const index = new Uint32Array(old.length + more.length);
  index.set(old);
  index.set(more, old.length);
  for (const k of gone) index[k + 1] = index[k + 2] = index[k]!;
  if (from.length) {
    for (const [name, attribute] of Object.entries(g.attributes) as [string, Attribute][]) {
      const made = roomier(attribute, from.length);
      const n = made.itemSize;
      from.forEach(([a, b, c, s], i) => {
        for (let q = 0; q < n; q++) made.setComponent(P.count + i, q, s[0] * attribute.getComponent(a, q) + s[1] * attribute.getComponent(b, q) + s[2] * attribute.getComponent(c, q));
      });
      g.setAttribute(name, made);
    }
  }
  g.setIndex(new THREE.BufferAttribute(index, 1));
}

/** The same for solid triangles; `top`: only below this height. */
export function cutTriangles(t: Triangles, outlines: readonly Outline[], top?: number): Triangles {
  if (!outlines.length) return t;
  const v = t.vertices;
  const at = outlinesAt(outlines, t.indices.length / 3);
  const more: number[] = [];
  const index: number[] = [];
  let cut = false;
  for (let k = 0; k < t.indices.length; k += 3) {
    const [a, b, c] = [t.indices[k]! * 3, t.indices[k + 1]! * 3, t.indices[k + 2]! * 3];
    const near = at(v[a]!, v[a + 2]!, v[b]!, v[b + 2]!, v[c]!, v[c + 2]!);
    const left = near.length ? leftOf([v[a]!, v[a + 2]!, v[b]!, v[b + 2]!, v[c]!, v[c + 2]!], near, top === undefined ? undefined : { y: [v[a + 1]!, v[b + 1]!, v[c + 1]!], top }) : null;
    if (!left) {
      index.push(a / 3, b / 3, c / 3);
      continue;
    }
    cut = true;
    for (const s of left.flat()) {
      index.push((v.length + more.length) / 3);
      for (let q = 0; q < 3; q++) more.push(s[0] * v[a + q]! + s[1] * v[b + q]! + s[2] * v[c + q]!);
    }
  }
  if (!cut) return t;
  const vertices = new Float32Array(v.length + more.length);
  vertices.set(v);
  vertices.set(more, v.length);
  return { vertices, indices: Uint32Array.from(index) };
}

/** A part of a tile's height grid: cells i0 to i1 (east) and j0 to j1 (south), the last ones not included. */
export interface Field {
  i0: number;
  i1: number;
  j0: number;
  j1: number;
}

/** The solid terrain of a tile with openings: whole rectangles of the grid, and triangles for the cells round the openings. */
export function openTerrain(t: HeightTile, outlines: readonly Outline[]): { fields: Field[]; rest: Triangles } {
  const n = t.samples - 1;
  const step = t.size / n;
  let fields: Field[] = [{ i0: 0, i1: n, j0: 0, j1: n }];
  const v: number[] = [];
  const solid: number[] = [];
  const cell = (at: number, from: number): number => Math.min(n, Math.max(0, Math.floor((at - from) / step)));
  for (const o of outlines) {
    const b = boxOf(o);
    const [a0, a1, b0, b1] = [cell(b.x0, t.x0), Math.min(n, cell(b.x1, t.x0) + 1), cell(b.z0, t.z0), Math.min(n, cell(b.z1, t.z0) + 1)];
    if (b.x1 <= t.x0 || b.x0 >= t.x0 + t.size || b.z1 <= t.z0 || b.z0 >= t.z0 + t.size) continue;
    fields = fields.flatMap((f) => {
      const [i0, i1, j0, j1] = [Math.max(f.i0, a0), Math.min(f.i1, a1), Math.max(f.j0, b0), Math.min(f.j1, b1)];
      if (i0 >= i1 || j0 >= j1) return [f];
      for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) {
        const first = v.length / 3;
        for (const [q, r] of [[i, j], [i + 1, j], [i, j + 1], [i + 1, j + 1]] as const) v.push(t.x0 + q * step, t.heights[r * t.samples + q]!, t.z0 + r * step);
        solid.push(first, first + 2, first + 1, first + 1, first + 2, first + 3); // the same diagonal as the grid
      }
      return [
        { i0: f.i0, i1: f.i1, j0: f.j0, j1: j0 }, { i0: f.i0, i1: f.i1, j0: j1, j1: f.j1 },
        { i0: f.i0, i1: i0, j0, j1 }, { i0: i1, i1: f.i1, j0, j1 },
      ].filter((r) => r.i0 < r.i1 && r.j0 < r.j1);
    });
  }
  return { fields, rest: cutTriangles({ vertices: Float32Array.from(v), indices: Uint32Array.from(solid) }, outlines) };
}

/** All openings of a world, and the floors that lie below its ground. */
export class Openings {
  readonly floors = new RaisedGround(0.003);
  /** Pits of the old ground beside openings, which levels.ts fills. */
  pits: readonly Pit[] = [];

  /**
   * `clear`: railings and decks of bridges are cut away there, at every height. `gone`: outlines (x, z in turn) of buildings
   * that have a model of their own. `doors`: openings in walls of houses that stay (passages.ts).
   */
  constructor(private outlines: readonly Outline[], private clear: readonly Outline[] = [], private gone: readonly number[][] = [], public doors: readonly Carve[] = []) {}

  /** What another part of the game opens as well. */
  add(outlines: readonly Outline[], gone: readonly number[][] = [], doors: readonly Carve[] = [], clear: readonly Outline[] = []): void {
    this.outlines = [...this.outlines, ...outlines];
    this.gone = [...this.gone, ...gone];
    this.doors = [...this.doors, ...doors];
    this.clear = [...this.clear, ...clear];
  }

  get all(): readonly Outline[] {
    return this.outlines;
  }

  /** Those that touch a tile. */
  of(x0: number, z0: number, size: number): Outline[] {
    return this.touching(this.outlines, x0, z0, size);
  }

  clearOf(x0: number, z0: number, size: number): Outline[] {
    // a house belongs to one tile and may stand out of it
    return this.touching(this.clear, x0 - 60, z0 - 60, size + 120);
  }

  /** Solid walls of a tile with what is open in them. */
  clearWalls(t: Triangles, x0: number, z0: number, size: number): Triangles {
    let walls = cutTriangles(t, this.clearOf(x0, z0, size));
    for (const { centre: [x, z], along: [ux, uz], half: [a, b], y } of this.doors) {
      if (x < x0 - 60 || x > x0 + size + 60 || z < z0 - 60 || z > z0 + size + 60) continue;
      walls = cutTriangles(walls, [([[1, 1], [1, -1], [-1, -1], [-1, 1]] as const).map(([p, q]) => [x + ux * a * p - uz * b * q, z + uz * a * p + ux * b * q] as const)], y[1]);
    }
    return walls;
  }

  goneOf(x0: number, z0: number, size: number): number[][] {
    return this.gone.filter((r) => r.some((x, i) => i % 2 === 0 && x > x0 - 5 && x < x0 + size + 5 && r[i + 1]! > z0 - 5 && r[i + 1]! < z0 + size + 5));
  }

  private touching(list: readonly Outline[], x0: number, z0: number, size: number): Outline[] {
    return list.filter((o) => {
      const b = boxOf(o);
      return b.x1 > x0 && b.x0 < x0 + size && b.z1 > z0 && b.z0 < z0 + size;
    });
  }

  has(x: number, z: number): boolean {
    return this.outlines.some((o) => Math.abs(o[0]![0] - x) < 60 && Math.abs(o[0]![1] - z) < 60 && inside(o, x, z));
  }
}
