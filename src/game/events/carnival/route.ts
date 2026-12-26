// The way of a parade: a line through the streets with round corners, measured in metres. No three.js in here.

export interface OnRoute {
  x: number;
  z: number;
  /** Radians, 0 = −z, positive to the left, as everywhere. */
  heading: number;
}

/** Metres between two points of the finished line. */
const STEP = 1;

export class Route {
  readonly length: number;
  private xs: number[] = [];
  private zs: number[] = [];

  /** `line` = corners [x, z]; each is cut off `round` metres before it, or half way to the next one. */
  constructor(line: readonly (readonly number[])[], round = 9) {
    const fine: [number, number][] = [[line[0]![0]!, line[0]![1]!]];
    for (let i = 1; i < line.length - 1; i++) {
      const [a, b, c] = [line[i - 1]!, line[i]!, line[i + 1]!];
      const cut = (o: readonly number[]): [number, number] => {
        const l = Math.hypot(o[0]! - b[0]!, o[1]! - b[1]!);
        const k = Math.min(round, l / 2) / l;
        return [b[0]! + (o[0]! - b[0]!) * k, b[1]! + (o[1]! - b[1]!) * k];
      };
      const [p, q] = [cut(a), cut(c)];
      for (let k = 0; k <= 8; k++) {
        const t = k / 8;
        const [u, v, w] = [(1 - t) ** 2, 2 * t * (1 - t), t * t];
        fine.push([p[0] * u + b[0]! * v + q[0] * w, p[1] * u + b[1]! * v + q[1] * w]);
      }
    }
    fine.push([line[line.length - 1]![0]!, line[line.length - 1]![1]!]);
    // the same line again, with a point every metre
    let left = 0;
    for (let i = 1; i < fine.length; i++) {
      const [[ax, az], [bx, bz]] = [fine[i - 1]!, fine[i]!];
      const l = Math.hypot(bx - ax, bz - az);
      let d = left;
      for (; d < l; d += STEP) {
        this.xs.push(ax + ((bx - ax) * d) / l);
        this.zs.push(az + ((bz - az) * d) / l);
      }
      left = d - l;
    }
    this.length = (this.xs.length - 1) * STEP;
  }

  /** `side` metres to the right of the line. Before the start and behind the end it goes straight on. */
  at(metres: number, side = 0): OnRoute {
    const n = this.xs.length;
    const i = Math.max(0, Math.min(n - 2, Math.floor(metres / STEP)));
    const f = metres / STEP - i;
    const way = (k: number): number => {
      const [a, b] = [Math.max(0, k - 1), Math.min(n - 1, k + 1)];
      return Math.atan2(-(this.xs[b]! - this.xs[a]!), -(this.zs[b]! - this.zs[a]!));
    };
    const [one, two] = [way(i), way(i + 1)];
    const heading = one + Math.atan2(Math.sin(two - one), Math.cos(two - one)) * Math.max(0, Math.min(1, f));
    return {
      x: this.xs[i]! + (this.xs[i + 1]! - this.xs[i]!) * f + Math.cos(heading) * side,
      z: this.zs[i]! + (this.zs[i + 1]! - this.zs[i]!) * f - Math.sin(heading) * side,
      heading,
    };
  }

  /** The nearest place of the line: metres along it, and metres beside it. */
  near(x: number, z: number): { metres: number; off: number } {
    let [best, off] = [0, Infinity];
    for (let i = 0; i < this.xs.length; i++) {
      const d = Math.hypot(this.xs[i]! - x, this.zs[i]! - z);
      if (d < off) [best, off] = [i, d];
    }
    return { metres: best * STEP, off };
  }
}
