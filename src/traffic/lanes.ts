// The lanes of the road graph, and the line a vehicle drives along them. No three.js in here.
import closed from '@region/content/traffic/closed-to-cars.json';
import type { Bounds, RoadLine } from '../core/types';

/** What the lanes need of the road network (src/world/roads.ts). */
export interface RoadGraph {
  readonly segments: readonly { ax: number; az: number; bx: number; bz: number; a: number; b: number; len: number; road: RoadLine; cost: Readonly<Record<string, readonly [number, number]>>; deck: (number | null)[] | null; walled: boolean; gap: number }[];
  readonly nodes: readonly { x: number; z: number }[];
  /** Loading by distance: the pieces that belong to a tile. */
  segmentsOf?(tile: string): RoadGraph['segments'];
}

/** How important a road is: the higher one goes first at a junction. Speed in km/h where none is mapped; traffic = share of vehicles per metre. */
const KINDS: Readonly<Record<string, { rank: number; speed: number; traffic: number }>> = {
  motorway: { rank: 8, speed: 80, traffic: 3 }, motorway_link: { rank: 7, speed: 50, traffic: 1.5 },
  trunk: { rank: 8, speed: 60, traffic: 3 }, trunk_link: { rank: 7, speed: 40, traffic: 1.5 },
  primary: { rank: 6, speed: 50, traffic: 3 }, primary_link: { rank: 5, speed: 40, traffic: 1.5 },
  secondary: { rank: 5, speed: 50, traffic: 2.6 }, secondary_link: { rank: 4, speed: 40, traffic: 1.5 },
  tertiary: { rank: 4, speed: 50, traffic: 1.6 }, tertiary_link: { rank: 3, speed: 40, traffic: 1 },
  unclassified: { rank: 2, speed: 40, traffic: 0.6 }, residential: { rank: 2, speed: 30, traffic: 0.45 },
  living_street: { rank: 1, speed: 10, traffic: 0.1 },
};
/** Yards, the bus station: only a bus line leads over them. */
const SERVICE = { rank: 0, speed: 20, traffic: 0 };
/** Narrower than this two cars do not pass each other. */
const TWO_WAY = 5;
const ONE_WAY = 2.8;
/** One-way roads from this width have two lanes. */
const TWO_LANES = 6;
/** Nodes this near the end of the world are where vehicles leave. */
const RIM = 3;

/** One direction of one straight stretch of road. */
export interface Edge {
  id: number;
  from: number;
  to: number;
  ax: number;
  az: number;
  bx: number;
  bz: number;
  len: number;
  /** Direction of travel. */
  ux: number;
  uz: number;
  road: RoadLine;
  rank: number;
  /** Metres per second. */
  speed: number;
  traffic: number;
  oneway: boolean;
  deckA: number | null;
  deckB: number | null;
  /** All heights from A to B at equal distances, where every one is known: a ramp is no straight line. */
  deck?: readonly number[] | null;
  /** Metres from the middle line to the lane, to the right; `left` = the left one of two lanes. */
  right: number;
  left: number;
  next: Edge[];
  /** The road ends here at the rim of the world. */
  exit: boolean;
  /** What stands here is not loaded yet: nobody drives on it before `recheck` has looked. */
  unsure?: boolean;
  /** Bicycles: metres one may leave the line to pass somebody, to the left and to the right. */
  room?: { left: number; right: number };
}

/** Metres from the middle line to the middle of the lane, to the right. `left` picks the left one of two lanes. */
export function laneOffset(road: { width: number }, oneway: boolean, left = false): number {
  if (!oneway) return road.width / 4;
  return road.width < TWO_LANES ? 0 : (left ? -1 : 1) * (road.width / 4);
}

/** Point beside the line from a to b, `offset` metres to the right of the direction of travel. */
export function beside(e: { ax: number; az: number; ux: number; uz: number }, along: number, offset: number): { x: number; z: number } {
  // x east, z south: right of (ux, uz) is (−uz, ux)
  return { x: e.ax + e.ux * along - e.uz * offset, z: e.az + e.uz * along + e.ux * offset };
}

