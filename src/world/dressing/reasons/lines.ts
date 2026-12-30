// What lies under a street, as far as one can see it from above: the sewer near the middle, the water main before one kerb.
// Covers, caps and mended trenches all ask here, so they agree along the whole street. The lines are a typical German
// layout, not surveyed. A street comes from the map in many pieces, cut at tiles and at every change of a tag; here they
// are joined into links that run from one junction to the next. A link depends on nothing beyond its two ends, so a tile
// planned alone gets the same ones. Pure.
import type { RoadLine } from '../../../core/types';
import { hash } from '../geometry';

export interface Arm {
  to: Node;
  road: RoadLine;
  ux: number;
  uz: number;
  l: number;
}
export interface Node {
  x: number;
  z: number;
  arms: Arm[];
}
export interface Link {
  name: string;
  /** 0 … 1 from the name: which side things lie on, and how old the street is. */
  seed: number;
  age: number;
  road: RoadLine;
  /** x, z and metres from the start, point by point. */
  points: { x: number; z: number; s: number }[];
  length: number;
  from: Node;
  to: Node;
  /** Metres of the sewer to the left (−) or right (+) of the middle; the water main lies on the other side. */
  sewer: number;
  /** Its arm at `from`, and its arm at `to`. */
  first: Arm;
  last: Arm;
}
export interface Spot {
  x: number;
  z: number;
  /** Direction of the street. */
  ux: number;
  uz: number;
}

const key = (x: number, z: number): string => `${Math.round(x * 5)},${Math.round(z * 5)}`;
const before = (a: { x: number; z: number }, b: { x: number; z: number }): number => a.x - b.x || a.z - b.z;

/** A number 0 … 1 for a name: the same whatever piece of the street asks. */
export function seedOf(name: string): number {
  let h = 2166136261;
  for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 16777619);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

export function network(roads: readonly RoadLine[]): Node[] {
  const nodes = new Map<string, Node>();
  const seen = new Set<string>();
  const nodeAt = (x: number, z: number): Node => {
    const k = key(x, z);
    let n = nodes.get(k);
    if (!n) nodes.set(k, (n = { x, z, arms: [] }));
    return n;
  };
  for (const road of roads) {
    for (let i = 0; i + 3 < road.line.length; i += 2) {
      const [a, b] = [nodeAt(road.line[i]!, road.line[i + 1]!), nodeAt(road.line[i + 2]!, road.line[i + 3]!)];
      const l = Math.hypot(b.x - a.x, b.z - a.z);
      const k = [key(a.x, a.z), key(b.x, b.z)].sort().join(' ');
      if (a === b || l < 0.05 || seen.has(k)) continue;
      seen.add(k);
      const [ux, uz] = [(b.x - a.x) / l, (b.z - a.z) / l];
      a.arms.push({ to: b, road, ux, uz, l });
      b.arms.push({ to: a, road, ux: -ux, uz: -uz, l });
    }
  }
  return [...nodes.values()].sort(before);
}

const nameOf = (r: RoadLine): string => r.name ?? r.id;
/** Where a link ends: a junction, a dead end, or another name. */
const ends = (n: Node): boolean => n.arms.length !== 2 || nameOf(n.arms[0]!.road) !== nameOf(n.arms[1]!.road);

