// No tree stands in slabs or asphalt: each one in laid ground has a pit (switch `realPavements`). In a pavement or yard an oblong of
// open earth within two rows of setts, flush with the slabs; on the carriageway, between parked cars, a bed behind kerbstones; in
// the pedestrian zone an iron grate. Pits lie as the street runs and keep off its kerb. What is laid stays flat. Pure.
import type * as THREE from 'three';
import type { KerbLine } from '../core/types';
import { LyingOn } from './lying-on';
import { Squares, addTo } from './lines';
import { geometryOf } from './meshes';
import type { Surface } from './seams';
import { atOnce, type Steps } from './tiles/pace';

/** Half of a pit, across and along the street, by the size of the tree. */
const HALF = { least: 0.62, most: 1.05, long: 1.15 };
const ROWS = 0.2;
const BED = { half: 0.85, long: 1.2, high: 0.12, stone: 0.12 };
const GRATE = { half: 0.75, hole: 0.27, bar: 0.045, apart: 0.115 };
/** Above the paving. */
const UP = { earth: 0.02, rows: 0.028 };
/** From the front of the kerb: its stone. */
const KERB = 0.17;
const HARD = /^(pave_|path_(paving|sett|asphalt|concrete)|drive_|yard_paving|bank_paved)/;
const ROAD = /^road_/;

export interface PitInput {
  surfaces: readonly Surface[];
  trees: readonly { x: number; z: number; h: number; r: number }[];
  kerbs: readonly KerbLine[];
  roads: readonly { line: readonly number[]; class?: string }[];
  heightAt: (x: number, z: number) => number | null;
  /** Paved or tarred ground beside the streets. */
  yard?: (x: number, z: number) => boolean;
  town?: ((x: number, z: number) => boolean) | null;
  /** Only beds on the carriageway: the pits in the paving come with the street kit (dressing/pits/). */
  onlyBeds?: boolean;
}
export type PitKind = 'pit' | 'bed' | 'grate';
interface Line {
  ax: number;
  az: number;
  bx: number;
  bz: number;
}

const linesOf = (l: readonly number[]): Line[] => Array.from({ length: Math.max(0, l.length / 2 - 1) }, (_, i) => ({ ax: l[i * 2]!, az: l[i * 2 + 1]!, bx: l[i * 2 + 2]!, bz: l[i * 2 + 3]! }));

/** The nearest of the lines: metres, its way, and the way towards it. */
function nearest(of: Squares<Line>, x: number, z: number, far: number): { d: number; ux: number; uz: number; tx: number; tz: number } | null {
  let best: ReturnType<typeof nearest> = null;
  const seen = new Set<Line>();
  for (let i = of.of(x - far); i <= of.of(x + far); i++) for (let j = of.of(z - far); j <= of.of(z + far); j++) for (const s of of.in(i, j)) {
    if (seen.has(s)) continue;
    seen.add(s);
    const [dx, dz] = [s.bx - s.ax, s.bz - s.az];
    const l = Math.hypot(dx, dz);
    if (l < 0.05) continue;
    const f = Math.min(1, Math.max(0, ((x - s.ax) * dx + (z - s.az) * dz) / (l * l)));
    const [px, pz] = [s.ax + dx * f - x, s.az + dz * f - z];
    const d = Math.hypot(px, pz);
    if (d < far && (!best || d < best.d)) best = { d, ux: dx / l, uz: dz / l, tx: px / (d || 1), tz: pz / (d || 1) };
  }
  return best;
}

class Sheet {
  readonly pos: number[] = [];
  private nrm: number[] = [];
  private uv: number[] = [];
  private mask: number[] = [];
  private idx: number[] = [];

  /** Four corners in turn, seen from outside against the clock. */
  quad(p: readonly (readonly [number, number, number])[], n: readonly [number, number, number], uv: readonly (readonly [number, number])[], dirt: number): void {
    const k = this.pos.length / 3;
    p.forEach((q, i) => {
      this.pos.push(...q);
      this.nrm.push(...n);
      this.uv.push(...uv[i]!);
      this.mask.push(dirt, 1);
    });
    const [a, b, c] = p as [number, number, number][];
    // which way round is up (or out) is asked of the corners themselves
    const [ux, uy, uz, vx, vy, vz] = [b![0] - a![0], b![1] - a![1], b![2] - a![2], c![0] - a![0], c![1] - a![1], c![2] - a![2]];
    const out = (uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2];
    this.idx.push(...(out > 0 ? [k, k + 1, k + 2, k, k + 2, k + 3] : [k, k + 2, k + 1, k, k + 3, k + 2]));
  }