/** Is this straight strip of road free of posts, parked cars and walls for a car's width? */
export type Clear = (ax: number, az: number, bx: number, bz: number) => boolean;
/** Cells in which edges that wait for their solids are looked up, metres. */
const CELL = 500;
const push = <K>(m: Map<K, Edge[]>, k: K, e: Edge): void => {
  const list = m.get(k);
  if (list) list.push(e);
  else m.set(k, [e]);
};
/** The ground whose solids can touch a vehicle on this edge: the road and half a parked car more. */
const around = (e: Edge): Bounds => {
  const m = e.road.width / 2 + 4;
  return { x0: Math.min(e.ax, e.bx) - m, x1: Math.max(e.ax, e.bx) + m, z0: Math.min(e.az, e.bz) - m, z1: Math.max(e.az, e.bz) + m };
};
const cellsOf = (b: Bounds): string[] => {
  const out: string[] = [];
  for (let i = Math.floor(b.x0 / CELL); i * CELL <= b.x1; i++) for (let j = Math.floor(b.z0 / CELL); j * CELL <= b.z1; j++) out.push(`${i}_${j}`);
  return out;
};
/** Two cars meet with at least this much from each middle to the middle line. */
const MEETING = 1.1;

type Segments = RoadGraph['segments'];

/**
 * Lanes here, cycle ways in src/cyclists/ways.ts. Edges wait for the solids of their tiles, and with
 * loading by distance they come (`grow`) and go (`drop`) with their tiles; where the next tile is not
 * there a way counts as going on, and nobody drives into it.
 */
export abstract class EdgeNet {
  edges: Edge[] = [];
  /** Left out because something stands in the lane. */
  blocked: Edge[] = [];
  /** `blocked` once more, and the place of every edge in `edges`. */
  protected shut = new Set<Edge>();
  private place = new Map<Edge, number>();
  /** Edges by the node they lead to and the one they begin at, and by id the ways on from each, dead ends included. */
  private into = new Map<number, Edge[]>();
  protected at = new Map<number, Edge[]>();
  private ways = new Map<number, Edge[]>();
  /** Edges whose solids are not there yet, by cell. */
  private waiting = new Map<string, Edge[]>();
  /** By tile: its edges, and its pieces of road. */
  private tiles = new Map<string, { usable: Edge[]; segments: Segments }>();
  /** Per node: pieces of road that lead there, and how many of them are here. */
  private degree: Uint8Array;
  private here: Uint8Array;
  protected nextId = 0;
  /** Closed for a while (closure.ts), by the closure's name; and the edges that only such a closure keeps shut. */
  private closures = new Map<string, (e: Edge) => boolean>();
  private held = new Set<Edge>();

  /** `known`: are all solids in this rectangle there? An edge where they are not counts as open, but `unsure`. */
  constructor(
    protected graph: RoadGraph,
    private known: (b: Bounds) => boolean = () => true,
  ) {
    this.degree = new Uint8Array(graph.nodes.length);
    this.here = new Uint8Array(graph.nodes.length);
    for (const s of graph.segments) {
      this.degree[s.a]!++;
      this.degree[s.b]!++;
    }
  }

  /** Makes the edges of these pieces of road; those that may be used are returned. */
  protected abstract make(segments: Segments): Edge[];
  /** Looks at an edge, moves its line if need be; false = no way past, and it is in `blocked`. */
  protected abstract fits(e: Edge): boolean;
  /** The ways on from an edge. */
  protected abstract onward(e: Edge): Edge[];

  /** Closes for a while every edge `test` is true for, also those that come later with their tiles. */
  closeFor(id: string, test: (e: Edge) => boolean): void {
    this.closures.set(id, test);
    const now = [...this.tiles.values()].flatMap((t) => t.usable.filter((e) => !this.shut.has(e) && test(e)));
    for (const e of now) this.hold(e);
    this.join(now.flatMap((e) => [e, ...(this.into.get(e.from) ?? [])]));
  }