export function linksOf(nodes: readonly Node[]): Link[] {
  const out: Link[] = [];
  const gone = new Set<Arm>();
  for (const from of nodes) {
    if (!ends(from)) continue;
    for (const first of [...from.arms].sort((a, b) => before(a.to, b.to))) {
      if (gone.has(first)) continue;
      const points = [{ x: from.x, z: from.z, s: 0 }];
      let arm = first;
      let at = from;
      let last = first;
      for (;;) {
        gone.add(arm);
        const back = arm.to.arms.find((a) => a.to === at && a.l === arm.l)!;
        gone.add(back);
        last = back;
        points.push({ x: arm.to.x, z: arm.to.z, s: points[points.length - 1]!.s + arm.l });
        at = arm.to;
        if (ends(at)) break;
        arm = at.arms.find((a) => a !== back)!;
      }
      const name = nameOf(first.road);
      const seed = seedOf(name);
      const end = points[points.length - 1]!;
      // the side is a compass direction taken from the name: pieces of one street agree on it, however the map draws them
      const [cx, cz] = [end.x - from.x || first.ux, end.z - from.z || first.uz];
      const side = -cz * Math.cos(seed * 40) + cx * Math.sin(seed * 40) >= 0 ? 1 : -1;
      out.push({ name, seed, age: hash(seed * 91, 3), road: first.road, points, length: end.s, from, to: at, sewer: side * (0.7 + 0.25 * hash(seed * 57, 1)), first, last });
    }
  }
  return out;
}

/** The place `s` metres along a link, `o` metres to the right of the middle. */
export function spotOn(link: Link, s: number, o = 0): Spot {
  const p = link.points;
  let i = 1;
  while (i + 1 < p.length && p[i]!.s < s) i++;
  const [a, b] = [p[i - 1]!, p[i]!];
  const l = b.s - a.s || 1;
  const [ux, uz] = [(b.x - a.x) / l, (b.z - a.z) / l];
  const t = Math.max(0, Math.min(l, s - a.s));
  return { x: a.x + ux * t - uz * o, z: a.z + uz * t + ux * o, ux, uz };
}

/** Bends of more than `least` radians within six metres: a sewer runs straight, so there is a shaft at each. */
export function bendsOf(link: Link, least = 0.35): number[] {
  const out: number[] = [];
  const p = link.points;
  for (let i = 1; i + 1 < p.length; i++) {
    const [a, b] = [spotOn(link, Math.max(0, p[i]!.s - 3)), spotOn(link, Math.min(link.length, p[i]!.s + 3.01))];
    const turn = Math.abs(Math.atan2(a.ux * b.uz - a.uz * b.ux, a.ux * b.ux + a.uz * b.uz));
    if (turn > least && (!out.length || p[i]!.s - out[out.length - 1]! > 8)) out.push(p[i]!.s);
  }
  return out;
}

/** Metres between two shafts at most. */
const REACH = 48;
/** Places of the shafts along a link: at its bends, and between fixed points in equal steps. */
export function shaftsOf(link: Link): { s: number; bend: boolean }[] {
  const fixed = [0, ...bendsOf(link), link.length];
  const out: { s: number; bend: boolean }[] = [];
  for (let i = 0; i + 1 < fixed.length; i++) {
    const [a, b] = [fixed[i]!, fixed[i + 1]!];
    if (i) out.push({ s: a, bend: true });
    const n = Math.max(1, Math.round((b - a) / REACH));
    for (let k = 1; k < n; k++) out.push({ s: a + ((b - a) * k) / n, bend: false });
  }
  return out;
}

/** Where the lines of the two streets that meet most squarely at a node cross, each `offset` metres beside its own middle. */
export function meeting(node: Node, offset: (a: Arm) => number): { x: number; z: number; a: Arm; b: Arm } | null {
  let best: { a: Arm; b: Arm; across: number } | null = null;
  const arms = [...node.arms].sort((a, b) => before(a.to, b.to));
  for (const a of arms) {
    for (const b of arms) {
      if (nameOf(a.road) >= nameOf(b.road)) continue;
      const across = Math.abs(a.ux * b.uz - a.uz * b.ux);
      if (across > (best?.across ?? 0.5) + 0.02) best = { a, b, across };
    }
  }
  if (!best) return null;
  const { a, b } = best;
  // p · na = oa and p · nb = ob, with n to the right of each arm
  const [oa, ob, d] = [offset(a), offset(b), a.ux * b.uz - a.uz * b.ux];
  return { x: node.x - (a.ux * ob - b.ux * oa) / d, z: node.z - (a.uz * ob - b.uz * oa) / d, a, b };
}
