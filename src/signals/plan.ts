// The one plan of the traffic lights: which junctions have them, which of their arms go together, and
// what each arm shows at a given second. Built from the whole map, the same whatever is loaded; no
// three.js and no state in here. `phaseAt(arm, time)` is all that lamps, cars, bicycles and trams need.
import { Grid } from '../core/grid';
import type { RoadLine } from '../core/types';
import type { RoadGraph } from '../traffic/lanes';
import type { Lights } from '../traffic/sim';

/** What a lamp for vehicles shows, in the German order. */
export type Phase = 'red' | 'redAmber' | 'green' | 'amber';

/** Seconds. All red comes first, then red-amber for those whose turn is next. */
export const AMBER = 3;
export const ALL_RED = 1;
export const RED_AMBER = 1;
const BETWEEN = AMBER + ALL_RED + RED_AMBER;
/** Seconds of green by the most important road of a stage. */
const GREEN: Readonly<Record<string, number>> = { motorway: 40, trunk: 40, primary: 40, secondary: 35, tertiary: 30 };
const GREEN_SMALL = 25;
/** The turn of the people where only one road has lights. */
const PEOPLE = 14;
/** People's green ends so long before the green of the cars beside them, so that nobody is still on the road. */
const CLEARING = 5;

const RANK = ['living_street', 'residential', 'unclassified', 'tertiary', 'secondary', 'primary', 'trunk', 'motorway'];
const classOf = (r: RoadLine): string => r.class.replace(/_link$/, '');
/** Posts nearer to each other than this belong to one junction, and nodes this near to a post. */
const TOGETHER = 28;
export const NEAR = 22;
/** Two arms at a wider angle than 45° cross each other. */
export const CROSS = Math.SQRT1_2;
/** Metres before the edge of the crossing road where one stops, and before a post. */
const STOP_LINE = 2.5;
const BEFORE_POST = 1;
/** A post farther before the junction than this does not move the stop line. */
const FARTHEST = 35;
/** Sideways from the line of a post's road, metres: what lies farther is on another carriageway, or no approach of its. */
const BESIDE = 8;
const APPROACH = 5;
/** A crossing farther from every post than this has no lights. */
const AT_CROSSING = 18;

/** A mapped signal: a point on the middle line of its road. */
export interface SignalPost {
  id?: string;
  x: number;
  z: number;
  side?: string;
}

/** Those who have green together. */
export interface Stage {
  green: number;
  /** Second of the cycle at which its green begins. */
  from: number;
  /** No cars: only people on foot, who cross all roads. */
  people?: true;
}

export interface Junction {
  x: number;
  z: number;
  posts: SignalPost[];
  arms: Arm[];
  stages: Stage[];
  cycle: number;
  /** Seconds it is ahead of the clock, from its place on the map. */
  shift: number;
}

/** A road that leads to a junction. */
export interface Arm {
  junction: Junction;
  stage: number;
  /** Direction of travel towards the junction. */
  ux: number;
  uz: number;
  /** Node of the road graph it leads to, and metres before it where the cars stop. */
  node: number;
  line: number;
  road: RoadLine;
}
/** Enough to ask for a phase. */
export type ArmAt = Pick<Arm, 'junction' | 'stage'>;

/** Seconds since the green of this arm began, 0 to the length of the cycle. */
function since({ junction: j, stage }: ArmAt, time: number): number {
  return (((time + j.shift - j.stages[stage]!.from) % j.cycle) + j.cycle) % j.cycle;
}

/** What the lamps for vehicles of this arm show. */
export function phaseAt(arm: ArmAt, time: number): Phase {
  const t = since(arm, time);
  const s = arm.junction.stages[arm.stage]!;
  if (s.people) return t < s.green - CLEARING ? 'green' : 'red';
  if (t < s.green) return 'green';
  if (t < s.green + AMBER) return 'amber';
  return t >= arm.junction.cycle - RED_AMBER ? 'redAmber' : 'red';
}

/** May people cross the road of this arm? In the first part of the next stage's green. */
export function walkAt(arm: ArmAt, time: number): boolean {
  const { stages } = arm.junction;
  const next = (arm.stage + 1) % stages.length;
  return next !== arm.stage && since({ junction: arm.junction, stage: next }, time) < stages[next]!.green - CLEARING;
}