  /** Open again; what stands in a lane keeps it shut. */
  openAgain(id: string): void {
    if (!this.closures.delete(id)) return;
    for (const e of [...this.held]) {
      if (this.barred(e)) continue;
      this.held.delete(e);
      this.shut.delete(e);
    }
    this.blocked = this.blocked.filter((e) => this.shut.has(e));
    // dead ends that came of it are found anew: all that is not shut goes in once more
    const back: Edge[] = [];
    for (const { usable } of this.tiles.values()) for (const e of usable) {
      if (this.place.has(e) || this.shut.has(e)) continue;
      this.place.set(e, this.edges.length);
      this.edges.push(e);
      back.push(e);
    }
    this.join(back.flatMap((e) => [e, ...(this.into.get(e.from) ?? [])]));
  }

  /** Is it closed for a while just now? */
  barred(e: Edge): boolean {
    for (const test of this.closures.values()) if (test(e)) return true;
    return false;
  }

  private hold(e: Edge): void {
    this.held.add(e);
    this.close(e);
  }

  protected close(e: Edge): false {
    if (this.shut.has(e)) return false;
    this.blocked.push(e);
    this.shut.add(e);
    return false;
  }

  /** Closes these edges for good. */
  protected shutAll(edges: readonly Edge[]): void {
    if (!edges.length) return;
    for (const e of edges) (this.close(e), this.held.delete(e));
    this.join(edges.flatMap((e) => [e, ...(this.into.get(e.from) ?? [])]));
  }

  /** A tile comes: which of its edges are used, and where they lead. `look` = false: what stands on them is left to `recheck`. */
  grow(id: string, segments: Segments, look = true): void {
    if (this.tiles.has(id)) return;
    const usable = this.make(segments);
    this.tiles.set(id, { usable, segments });
    for (const s of segments) {
      this.here[s.a]!++;
      this.here[s.b]!++;
    }
    for (const e of usable) {
      push(this.at, e.from, e);
      push(this.into, e.to, e);
      e.unsure = !look || !this.known(around(e));
      if (e.unsure) for (const c of cellsOf(around(e))) push(this.waiting, c, e);
      if (!e.unsure && !this.fits(e)) continue;
      if (this.closures.size && this.barred(e)) {
        this.hold(e);
        continue;
      }
      this.place.set(e, this.edges.length);
      this.edges.push(e);
    }
    this.join(usable.flatMap((e) => [e, ...(this.into.get(e.from) ?? [])]));
  }

  /** A tile goes, far behind the player. */
  drop(id: string): void {
    const t = this.tiles.get(id);
    if (!t) return;
    this.tiles.delete(id);
    for (const s of t.segments) {
      this.here[s.a]!--;
      this.here[s.b]!--;
    }
    const gone = new Set(t.usable);
    const without = <K>(m: Map<K, Edge[]>, k: K): void => {
      const rest = m.get(k)?.filter((e) => !gone.has(e));
      if (rest?.length) m.set(k, rest);
      else m.delete(k);
    };
    for (const e of t.usable) {
      without(this.at, e.from);
      without(this.into, e.to);
      if (e.unsure) for (const c of cellsOf(around(e))) without(this.waiting, c);
      this.ways.delete(e.id);
      this.shut.delete(e);
      this.held.delete(e);
      this.leave(e);
      e.next = [];
      e.unsure = true; // for whoever still has it on his way
    }
    this.blocked = this.blocked.filter((e) => !gone.has(e));
    this.join(t.usable.flatMap((e) => this.into.get(e.from) ?? []));
  }

  /** Where one who is on this edge already can go on, though it was closed since because it leads nowhere; never into what is shut. */
  onFrom(e: Edge): Edge[] {
    // its tile has gone and come back: the same lane is another edge now
    const now = this.place.has(e) || this.ways.has(e.id) ? e : this.at.get(e.from)?.find((k) => k.to === e.to && k.road.id === e.road.id);
    return now ? (this.ways.get(now.id) ?? []).filter((n) => !this.shut.has(n) && !n.unsure) : [];
  }

