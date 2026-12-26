// Openings in the ground: where a stair goes down, the terrain, the streets on it and what is solid of both are left out.
// Pure, so that what is seen and what is solid is cut by the same lines.
import * as THREE from 'three';
import type { HeightTile } from './heightgrid';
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

/** Cuts a drawn mesh. A triangle that is touched stays in its place as nothing, the rest of it comes at the end: others count the triangles. */
export function cutGeometry(g: THREE.BufferGeometry, outlines: readonly Outline[]): void {
  if (!outlines.length || !g.index) return;
  const P = g.getAttribute('position');
  const old = g.index.array;
  const from: [number, number, number, Share][] = [];
  const index = Array.from(old);
  for (let k = 0; k < old.length; k += 3) {
    const [a, b, c] = [old[k]!, old[k + 1]!, old[k + 2]!];
    const left = leftOf([P.getX(a), P.getZ(a), P.getX(b), P.getZ(b), P.getX(c), P.getZ(c)], outlines);
    if (!left) continue;
    index[k + 1] = index[k + 2] = a;
    for (const s of left.flat()) {
      index.push(P.count + from.length);
      from.push([a, b, c, s]);
    }
  }
  if (index.length === old.length && !from.length) {
    g.setIndex(new THREE.BufferAttribute(Uint32Array.from(index), 1));
    return;
  }
  for (const [name, attribute] of Object.entries(g.attributes)) {
    const n = attribute.itemSize;
    const flat = attribute as THREE.BufferAttribute;
    const array = new (flat.array.constructor as Float32ArrayConstructor)((P.count + from.length) * n);
    const made = new THREE.BufferAttribute(array, n, attribute.normalized);
    // taken corner by corner: the file may hold several lists in one
    for (let i = 0; i < P.count; i++) for (let q = 0; q < n; q++) made.setComponent(i, q, attribute.getComponent(i, q));
    from.forEach(([a, b, c, s], i) => {
      for (let q = 0; q < n; q++) made.setComponent(P.count + i, q, s[0] * attribute.getComponent(a, q) + s[1] * attribute.getComponent(b, q) + s[2] * attribute.getComponent(c, q));
    });
    g.setAttribute(name, made);
  }
  g.setIndex(new THREE.BufferAttribute(Uint32Array.from(index), 1));
}

/** The same for solid triangles; `top`: only below this height. */
export function cutTriangles(t: Triangles, outlines: readonly Outline[], top?: number): Triangles {
  if (!outlines.length) return t;
  const v = t.vertices;
  const more: number[] = [];
  const index: number[] = [];
  let cut = false;
  for (let k = 0; k < t.indices.length; k += 3) {
    const [a, b, c] = [t.indices[k]! * 3, t.indices[k + 1]! * 3, t.indices[k + 2]! * 3];
    const left = leftOf([v[a]!, v[a + 2]!, v[b]!, v[b + 2]!, v[c]!, v[c + 2]!], outlines, top === undefined ? undefined : { y: [v[a + 1]!, v[b + 1]!, v[c + 1]!], top });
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
  readonly floors = new RaisedGround();

  /**
   * `clear`: railings and decks of bridges are cut away there, at every height. `gone`: outlines (x, z in turn) of buildings
   * that have a model of their own. `doors`: openings in walls of houses that stay (passages.ts).
   */
  constructor(private outlines: readonly Outline[], private clear: readonly Outline[] = [], private gone: readonly number[][] = [], readonly doors: readonly Carve[] = []) {}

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
