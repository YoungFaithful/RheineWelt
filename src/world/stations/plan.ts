// The platforms of the railway stations as the file has them (content/traffic/rails/stations.json of the region, made by
// tools/traffic/stations.py), and what of them is solid. Pure, no pictures in here.
import * as THREE from 'three';
import type { BoxCollision, PostCollision } from '../../core/types';
import data from '@region/content/traffic/rails/stations.json';
import { arrives, cutsFree, inCut, lifted, wallFoot } from './ways';

export type Kind = 'board' | 'clock' | 'case' | 'shelter' | 'bench' | 'bin' | 'lamp' | 'low';

/** Lengths in the frame of the platform: t metres along its axis, u metres to the right of it. */
export interface Platform {
  id: string;
  /** Numbers of the tracks beside it, as mapped: `1;2`. */
  tracks: string;
  /** Metres above the rail. */
  height: number;
  /** A strip for the blind is mapped. */
  tactile?: true;
  /** Where t = 0, u = 0 lies, and the direction of the axis. */
  x: number;
  z: number;
  dx: number;
  dz: number;
  /** Height above sea level every `step` metres along the axis. */
  step: number;
  y: number[];
  /** The surface between two of those places: outline and holes, t and u in turn. */
  pieces: number[][][];
  ring: number[];
  /** Stairs down to an underpass. */
  holes: number[][];
  /** Edges beside a track; side 1 = the track is on the right. */
  edges: { side: number; line: number[] }[];
  /** Kind, t, u, and what it looks at: 0 = along the axis, 90 = to the right. */
  items: [Kind, number, number, number][];
  /** Ways down at the ends: t, u, 1 = onward or −1 = back, width, length, height above sea level of the foot. */
  ramps: [number, number, number, number, number, number][];
}
export interface Station {
  name: string;
  x: number;
  z: number;
  platforms: Platform[];
}

export const STATIONS = (data as unknown as { stations: Station[] }).stations;

/** Metres of the wall round a flight of stairs above the platform. */
export const PARAPET = 1.05;
/** The sides of a platform go on into the ground so far below its top. */
const DOWN = 1.9;

export const lengthOf = (p: Platform): number => p.step * (p.y.length - 1);
export const headingOf = (p: Platform): number => Math.atan2(-p.dx, -p.dz);
export const worldOf = (p: Platform, t: number, u: number): { x: number; z: number } => ({ x: p.x + p.dx * t - p.dz * u, z: p.z + p.dz * t + p.dx * u });

/** Height of the surface at t. */
export function topAt(p: Platform, t: number): number {
  const k = Math.min(p.y.length - 1, Math.max(0, t / p.step));
  const i = Math.min(p.y.length - 2, Math.floor(k));
  return p.y[i]! + (p.y[i + 1]! - p.y[i]!) * (k - i);
}

/** t, height, u */
export type P3 = [number, number, number];
type Tri = [P3, P3, P3];

/** The surface as triangles that look up. */
export function surface(p: Platform): Tri[] {
  return p.pieces.flatMap((rings) => {
    const loops = rings.map((r) => Array.from({ length: r.length / 2 }, (_, i) => new THREE.Vector2(r[i * 2], r[i * 2 + 1])));
    const all = loops.flat();
    return THREE.ShapeUtils.triangulateShape(loops[0]!, loops.slice(1)).map((f): Tri => {
      const [a, b, c] = f.map((i): P3 => [all[i!]!.x, topAt(p, all[i!]!.x), all[i!]!.y]) as Tri;
      // t runs away from the eye, u to the right: anticlockwise from above is a → c → b where the cross product is positive
      return (b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0]) < 0 ? [a, b, c] : [a, c, b];
    });
  });
}

/** The outline as short straight walls, in the direction in which the platform is on the left: from, to. */
export function sides(p: Platform, ring: readonly number[], hole = false): [t: number, u: number, t2: number, u2: number][] {
  let area = 0;
  const n = ring.length / 2;
  const at = (i: number): [number, number] => [ring[(i % n) * 2]!, ring[(i % n) * 2 + 1]!];
  for (let i = 0; i < n; i++) area += at(i)[0] * at(i + 1)[1] - at(i + 1)[0] * at(i)[1];
  const order = area < 0 !== hole ? 1 : -1;
  const out: [number, number, number, number][] = [];
  for (let i = 0; i < n; i++) {
    const [a, b] = order > 0 ? [at(i), at(i + 1)] : [at(i + 1), at(i)];
    // the top bends at every step
    const cuts = [0, 1];
    for (let k = 1; k < p.y.length - 1; k++) {
      const f = (k * p.step - a[0]) / (b[0] - a[0]);
      if (f > 0.001 && f < 0.999) cuts.push(f);
    }
    cuts.sort((x, y) => x - y);
    for (let k = 0; k + 1 < cuts.length; k++) {
      const q = (f: number): [number, number] => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
      out.push([...q(cuts[k]!), ...q(cuts[k + 1]!)]);
    }
  }
  return out;
}

