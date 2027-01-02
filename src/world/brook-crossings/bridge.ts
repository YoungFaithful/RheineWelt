// A small bridge as a part: put one wherever a brook, a ditch or a small canal passes under a path or a street. It is the bridge that
// stands at the crossings found by plan.ts, built by the same functions. The caller has the ground ready: the bed goes on below the way.
import type { BoxCollision } from '../../core/types';
import type { Triangles } from '../tiles/solids';
import type { V } from '../riverside/shape';
import { boxesOf, buildCrossing, Weathered } from './build';
import { type Crossing, fillCorners, lawnAt, LEAST, lineAt, open, placeOf, sideOf, type XZ } from './plan';

export interface SmallBridgeSpec {
  id?: string;
  /** Middle of the way over the middle of the water. */
  at: XZ;
  /** Direction of the way; any length. */
  along: XZ;
  /** Width of the way above, to the outer faces of the walls. */
  width: number;
  /** Clear width of the opening, metres along the way. Without it the two bank lines tell it, on each side of the way by itself. */
  span?: number;
  /** The foot of the left and of the right bank: lines of points that run on under the way. They may cross it at a slant. */
  banks?: readonly [readonly XZ[], readonly XZ[]];
  /** Level of the water and depth of the bed under it. */
  water: number;
  deep?: number;
  /** Height of the way, at one level or as a function of the place. */
  top: number | ((x: number, z: number) => number);
  /** Height of the ground beside the bridge, with the bed dug: the wing walls end on it. */
  groundAt(x: number, z: number): number | null;
  /** So far the slab and its railing go on beyond the opening. */
  beyond?: number;
  /** A wall on one side only, left or right of the way: a pipe under a dam comes out there. */
  only?: 'left' | 'right';
  /** No railing on the slab. */
  bare?: boolean;
  /** No way lies on it: no slab and no railing, the lawn runs over the head wall. */
  grass?: boolean;
}
export interface SmallBridge {
  crossing: Crossing;
  /** Frame, slab, wing walls, railing, dark passage, stones; for `looks(night).still`, in metres from `origin`. */
  walls: Weathered;
  origin: V;
  /** The way over the opening and the filled corners behind the wing walls: to draw with the material of the ground, and to stand on. */
  ground: Triangles;
  boxes: BoxCollision[];
}

/** Spans this part is made for, metres. A wider one wants piers or an arch. */
export const SPANS = [0.8, 6] as const;

/** Throws where no such bridge can stand: the opening is too wide or too low. */
export function smallBridge(b: SmallBridgeSpec): SmallBridge {
  const size = Math.hypot(...b.along);
  const u: XZ = [b.along[0] / size, b.along[1] / size];
  const n: XZ = [-u[1], u[0]];
  const half = b.width / 2;
  const on = ([x, z]: XZ): XZ => [(x - b.at[0]) * u[0] + (z - b.at[1]) * u[1], (x - b.at[0]) * n[0] + (z - b.at[1]) * n[1]];
  /** Where a bank line passes below an edge of the way, metres along. */
  const passes = (line: readonly XZ[], o: number): number => {
    const p = line.map(on);
    const found = p.slice(1).flatMap((q, i) => {
      const a = p[i]!;
      return (a[1] - o) * (q[1] - o) <= 0 && a[1] !== q[1] ? [a[0] + ((q[0] - a[0]) * (o - a[1])) / (q[1] - a[1])] : [];
    });
    if (!found.length) throw new Error(`small bridge ${b.id ?? ''}: a bank line does not pass under the way`);
    return found.sort((s, t) => Math.abs(s) - Math.abs(t))[0]!;
  };
  const openings = [-half, half].map((o): [number, number] => {
    if (!b.banks) return [-(b.span ?? 2) / 2, (b.span ?? 2) / 2];
    const [s, t] = b.banks.map((l) => passes(l, o)) as [number, number];
    const [middle, wide] = [(s + t) / 2, b.span ?? Math.abs(t - s)];
    return [middle - wide / 2, middle + wide / 2];
  });
  const beyond = b.beyond ?? 2.6;
  const from = Math.min(...openings.map((o) => o[0])) - beyond;
  const to = Math.max(...openings.map((o) => o[1])) + beyond;
  const a: XZ = [b.at[0] + u[0] * from, b.at[1] + u[1] * from];
  const c: Crossing = { id: b.id ?? 'small-bridge', a, u, n, long: to - from, railed: false, sides: [] as unknown as Crossing['sides'], ...(b.only && { blind: b.only === 'left' ? 1 : 0 }), ...(b.bare && { bare: true }), ...(b.grass && { grass: true }) };
  const at = (s: number, o: number): XZ => placeOf(c, s, o);
  const top = typeof b.top === 'number' ? () => b.top as number : b.top;
  const bed = b.water - (b.deep ?? 0.25);
  c.sides = openings.map(([l, r], i) => {
    if (r - l < SPANS[0] || r - l > SPANS[1]) throw new Error(`small bridge ${c.id}: an opening of ${(r - l).toFixed(1)} m is not for this part`);
    const o = i ? half : -half;
    return sideOf({ o, from: 0, to: to - from, open: [l - from, r - from], bed, deck: (s) => top(...at(b.grass ? Math.max(l - from - 0.4, Math.min(r - from + 0.4, s)) : s, o)), bank: (s, q) => b.groundAt(...at(s, q)) });
  }) as Crossing['sides'];
  for (const w of c.sides) if (Math.min(...w.top) - bed < LEAST) throw new Error(`small bridge ${c.id}: the way lies less than ${LEAST} m over the bed`);
  const [vertices, indices]: [number[], number[]] = [[], []];
  // the way, in strips of half a metre: level with the slab at both edges, as the way is between them
  const strips = Math.ceil(c.long / 0.5);
  const wide = Math.max(2, Math.ceil(b.width / 2));
  for (let i = 0; i <= strips; i++) for (let q = 0; q <= wide; q++) {
    const [s, o] = [(c.long * i) / strips, -half + (b.width * q) / wide];
    const [x, z] = at(s, o);
    const edge = q === 0 ? 0 : q === wide ? 1 : null;
    const between = c.blind === undefined ? (lineAt(c.sides[0], s) + lineAt(c.sides[1], s)) / 2 : -Infinity;
    vertices.push(x, edge === null ? Math.max(top(x, z), between) : edge === c.blind ? top(x, z) : b.grass ? lawnAt(c.sides[edge], s, top(x, z)) : lineAt(c.sides[edge], s), z);
  }
  for (let i = 0; i < strips; i++) for (let q = 0; q < wide; q++) {
    const k = i * (wide + 1) + q;
    indices.push(k, k + 1, k + wide + 1, k + 1, k + wide + 2, k + wide + 1);
  }
  const filled = (x: number, z: number): number => top(x, z);
  for (const w of open(c)) fillCorners(w, at, filled, b.groundAt, vertices, indices, b.grass);
  const origin: V = [b.at[0], 0, b.at[1]];
  const walls = new Weathered(origin);
  buildCrossing(walls, c, [b.water, b.water]);
  return { crossing: c, walls, origin, ground: { vertices: Float32Array.from(vertices), indices: Uint32Array.from(indices) }, boxes: boxesOf(c) };
}