  /** Does something stand in this lane itself? */
  isShut(e: Edge): boolean {
    return this.shut.has(e);
  }

  private leave(e: Edge): void {
    const i = this.place.get(e);
    if (i === undefined) return;
    const last = this.edges.pop()!;
    if (last !== e) this.place.set((this.edges[i] = last), i);
    this.place.delete(e);
  }

  /** The ways on from these edges anew. Where a vehicle could not go on for ever or leave the world, none goes in: dead ends. */
  private join(edges: Iterable<Edge>): void {
    const look = new Set(edges);
    for (const e of look) if (this.place.has(e) && !this.shut.has(e)) this.ways.set(e.id, this.onward(e));
    // ways only close here, so what leads nowhere now is found by going back from them
    const todo = [...look];
    for (let e = todo.pop(); e; e = todo.pop()) {
      if (!this.place.has(e)) continue;
      e.next = (this.ways.get(e.id) ?? []).filter((n) => this.place.has(n) && !this.shut.has(n));
      if (!this.shut.has(e) && (e.exit || e.next.length || this.here[e.to]! < this.degree[e.to]!)) continue;
      this.leave(e);
      todo.push(...(this.into.get(e.from) ?? []));
    }
  }

  /**
   * The solids of this part of the world have come in: looks at the edges there that waited for them.
   * Only those, their corners and the dead ends that come of it are touched. Each edge is looked at
   * once; when its tile is dropped and comes back, the answer stays. Returns how many were looked at.
   */
  recheck(b: Bounds): number {
    const ready: Edge[] = [];
    for (const c of cellsOf(b)) {
      const list = this.waiting.get(c);
      if (!list) continue;
      for (const e of list) {
        const r = around(e);
        if (!e.unsure || r.x0 > b.x1 || r.x1 < b.x0 || r.z0 > b.z1 || r.z1 < b.z0 || !this.known(r)) continue;
        e.unsure = false;
        ready.push(e);
      }
      const rest = list.filter((e) => e.unsure);
      if (rest.length) this.waiting.set(c, rest);
      else this.waiting.delete(c);
    }
    for (const e of ready) if (!this.fits(e)) this.held.delete(e); // shut for good, not only for a while
    // a lane that has moved bends differently at both ends
    this.join(ready.flatMap((e) => [e, ...(this.into.get(e.from) ?? [])]));
    return ready.length;
  }
}

export class Lanes extends EdgeNet {
  /** All of them, also those cars do not get to; a bus line may use them. */
  all: Edge[] = [];
  /** Per node: three or more roads meet here. */
  readonly junction: boolean[] = [];
  private arms: Uint8Array;
  /** Motorways with a traffic of their own (src/traffic/motorway): the town's stays off them. */
  private theirs: ((x: number, z: number) => boolean) | null = null;

  /** `segments`: those that are there from the start and stay; the rest comes by `grow`. */
  constructor(
    graph: RoadGraph,
    private bounds: Bounds,
    private clear: Clear = () => true,
    known?: (b: Bounds) => boolean,
    segments: Segments = graph.segments,
  ) {
    super(graph, known);
    this.arms = new Uint8Array(graph.nodes.length);
    for (let n = 0; n < graph.nodes.length; n++) this.junction.push(false); // at once: arrays with holes are slow
    // counted for the whole city, so that a junction at the edge of a tile is one before the next tile comes
    for (const s of graph.segments) if (forCars(s)) for (const n of [s.a, s.b]) if (++this.arms[n]! > 2) this.junction[n] = true;
    this.grow('', segments);
  }

  /** From now on others drive on the motorways at these places; what is there already is closed. */
  giveAway(theirs: (x: number, z: number) => boolean): void {
    this.theirs = theirs;
    this.shutAll([...this.edges].filter((e) => e.road.class.startsWith('motorway') && theirs((e.ax + e.bx) / 2, (e.az + e.bz) / 2)));
  }