/** The sides of a hole that need a wall: not where a stair arrives, and none round a lift, which has a housing. */
export function guarded(p: Platform, hole: readonly number[], inner: boolean): ReturnType<typeof sides> {
  const n = hole.length / 2;
  const [t, u] = [0, 1].map((k) => hole.reduce((s, v, i) => s + (i % 2 === k ? v : 0), 0) / n) as [number, number];
  const middle = worldOf(p, t, u);
  if (lifted(middle.x, middle.z)) return [];
  return sides(p, hole, inner).filter(([a, b, c, d]) => {
    const [from, to] = [worldOf(p, a, b), worldOf(p, c, d)];
    const long = Math.hypot(to.x - from.x, to.z - from.z) || 1;
    return !arrives((from.x + to.x) / 2, (from.z + to.z) / 2, (to.x - from.x) / long, (to.z - from.z) / long);
  });
}

/** The walls under the edge, and those round the stairs. */
export function walls(p: Platform): Tri[] {
  const out: Tri[] = [];
  const wall = (list: ReturnType<typeof sides>, up: number, down: number): void => {
    for (const [t, u, t2, u2] of list) {
      const [a, b] = [topAt(p, t), topAt(p, t2)];
      const [c, d, e, f]: P3[] = [[t, a - down, u], [t2, b - down, u2], [t2, b + up, u2], [t, a + up, u]] as P3[];
      out.push([c!, d!, e!], [c!, e!, f!]);
    }
  };
  // down into the ground, but not into a tunnel or a stair
  for (const [t, u, t2, u2] of sides(p, p.ring)) {
    const n = Math.max(1, Math.round(Math.hypot(t2 - t, u2 - u) / 0.15));
    const at = (k: number): [number, number] => [t + ((t2 - t) * k) / n, u + ((u2 - u) * k) / n];
    const foot = (k: number): number => {
      const [a, b] = at(k + 0.5);
      const q = worldOf(p, a, b);
      return wallFoot(q.x, q.z);
    };
    for (let k = 0; k < n; ) {
      const low = foot(k);
      let e = k + 1;
      while (e < n && foot(e) === low) e++;
      const down = Math.min(DOWN, topAt(p, at((k + e) / 2)[0]) - low);
      if (down > 0.05) wall([[...at(k), ...at(e)]], 0, down);
      k = e;
    }
  }
  // seen from the platform and from the stairs
  for (const h of p.holes) for (const inner of [true, false]) wall(guarded(p, h, inner), PARAPET, 0);
  return out;
}

/** The ways down: surface and both sides. */
export function ramps(p: Platform): { top: Tri[]; side: Tri[] } {
  const out = { top: [] as Tri[], side: [] as Tri[] };
  for (const [t, u, way, wide, long, foot] of p.ramps) {
    // from the last metre of the platform down into the ground
    const at = (d: number, side: number, low = 0): P3 => [t + way * d, (d <= 0 ? topAt(p, t) : topAt(p, t) + (foot - topAt(p, t)) * (d / long)) - low, u + side * way * (wide / 2)];
    const end = long * 1.04;
    const [a, b, c, d] = [at(0, -1), at(0, 1), at(end, 1), at(end, -1)];
    for (const q of [[a, b, c], [a, c, d]] as Tri[]) out.top.push(up(q) ? q : [q[0], q[2], q[1]]);
    for (const s of [-1, 1]) {
      const [e, f, g, h] = [at(0, s), at(end, s), at(end, s, 1), at(0, s, 1.9)];
      out.side.push([e, f, g], [e, g, h], [e, g, f], [e, h, g]);
    }
  }
  return out;
}
const up = ([a, b, c]: Tri): boolean => (b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0]) < 0;

export interface Solid {
  vertices: Float32Array;
  indices: Uint32Array;
}

