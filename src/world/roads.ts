// The road network: a graph from all tiles' `roads`, nearest road, routes, and the car-only
// barriers along open railway tracks. Pure data, no three.js: tests/unit/roads.test.ts.
//
// Every corner of a road line is a graph node, keyed by its position. Positions are rounded to
// 0.1 m in the data and roads that meet share a corner, so this joins junctions as well as the
// pieces of a road that was cut at a tile border.
//
// Who may use what is in routing/profiles.ts, the way round houses off the roads in
// routing/obstacles.ts, and who asks for a route and when in routing/navigation.ts.
import { atOnce, type Steps } from './tiles/pace';
import type { Bounds, BoxCollision, GroundAt, Movement, RailLine, RoadApi, RoadLine, RoadPoint, RoadUse, RoutePart, RoutePoint, RouteResult, TileData } from '../core/types';
import { grow, measure, noBounds, pushTo } from './lines';
import { Obstacles, SOLID, TRACK, type Flood } from './routing/obstacles';
import { ON_ROADS, PROFILES, costs, movementOf } from './routing/profiles';

const CELL = 25;
const SPOT_SPACING = 3;
/** Metres of road that one metre across country is worth when a route picks its first and last road. */
const OFF_ROAD = 3;
const BLOCKED = 12;
/** A start or goal looks for roads this far away; for the next distance only if there is none, or none that belongs to the main network. */
const START_REACH = [120, 400, 1600, 20000];
/** The way round a house or a wall is looked for within this many metres. */
const FLOOD = 70;
/** A metre walked after getting out counts as this many driven. */
const WALK_REST = 5;
/** A bridge above or a street below this far from the feet is another level. */
const LEVEL = 2.5;
/** On foot a goal this near, with nothing in between, is walked to straight, not round by the pavement. */
const SHORT_CUT = 60;
/** A floor this much above the ground is one of its own, less is the paving. */
const STEP_UP = 0.6;
const DECK_STEP = 4;
/** No deck rises this many metres between two samples. */
const LEAP = 5;
/** Metres along the edge of the world that nobody can use. */
const EDGE = 2.2;

/** The one of these heights that is nearest to `y`. */
const closest = (heights: readonly number[], y: number): number => heights.reduce((a, b) => (Math.abs(b - y) < Math.abs(a - y) ? b : a));

/**
 * The deck of a bridge at every sample: the topmost floor. Where that leaps up and back down within the stretch it is the
 * flat top of a pylon or another bridge crossing above, and the floor nearest to the deck before it counts.
 */
function topOf(own: readonly Sample[]): (number | null)[] {
  const deck = own.map((s) => (s.over.length ? Math.max(...s.over) : null));
  const at = (k: number): number => deck[k] ?? own[k]!.ground ?? NaN;
  for (let k = 1; k < own.length - 1; k++) {
    if (!(at(k) - at(k - 1) > LEAP)) continue;
    let end = k;
    while (end < own.length && at(end) - at(k - 1) > LEAP) end++;
    if (end === own.length) break; // it does not come down again: the road may well be up there
    for (; k < end; k++) {
      const near = own[k]!.over.reduce((a, b) => (Math.abs(b - at(k - 1)) < Math.abs(a - at(k - 1)) ? b : a), Infinity);
      if (Math.abs(near - at(k - 1)) < LEAP) deck[k] = near;
    }
  }
  return deck;
}

/** A straight piece of a road. A city has hundreds of thousands: the corners stay in the line of the road, costs are shared between roads that are alike. */
class Segment {
  /** Heights of the bridge deck at even distances from a to b, if a bridge is really there. */
  deck: (number | null)[] | null = null;
  /** A wall stands across the road (a house or bridge pier without its passage): nobody gets through. */
  walled = false;
  /** Metres of room above the road, where something is over it. */
  clearance = Infinity;
  /** Metres of room between the posts that stand in the carriageway (bollards), where there are any. */
  gap = Infinity;
  /** Closed for a while, for an event (src/traffic/closure.ts): nobody but walkers. */
  closed = false;
  /**
   * `nth`: which straight piece of its road it is. `line`, `at`: where its two corners are; the line of the road itself, or for a
   * piece cut out of a stretch a short one of its own. `cost`: factor per kind of movement in the direction a → b and back;
   * Infinity = closed. `barred`: something stands across the road here (`blocked` in the map data): 1 = no cars, 2 = no bicycles either.
   */
  constructor(
    readonly road: RoadLine, readonly nth: number, private line: readonly number[], private at: number,
    readonly a: number, readonly b: number, readonly len: number, readonly cost: Readonly<Record<string, readonly [number, number]>>, readonly barred: 0 | 1 | 2,
  ) {}
  get ax(): number {
    return this.line[this.at]!;
  }
  get az(): number {
    return this.line[this.at + 1]!;
  }
  get bx(): number {
    return this.line[this.at + 2]!;
  }
  get bz(): number {
    return this.line[this.at + 3]!;
  }
}

/** Lists of numbers by key, packed into one array: `list[from[k]] … list[from[k + 1] - 1]`. In the order of `keys`. */
function pack(keys: readonly number[], items: readonly number[], n: number): { from: Int32Array; list: Int32Array } {
  const from = new Int32Array(n + 1);
  for (const k of keys) from[k + 1]!++;
  for (let k = 0; k < n; k++) from[k + 1]! += from[k]!;
  const next = from.slice();
  const list = new Int32Array(items.length);
  for (let i = 0; i < items.length; i++) list[next[keys[i]!]!++] = items[i]!;
  return { from, list };
}

/** What the solid shapes say about a stretch of road: number of the road in its tile, `nth`, walled, clearance (null = open sky), deck. */
export type RoadFact = [road: number, nth: number, walled: 0 | 1, clearance: number | null, deck: (number | null)[] | null];

export const isCarRoad = (r: RoadLine): boolean => costs(r, 'car')[0] < Infinity;

/** Cost factor of a stretch in one direction, as it stands in the world: closed by walls and low bridges too. */
const factor = (s: Segment, m: Movement, dir: 0 | 1): number => (tooTight(s, m) ? Infinity : s.cost[m]![dir]);
const tooTight = (s: Segment, m: Movement): boolean => s.walled || barred(s, m) || (PROFILES[m].height ?? 0) > s.clearance || (PROFILES[m].room ?? 0) > s.gap;
/** Something stands across this stretch (`blocked` of the road): cars never pass, bicycles pass bollards and cycle barriers, walkers pass everything. */
const barred = (s: Segment, m: Movement): boolean => (s.closed && m !== 'walk') || s.barred > 0 && (m === 'car' || m === 'heavy' || (s.barred > 1 && m === 'bicycle'));
const NARROW: ReadonlySet<string> = new Set(['bollard', 'cycle_barrier']);

/** Metres of road to either side of a blocked point that nobody is put on or led over. */
const BESIDE_BAR = 2;
/** An open rest of a stretch shorter than this beside a closed span is closed with it: nothing stands on it. */
const SHORT_REST = 3;

/**
 * What a road's blocked points close, in metres along its line: from the first to the last of them and a little to either
 * side. One point closes the passage at that place only; two close what lies between them as well (the yard between two
 * gates, the faulty ramp between its two barriers). The road before and behind stays a road a car is set on and led along.
 */
function barredSpan(road: RoadLine): { from: number; to: number; level: 1 | 2 } | null {
  if (!road.blocked?.length) return null;
  const l = road.line;
  let [from, to] = [Infinity, -Infinity];
  for (const p of road.blocked) {
    let [best, at, done] = [Infinity, 0, 0];
    for (let i = 0; i + 3 < l.length; i += 2) {
      const [ax, az, dx, dz] = [l[i]!, l[i + 1]!, l[i + 2]! - l[i]!, l[i + 3]! - l[i + 1]!];
      const len = Math.hypot(dx, dz);
      const t = Math.max(0, Math.min(1, ((p.x - ax) * dx + (p.z - az) * dz) / (len * len || 1)));
      const d = Math.hypot(ax + dx * t - p.x, az + dz * t - p.z);
      if (d < best) [best, at] = [d, done + t * len];
      done += len;
    }
    if (best > 2) continue; // not on this line
    from = Math.min(from, at);
    to = Math.max(to, at);
  }
  return from === Infinity ? null : { from: from - BESIDE_BAR, to: to + BESIDE_BAR, level: road.blocked.every((p) => NARROW.has(p.by)) ? 1 : 2 };
}