  protected make(segments: Segments): Edge[] {
    const { graph, bounds } = this;
    const usable: Edge[] = [];
    const rim = (n: number): boolean => {
      const { x, z } = graph.nodes[n]!;
      return x < bounds.x0 + RIM || x > bounds.x1 - RIM || z < bounds.z0 + RIM || z > bounds.z1 - RIM;
    };
    for (const s of segments) {
      const kind = isService(s) ? SERVICE : KINDS[s.road.class];
      const [fwd, back] = s.cost['car'] ?? [Infinity, Infinity];
      if (!kind || s.len < 0.05) continue;
      const oneway = !!(s.road.oneway || s.road.onewayReversed);
      const max = Number((s.road as { maxspeed?: unknown }).maxspeed);
      // where a bridge ends at the height of the ground its own height is not given: the next one that is
      const heights = (s.deck ?? []).filter((h) => h !== null);
      const deck = (first: boolean): number | null => heights[first ? 0 : heights.length - 1] ?? null;
      const cars = forCars(s) && !(s.road.class.startsWith('motorway') && this.theirs?.((s.ax + s.bx) / 2, (s.az + s.bz) / 2));
      for (const dir of [0, 1] as const) {
        const c = dir ? back : fwd;
        if (cars && !(c < 100)) continue; // closed, or against the one-way street
        const [ax, az, bx, bz] = dir ? [s.bx, s.bz, s.ax, s.az] : [s.ax, s.az, s.bx, s.bz];
        const e: Edge = {
          id: this.nextId++, from: dir ? s.b : s.a, to: dir ? s.a : s.b, ax, az, bx, bz, len: s.len, ux: (bx - ax) / s.len, uz: (bz - az) / s.len,
          road: s.road, rank: kind.rank, speed: (max > 0 ? max : kind.speed) / 3.6, traffic: kind.traffic, oneway, right: isNarrow(s) ? 0 : laneOffset(s.road, oneway), left: laneOffset(s.road, oneway, true), deckA: deck(!dir), deckB: deck(!!dir), deck: heights.length > 2 && heights.length === s.deck!.length ? (dir ? [...heights].reverse() : heights) : null, next: [], exit: rim(dir ? s.a : s.b),
        };
        this.all.push(e);
        if (cars) usable.push(e);
      }
    }
    return usable;
  }

  override drop(id: string): void {
    super.drop(id);
    const gone = new Set(this.graph.segmentsOf?.(id).map((s) => s.road));
    this.all = this.all.filter((e) => !gone.has(e.road));
  }

  /** Past parked cars and posts, nearer to the middle if need be; no way past = no traffic there. */
  protected fits(e: Edge): boolean {
    const free = (o: number): boolean => {
      const [a, b] = [beside(e, 0, o), beside(e, e.len, o)];
      return this.clear(a.x, a.z, b.x, b.z);
    };
    if (e.deckA !== null || free(e.right)) return true;
    const most = e.right;
    const least = e.oneway ? -e.road.width / 2 + 1.2 : MEETING;
    for (let o = most - 0.2; o >= least; o -= 0.2) {
      if (!free(o)) continue;
      e.right = e.left = o;
      return true;
    }
    return this.close(e);
  }

  /** No turning round on the spot, and no turn sharper than a car takes in one go. */
  protected onward(e: Edge): Edge[] {
    const next = (this.at.get(e.to) ?? []).filter((n) => !this.shut.has(n) && n.to !== e.from && e.ux * n.ux + e.uz * n.uz > -0.8);
    // nor one round a post at the corner
    if (e.deckB !== null) return next;
    return next.filter((n) => {
      if (e.unsure || n.unsure || n.deckA !== null || Math.abs(turnOf(e, n)) < 0.3) return true;
      const bend = new Path(e, Math.max(0, e.len - 12), false, CORNER, this.junction);
      bend.extend(n);
      // the back of a vehicle cuts the corner: the whole length between two points of the bend
      const [a, b] = [{ x: 0, z: 0, y: null }, { x: 0, z: 0, y: null }];
      for (let s = 0; s + 4 < bend.length; s += 0.7) {
        bend.at(s, a);
        bend.at(s + 4, b);
        if (!this.clear(a.x, a.z, b.x, b.z)) return false;
      }
      return true;
    });
  }
}

