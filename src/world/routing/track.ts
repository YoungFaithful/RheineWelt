// A route and how far along it the player is. One of these per goal, shared by everything that
// shows the way: radar, full map and the arrows on the ground.
import type { RouteResult } from '../../core/types';

export interface Ground {
  x: number;
  z: number;
}
export interface TrackPoint extends Ground {
  y?: number | null;
}
/** A stretch of the drawn line. `dashed`: walked after getting out, or across open ground. */
export interface TrackPiece {
  points: Ground[];
  dashed: boolean;
}

export class RouteTrack {
  readonly length: number;
  /** Metres from the beginning, per point. */
  readonly at: number[] = [];
  private done = 0;
  private index = 0;
  private here: Ground;

  /** `cuts`: index of the points where the line changes between drawn through and dashed. */
  constructor(
    readonly points: readonly TrackPoint[],
    private readonly cuts: readonly { from: number; dashed: boolean }[] = [{ from: 0, dashed: false }],
  ) {
    let s = 0;
    points.forEach((p, i) => this.at.push((s += i ? Math.hypot(p.x - points[i - 1]!.x, p.z - points[i - 1]!.z) : 0)));
    this.length = s;
    this.here = points[0] ?? { x: 0, z: 0 };
  }

  static of(route: RouteResult): RouteTrack {
    const points: TrackPoint[] = [];
    const cuts: { from: number; dashed: boolean }[] = [];
    const main = route.parts.find((p) => !p.across)?.profile;
    for (const part of route.parts) {
      cuts.push({ from: Math.max(0, points.length - 1), dashed: part.across || part.profile !== main });
      for (const p of part.points) {
        const last = points[points.length - 1];
        if (!last || Math.hypot(last.x - p.x, last.z - p.z) > 0.01) points.push(p);
      }
    }
    return new RouteTrack(points, cuts);
  }

  /** Metres already behind. */
  get progress(): number {
    return this.done;
  }

  /** The player moved: returns the metres between the player and the route. */
  follow(p: Ground): number {
    let best = Infinity;
    let found = { s: this.done, index: this.index, here: this.here };
    for (let i = 0; i + 1 < this.points.length; i++) {
      // not far ahead, so that a way that crosses itself stays in order
      if (this.at[i + 1]! < this.done - 15) continue;
      if (this.at[i]! > this.done + 60) break;
      const a = this.points[i]!;
      const b = this.points[i + 1]!;
      const len = this.at[i + 1]! - this.at[i]!;
      const t = len ? Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.z - a.z) * (b.z - a.z)) / (len * len))) : 0;
      const here = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
      const d = Math.hypot(here.x - p.x, here.z - p.z);
      if (d < best) {
        best = d;
        found = { s: this.at[i]! + len * t, index: i, here };
      }
    }
    this.done = found.s;
    this.index = found.index;
    this.here = found.here;
    return best;
  }

  /** The part still ahead. */
  rest(): Ground[] {
    return this.points.length ? [this.here, ...this.points.slice(this.index + 1)] : [];
  }

  /** The part still ahead, cut where it changes between drawn through and dashed. */
  pieces(): TrackPiece[] {
    const out: TrackPiece[] = [];
    this.cuts.forEach((c, k) => {
      const to = this.cuts[k + 1]?.from ?? this.points.length - 1;
      if (to <= this.index && k + 1 < this.cuts.length) return;
      const from = Math.max(c.from, this.index + 1);
      const points: Ground[] = c.from <= this.index ? [this.here] : [];
      points.push(...this.points.slice(from, to + 1));
      if (points.length > 1) out.push({ points, dashed: c.dashed });
    });
    return out;
  }

  left(): number {
    return this.length - this.done;
  }
}
