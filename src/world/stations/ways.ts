// The ways into the stations: underpasses, stairs, lifts (content/traffic/rails/ways-in.json of the region, made by
// tools/traffic/ways_in.py). Works out where walls stand; the picture and the solids are both made from the same faces.
// Pure, no pictures in here.
import { goneRoofs } from './benrath/plan';
import today from '@region/content/traffic/rails/benrath-ways.json';
import data from '@region/content/traffic/rails/ways-in.json';
import { isOn } from '../../core/switches';
import { ACCESS } from './access';
import type { BoxCollision } from '../../core/types';
import { Openings, inside, type Outline } from '../openings';
import type { Solid } from './plan';

/** A room: convex outline (x, z in turn), floor and top at every corner. */
export interface Part {
  ring: number[];
  f: number[];
  t: number[];
  /** The top is a ceiling; else the rim of an open cut. */
  roof?: true;
  /** Metres of wall above the rim. */
  rail?: number;
  /** Sides (corner i to i + 1) one walks out by: nothing stands there. */
  gate?: number[];
  /** Underside at every corner, of a way that lies above the ground. */
  u?: number[];
}
export interface Way {
  station: string;
  name: string;
  x: number;
  z: number;
  parts: Part[];
  /** ax, az, bx, bz, width, height at a, height at b, number of steps. */
  stairs: number[][];
  /** x, z, direction of the door (x, z), side length, platform, top, floor of the tunnel. */
  lifts: number[][];
  open: number[][];
  /** Outlines in which railings and decks of a bridge make room. */
  clear: number[][];
  /** Walls from a roof up to the higher ground beside it, and what closes a step of the ground at an entrance: ax, az, bx, bz, foot, top at a, top at b. */
  fronts: number[][];
  sills: number[][];
  /** Openings in the walls of houses: middle (x, z), direction (x, z), half its length and width, from which height to which. */
  doors: number[][];
  /** Outlines of buildings of the world that these ways stand for. */
  gone: number[][];
  /** Flat roofs on posts: outline of four corners, underside, height of the feet. */
  covers: { ring: number[]; y: number; foot: number[] }[];
  /** How one walks in: from the street to the platform beside these tracks. */
  routes: { from: string; to: string; line: number[] }[];
}
export { ACCESS };
/** Benrath as it is today, drawn by models (benrath/way.ts); switch `stationBenrath`. */
export const TODAY = (today as unknown as { ways: Way[] }).ways;
export const WAYS = [...(data as unknown as { ways: Way[] }).ways.map((w) => (isOn('stationBenrath') && TODAY.find((t) => t.station === w.station)) || w), ...(isOn('railNetwork') ? ACCESS : [])];

/** x, height above the sea, z */
export type Point = [number, number, number];
export interface Faces {
  floors: Point[][];
  ceilings: Point[][];
  undersides: Point[][];
  /** Lower left, lower right, upper right, upper left as seen from inside. */
  walls: Point[][];
  /** The outer sides of what carries a way above the ground, up to its floor. */
  sides: Point[][];
  /** Concrete above the mouths of tunnels, seen from both sides. */
  fronts: Point[][];
  /** Upper edges of walls that stand free: from, to. */
  rails: [Point, Point][];
}

const pairs = (v: readonly number[]): [number, number][] => Array.from({ length: v.length / 2 }, (_, i) => [v[i * 2]!, v[i * 2 + 1]!]);

interface Room {
  o: Outline;
  part: Part;
  /** Height of floor and top anywhere: each a plane through three corners. */
  f: (x: number, z: number) => number;
  t: (x: number, z: number) => number;
}

