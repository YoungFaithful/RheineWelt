// Fences, walls, guard rails, railings and gates of `barriers/{tile}.json` (tools/bake/barriers.py):
// turns the lines into panels that follow the ground and into solid boxes. Pure, no three.js.
import kinds from '@region/content/bridges/small.json';
import type { BarrierLine, BoxCollision, GroundAt, MapPoint, PostCollision } from '../../core/types';
import { isOn } from '../../core/switches';
import { ownRailings, type Ring, withoutTwins } from './own-railing';
import { type OneShape, planRailings, wholeRailings } from './railings';
import { completeRuns } from './runs';
import { edgedRuns, onEdges } from '../railed-edge';
import { evenTop, levels } from './wall-top';
import stone from '@region/content/ground/stone-piers.json';

interface Barrier {
  t: string;
  /** `map` = surveyed, `rule` = put there by a rule. */
  from: 'map' | 'rule';
  why: string;
  id?: string;
  c?: string;
}
/** A line of one sort. The street (or the traffic) lies on the right of its direction. */
export interface BarrierRun extends Barrier {
  h: number;
  /** Holds back ground: reaches from the lower side to the upper. */
  retain?: 1;
  /** A low wall with a railing on it (runs.ts). */
  crest?: 1;
  /** Laid in one piece (railings.ts): evenly spaced posts. 1 = goes on in the next tile, at its start and at its end. */
  whole?: number[];
  /** [x, z, x, z, …] */
  line: number[];
}
/** A single object: gate, lift gate, cycle barrier. `u` = direction of its x axis. */
export interface BarrierPiece extends Barrier {
  x: number;
  z: number;
  u: [number, number];
  w: number;
  h?: number;
}
export interface BarrierFile {
  version: number;
  runs: BarrierRun[];
  pieces: BarrierPiece[];
  /** Hedges by rule; the vegetation draws them like mapped ones. */
  hedges: { h: number; from: 'rule'; why: string; line: number[] }[];
}

/** Length of one panel, half its thickness, how deep it reaches into the ground. */
export const SORTS: Record<string, { length: number; half: number; sunk: number }> = {
  brick: { length: 2.5, half: 0.12, sunk: 0.3 },
  render: { length: 2.5, half: 0.1, sunk: 0.3 },
  concrete: { length: 2.5, half: 0.12, sunk: 0.3 },
  stone: { length: 2.5, half: 0.18, sunk: 0.3 },
  /** Beside a gate in a high wall (rule in `piersOf`): of the wall's bricks, or of blocks of stone. */
  pier: { length: 0.5, half: 0.25, sunk: 0.3 },
  stone_pier: { length: 0.56, half: 0.28, sunk: 0.3 },
  /** Rough blocks that hold back a bank under a railing (../railed-edge.ts). */
  rubble: { length: 2.5, half: 0.18, sunk: 0.3 },
  noise: { length: 4, half: 0.12, sunk: 0.3 },
  jaeger: { length: 2, half: 0.05, sunk: 0 },
  picket: { length: 2, half: 0.05, sunk: 0 },
  board: { length: 2, half: 0.05, sunk: 0 },
  /** The railing on a low wall, over its panels. */
  crest: { length: 2.5, half: 0.03, sunk: 0 },
  rail: { length: 2, half: 0.05, sunk: 0 },
  low_rail: { length: 2, half: 0.04, sunk: 0 },
  tube: { length: 2, half: 0.05, sunk: 0 },
  /** Grey steel tube with one rail below the hand rail. */
  rails2: { length: 2, half: 0.05, sunk: 0 },
  weld: { length: 2.5, half: 0.05, sunk: 0 },
  chain: { length: 2.5, half: 0.05, sunk: 0 },
  guard: { length: 4, half: 0.16, sunk: 0 },
  /** The green iron fence of Schloss Benrath on its low stone wall and the posts and rails at its pond. */
  palace: { length: 2, half: 0.12, sunk: 0.25 },
  pond: { length: 2, half: 0.05, sunk: 0 },
  /** With a band on both sides, for the central reserve. */
  guard2: { length: 4, half: 0.3, sunk: 0 },
};

