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
import beuys from '@region/content/riverside/beuys-ufer.json';
import harbour from '@region/content/riverside/old-harbour-bank.json';
import south from '@region/content/riverside/rathausufer-south.json';
import path from '@region/content/riverside/mannesmann-bank.json';
import pathSouth from '@region/content/riverside/mannesmann-bank-south.json';
import bridge from '@region/content/riverside/bank-at-the-bridge.json';
import marinaNorth from '@region/content/riverside/marina-north.json';
import marinaNorthEast from '@region/content/riverside/marina-north-east.json';
import marinaSouth from '@region/content/riverside/marina-south.json';
import marinaSouthWest from '@region/content/riverside/marina-south-west.json';
import parliament from '@region/content/riverside/parliament-bank.json';
import tower from '@region/content/riverside/tower-bank.json';
import northBank from '@region/content/riverside/north-bank.json';
import northBankSouth from '@region/content/riverside/north-bank-south.json';
import towerWest from '@region/content/riverside/tower-bank-west.json';
import trade from '@region/content/riverside/trade-harbour.json';
import tradeWest from '@region/content/riverside/trade-harbour-west.json';
import type { HeightTile } from '../heightgrid';
import { isOn } from '../../core/switches';
import { LADDERS } from '../../ladders/content';
import { sampleTile } from '../heightgrid';
import { insideRing } from '../lines';
import type { NearFiles } from '../tiles/near';
import type { Triangles } from '../tiles/solids';
import { buildSolids } from './solids';
import { lidOf, NO_LID, type Lid } from './tube';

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
  /** Its walls are faced with broken tiles instead of basalt (switch `castleSteps`). */
  mosaic?: boolean;
  /** Up to here the quay goes over into an area of square.ts: no edge of its own. */
  joined?: number;
  /** The stretches that go on at its northern and its southern end in one line: both must turn alike there, or a gap opens. */
  joins?: (string | null)[];
  /** The stretch whose quay lies over the far end of this one: ours runs up to it and ends below its edge. */
  meets?: string;
  /** A ramp along the wall from the quay at `from` to the promenade at `up`, level from there to `to`; `wide` metres. At its end open steps of
   * width `stair` go straight down to the quay. */
  rise?: { from: number; up: number; to: number; wide: number; stair: number };
  /** Bins, bicycles, masts and life rings stand along it, ladders lead down to the water. */
  kit?: boolean;
  /** Only a path at the water: no wall and no promenade, the surveyed ground goes on behind `line`. */
  plain?: boolean;
  /** Nothing of the map data lies over or before it that has to go: its trees, bridges and pontoons stay. */
  keeps?: boolean;
  /** Metres of stones at the foot of the wall (5.5 without it), and whether they are light loose ones. */
  toe?: number;
  loose?: boolean;
  /** Rails let into the paving: middle of each track, metres from `line`. */
  tracks?: number[];
  /** Old cranes on the quay: metres along it. */
  cranes?: number[];
  /** It ends in the north in a half round over lower ground, with steps down on the side of the land. */
  head?: { low: number };
  /** Its paving runs on this many metres past its southern end, down to the ground there. */
  lap?: number;
  /** Steel piles in the river that hold a pontoon: metres along the wall, metres out from the edge of the quay. */
  piles?: number[][];
  /** Ticket huts on the quay: metres along the wall, metres from it. */
  huts?: number[][];
  /** Metres from the wall to which the slabs in waves reach (6.4 without it); gravel under the trees behind them. */
  waves?: number;
  /** Where houses of the map data make way for ours (they stand for walls and steps there): from, to along the wall, from, to across. */
  houses?: number[][];
  /** Stairs: middle of the landing, and which way they go down. */
  flights: { top: number; to: number }[];
  bars: Bar[];
  lanes?: { from: number; to: number; near: number; wide: number; count: number };
  /** Moored for good; not where ships sail (switch `ships`), they call there. */
  ships: { name: string; at: number; off: number; length: number; wide: number; gangway: number }[];
  bollards: number[];
}
export const PLACES: readonly Data[] = [casemates, bastion, castle, north, beuys, harbour, south, path, pathSouth, bridge,
  parliament, tower, towerWest, marinaNorth, marinaNorthEast, marinaSouth, marinaSouthWest, trade, tradeWest, northBank, northBankSouth] as unknown as readonly Data[];

