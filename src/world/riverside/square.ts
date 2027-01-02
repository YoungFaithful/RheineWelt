// Paved ground of any outline that belongs to the river wall: the square behind the steps, the quay between two walls.
// It lies on the surveyed ground, or on a slope of its own. Pure.
import SQUARE from '@region/content/riverside/castle-square.json';
import { ShapeUtils, Vector2 } from 'three';
import { isOn } from '../../core/switches';
import { sampleTile, type HeightTile } from '../heightgrid';
import { insideRing } from '../lines';
import type { NearFiles } from '../tiles/near';
import type { Triangles } from '../tiles/solids';
import { banks, Bank, type Bar, type Data } from './bank';
import type { Thing } from './details';
import type { Item, Seat } from './plan';
import type { Stroll } from './strollers';
import { lidOf, outside } from './tube';

type XZ = [number, number];
interface Side {
  bank: string;
  /** Instead of a side: metres from the wall. */
  d?: number;
  /** Edge of the promenade's paving, the wall, the edge of the quay, or the southern end from the wall to the quay's edge. */
  side?: 'deck' | 'wall' | 'quay' | 'south';
  from?: number;
  to?: number;
  back?: boolean;
}
interface AreaData {
  id: string;
  tiles: string[];
  paint: string;
  outline: (number[] | Side)[];
  tower?: { x: number; z: number; r: number; bands: number[]; from: number; rings: number[] };
  /** What stands on it lower than `below` is a trained plane tree: its crown was too thin for the survey. */
  trees?: { below: number; h: number; r: number };
  /** Promenades it continues: it takes over their height at the common edge. */
  meet?: string[];
  /** Rows of trained planes along a promenade: metres from its wall. */
  rows?: { bank: string; d: number[] };
  /** Along a promenade: a cycle path between two distances, and dark joints across from `from` to `to`, every `step` metres. */
  marks?: { bank: string; path: number[]; joints: { from: number; to: number; step: number; lean: number } };
  /** Height at two x; without it the ground as surveyed. */
  slope?: number[][];
  shore?: { north: string; south: string; at: number; rocks: number };
}

/** Metres between the points of the ground; the grid of the tiles. */
const CELL = 2;
/** Over the ground, and how far that goes down under the paving. */
const OVER = 0.03;
const SINK = 0.14;
/** Metres over which it meets the height of a promenade. */
const BLEND = 5;

const bankOf = (id: string): Bank => banks().find((b) => b.data.id === id)!;

function follow(o: Side): XZ[] {
  const b = bankOf(o.bank);
  const at = (s: number, d: number): XZ => {
    const p = b.at(s, d);
    return [p.x, p.z];
  };
  if (o.side === 'south') return [0.3, b.wide(b.length) / 2, b.wide(b.length)].map((d) => at(b.length, d));
  const [from, to] = [o.from ?? 0, o.to ?? b.length];
  // one point when it begins where it ends
  const n = Math.ceil((to - from) / 3);
  const d = (s: number): number => (o.d !== undefined ? o.d : o.side === 'deck' ? 0.05 - b.data.deck : o.side === 'wall' ? -0.05 : b.wide(s) - 0.4);
  const out = Array.from({ length: n + 1 }, (_, i) => from + ((to - from) * i) / (n || 1)).map((s) => at(s, d(s)));
  return o.back ? out.reverse() : out;
}

export class Area {
  readonly ring: number[];
  /** Corners of its triangles, world metres, by tile. */
  readonly paved = new Map<string, number[]>();
  private heights = new Map<number, number>();

  constructor(readonly data: AreaData) {
    this.ring = data.outline.flatMap((o) => (Array.isArray(o) ? [o as XZ] : follow(o))).flat();
  }

  inside = (x: number, z: number): boolean => insideRing(x, z, this.ring);

  private key = (x: number, z: number): number => Math.round(x / CELL) * 65536 + Math.round(z / CELL);