/** Where a stretch of `len` metres that begins `done` metres along its road is cut by the closed span: places from 0 to 1. */
function cutsAt(bar: { from: number; to: number }, done: number, len: number): number[] {
  const cuts = [0];
  const [a, b] = [bar.from - done, bar.to - done];
  if (a >= SHORT_REST && a < len - 0.15) cuts.push(a / len); // an open piece before the span
  if (b > Math.max(0.15, a + 0.15) && b <= len - SHORT_REST) cuts.push(b / len); // an open piece behind it
  cuts.push(1);
  return cuts;
}

/** What stands beside the roads: a grid, with what the road network adds from the solid shapes, or only a test whether the straight line a–b crosses something a player cannot walk or drive through. */
export type Blocked = { obstacles: Obstacles } | (((ax: number, az: number, bx: number, bz: number) => boolean) & { obstacles?: undefined });

/**
 * Mapped ways nobody is led into. Not built: the round wheelchair ramp of the station underpass (its pit walls stand there).
 * Closed in the bake of the city's first ring: the lower end of the Himmelgeister Landstraße slip road (a step of 0.44 m at
 * (-4701,-3252), concrete barriers at (-4716,-3224)) — out again when the ring is baked with that slip road levelled.
 */
const NOT_BUILT: ReadonlySet<string> = new Set(['w1225597930', 'w302301905', 'w255612669']);

export class RoadNetwork implements RoadApi {
  readonly segments: Segment[] = [];
  readonly nodes: { x: number; z: number }[] = [];
  /** By node: twice the number of the segment, plus 1 when it leads away from here in its own direction. */
  private edges: ReturnType<typeof pack>;
  /** Number of every square with roads in it, and the segments by that number. */
  private cells = new Map<number, number>();
  private grid: ReturnType<typeof pack>;
  private parts = new Map<string, [from: number, to: number]>();
  private stamp = new Int32Array(0);
  private query = 0;
  private groundAt: GroundAt = () => null;
  /** Per kind of movement: which connected piece of the network a node belongs to. Worked out when first needed. */
  /** Per node: it lies behind the invisible wall at the end of the world, no way leads on over it. */
  private rim: boolean[] = [];
  private beyond: (x: number, z: number) => boolean = () => false;
  private pieces = new Map<Movement, Int32Array>();
  private paces = new Map<Movement, number>();
  /** What searches write on, as long as the list of nodes: cleared and used again. */
  private sheets: Sheet[] = [];
  private inUse: Sheet[] = [];
  private mainPiece = new Map<Movement, number>();

  constructor(
    roads: Iterable<RoadLine>,
    private blocked: Blocked = () => false,
  ) {
    const byPosition = new Map<number, number>();
    const node = (x: number, z: number): number => {
      const key = Math.round(x * 10) * 2 ** 26 + Math.round(z * 10);
      let i = byPosition.get(key);
      if (i === undefined) byPosition.set(key, (i = this.nodes.push({ x, z }) - 1));
      return i;
    };
    const alike = new Map<string, Segment['cost']>();
    const [ends, ways, squares, inside]: number[][] = [[], [], [], []];
    for (const road of roads) {
      if (NOT_BUILT.has(road.id)) continue;
      const own = ON_ROADS.map((m) => costs(road, m));
      const key = own.join(' ');
      let cost = alike.get(key);
      if (!cost) alike.set(key, (cost = Object.fromEntries(ON_ROADS.map((m, i) => [m, own[i]!]))));
      const l = road.line;
      const bar = barredSpan(road);
      let done = 0;
      for (let i = 0; i + 3 < l.length; i += 2) {
        const [x0, z0, x1, z1] = [l[i]!, l[i + 1]!, l[i + 2]!, l[i + 3]!];
        const whole = Math.hypot(x1 - x0, z1 - z0);
        // a stretch between two corners is one piece, or up to three where a closed span begins or ends on it
        const cuts = bar && whole > 0 ? cutsAt(bar, done, whole) : [0, 1];
        for (let k = 0; k + 1 < cuts.length; k++) {
          const [t0, t1] = [cuts[k]!, cuts[k + 1]!];
          const [ax, az, bx, bz] = [t0 ? x0 + (x1 - x0) * t0 : x0, t0 ? z0 + (z1 - z0) * t0 : z0, t1 < 1 ? x0 + (x1 - x0) * t1 : x1, t1 < 1 ? z0 + (z1 - z0) * t1 : z1];
          const a = node(ax, az);
          const b = node(bx, bz);
          if (a === b) continue;
          const middle = done + ((t0 + t1) / 2) * whole;
          // `nth` of a cut piece is a quarter step on, so what is known about a stretch (road facts) stays one entry per piece
          const own = t0 > 0 || t1 < 1;
          const seg = new Segment(road, i / 2 + k / 4, own ? [ax, az, bx, bz] : l, own ? 0 : i, a, b, (t1 - t0) * whole, cost, bar && middle >= bar.from && middle <= bar.to ? bar.level : 0);
          const n = this.segments.push(seg) - 1;
          ends.push(a, b);
          ways.push(n * 2 + 1, n * 2);
          this.index(seg, (square) => {
            squares.push(square);
            inside.push(n);
          });
        }
        done += whole;
      }
    }
    this.edges = pack(ends, ways, this.nodes.length);
    this.grid = pack(squares, inside, this.cells.size);
    this.stamp = new Int32Array(this.segments.length);
  }

  /** Which pieces belong to which tile; the tiles in the order in which their roads were given. */
  divide(tiles: Iterable<{ id: string; roads: readonly RoadLine[] }>): void {
    let k = 0;
    for (const { id, roads } of tiles) {
      const own = new Set(roads);
      const from = k;
      while (k < this.segments.length && own.has(this.segments[k]!.road)) k++;
      this.parts.set(id, [from, k]);
    }
  }

  segmentsOf(tile: string): Segment[] {
    return this.segments.slice(...(this.parts.get(tile) ?? [0, 0]));
  }

  /**
   * Compares the roads with the solid buildings and bridges: finds the height of decks and ramps,
   * the room under them, and roads with a wall standing across them, which routes then avoid.
   */
  readStructures(solids: Iterable<{ vertices: Float32Array; indices: Uint32Array }>, groundAt: GroundAt): void {
    this.groundAt = groundAt;
    this.forget();
    const samples: Sample[][] = [];
    const buckets = new Map<number, Sample[]>();
    for (const seg of this.segments) {
      const n = Math.max(1, Math.ceil(seg.len / DECK_STEP));
      const own: Sample[] = [];
      for (let k = 0; k <= n; k++) {
        const x = seg.ax + ((seg.bx - seg.ax) * k) / n;
        const z = seg.az + ((seg.bz - seg.az) * k) / n;
        const s = { x, z, ground: groundAt(x, z), over: [] };
        own.push(s);
        pushTo(buckets, cellKey(Math.floor(x / CELL), Math.floor(z / CELL)), s);
      }
      samples.push(own);
    }
    const list = [...solids];
    const each = (visit: (p: number[]) => void): void => {
      const p = new Array<number>(9);
      for (const { vertices, indices } of list) {
        for (let i = 0; i < indices.length; i += 3) {
          for (let c = 0; c < 9; c++) p[c] = vertices[indices[i + Math.floor(c / 3)]! * 3 + (c % 3)]!;
          visit(p);
        }
      }
    };
    each((p) => {
      const area = (p[3]! - p[0]!) * (p[8]! - p[2]!) - (p[5]! - p[2]!) * (p[6]! - p[0]!);
      if (Math.abs(area) < 0.01) return; // a wall
      const x0 = Math.min(p[0]!, p[3]!, p[6]!);
      const x1 = Math.max(p[0]!, p[3]!, p[6]!);
      const z0 = Math.min(p[2]!, p[5]!, p[8]!);
      const z1 = Math.max(p[2]!, p[5]!, p[8]!);
      for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++) for (let cz = Math.floor(z0 / CELL); cz <= Math.floor(z1 / CELL); cz++) for (const s of buckets.get(cellKey(cx, cz)) ?? []) {
        if (s.x < x0 || s.x > x1 || s.z < z0 || s.z > z1) continue;
        const u = ((s.x - p[0]!) * (p[8]! - p[2]!) - (s.z - p[2]!) * (p[6]! - p[0]!)) / area;
        const v = ((p[3]! - p[0]!) * (s.z - p[2]!) - (p[5]! - p[2]!) * (s.x - p[0]!)) / area;
        if (u < 0 || v < 0 || u + v > 1) continue;
        const y = p[1]! + u * (p[4]! - p[1]!) + v * (p[7]! - p[1]!);
        if (s.ground !== null && y > s.ground + 0.02) s.over.push(y);
      }
    });
    this.findLevels(samples);

