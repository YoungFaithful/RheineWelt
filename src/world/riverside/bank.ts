// The river wall of a town as numbers: a line with the promenade above and the quay below. Everything is told in
// metres along the wall (`s`, from north to south) and out from it towards the river (`d`). Pure.
//
// The surveyed ground knows only a soft slope between the two levels. `edit` changes a tile's files as they are read,
// before anything is made of them: the ground goes down to the quay as far as the wall, streets and fences on the
// slope go, the solids of wall, stairs and floors come. The files of the world stay as they are.
import casemates from '@region/content/riverside/casemates.json';
import bastion from '@region/content/riverside/bastion.json';
import castle from '@region/content/riverside/castle-steps.json';
import north from '@region/content/riverside/promenade-north.json';
import type { HeightTile } from '../heightgrid';
import { isOn } from '../../core/switches';
import { sampleTile } from '../heightgrid';
import { insideRing } from '../lines';
import type { NearFiles } from '../tiles/near';
import type { Triangles } from '../tiles/solids';
import { buildSolids } from './solids';

export interface Bar {
  id: string;
  /** Entry of the map data and the real name, for private builds (core/names.ts). */
  map?: string;
  real?: string;
  name: string;
  from: number;
  to: number;
  cloth: string[];
  /** Colours of the board and of the letters. */
  sign: string[];
}

/** One stretch: a file in the region's content/riverside/. */
export interface Data {
  id: string;
  tile: string;
  /** From north to south: x, z, height of the promenade, metres from the wall to the edge of the quay. */
  line: number[][];
  /** Height of the quay at the wall, and `reach` metres out. */
  foot: number;
  edge: number;
  reach: number;
  water: number;
  /** Metres of promenade that are ours, and by how much it falls away from the river. */
  deck: number;
  fall: number;
  /** The quay ends in an upright wall; else in the bank as surveyed. */
  quayWall: boolean;
  /** A railing at the edge, where the world has none; stones on the bank below it, metres outwards. */
  rail: boolean;
  rocks: number;
  /** At its northern and southern end: does the paving go on into the surveyed ground, does a wall of length `wing` hold the slope? */
  seams: boolean[];
  wings: boolean[];
  wing: number;
  /** Open steps instead of the wall: groups of `each` steps with landings between, `depth` metres in all. */
  steps?: { depth: number; groups: number; each: number; run: number };
  /** Gaps in the railing at the quay's edge, for gangways: from, to along the wall. */
  gates?: number[][];
  /** The same for the landing stages of the ships that sail (switch `ships`): they bring a shut gate of their own. */
  stages?: number[][];
  /** Rows of trees, metres from the wall. */
  trees: number[];
  clock?: { at: number; out: number; cut: number[][] };
  /** Outline of a house of the map data that is no more or has a model here. */
  cut?: number[][];
  /** Another paving than the slabs in waves. */
  paving?: string;
  /** 'rail' = a kerb with a steel railing instead of the parapet of stone. */
  parapet?: string;
  /** The walls at both ends rise this much over the promenade, as cheeks of the steps. */
  cheeks?: number;
  /** Up to here the quay goes over into an area of square.ts: no edge of its own. */
  joined?: number;
  /** The stretch whose quay lies over the far end of this one: ours runs up to it and ends below its edge. */
  meets?: string;
  /** Stairs: middle of the landing, and which way they go down. */
  flights: { top: number; to: number }[];
  bars: Bar[];
  lanes?: { from: number; to: number; near: number; wide: number; count: number };
  /** Moored for good; not where ships sail (switch `ships`), they call there. */
  ships: { name: string; at: number; off: number; length: number; wide: number; gangway: number }[];
  bollards: number[];
}
export const PLACES: readonly Data[] = [casemates, bastion, castle, north];

/** The paving goes on past both ends of the wall. */
export const APRON = 3.4;
/** Streets are taken out as far as this from the end of the deck: their triangles reach three metres further at most. */
const CLEAR = 3.4;
/** Depth of the rooms, to the inside of the back wall. */
export const ROOM = 3.2;
/** A flight: length of the landing, run of a step (a shorter one would be too steep to walk), width without the balustrade. */
export const FLIGHT = { landing: 2, run: 0.36, wide: 2.1, rail: 0.34 };

const smooth = (v: number): number => {
  const t = Math.min(1, Math.max(0, v));
  return t * t * (3 - 2 * t);
};

export interface Spot {
  x: number;
  z: number;
}

export class Bank {
  readonly length: number;
  private s: number[] = [0];
  /** The ground as surveyed, for the seams at both ends. */
  before: HeightTile | null = null;