  /** Height of the paving; null where none is known yet. */
  heightAt(x: number, z: number): number | null {
    const { slope } = this.data;
    if (slope) {
      const [[x0, y0], [x1, y1]] = slope as [XZ, XZ];
      return y0 + (y1 - y0) * Math.min(1, Math.max(0, (x - x0) / (x1 - x0)));
    }
    const [i, j] = [Math.floor(x / CELL) * CELL, Math.floor(z / CELL) * CELL];
    const [u, v] = [(x - i) / CELL, (z - j) / CELL];
    const [a, b, c, d] = [[i, j], [i + CELL, j], [i, j + CELL], [i + CELL, j + CELL]].map(([p, q]) => this.heights.get(this.key(p!, q!)));
    if (a === undefined || b === undefined || c === undefined || d === undefined) return null;
    // in two triangles, as the cells are drawn
    return (u + v < 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v)) + OVER;
  }

  /** A point of the bank outside its edge: `t` 0 = where the northern wall ends … 1 = where the southern one takes over, `d` metres out. */
  bank(t: number, d: number): { x: number; y: number; z: number } {
    const o = this.data.shore!;
    const [n, q] = [bankOf(o.north), bankOf(o.south)];
    const [a, b] = [n.at(n.length, n.wide(n.length) + d), q.at(o.at, q.wide(o.at) + d)];
    const [x, z] = [a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t];
    return { x, z, y: (this.before && sampleTile(this.before, x, z)) ?? 0 };
  }
  private before: HeightTile | null = null;

  /** Changes a tile's files; `before` = its ground as surveyed. */
  edit(tile: string, f: NearFiles, before: HeightTile, tunnels = f.walls): void {
    if (!this.data.tiles.includes(tile)) return;
    const { heights: t } = f;
    this.before = before;
    const [x1, z1] = [t.x0 + t.size, t.z0 + t.size];
    // where the road tunnel runs below, the ground is its sheet of paving, not the terrain
    const sheet = new Map<number, number>();
    const v = f.walls?.vertices;
    if (v) for (let i = 0; i < v.length; i += 3) if (v[i + 1]! > 33 && v[i + 1]! < 38 && v[i]! % CELL === 0 && v[i + 2]! % CELL === 0 && this.inside(v[i]!, v[i + 2]!)) sheet.set(this.key(v[i]!, v[i + 2]!), v[i + 1]!);
    const xs = this.ring.filter((_, i) => i % 2 === 0);
    const zs = this.ring.filter((_, i) => i % 2 === 1);
    const floor = (q: number): number => Math.floor(q / CELL) * CELL;
    const [ax, bx] = [Math.max(t.x0, floor(Math.min(...xs))), Math.min(x1, Math.max(...xs) + CELL)];
    const [az, bz] = [Math.max(t.z0, floor(Math.min(...zs))), Math.min(z1, Math.max(...zs) + CELL)];
    const ground = (x: number, z: number): number => before.heights[Math.round((z - t.z0) / CELL) * t.samples + Math.round((x - t.x0) / CELL)]!;
    for (let x = ax; x <= bx; x += CELL) for (let z = az; z <= bz; z += CELL) if (x <= x1 && z <= z1) this.heights.set(this.key(x, z), sheet.get(this.key(x, z)) ?? ground(x, z));
    this.mend(ax, Math.min(bx, x1), az, Math.min(bz, z1));
    if (this.data.meet) this.join(this.data.meet.map(bankOf));
    const corners: number[] = [];
    const contour = Array.from({ length: this.ring.length / 2 }, (_, i): XZ => [this.ring[i * 2]!, this.ring[i * 2 + 1]!]);
    for (let x = ax; x < Math.min(bx, x1); x += CELL) for (let z = az; z < Math.min(bz, z1); z += CELL) {
      for (const tri of [[[x, z], [x, z + CELL], [x + CELL, z]], [[x + CELL, z + CELL], [x + CELL, z], [x, z + CELL]]] as XZ[][]) for (const [p, q] of this.cut(tri, contour)) corners.push(p, this.heightAt(p + (x + CELL / 2 - p) * 1e-6, q + (z + CELL / 2 - q) * 1e-6)!, q);
    }
    // drawn and solid alike: the lower paving meets the road tunnel under the steps, and ends there
    const lid = lidOf(tunnels, 33, before);
    this.paved.set(tile, Array.from({ length: corners.length / 9 }, (_, k) => {
      const t = [0, 3, 6].map((e) => corners.slice(k * 9 + e, k * 9 + e + 3)) as unknown as [[number, number, number], [number, number, number], [number, number, number]];
      const left = outside(lid, ...t);
      return left ? left.flatMap((o) => o.flatMap((w) => [0, 1, 2].map((e) => w[0] * t[0][e]! + w[1] * t[1][e]! + w[2] * t[2][e]!))) : t.flat();
    }).flat());

    // the ground goes down where nothing of it reaches out from under the paving
    const deep = (x: number, z: number): boolean => [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]].every(([i, j]) => this.inside(x + i! * CELL, z + j! * CELL));
    // the lower ground goes down behind the walls at its sides as well, or the slope there would stand out of them
    const beside = (x: number, z: number): boolean => [-1, 0, 1].some((i) => [-1, 0, 1].some((j) => this.inside(x + i * CELL, z + j * CELL)));
    for (let x = ax - CELL; x <= Math.min(bx + CELL, x1); x += CELL) for (let z = Math.max(t.z0, az - CELL); z <= Math.min(bz + CELL, z1); z += CELL) {
      const k = Math.round((z - t.z0) / CELL) * t.samples + Math.round((x - t.x0) / CELL);
      if (this.data.slope ? beside(x, z) : deep(x, z) && !sheet.has(this.key(x, z))) t.heights[k] = Math.min(t.heights[k]!, this.heightAt(x, z)! - SINK);
    }
    // under the stones on the bank as well
    const edge = this.shore();
    if (edge) for (let k = 0; k < t.heights.length; k++) {
      const [x, z] = [t.x0 + (k % t.samples) * CELL, t.z0 + Math.floor(k / t.samples) * CELL];
      if (z > edge.a[1] - CELL && z < edge.b[1] + CELL) {
        const out = edge.a[0] + ((edge.b[0] - edge.a[0]) * (z - edge.a[1])) / (edge.b[1] - edge.a[1]) - x;
        // deeper beside the edge, where the bank bends: its corners would look out between the stones
        if (out > -1.5 * CELL && out < edge.rocks - 1) t.heights[k] = Math.min(t.heights[k]!, this.heightAt(edge.a[0], z)! - 0.5) - (out < 3 ? 0.9 : 0.4);
      }
    }
    const { trees } = this.data;
    if (trees) for (const r of f.trees) if (r.h < trees.below && this.inside(r.x, r.z)) Object.assign(r, { h: trees.h + (r.seed % 5) * 0.12, r: trees.r, room: Infinity });
    if (this.data.rows) this.plant(f, this.data.rows);
    f.shrubs = f.shrubs.filter((r) => !this.inside(r.x, r.z));
    if (this.data.slope && f.fences) f.fences = { ...f.fences, runs: f.fences.runs.filter((r) => !this.inside(r.line[0]!, r.line[1]!)) };
  }

  /** Near the promenades it meets its height goes over into theirs, or one would see under their edge. */
  private join(all: readonly Bank[]): void {
    for (const [k, y] of this.heights) {
      const i = Math.round(k / 65536);
      const [x, z] = [i * CELL, (k - i * 65536) * CELL];
      let [sum, weight, most] = [0, 0, 0];
      for (const b of all) {
        const q = b.find(x, z);
        if (!q || q.d > 1) continue;
        const [along, out] = [Math.max(0, -q.s, q.s - b.length), Math.max(0, -b.data.deck - q.d)];
        const t = Math.max(0, 1 - Math.max(0, Math.hypot(along, out) - CELL) / BLEND);
        const w = t ** 4;
        sum += w * b.deck(Math.min(b.length, Math.max(0, q.s)), Math.min(0, Math.max(q.d, -b.data.deck)));
        weight += w;
        most = Math.max(most, t);
      }
      if (weight) this.heights.set(k, (sum / weight - OVER) * most + y * (1 - most));
    }
  }

  /** The trained planes stand in rows, like those of the promenade beside them. */
  private plant(f: NearFiles, { bank, d }: { bank: string; d: number[] }): void {
    const b = bankOf(bank);
    const model = f.trees.find((r) => r.room === Infinity && b.plantsAt(r.x, r.z) !== null);
    if (!model) return;
    const far = Math.min(...d) - 3;
    f.trees = f.trees.filter((r) => !(this.inside(r.x, r.z) && (b.find(r.x, r.z)?.d ?? -99) > far));
    d.forEach((out, row) => {
      for (let s = 5 + ((row + 1) % 2) * 3.8, n = row * 3; s < b.length - 2; s += 7.6, n++) {
        const p = b.at(s, out);
        const y = this.inside(p.x, p.z) ? this.heightAt(p.x, p.z) : null;
        if (y !== null) f.trees.push({ ...model, ...p, y, h: 8 + ((n * 7) % 5) * 0.25, r: 2.2, seed: (n * 53 + row * 17) % 256, room: Infinity });
      }
    });
  }

  /** Where the sheet over the tunnel has no point (at the border of a tile) the survey gives the tunnel's floor: taken from the points around instead. */
  private mend(x0: number, x1: number, z0: number, z1: number): void {
    for (let round = 0; round < 3; round++) for (let x = x0; x <= x1; x += CELL) for (let z = z0; z <= z1; z += CELL) {
      const own = this.heights.get(this.key(x, z))!;
      const near = [-1, 0, 1].flatMap((i) => [-1, 0, 1].flatMap((j) => (i || j ? [this.heights.get(this.key(x + i * CELL, z + j * CELL))] : []))).filter((y): y is number => y !== undefined && y > own + 1.5);
      if (near.length > 1) this.heights.set(this.key(x, z), near.reduce((a, y) => a + y, 0) / near.length);
    }
  }

  /** A triangle of the grid cut off at the outline, as triangles seen from above. */
  private cut(tri: XZ[], contour: XZ[]): XZ[] {
    const within = tri.filter(([x, z]) => this.inside(x, z)).length;
    const [x0, x1, z0, z1] = [Math.min(...tri.map((p) => p[0])), Math.max(...tri.map((p) => p[0])), Math.min(...tri.map((p) => p[1])), Math.max(...tri.map((p) => p[1]))];
    const near = contour.some((a, i) => {
      const b = contour[(i + 1) % contour.length]!;
      return Math.min(a[0], b[0]) <= x1 && Math.max(a[0], b[0]) >= x0 && Math.min(a[1], b[1]) <= z1 && Math.max(a[1], b[1]) >= z0;
    });
    if (!near) return within === 3 ? tri : [];
    // the outline is cut by the three sides one after the other
    let left = contour;
    for (let i = 0; i < 3 && left.length; i++) {
      const [a, b] = [tri[i]!, tri[(i + 1) % 3]!];
      const side = (p: XZ): number => (b[1] - a[1]) * (p[0] - a[0]) - (b[0] - a[0]) * (p[1] - a[1]);
      left = left.flatMap((p, k): XZ[] => {
        const q = left[(k + 1) % left.length]!;
        const [u, w] = [side(p), side(q)];
        const cross: XZ[] = u >= 0 !== w >= 0 ? [[p[0] + ((q[0] - p[0]) * u) / (u - w), p[1] + ((q[1] - p[1]) * u) / (u - w)]] : [];
        return u >= 0 ? [p, ...cross] : cross;
      });
    }
    left = left.filter((p, i) => Math.hypot(p[0] - left[(i + 1) % left.length]![0], p[1] - left[(i + 1) % left.length]![1]) > 1e-4);
    if (left.length < 3) return [];
    return ShapeUtils.triangulateShape(left.map(([x, z]) => new Vector2(x, z)), []).flatMap((q) => {
      const [a, b, c] = q.map((i) => left[i!]!) as [XZ, XZ, XZ];
      const size = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
      return Math.abs(size) < 1e-4 ? [] : size < 0 ? [a, b, c] : [a, c, b];
    });
  }

  solid(tile: string): Triangles {
    const p = this.paved.get(tile) ?? [];
    return { vertices: Float32Array.from(p), indices: Uint32Array.from({ length: p.length / 3 }, (_, i) => i) };
  }

  /** The edge of the quay it brings, from north to south. */
  shore(): { a: XZ; b: XZ; rocks: number } | null {
    const s = this.data.shore;
    if (!s) return null;
    const [n, o] = [bankOf(s.north), bankOf(s.south)];
    const [p, q] = [n.at(n.length, n.wide(n.length)), o.at(s.at, o.wide(s.at))];
    return { a: [p.x, p.z], b: [q.x, q.z], rocks: s.rocks };
  }
}

