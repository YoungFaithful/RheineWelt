// Where bicycles ride: the same kind of edges as the lanes of the cars (src/traffic/lanes.ts), but
// along cycle ways and at the right edge of the smaller streets. No three.js in here.
import type { Bounds, RoadLine } from '../core/types';
import { EdgeNet, Path, beside, type Clear, type Edge, type RoadGraph } from '../traffic/lanes';

interface Riding {
  /** Who goes first; the numbers of src/traffic/lanes.ts, a cycle way gives way to every street. */
  rank: number;
  /** km/h nobody exceeds here. */
  speed: number;
  /** Share of cyclists per metre. */
  traffic: number;
}
/** Carriageways one rides on, at the right edge. Main roads, trunk roads and motorways are missing on purpose. */
const STREETS: Readonly<Record<string, Riding>> = {
  living_street: { rank: 1, speed: 15, traffic: 0.6 },
  residential: { rank: 2, speed: 30, traffic: 0.8 },
  unclassified: { rank: 2, speed: 30, traffic: 0.8 },
  tertiary: { rank: 4, speed: 30, traffic: 1 },
  tertiary_link: { rank: 3, speed: 30, traffic: 0.5 },
};
const CYCLE_WAY: Riding = { rank: 0, speed: 30, traffic: 1.2 };
/** Shared with people on foot. */
const SHARED: Riding = { rank: 0, speed: 20, traffic: 0.8 };
const MAY = new Set(['yes', 'designated']);
const NO = new Set(['no', 'use_sidepath', 'dismount', 'private']);
const CARS = /^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street)/;

/** Metres from the kerb to the line of the wheels. */
const FROM_KERB = 0.6;
/** Nearer to the middle of the street than this nobody rides, whatever stands at the edge. */
const FROM_MIDDLE = 0.6;
/** Half of what a cyclist needs to get past posts. */
export const HALF_WIDTH = 0.4;
/** Nodes this near the end of the world are where they leave. */
const RIM = 3;
export const CORNER = 3;

/** How one rides on this road, or null: not at all. `way` = a way without cars. */
export function ridingOn(road: RoadLine): (Riding & { way: boolean }) | null {
  const tag = String((road as { bicycle?: unknown }).bicycle ?? '');
  if (NO.has(tag) || road.access === 'private' || road.access === 'no') return null;
  const street = STREETS[road.class];
  if (street) return { ...street, way: false };
  if (road.class === 'cycleway') return { ...CYCLE_WAY, way: true };
  if (/^(path|track|footway|pedestrian|service)$/.test(road.class) && MAY.has(tag)) return { ...SHARED, way: true };
  return null;
}

/** Metres to the right of the middle line where one rides. */
export function lineOf(road: { width: number }, way: boolean): number {
  return way ? Math.max(0, Math.min(road.width / 4, road.width / 2 - 0.45)) : Math.max(FROM_MIDDLE, road.width / 2 - FROM_KERB);
}

export class CycleWays extends EdgeNet {
  /** Per node: three or more roads meet here, counting those of the cars. */
  readonly junction: boolean[] = [];
  /** Per node: half the width of the widest road there. */
  readonly half: number[] = [];
  /** Edges on ways without cars. */
  private quiet = new WeakSet<Edge>();

  /** `known` and `segments` as in Lanes: ways in tiles that load later wait until `recheck` has looked at them. */
  constructor(
    graph: RoadGraph,
    private bounds: Bounds,
    private clear: Clear = () => true,
    carJunction: readonly boolean[] = [],
    known?: (b: Bounds) => boolean,
    segments: RoadGraph['segments'] = graph.segments,
  ) {
    super(graph, known);
    const arms = new Uint8Array(graph.nodes.length);
    // filled at once: arrays with holes this large are slow
    for (let n = 0; n < graph.nodes.length; n++) {
      this.junction.push(false);
      this.half.push(0);
    }
    for (const s of graph.segments) {
      if (s.len < 0.05 || (closed(s) && !CARS.test(s.road.class))) continue;
      for (const n of [s.a, s.b]) {
        if (++arms[n]! > 2 || carJunction[n]) this.junction[n] = true;
        this.half[n] = Math.max(this.half[n]!, s.road.width / 2);
      }
    }
    this.grow('', segments);
  }