/** Posts that belong together, by the first of each group. */
export function clusters<T extends { x: number; z: number }>(posts: readonly T[]): T[][] {
  const groups: T[][] = [];
  for (const left = [...posts]; left.length; ) {
    const group = [left.shift()!];
    for (const p of group) for (let i = left.length - 1; i >= 0; i--) if (Math.hypot(left[i]!.x - p.x, left[i]!.z - p.z) < TOGETHER) group.push(...left.splice(i, 1));
    groups.push(group);
  }
  return groups;
}

type Segment = RoadGraph['segments'][number];
const passable = (s: Segment, back: boolean): boolean => (s.cost['car']?.[back ? 1 : 0] ?? Infinity) < 100;
const carRoad = (s: Segment): boolean => RANK.includes(classOf(s.road)) && s.len > 0.05 && (passable(s, false) || passable(s, true));

/** Direction of the traffic a post speaks to; null when the map does not say. */
function towards(p: SignalPost, segments: Grid<Segment>): { ux: number; uz: number; road: RoadLine } | null {
  let best: Segment | null = null;
  let least = 12;
  for (const s of segments.around(p.x, p.z, least)) {
    const t = Math.max(0, Math.min(1, ((p.x - s.ax) * (s.bx - s.ax) + (p.z - s.az) * (s.bz - s.az)) / (s.len * s.len)));
    const d = Math.hypot(s.ax + (s.bx - s.ax) * t - p.x, s.az + (s.bz - s.az) * t - p.z);
    if (d < least) [best, least] = [s, d];
  }
  if (!best) return null;
  const { road } = best;
  const k = road.onewayReversed ? -1 : road.oneway ? 1 : p.side === 'backward' ? -1 : p.side === 'forward' ? 1 : 0;
  return k ? { ux: (k * (best.bx - best.ax)) / best.len, uz: (k * (best.bz - best.az)) / best.len, road } : null;
}

/** Does the traffic past this post come to the point q within `far` metres? */
function leads(p: SignalPost, w: { ux: number; uz: number }, q: { x: number; z: number }, far: number, beside: number): boolean {
  const [dx, dz] = [q.x - p.x, q.z - p.z];
  const d = dx * w.ux + dz * w.uz;
  return d > -4 && d < far && Math.abs(dx * w.uz - dz * w.ux) < beside;
}

/** Nodes near these posts, each once. */
function nearAny(corners: Grid<number>, posts: readonly SignalPost[], r: number): number[] {
  return [...new Set(posts.flatMap((p) => corners.around(p.x, p.z, r)))];
}

export class SignalPlan implements Lights {
  readonly junctions: Junction[] = [];
  /** Seconds the lights have been running: the clock of all who ask through `at`. */
  now = 0;
  /** Junction of a node of the road graph, for all who come to it. */
  private of = new Map<number, Junction>();
  /** Arms by the node they lead to. */
  private to = new Map<number, Arm[]>();
  /** Every post with its junction. */
  private posts = new Grid<{ p: SignalPost; j: Junction }>(32);

  constructor(graph: RoadGraph, posts: readonly SignalPost[]) {
    const segments = new Grid<Segment>(32);
    const all = new Map<number, number>();
    for (const s of graph.segments) for (const n of [s.a, s.b]) all.set(n, (all.get(n) ?? 0) + 1);
    const at = new Map<number, Segment[]>();
    for (const s of graph.segments) {
      if (!carRoad(s)) continue;
      segments.add(s, Math.min(s.ax, s.bx), Math.min(s.az, s.bz), Math.max(s.ax, s.bx), Math.max(s.az, s.bz));
      for (const n of [s.a, s.b]) at.set(n, [...(at.get(n) ?? []), s]);
    }
    const corners = new Grid<number>(32);
    for (const n of at.keys()) corners.add(n, graph.nodes[n]!.x, graph.nodes[n]!.z);
    // in the order of their places, so that it does not matter in which order the map was read
    const groups = clusters([...posts].sort((a, b) => a.x - b.x || a.z - b.z));
    // a post far before a junction that has lights of its own is one of them
    const places = groups.map((posts) => {
      const ways = posts.map((p) => towards(p, segments));
      return { posts, ways, nodes: this.nodesOf(posts, ways, graph, at, corners) };
    });
    const full = places.filter((p) => p.nodes.size);
    for (const g of places) {
      const home = g.nodes.size ? undefined : full.find((f) => [...f.nodes].some((n) => g.posts.some((p, i) => g.ways[i] && leads(p, g.ways[i]!, graph.nodes[n]!, FARTHEST, APPROACH))));
      if (home) home.posts.push(...g.posts);
      else if (!g.nodes.size) this.add(g.posts, g.nodes, graph, segments, corners, at);
    }
    for (const g of full) this.add(g.posts, g.nodes, graph, segments, corners, at);
    for (const j of this.junctions) for (const p of j.posts) this.posts.add({ p, j }, p.x, p.z);
    // bicycles come along other ways too: every node where ways meet near a post
    graph.nodes.forEach((n, i) => {
      if (this.of.has(i) || (all.get(i) ?? 0) < 3) return;
      const j = this.posts.around(n.x, n.z, NEAR).find(({ p }) => Math.hypot(p.x - n.x, p.z - n.z) < NEAR)?.j;
      if (j) this.of.set(i, j);
    });
  }