let made: Area[] | null = null;
export const areas = (): readonly Area[] => (isOn('riverside') ? (made ??= (SQUARE.areas as AreaData[]).map((d) => new Area(d))) : []);

/** Height of our paving on the upper level: a square or a promenade; null beside them. */
export function upperAt(x: number, z: number): number | null {
  for (const a of areas()) if (!a.data.slope && a.inside(x, z)) return a.heightAt(x, z);
  for (const b of banks()) {
    const y = b.plantsAt(x, z);
    if (y !== null) return y;
  }
  return null;
}

/** Height of our paving on the lower level, the steps included; null beside it. */
export function lowerAt(x: number, z: number): number | null {
  for (const a of areas()) if (a.data.slope && a.inside(x, z)) return a.heightAt(x, z);
  for (const b of banks()) {
    const q = b.find(x, z);
    if (q && q.s > 0 && q.s < b.length && q.d > 0.4 && q.d < b.wide(q.s) - 0.5) return b.riseAt(q.s, q.d) ?? b.floor(q.s, q.d);
  }
  return null;
}

/** Belongs to the lower level, the bank below it included: where high water gets to. */
export const lowQuay = (x: number, z: number): boolean => banks().some((b) => b.low(x, z)) || areas().some((a) => !!a.data.slope && a.inside(x, z));

