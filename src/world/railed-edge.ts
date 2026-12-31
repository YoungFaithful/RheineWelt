// Ground that stands firm up to a railing beside water (switch `railedEdges`). The surveyed ground is a grid of 2 m: beside a ditch
// it runs down from the last point on the pavement to the first one in the water, so the paving sagged for a metre and a half
// before its edge, the posts stood in the slope, each at another height, and the rails went up and down with them. Here the ground on
// the land side gets the height it has further in, evened out along the railing; paving, solid ground, posts and the wall below them
// take the same number. Which railings: content/ground/railed-edges.json of the region. Pure but for the pieces of paving.
import listed from '@region/content/ground/railed-edges.json';
import * as THREE from 'three';
import { isOn } from '../core/switches';
import type { GroundAt } from '../core/types';
import type { BarrierFile, BarrierRun } from './barriers/plan';
import type { HeightTile } from './heightgrid';
import { LyingOn } from './lying-on';
import { geometryOf } from './meshes';
import { cutGeometry, type Outline } from './openings';

export interface RailedEdge {
  id: string;
  line: number[];
  /** Colour of the railing (barriers/shapes.ts). */
  wall?: boolean;
  without?: string[];
  /** x, z and height of places on the border of two tiles. */
  meets?: number[][];
}
interface Tile {
  x0: number;
  z0: number;
  size: number;
}
export const EDGES = listed.edges as RailedEdge[];

/** Metres from the railing inwards where the ground is asked for its height; a cell of the grid further in than any slope reaches. */
const INNER = [2.4, 3, 3.6] as const;
/** Metres from the railing up to which the ground is raised: on land, and under the posts. */
const LAND = 3.4;
const POSTS = 0.3;
/** A bank higher than this is none: the railing stands on something else, metres. */
const MOST = 1.4;
/** Metres along the railing over which its height is evened out, to each side. */
const EVEN = 5;
/** From the border of the tile along the railing, metres: the height both tiles know, only the own one. */
const MEETS = [6, 12] as const;
/** Paving lies so high over the ground. */
const OVER = 0.06;
/** The new paving goes on so far under the railing, metres. */
const UNDER = 0.1;
const STEP = 1;
/** Half the thickness of the wall with its flat stones, metres. */
const ON_WALL = 0.23;
/** So deep is the water at least at the wall, metres. */
const OPEN = 0.3;
/** Where the drawn ground goes down beside the railing, and by how much, metres. */
const SUNK = { water: 2.6, land: 1.4, by: 4 };

const smooth = (a: number, b: number, v: number): number => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

interface Station {
  x: number;
  z: number;
  /** To the land. */
  nx: number;
  nz: number;
  y: number;
}

export class FirmEdge {
  private lines: Station[][] = [];
  private readonly box = { x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity };

  /** `groundAt`: the ground as it was, null outside of the tile. */
  constructor(private tile: Tile, private groundAt: GroundAt, edges: readonly RailedEdge[] = EDGES) {
    for (const e of edges) {
      const s = this.stations(e);
      if (!s) continue;
      this.lines.push(s);
      const b = this.box;
      for (const p of s) Object.assign(b, { x0: Math.min(b.x0, p.x), z0: Math.min(b.z0, p.z), x1: Math.max(b.x1, p.x), z1: Math.max(b.z1, p.z) });
    }
  }

  get empty(): boolean {
    return !this.lines.length;
  }