type V3 = [number, number, number];

/** The paving goes on past both ends of the wall. */
export const APRON = 3.4;
/** Streets are taken out as far as this from the end of the deck: their triangles reach three metres further at most. */
const CLEAR = 3.4;
/** Metres from the quay into the river in which the map's piers and pontoons are not taken over. */
const PIERS = 34;
/** Depth of the rooms, to the inside of the back wall. */
export const ROOM = 3.2;
/** A flight: length of the landing, run of a step (a shorter one would be too steep to walk), width without the balustrade. */
export const FLIGHT = { landing: 2, run: 0.36, wide: 2.1, rail: 0.34 };

/** The steps at a half round end: where they begin, how wide they are, how far they go. */
export const HEAD = {
  top: 1, wide: 2.6,
  steps: (b: Bank): number => Math.ceil((b.data.foot - b.data.head!.low) / 0.165),
  long: (b: Bank): number => HEAD.steps(b) * 0.36,
};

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

  /** Bicycles that somebody took from its racks (`rack` in plan.ts), for good. */
  readonly taken = new Set<string>();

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
    return [...(this.data.gates ?? []), ...(isOn('ships') ? (this.data.stages ?? []) : []), ...(isOn('ladders') ? this.ladderGaps : [])] as [number, number][];
  }

  private rungs: [number, number][] | null = null;
  /** Where a quay ladder comes over the edge (src/ladders/). */
  private get ladderGaps(): [number, number][] {
    return (this.rungs ??= LADDERS.flatMap((l): [number, number][] => {
      const top = l.path[l.path.length - 1]!;
      const q = this.find(top.x, top.z);
      return q && q.s > 0 && q.s < this.length && Math.abs(q.d - this.wide(q.s)) < 0.6 ? [[q.s - 0.45, q.s + 0.45]] : [];
    }));
  }

  /** On the lower quay or its steps, as far as the ground was dug: a flood gets there, whatever stood there when the river was asked. */
  readonly low = (x: number, z: number): boolean => {
    const q = this.find(x, z);
    return !!q && q.s > -0.6 && q.s < this.length + 0.6 && q.d > (this.data.bars.length ? -ROOM : -0.7) && q.d < this.wide(q.s) + this.data.rocks + 1;
  };

  private along(s: number, k: 0 | 1 | 2 | 3): number {
    const [north, south] = this.data.joins ?? [];
    if (s < 0 && north) {
      const b = other(north);
      return b.along(b.length + s, k); // a short neighbour hands on to its own, or runs on straight
    }
    if (s > this.length && south) {
      const b = other(south);
      return b.along(s - this.length, k);
    }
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

  /** The ramp, its level end and its steps lie over this part of the quay: its height there, null beside them. */
  riseAt(s: number, d: number): number | null {
    const r = this.data.rise;
    if (!r || s < r.from || s > r.to + r.stair || d < 0 || d > r.wide) return null;
    const [low, top] = [this.floor(s, d), this.top(s)];
    if (s > r.to) return Math.max(low, top - ((top - low) * d) / (this.steps({ top: s }) * FLIGHT.run));
    return low + (top - low) * Math.min(1, (s - r.from) / (r.up - r.from));
  }
  /** The quay in pieces along the wall, each with the distance at which its open paving begins. */
  get open(): { from: number; to: number; inner: number }[] {
    const r = this.data.rise;
    if (!r) return [{ from: 0, to: this.length, inner: 0 }];
    return [{ from: 0, to: r.from, inner: 0 }, { from: r.from, to: r.to + r.stair, inner: r.wide }, { from: r.to + r.stair, to: this.length, inner: 0 }];
  }

  /** Two floors at nearly one height catch the feet of whoever walks over them: only one may be on top. */
  private under(s: number, d: number, y: number): number {
    const over = other(this.data.meets!);
    const p = this.at(s, d);
    const q = over.find(p.x, p.z);
    if (!q || q.d < 0 || q.s < -4) return y;
    const level = over.floor(Math.max(0, q.s), Math.min(q.d, over.wide(0)));
    return y + (level - 0.02 - y) * smooth((q.s + 4) / 4);
  }

  /** The floor of the stretch we meet lies over ours here: ours is not made. */
  lost(s: number, d: number): boolean {
    if (!this.data.meets) return false;
    const over = other(this.data.meets!);
    const p = this.at(s, d);
    const q = over.find(p.x, p.z);
    return !!q && q.d > 0 && q.d < over.wide(0) && q.s > 0.3;
  }

  surveyed(s: number, d: number): number {
    const p = this.at(s, d);
    const t = this.before;
    // a stretch that ends at the border of its tile leans a little over it
    const into = (v: number, from: number): number => Math.min(from + t!.size - 0.01, Math.max(from + 0.01, v));
    const y = (t && sampleTile(t, into(p.x, t.x0), into(p.z, t.z0))) ?? this.data.edge;
    // beside the wall the ground may be dug out for the tunnel: that is not the quay
    return d > -0.5 && d < Math.min(7, this.wide(s) - 2) ? Math.max(y, this.data.foot - 0.25) : y;
  }

  /** Place of a point along the wall; null when it is far from it. */
  find(x: number, z: number): { s: number; d: number } | null {
    const l = this.data.line;
    const [a, b] = [l[0]!, l[l.length - 1]!];
    if (z < Math.min(a[1]!, b[1]!) - 40 || z > Math.max(a[1]!, b[1]!) + 40 || x < Math.min(a[0]!, b[0]!) - 60 || x > Math.max(a[0]!, b[0]!) + 60) return null;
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

  /** The paving past its southern end, in strips from the wall to the edge: [s, height, d]. */
  lapped(): [V3, V3, V3, V3][] {
    const [n, L, out] = [this.data.lap ?? 0, this.length, this.wide(this.length) + 0.6];
    const at = (s: number, k: number): V3 => {
      const d = (out * k) / 4;
      return [s, s > L ? this.surveyed(s, d) + 0.03 : this.floor(L, d), d];
    };
    return n ? [0, 1, 2, 3].map((k) => [at(L, k + 1), at(L + n, k + 1), at(L + n, k), at(L, k)]) : [];
  }

  /** Outlines of houses that go. */
  get cuts(): number[][] {
    return [...[this.data.clock?.cut, this.data.cut].flatMap((c) => (c ? [c.flat()] : [])), ...this.houses];
  }
  private get houses(): number[][] {
    return (this.data.houses ?? []).map(([s0, s1, d0, d1]) => this.ring(d0!, () => d1!, s0, s1).flat());
  }

  /** How far the old streets go down below our paving, so that no corner of them looks out. */
  readonly lower = (x: number, z: number): number => {
    const q = this.find(x, z);
    if (!q || q.d > this.wide(q.s) + 1) return 0;
    const [a, b] = this.data.seams.map((on) => (on ? APRON - 0.2 : 0));
    return 0.25 * smooth(q.d + this.data.deck - 0.3) * smooth((q.s + a!) / 0.5) * smooth((this.length + b! - q.s) / 0.5);
  };

  /** Beyond its edge there is only the river, and landing stages of our own. */
  private get stream(): boolean {
    return this.data.quayWall || !!this.data.stages;
  }

  /** So high over the promenade that it is a bridge across the river: its deck and its railing stay. */
  above(s: number, y: number): boolean {
    return y > this.top(Math.min(this.length, Math.max(0, s))) + 5;
  }

  /** Belongs to the old slope: paving laid over the road tunnel that would now stand out of the wall. */
  private readonly stale = (x: number, y: number, z: number): boolean => {
    if (this.data.keeps) return false;
    const q = this.find(x, z);
    if (q && this.above(q.s, y)) return false;
    // the map's gangways lie half in the water: the landing stages have their own (water/ships/)
    if (q && this.stream && q.s > 0 && q.s < this.length && q.d > this.wide(q.s) + 0.5 && q.d < this.wide(q.s) + PIERS) return true;
    if (y < 31.6) return false; // the tunnel itself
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

  /** Road tunnels under this stretch, as the tile's solids have them: nothing of ours reaches into them. */
  lid: Lid = NO_LID;

  /** Takes the old streets, houses and slope out of the solids: for all stretches of a tile before any of them brings its own. */
  clear(f: NearFiles): void {
    if (f.road) {
      const { vertices: v } = (f.road.solid = without(f.road.solid, this.gone));
      for (let i = 0; i < v.length; i += 3) v[i + 1]! -= this.lower(v[i]!, v[i + 2]!);
    }
    if (!f.walls) return;
    if (this.data.houses) f.walls = { ...f.walls, indices: noHouses(f.walls, this.houses) };
    f.walls = { ...f.walls, indices: this.bare(f.walls.vertices, f.walls.indices, true) };
  }

  /** Is a point on this stretch, or up to a metre past its ends? `from` and `past`: how far from the wall, and over the edge of the quay. */
  private on(x: number, z: number, from: number, past: number): boolean {
    const q = this.find(x, z);
    return !!q && q.s > -1 && q.s < this.length + 1 && q.d > from && q.d < this.wide(q.s) + past;
  }

  /** Lowers the ground of a tile to the quay. A stretch that ends at the border of its tile leans over it: the neighbour is dug as well. */
  dig(f: NearFiles): void {
    const { heights: t } = f;
    const step = t.size / (t.samples - 1);
    for (let j = 0; j < t.samples; j++) for (let i = 0; i < t.samples; i++) {
      const q = this.find(t.x0 + i * step, t.z0 + j * step);
      const rooms = this.data.bars.length > 0;
      const { head } = this.data;
      if (head && q && this.beside(q.s, q.d)) t.heights[j * t.samples + i] = Math.min(t.heights[j * t.samples + i]!, head.low);
      if (!q || q.s < -0.6 || q.s > this.length + 0.6 || q.d < (rooms ? -5 : this.data.plain ? 0 : -3.2)) continue;
      const [k, w] = [j * t.samples + i, this.wide(q.s)];
      const y = this.floor(q.s, q.d) - (this.data.steps ? 0.3 : 0.07);
      const [x, z] = [t.x0 + i * step, t.z0 + j * step];
      // the ground slopes from one sample to the next: those beside a tunnel stay down as well
      const tube = this.lid.most(x - step, x + step, z - step, z + step) > -Infinity;
      // behind the rooms lies the road tunnel: nothing may rise into it
      if (tube || q.d < (rooms ? -ROOM : 0)) t.heights[k] = Math.min(t.heights[k]!, y);
      else if (q.d < w - 2.9) t.heights[k] = y;
      else if (this.data.rocks && q.s > (this.data.joined ?? 0) && q.d < w + this.data.rocks - 1) t.heights[k] = Math.min(t.heights[k]!, y) - (q.d < w + 3 ? 0.9 : 0.4);
      // the ground is the water's surface out there: exactly level, or the river gets a trough
      else if (this.data.quayWall && q.d < w + 14) t.heights[k] = Math.min(t.heights[k]!, this.data.water);
    }
  }

  /** Under the half round at its northern end, its steps, or so near them that the slope there would stand out of them. */
  private beside(s: number, d: number): boolean {
    const r = this.wide(0) / 2;
    return (s < 0 && Math.hypot(s, d - r) < r + 2.9) || (s > -HEAD.long(this) - 3.2 && s < HEAD.top && d > -HEAD.wide - 3.8 && d < 0.5);
  }

  /** Takes trees, shrubs, things and fences of the world away where ours stand. */
  strip(f: NearFiles): void {
    const [deck, past] = [-this.data.deck, 3 + this.data.rocks];
    const gone = (r: { x: number; z: number }): boolean => this.on(r.x, r.z, deck, past);
    f.trees = f.trees.filter((r) => (this.data.keeps ? !this.on(r.x, r.z, this.wide(this.find(r.x, r.z)?.s ?? 0) - 1.3, past) : !gone(r)));
    f.shrubs = f.shrubs.filter((r) => !gone(r));
    f.invented = f.invented.filter((r) => !gone(r));
    // the railing at the water stays, everything on the slope goes; where ours stands at the edge, that one goes as well
    const inner = (x: number, z: number): boolean => {
      const q = this.find(x, z);
      return !!q && q.s > -1 && q.s < this.length + 1 && q.d > deck && q.d < (this.data.rail ? this.wide(q.s) + 3 : Math.max(1.5, this.wide(q.s) - 2));
    };
    if (f.fences) f.fences = { ...f.fences, runs: f.fences.runs.filter((r) => !inner(r.line[0]!, r.line[1]!) || !inner(r.line[r.line.length - 2]!, r.line[r.line.length - 1]!)) };
  }

  /** Changes what was read of the tile, once; `before` = its ground as surveyed, `tunnels` = its solids before any stretch was added, `cleared` = the old things are out already,
   * `plane` = number of the plane tree in the tile's list, 0 = not known. */
  edit(f: NearFiles, before: HeightTile, tunnels = f.walls, cleared = false, plane = 0): void {
    this.before = before;
    this.lid = lidOf(tunnels, this.data.foot, before);
    this.dig(f);
    if (!cleared) this.clear(f);
    const { floors, walls } = buildSolids(this);
    if (f.road) f.road.solid = join(f.road.solid, floors);
    f.walls = f.walls ? join(f.walls, walls) : walls;
    // the row of plane trees stands on the promenade
    const like = f.trees.filter((r) => this.on(r.x, r.z, -14, 0) && r.kind === 0).sort((a, b) => a.h - b.h);
    this.strip(f);
    const model = like[like.length >> 1];
    if (model) this.data.trees.forEach((d, row) => {
      for (let s = 5 + row * 3.8, n = row; s < this.length - 2; s += 7.6, n++) f.trees.push({ ...model, ...(plane && { species: plane }), ...this.at(s, d), y: this.deck(s, d), h: 8 + ((n * 7) % 5) * 0.25, r: 2.2, seed: (n * 53) % 256, room: Infinity });
    });
  }

  /** Where the streets of the world are taken out. */
  get gone(): [number, number][][] {
    const own = this.ring(CLEAR - this.data.deck, (s) => this.wide(s) + (this.stream && !this.data.keeps ? PIERS : 1));
    // the map's own steps at a half round end are drawn as a slope that would lie on ours
    return this.data.head ? [own, this.ring(-HEAD.wide - 0.6, () => this.wide(0) + 1, -HEAD.long(this) - 0.6, 0)] : [own];
  }
}

function upright(v: ArrayLike<number>, a: number, b: number, c: number): boolean {
  const p = (i: number, k: number): number => v[i * 3 + k]!;
  const [ux, uy, uz, wx, wy, wz] = [p(b, 0) - p(a, 0), p(b, 1) - p(a, 1), p(b, 2) - p(a, 2), p(c, 0) - p(a, 0), p(c, 1) - p(a, 1), p(c, 2) - p(a, 2)];
  const [x, y, z] = [uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx];
  return Math.abs(y) < 0.1 * Math.hypot(x, y, z);
}

/** Triangles without the walls and roofs inside the outlines; what lies deeper than the quay (tunnels) stays. */
export function noHouses({ vertices: v, indices }: Triangles, rings: number[][], over = 32): Uint32Array {
  const keep: number[] = [];
  const inside = (i: number): boolean => v[i * 3 + 1]! > over && rings.some((r) => insideRing(v[i * 3]!, v[i * 3 + 2]!, r));
  for (let k = 0; k < indices.length; k += 3) {
    const t = [indices[k]!, indices[k + 1]!, indices[k + 2]!] as const;
    if (!t.every(inside)) keep.push(...t);
  }
  return Uint32Array.from(keep);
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
const other = (id: string): Bank => banks().find((b) => b.data.id === id)!;