  constructor(readonly data: Data) {
    const l = data.line;
    for (let i = 1; i < l.length; i++) this.s.push(this.s[i - 1]! + Math.hypot(l[i]![0]! - l[i - 1]![0]!, l[i]![1]! - l[i - 1]![1]!));
    this.length = this.s[l.length - 1]!;
  }

  /** The ship that is moored here. */
  get moored(): Data['ships'][number] | null {
    return (!isOn('ships') && this.data.ships[0]) || null;
  }

  /** Gaps in the railing at the edge of the quay. */
  get gates(): [number, number][] {
    return [...(this.data.gates ?? []), ...(isOn('ships') ? (this.data.stages ?? []) : [])] as [number, number][];
  }

  /** On the lower quay or its steps, as far as the ground was dug: a flood gets there, whatever stood there when the river was asked. */
  readonly low = (x: number, z: number): boolean => {
    const q = this.find(x, z);
    return !!q && q.s > -0.6 && q.s < this.length + 0.6 && q.d > (this.data.bars.length ? -ROOM : -0.7) && q.d < this.wide(q.s) + this.data.rocks + 1;
  };

  private along(s: number, k: 0 | 1 | 2 | 3): number {
    const l = this.data.line;
    let i = 0;
    while (i < l.length - 2 && this.s[i + 1]! < s) i++;
    const t = (s - this.s[i]!) / (this.s[i + 1]! - this.s[i]!);
    return l[i]![k]! + (l[i + 1]![k]! - l[i]![k]!) * (k < 2 ? t : Math.min(1, Math.max(0, t)));
  }

  /** Unit vector along the wall; the river lies to (−z, x) of it. */
  dir(s: number): [number, number] {
    const [dx, dz] = [this.along(s + 2, 0) - this.along(s - 2, 0), this.along(s + 2, 1) - this.along(s - 2, 1)];
    const n = Math.hypot(dx, dz);
    return [dx / n, dz / n];
  }

  at(s: number, d: number): Spot {
    const [tx, tz] = this.dir(s);
    return { x: this.along(s, 0) - tz * d, z: this.along(s, 1) + tx * d };
  }

  /** Height of the promenade. */
  top = (s: number): number => this.along(s, 2);
  /** Height of its paving behind the wall (`d` below 0). */
  deck = (s: number, d: number): number => this.along(s, 2) - (this.data.fall * Math.max(0, -d - 1.5)) / (this.data.deck - 1.5);
  /** Metres from the wall to the edge of the quay. */
  wide = (s: number): number => this.along(s, 3);

  /** Steps of a flight: as many as its height wants. */
  steps = (f: { top: number }): number => Math.ceil((this.top(f.top) - this.data.foot) / 0.158);

  /** Height of the quay's paving. */
  floor(s: number, d: number): number {
    const { foot, edge, seams } = this.data;
    const from = this.data.steps?.depth ?? 0;
    if (this.data.steps && d < from) return this.top(s) + (foot - this.top(s)) * Math.max(0, d / from);
    const y = foot + (edge - foot) * Math.min(1, Math.max(0, d - from) / (this.data.reach - from));
    if (this.data.meets) return this.under(s, d, y);
    const end = (1 - smooth(Math.min(seams[0] ? s : Infinity, seams[1] ? this.length - s : Infinity) / 6)) * smooth((d - this.data.wing + 1) / 4);
    return end > 0 && this.before ? y + (this.surveyed(s, d) - y) * end : y;
  }

  /** Two floors at nearly one height catch the feet of whoever walks over them: only one may be on top. */
  private under(s: number, d: number, y: number): number {
    const other = banks().find((b) => b.data.id === this.data.meets)!;
    const p = this.at(s, d);
    const q = other.find(p.x, p.z);
    if (!q || q.d < 0 || q.s < -4) return y;
    const level = other.floor(Math.max(0, q.s), Math.min(q.d, other.wide(0)));
    return y + (level - 0.02 - y) * smooth((q.s + 4) / 4);
  }

  /** The floor of the stretch we meet lies over ours here: ours is not made. */
  lost(s: number, d: number): boolean {
    if (!this.data.meets) return false;
    const other = banks().find((b) => b.data.id === this.data.meets)!;
    const p = this.at(s, d);
    const q = other.find(p.x, p.z);
    return !!q && q.d > 0 && q.d < other.wide(0) && q.s > 0.3;
  }

  surveyed(s: number, d: number): number {
    const p = this.at(s, d);
    const t = this.before;
    // a stretch that ends at the border of its tile leans a little over it
    const into = (v: number, from: number): number => Math.min(from + t!.size - 0.01, Math.max(from + 0.01, v));
    return (t && sampleTile(t, into(p.x, t.x0), into(p.z, t.z0))) ?? this.data.edge;
  }