function plane(o: Outline, h: readonly number[]): (x: number, z: number) => number {
  const [[ax, az], [bx, bz]] = [o[0]!, o[1]!];
  const [cx, cz] = o[o.length - 1]!;
  const d = (bx - ax) * (cz - az) - (cx - ax) * (bz - az);
  const last = h[h.length - 1]!;
  return (x, z) => {
    const u = ((x - ax) * (cz - az) - (cx - ax) * (z - az)) / d;
    const v = ((bx - ax) * (z - az) - (x - ax) * (bz - az)) / d;
    return h[0]! + u * (h[1]! - h[0]!) + v * (last - h[0]!);
  };
}

/** Finer than this no wall begins or ends, metres. */
const STEP = 0.1;
const LAP = 0.02;
/** A step so high is climbed; a higher one is a wall. */
const RISE = 0.3;

export const upright = ([ax, az, bx, bz, low, ya, yb]: readonly number[]): Point[] => [[ax!, low!, az!], [bx!, low!, bz!], [bx!, yb!, bz!], [ax!, ya!, az!]];

const known = new WeakMap<Way, Faces>();

/** The faces of a way, worked out once: a long way takes tens of milliseconds, and several ask for it while it is dug. Nobody may change them. */
export function facesOf(way: Way): Faces {
  let faces = known.get(way);
  if (!faces) known.set(way, (faces = workOut(way)));
  return faces;
}

function workOut(way: Way): Faces {
  const rooms = way.parts.map((part): Room => {
    let o = pairs(part.ring);
    let [f, t, u, gate] = [part.f, part.t, part.u, part.gate ?? []];
    let area = 0;
    o.forEach(([x, z], i) => (area += x * o[(i + 1) % o.length]![1] - o[(i + 1) % o.length]![0] * z));
    // always the same way round: the room lies on the right of each side, seen from above
    if (area < 0) {
      const n = o.length;
      [o, f, t, u] = [o.reverse(), [...f].reverse(), [...t].reverse(), u && [...u].reverse()];
      gate = gate.map((i) => (2 * n - 2 - i) % n);
    }
    return { o, part: { ...part, f, t, gate, ...(u && { u }) }, f: plane(o, f), t: plane(o, t) };
  });
  const out: Faces = { floors: [], ceilings: [], undersides: [], walls: [], sides: [], fronts: way.fronts.map(upright), rails: [] };
  for (const room of rooms) {
    const { o, part } = room;
    out.floors.push(o.map(([x, z], i): Point => [x, part.f[i]!, z]));
    if (part.u) out.undersides.push(o.map(([x, z], i): Point => [x, part.u![i]!, z]));
    if (part.roof) out.ceilings.push(o.map(([x, z], i): Point => [x, part.t[i]!, z]));
    o.forEach(([ax, az], i) => {
      const k = (i + 1) % o.length;
      const [bx, bz] = o[k]!;
      const long = Math.hypot(bx - ax, bz - az);
      const [dx, dz] = [(bx - ax) / long, (bz - az) / long];
      const n = Math.max(1, Math.ceil(long / STEP));
      const beyond = (q: number): Room | null => {
        const s = (q / n) * long;
        const [x, z] = [ax + dx * s + dz * 0.04, az + dz * s - dx * 0.04];
        // of several the one with most room: a joint lies inside the hall it leaves
        let best: Room | null = null;
        for (const r of rooms) if (r !== room && inside(r.o, x, z) && (!best || r.t(x, z) > best.t(x, z))) best = r;
        return best;
      };
      const mix = (h: readonly number[], s: number): number => h[i]! + (h[k]! - h[i]!) * (s / long);
      const free = !part.roof && (part.u !== undefined || Math.max(part.t[i]! - part.f[i]!, part.t[k]! - part.f[k]!) > RISE) ? (part.rail ?? 0) : 0;
      const wall = (s0: number, s1: number, low: (x: number, z: number, s: number) => number, high: (x: number, z: number, s: number) => number, rim: boolean, into = out.walls): void => {
        const at = (s: number, y: (x: number, z: number, s: number) => number): Point => {
          const [x, z] = [ax + dx * s, az + dz * s];
          return [x, y(x, z, s), z];
        };
        const face = [at(s0, low), at(s1, low), at(s1, high), at(s0, high)];
        if (Math.max(face[3]![1] - face[0]![1], face[2]![1] - face[1]![1]) < 0.05) return;
        into.push(face);
        if (rim && free) out.rails.push([face[3]!, face[2]!]);
      };
      /** Between two samples the neighbour changes: where exactly. */
      const edge = (e: number): number => {
        let [lo, hi] = [e - 0.5, e + 0.5];
        const before = beyond(lo);
        for (let k = 0; k < 6; k++) {
          const m = (lo + hi) / 2;
          if (beyond(m) === before) lo = m;
          else hi = m;
        }
        return hi;
      };
      for (let q = 0; q < n; ) {
        const next = beyond(q + 0.5);
        let e = q + 1;
        while (e < n && beyond(e + 0.5) === next) e++;
        // a little too long at a corner, so that no light comes through
        const [s0, s1] = [(q ? (edge(q) / n) * long : 0) - LAP, (e < n ? (edge(e) / n) * long : long) + LAP];
        const top = (_: number, __: number, s: number): number => mix(part.t, s) + free;
        const floor = (_: number, __: number, s: number): number => mix(part.f, s);
        if (part.u) {
          // the side of what carries it
          const under = (_: number, __: number, s: number): number => mix(part.u!, s);
          const nu = next?.part.u ? plane(next.o, next.part.u) : null;
          wall(s0, s1, under, nu ? (x, z, s) => Math.min(floor(x, z, s), Math.max(under(x, z, s), nu(x, z))) : floor, false, out.sides);
        }
        if (!next) {
          if (!part.gate!.includes(i)) wall(s0, s1, floor, top, true);
        }
        else {
          const mid = [ax + (dx * (s0 + s1)) / 2, az + (dz * (s0 + s1)) / 2] as const;
          if (next.t(...mid) < room.t(...mid) + free - 0.05 && next.part.roof) wall(s0, s1, (x, z) => next.t(x, z), top, true);
          if (next.f(...mid) > room.f(...mid) + RISE) wall(s0, s1, floor, (x, z) => next.f(x, z), false);
        }
        q = e;
      }
    });
  }
  return out;
}

