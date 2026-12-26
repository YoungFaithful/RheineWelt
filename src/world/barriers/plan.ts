// Fences, walls, guard rails, railings and gates of `barriers/{tile}.json` (tools/bake/barriers.py):
// turns the lines into panels that follow the ground and into solid boxes. Pure, no three.js.
import type { BarrierLine, BoxCollision, GroundAt, MapPoint, PostCollision } from '../../core/types';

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
  noise: { length: 4, half: 0.12, sunk: 0.3 },
  jaeger: { length: 2, half: 0.05, sunk: 0 },
  picket: { length: 2, half: 0.05, sunk: 0 },
  rail: { length: 2, half: 0.05, sunk: 0 },
  low_rail: { length: 2, half: 0.04, sunk: 0 },
  tube: { length: 2, half: 0.05, sunk: 0 },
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
const THICK = 0.1;
/** Longest solid box, and how much the ground may rise under one. */
const BOX = 10;
const RISE = 0.5;

export function planBarriers(file: Pick<BarrierFile, 'runs' | 'pieces'>, groundAt: GroundAt, open?: (x: number, z: number) => boolean): BarrierPlan {
  const out: BarrierPlan = { panels: [], pieces: [], boxes: [], posts: [] };
  for (const run of file.runs) {
    const sort = SORTS[run.t];
    if (!sort) continue;
    for (let i = 0; i + 3 < run.line.length; i += 2) {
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
        return { x, z, foot: Math.min(g, ...sides) - sort.sunk, top: high + 0.12 };
      };
      const n = Math.max(1, Math.round(length / sort.length));
      const joints = Array.from({ length: n + 1 }, (_, k) => at((k / n) * length));
      /** A stair or a way goes down there: no fence across it. */
      const gap = Array.from({ length: n }, (_, k) => open !== undefined && [0, 0.25, 0.5, 0.75, 1].some((f) => open(ax + ((bx - ax) * (k + f)) / n, az + ((bz - az) * (k + f)) / n)));
      let from = 0; // first joint of the solid box being built
      for (let k = 0; k < n; k++) {
        if (gap[k]) {
          from = k + 1;
          continue;
        }
        const [p, q] = [joints[k], joints[k + 1]];
        if (p && q) out.panels.push({ sort: run.t, a: [p.x, p.foot, p.z], b: [q.x, q.foot, q.z], h: Math.max(p.top - p.foot, q.top - q.foot), colour: run.c ?? null });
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
    if (p.t === 'hoop') out.boxes.push({ x: p.x, z: p.z, y0: y - 0.3, y1: y + 1, hx: p.w / 2, hz: THICK, rotation: Math.atan2(-p.u[1], p.u[0]), sort: 'hoop' });
    else if (p.t === 'lift') out.boxes.push({ x: p.x, z: p.z, y0: y - 0.3, y1: y + 1.1, hx: 0.17, hz: 0.17, rotation: Math.atan2(-p.u[1], p.u[0]), sort: 'lift' });
    // only the posts of a gate are solid; its leaves stand open
    else if (p.t === 'gate' || p.t === 'gate_wide') for (const s of [-1, 1]) out.boxes.push({ x: p.x + (p.u[0] * p.w * s) / 2, z: p.z + (p.u[1] * p.w * s) / 2, y0: y - 0.3, y1: y + h, hx: 0.06, hz: 0.06, rotation: Math.atan2(-p.u[1], p.u[0]), sort: 'gate', falls: `${p.x},${p.z}` });
    else for (const s of [-1, 1]) out.posts.push({ x: p.x + (p.u[0] * p.w * s) / 2, z: p.z + (p.u[1] * p.w * s) / 2, y0: y - 0.3, y1: y + h, radius: 0.07 });
  }
  return out;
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