  /** The junctions of cars that these posts stand at. */
  private nodesOf(posts: readonly SignalPost[], ways: readonly ReturnType<typeof towards>[], graph: RoadGraph, at: ReadonlyMap<number, readonly Segment[]>, corners: Grid<number>): Set<number> {
    const nodes = new Set<number>();
    for (const n of nearAny(corners, posts, NEAR)) {
      const q = graph.nodes[n]!;
      // a side street that a post has already behind it is none of its business
      if (at.get(n)!.length > 2 && posts.some((p, i) => Math.hypot(p.x - q.x, p.z - q.z) < NEAR && (!ways[i] || leads(p, ways[i]!, q, NEAR, BESIDE)))) nodes.add(n);
    }
    return nodes;
  }

  private add(posts: SignalPost[], nodes: Set<number>, graph: RoadGraph, segments: Grid<Segment>, corners: Grid<number>, at: ReadonlyMap<number, Segment[]>): void {
    const ways = posts.map((p) => towards(p, segments));
    const alone = !nodes.size;
    // lights on the open road, for people who cross
    if (alone) for (const n of nearAny(corners, posts, 1.5)) if (posts.some((p) => Math.hypot(p.x - graph.nodes[n]!.x, p.z - graph.nodes[n]!.z) < 1.5)) nodes.add(n);
    const [x, z] = [posts.reduce((a, p) => a + p.x, 0) / posts.length, posts.reduce((a, p) => a + p.z, 0) / posts.length];
    const j: Junction = { x, z, posts, arms: [], stages: [], cycle: 0, shift: 0 };

    for (const node of nodes) {
      const q = graph.nodes[node]!;
      const list = at.get(node)!;
      const half = Math.max(...list.map((s) => s.road.width)) / 2;
      for (const s of list) {
        const back = s.a === node;
        if ((!alone && nodes.has(back ? s.b : s.a)) || !passable(s, back)) continue;
        const k = back ? -1 : 1;
        const [ux, uz] = [(k * (s.bx - s.ax)) / s.len, (k * (s.bz - s.az)) / s.len];
        const own = posts.flatMap((p, i) => {
          const w = ways[i];
          const [dx, dz] = [q.x - p.x, q.z - p.z];
          const d = dx * ux + dz * uz;
          // before a bend of the same road
          if (w?.road === s.road && w.ux * ux + w.uz * uz > 0.5 && d > BESIDE && d < FARTHEST) return [Math.hypot(dx, dz)];
          return (!w || w.ux * ux + w.uz * uz > 0.8) && Math.abs(dx * uz - dz * ux) < APPROACH && d > -1.5 && d < FARTHEST ? [d] : [];
        });
        if (alone && !own.length) continue; // its lights are for the other direction
        j.arms.push({ junction: j, stage: 0, ux, uz, node, line: Math.max(alone ? 3 : half + STOP_LINE, ...own.map((d) => d + BEFORE_POST)), road: s.road });
      }
    }
    if (!j.arms.length) return;

    // The most important road opens a stage; those most in line with it join, as long as nobody crosses another.
    const weight = (a: Arm): number => RANK.indexOf(classOf(a.road)) * 100 + a.road.width;
    const inLine = (a: Arm, b: Arm): number => Math.abs(a.ux * b.ux + a.uz * b.uz);
    j.arms.sort((a, b) => weight(b) - weight(a) || a.ux - b.ux || a.uz - b.uz || a.node - b.node);
    const together: Arm[][] = [];
    for (let rest = [...j.arms]; rest.length; ) {
      const first = rest[0]!;
      const stage = [first];
      for (const a of rest.slice(1).sort((p, q) => inLine(q, first) - inLine(p, first))) if (stage.every((b) => inLine(a, b) >= CROSS)) stage.push(a);
      for (const a of stage) a.stage = together.length;
      together.push(stage);
      rest = rest.filter((a) => !stage.includes(a));
    }
    j.stages = together.map((l) => ({ green: GREEN[classOf(l[0]!.road)] ?? GREEN_SMALL, from: 0 }));
    if (j.stages.length === 1) j.stages.push({ green: PEOPLE, from: 0, people: true });
    for (const s of j.stages) {
      s.from = j.cycle;
      j.cycle += s.green + BETWEEN;
    }
    j.shift = (((Math.round(x) * 73856093) ^ (Math.round(z) * 19349663)) >>> 0) % j.cycle;
    this.junctions.push(j);
    for (const n of nodes) this.of.set(n, j);
    for (const a of j.arms) this.to.set(a.node, [...(this.to.get(a.node) ?? []), a]);
  }