const fan = (list: readonly Point[][]): Solid => {
  const v: number[] = [];
  const indices: number[] = [];
  for (const ring of list) {
    const first = v.length / 3;
    for (const p of ring) v.push(...p);
    for (let i = 1; i + 1 < ring.length; i++) indices.push(first, first + i + 1, first + i);
  }
  return { vertices: Float32Array.from(v), indices: Uint32Array.from(indices) };
};

/** Stairs are solid as a slope through the middle of their steps, so that nobody stumbles on them. */
export function solidWay(way: Way): { ground: Solid; walls: Solid; boxes: BoxCollision[] } {
  const { floors, ceilings, undersides, walls, sides, fronts } = facesOf(way);
  // an edge as high as the floor would catch his foot
  const low = sides.map(([a, b, c, d]) => [a!, b!, [c![0], c![1] - 0.06, c![2]] as Point, [d![0], d![1] - 0.06, d![2]] as Point]).filter(([a, b, c, d]) => c![1] > b![1] && d![1] > a![1]);
  return {
    ground: fan(floors),
    // the roofs too: or the camera behind him looks at them from above
    walls: fan([...walls, ...fronts, ...way.covers.map(({ ring, y }) => pairs(ring).map(([x, z]): Point => [x, y, z])), ...low, ...ceilings, ...undersides]),
    boxes: way.lifts.map(([x, z, dx, dz, size, y0, y1]) => ({ x: x!, z: z!, y0: y0! - 0.1, y1: y1!, hx: size! / 2, hz: size! / 2, rotation: Math.atan2(-dx!, -dz!) })),
  };
}