    // cut every wall 1 m above the road: a line on the map that must not cross the centre line
    each((p) => {
      const lo = Math.min(p[1]!, p[4]!, p[7]!);
      const hi = Math.max(p[1]!, p[4]!, p[7]!);
      const mx = (p[0]! + p[3]! + p[6]!) / 3;
      const mz = (p[2]! + p[5]! + p[8]!) / 3;
      const land = this.blocked.obstacles && groundAt(mx, mz);
      if (land !== null && land !== undefined) {
        // from the shins to the head
        for (const h of [0.6, 1.1, 1.6]) {
          const wall = lo < land + h && hi > land + h ? sliceAt(p, land + h) : [];
          if (wall.length === 4) this.blocked.obstacles!.line(wall[0]!, wall[1]!, wall[2]!, wall[3]!);
        }
      }
      const half = Math.max(Math.abs(p[0]! - mx), Math.abs(p[3]! - mx), Math.abs(p[6]! - mx), Math.abs(p[2]! - mz), Math.abs(p[5]! - mz), Math.abs(p[8]! - mz));
      this.around(mx, mz, () => half, (seg) => {
        if (seg.walled) return;
        // where the wall is, seen along the road
        const t = along(seg, mx, mz);
        const road = deckAt(seg, t) ?? groundAt(seg.ax + (seg.bx - seg.ax) * t, seg.az + (seg.bz - seg.az) * t);
        if (road === null || lo > road + 1 || hi < road + 1) return;
        const cut = sliceAt(p, road + 1);
        if (cut.length === 4 && segmentsCross(seg.ax, seg.az, seg.bx, seg.bz, cut[0]!, cut[1]!, cut[2]!, cut[3]!)) seg.walled = true;
      });
    });
  }

  /** What `readStructures` found, by road, where it is not simply open ground; heights in whole centimetres. */
  facts(): Map<RoadLine, (RoadFact extends [number, ...infer R] ? R : never)[]> {
    const out = new Map<RoadLine, [number, 0 | 1, number | null, (number | null)[] | null][]>();
    const cm = (v: number): number => Math.round(v * 100) / 100;
    for (const s of this.segments) {
      if (!s.walled && !s.deck && s.clearance === Infinity) continue;
      pushTo(out, s.road, [s.nth, s.walled ? 1 : 0, s.clearance === Infinity ? null : cm(s.clearance), s.deck && s.deck.map((y) => y && cm(y))]);
    }
    return out;
  }

  /** The same from a file (far.ts) instead of `readStructures`. */
  applyFacts(facts: Iterable<[RoadLine, RoadFact]>, groundAt: GroundAt): void {
    this.groundAt = groundAt;
    this.forget();
    const of = new Map<RoadLine, Map<number, RoadFact>>();
    for (const [road, f] of facts) {
      const list = of.get(road);
      if (list) list.set(f[1], f);
      else of.set(road, new Map([[f[1], f]]));
    }
    for (const s of this.segments) {
      const f = of.get(s.road)?.get(s.nth);
      if (f) [s.walled, s.clearance, s.deck] = [f[2] === 1, f[3] ?? Infinity, f[4]];
    }
  }

  /**
   * Which of the floors above each other a road runs on. A bridge is on the topmost one. Any other
   * road follows the floor nearest to where it comes from: so the loop road crosses the hole of the
   * underpass on its slab, and the footway goes down into it.
   */
  private findLevels(samples: Sample[][]): void {
    const height = new Float64Array(this.nodes.length).fill(NaN);
    const open = new Set<number>();
    this.segments.forEach((seg, i) => {
      const own = samples[i]!;
      if (seg.road.bridge) {
        seg.deck = topOf(own);
        if (seg.deck.every((y) => y === null)) seg.deck = null;
        else [height[seg.a], height[seg.b]] = [seg.deck[0] ?? own[0]!.ground ?? NaN, seg.deck[own.length - 1] ?? own[own.length - 1]!.ground ?? NaN];
      } else if (own.some((s) => s.over.some((y) => y > s.ground! + STEP_UP))) open.add(i);
    });
    this.segments.forEach((seg, i) => {
      // open sky at an end: it is on the ground there
      const own = samples[i]!;
      for (const [node, s] of [[seg.a, own[0]!], [seg.b, own[own.length - 1]!]] as const) if (Number.isNaN(height[node]!) && !s.over.some((y) => y > s.ground! + STEP_UP)) height[node] = s.ground ?? NaN;
    });
    for (let again = true; again; ) {
      again = false;
      for (const i of open) {
        const seg = this.segments[i]!;
        const own = samples[i]!;
        const back = Number.isNaN(height[seg.a]!);
        let y = height[back ? seg.b : seg.a]!;
        if (Number.isNaN(y)) continue;
        open.delete(i);
        again = true;
        const deck = own.map((s) => s.ground);
        for (let q = 0; q < own.length; q++) {
          const k = back ? own.length - 1 - q : q;
          const floors = [...(own[k]!.ground === null ? [] : [own[k]!.ground]), ...own[k]!.over];
          if (floors.length) y = closest(floors, y);
          deck[k] = y;
        }
        const far = back ? seg.a : seg.b;
        if (Number.isNaN(height[far]!)) height[far] = y;
        if (deck.some((d, k) => d !== null && d > (own[k]!.ground ?? Infinity) + STEP_UP)) seg.deck = deck.map((d, k) => (d !== null && d > (own[k]!.ground ?? -Infinity) + 0.3 ? d : null));
      }
    }
    this.tunnelFloors(samples, height);
    this.segments.forEach((seg, i) => {
      samples[i]!.forEach((s, k) => {
        const road = seg.deck?.[k] ?? s.ground;
        if (road !== null) for (const y of s.over) if (y > road + 1.8) seg.clearance = Math.min(seg.clearance, y - road);
      });
    });
  }

  /**
   * The floors of the tunnels. A street may lie over them and a deeper tunnel under them, and both can meet them at a
   * junction of the map: so they are followed from their open ends, the way with the smallest jumps first, and slip
   * roads apart from the main ones, which may run on another level where the map joins them.
   * Under a roof the road then says its height, else whoever drives there is put on the lid.
   */
  private tunnelFloors(samples: Sample[][], height: Float64Array): void {
    const slip = (seg: Segment): 0 | 1 => (seg.road.class.endsWith('_link') ? 1 : 0);
    const at = new Map<number, number[]>();
    this.segments.forEach((seg, i) => {
      if (seg.road.tunnel) for (const n of [seg.a, seg.b]) at.set(n, [...(at.get(n) ?? []), i]);
    });
    /** By node, twice: as a main road gets there and as a slip road does. */
    const best = new Map<number, { y: number; jumps: number }>();
    for (const [n, list] of at) {
      const seg = this.segments[list[0]!]!;
      const own = samples[list[0]!]!;
      const { ground, over } = own[seg.a === n ? 0 : own.length - 1]!;
      const open = ground !== null && !over.some((y) => y > ground + 1.8);
      // no sky there: what the roads around say, should nothing better come along
      const from = open ? { y: ground, jumps: 0 } : { y: height[n]!, jumps: 5 };
      if (!Number.isNaN(from.y)) for (const kind of [0, 1]) best.set(2 * n + kind, from);
    }
    const walked = new Map<number, { deck: (number | null)[]; jumps: number }>();
    const todo = new Set(best.keys());
    while (todo.size) {
      const key = [...todo].reduce((a, b) => (best.get(b)!.jumps < best.get(a)!.jumps ? b : a));
      todo.delete(key);
      const n = key >> 1;
      for (const i of at.get(n)!) {
        const seg = this.segments[i]!;
        const own = samples[i]!;
        const back = seg.b === n;
        let { y, jumps } = best.get(key)!;
        if (slip(seg) !== (key & 1)) jumps += 0.5;
        const deck: (number | null)[] = own.map(() => null);
        for (let q = 0; q < own.length; q++) {
          const k = back ? own.length - 1 - q : q;
          const { ground, over } = own[k]!;
          if (ground === null) continue;
          const all = [ground, ...over];
          // a ceiling has the next floor right on it
          const next = closest(all.filter((f) => !all.some((o) => o > f + 0.15 && o < f + 1.8)), y);
          jumps += Math.max(0, Math.abs(next - y) - 1);
          y = deck[k] = next;
        }
        if (jumps < (walked.get(i)?.jumps ?? Infinity)) walked.set(i, { deck, jumps });
        const far = 2 * (back ? seg.a : seg.b) + slip(seg);
        if (jumps < (best.get(far)?.jumps ?? Infinity)) {
          best.set(far, { y, jumps });
          todo.add(far);
        }
      }
    }
    for (const [i, { deck }] of walked) {
      const own = samples[i]!;
      const covered = own.some((s, k) => deck[k]! > s.ground! + STEP_UP || s.over.some((y) => y > (deck[k] ?? Infinity) + 1.8));
      // the paving lies a few centimetres over the ground
      this.segments[i]!.deck = covered ? deck.map((h, k) => (h === null ? null : Math.max(h, ...own[k]!.over.filter((y) => y < h + 0.25)))) : null;
    }
  }

  /** What else stands in the way: hedges and benches beside the roads, posts on them, the end of the world. */
  addSolids(o: { boxes: Iterable<BoxCollision>; posts: Iterable<{ x: number; z: number; radius: number }>; bounds?: Bounds }): void {
    for (const b of o.boxes) this.blocked.obstacles?.box(b);
    const onRoad = new Map<Segment, { s: number; from: number; to: number }[]>();
    for (const p of o.posts) {
      this.around(p.x, p.z, () => 8, (seg) => {
        if (!seg.len || seg.deck) return;
        const [ux, uz] = [(seg.bx - seg.ax) / seg.len, (seg.bz - seg.az) / seg.len];
        const s = (p.x - seg.ax) * ux + (p.z - seg.az) * uz;
        const side = (p.z - seg.az) * ux - (p.x - seg.ax) * uz;
        if (s < -0.3 || s > seg.len + 0.3 || Math.abs(side) > seg.road.width / 2) return;
        pushTo(onRoad, seg, { s, from: side - p.radius, to: side + p.radius });
      });
    }
    for (const [seg, posts] of onRoad) {
      for (const at of posts) {
        // those beside it make a row
        const row = posts.filter((p) => Math.abs(p.s - at.s) < 2).sort((a, b) => a.from - b.from);
        let widest = 0;
        let edge = -seg.road.width / 2;
        for (const p of row) {
          widest = Math.max(widest, p.from - edge);
          edge = p.to;
        }
        seg.gap = Math.min(seg.gap, Math.max(widest, seg.road.width / 2 - edge));
      }
    }
    if (o.bounds) {
      // ways right at the end of the world lie behind its invisible wall
      const { x0, x1, z0, z1 } = o.bounds;
      const out = (this.beyond = (x: number, z: number): boolean => x < x0 + EDGE || x > x1 - EDGE || z < z0 + EDGE || z > z1 - EDGE);
      for (const seg of this.segments) if (out(seg.ax, seg.az) && out(seg.bx, seg.bz)) seg.walled = true;
      this.rim = this.nodes.map((n) => out(n.x, n.z));
    }
    this.forget();
  }

  /** Closes for a while every piece of road `test` is true for, for all but walkers; those closed before are open again. null = none. */
  setClosed(test: ((s: { road: RoadLine; ax: number; az: number; bx: number; bz: number }) => boolean) | null): void {
    let changed = false;
    for (const s of this.segments) {
      const to = test?.(s) ?? false;
      if (to !== s.closed) [s.closed, changed] = [to, true];
    }
    if (changed) this.forget();
  }

  /** What was worked out from the roads as they were. */
  private forget(): void {
    this.pieces.clear();
    this.paces.clear();
    this.sheets = [];
  }

  nearestRoad(x: number, z: number, o: { for: RoadUse; maxDistance?: number; set?: boolean }): RoadPoint | null {
    let best: Segment | null = null;
    let bestD = o.maxDistance ?? 100;
    this.around(x, z, () => bestD, (s) => {
      if (!(o.set ? settable : standable)(s, movementOf(o.for))) return;
      const d = distanceTo(s, x, z);
      if (d <= bestD) {
        bestD = d;
        best = s;
      }
    });
    return best && pointOn(best, along(best, x, z), bestD);
  }

  roadSpots(x: number, z: number, o: { for: RoadUse; maxDistance: number; set?: boolean }): RoadPoint[] {
    const out: RoadPoint[] = [];
    this.around(x, z, () => o.maxDistance, (s) => {
      if (!(o.set ? settable : standable)(s, movementOf(o.for))) return;
      const nearest = along(s, x, z);
      const add = (t: number): void => {
        const d = distanceAt(s, t, x, z);
        if (d <= o.maxDistance) out.push(pointOn(s, t, d));
      };
      add(nearest);
      const step = SPOT_SPACING / s.len;
      for (let t = nearest + step; t <= 1; t += step) add(t);
      for (let t = nearest - step; t >= 0; t -= step) add(t);
    });
    return out.sort((a, b) => a.distance - b.distance);
  }

  /** The bridge deck under this point: its middle there, height and direction; null where no bridge is. */
  deckPoint(x: number, z: number): (RoadPoint & { y: number }) | null {
    let best: (RoadPoint & { y: number }) | null = null;
    this.around(x, z, () => 15, (s) => {
      if (!s.deck || s.road.tunnel) return; // the floor of a tunnel lies under a street: a pick on the map means the street
      const t = along(s, x, z);
      const p = pointOn(s, t, distanceTo(s, x, z));
      const y = deckAt(s, t);
      if (y !== null && p.distance <= p.width / 2 + 1 && p.distance < (best?.distance ?? Infinity)) best = { ...p, y };
    });
    return best;
  }

  /** The road for cars whose carriageway is under the wheels at this height: on a bridge the bridge, in a tunnel the tunnel. */
  roadAt(x: number, y: number, z: number): RoadLine | null {
    let best: RoadLine | null = null;
    let bestD = 15;
    this.around(x, z, () => bestD, (s) => {
      const d = distanceTo(s, x, z);
      if (d > bestD || d > s.road.width / 2 + 4 || !isCarRoad(s.road)) return; // 4: the hard shoulder is not in the width
      const t = along(s, x, z);
      const floor = deckAt(s, t) ?? this.groundAt(s.ax + (s.bx - s.ax) * t, s.az + (s.bz - s.az) * t);
      if (floor !== null && Math.abs(floor - y) > LEVEL) return;
      bestD = d;
      best = s.road;
    });
    return best;
  }

  route(from: { x: number; z: number; y?: number }, to: { x: number; z: number }, o: { for: RoadUse }): RouteResult {
    try {
      return this.findRoute(from, to, o);
    } finally {
      for (const s of this.inUse) s.clear();
      this.sheets.push(...this.inUse.splice(0));
    }
  }

  private findRoute(from: { x: number; z: number; y?: number }, to: { x: number; z: number }, o: { for: RoadUse }): RouteResult {
    const m = movementOf(o.for);
    const here = { x: from.x, z: from.z };
    const goal = { x: to.x, z: to.z };
    const starts = PROFILES[m].straight ? [] : this.connections(from, m);
    if (!starts.length) return this.beeline(here, goal, m);
    const piece = this.piecesOf(m);

    // ---- where the way along the roads may end: at the goal, else where the rest is best walked
    const near = this.connections(goal, m);
    const reach = PROFILES[m].reach;
    let ends: End[] = near.filter((c) => m === 'walk' || (c.clear && c.d <= reach)).flatMap((c) => endsAt(c, m));
    const startPieces = new Set(starts.map((s) => piece[s.seg.a]!));
    let rest: Search | null = null;
    if (!ends.some((e) => startPieces.has(piece[e.node]!))) {
      ends = [];
      if (m !== 'walk') {
        // how far every junction is from the goal on foot
        let enough = Infinity;
        rest = this.search(this.connections(goal, 'walk').flatMap((c) => endsAt(c, 'walk')), 'walk', (i, c) => {
          if (enough === Infinity && startPieces.has(piece[i]!) && this.touches(i, m)) enough = c * 2 + 150;
          return c > enough;
        });
        for (let i = 0; i < this.nodes.length; i++) {
          if (rest.cost[i]! < Infinity && startPieces.has(piece[i]!) && this.touches(i, m)) ends.push({ node: i, cost: rest.cost[i]! * WALK_REST, at: null });
        }
      }
      if (!ends.length) {
        // no way on foot either: as near as the road goes
        rest = null;
        const home = piece[starts[0]!.seg.a]!;
        let best = -1;
        let bestD = Infinity;
        this.nodes.forEach((n, i) => {
          const d = piece[i] === home ? Math.hypot(n.x - goal.x, n.z - goal.z) : Infinity;
          if (d < bestD) [bestD, best] = [d, i];
        });
        ends = [{ node: best, cost: 0, at: null }];
      }
    }

    // ---- the network has separate pieces: take the one that fits start and goal together best
    const cheapest = new Map<number, number>();
    for (const e of ends) cheapest.set(piece[e.node]!, Math.min(cheapest.get(piece[e.node]!) ?? Infinity, e.cost));
    let home = -1;
    let least = Infinity;
    for (const s of starts) {
      const c = s.cost + (cheapest.get(piece[s.seg.a]!) ?? Infinity);
      if (c < least) [least, home] = [c, piece[s.seg.a]!];
    }
    const usable = starts.filter((s) => piece[s.seg.a] === home);
    // a vehicle gets onto the road beside it, not onto one farther off that saves a detour
    const nearest = Math.min(...usable.map((s) => s.cost));
    const from1 = m === 'walk' ? usable : usable.filter((s) => s.cost <= nearest * 1.5 + 30);
    ends = ends.filter((e) => piece[e.node] === home);

    // ---- the search
    const seeds = from1.flatMap((c) => endsAt(c, m, true));
    let bestCost = Infinity;
    let end: End | null = null;
    let direct: { s: Connection; e: Connection } | null = null;
    for (const s of from1) {
      for (const e of near) {
        // start and goal on the same stretch of road
        if (e.seg !== s.seg || !ends.some((x) => x.at === e)) continue;
        const c = s.cost + e.cost + Math.abs(e.t - s.t) * s.seg.len * factor(s.seg, m, e.t >= s.t ? 0 : 1);
        if (c < bestCost) [bestCost, direct] = [c, { s, e }];
      }
    }
    const byNode = new Map<number, End>();
    for (const e of ends) if (e.cost < (byNode.get(e.node)?.cost ?? Infinity)) byNode.set(e.node, e);
    // towards the goal first: what is left from a junction costs at least the straight line on the best road
    const pace = this.paceOf(m);
    let round = 0;
    for (const i of byNode.keys()) round = Math.max(round, Math.hypot(this.nodes[i]!.x - goal.x, this.nodes[i]!.z - goal.z));
    const left = (i: number): number => Math.max(0, Math.hypot(this.nodes[i]!.x - goal.x, this.nodes[i]!.z - goal.z) - round) * pace;
    const found = this.search(seeds, m, (i, c) => {
      const e = byNode.get(i);
      if (e && c + e.cost < bestCost) [bestCost, end, direct] = [c + e.cost, e, null];
      return c + left(i) >= bestCost;
    }, left);

    // ---- the way as points
    const line = new PartBuilder();
    let first: Connection;
    let last: End | null = end;
    if (direct) {
      const { s, e } = direct as { s: Connection; e: Connection };
      first = s;
      last = { node: -1, cost: 0, at: e };
      line.follow(s.seg, s.t, e.t);
    } else if (last) {
      const nodes = found.nodes((last as End).node);
      first = found.seed(nodes[0]!)!;
      line.follow(first.seg, first.t, nodes[0] === first.seg.a ? 0 : 1);
      for (const i of nodes.slice(1)) line.along(found.via[i]!, i);
      const at = (last as End).at;
      if (at) line.follow(at.seg, nodes[nodes.length - 1] === at.seg.a ? 0 : 1, at.t);
    } else return this.beeline(here, goal, m);
    if (line.points.length === 1) line.points.push({ ...line.points[0]! });
    const points = line.points;
    const stop = points[points.length - 1]!;

    const parts: RoutePart[] = [];
    const across = (pts: { x: number; z: number }[], profile: Movement): void => {
      const list = pts.map((p) => ({ x: p.x, z: p.z, y: null }));
      if (measure(list) > 0.05) parts.push({ profile, across: true, points: list, length: measure(list) });
    };
    if (first.clear) across(first.path(), m);
    parts.push({ profile: m, across: false, points, length: measure(points) });
    let endClear = false;
    const at = last!.at;
    if (at) {
      endClear = at.clear;
      if (at.clear && m === 'walk') across(at.path().reverse(), 'walk');
    } else if (rest) {
      const walked = new PartBuilder();
      const nodes = rest.nodes(last!.node).reverse();
      const seed = rest.seed(nodes[nodes.length - 1]!)!;
      walked.points.push({ ...stop });
      for (let k = 0; k + 1 < nodes.length; k++) walked.along(rest.via[nodes[k]!]!, nodes[k + 1]!);
      walked.follow(seed.seg, nodes[nodes.length - 1] === seed.seg.a ? 0 : 1, seed.t);
      if (walked.points.length > 1) parts.push({ profile: 'walk', across: false, points: walked.points, length: measure(walked.points) });
      endClear = seed.clear;
      if (seed.clear) across(seed.path().reverse(), 'walk');
    } else {
      endClear = !this.isBlocked(stop.x, stop.z, goal.x, goal.z, SOLID);
      if (endClear) across([stop, goal], 'walk');
    }
    const length = parts.reduce((n, p) => n + p.length, 0);
    const straight = Math.hypot(goal.x - here.x, goal.z - here.z);
    if (m === 'walk' && straight < SHORT_CUT && length > straight * 1.3 && !this.isBlocked(here.x, here.z, goal.x, goal.z, SOLID)) return this.beeline(here, goal, m);
    return {
      parts,
      points,
      length,
      startGap: Math.hypot(points[0]!.x - from.x, points[0]!.z - from.z),
      endGap: Math.hypot(stop.x - to.x, stop.z - to.z),
      startClear: first.clear,
      endClear,
    };
  }

  /** Straight to the goal: in the air, on the water, and where there are no roads at all. */
  private beeline(from: { x: number; z: number }, to: { x: number; z: number }, m: Movement): RouteResult {
    const points = [from, to].map((p) => ({ ...p, y: null }));
    const length = measure(points);
    const clear = m === 'fly' || m === 'boat' || !this.isBlocked(from.x, from.z, to.x, to.z, SOLID);
    return { parts: [{ profile: m, across: !PROFILES[m].straight, points, length }], points, length, startGap: 0, endGap: 0, startClear: clear, endClear: clear };
  }

  /** The least that a metre costs anywhere, for a kind of movement. */
  private paceOf(m: Movement): number {
    let pace = this.paces.get(m);
    if (pace === undefined) {
      pace = Infinity;
      for (const s of this.segments) pace = Math.min(pace, s.cost[m]![0], s.cost[m]![1]);
      // junctions are where several ends of roads meet, not to the last centimetre
      this.paces.set(m, (pace = pace < Infinity ? pace * 0.99 : 0));
    }
    return pace;
  }

  /**
   * Dijkstra from several places at once. `visit` sees every node in the order of its cost and ends the search with true.
   * `left` = what is left from a node at the least: then the order is that of the cost with it.
   */
  private search(seeds: End[], m: Movement, visit: (node: number, cost: number) => boolean = () => false, left: (node: number) => number = () => 0): Search {
    const sheet = this.sheets.pop() ?? new Sheet(this.nodes.length);
    this.inUse.push(sheet);
    const { cost, from, via, used } = sheet;
    const seedOf = new Map<number, Connection>();
    const heap = new Heap();
    for (const s of seeds) {
      if (s.cost >= cost[s.node]!) continue;
      if (cost[s.node] === Infinity) used.push(s.node);
      cost[s.node] = s.cost;
      seedOf.set(s.node, s.at!);
      heap.push(s.cost + left(s.node), s.node);
    }
    for (;;) {
      const i = heap.pop();
      if (i < 0) break;
      const c = cost[i]!;
      if (heap.lastCost > c + left(i)) continue;
      if (visit(i, c)) break;
      if (this.rim[i]) continue;
      for (let k = this.edges.from[i]!; k < this.edges.from[i + 1]!; k++) {
        const way = this.edges.list[k]!;
        const seg = this.segments[way >> 1]!;
        const forward = (way & 1) === 1;
        const j = forward ? seg.b : seg.a;
        const next = c + factor(seg, m, forward ? 0 : 1) * seg.len;
        if (next < cost[j]!) {
          if (cost[j] === Infinity) used.push(j);
          cost[j] = next;
          from[j] = i;
          via[j] = seg;
          heap.push(next + left(j), j);
        }
      }
    }
    return {
      cost,
      via,
      seed: (i) => seedOf.get(i),
      nodes: (i) => {
        const out: number[] = [];
        for (let k = i; k >= 0; k = from[k]!) out.unshift(k);
        return out;
      },
    };
  }

  /** Does a road for this kind of movement meet this node? */
  private touches(node: number, m: Movement): boolean {
    for (let k = this.edges.from[node]!; k < this.edges.from[node + 1]!; k++) if (standable(this.segments[this.edges.list[k]! >> 1]!, m)) return true;
    return false;
  }

  /** Which piece of the network every node is in, for a kind of movement. */
  private piecesOf(m: Movement): Int32Array {
    let piece = this.pieces.get(m);
    if (piece) return piece;
    piece = new Int32Array(this.nodes.length).fill(-1);
    for (let i = 0; i < piece.length; i++) {
      if (piece[i] !== -1) continue;
      const todo = [i];
      piece[i] = i;
      while (todo.length) {
        const n = todo.pop()!;
        if (this.rim[n]) continue;
        for (let k = this.edges.from[n]!; k < this.edges.from[n + 1]!; k++) {
          const way = this.edges.list[k]!;
          const seg = this.segments[way >> 1]!;
          const to = way & 1 ? seg.b : seg.a;
          if (piece[to] !== -1 || (factor(seg, m, 0) === Infinity && factor(seg, m, 1) === Infinity)) continue;
          piece[to] = i;
          todo.push(to);
        }
      }
    }
    this.pieces.set(m, piece);
    const size = new Map<number, number>();
    for (const i of piece) size.set(i, (size.get(i) ?? 0) + 1);
    this.mainPiece.set(m, [...size].reduce((a, b) => (b[1] > a[1] ? b : a), [-1, 0])[0]);
    return piece;
  }

  knows(x: number, z: number): boolean {
    return this.blocked.obstacles?.knows(x, z) ?? true;
  }

  private isBlocked(ax: number, az: number, bx: number, bz: number, bits: number): boolean {
    return this.blocked.obstacles ? this.blocked.obstacles.crosses(ax, az, bx, bz, bits) : this.blocked(ax, az, bx, bz);
  }

  /** The place on a road next to t that is not behind the invisible wall at the end of the world. */
  private inside(seg: Segment, t: number): number {
    const step = seg.len ? 0.5 / seg.len : 1;
    const out = (k: number): boolean => {
      const p = pointOn(seg, k, 0);
      return this.beyond(p.x, p.z);
    };
    if (!out(t)) return t;
    for (let d = step; d <= 1; d += step) for (const k of [t - d, t + d]) if (k >= 0 && k <= 1 && !out(k)) return k;
    return t;
  }

  /** Roads near a point that a route may begin or end on, the best first. The way there goes round houses and walls. */
  private connections(p: { x: number; z: number; y?: number }, m: Movement): Connection[] {
    const { x, z, y } = p;
    const bits = PROFILES[m].stoppedByTracks ? SOLID | TRACK : SOLID;
    const piece = this.piecesOf(m);
    for (const reach of START_REACH) {
      const perRoad = new Map<RoadLine, { seg: Segment; t: number; d: number }>();
      const raised: { seg: Segment; t: number; d: number }[] = [];
      let tube = false;
      this.around(x, z, () => Math.min(reach, this.extent(x, z)), (seg) => {
        if (tooTight(seg, m)) return;
        const t = this.inside(seg, along(seg, x, z));
        const q = pointOn(seg, t, 0);
        const d = Math.hypot(q.x - x, q.z - z);
        if (d > reach) return;
        // in a tunnel: on its carriageway and at its height
        if (y !== undefined && seg.road.tunnel && seg.deck && seg.cost[m]![0] < Infinity && d < seg.road.width / 2 + 2 && Math.abs((deckAt(seg, t) ?? Infinity) - y) < LEVEL) tube = true;
        if (y !== undefined && seg.deck && seg.cost[m]![0] < Infinity && d < 12 && Math.abs((deckAt(seg, t) ?? Infinity) - y) < LEVEL) raised.push({ seg, t, d });
        if (!standable(seg, m)) return;
        if (y !== undefined && d < 30) {
          const ground = this.groundAt(seg.ax + (seg.bx - seg.ax) * t, seg.az + (seg.bz - seg.az) * t);
          if (ground !== null && Math.abs(ground - y) > 2 * LEVEL) return;
        }
        const old = perRoad.get(seg.road);
        if (!old || d < old.d) perRoad.set(seg.road, { seg, t, d });
      });
      // on a bridge or in a tunnel: only along it
      const all = (raised.length && (tube || y! - (this.groundAt(x, z) ?? y!) > LEVEL) ? raised : [...perRoad.values()]).sort((a, b) => a.d - b.d);
      if (!all.length || (reach < 1600 && !raised.length && !all.some((c) => piece[c.seg.a] === this.mainPiece.get(m)))) continue;
      // those about as near as the nearest, and the nearest of every separate piece of the network
      const seen = new Set<number>();
      const list = all.filter(({ seg, d }, i) => {
        const fresh = !seen.has(piece[seg.a]!);
        seen.add(piece[seg.a]!);
        return fresh || (i < 12 && d < all[0]!.d * 3 + 60);
      });
      let flood: Flood | null = null;
      const out = list.map(({ seg, t, d }, i): Connection => {
        const q = pointOn(seg, t, 0);
        if (seg.deck || !this.isBlocked(x, z, q.x, q.z, bits)) return { seg, t, d, cost: d * OFF_ROAD, clear: true, path: () => [{ x, z }, q] };
        // the nearest road is behind something: look for the way round it
        if (i === 0) flood = this.blocked.obstacles?.flood(x, z, FLOOD, bits, list.map((c) => pointOn(c.seg, c.t, 0))) ?? null;
        const metres = flood?.metres(q.x, q.z) ?? Infinity;
        const clear = metres < Infinity;
        return { seg, t, d, cost: clear ? metres * OFF_ROAD : d * BLOCKED + 40, clear, path: () => (clear ? flood!.path(q.x, q.z) : [{ x, z }, q]) };
      });
      return out.sort((a, b) => a.cost - b.cost);
    }
    return [];
  }

  private box: Bounds | null = null;
  /** Metres to the farthest corner of the network: searching beyond it finds nothing. */
  private extent(x: number, z: number): number {
    if (!this.box) {
      this.box = noBounds();
      for (const n of this.nodes) grow(this.box, n.x, n.z);
    }
    const { x0, x1, z0, z1 } = this.box;
    return x0 > x1 ? 0 : Math.hypot(Math.max(Math.abs(x - x0), Math.abs(x - x1)), Math.max(Math.abs(z - z0), Math.abs(z - z1)));
  }

  private index(s: Segment, found: (square: number) => void): void {
    const half = CELL / 2;
    const reach = half * Math.SQRT2 + 0.01;
    for (let cx = Math.floor(Math.min(s.ax, s.bx) / CELL); cx <= Math.floor(Math.max(s.ax, s.bx) / CELL); cx++) {
      for (let cz = Math.floor(Math.min(s.az, s.bz) / CELL); cz <= Math.floor(Math.max(s.az, s.bz) / CELL); cz++) {
        if (distanceTo(s, cx * CELL + half, cz * CELL + half) > reach) continue;
        const key = cellKey(cx, cz);
        let square = this.cells.get(key);
        if (square === undefined) this.cells.set(key, (square = this.cells.size));
        found(square);
      }
    }
  }

  /** Visits segments in growing squares around x, z until everything within `limit()` was seen. */
  private around(x: number, z: number, limit: () => number, visit: (s: Segment) => void): void {
    const q = ++this.query;
    const cx = Math.floor(x / CELL);
    const cz = Math.floor(z / CELL);
    const edge = Math.min(x - cx * CELL, (cx + 1) * CELL - x, z - cz * CELL, (cz + 1) * CELL - z);
    const cell = (i: number, j: number): void => {
      const square = this.cells.get(cellKey(i, j));
      if (square === undefined) return;
      for (let n = this.grid.from[square]!; n < this.grid.from[square + 1]!; n++) {
        const k = this.grid.list[n]!;
        if (this.stamp[k] === q) continue;
        this.stamp[k] = q;
        visit(this.segments[k]!);
      }
    };
    cell(cx, cz);
    for (let r = 1; edge + (r - 1) * CELL <= limit(); r++) {
      for (let i = -r; i <= r; i++) {
        cell(cx + i, cz - r);
        cell(cx + i, cz + r);
      }
      for (let j = -r + 1; j < r; j++) {
        cell(cx - r, cz + j);
        cell(cx + r, cz + j);
      }
    }
  }
}