  /** Place of a point along the wall; null when it is far from it. */
  find(x: number, z: number): { s: number; d: number } | null {
    const l = this.data.line;
    const [a, b] = [l[0]!, l[l.length - 1]!];
    if (z < a[1]! - 40 || z > b[1]! + 40 || x < Math.min(a[0]!, b[0]!) - 60 || x > Math.max(a[0]!, b[0]!) + 60) return null;
    let s = this.length / 2;
    // the wall is nearly straight: a few steps along it are enough
    for (let i = 0; i < 6; i++) {
      const [p, [tx, tz]] = [this.at(s, 0), this.dir(s)];
      s += (x - p.x) * tx + (z - p.z) * tz;
      s = Math.min(this.length + 40, Math.max(-40, s));
    }
    const [p, [tx, tz]] = [this.at(s, 0), this.dir(s)];
    return { s, d: -(x - p.x) * tz + (z - p.z) * tx };
  }

  ring(d0: number, d1: (s: number) => number, s0 = 0, s1 = this.length): [number, number][] {
    const out: [number, number][] = [];
    const n = Math.ceil((s1 - s0) / 10);
    for (let i = 0; i <= n; i++) out.push(this.pair(s0 + ((s1 - s0) * i) / n, d0));
    for (let i = n; i >= 0; i--) out.push(this.pair(s0 + ((s1 - s0) * i) / n, d1(s0 + ((s1 - s0) * i) / n)));
    return out;
  }
  private pair(s: number, d: number): [number, number] {
    const p = this.at(s, d);
    return [p.x, p.z];
  }

  /** The promenade over the rooms, for trees: they root on it, not in the tunnel below. */
  readonly plantsAt = (x: number, z: number): number | null => {
    const q = this.find(x, z);
    return q && q.s > 0 && q.s < this.length && q.d > -this.data.deck && q.d < 0 ? this.deck(q.s, q.d) : null;
  };

  /** Outlines of houses that go. */
  get cuts(): number[][] {
    return [this.data.clock?.cut, this.data.cut].flatMap((c) => (c ? [c.flat()] : []));
  }

  /** How far the old streets go down below our paving, so that no corner of them looks out. */
  readonly lower = (x: number, z: number): number => {
    const q = this.find(x, z);
    if (!q || q.d > this.wide(q.s) + 1) return 0;
    const [a, b] = this.data.seams.map((on) => (on ? APRON - 0.2 : 0));
    return 0.25 * smooth(q.d + this.data.deck - 0.3) * smooth((q.s + a!) / 0.5) * smooth((this.length + b! - q.s) / 0.5);
  };

  /** Belongs to the old slope: paving laid over the road tunnel that would now stand out of the wall. */
  private readonly stale = (x: number, y: number, z: number): boolean => {
    if (y < 31.6) return false; // the tunnel itself
    const q = this.find(x, z);
    return !!q && q.s > 0 && q.s < this.length && q.d > (this.data.bars.length ? -ROOM : -0.7) && q.d < this.wide(q.s) + 1;
  };

  /** Triangles without those that have a corner on the old slope; upright ones stay with `walls`. */
  readonly bare = (v: ArrayLike<number>, index: ArrayLike<number>, walls = false): Uint32Array => {
    const keep: number[] = [];
    const n = v.length / 3;
    const old = new Uint8Array(n);
    for (let i = 0; i < n; i++) old[i] = this.stale(v[i * 3]!, v[i * 3 + 1]!, v[i * 3 + 2]!) ? 1 : 0;
    for (let k = 0; k < index.length; k += 3) {
      const [a, b, c] = [index[k]!, index[k + 1]!, index[k + 2]!];
      if ((old[a] || old[b] || old[c]) && !(walls && upright(v, a, b, c))) continue;
      keep.push(a, b, c);
    }
    return Uint32Array.from(keep);
  };