/** One panel from a to b; `h` metres high from its foot. */
export interface Panel {
  sort: string;
  a: [number, number, number];
  b: [number, number, number];
  h: number;
  colour: string | null;
  /** 0 to 1, the same for a whole run: how old it looks. */
  age?: number;
  /** What stands on a wall falls with it: the foot of the wall. */
  base?: [number, number, number];
  /** Railing of the one design (railings.ts), and whether a post stands at a and at b, whether the run ends there. */
  one?: { shape: OneShape; posts: readonly [boolean, boolean]; ends: readonly [boolean, boolean] };
  /** Broken down by a vehicle: lies on the side its normal points to (1) or the other (−1). */
  down?: 1 | -1;
}

export interface BarrierPlan {
  panels: Panel[];
  pieces: (BarrierPiece & { y: number; /** Broken down: as for a panel. */ down?: 1 | -1 })[];
  boxes: BoxCollision[];
  posts: PostCollision[];
}

/** Colliders are at least this thick (half), so that a fast car does not pass between two steps. */
export const THICK = 0.1;
/** Walls laid in courses. */
const MASONRY = /^(brick|render|stone|concrete)$/;
/** From this height a wall has piers at its gates, which stand so much higher. */
const HIGH = 1.5;
const PIER_OVER = 0.55;
/** So near to the post of a gate a wall has to end. */
const AT_GATE = 0.7;
/** Height of a railing on a low wall. */
const CREST = 0.45;
/** Longest solid box, and how much the ground may rise under one. */
export const BOX = 10;
export const RISE = 0.5;

