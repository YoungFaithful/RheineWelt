// The undersides of the bridges as they are drawn. What the map knows of a bridge is its road and the ways on it: how deep its
// beams hang down, and the bridges somebody built by hand, are only in `bridges.glb`. Pure; read in the worker of the street kit.
import { eachRoadTriangle } from '../dressing/surface-map';
import { Squares } from '../lines';

/** What a bridge is made of, by the kinds of `bridges.glb`. Its roads and its ballast too: some decks are drawn without an underside. Not the rails, sleepers and railings on top. */
const CARRIES = /^(soffit|concrete|concrete_light|fascia_blue|steel_red|steel_dark|ballast|(road|pave|path|drive|verge|bank|gutter)_.*)$/;
/** x, z of three corners and their heights, one after the other. */
const EACH = 9;
/** Walls and columns stand: seen from below they have no width, square metres. */
const STANDS = 1e-4;

/** The lying surfaces in the files of a tile's bridges. */
export function beamsIn(files: readonly ArrayBuffer[], kinds = CARRIES): Float32Array {
  const out: number[] = [];
  for (const f of files) eachRoadTriangle(f, (_, t, h) => {
    const wide = (t[2]! - t[0]!) * (t[5]! - t[1]!) - (t[4]! - t[0]!) * (t[3]! - t[1]!);
    if (Math.abs(wide) > STANDS) out.push(...t, ...h);
  }, kinds);
  return Float32Array.from(out);
}

export class Beams {
  private squares = new Squares<number>(4);
  private all: Float32Array;

  constructor(lists: readonly Float32Array[]) {
    this.all = new Float32Array(lists.reduce((n, l) => n + l.length, 0));
    let at = 0;
    for (const l of lists) {
      this.all.set(l, at);
      at += l.length;
    }
    const q = this.all;
    for (let i = 0; i < q.length; i += EACH) this.squares.add(Math.min(q[i]!, q[i + 2]!, q[i + 4]!), Math.max(q[i]!, q[i + 2]!, q[i + 4]!), Math.min(q[i + 1]!, q[i + 3]!, q[i + 5]!), Math.max(q[i + 1]!, q[i + 3]!, q[i + 5]!), i);
  }

  /** The lowest surface over a point that lies higher than `from`; Infinity = open sky. */
  over(x: number, z: number, from: number): number {
    const q = this.all;
    let low = Infinity;
    for (const i of this.squares.in(this.squares.of(x), this.squares.of(z))) {
      const [ax, az, bx, bz, cx, cz] = [q[i]!, q[i + 1]!, q[i + 2]!, q[i + 3]!, q[i + 4]!, q[i + 5]!];
      const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d;
      const v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
      if (u < -1e-3 || v < -1e-3 || u + v > 1.001) continue;
      const y = u * q[i + 6]! + v * q[i + 7]! + (1 - u - v) * q[i + 8]!;
      if (y > from && y < low) low = y;
    }
    return low;
  }
}