  /** Changes what was read of the tile, once; `before` = its ground as surveyed. */
  edit(f: NearFiles, before: HeightTile): void {
    const { heights: t } = f;
    this.before = before;
    const step = t.size / (t.samples - 1);
    for (let j = 0; j < t.samples; j++) for (let i = 0; i < t.samples; i++) {
      const q = this.find(t.x0 + i * step, t.z0 + j * step);
      const rooms = this.data.bars.length > 0;
      if (!q || q.s < -0.6 || q.s > this.length + 0.6 || q.d < (rooms ? -5 : -3.2)) continue;
      const [k, w] = [j * t.samples + i, this.wide(q.s)];
      const y = this.floor(q.s, q.d) - (this.data.steps ? 0.3 : 0.07);
      // behind the rooms lies the road tunnel: nothing may rise into it
      if (q.d < (rooms ? -ROOM : 0)) t.heights[k] = Math.min(t.heights[k]!, y);
      else if (q.d < w - 2.9) t.heights[k] = y;
      else if (this.data.rocks && q.s > (this.data.joined ?? 0) && q.d < w + this.data.rocks - 1) t.heights[k] = Math.min(t.heights[k]!, y) - (q.d < w + 3 ? 0.9 : 0.4);
      // the ground is the water's surface out there: exactly level, or the river gets a trough
      else if (this.data.quayWall && q.d < w + 14) t.heights[k] = Math.min(t.heights[k]!, this.data.water);
    }
    if (f.road) {
      const { vertices: v } = (f.road.solid = without(f.road.solid, this.gone));
      for (let i = 0; i < v.length; i += 3) v[i + 1]! -= this.lower(v[i]!, v[i + 2]!);
    }
    const { floors, walls } = buildSolids(this);
    if (f.road) f.road.solid = join(f.road.solid, floors);
    f.walls = f.walls ? join({ ...f.walls, indices: this.bare(f.walls.vertices, f.walls.indices, true) }, walls) : walls;
    const on = (x: number, z: number, from: number, past: number): boolean => {
      const q = this.find(x, z);
      return !!q && q.s > -1 && q.s < this.length + 1 && q.d > from && q.d < this.wide(q.s) + past;
    };
    const past = 3 + this.data.rocks;
    // the row of plane trees stands on the promenade
    const like = f.trees.filter((r) => on(r.x, r.z, -14, 0) && r.kind === 0).sort((a, b) => a.h - b.h);
    const deck = -this.data.deck;
    f.trees = f.trees.filter((r) => !on(r.x, r.z, deck, past));
    const model = like[like.length >> 1];
    if (model) this.data.trees.forEach((d, row) => {
      for (let s = 5 + row * 3.8, n = row; s < this.length - 2; s += 7.6, n++) f.trees.push({ ...model, ...this.at(s, d), y: this.deck(s, d), h: 8 + ((n * 7) % 5) * 0.25, r: 2.2, seed: (n * 53) % 256, room: Infinity });
    });
    f.shrubs = f.shrubs.filter((r) => !on(r.x, r.z, deck, past));
    f.invented = f.invented.filter((r) => !on(r.x, r.z, deck, past));
    // the railing at the water stays, everything on the slope goes; where ours stands at the edge, that one goes as well
    const inner = (x: number, z: number): boolean => {
      const q = this.find(x, z);
      return !!q && q.s > -1 && q.s < this.length + 1 && q.d > deck && q.d < (this.data.rail ? this.wide(q.s) + 3 : Math.max(1.5, this.wide(q.s) - 2));
    };
    if (f.fences) f.fences = { ...f.fences, runs: f.fences.runs.filter((r) => !inner(r.line[0]!, r.line[1]!) || !inner(r.line[r.line.length - 2]!, r.line[r.line.length - 1]!)) };
  }

  /** Where the streets of the world are taken out. */
  get gone(): [number, number][][] {
    return [this.ring(CLEAR - this.data.deck, (s) => this.wide(s) + 1)];
  }
}

function upright(v: ArrayLike<number>, a: number, b: number, c: number): boolean {
  const p = (i: number, k: number): number => v[i * 3 + k]!;
  const [ux, uy, uz, wx, wy, wz] = [p(b, 0) - p(a, 0), p(b, 1) - p(a, 1), p(b, 2) - p(a, 2), p(c, 0) - p(a, 0), p(c, 1) - p(a, 1), p(c, 2) - p(a, 2)];
  const [x, y, z] = [uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx];
  return Math.abs(y) < 0.1 * Math.hypot(x, y, z);
}

/** The solids of a tile without those that touch an outline. */
export function without(t: Triangles, rings: [number, number][][]): Triangles {
  const flat = rings.map((r) => r.flat());
  const [v, keep] = [t.vertices, [] as number[]];
  const hit = (i: number): boolean => flat.some((r) => insideRing(v[i * 3]!, v[i * 3 + 2]!, r));
  for (let k = 0; k < t.indices.length; k += 3) {
    const [a, b, c] = [t.indices[k]!, t.indices[k + 1]!, t.indices[k + 2]!];
    if (!hit(a) && !hit(b) && !hit(c)) keep.push(a, b, c);
  }
  return { vertices: v, indices: Uint32Array.from(keep) };
}

export function join(a: Triangles, b: Triangles): Triangles {
  const n = a.vertices.length / 3;
  const vertices = new Float32Array(a.vertices.length + b.vertices.length);
  vertices.set(a.vertices);
  vertices.set(b.vertices, a.vertices.length);
  const indices = new Uint32Array(a.indices.length + b.indices.length);
  indices.set(a.indices);
  b.indices.forEach((i, k) => (indices[a.indices.length + k] = i + n));
  return { vertices, indices };
}

let made: Bank[] | null = null;
export const banks = (): readonly Bank[] => (made ??= PLACES.map((p) => new Bank(p)));