/** Old paving that is wholly under ours, in one of the areas or under a promenade: `y` keeps the tunnel out. */
export const covered = (x: number, y: number, z: number): boolean =>
  y > 33 && (areas().some((a) => a.inside(x, z)) || banks().some((b) => {
    const q = b.find(x, z);
    return !!q && q.s > -0.1 && q.s < b.length + 0.1 && q.d < 0 && q.d > -b.data.deck - 0.1 && !b.above(q.s, y);
  }));

/** A café on the square: tables in rows along a line, drawn and used like the terraces of a stretch. */
export class Cafe extends Bank {
  readonly items: Item[] = [];
  readonly seats: Seat[] = [];

  constructor(readonly name: string, cloth: string[], line: number[][], rows: number[], step: number, private ground: (x: number, z: number) => number | null) {
    const bar: Bar = { id: name, name, from: 0, to: 0, cloth, sign: [] };
    const blank: Data = {
      id: name, tile: '', line: line.map(([x, z]) => [x!, z!, 0, 20]), foot: 0, edge: 0, reach: 1, water: 0, deck: 1, fall: 0, quayWall: false, rail: false, rocks: 0, seams: [false, false], wings: [false, false], wing: 0,
      trees: [], flights: [], bars: [bar], ships: [], bollards: [],
    };
    super(blank);
    let n = 0;
    rows.forEach((d, row) => {
      for (let s = 0.5 + (row % 2) * step * 0.5; s < this.length; s += step, n++) {
        this.items.push({ kind: 'bistro', s, d, turn: 0, bar: 0, n });
        for (const [e, f] of [[0.62, 0], [-0.62, 0], [0, 0.62], [0, -0.62]] as const) this.seats.push({ s: s + e, d: d + f, y: 0.45, face: Math.atan2(-f, -e), bar: 0 });
        if (n % 3 === 1) this.items.push({ kind: 'tall', s: s + step / 2, d, turn: 0, bar: 0, n });
      }
    });
  }