  private stations({ line, meets = [] }: RailedEdge): Station[] | null {
    const { x0, z0, size } = this.tile;
    const spots: Station[] = [];
    for (let i = 0; i + 3 < line.length; i += 2) {
      const [ax, az, dx, dz] = [line[i]!, line[i + 1]!, line[i + 2]! - line[i]!, line[i + 3]! - line[i + 1]!];
      const l = Math.hypot(dx, dz);
      const n = Math.max(1, Math.round(l / STEP));
      for (let k = 0; k < n + (i + 5 > line.length ? 1 : 0); k++) spots.push({ x: ax + (dx * k) / n, z: az + (dz * k) / n, nx: 0, nz: 0, y: NaN });
    }
    if (!spots.some((p) => p.x > x0 - LAND && p.x < x0 + size + LAND && p.z > z0 - LAND && p.z < z0 + size + LAND)) return null;
    // across, turning evenly through corners
    spots.forEach((p, i) => {
      const [a, b] = [spots[Math.max(0, i - 2)]!, spots[Math.min(spots.length - 1, i + 2)]!];
      const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      [p.nx, p.nz] = [-(b.z - a.z) / l, (b.x - a.x) / l];
    });
    const at = (p: Station, d: number): number => this.groundAt(p.x + p.nx * d, p.z + p.nz * d) ?? NaN;
    // the land is the higher side
    let lean = 0;
    for (const p of spots) lean += at(p, 2.5) - at(p, -2.5) || 0;
    if (lean < 0) for (const p of spots) [p.nx, p.nz] = [-p.nx, -p.nz];
    const known = meets.filter((m) => m[0]! >= x0 - 1 && m[0]! <= x0 + size + 1 && m[1]! >= z0 - 1 && m[1]! <= z0 + size + 1);
    const raw = spots.map((p) => {
      const inner = INNER.map((d) => at(p, d)).filter((y) => !Number.isNaN(y)).sort((a, b) => a - b);
      const own = at(p, 0);
      const firm = inner[inner.length >> 1] ?? NaN;
      return firm - own > MOST ? own : firm;
    });
    const each = (v: number[], f: (near: number[]) => number): number[] =>
      v.map((_, k) => {
        const near = v.slice(Math.max(0, k - EVEN), k + EVEN + 1).filter((y) => !Number.isNaN(y));
        return near.length ? f(near) : NaN;
      });
    const calm = each(each(raw, (near) => near.sort((a, b) => a - b)[near.length >> 1]!), (near) => near.reduce((a, b) => a + b) / near.length);
    spots.forEach((p, i) => {
      p.y = calm[i]!;
      for (const [x, z, y] of known as [number, number, number][]) {
        const f = smooth(MEETS[1], MEETS[0], Math.hypot(p.x - x, p.z - z));
        if (f) p.y = Number.isNaN(p.y) ? y : p.y + (y - p.y) * f;
      }
    });
    return spots;
  }

  /** Height of the firm ground at a place, and how far it is behind the railing (below 0: over the water); null where there is none. */
  private near(x: number, z: number): { y: number; d: number } | null {
    const b = this.box;
    if (x < b.x0 - LAND || x > b.x1 + LAND || z < b.z0 - LAND || z > b.z1 + LAND) return null;
    let best: { y: number; d: number } | null = null;
    let least = LAND + 0.5;
    for (const s of this.lines) {
      for (let i = 0; i + 1 < s.length; i++) {
        const [a, b] = [s[i]!, s[i + 1]!];
        if (Math.abs(a.x - x) > 6 || Math.abs(a.z - z) > 6) continue;
        const [dx, dz] = [b.x - a.x, b.z - a.z];
        const l2 = dx * dx + dz * dz || 1;
        const raw = ((x - a.x) * dx + (z - a.z) * dz) / l2;
        // beyond its ends the railing holds nothing
        if ((i === 0 && raw < 0) || (i + 2 === s.length && raw > 1)) continue;
        const t = Math.min(1, Math.max(0, raw));
        const [px, pz] = [x - a.x - dx * t, z - a.z - dz * t];
        const far = Math.hypot(px, pz);
        const y = a.y + (b.y - a.y) * t;
        if (far >= least || Number.isNaN(y)) continue;
        least = far;
        best = { y, d: far * (px * (a.nx + b.nx) + pz * (a.nz + b.nz) >= 0 ? 1 : -1) };
      }
    }
    return best;
  }

  /** Height of the ground that the railing holds; null away from it. */
  readonly at = (x: number, z: number): number | null => {
    const n = this.near(x, z);
    return n && n.d > -POSTS && n.d < LAND ? n.y : null;
  };