export function planBarriers(file: Pick<BarrierFile, 'runs' | 'pieces'>, groundAt: GroundAt, open?: (x: number, z: number) => boolean, boarding?: (x: number, z: number) => boolean): BarrierPlan {
  groundAt = onEdges(groundAt);
  const out: BarrierPlan = { panels: [], pieces: [], boxes: [], posts: [] };
  for (const run of file.runs) {
    const sort = SORTS[run.t];
    if (!sort) continue;
    // a guard rail that is only a guess does not run between a bus and the people who wait for it
    const free = run.t === 'guard' && run.from !== 'map' && boarding ? (x: number, z: number): boolean => boarding(x, z) || (open?.(x, z) ?? false) : open;
    if (run.whole) {
      planRailings(run, groundAt, open, out);
      continue;
    }
    const age = Math.abs(Math.sin(run.line[0]! * 12.9898 + run.line[1]! * 78.233) * 43758.5453) % 1;
    const even = run.retain && isOn('evenWalls') ? evenTop(run.line, groundAt) : null;
    const free1 = !run.retain && isOn('steppedWalls') && MASONRY.test(run.t) ? evenTop(run.line, groundAt, true) : null;
    const level = levels();
    let before = 0; // metres of the run up to this segment
    for (let i = 0; i + 3 < run.line.length; before += Math.hypot(run.line[i + 2]! - run.line[i]!, run.line[i + 3]! - run.line[i + 1]!), i += 2) {
      const [ax, az, bx, bz] = [run.line[i]!, run.line[i + 1]!, run.line[i + 2]!, run.line[i + 3]!];
      const length = Math.hypot(bx - ax, bz - az);
      if (length < 0.05) continue;
      const [ux, uz] = [(bx - ax) / length, (bz - az) / length];
      /** Foot and top of the piece at a distance along the segment. */
      const at = (s: number): { x: number; z: number; foot: number; top: number } | null => {
        const [x, z] = [ax + ux * s, az + uz * s];
        const g = groundAt(x, z);
        if (g === null) return null;
        if (!run.retain) return { x, z, foot: g - sort.sunk, top: g + run.h };
        const sides = [-1.2, 1.2].map((d) => groundAt(x - uz * d, z + ux * d) ?? g);
        const high = Math.max(g, ...sides);
        return { x, z, foot: Math.min(g, ...sides) - sort.sunk, top: even?.(before + s) ?? high + 0.12 };
      };
      const n = Math.max(1, Math.round(length / sort.length));
      const joints = Array.from({ length: n + 1 }, (_, k) => at((k / n) * length));
      /** A stair or a way goes down there: no fence across it. */
      const gap = Array.from({ length: n }, (_, k) => free !== undefined && [0, 0.25, 0.5, 0.75, 1].some((f) => free(ax + ((bx - ax) * (k + f)) / n, az + ((bz - az) * (k + f)) / n)));
      let from = 0; // first joint of the solid box being built
      for (let k = 0; k < n; k++) {
        if (gap[k]) {
          from = k + 1;
          continue;
        }
        const [p, q] = [joints[k], joints[k + 1]];
        const ground = p && q && free1 ? [k, k + 1].map((j) => free1(before + (j / n) * length)) : null;
        const top = ground && ground[0] != null && ground[1] != null ? level((ground[0] + ground[1]) / 2 + run.h) : null;
        if (p && q && top !== null) {
          const foot = Math.min(p.foot, q.foot);
          out.panels.push({ sort: run.t, a: [p.x, foot, p.z], b: [q.x, foot, q.z], h: top - foot, colour: run.c ?? null, age });
          p.top = q.top = top;
          if (run.crest) out.panels.push({ sort: 'crest', a: [p.x, top, p.z], b: [q.x, top, q.z], h: CREST, colour: 'dark', age, base: [p.x, foot, p.z] });
        } else if (p && q) {
          const h = Math.max(p.top - p.foot, q.top - q.foot);
          // an even top: both ends hang from it, so the coping is one line; what is too long goes into the ground
          const [low, high] = even ? [p.top - h, q.top - h] : [p.foot, q.foot];
          out.panels.push({ sort: run.t, a: [p.x, low, p.z], b: [q.x, high, q.z], h, colour: run.c ?? (even && run.t === 'stone' ? 'bank' : null), age });
          if (run.crest) out.panels.push({ sort: 'crest', a: [p.x, p.top, p.z], b: [q.x, q.top, q.z], h: CREST, colour: 'dark', age, base: [p.x, low, p.z] });
        }
        const part = joints.slice(from, k + 2);
        const next = joints[k + 2];
        const feet = [...part, next].filter((j) => j != null).map((j) => j.foot);
        const goesOn = p && q && k + 1 < n && !gap[k + 1] && next && ((k + 2 - from) / n) * length <= BOX && Math.max(...feet) - Math.min(...feet) <= RISE;
        if (goesOn) continue;
        const solid = part.filter((j) => j !== null);
        if (solid.length > 1) {
          const [s, e] = [solid[0]!, solid[solid.length - 1]!];
          out.boxes.push({
            x: (s.x + e.x) / 2,
            z: (s.z + e.z) / 2,
            y0: Math.min(...solid.map((j) => j.foot)) - 0.3,
            y1: Math.max(...solid.map((j) => j.top)),
            hx: Math.hypot(e.x - s.x, e.z - s.z) / 2,
            hz: Math.max(THICK, sort.half),
            rotation: Math.atan2(-uz, ux),
            sort: run.t,
            step: length / n,
          });
        }
        from = k + 1;
      }
    }
  }
  for (const p of file.pieces) {
    const y = groundAt(p.x, p.z);
    if (y === null || open?.(p.x, p.z)) continue;
    out.pieces.push({ ...p, y });
    const h = p.h ?? 1;
    if (isOn('steppedWalls')) piersOf(p, y, file.runs, groundAt, out);
    if (p.t === 'hoop') out.boxes.push({ x: p.x, z: p.z, y0: y - 0.3, y1: y + 1, hx: p.w / 2, hz: THICK, rotation: Math.atan2(-p.u[1], p.u[0]), sort: 'hoop' });
    else if (p.t === 'lift') out.boxes.push({ x: p.x, z: p.z, y0: y - 0.3, y1: y + 1.1, hx: 0.17, hz: 0.17, rotation: Math.atan2(-p.u[1], p.u[0]), sort: 'lift' });
    // only the posts of a gate are solid; its leaves stand open
    else if (p.t === 'gate' || p.t === 'gate_wide') for (const s of [-1, 1]) out.boxes.push({ x: p.x + (p.u[0] * p.w * s) / 2, z: p.z + (p.u[1] * p.w * s) / 2, y0: y - 0.3, y1: y + h, hx: 0.06, hz: 0.06, rotation: Math.atan2(-p.u[1], p.u[0]), sort: 'gate', falls: `${p.x},${p.z}` });
    else for (const s of [-1, 1]) out.posts.push({ x: p.x + (p.u[0] * p.w * s) / 2, z: p.z + (p.u[1] * p.w * s) / 2, y0: y - 0.3, y1: y + h, radius: 0.07 });
  }
  return out;
}