/** A place on the network where a route can begin or end. */
interface Connection {
  seg: Segment;
  t: number;
  d: number;
  /** What the way between the road and the start or goal counts. */
  cost: number;
  clear: boolean;
  /** The way over open ground from the start or goal to the road, both ends included. */
  path: () => { x: number; z: number }[];
}

/** Where a vehicle's part of a route may stop: at a connection, or at a junction from where one walks on. */
interface End {
  node: number;
  cost: number;
  at: Connection | null;
}

/** The two ends of a connection's road as places to come from, or with `leave` to go to, with what is left from there or costs up to there. */
function endsAt(c: Connection, m: Movement, leave = false): End[] {
  const out: End[] = [];
  const { seg, t } = c;
  const [fwd, back] = [factor(seg, m, 0), factor(seg, m, 1)];
  if (fwd < Infinity) out.push({ node: leave ? seg.b : seg.a, cost: c.cost + fwd * (leave ? 1 - t : t) * seg.len, at: c });
  if (back < Infinity) out.push({ node: leave ? seg.a : seg.b, cost: c.cost + back * (leave ? t : 1 - t) * seg.len, at: c });
  return out;
}

const cellKey = (cx: number, cz: number): number => (cx + 32768) * 65536 + (cz + 32768);

/**
 * Streets a vehicle is SET on when the caller asks with `set` (a jump on the map): not a driveway between two houses and
 * not narrower than the vehicle and a metre. A route may still begin, end and lead there.
 */