  /** Raises the points of the grid behind the railing. Lower than they were they never get. */
  raise(h: HeightTile): void {
    const step = h.size / (h.samples - 1);
    const todo = new Map<number, number>();
    for (const s of this.lines) {
      for (const p of s) {
        const [ci, cj] = [Math.round((p.x - h.x0) / step), Math.round((p.z - h.z0) / step)];
        for (let j = Math.max(0, cj - 2); j <= Math.min(h.samples - 1, cj + 2); j++) for (let i = Math.max(0, ci - 2); i <= Math.min(h.samples - 1, ci + 2); i++) todo.set(j * h.samples + i, 0);
      }
    }
    for (const o of todo.keys()) {
      const n = this.near(h.x0 + (o % h.samples) * step, h.z0 + Math.floor(o / h.samples) * step);
      if (n && n.d >= 0 && n.d < LAND) h.heights[o] = Math.max(h.heights[o]!, n.y);
    }
  }

  /**
   * The ground as it is drawn, [x, y, z, …]: its grid is wider than the wall is thick, so it would stand out of the wall as a slope.
   * It goes down under the paving, which is whole there; who walks still walks on the heights.
   */
  sink(v: Float32Array): void {
    for (let k = 0; k < v.length; k += 3) {
      const n = this.near(v[k]!, v[k + 2]!);
      if (n && n.d > -SUNK.water && n.d < SUNK.land) v[k + 1] = Math.min(v[k + 1]!, n.y - SUNK.by);
    }
  }

  /** The water goes on to the wall: the bank of the survey that stood out of it there is gone. `over`: the ground over the water, per point of the grid. */
  openWater(h: Omit<HeightTile, 'heights'>, over: Float32Array): void {
    const step = h.size / (h.samples - 1);
    for (let k = 0; k < over.length; k++) {
      const n = this.near(h.x0 + (k % h.samples) * step, h.z0 + Math.floor(k / h.samples) * step);
      if (n && n.d > -SUNK.water && n.d < SUNK.land) over[k] = Math.min(over[k]!, -OPEN);
    }
  }

  /** Raises points of paving, [x, y, z, …], that hang down towards the railing. */
  lift(v: Float32Array): void {
    for (let k = 0; k < v.length; k += 3) {
      const y = this.at(v[k]!, v[k + 2]!);
      if (y !== null && y - v[k + 1]! < MOST) v[k + 1] = Math.max(v[k + 1]!, y + OVER);
    }
  }

  liftGeometry(g: THREE.BufferGeometry): void {
    const P = g.getAttribute('position');
    for (let k = 0; k < P.count; k++) {
      const y = this.at(P.getX(k), P.getZ(k));
      if (y !== null && y - P.getY(k) < MOST) P.setY(k, Math.max(P.getY(k), y + OVER));
    }
    P.needsUpdate = true;
  }

  /** What lies in front of the railing, from so many metres over the water on: the baked slope behind a pavement goes on there, and hung down the wall. */
  private front(from: number): Outline[] {
    return this.lines.flatMap((s) =>
      s.slice(1).map((b, i): Outline => {
        const a = s[i]!;
        const at = (p: Station, d: number): [number, number] => [p.x - p.nx * d, p.z - p.nz * d];
        return [at(a, from), at(b, from), at(b, SUNK.water), at(a, SUNK.water)];
      }),
    );
  }

  /** Takes away what hangs over the water: green slopes, and paving beyond the posts. */
  clear(pieces: readonly { geometry: THREE.BufferGeometry; kind: string }[]): void {
    const over = this.front(0);
    for (const p of pieces) if (/^(verge|bank)_/.test(p.kind)) cutGeometry(p.geometry, over);
    const paved = this.front(UNDER);
    for (const p of pieces) if (/^(pave|path)_/.test(p.kind)) cutGeometry(p.geometry, paved);
  }