const KNOWN: Readonly<Record<string, { t: string; h: number }>> = kinds.ways;
/** A mapped railing of which the region knows more than the map: its own kind and height, in the plain colour of that kind. */
const known = (r: BarrierRun): BarrierRun => {
  const k = r.from === 'map' && r.id ? KNOWN[r.id] : undefined;
  return k ? { ...r, ...k, c: undefined } : r;
};

/** A gate between the ends of high walls hangs on two piers. */
function piersOf(p: BarrierPiece, y: number, runs: readonly BarrierRun[], groundAt: GroundAt, out: BarrierPlan): void {
  if (p.t !== 'gate' && p.t !== 'gate_wide') return;
  const sides = [-1, 1].map((s) => {
    const [x, z] = [p.x + (p.u[0] * p.w * s) / 2, p.z + (p.u[1] * p.w * s) / 2];
    const wall = runs.find((r) => MASONRY.test(r.t) && r.h >= HIGH && [0, r.line.length - 2].some((i) => Math.hypot(r.line[i]! - x, r.line[i + 1]! - z) < AT_GATE));
    return wall && { s, wall };
  });
  if (!sides[0] || !sides[1]) return;
  const blocks = p.id !== undefined && stone.gates.includes(p.id);
  const sort = blocks ? 'stone_pier' : 'pier';
  const { length, half, sunk } = SORTS[sort]!;
  // both of one height, over the higher wall
  const h = Math.max(sides[0].wall.h, sides[1].wall.h) + PIER_OVER;
  for (const { s } of [sides[0], sides[1]]) {
    const at = (d: number): [number, number] => [p.x + p.u[0] * s * (p.w / 2 + d), p.z + p.u[1] * s * (p.w / 2 + d)];
    const [a, b, m] = [at(0.04), at(0.04 + length), at(0.04 + length / 2)];
    const foot = Math.min(y, groundAt(...m) ?? y) - sunk;
    out.panels.push({ sort, a: [a[0], foot, a[1]], b: [b[0], foot, b[1]], h: y + h - foot, colour: blocks ? 'bank' : (sides[0].wall.c ?? null), age: 0.5 });
    out.boxes.push({ x: m[0], z: m[1], y0: foot, y1: y + h, hx: length / 2, hz: half, rotation: Math.atan2(-p.u[1], p.u[0]), sort });
  }
}

/** What is drawn of a tile's file as baked: without the railings landmark models bring themselves (`own`), railings in whole runs, and with real fences only runs that close something off. */
export function inUse(id: string, file: BarrierFile, whole = isOn('realFences'), one = isOn('oneRailing'), alike = isOn('straightFences'), own: readonly Ring[] = ownRailings()): BarrierFile {
  const once = withoutTwins(file, own);
  const laid = one ? wholeRailings(id, once) : once;
  const f = { ...laid, runs: laid.runs.map(known) };
  return edgedRuns(id, whole ? completeRuns(f, alike) : f);
}

/** What the older drawing (furniture.ts, vegetation) must leave to this module, and the hedges it draws for it. */
export function handOver<T extends { barriers: BarrierLine[]; points: MapPoint[] }>(layer: T, file: BarrierFile): T {
  return {
    ...layer,
    barriers: [
      ...layer.barriers.filter((b) => b.kind === 'hedge' || b.kind === 'bollard_row'),
      ...file.hedges.map((h, i) => ({ id: `rule hedge ${i}`, kind: 'hedge', line: h.line, height: h.h })),
    ],
    points: layer.points.filter((p) => p.kind !== 'gate' && p.kind !== 'lift_gate' && p.kind !== 'cycle_barrier'),
  };
}