function settable(s: Segment, m: Movement): boolean {
  if (!standable(s, m)) return false;
  return (m !== 'car' && m !== 'heavy') || (s.road.service !== 'driveway' && s.road.width >= (PROFILES[m].room ?? 0) + 0.6);
}

/** Streets a player can be put on: at ground level, not closed or private, nothing standing across. */
function standable(s: Segment, m: Movement): boolean {
  const r = s.road;
  return s.cost[m]?.[0]! < Infinity && !r.bridge && !r.tunnel && r.access !== 'private' && !barred(s, m);
}

function along(s: Segment, x: number, z: number): number {
  const dx = s.bx - s.ax;
  const dz = s.bz - s.az;
  return Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / (s.len * s.len)));
}

/** Height of the bridge deck at a point along the stretch; null = on the ground. */
function deckAt(s: Segment, t: number): number | null {
  if (!s.deck) return null;
  const f = t * (s.deck.length - 1);
  // walked backwards, `t` may end a hair below 0
  const i = Math.max(0, Math.min(s.deck.length - 2, Math.floor(f)));
  const [a, b] = [s.deck[i]!, s.deck[i + 1]!];
  if (a === null || b === null) return a ?? b;
  return a + (b - a) * (f - i);
}

function distanceAt(s: Segment, t: number, x: number, z: number): number {
  return Math.hypot(s.ax + (s.bx - s.ax) * t - x, s.az + (s.bz - s.az) * t - z);
}