  protected make(segments: RoadGraph['segments']): Edge[] {
    const { graph, bounds } = this;
    const rim = (n: number): boolean => {
      const { x, z } = graph.nodes[n]!;
      return x < bounds.x0 + RIM || x > bounds.x1 - RIM || z < bounds.z0 + RIM || z > bounds.z1 - RIM;
    };
    const all: Edge[] = [];
    for (const s of segments) {
      const kind = ridingOn(s.road);
      if (s.len < 0.05 || !kind || closed(s)) continue;
      const heights = (s.deck ?? []).filter((h) => h !== null);
      const deck = (first: boolean): number | null => heights[first ? 0 : heights.length - 1] ?? null;
      const right = lineOf(s.road, kind.way);
      const oneway = !!(s.road.oneway || s.road.onewayReversed);
      for (const back of [false, true]) {
        if (back ? s.road.oneway : s.road.onewayReversed) continue;
        const [ax, az, bx, bz] = back ? [s.bx, s.bz, s.ax, s.az] : [s.ax, s.az, s.bx, s.bz];
        const e: Edge = {
          id: this.nextId++, from: back ? s.b : s.a, to: back ? s.a : s.b, ax, az, bx, bz, len: s.len, ux: (bx - ax) / s.len, uz: (bz - az) / s.len,
          road: s.road, rank: kind.rank, speed: kind.speed / 3.6, traffic: kind.traffic, oneway, right, left: right, deckA: deck(!back), deckB: deck(back), deck: heights.length > 2 && heights.length === s.deck!.length ? (back ? [...heights].reverse() : heights) : null, next: [], exit: rim(back ? s.a : s.b),
        };
        if (kind.way) this.quiet.add(e);
        all.push(e);
      }
    }
    return all;
  }

  /** Past posts and parked cars nearer to the middle, on its own half. */
  protected fits(e: Edge): boolean {
    const half = e.road.width / 2;
    const way = this.quiet.has(e);
    const least = way ? -Math.max(0, half - 0.45) : FROM_MIDDLE;
    let o = e.right;
    const free = (): boolean => {
      const [p, q] = [beside(e, 0, o), beside(e, e.len, o)];
      return this.clear(p.x, p.z, q.x, q.z);
    };
    while (e.deckA === null && o >= least && !free()) o -= 0.2;
    if (o < least) return this.close(e);
    e.right = e.left = o;
    e.room = way ? { left: Math.max(0, o + half - 0.1), right: Math.max(0, half - 0.1 - o) } : { left: Math.min(2, e.oneway ? o + half - FROM_KERB : Math.max(0, o - 0.5)), right: 0 };
    return true;
  }

  /** No turning round on the spot, and no turn round a post; nor from one line to the other through a parked car. */
  protected onward(e: Edge): Edge[] {
    const [a, b] = [{ x: 0, z: 0, y: null }, { x: 0, z: 0, y: null }];
    return (this.at.get(e.to) ?? []).filter((n) => {
      const turn = e.ux * n.ux + e.uz * n.uz;
      if (this.shut.has(n) || n.to === e.from || turn < -0.8) return false;
      if (e.unsure || n.unsure || (turn > 0.95 && Math.abs(e.right - n.right) < 0.15) || e.deckB !== null || n.deckA !== null) return true;
      const bend = this.path(e, Math.max(0, e.len - 12));
      bend.extend(n);
      for (let s = 0; s + 1.5 < bend.length; s += 1) {
        bend.at(s, a);
        bend.at(s + 1.5, b);
        if (!this.clear(a.x, a.z, b.x, b.z)) return false;
      }
      return true;
    });
  }

  path(first: Edge, start: number): Path {
    return new Path(first, start, false, CORNER, this.junction, undefined, this.half);
  }
}

/** Nobody rides here. A footbridge or an underpass is no place for it: no room beside people, and no edge to keep to. */
function closed(s: RoadGraph['segments'][number]): boolean {
  const kind = ridingOn(s.road);
  return !kind || s.walled || s.gap < 2 * HALF_WIDTH + 0.2 || (kind.way && !!(s.road.bridge || s.deck));
}
