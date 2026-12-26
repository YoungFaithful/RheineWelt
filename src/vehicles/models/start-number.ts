// A start number as cuts for shell.ts: a white disc and black digits made of short bars. Only racing cars have one.
import type * as THREE from 'three';
import { oval, strip, type Cut, type Face, type P2 } from '../shell';

/** Middle line of each digit, 0..0.6 wide and 0..1 high. */
const DIGITS: Record<string, readonly P2[]> = {
  2: [[0.02, 0.76], [0.1, 0.93], [0.3, 1], [0.5, 0.92], [0.58, 0.74], [0.5, 0.52], [0.02, 0], [0.6, 0]],
  3: [[0.03, 0.86], [0.27, 1], [0.52, 0.9], [0.55, 0.68], [0.3, 0.53], [0.55, 0.38], [0.58, 0.16], [0.3, 0], [0.02, 0.13]],
};

/** `along` = the way one reads and the way up, on the face's own axes; `high` = metres of the digits. */
export function startNumber(text: string, o: { face: Face; at: P2; along: P2; up: P2; high: number; disc: number; only?: 1 | -1; white: THREE.Material; black: THREE.Material }): Cut[] {
  const { face, only, at, high } = o;
  const cut = (shape: readonly P2[], mat: THREE.Material): Cut => (only ? { face, shape, mat, only } : { face, shape, mat });
  const out: Cut[] = [cut(oval(at[0], at[1], o.disc, o.disc, 28), o.white)];
  const [step, thick] = [0.78, 0.17];
  const wide = (text.length - 1) * step + 0.6;
  [...text].forEach((c, k) => {
    const line = DIGITS[c]!.map(([u, v]): P2 => {
      const [a, b] = [(u + k * step - wide / 2) * high, (v - 0.5) * high];
      return [at[0] + o.along[0] * a + o.up[0] * b, at[1] + o.along[1] * a + o.up[1] * b];
    });
    line.forEach((p, i) => {
      if (i) out.push(cut(strip(line[i - 1]!, p, thick * high), o.black));
      if (i && i + 1 < line.length) out.push(cut(oval(p[0], p[1], thick * high * 0.5, thick * high * 0.5, 10), o.black));
    });
  });
  return out;
}