function distanceTo(s: Segment, x: number, z: number): number {
  return distanceAt(s, along(s, x, z), x, z);
}

function pointOn(s: Segment, t: number, distance: number): RoadPoint {
  const dx = s.bx - s.ax;
  const dz = s.bz - s.az;
  return { x: s.ax + dx * t, z: s.az + dz * t, heading: Math.atan2(-dx, -dz), class: s.road.class, name: s.road.name ?? null, width: s.road.width, distance };
}

/** The line where a triangle is cut at height y: [x, z, x, z], or empty. */
function sliceAt(p: readonly number[], y: number): number[] {
  const cut: number[] = [];
  for (const [i, j] of [[0, 3], [3, 6], [6, 0]] as const) {
    const [a, b] = [p[i + 1]! - y, p[j + 1]! - y];
    if (a > 0 === b > 0) continue;
    const f = a / (a - b);
    cut.push(p[i]! + (p[j]! - p[i]!) * f, p[i + 2]! + (p[j + 2]! - p[i + 2]!) * f);
  }
  return cut;
}

/** A spot on a road with the heights of all floors above the ground there. */
interface Sample {
  x: number;
  z: number;
  ground: number | null;
  over: number[];
}

interface Search {
  /** Cost per node, Infinity = not reached. */
  cost: Float64Array;
  /** The stretch over which a node was reached. */
  via: (Segment | null)[];
  /** The start a node was reached from first, for the first node of a way. */
  seed(node: number): Connection | undefined;
  /** The nodes from the start to this one. */
  nodes(node: number): number[];
}