  /** The same for the seams beside paving, which may lie on the wall. */
  clearSeams(strips: readonly { geometry: THREE.BufferGeometry }[]): void {
    const over = this.front(ON_WALL);
    for (const e of strips) cutGeometry(e.geometry, over);
  }

  /** Paving from the edge of the pavement on up to the railing, where a pavement ends before it. Lawn in between goes. Only inside the tile. */
  paving(pieces: readonly { geometry: THREE.BufferGeometry; kind: string }[]): { geometry: THREE.BufferGeometry; kind: string }[] {
    const { x0, z0, size } = this.tile;
    const inside = (x: number, z: number): boolean => x >= x0 && x <= x0 + size && z >= z0 && z <= z0 + size;
    const laid = new Map<string, LyingOn>();
    for (const p of pieces) if (/^(pave_|bank_paved|path_paving)/.test(p.kind) && !p.kind.endsWith('_edge')) laid.set(p.kind, (laid.get(p.kind) ?? new LyingOn()).add(p.geometry));
    const made = new Map<string, { pos: number[]; uv: number[]; idx: number[] }>();
    const cuts: Outline[] = [];
    for (const s of this.lines) {
      const edge = s.map((p) => {
        let from: number | null = null;
        for (let d = -UNDER; d < LAND - 0.8; d += 0.05) {
          const [x, z] = [p.x + p.nx * d, p.z + p.nz * d];
          if (!inside(x, z)) {
            // the rest is the next tile's
            if (from !== null) return { from, d, kind: '' };
            continue;
          }
          from ??= d;
          if (d >= 0) for (const [kind, l] of laid) if (l.at(x, z) > -Infinity) return { from, d, kind };
        }
        return null;
      });
      // up to a border the stones are those beside it
      edge.forEach((e, i) => {
        if (!e || e.kind) return;
        for (let k = 1; k < 12 && !e.kind; k++) e.kind = edge[i - k]?.kind || edge[i + k]?.kind || '';
        e.kind ||= 'pave_slabs';
      });
      let along = 0;
      for (let i = 0; i + 1 < s.length; i++) {
        const [a, b, ea, eb] = [s[i]!, s[i + 1]!, edge[i], edge[i + 1]];
        const long = Math.hypot(b.x - a.x, b.z - a.z);
        along += long;
        if (!ea || !eb || Number.isNaN(a.y) || Number.isNaN(b.y)) continue;
        const at = (p: Station, d: number): [number, number] => [p.x + p.nx * d, p.z + p.nz * d];
        const kind = ea.kind === 'path_paving' ? 'pave_slabs' : ea.kind;
        const m = made.get(kind) ?? { pos: [], uv: [], idx: [] };
        made.set(kind, m);
        const [A, B, C, D] = [at(a, ea.from), at(b, eb.from), at(b, eb.d + 0.02), at(a, ea.d + 0.02)];
        if (Math.max(ea.d, eb.d) > 0.05) cuts.push([A, B, C, D]);
        const first = m.pos.length / 3;
        for (const [q, p, d, v] of [[A, a, ea.from, along - long], [B, b, eb.from, along], [C, b, eb.d, along], [D, a, ea.d, along - long]] as const) {
          m.pos.push(q[0], p.y + OVER, q[1]);
          m.uv.push(d + UNDER, v);
        }
        const up = (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]) < 0;
        m.idx.push(...(up ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]).map((k) => first + k));
      }
    }
    if (cuts.length) for (const p of pieces) if (/^(verge|bank)_grass|_gravel(_edge)?$/.test(p.kind)) cutGeometry(p.geometry, cuts);
    return [...made].filter(([, m]) => m.idx.length).map(([kind, m]) => {
      const n = m.pos.length / 3;
      return { kind, geometry: geometryOf({ position: [m.pos, 3], normal: [Array.from({ length: n * 3 }, (_, i) => (i % 3 === 1 ? 1 : 0)), 3], uv: [m.uv, 2], uv1: [new Array(n * 2).fill(0), 2] }, m.idx) };
    });
  }
}