type Segment = Segments[number];
const isService = (s: Segment): boolean => s.road.class === 'service' || s.road.class === 'busway' || s.road.class === 'pedestrian';
const isNarrow = (s: Segment): boolean => s.road.width < (s.road.oneway || s.road.onewayReversed ? ONE_WAY : TWO_WAY);
const CLOSED = new Set(closed.roads);
/** Do the cars of the traffic drive here? Yards, narrow and closed roads are only for bus lines. */
const forCars = (s: Segment): boolean => !!KINDS[s.road.class] && !CLOSED.has(s.road.id) && s.len >= 0.05 && !isNarrow(s) && !(s.walled || s.gap < 2.3 || s.road.access === 'private' || s.road.access === 'no');

/** So far from a deck, in metres, the ground is not trusted when it lies lower than a ramp this steep. */
const LID = { reach: 8, slope: 0.1 };

export interface PathPoint {
  x: number;
  z: number;
  /** Height of a bridge deck, or null: on the ground. */
  y: number | null;
  /** Metres from the beginning. */
  s: number;
  /** Fastest here, m/s: speed limit and bends. */
  speed: number;
}

/** A junction on the way: nobody stops between `in` and `out`. */
export interface Crossing {
  node: number;
  in: number;
  out: number;
  /** Direction on the way in. */
  ux: number;
  uz: number;
  rank: number;
  /** Positive = turns right, negative = left, radians. */
  turn: number;
  edge: number;
  /** Node where the road on the way in begins: the same for all who come along the same road. */
  from: number;
}

/** Sideways acceleration a relaxed driver takes in a bend, m/s². */
const SIDEWAYS = 2;
/** Radius of a car's bends at junctions, metres. */
export const CORNER = 6.5;
/** Metres before the middle of a junction where one waits, more on wide roads. */
const STOP_LINE = 2.5;

const turnOf = (a: { ux: number; uz: number }, b: { ux: number; uz: number }): number => Math.atan2(a.ux * b.uz - a.uz * b.ux, a.ux * b.ux + a.uz * b.uz);

/** Height of a bridge or of a tunnel's floor so far along the edge; null = on the ground. */
function heightOn(e: Edge, along: number): number | null {
  if (e.deckA === null || e.deckB === null) return null;
  if (!e.deck) return e.deckA + ((e.deckB - e.deckA) * along) / e.len;
  const f = Math.max(0, Math.min(1, along / e.len)) * (e.deck.length - 1);
  const i = Math.min(e.deck.length - 2, Math.floor(f));
  return e.deck[i]! + (e.deck[i + 1]! - e.deck[i]!) * (f - i);
}

/** The line a vehicle drives: lanes joined by smooth bends, longer as it goes on. */
export class Path {
  readonly points: PathPoint[] = [];
  readonly crossings: Crossing[] = [];
  /** Nodes passed (for pedestrian crossings), with the metres along the path. */
  readonly passed: { node: number; s: number }[] = [];
  readonly edges: Edge[] = [];
  /** Where it bends from each edge into the next: the point there, whether it was made for that, and what `back` needs. */
  private bends: { at: PathPoint; made: boolean; along: number; cut: number; crossing: boolean }[] = [];
  /** Where on its last edge the path ends so far, metres from the edge's start. */
  private cut = 0;

  constructor(
    first: Edge,
    start: number,
    private left: boolean,
    /** Radius of the bends at junctions, metres. */
    private radius: number,
    private junction: readonly boolean[] = [],
    private offsetOf: (e: Edge, left: boolean) => number = (e, l) => (l ? e.left : e.right),
    /** Per node: half the width of the widest road there, for who comes from a narrow way and has to stop before it. */
    private halfAt: readonly number[] = [],
  ) {
    this.edges.push(first);
    this.cut = start;
    this.push(first, start, first.speed);
  }