/** Puts stretches of road together to a line of points, following bridge decks closely. */
class PartBuilder {
  readonly points: RoutePoint[] = [];

  /** From t0 to t1 along one stretch. */
  follow(seg: Segment, t0: number, t1: number): void {
    const n = seg.deck ? Math.max(1, Math.ceil((Math.abs(t1 - t0) * seg.len) / DECK_STEP)) : 1;
    for (let k = 0; k <= n; k++) {
      const t = t0 + ((t1 - t0) * k) / n;
      const p = { x: seg.ax + (seg.bx - seg.ax) * t, z: seg.az + (seg.bz - seg.az) * t, y: deckAt(seg, t) };
      const last = this.points[this.points.length - 1];
      if (!last || Math.hypot(last.x - p.x, last.z - p.z) >= 0.05) this.points.push(p);
    }
  }

  /** The whole stretch, towards the node. */
  along(seg: Segment, to: number): void {
    this.follow(seg, seg.b === to ? 0 : 1, seg.b === to ? 1 : 0);
  }
}

/** Smallest-first queue of (cost, node). */
/** Cost of every node, where one comes from and on which road. Only what was used is cleared: most ways are short. */
class Sheet {
  readonly cost: Float64Array;
  readonly from: Int32Array;
  readonly via: (Segment | null)[];
  readonly used: number[] = [];

  constructor(n: number) {
    this.cost = new Float64Array(n).fill(Infinity);
    this.from = new Int32Array(n).fill(-1);
    this.via = new Array<Segment | null>(n).fill(null);
  }

  clear(): void {
    for (const i of this.used) {
      this.cost[i] = Infinity;
      this.from[i] = -1;
      this.via[i] = null;
    }
    this.used.length = 0;
  }
}

class Heap {
  private items: { c: number; i: number }[] = [];
  lastCost = 0;

  push(c: number, i: number): void {
    const a = this.items;
    let k = a.push({ c, i }) - 1;
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (a[p]!.c <= c) break;
      a[k] = a[p]!;
      k = p;
    }
    a[k] = { c, i };
  }

  pop(): number {
    const a = this.items;
    const top = a[0];
    if (!top) return -1;
    const last = a.pop()!;
    if (a.length) {
      let k = 0;
      for (;;) {
        let j = 2 * k + 1;
        if (j >= a.length) break;
        if (j + 1 < a.length && a[j + 1]!.c < a[j]!.c) j++;
        if (a[j]!.c >= last.c) break;
        a[k] = a[j]!;
        k = j;
      }
      a[k] = last;
    }
    this.lastCost = top.c;
    return top.i;
  }
}

/** On the ground, not in the paving. */
const openAir = (r: RailLine): boolean => !r.embedded && !r.bridge && !r.tunnel;
/** The railway's running lines: no car gets onto them. Sidings are marked `service`. */
const mainLine = (r: RailLine): boolean => r.class === 'rail' && !r.service;

/** For `RoadNetwork`: the buildings, water and tracks of these tiles. */
export function makeBlocked(tiles: readonly TileData[]): { obstacles: Obstacles } {
  const obstacles = new Obstacles();
  for (const t of tiles) {
    for (const b of t.buildings) obstacles.area([b.ring]);
    for (const w of t.water) if (w.rings?.[0] && !w.tunnel) obstacles.area(w.rings);
    for (const r of t.rails ?? []) if (openAir(r) && mainLine(r)) obstacles.polyline(r.line, TRACK);
  }
  return { obstacles };
}

function segmentsCross(ax: number, az: number, bx: number, bz: number, cx: number, cz: number, dx: number, dz: number): boolean {
  const side = (px: number, pz: number, qx: number, qz: number, rx: number, rz: number): number => (qx - px) * (rz - pz) - (qz - pz) * (rx - px);
  return side(ax, az, bx, bz, cx, cz) > 0 !== side(ax, az, bx, bz, dx, dz) > 0 && side(cx, cz, dx, dz, ax, az) > 0 !== side(cx, cz, dx, dz, bx, bz) > 0;
}