const there = new Map<string, FirmEdge>();
/** The firm edges of a tile whose ground is known, and forgets them. */
export function keepEdge(tile: string, e: FirmEdge | null): void {
  if (e && !e.empty) there.set(tile, e);
  else there.delete(tile);
}
/** Lets the water of a tile go on to its firm edges. */
export function openAtEdges(tile: Omit<HeightTile, 'heights'>, over: Float32Array): void {
  there.get(`${tile.x0 / tile.size}_${tile.z0 / tile.size}`)?.openWater(tile, over);
}
/** Lowers the drawn ground of a tile at its firm edges. */
export function sinkAtEdges(tile: string, position: Float32Array): void {
  there.get(tile)?.sink(position);
}
/** The ground for what stands on such an edge: posts and walls. */
export const onEdges = (groundAt: GroundAt): GroundAt => (there.size ? (x, z) => [...there.values()].reduce<number | null>((y, e) => y ?? e.at(x, z), null) ?? groundAt(x, z) : groundAt);

/** The parts of a line inside a tile, cut at its border, and whether each goes on beyond it. */
export function inTile(line: readonly number[], { x0, z0, size }: Tile): { line: number[]; whole: [number, number] }[] {
  const out: { line: number[]; whole: [number, number] }[] = [];
  let now: { line: number[]; whole: [number, number] } | null = null;
  for (let i = 0; i + 3 < line.length; i += 2) {
    const [ax, az, dx, dz] = [line[i]!, line[i + 1]!, line[i + 2]! - line[i]!, line[i + 3]! - line[i + 1]!];
    let [from, to] = [0, 1];
    for (const [p, d, low] of [[ax, dx, x0], [az, dz, z0]] as const) {
      if (Math.abs(d) < 1e-9) {
        if (p < low || p >= low + size) [from, to] = [1, 0];
        continue;
      }
      const [a, b] = [(low - p) / d, (low + size - p) / d];
      [from, to] = [Math.max(from, Math.min(a, b)), Math.min(to, Math.max(a, b))];
    }
    if (to - from < 1e-6) {
      now = null;
      continue;
    }
    if (!now) out.push((now = { line: [ax + dx * from, az + dz * from], whole: [from > 0 || i > 0 ? 1 : 0, 0] }));
    now.line.push(ax + dx * to, az + dz * to);
    if (to < 1) {
      now.whole[1] = 1;
      now = null;
    }
  }
  return out;
}

/** The tile's file with a wall under these railings, and without the walls that do not stand there. */
export function edgedRuns(id: string, file: BarrierFile, edges: readonly RailedEdge[] = EDGES, on = isOn('railedEdges'), size = 500): BarrierFile {
  if (!on) return file;
  const [i, j] = id.split('_').map(Number) as [number, number];
  let runs = file.runs;
  for (const e of edges) {
    const parts = inTile(e.line, { x0: i * size, z0: j * size, size });
    if (!parts.length && !runs.some((r) => r.id && e.without?.includes(r.id))) continue;
    const was = runs.find((r) => r.id === e.id);
    runs = runs.filter((r) => r.id !== e.id && !(r.id && e.without?.includes(r.id)));
    const own: Omit<BarrierRun, 'line' | 't' | 'h'> = { from: 'map', why: 'map', id: e.id };
    for (const p of parts) {
      runs.push({ ...own, t: was?.t ?? 'pond', h: was?.h ?? 1, whole: p.whole, line: p.line });
      if (e.wall) runs.push({ ...own, t: 'rubble', h: 1, retain: 1, line: p.line });
    }
  }
  return runs === file.runs ? file : { ...file, runs };
}

/** Mapped walls as they stand: those of the map without the ones that do not, and the walls under railings. */
export function wallsAtWater(mapped: readonly { id?: string; line: number[] }[], edges: readonly RailedEdge[] = EDGES): number[][] {
  return [...mapped.filter((b) => !edges.some((e) => b.id && e.without?.includes(b.id))).map((b) => b.line), ...edges.filter((e) => e.wall).map((e) => e.line)];
}