  /** The arm by which one comes along (ux, uz) to a junction: its own, or at least its turn. */
  private pick(j: Junction, arms: readonly Arm[], ux: number, uz: number): ArmAt {
    const best = (l: readonly Arm[], of: (d: number) => number): Arm | undefined =>
      l.reduce<Arm | undefined>((m, a) => (m && of(m.ux * ux + m.uz * uz) >= of(a.ux * ux + a.uz * uz) ? m : a), undefined);
    const own = best(arms, (d) => d);
    if (own && own.ux * ux + own.uz * uz > 0.9) return own;
    const like = best(j.arms, Math.abs)!;
    if (Math.abs(like.ux * ux + like.uz * uz) >= CROSS) return like;
    // across a road that alone has lights: with the people
    const people = j.stages.findIndex((s) => s.people);
    return people < 0 ? like : { junction: j, stage: people };
  }

  /** The arm for somebody at this place who goes towards (ux, uz), for posts and trams; null where there are no lights within 30 m. */
  armAt(x: number, z: number, ux: number, uz: number): ArmAt | null {
    let near: Junction | null = null;
    let least = 30;
    for (const { p, j } of this.posts.around(x, z, least)) {
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < least) [near, least] = [j, d];
    }
    return near && this.pick(near, near.arms, ux, uz);
  }

  /** May somebody on foot who goes towards (dx, dz) cross the road here? null = no lights at this crossing. */
  walkAcross(x: number, z: number, dx: number, dz: number): boolean | null {
    let best: Arm | null = null;
    let least = AT_CROSSING;
    for (const { p, j } of this.posts.around(x, z, least)) {
      const d = Math.hypot(p.x - x, p.z - z);
      if (d >= least) continue;
      // the road he crosses lies across his way
      const over = j.arms.reduce<Arm | null>((m, a) => (m && Math.abs(m.uz * dx - m.ux * dz) >= Math.abs(a.uz * dx - a.ux * dz) ? m : a), null);
      if (over && Math.abs(over.uz * dx - over.ux * dz) >= CROSS) [best, least] = [over, d];
    }
    return best && walkAt(best, this.now);
  }

  // ---- for the simulation of the traffic. Its own time does not count: there is one clock.
  at(node: number, ux: number, uz: number): ReturnType<Lights['at']> {
    const j = this.of.get(node);
    if (!j) return null;
    const p = phaseAt(this.pick(j, this.to.get(node) ?? [], ux, uz), this.now);
    return { group: this.junctions.indexOf(j), light: p === 'green' ? 'green' : p === 'amber' ? 'yellow' : 'red' };
  }

  lineBefore(node: number, ux: number, uz: number): number | null {
    return this.to.get(node)?.find((a) => a.ux * ux + a.uz * uz > 0.99)?.line ?? null;
  }
}