  get length(): number {
    return this.points[this.points.length - 1]!.s;
  }

  get last(): Edge {
    return this.edges[this.edges.length - 1]!;
  }

  private push(e: Edge, along: number, speed: number): void {
    const o = this.offsetOf(e, this.left);
    const last = this.points[this.points.length - 1];
    if (last && e.deck && e.deckA !== null) {
      // the heights on the way there
      const [from, step] = [(last.x - e.ax) * e.ux + (last.z - e.az) * e.uz, e.len / (e.deck.length - 1)];
      for (let k = Math.max(0, Math.ceil((from + 0.5) / step)); k * step < along - 0.5; k++) {
        const q = beside(e, k * step, o);
        this.add(q.x, q.z, e.deck[k]!, e.speed);
      }
    }
    const p = beside(e, along, o);
    this.add(p.x, p.z, heightOn(e, along), speed);
  }

  private add(x: number, z: number, y: number | null, speed: number): void {
    const last = this.points[this.points.length - 1];
    const d = last ? Math.hypot(x - last.x, z - last.z) : 0;
    if (last && d < 0.02) return;
    this.points.push({ x, z, y, s: (last?.s ?? 0) + d, speed });
  }

  /** Goes on along the next edge: the rest of the last one, and the bend. */
  extend(next: Edge): void {
    const e = this.last;
    const turn = turnOf(e, next);
    const isJunction = !!this.junction[e.to];
    const [o0, o1] = [this.offsetOf(e, this.left), this.offsetOf(next, this.left)];
    const bend = Math.abs(turn);
    // the bend begins and ends this far from the node; lane lines that do not meet need some metres too
    const wish = Math.max(this.radius * Math.tan(Math.min(bend, 2.6) / 2) * (isJunction || bend > 0.6 ? 1 : 1.5), Math.abs(o1 - o0) * 3, 0.3) + (bend > 0.35 ? Math.abs(o0) * 0.5 : 0);
    const before = Math.min(wish, Math.max(0, e.len - this.cut) * 0.9);
    const after = Math.min(wish, next.len * 0.45);
    const had = this.points.length;
    this.push(e, e.len - before, e.speed);
    const a = this.points[this.points.length - 1]!;
    const b = beside(next, after, o1);
    // control point: where the two lanes meet
    const cross = e.ux * next.uz - e.uz * next.ux;
    let c = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
    if (Math.abs(cross) > 0.05) {
      const k = ((b.x - a.x) * next.uz - (b.z - a.z) * next.ux) / cross;
      if (k > 0 && k < before + after + 12) c = { x: a.x + e.ux * k, z: a.z + e.uz * k };
    }
    const y1 = heightOn(next, after);
    const speed = Math.min(e.speed, next.speed);
    const n = bend > 0.08 ? Math.max(4, Math.ceil(bend * 6)) : 1;
    const from = { ...a };
    const chord = Math.hypot(b.x - a.x, b.z - a.z);
    const limit = bend > 0.12 ? Math.max(2.5, Math.sqrt((SIDEWAYS * chord) / (2 * Math.sin(Math.min(bend, 3) / 2)))) : speed;
    const s0 = from.s;
    if (n > 1) from.speed = this.points[this.points.length - 1]!.speed = Math.min(from.speed, limit);
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      const [p, q, r] = [(1 - t) * (1 - t), 2 * t * (1 - t), t * t];
      // on and off a bridge: its height counts from the point that lies on it
      const y = from.y === null || y1 === null ? (i === n ? y1 : null) : from.y + (y1 - from.y) * t;
      this.add(p * from.x + q * c.x + r * b.x, p * from.z + q * c.z + r * b.z, y, Math.min(speed, limit));
    }
    const s1 = this.length;
    this.passed.push({ node: e.to, s: (s0 + s1) / 2 });
    this.bends.push({ at: a, made: this.points.length > had, along: e.len - before, cut: this.cut, crossing: isJunction });
    if (isJunction) {
      const half = Math.max(next.road.width / 2, this.halfAt[e.to] ?? 0);
      const middle = (s0 + s1) / 2;
      this.crossings.push({ node: e.to, in: Math.max(0, middle - half - STOP_LINE), out: middle + half + STOP_LINE, ux: e.ux, uz: e.uz, rank: e.rank, turn, edge: e.id, from: e.from });
    }
    this.edges.push(next);
    this.cut = after;
  }

  /** Metres along the path where it leaves edge number i for the next. */
  leaves(i: number): number {
    return this.bends[i]?.at.s ?? -Infinity;
  }

  /** Forgets the way after edge number i, for another one there (`extend` at once); the new bend begins after s. */
  back(i: number, s: number): void {
    const b = this.bends[i]!;
    this.points.length = Math.max(1, this.points.indexOf(b.at) + (b.made ? 0 : 1));
    for (const gone of this.bends.splice(i)) {
      this.edges.pop();
      this.passed.pop();
      if (gone.crossing) this.crossings.pop();
    }
    // nor the heights of the ramp beyond s, up to where the bend before this one ends
    const keep = Math.max(s, b.at.s - (b.along - b.cut)) + 0.01;
    while (this.points.length > 1 && this.last.deck && this.points[this.points.length - 1]!.s > keep) this.points.pop();
    this.cut = Math.max(b.cut, b.along - (b.at.s - s));
  }

  /** To the end of the last edge, where the world ends. */
  finish(): void {
    this.push(this.last, this.last.len, this.last.speed);
    this.cut = this.last.len;
  }

  /** Forgets what lies more than `metres` behind s. */
  forget(s: number): void {
    let k = 0;
    while (k + 2 < this.points.length && this.points[k + 1]!.s < s) k++;
    if (k > 12) this.points.splice(0, k);
    while (this.crossings.length && this.crossings[0]!.out < s) this.crossings.shift();
    while (this.passed.length && this.passed[0]!.s < s) this.passed.shift();
    // only what lies behind: a bus knows its whole way from the beginning
    const on = this.passed.length ? this.edges.findIndex((e) => e.to === this.passed[0]!.node) : this.edges.length - 1;
    if (on > 0) {
      this.edges.splice(0, on);
      this.bends.splice(0, on);
    }
  }

  /** Index of the point before s, searched from `hint`. */
  index(s: number, hint = 0): number {
    let i = Math.min(hint, this.points.length - 2);
    while (i > 0 && this.points[i]!.s > s) i--;
    while (i + 2 < this.points.length && this.points[i + 1]!.s <= s) i++;
    return Math.max(0, i);
  }

  at(s: number, out: { x: number; z: number; y: number | null }): void {
    const i = this.index(s);
    const a = this.points[i]!;
    const b = this.points[i + 1] ?? a;
    const t = b === a ? 0 : Math.max(0, Math.min(1, (s - a.s) / (b.s - a.s)));
    out.x = a.x + (b.x - a.x) * t;
    out.z = a.z + (b.z - a.z) * t;
    out.y = a.y === null || b.y === null ? (t < 0.5 ? a.y : b.y) : a.y + (b.y - a.y) * t;
  }

  /** Height at s where `at` knows none: the ground there, but beside a deck of this path no lower than a ramp from it (the terrain already falls into the ditch before the lid begins). */
  onGround(s: number, ground: number | null): number | null {
    if (ground === null) return null;
    const { points } = this;
    let y = ground;
    const i = this.index(s);
    for (const step of [-1, 1]) {
      for (let k = step < 0 ? i : i + 1; k >= 0 && k < points.length; k += step) {
        const p = points[k]!;
        const d = Math.abs(p.s - s);
        if (d >= LID.reach) break;
        if (p.y !== null) y = Math.max(y, p.y - d * LID.slope);
      }
    }
    return y;
  }
}
