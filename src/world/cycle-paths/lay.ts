// Lays the cycle paths into the baked streets: what lies under a path is cut out of its mesh, triangle by triangle, and given back
// as a surface of the path, with the heights it had. So nothing lies on top of anything, and there is no new mesh.
import * as THREE from 'three';
import data from '@region/content/traffic/cycle-paths.json';
import { leftOf } from '../openings';
import { cellsOf, strokesOf, treeAt, type Cell, type Laid, type Lane, type Stretch } from './plan';

interface Surface {
  geometry: THREE.BufferGeometry;
  kind: string;
}

/** What a path may take the place of. The carriageway, its gutter and the kerb stay. */
const GROUND = /^(pave|verge|bank|path|drive)_/;
const GRID = 4;
type Share = [number, number, number];

export const stretches = data.stretches as unknown as readonly Stretch[];
export const lanes = data.lanes as unknown as readonly Lane[];
const ROAD = /^road_(?!motorway)/;

function cellsIn<T extends { line: number[] }>(t: { x0: number; z0: number; size: number }, all: readonly T[], cells: (s: T) => Cell[]): Cell[] {
  return all.flatMap((s) => {
    let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (let i = 0; i < s.line.length; i += 2) {
      x0 = Math.min(x0, s.line[i]!);
      x1 = Math.max(x1, s.line[i]!);
      z0 = Math.min(z0, s.line[i + 1]!);
      z1 = Math.max(z1, s.line[i + 1]!);
    }
    return x1 > t.x0 - 3 && x0 < t.x0 + t.size + 3 && z1 > t.z0 - 3 && z0 < t.z0 + t.size + 3 ? cells(s) : [];
  });
}

