// Draws the paved areas of square.ts: setts with darker bands that fan out from the tower, its rings, the edge of the quay, benches.
import type { BoxCollision } from '../../core/types';
import { compassToHeading } from '../../core/coords';
import { P, plain, wood } from './build';
import type { Paint, Shape, V } from './shape';
import { stretches, type Taken } from './plan';
import { banks } from './bank';
import { benches, type Area } from './square';

const DARK: Paint = { ...P.setts, size: 1.1, colour: [0.5, 0.5, 0.52] };
const SETTS: Paint = P.fans;

/** `back` = from the world into the frame of the mesh. */
export function buildArea(m: Shape, a: Area, back: (v: V) => V): void {
  m.warp = back;
  const paint = a.data.paint === 'setts' ? SETTS : a.data.paint === 'walk' ? P.gravel : P.asphalt;
  for (const p of a.paved.values()) for (let i = 0; i < p.length; i += 9) m.tri([p[i]!, p[i + 1]!, p[i + 2]!], [p[i + 3]!, p[i + 4]!, p[i + 5]!], [p[i + 6]!, p[i + 7]!, p[i + 8]!], paint);
  if (a.data.tower) bands(m, a, a.data.tower);
  if (a.data.marks) marks(m, a, a.data.marks);
  const edge = a.shore();
  if (edge) shore(m, a, edge);
}

function bands(m: Shape, a: Area, t: NonNullable<Area['data']['tower']>): void {
  const on = (x: number, z: number): V | null => {
    const y = a.inside(x, z) ? a.heightAt(x, z) : null;
    return y === null ? null : [x, y + 0.018, z];
  };
  const strip = (at: (k: number, side: number) => [number, number], n: number): void => {
    for (let k = 0; k < n; k++) {
      const q = [on(...at(k, -1)), on(...at(k, 1)), on(...at(k + 1, 1)), on(...at(k + 1, -1))];
      if (q.every((v) => v)) {
        const [b, c, d, e] = q as [V, V, V, V];
        // whichever way round is seen from above
        if ((c[2] - b[2]) * (d[0] - b[0]) - (c[0] - b[0]) * (d[2] - b[2]) > 0) m.quad(b, c, d, e, DARK);
        else m.quad(e, d, c, b, DARK);
      }
    }
  };
  for (const deg of t.bands) {
    const [x, z] = [Math.sin((deg * Math.PI) / 180), -Math.cos((deg * Math.PI) / 180)];
    strip((k, side) => [t.x + x * (t.from + k) - z * side * 0.2, t.z + z * (t.from + k) + x * side * 0.2], 64);
  }
  for (const r of t.rings) {
    const n = Math.round(r * 5);
    strip((k, side) => {
      const w = (k / n) * 2 * Math.PI;
      return [t.x + Math.cos(w) * (r + side * 0.22), t.z + Math.sin(w) * (r + side * 0.22)];
    }, n);
  }
}

/** The cycle path and the joints across a promenade, laid on the paving. */
function marks(m: Shape, a: Area, { bank, path, joints }: NonNullable<Area['data']['marks']>): void {
  const b = banks().find((q) => q.data.id === bank)!;
  const at = (s: number, d: number, up: number): V | null => {
    const p = b.at(s, d);
    const y = a.inside(p.x, p.z) ? a.heightAt(p.x, p.z) : null;
    return y === null ? null : [p.x, y + up, p.z];
  };
  const lay = (s0: number, s1: number, d0: number, d1: number, up: number, paint: Paint, lean = 0): void => {
    // a corner out to the river, one to the houses: seen from above
    const q = [at(s0, d0, up), at(s1, d0, up), at(s1 + lean, d1, up), at(s0 + lean, d1, up)];
    if (q.every((v) => v)) m.quad(q[0]!, q[1]!, q[2]!, q[3]!, paint);
  };
  const [near, far] = path as [number, number];
  const red: Paint = { ...P.asphalt, colour: [0.62, 0.36, 0.29] };
  const white = plain('#d9d7cf');
  const wide = 5;
  for (let s = 0; s + 1 <= b.length; s++) {
    for (let k = 0; k < wide; k++) lay(s, s + 1, near + ((far - near) * k) / wide, near + ((far - near) * (k + 1)) / wide, 0.016, red);
    for (const d of [near, far]) lay(s, s + 1, d + 0.06, d - 0.06, 0.024, white);
    if (s % 4 < 2) lay(s, s + 1, (near + far) / 2 + 0.05, (near + far) / 2 - 0.05, 0.024, white);
  }
  const { from, to, step, lean } = joints;
  const n = Math.ceil(Math.abs(to - from));
  for (let s = 1; s < b.length; s += step) for (let k = 0; k < n; k++) {
    const [d0, d1] = [from + ((to - from) * k) / n, from + ((to - from) * (k + 1)) / n];
    lay(s + (lean * k) / n, s + 0.32 + (lean * k) / n, d0, d1, 0.014, DARK, lean / n);
  }
}