  done(kind: string): { kind: string; geometry: THREE.BufferGeometry }[] {
    return this.idx.length ? [{ kind, geometry: geometryOf({ position: [this.pos, 3], normal: [this.nrm, 3], uv: [this.uv, 2], uv1: [this.mask, 2] }, this.idx) }] : [];
  }
}

interface Pits {
  surfaces: Surface[];
  made: { kind: PitKind; x: number; z: number }[];
}
export const treePits = (q: PitInput): Pits => atOnce(digging(q));

export function* digging(q: PitInput): Steps<Pits> {
  const made: { kind: PitKind; x: number; z: number }[] = [];
  const [hard, road] = [new LyingOn(), new LyingOn()];
  for (const s of q.surfaces) {
    if (s.kind.endsWith('_edge')) continue;
    if (HARD.test(s.kind)) yield* hard.adding(s.geometry);
    else if (ROAD.test(s.kind)) yield* road.adding(s.geometry);
    yield;
  }
  const index = (lines: readonly { line: readonly number[] }[]): Squares<Line> => {
    const to = new Squares<Line>(8);
    for (const l of lines) for (const s of linesOf(l.line)) addTo(to, s);
    return to;
  };
  const [kerbs, roads] = [index(q.kerbs), index(q.roads)];
  const [earth, setts, stones, iron] = [new Sheet(), new Sheet(), new Sheet(), new Sheet()];
  const stands: { x: number; z: number; r: number }[] = [];
  for (const t of q.trees) {
    yield;
    const [onHard, onRoad] = [hard.at(t.x, t.z), road.at(t.x, t.z)];
    const kind: PitKind | null = onRoad > -Infinity && onRoad >= onHard ? 'bed' : onHard > -Infinity || q.yard?.(t.x, t.z) ? (q.town?.(t.x, t.z) ? 'grate' : 'pit') : null;
    if (!kind || (q.onlyBeds && kind !== 'bed')) continue;
    // two trunks at one place share a pit
    if (stands.some((s) => Math.hypot(s.x - t.x, s.z - t.z) < s.r)) continue;
    const by = nearest(kerbs, t.x, t.z, 9) ?? nearest(roads, t.x, t.z, 22) ?? { d: 99, ux: 1, uz: 0, tx: 0, tz: 1 };
    const { ux, uz } = by;
    /** Across the street, away from its kerb. */
    const s = by.tx * -uz + by.tz * ux > 0 ? -1 : 1;
    const [vx, vz] = [-uz * s, ux * s];
    const high = (x: number, z: number): number => {
      const [a, b] = [hard.at(x, z), road.at(x, z)];
      const h = Math.max(a, b);
      return h > -Infinity ? h : (q.heightAt(x, z) ?? t0);
    };
    const t0 = Math.max(onHard, onRoad) > -Infinity ? Math.max(onHard, onRoad) : (q.heightAt(t.x, t.z) ?? 0);
    const half = kind === 'grate' ? GRATE.half : kind === 'bed' ? BED.half : Math.min(HALF.most, Math.max(HALF.least, 0.35 + t.h * 0.05));
    const long = kind === 'grate' ? GRATE.half : kind === 'bed' ? BED.long : half * HALF.long;
    const rim = kind === 'pit' ? ROWS : kind === 'bed' ? BED.stone : 0.06;
    // on the kerb's side it ends behind the kerbstone; what is lost there it gains on the other
    const near = kind === 'bed' ? half : Math.min(half, by.d - KERB - rim);
    if (near < 0.1) continue; // a trunk in the kerb itself: the stones go round it already
    /** … and nowhere it goes on over lawn: how far the paving reaches. */
    const paved = (du: number, dv: number, most: number): number => {
      const is = (d: number): boolean => {
        const [x, z] = [t.x + ux * du * d + vx * dv * d, t.z + uz * du * d + vz * dv * d];
        return hard.at(x, z) > -Infinity || road.at(x, z) > -Infinity || (q.yard?.(x, z) ?? false);
      };
      let d = 0;
      while (d < most && is(d + 0.05)) d += 0.05;
      return Math.min(d, most);
    };
    const [far, left, right] = kind === 'bed' ? [half, long, long] : [[0, 1, half + (half - near) * 0.6], [-1, 0, long], [1, 0, long]].map(([du, dv, most]) => Math.max(0.15, paved(du!, dv!, most! + rim + 0.06) - rim - 0.06)) as [number, number, number];
    stands.push({ x: t.x, z: t.z, r: long + rim });
    made.push({ kind, x: t.x, z: t.z });
    const at = (u: number, v: number, up: number): [number, number, number] => {
      const [x, z] = [t.x + ux * u + vx * v, t.z + uz * u + vz * v];
      return [x, high(x, z) + up, z];
    };
    const flat = (to: Sheet, u0: number, u1: number, v0: number, v1: number, up: number, dirt: number, turn = false): void => {
      const n = Math.max(1, Math.ceil((u1 - u0) / 0.8));
      for (let i = 0; i < n; i++) {
        const [a, b] = [u0 + ((u1 - u0) * i) / n, u0 + ((u1 - u0) * (i + 1)) / n];
        const c = [[a, v0], [b, v0], [b, v1], [a, v1]] as const;
        to.quad(c.map(([u, v]) => at(u, v, up)), [0, 1, 0], c.map(([u, v]) => (turn ? [v + t.z, u + t.x] : [u + t.x, v + t.z])), dirt);
      }
    };
    flat(earth, -left, right, -near, far, kind === 'bed' ? BED.high - 0.03 : UP.earth, 0.2);
    if (kind === 'bed') {
      const wall = (u0: number, v0: number, u1: number, v1: number, nu: number, nv: number): void =>
        stones.quad([at(u0, v0, 0), at(u1, v1, 0), at(u1, v1, BED.high), at(u0, v0, BED.high)], [ux * nu + vx * nv, 0, uz * nu + vz * nv], [[0, 0], [0, Math.hypot(u1 - u0, v1 - v0)], [0.12, Math.hypot(u1 - u0, v1 - v0)], [0.12, 0]], 0.25);
      const [U, V0, V1, r] = [long + rim, -near - rim, far + rim, rim];
      flat(stones, -U, U, V0, V0 + r, BED.high, 0.15, true);
      flat(stones, -U, U, V1 - r, V1, BED.high, 0.15, true);
      flat(stones, -U, -U + r, V0 + r, V1 - r, BED.high, 0.15);
      flat(stones, U - r, U, V0 + r, V1 - r, BED.high, 0.15);
      wall(-U, V0, U, V0, 0, -1);
      wall(-U, V1, U, V1, 0, 1);
      wall(-U, V0, -U, V1, -1, 0);
      wall(U, V0, U, V1, 1, 0);
      continue;
    }
    const [frame, up] = kind === 'pit' ? [setts, UP.rows] : [iron, UP.rows + 0.004];
    flat(frame, -left - rim, right + rim, -near - rim, -near, up, 0.15);
    flat(frame, -left - rim, right + rim, far, far + rim, up, 0.15);
    flat(frame, -left - rim, -left, -near, far, up, 0.15);
    flat(frame, right, right + rim, -near, far, up, 0.15);
    if (kind !== 'grate') continue;
    const bars = (from: number, to: number, end0: number, end1: number, put: (a: number, b: number, c: number, d: number) => void): void => {
      for (let c = from + GRATE.apart; c < to - GRATE.bar; c += GRATE.apart) {
        const cut = Math.abs(c) < GRATE.hole ? Math.sqrt(GRATE.hole ** 2 - c * c) : 0;
        if (cut) {
          if (end0 < -cut) put(c, c + GRATE.bar, end0, -cut);
          if (end1 > cut) put(c, c + GRATE.bar, cut, end1);
        } else put(c, c + GRATE.bar, end0, end1);
      }
    };
    bars(-left, right, -near, far, (a, b, c, d) => iron.quad([at(a, c, up), at(b, c, up), at(b, d, up), at(a, d, up)], [0, 1, 0], [[a, c], [b, c], [b, d], [a, d]], 0.1));
    bars(-near, far, -left, right, (a, b, c, d) => iron.quad([at(c, a, up), at(d, a, up), at(d, b, up), at(c, b, up)], [0, 1, 0], [[c, a], [d, a], [d, b], [c, b]], 0.1));
  }
  return { surfaces: [...earth.done('worn_earth'), ...setts.done('pit_sett'), ...stones.done('kerb'), ...iron.done('iron')], made };
}