  override floor(s: number, d: number): number {
    const p = this.at(s, d);
    return this.ground(p.x, p.z) ?? 0;
  }
}

/** The cafés of an area, without the tables a tree stands in; `open` = its parasols are up. */
export const cafes = (free: (x: number, z: number) => boolean, open = false, area?: Area): Cafe[] =>
  SQUARE.cafes.filter((c) => !area || area.inside(c.line[0]![0]!, c.line[0]![1]!)).map((c) => {
    const cafe = new Cafe(c.id, c.cloth, c.line, c.rows, c.step, upperAt);
    const blocked = (s: number, d: number): boolean => {
      const p = cafe.at(s, d);
      return !free(p.x, p.z);
    };
    const gone = cafe.items.filter((o) => blocked(o.s, o.d));
    const off = (s: number, d: number): boolean => gone.some((o) => o.kind === 'bistro' && Math.hypot(o.s - s, o.d - d) < 0.7);
    cafe.items.splice(0, cafe.items.length, ...cafe.items.filter((o) => !gone.includes(o)));
    cafe.seats.splice(0, cafe.seats.length, ...cafe.seats.filter((q) => !off(q.s, q.d)));
    if (open) for (const o of cafe.items) if (o.kind === 'tall') o.kind = 'parasol';
    return cafe;
  });

export const benches: readonly number[][] = SQUARE.benches;
export const things = SQUARE.things as unknown as readonly Thing[];
/** For pictures only (photo.ts). */
export const photo = SQUARE.photo as unknown as { spots: [number, number, number][]; ways: [number, number, number, number, number, number][] };
/** Groups of people who stand and talk: x, z, how many. */
export const groups = SQUARE.groups as unknown as readonly [number, number, number][];
/** Where people walk up and down in play: along a promenade at a distance from its wall, or between two points. */
export const strolls = (): Stroll[] => (SQUARE.strolls as { bank?: string; from?: number; to?: number; d?: number; line?: number[][]; half: number; people: number }[]).map((w) => {
  if (!w.bank) return { line: w.line as XZ[], half: w.half, people: w.people };
  const [b, from, to] = [bankOf(w.bank), w.from!, w.to!];
  const n = Math.ceil((to - from) / 8);
  return { half: w.half, people: w.people, line: Array.from({ length: n + 1 }, (_, i): XZ => {
    const p = b.at(from + ((to - from) * i) / n, w.d!);
    return [p.x, p.z];
  }) };
});
