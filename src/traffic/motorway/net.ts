// The lanes of the motorways as the traffic drives them: a line is one carriageway or slip road with lanes side by side,
// a place on it is metres along it and a lane. No three.js. The file comes from tools/traffic/motorway_lanes.py.

import type { Bounds, Vec3 } from '../../core/types';
import { grow, noBounds } from '../../world/lines';

export interface NetFile {
  /** The number each line has in the alignment file, which the signs speak of. */
  of?: number[];
  lines: {
    kind: string; ref: string | null; length: number; step: number;
    /** Centimetres, each as the difference to the one before. */
    x: number[]; z: number[]; y: number[];
    /** Right of the line to the middle of lane 0, and the width of a lane. */
    zero: number[]; width: number[];
    /** From these metres on: lanes lo … hi − 1, the limit in km/h (0 = none, −1 = not mapped). */
    lanes: [at: number, lo: number, hi: number, limit: number][];
    /** Does it begin, end at the older world? */
    open: [boolean, boolean];
  }[];
  /** This lane goes on as that one: line, metres, lane, line, metres, lane. */
  ways: [number, number, number, number, number, number][];
  /** Closed at the edge of the world: line, from, to in metres. */
  closed?: [number, number, number][];
}

export interface Way {
  from: Line;
  at: number;
  lane: number;
  to: Line;
  toAt: number;
  toLane: number;
}

export interface Line {
  id: number;
  link: boolean;
  /** Does it begin, end at the edge of the older world? */
  open: readonly [boolean, boolean];
  length: number;
  step: number;
  x: Float32Array;
  z: Float32Array;
  y: Float32Array;
  /** Metres right of the line where lane 0 has its middle, and how wide a lane is, at every point. */
  zero: Float32Array;
  width: Float32Array;
  /** Fastest in the bends, m/s, at every point; whoever comes to a slow one has braked before. */
  bend: Float32Array;
  /** Metres where the lanes change, and there: first lane, one past the last, limit in m/s (Infinity = none). */
  cuts: Float32Array;
  lo: Int8Array;
  hi: Int8Array;
  limit: Float32Array;
  /** Ways out of it and into it, by metres. */
  out: Way[];
  in: Way[];
  /** Sideways correction of a slip road's lanes where it runs into another line: from these points on, per lane. */
  shift: Map<number, Float32Array> | null;
}

export type Pose = Vec3;

/** Sideways acceleration one takes in a bend, m/s², and how one brakes for it. */
const SIDEWAYS = 2.6;
const GENTLE = 1.3;
/** Metres before its end (after its beginning) on which a slip road closes up to the lanes it runs into. */
const CLOSES = 160;

/** The speed at which one gets round the bend there. */
export const bendAt = (l: Line, s: number): number => l.bend[Math.min(l.bend.length - 1, Math.max(0, Math.round(s / l.step)))]!;

const unpack = (d: number[]): Float32Array => {
  const out = new Float32Array(d.length);
  let v = 0;
  for (let i = 0; i < d.length; i++) out[i] = (v += d[i]!) / 100;
  return out;
};

export class MotorwayNet {
  readonly lines: Line[] = [];
  readonly bytes: number;
  /** Number in the alignment file → place in `lines`. */
  readonly numbers: ReadonlyMap<number, number>;

  readonly closed: readonly [line: number, from: number, to: number][];