/** Edge stones, railing and the stones of the bank, from north to south; the river lies in the west. */
function shore(m: Shape, a: Area, e: NonNullable<ReturnType<Area['shore']>>): void {
  const l = Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1]);
  const [tx, tz] = [(e.b[0] - e.a[0]) / l, (e.b[1] - e.a[1]) / l];
  const top = (s: number): number => a.heightAt(e.a[0] + tx * s, e.a[1] + tz * s)!;
  const at = (s: number, h: number, d: number): V => [e.a[0] + tx * s - tz * d, h, e.a[1] + tz * s + tx * d];
  const steel = plain('#767d80');
  const n = Math.round(e.rocks / 1.5);
  const stones = (s: number, k: number): V => {
    const p = a.bank(s / l, (e.rocks * k) / n);
    return [p.x, k ? Math.min(top(s) - 0.35, p.y + 0.25) : top(s) - 0.3, p.z];
  };
  for (const [s0, s1] of stretches(0, l, [], 2.4)) {
    const [y0, y1] = [top(s0), top(s1)];
    m.quad(at(s0, y0 + 0.1, 0), at(s1, y1 + 0.1, 0), at(s1, y1 + 0.1, -0.55), at(s0, y0 + 0.1, -0.55), P.ashlar);
    m.quad(at(s1, y1 - 0.05, -0.55), at(s0, y0 - 0.05, -0.55), at(s0, y0 + 0.1, -0.55), at(s1, y1 + 0.1, -0.55), P.ashlar);
    m.quad(at(s0, y0 - 0.5, 0), at(s1, y1 - 0.5, 0), at(s1, y1 + 0.1, 0), at(s0, y0 + 0.1, 0), P.ashlar);
    for (const h of [0.35, 0.65, 1]) m.rod(at(s0, y0 + h, -0.28), at(s1, y1 + h, -0.28), h === 1 ? 0.03 : 0.018, steel, h === 1 ? 6 : 4);
    m.rod(at(s0, y0, -0.28), at(s0, y0 + 1, -0.28), 0.026, steel, 5);
    for (let k = 0; k < n; k++) m.quad(stones(s0, k + 1), stones(s1, k + 1), stones(s1, k), stones(s0, k), P.rocks, 0, [s0 / P.rocks.size, (k + 1) / 2.27, s1 / P.rocks.size, k / 2.27]);
  }
}

/** Those that stand: not where an event has the place. */
const standing = (taken: Taken | null): [number, number, number][] => (benches as [number, number, number][]).filter(([x, z]) => !taken?.(x, z));

/** Benches with a back; they look to their compass direction. */
export function buildBenches(m: Shape, a: Area, back: (v: V) => V, taken: Taken | null = null): void {
  const w = wood('#9a6b43');
  const steel = plain('#3a3f42');
  for (const [x, z, to] of standing(taken)) {
    const y = a.heightAt(x, z);
    if (y === null) continue;
    const h = compassToHeading(to);
    const [c, n] = [Math.cos(h), Math.sin(h)];
    // heading 0 looks to −z
    m.warp = ([p, q, r]) => back([x - p * c - r * n, y + q, z + p * n - r * c]);
    m.block(-0.9, 0.9, -0.22, 0.2, [0.42, 0.42], [0.46, 0.46], w, '');
    m.block(-0.9, 0.9, -0.3, -0.26, [0.56, 0.56], [0.86, 0.86], w, '');
    for (const e of [-0.7, 0.7]) m.box(e, 0, -0.05, 0.07, 0.42, 0.4, steel, 'ut'), m.box(e, 0.42, -0.25, 0.05, 0.4, 0.03, steel, 'ut');
  }
}

export const benchSolids = (a: Area, taken: Taken | null = null): BoxCollision[] =>
  standing(taken).filter(([x, z]) => a.inside(x, z)).map(([x, z, to]) => ({ x, z, y0: (a.heightAt(x, z) ?? 0) - 0.1, y1: (a.heightAt(x, z) ?? 0) + 0.45, hx: 0.9, hz: 0.25, rotation: compassToHeading(to) }));