/** The part of a triangle inside a cell, as shares of its corners. */
function within(t: readonly number[], { outline: o }: Cell): Share[] {
  let ring: Share[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const way = Math.sign((o[1][0] - o[0][0]) * (o[2][1] - o[0][1]) - (o[1][1] - o[0][1]) * (o[2][0] - o[0][0]));
  for (let i = 0; i < 4 && ring.length > 2; i++) {
    const [[ax, az], [bx, bz]] = [o[i]!, o[(i + 1) % 4]!];
    const l = Math.hypot(bx - ax, bz - az) || 1;
    const d = ring.map(([a, b, c]) => (((bx - ax) * (a * t[1]! + b * t[3]! + c * t[5]! - az) - (bz - az) * (a * t[0]! + b * t[2]! + c * t[4]! - ax)) * way) / l);
    const next: Share[] = [];
    ring.forEach((s, k) => {
      const n = (k + 1) % ring.length;
      if (d[k]! >= 0) next.push(s);
      if (d[k]! >= 0 !== d[n]! >= 0) {
        const f = d[k]! / (d[k]! - d[n]!);
        next.push(s.map((v, q) => v + (ring[n]![q]! - v) * f) as Share);
      }
    });
    ring = next;
  }
  return ring.length > 2 ? ring : [];
}

/** Metres from the border to the walkers towards the street, and along the stretch. */
export function placeIn({ outline: [a, b, c, d], from, to, width }: Cell, x: number, z: number): [number, number] {
  const off = ([px, pz]: readonly number[], [qx, qz]: readonly number[]): number => Math.abs((qx! - px!) * (z - pz!) - (qz! - pz!) * (x - px!)) / (Math.hypot(qx! - px!, qz! - pz!) || 1);
  const [begin, end, street, walkers] = [off(a, b), off(c, d), off(a, d), off(b, c)];
  const all = Math.hypot(b[0] - a[0], b[1] - a[1]);
  return [(walkers / (street + walkers || 1)) * all - (all - width), from + ((to - from) * begin) / (begin + end || 1)];
}

interface Made {
  pos: number[];
  nrm: number[];
  uv: number[];
  uv1: number[];
  tree: number[];
  idx: number[];
}

/**
 * Cuts the paths of a tile out of `surfaces`, in place, and returns their own surfaces. Their numbers for the shader: `uv` = metres
 * from the border to the walkers (below 0: the border itself) and along; `uv1` = age, width / 4; `userData.tree` = `treeAt`.
 */
export function layCyclePaths(surfaces: readonly Surface[], tile: { x0: number; z0: number; size: number }): Surface[] {
  return [...layCells(surfaces, GROUND, cellsIn(tile, stretches, cellsOf)), ...layCells(surfaces, ROAD, cellsIn(tile, lanes, strokesOf))];
}

/** Is there anything to lay in this tile? */
export const hasCyclePaths = (tile: { x0: number; z0: number; size: number }): boolean => cellsIn(tile, stretches, cellsOf).length + cellsIn(tile, lanes, strokesOf).length > 0;

/** The edging of the paving is laid from the whole paving: no stone, joint or fringe of it lies across a path. */
export function clearCyclePaths(strips: readonly Surface[], tile: { x0: number; z0: number; size: number }): void {
  layCells(strips, /./, cellsIn(tile, stretches, cellsOf));
}

function layCells(surfaces: readonly Surface[], ground: RegExp, cells: readonly Cell[]): Surface[] {
  if (!cells.length) return [];
  const grid = new Map<number, Cell[]>();
  const name = (i: number, j: number): number => i * 100003 + j;
  for (const c of cells) {
    const [x, z] = [c.outline.map((p) => p[0]), c.outline.map((p) => p[1])];
    for (let i = Math.floor(Math.min(...x) / GRID); i <= Math.floor(Math.max(...x) / GRID); i++) {
      for (let j = Math.floor(Math.min(...z) / GRID); j <= Math.floor(Math.max(...z) / GRID); j++) {
        const there = grid.get(name(i, j));
        if (there) there.push(c);
        else grid.set(name(i, j), [c]);
      }
    }
  }
  const made = new Map<Laid, Made>();
  for (const { geometry: g, kind } of surfaces) {
    if (!ground.test(kind) || !g.index) continue;
    const [P, N, I] = [g.getAttribute('position'), g.getAttribute('normal'), g.index];
    const index: number[] = [];
    const more: [number, number, number, Share][] = [];
    let cut = false;
    for (let k = 0; k < I.count; k += 3) {
      const v = [I.getX(k), I.getX(k + 1), I.getX(k + 2)] as const;
      const t = [P.getX(v[0]), P.getZ(v[0]), P.getX(v[1]), P.getZ(v[1]), P.getX(v[2]), P.getZ(v[2])] as const;
      const near = new Set<Cell>();
      for (let i = Math.floor(Math.min(t[0], t[2], t[4]) / GRID); i <= Math.floor(Math.max(t[0], t[2], t[4]) / GRID); i++) {
        for (let j = Math.floor(Math.min(t[1], t[3], t[5]) / GRID); j <= Math.floor(Math.max(t[1], t[3], t[5]) / GRID); j++) for (const c of grid.get(name(i, j)) ?? []) near.add(c);
      }
      const left = near.size ? leftOf(t, [...near].map((c) => c.outline)) : null;
      if (!left) {
        index.push(...v);
        continue;
      }
      cut = true;
      for (const s of left.flat()) {
        index.push(P.count + more.length);
        more.push([...v, s]);
      }
      // the soft fringe of a lawn ends at the path
      if (kind.endsWith('_edge')) continue;
      for (const c of near) {
        const ring = within(t, c);
        if (!ring.length) continue;
        let m = made.get(c.kind);
        if (!m) made.set(c.kind, (m = { pos: [], nrm: [], uv: [], uv1: [], tree: [], idx: [] }));
        const first = m.pos.length / 3;
        for (const s of ring) {
          const mix = (f: (i: number) => number): number => f(v[0]) * s[0] + f(v[1]) * s[1] + f(v[2]) * s[2];
          const [x, z] = [mix((i) => P.getX(i)), mix((i) => P.getZ(i))];
          m.pos.push(x, mix((i) => P.getY(i)), z);
          m.nrm.push(mix((i) => N.getX(i)), mix((i) => N.getY(i)), mix((i) => N.getZ(i)));
          m.uv.push(...placeIn(c, x, z));
          m.uv1.push(c.age, c.width / 4);
          m.tree.push(Math.round(255 * treeAt(c.trees, x, z)));
        }
        for (let i = 1; i + 1 < ring.length; i++) m.idx.push(first, first + i, first + i + 1);
      }
    }
    if (!cut) continue;
    for (const [key, a] of Object.entries(g.attributes)) {
      const own = new THREE.BufferAttribute(new Float32Array((P.count + more.length) * a.itemSize), a.itemSize);
      for (let i = 0; i < P.count; i++) for (let q = 0; q < a.itemSize; q++) own.setComponent(i, q, a.getComponent(i, q));
      more.forEach(([a0, a1, a2, s], i) => {
        for (let q = 0; q < a.itemSize; q++) own.setComponent(P.count + i, q, s[0] * a.getComponent(a0, q) + s[1] * a.getComponent(a1, q) + s[2] * a.getComponent(a2, q));
      });
      g.setAttribute(key, own);
    }
    g.setIndex(index);
  }
  return [...made].map(([kind, m]) => {
    const geometry = new THREE.BufferGeometry();
    for (const [key, list, n] of [['position', m.pos, 3], ['normal', m.nrm, 3], ['uv', m.uv, 2], ['uv1', m.uv1, 2]] as const) geometry.setAttribute(key, new THREE.Float32BufferAttribute(list, n));
    geometry.setIndex(m.idx);
    geometry.userData.tree = Uint8Array.from(m.tree);
    return { geometry, kind };
  });
}