const RAIL_HALF = 1.6; // half the width of the closed strip along a track …
const RAIL_HALF_MIN = 0.3; // … and how narrow it may get between two lanes
const ROAD_CLEAR = 0.5; // metres between the edge of a road and a barrier
const OVER_TUBE = 3; // … and between a barrier and the edge of a tunnel under it: its walls and the ditch they stand in
const BUS_CLEAR = 8; // metres from a bus line to the middle of a barrier: the nose of a 12 m bus swings that wide in a bend
const RAIL_STEP = 1;
const MAX_BOX = 25; // longest straight barrier piece, so that it follows the ground
const MIN_RUN = 4;
/** Level with its surroundings: within so many metres on both sides the ground differs by no more than `most` from the straight line across. */
const FLAT = { beside: [2, 3.5, 5], most: 0.3, slope: 0.12 };
/** Metres in which a mapped fence keeps a track closed where no road is near. */
const FENCED = 6;
const ROAD_NEAR = 25;

/** What the ground along a track is like; without it all of it is level and open. */
export interface TrackLand {
  groundAt: GroundAt;
  /** Mapped fences and walls: x, z in a row. */
  fences: Iterable<readonly number[]>;
}
type Across = { x: number; z: number; dx: number; dz: number };

/** Pieces of fence near a track: ax, az, bx, bz. */
function fencesBy(line: readonly number[], fences: Iterable<readonly number[]>): [number, number, number, number][] {
  const [xs, zs] = [line.filter((_, i) => i % 2 === 0), line.filter((_, i) => i % 2 === 1)];
  const [x0, x1, z0, z1] = [Math.min(...xs) - ROAD_NEAR, Math.max(...xs) + ROAD_NEAR, Math.min(...zs) - ROAD_NEAR, Math.max(...zs) + ROAD_NEAR];
  const out: [number, number, number, number][] = [];
  for (const f of fences) {
    for (let i = 0; i + 3 < f.length; i += 2) {
      const [ax, az, bx, bz] = [f[i]!, f[i + 1]!, f[i + 2]!, f[i + 3]!];
      if (Math.max(ax, bx) > x0 && Math.min(ax, bx) < x1 && Math.max(az, bz) > z0 && Math.min(az, bz) < z1) out.push([ax, az, bx, bz]);
    }
  }
  return out;
}

/**
 * Car-only barriers for open tracks: a closed loop around every stretch of track, left open
 * where a car road of the same level crosses or carries it. Beside a lane the loop gets narrower
 * so that the whole road stays free. Embedded tracks, bridges and tunnels get none, nor does a track
 * over a road tunnel: the ground is dug out there, and the barrier would stand on the tunnel's floor.
 * Of trams, light rail, disused tracks and sidings only what lies on a bank, in a cutting or behind a mapped fence is closed:
 * trams are drawn flush in the paving, and a barrier nobody sees on flat ground is a fault.
 * `busNear`: a bus line runs within so many metres (line-ways.ts); along or across a tram track it stays free too.
 */
export const railBarriers = (...a: Parameters<typeof railsInSteps>): [number, number][][] => atOnce(railsInSteps(...a));

export function* railsInSteps(rails: Iterable<RailLine>, roads: readonly RoadLine[], busNear?: (x: number, z: number, reach: number) => boolean, land?: TrackLand): Steps<[number, number][][]> {
  const streets = new Map<number, RoadNetwork>();
  /** Metres to the edge of the nearest car road, negative on the road. */
  const roadEdge = (x: number, z: number, layer: number): number => {
    let net = streets.get(layer);
    if (!net) {
      const level = roads.filter((r) => isCarRoad(r) && !r.tunnel && !r.bridge && (r.layer ?? 0) === layer).map((r) => ({ ...r, access: undefined }) as RoadLine);
      streets.set(layer, (net = new RoadNetwork(level)));
    }
    // the nearest centre line need not belong to the widest road, so look at all that could reach here
    return net.roadSpots(x, z, { for: 'car', maxDistance: 15 }).reduce((d, p) => Math.min(d, p.distance - p.width / 2), Infinity);
  };
  const tubes = new RoadNetwork(roads.filter((r) => r.tunnel && isCarRoad(r)).map((r) => ({ ...r, tunnel: undefined, access: undefined }) as RoadLine));
  const overTube = (x: number, z: number): boolean => tubes.roadSpots(x, z, { for: 'car', maxDistance: 15 }).some((p) => p.distance < p.width / 2 + RAIL_HALF + OVER_TUBE);
  const isLevel = (p: Across): boolean => {
    if (!land) return true;
    const at = (o: number): number => land.groundAt(p.x - p.dz * o, p.z + p.dx * o) ?? NaN;
    const middle = at(0);
    return FLAT.beside.every((o) => {
      const [l, r] = [at(-o), at(o)];
      if (Number.isNaN(l + r + middle)) return true; // beyond the edge of what is loaded
      return Math.abs((l + r) / 2 - middle) <= FLAT.most && Math.abs(l - r) <= 2 * o * FLAT.slope + FLAT.most;
    });
  };
  /** A fence between the track and the road beside it; far from any road, a fence close by. */
  const fenced = (p: Across, fences: readonly [number, number, number, number][]): boolean => {
    if (!fences.length) return false;
    if (!streets.has(0)) roadEdge(p.x, p.z, 0);
    const road = streets.get(0)!.nearestRoad(p.x, p.z, { for: 'car', maxDistance: ROAD_NEAR });
    const [a, b] = road ? [p, road] : [{ x: p.x - p.dz * FENCED, z: p.z + p.dx * FENCED }, { x: p.x + p.dz * FENCED, z: p.z - p.dx * FENCED }];
    return fences.some(([ax, az, bx, bz]) => segmentsCross(a.x, a.z, b.x, b.z, ax, az, bx, bz));
  };
  const loops: [number, number][][] = [];
  for (const rail of rails) {
    if (!openAir(rail)) continue;
    yield;
    const main = mainLine(rail);
    const beside = main ? [] : fencesBy(rail.line, land?.fences ?? []);
    let run: { x: number; z: number; dx: number; dz: number; half: number; corner: boolean }[] = [];
    let since = 0;
    const buses = busNear && /tram|light_rail/.test(rail.class) ? busNear : null;
    const flush = (): void => {
      if (run.length * RAIL_STEP > MIN_RUN) {
        run[run.length - 1]!.corner = true;
        const at = run.flatMap((p, i) => (p.corner ? [i] : []));
        const left: [number, number][] = [];
        const right: [number, number][] = [];
        at.forEach((i, k) => {
          // the straight pieces on both sides of this corner must clear the road all along
          const half = Math.min(...run.slice(at[k - 1] ?? i, (at[k + 1] ?? i) + 1).map((p) => p.half));
          const p = run[i]!;
          left.push([p.x + p.dz * half, p.z - p.dx * half]);
          right.push([p.x - p.dz * half, p.z + p.dx * half]);
        });
        loops.push([...left, ...right.reverse(), left[0]!]);
      }
      run = [];
    };
    let k = 0;
    for (const p of resample(rail.line, RAIL_STEP)) {
      if (++k % 40 === 0) yield;
      const half = Math.min(RAIL_HALF, roadEdge(p.x, p.z, rail.layer ?? 0) - ROAD_CLEAR);
      if (half < RAIL_HALF_MIN || (!main && isLevel(p) && !fenced(p, beside)) || overTube(p.x, p.z) || buses?.(p.x, p.z, BUS_CLEAR)) {
        flush();
        continue;
      }
      since += RAIL_STEP;
      const corner = run.length === 0 || p.corner || since >= MAX_BOX;
      if (corner) since = 0;
      run.push({ ...p, half, corner });
    }
    flush();
  }
  return loops;
}

/** Points along a line at most `step` apart, with the unit direction there. */
function resample(line: number[], step: number): { x: number; z: number; dx: number; dz: number; corner: boolean }[] {
  const out: { x: number; z: number; dx: number; dz: number; corner: boolean }[] = [];
  for (let i = 0; i + 3 < line.length; i += 2) {
    const [ax, az, bx, bz] = [line[i]!, line[i + 1]!, line[i + 2]!, line[i + 3]!];
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 0.01) continue;
    const n = Math.max(1, Math.ceil(len / step));
    const last = i + 5 >= line.length;
    for (let k = 0; k < n + (last ? 1 : 0); k++) out.push({ x: ax + ((bx - ax) * k) / n, z: az + ((bz - az) * k) / n, dx: (bx - ax) / len, dz: (bz - az) / len, corner: k === 0 || k === n });
  }
  return out;
}
