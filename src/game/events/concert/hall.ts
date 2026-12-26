// The building from the inside: floor, two tiers of rows, boxes between them, wall, closed roof with its girders.
import type * as THREE from 'three';
import type { Rgb } from './light';
import { BACK, BLIND, ROOF, TIERS, along, random, round, type Tier } from './plan';
import { DOORS, STEPS } from './doors';
import { Solid } from './solid';

const CONCRETE: Rgb = [0.34, 0.33, 0.32];
const STEEL: Rgb = [0.11, 0.11, 0.12];
const DARK: Rgb = [0.05, 0.05, 0.055];
const FLOOR: Rgb = [0.12, 0.12, 0.125];
/** The seats are of many colours, so that an empty arena looks full on television. */
const SEATS: readonly Rgb[] = [[0.35, 0.36, 0.38], [0.32, 0.04, 0.04], [0.08, 0.12, 0.3], [0.5, 0.5, 0.5], [0.09, 0.1, 0.11], [0.45, 0.3, 0.06]];

type P = [number, number, number];
const warm = (k: number): Rgb => [0.1 * k, 0.055 * k, 0.025 * k];

/** A band all round between two lines (metres outside the inner edge, height). */
function ring(s: Solid, o0: number, y0: number, o1: number, y1: number, colour: (z: number, k: number) => Rgb | null): void {
  for (let k = 0; k < STEPS; k++) {
    const at = (off: number, i: number, y: number): P => {
      const p = along(off, (i / STEPS) * round(off));
      return [p.x, y, p.z];
    };
    const c = colour(at(o0, k, 0)[2], k);
    if (c) s.quad(at(o0, k, y0), at(o0, k + 1, y0), at(o1, k + 1, y1), at(o1, k, y1), c);
  }
}

function tier(s: Solid, t: Tier, next: () => number): void {
  const plain = (c: Rgb) => (z: number): Rgb => (z < BLIND ? DARK : c);
  // the wall before the first row
  ring(s, t.from, t.base - 1.4, t.from, t.base + 0.9, plain([0.1, 0.1, 0.11]));
  for (let i = 0; i < t.rows; i++) {
    const [y, o] = [t.base + i * t.rise, t.from + i * t.depth];
    ring(s, o, y, o + t.depth, y, plain(CONCRETE));
    ring(s, o + t.depth, y, o + t.depth, y + t.rise, plain(CONCRETE));
    ring(s, o + 0.66, y + 0.42, o + 0.74, y + 0.8, (z) => (z < BLIND ? null : SEATS[Math.floor(next() * SEATS.length)]!));
  }
}

export function hallGeometry(): THREE.BufferGeometry {
  const s = new Solid();
  const next = random(11);
  // the floor in squares of 5 m, so that the light has its places
  for (let x = -40; x < 40; x += 5) for (let z = -60; z < 60; z += 5) s.quad([x, 0, z + 5], [x + 5, 0, z + 5], [x + 5, 0, z], [x, 0, z], FLOOR);
  for (const t of TIERS) tier(s, t, next);

  // between the tiers: a walk, the boxes behind glass, and the edge of the upper tier over them
  const [low, high] = [TIERS[0]!, TIERS[1]!];
  const [top, end] = [low.base + low.rows * low.rise, low.from + low.rows * low.depth];
  ring(s, end, top, end + 1.5, top, () => CONCRETE);
  ring(s, end + 1.5, top, end + 1.5, high.base - 1.4 + 1, () => DARK);
  s.lit = false;
  ring(s, end + 1.45, top + 0.9, end + 1.45, top + 2.3, (z, k) => (z < BLIND || k % 6 === 0 ? null : warm(0.2 + next() * 0.9)));
  s.lit = true;
  ring(s, end + 1.5, high.base - 1.4, high.from + 0.05, high.base - 1.4, () => DARK);

  // behind the last row: the wall, with openings to the walk behind it
  const crown = high.base + high.rows * high.rise;
  const last = high.from + high.rows * high.depth;
  ring(s, last, crown, BACK, crown, () => CONCRETE);
  ring(s, BACK, crown, BACK, ROOF, () => [0.06, 0.06, 0.065]);
  s.lit = false;
  // the doors on all three levels, each with its green lamp
  for (const d of DOORS) {
    ring(s, d.off - 0.09, d.y + 0.05, d.off - 0.09, d.y + 2.05, (_, k) => (k === d.k ? [0.011, 0.0075, 0.004] : null));
    ring(s, d.off - 0.12, d.y + 2.1, d.off - 0.12, d.y + 2.28, (_, k) => (k === d.k ? [0.003, 0.05, 0.015] : null));
  }
  s.lit = true;

  // the roof: pale panels, girders across, and the two arched ones the movable part runs on
  const [w, l] = [80, 100];
  for (let x = -w; x < w; x += 10) for (let z = -l; z < l; z += 10) s.quad([x, ROOF, z], [x + 10, ROOF, z], [x + 10, ROOF, z + 10], [x, ROOF, z + 10], (x / 10 + z / 10) % 2 ? [0.03, 0.03, 0.034] : [0.026, 0.026, 0.03]);
  for (let z = -84; z <= 84; z += 24) s.truss([-w, ROOF - 2, z], [w, ROOF - 2, z], 3.4, STEEL, 0.3);
  for (const x of [-37, 37]) s.truss([x, ROOF - 5, -l], [x, ROOF - 5, l], 5.5, STEEL, 0.45);

  // black cloth beside and behind the stage, over the empty rows
  const cloth: Rgb = [0.03, 0.03, 0.033];
  for (const side of [-1, 1]) {
    const [x0, x1] = [side * 27, side * 78];
    const q: [P, P, P, P] = [[x0, 0, -49], [x1, 0, BLIND - 2], [x1, 26, BLIND - 2], [x0, 26, -49]];
    s.quad(...((side > 0 ? q : [q[1], q[0], q[3], q[2]]) as [P, P, P, P]), cloth, [10, 5]);
  }
  s.quad([-28, 0, -57.3], [28, 0, -57.3], [28, 27, -57.3], [-28, 27, -57.3], cloth, [6, 4]);
  return s.geometry();
}