/** Where the ground of the world is open for them, and the floors below it. */
export function openings(): Openings {
  const made = new Openings(WAYS.flatMap((w) => w.open.map(pairs)), WAYS.flatMap((w) => w.clear.map(pairs)), [...WAYS.flatMap((w) => w.gone), ...goneRoofs()],
    WAYS.flatMap((w) => w.doors.map(([x, z, ux, uz, a, b, y0, y1]) => ({ structure: w.station, centre: [x!, z!], along: [ux!, uz!], half: [a!, b!], y: [y0!, y1!] }) as const)));
  for (const w of WAYS) made.floors.add(solidWay(w).ground, `${w.station} ${w.name}`);
  return made;
}

/** Does a stair arrive here? Then nothing stands across its last step. */
export function arrives(x: number, z: number, dx: number, dz: number): boolean {
  return WAYS.some((w) => w.stairs.some(([ax, az, bx, bz, wide]) => {
    const long = Math.hypot(bx! - ax!, bz! - az!);
    const [ex, ez] = [(bx! - ax!) / long, (bz! - az!) / long];
    const [px, pz] = [x - bx!, z - bz!];
    // along the end of the stair, and not beside it
    return Math.abs(px * ex + pz * ez) < 0.5 && Math.abs(px * ez - pz * ex) < wide! / 2 + 0.1 && Math.abs(dx * ex + dz * ez) < 0.5;
  }));
}

/** Is there a lift in this hole of a platform? */
export const lifted = (x: number, z: number): boolean => WAYS.some((w) => w.lifts.some(([lx, lz]) => Math.hypot(lx! - x, lz! - z) < 1.6));

/** The parts under the open sky, a bit wider: nothing grows there. */
export const inCut = (x: number, z: number): boolean => WAYS.some((w) => Math.abs(w.x - x) < 120 && Math.abs(w.z - z) < 120 && w.open.some((o) => inside(pairs(o), x, z)));

/** The same for the plan of the street kit and the weeds: lines with a reach on both sides. */
export const cutsFree = (): { ax: number; az: number; bx: number; bz: number; r: number }[] => WAYS.flatMap((w) => w.open.flatMap((o) => {
  const p = pairs(o);
  if (p.length !== 4) return bare({ ...w, open: [o] }).map(({ x, z, r }) => ({ ax: x, az: z, bx: x, bz: z, r }));
  const [a, b, c, d] = p as [[number, number], [number, number], [number, number], [number, number]];
  const n = Math.max(1, Math.ceil(Math.hypot(d[0] - a[0], d[1] - a[1]) / 1.2));
  return Array.from({ length: n }, (_, i) => {
    const f = (i + 0.5) / n;
    return { ax: a[0] + (d[0] - a[0]) * f, az: a[1] + (d[1] - a[1]) * f, bx: b[0] + (c[0] - b[0]) * f, bz: b[1] + (c[1] - b[1]) * f, r: 0.65 };
  });
}));

/** Grass keeps out of the cuts: circles. */
export const bare = (way: Way): { x: number; z: number; r: number }[] => way.open.map((o) => {
  const p = pairs(o);
  const [x, z] = [0, 1].map((k) => p.reduce((s, q) => s + q[k]!, 0) / p.length) as [number, number];
  return { x, z, r: Math.max(...p.map((q) => Math.hypot(q[0] - x, q[1] - z))) + 0.2 };
});

const HALLS = WAYS.flatMap((w) => w.parts.filter((p) => !p.u).map((part) => ({ o: pairs(part.ring), top: part.roof ? Math.max(...part.t) : Infinity })));
/** How low a wall may reach here without hanging into a way: the ceiling of a tunnel; Infinity = a cut, no wall at all. */
export function wallFoot(x: number, z: number): number {
  let y = -Infinity;
  for (const h of HALLS) if (Math.abs(h.o[0]![0] - x) < 60 && Math.abs(h.o[0]![1] - z) < 60 && h.top > y && inside(h.o, x, z)) y = h.top;
  return y;
}
