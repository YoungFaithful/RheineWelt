// The way of the ships: a line down the middle of the Rhine (region content `ships/fairway.json`). A place on it is `s` =
// metres downstream from its start, and `d` = metres to the right of it for somebody who looks downstream. No three.js.
import { riverRise } from './level';

export interface FairwayFile {
  step: number;
  x: readonly number[];
  z: readonly number[];
  /** Height of the water's surface as surveyed. */
  y: readonly number[];
  /** Metres to the banks. */
  right: readonly number[];
  left: readonly number[];
}

export interface Spot {
  x: number;
  y: number;
  z: number;
  /** Downstream there, length 1. */
  tx: number;
  tz: number;
}

/** Metres from the middle to the lanes: downstream traffic keeps to the right bank's side, upstream traffic to the left's. */
export const LANE = 45;

export class Fairway {
  readonly length: number;

  private lanes: Record<1 | -1, number[]>;

  constructor(private f: FairwayFile) {
    this.length = (f.x.length - 1) * f.step;
    // the lanes, evened out over some 300 m: a long ship does not follow every groyne
    const even = (room: readonly number[]): number[] => {
      const want = room.map((r) => Math.min(LANE, r * 0.4));
      const n = Math.round(300 / f.step);
      const near = want.map((_, i) => Math.min(...want.slice(Math.max(0, i - n), i + n + 1)));
      const soft = (l: number[]): number[] => l.map((_, i) => { const q = l.slice(Math.max(0, i - n / 2), i + n / 2 + 1); return q.reduce((a, b) => a + b, 0) / q.length; });
      return soft(soft(near));
    };
    this.lanes = { 1: even(f.right), [-1]: even(f.left) } as Record<1 | -1, number[]>;
  }

  private mix(list: readonly number[], s: number): number {
    const u = Math.max(0, Math.min(list.length - 1.001, s / this.f.step));
    const i = Math.floor(u);
    return list[i]! + (list[i + 1]! - list[i]!) * (u - i);
  }

  at(s: number, d = 0): Spot {
    const h = this.f.step;
    const c = Math.max(h, Math.min(this.length - h, s));
    const [ax, az, bx, bz] = [this.mix(this.f.x, c - h), this.mix(this.f.z, c - h), this.mix(this.f.x, c + h), this.mix(this.f.z, c + h)];
    const l = Math.hypot(bx - ax, bz - az) || 1;
    const [tx, tz] = [(bx - ax) / l, (bz - az) / l];
    return { x: this.mix(this.f.x, s) - tz * d, y: this.mix(this.f.y, s) + riverRise(), z: this.mix(this.f.z, s) + tx * d, tx, tz };
  }

  /** Metres to the bank there, on the right or on the left. */
  room(s: number, side: 1 | -1): number {
    return this.mix(side > 0 ? this.f.right : this.f.left, s);
  }

  /** The lane for a direction (1 = downstream): `d` there. Narrower where the river is. */
  lane(s: number, dir: 1 | -1): number {
    return dir * this.mix(this.lanes[dir], s);
  }

  nearest(x: number, z: number): { s: number; d: number; away: number } {
    const { x: xs, z: zs, step } = this.f;
    let [best, i] = [Infinity, 0];
    for (let k = 0; k < xs.length; k++) {
      const q = (xs[k]! - x) ** 2 + (zs[k]! - z) ** 2;
      if (q < best) [best, i] = [q, k];
    }
    let s = i * step;
    // along the line to the foot of the point
    for (let k = 0; k < 3; k++) {
      const p = this.at(s);
      s = Math.max(0, Math.min(this.length, s + (x - p.x) * p.tx + (z - p.z) * p.tz));
    }
    const p = this.at(s);
    return { s, d: (z - p.z) * p.tx - (x - p.x) * p.tz, away: Math.hypot(x - p.x, z - p.z) };
  }
}