  constructor(file: NetFile) {
    this.closed = file.closed ?? [];
    this.numbers = new Map((file.of ?? []).map((n, k) => [n, k]));
    for (const [id, l] of file.lines.entries()) {
      const [x, z, y] = [unpack(l.x), unpack(l.z), unpack(l.y)];
      const n = x.length;
      const [zero, width, bend] = [unpack(l.zero), unpack(l.width), new Float32Array(n)];
      for (let k = 0; k < n; k++) {
        const [p, q] = [Math.max(0, k - 3), Math.min(n - 1, k + 3)];
        const m = (p + q) >> 1;
        const turn = Math.atan2(z[q]! - z[m]!, x[q]! - x[m]!) - Math.atan2(z[m]! - z[p]!, x[m]! - x[p]!);
        const bent = Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) / (((q - p) / 2) * l.step || 1);
        bend[k] = Math.min(90, Math.sqrt(SIDEWAYS / Math.max(bent, 1e-5)));
      }
      const cuts = l.lanes;
      this.lines.push({
        id, link: l.kind === 'link', open: l.open ?? [false, false], length: l.length, step: l.step, x, z, y, zero, width, bend,
        cuts: Float32Array.from(cuts, (c) => c[0]), lo: Int8Array.from(cuts, (c) => c[1]), hi: Int8Array.from(cuts, (c) => c[2]),
        limit: Float32Array.from(cuts, (c) => (c[3] > 0 ? c[3] / 3.6 : Infinity)), out: [], in: [], shift: null,
      });
    }
    for (const [a, at, lane, b, toAt, toLane] of file.ways) {
      const way: Way = { from: this.lines[a]!, at, lane, to: this.lines[b]!, toAt, toLane };
      way.from.out.push(way);
      way.to.in.push(way);
    }
    for (const l of this.lines) {
      l.out.sort((a, b) => a.at - b.at);
      l.in.sort((a, b) => a.toAt - b.toAt);
    }
    // twice round: what a slip road runs into may itself have a slow end
    for (let round = 0; round < 2; round++) for (const l of this.lines) this.slow(l);
    for (const l of this.lines) if (l.link) this.close(l);
    this.bytes = this.lines.reduce((n, l) => n + l.x.byteLength * 6 + l.cuts.byteLength * 2 + l.lo.byteLength * 2 + [...(l.shift?.values() ?? [])].reduce((m, s) => m + s.byteLength, 0), 0);
  }

  /** For whoever asks whether a road is one of these: a coarse map of where the lines run. */
  covers(): (x: number, z: number) => boolean {
    const map = new Set<number>();
    const key = (x: number, z: number): number => Math.floor(x / 24) * 100003 + Math.floor(z / 24);
    for (const l of this.lines) for (let k = 0; k < l.x.length; k++) map.add(key(l.x[k]!, l.z[k]!));
    return (x, z) => {
      for (const dx of [0, -9, 9]) for (const dz of [0, -9, 9]) if (map.has(key(x + dx, z + dz))) return true;
      return false;
    };
  }

  /** One arrives at the end of these lines no faster than `speed` m/s, and has braked before. */
  brake(ids: readonly number[], speed: number): void {
    for (const id of ids) {
      const b = this.lines[id]!.bend;
      b[b.length - 1] = Math.min(b[b.length - 1]!, speed);
    }
    for (let round = 0; round < 2; round++) for (const l of this.lines) this.slow(l);
  }

  private slow(l: Line): void {
    const end = l.out.filter((w) => w.at > l.length - 1);
    if (end.length) l.bend[l.bend.length - 1] = Math.min(l.bend[l.bend.length - 1]!, ...end.map((w) => bendAt(w.to, w.toAt)));
    for (let k = l.bend.length - 2; k >= 0; k--) l.bend[k] = Math.min(l.bend[k]!, Math.sqrt(l.bend[k + 1]! ** 2 + 2 * GENTLE * l.step));
  }

  /** The map leads a slip road to the middle of the carriageway; its cars come alongside the last lane instead. */
  private close(l: Line): void {
    const n = l.x.length;
    const reach = Math.min(CLOSES, l.length / 2);
    const [p, q] = [{ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }];
    for (const [ways, end] of [[l.out.filter((w) => w.at > l.length - 1), true], [l.in.filter((w) => w.toAt < 1), false]] as const) {
      for (const w of ways) {
        const [other, at, lane, own] = end ? [w.to, w.toAt, w.toLane, w.lane] : [w.from, w.at, w.lane, w.toLane];
        l.shift ??= new Map();
        let shift = l.shift.get(own);
        if (!shift) l.shift.set(own, (shift = new Float32Array(n)));
        const total = this.sideOf(other, at, lane) - this.sideOf(l, end ? l.length : 0, own);
        for (let i = 0; i * l.step <= reach; i++) {
          const k = end ? n - 1 - i : i;
          const far = i * l.step;
          this.at(l, k * l.step, this.sideOf(l, k * l.step, own) - shift[k]!, p);
          // sideways from the lane it runs into, measured there; before the other line begins (after it ends) only eased
          const s = end ? at - far : at + far;
          let want = total * (1 - smooth(far / Math.min(80, reach)));
          if (s > 0 && s < other.length) {
            this.at(other, s, this.sideOf(other, s, lane), q);
            const [dx, dz] = this.along(other, s);
            const right = -dz * (p.x - q.x) + dx * (p.z - q.z);
            // it comes from the right, or from the left; nearer than its lane it does not get
            want = total > 0 ? Math.max(0, -right) : Math.min(0, -right);
          }
          shift[k] = want;
        }
      }
    }
  }

  /** Unit direction of the line there. */
  private along(l: Line, s: number): [number, number] {
    const k = Math.max(0, Math.min(l.x.length - 2, Math.floor(s / l.step)));
    const [dx, dz] = [l.x[k + 1]! - l.x[k]!, l.z[k + 1]! - l.z[k]!];
    const len = Math.hypot(dx, dz) || 1;
    return [dx / len, dz / len];
  }

  /** Metres right of the line where the middle of a lane is. */
  sideOf(l: Line, s: number, lane: number): number {
    const u = Math.max(0, Math.min(l.x.length - 1.001, s / l.step));
    const k = Math.floor(u);
    const f = u - k;
    const a = l.zero[k]! + lane * l.width[k]!;
    const b = l.zero[k + 1]! + lane * l.width[k + 1]!;
    const shift = l.shift?.get(lane);
    return a + (b - a) * f + (shift ? shift[k]! + (shift[k + 1]! - shift[k]!) * f : 0);
  }

  /** The place `side` metres right of the line, `s` metres along it; beyond its ends straight on. */
  at(l: Line, s: number, side: number, out: Pose): void {
    const last = l.x.length - 1;
    const u = s / l.step;
    const k = Math.max(0, Math.min(last - 1, Math.floor(u)));
    const f = u - k;
    const g = Math.max(0, Math.min(1, f));
    const [dx, dz] = [l.x[k + 1]! - l.x[k]!, l.z[k + 1]! - l.z[k]!];
    // the direction turns evenly between the points, or a car far from the line would jerk at each of them
    const j = f < 0.5 ? Math.max(0, k - 1) : Math.min(last - 1, k + 1);
    const t = f < 0.5 ? 0.5 - g : g - 0.5;
    const nx = dx + (l.x[j + 1]! - l.x[j]! - dx) * t;
    const nz = dz + (l.z[j + 1]! - l.z[j]! - dz) * t;
    const len = Math.hypot(nx, nz) || 1;
    out.x = l.x[k]! + dx * f - (nz / len) * side;
    out.z = l.z[k]! + dz * f + (nx / len) * side;
    out.y = l.y[k]! + (l.y[k + 1]! - l.y[k]!) * g;
  }

  /** Which stretch of equal lanes. */
  cut(l: Line, s: number): number {
    let i = l.cuts.length - 1;
    while (i > 0 && l.cuts[i]! > s) i--;
    return i;
  }

  private boxes: Bounds[] = [];

  private boxOf(l: Line): Bounds {
    let b = this.boxes[l.id];
    if (!b) {
      b = this.boxes[l.id] = noBounds();
      for (let k = 0; k < l.x.length; k++) grow(b, l.x[k]!, l.z[k]!);
    }
    return b;
  }

  /** The nearest place on the line within `reach` metres; metres along it, or −1. `from` = where to look first. */
  nearest(l: Line, x: number, z: number, reach: number): number {
    // points stand close enough together that every eighth finds the stretch
    const skip = 8;
    // most who ask are in the town, far from every line
    const more = reach + skip * l.step;
    const b = this.boxOf(l);
    if (x < b.x0 - more || x > b.x1 + more || z < b.z0 - more || z > b.z1 + more) return -1;
    let [best, at] = [reach * reach, -1];
    const n = l.x.length;
    let [near, k0] = [Infinity, 0];
    for (let k = 0; k < n; k += skip) {
      const d = (l.x[k]! - x) ** 2 + (l.z[k]! - z) ** 2;
      if (d < near) [near, k0] = [d, k];
    }
    if (near > more ** 2) return -1;
    for (let k = Math.max(0, k0 - skip); k < Math.min(n - 1, k0 + skip); k++) {
      const [dx, dz] = [l.x[k + 1]! - l.x[k]!, l.z[k + 1]! - l.z[k]!];
      const f = Math.max(0, Math.min(1, ((x - l.x[k]!) * dx + (z - l.z[k]!) * dz) / (dx * dx + dz * dz || 1)));
      const d = (l.x[k]! + dx * f - x) ** 2 + (l.z[k]! + dz * f - z) ** 2;
      if (d < best) [best, at] = [d, (k + f) * l.step];
    }
    return at;
  }
}

const smooth = (t: number): number => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