/** What one walks on, and what stops him; in the world's frame. */
export function solids(p: Platform): { ground: Solid; walls: Solid; posts: PostCollision[]; boxes: BoxCollision[] } {
  const mesh = (list: readonly Tri[]): Solid => {
    const v = list.flat().flatMap(([t, y, u]) => {
      const q = worldOf(p, t, u);
      return [q.x, y, q.z];
    });
    return { vertices: Float32Array.from(v), indices: Uint32Array.from({ length: v.length / 3 }, (_, i) => i) };
  };
  const r = ramps(p);
  const posts: PostCollision[] = [];
  const boxes: BoxCollision[] = [];
  for (const [kind, t, u, turn] of p.items) {
    const y = topAt(p, t);
    const rotation = headingOf(p) - (turn * Math.PI) / 180;
    const post = (side: number, radius: number, height: number): void => {
      const { x, z } = worldOf(p, t, u);
      posts.push({ x: x + Math.cos(rotation) * side, z: z - Math.sin(rotation) * side, y0: y - 0.2, y1: y + height, radius });
    };
    const box = (hx: number, hz: number, height: number, back = 0): void => {
      const { x, z } = worldOf(p, t, u);
      boxes.push({ x: x + Math.sin(rotation) * back, z: z + Math.cos(rotation) * back, y0: y - 0.1, y1: y + height, hx, hz, rotation });
    };
    if (kind === 'board') for (const s of [-1.35, 1.35]) post(s, 0.06, 2.9);
    else if (kind === 'clock' || kind === 'lamp' || kind === 'low') post(0, 0.08, 3.4);
    else if (kind === 'bin') post(0, 0.2, 0.95);
    else if (kind === 'case') box(0.95, 0.08, 2.1);
    else if (kind === 'bench') box(0.9, 0.28, 0.46);
    else box(2.1, 0.05, 2.3, 0.72);
  }
  // an edge as high as the paving would catch the foot of who walks there
  const flush = ([t, y, u]: P3): P3 => [t, y > topAt(p, t) - 0.03 && y < topAt(p, t) + 0.03 ? y - 0.06 : y, u];
  const stops = [...walls(p), ...r.side].map((q) => q.map(flush) as Tri);
  return { ground: mesh([...surface(p), ...r.top]), walls: mesh(stops), posts, boxes };
}

/** Grass keeps off it: circles along the platform. */
export function paved(p: Platform): { x: number; z: number; r: number }[] {
  let half = 0;
  for (let i = 1; i < p.ring.length; i += 2) half = Math.max(half, Math.abs(p.ring[i]!));
  const n = Math.ceil(lengthOf(p) / 2);
  return Array.from({ length: n + 1 }, (_, i) => ({ ...worldOf(p, (lengthOf(p) * i) / n, 0), r: half + 0.3 }));
}

function lies(p: Platform, x: number, z: number): boolean {
  const [t, u] = [(x - p.x) * p.dx + (z - p.z) * p.dz, (z - p.z) * p.dx - (x - p.x) * p.dz];
  let inside = false;
  for (let i = 0, j = p.ring.length - 2; i < p.ring.length; j = i, i += 2) {
    const [a, b, c, d] = [p.ring[i]!, p.ring[i + 1]!, p.ring[j]!, p.ring[j + 1]!];
    if (b > u !== d > u && t < ((c - a) * (u - b)) / (d - b) + a) inside = !inside;
  }
  return inside;
}
const platformsNear = (x: number, z: number): Platform[] => STATIONS.filter((s) => Math.abs(s.x - x) < 400 && Math.abs(s.z - z) < 400).flatMap((s) => s.platforms);

/** Does this place lie on a platform? No tree and no bush of the map stands there. */
export const onPlatform = (x: number, z: number): boolean => inCut(x, z) || platformsNear(x, z).some((p) => lies(p, x, z));

/** Do both places lie on the same platform? */
export const samePlatform = (x: number, z: number, x2: number, z2: number): boolean => platformsNear(x, z).some((p) => lies(p, x, z) && lies(p, x2, z2));

/** The street kit puts nothing of its own on a platform or into a way to it. */
export function keepFree(): { ax: number; az: number; bx: number; bz: number; r: number }[] {
  return [...cutsFree(), ...STATIONS.flatMap((s) => s.platforms.map((p) => {
    const [a, b] = [worldOf(p, 0, 0), worldOf(p, lengthOf(p), 0)];
    let half = 0;
    for (let i = 1; i < p.ring.length; i += 2) half = Math.max(half, Math.abs(p.ring[i]!));
    return { ax: a.x, az: a.z, bx: b.x, bz: b.z, r: half + 0.3 };
  }))];
}
