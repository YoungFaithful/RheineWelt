// What is solid in the hall: floor, stands, parapets, stage, barriers, towers. Triangles in the hall's frame, no three.js.
// The rows are one slope each: steps of 0.42 and 0.56 m are too high for the walker, and a slope does not shake the camera.
import { CROWN, STEPS, WALK, type Door } from './doors';
import { BLIND, STAGE, TIERS, TOWERS, along, round, type Tier } from './plan';

type P = [number, number, number];
/** Barriers on the floor stop somebody who jumps (1.1 m) although they look lower. */
const GUARD = 2.4;
/** The same at the edge of a tier: who runs down the rows and jumps passes 3.8 m over it. */
const EDGE = 4.5;

/** Where one arrives who comes through a door: on the stands at the upper end of the rows: the camera has the walk
 * behind him. `tilt`: how far it looks down (radians), so that the stage is seen over his head and not behind it. */
export function arrival(d: Door): { x: number; y: number; z: number; tilt: number } {
  if (d.where === 'floor') return { x: d.x, y: d.y, z: d.z, tilt: 0.12 };
  const t = TIERS[d.where === 'lower' ? 0 : 1]!;
  const off = t.from + t.rows * t.depth - 1.2;
  const p = along(off, ((d.k + 0.5) / STEPS) * round(off));
  return { x: p.x, y: slope(t, off), z: p.z, tilt: d.where === 'lower' ? 0.42 : 0.5 };
}

/** Height of the slope over a tier, `off` metres outside the inner edge: through the middle of every step. */
export const slope = (t: Tier, off: number): number => t.base + ((off - t.from) / t.depth - 0.5) * t.rise;

export function walls(): { vertices: Float32Array; indices: Uint32Array } {
  const at: number[] = [];
  const index: number[] = [];
  const quad = (...p: [P, P, P, P]): void => {
    const n = at.length / 3;
    for (const q of p) at.push(...q);
    index.push(n, n + 1, n + 2, n, n + 2, n + 3);
  };
  const ring = (o0: number, y0: number, o1: number, y1: number): void => {
    const p = (off: number, i: number, y: number): P => {
      const s = along(off, (i / STEPS) * round(off));
      return [s.x, y, s.z];
    };
    for (let k = 0; k < STEPS; k++) quad(p(o0, k, y0), p(o0, k + 1, y0), p(o1, k + 1, y1), p(o1, k, y1));
  };
  const wall = (a: readonly [number, number], b: readonly [number, number], high: number, low = 0): void => quad([a[0], low, a[1]], [b[0], low, b[1]], [b[0], high, b[1]], [a[0], high, a[1]]);
  const box = (x: number, z: number, hx: number, hz: number, high: number): void => {
    const c: [number, number][] = [[x - hx, z - hz], [x + hx, z - hz], [x + hx, z + hz], [x - hx, z + hz]];
    c.forEach((p, i) => wall(p, c[(i + 1) % 4]!, high));
    quad([x - hx, high, z - hz], [x + hx, high, z - hz], [x + hx, high, z + hz], [x - hx, high, z + hz]);
  };

  quad([-41, 0, -61], [41, 0, -61], [41, 0, 61], [-41, 0, 61]);
  const [low, high] = [TIERS[0]!, TIERS[1]!];
  ring(0, 0, 0, low.base + EDGE);
  ring(0, slope(low, 0), WALK.from, slope(low, WALK.from));
  ring(WALK.from, WALK.y, WALK.wall, WALK.y);
  ring(WALK.wall, WALK.y - 0.5, WALK.wall, high.base - 1.4);
  ring(high.from, high.base - 1.4, WALK.wall, high.base - 1.4);
  ring(high.from, high.base - 1.4, high.from, high.base + EDGE);
  ring(high.from, slope(high, high.from), CROWN.from, slope(high, CROWN.from));
  ring(CROWN.from, CROWN.y, CROWN.wall, CROWN.y);
  ring(CROWN.wall, CROWN.y - 0.5, CROWN.wall, CROWN.y + 5);
  // the rows behind the cloth beside the stage are closed
  for (const side of [-1, 1]) wall([side * 39, BLIND + 0.5], [side * 81, BLIND + 0.5], CROWN.y + 5);

  const { half, back, front, height, walk } = STAGE;
  box(0, (back + front) / 2, half, (front - back) / 2, height + GUARD);
  for (const side of [-1, 1]) {
    const line: [number, number][] = [[side * 41, front + 2.1], [side * 3.8, front + 2.1], [side * 3.8, walk.end - 4], [side * 5.7, walk.end], [side * 4, walk.end + 4], [0, walk.end + 5.7]];
    line.slice(1).forEach((p, i) => wall(line[i]!, p, GUARD));
  }
  for (const t of TOWERS) box(t.x, t.z, t.hx, t.hz, 4);
  return { vertices: Float32Array.from(at), indices: Uint32Array.from(index) };
}
