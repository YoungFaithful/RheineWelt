// The stage and what stands on it and round it: deck with the walk into the crowd, girders, loudspeakers, amplifiers,
// barriers, the desk and the towers on the floor. All made in code, all in one mesh.
import type * as THREE from 'three';
import { lightAt, type Rgb } from './light';
import { STAGE, TOWERS, random } from './plan';
import { Solid } from './solid';

type P = [number, number, number];
const BLACK: Rgb = [0.045, 0.045, 0.05];
const CLOTH: Rgb = [0.02, 0.02, 0.022];
const DECK: Rgb = [0.05, 0.05, 0.055];
const STEEL: Rgb = [0.3, 0.3, 0.32];
const GRILLE: Rgb = [0.06, 0.06, 0.063];

/** Lamps hang at these places; the beams start there (show.ts). */
export const RIGS = [
  { y: 17.4, z: -39.5, half: 23, lamps: 12 },
  { y: 18.2, z: -46.5, half: 23, lamps: 12 },
  { y: 17.8, z: -53.5, half: 21, lamps: 10 },
] as const;
export const SCREENS = [-1, 1].map((side) => ({ x: side * 17.4, y: 12.1, z: -45.6, half: 6.3, high: 4.2 }));
export const BACKDROP = { half: 22.5, y: 10.4, high: 7.6, z: -56.4 } as const;
/** The wall of lamps on the backdrop: every second row is shifted by half a step; the middle is the brightest. */
export const WALL = Array.from({ length: 6 }, (_, j) => Array.from({ length: j % 2 ? 16 : 17 }, (_, i) => {
  const [x, y] = [(i - (j % 2 ? 7.5 : 8)) * 2.5, 4.6 + j * 2.3];
  return { x, y, bright: Math.exp(-((x / 9) ** 2) - ((y - 9.5) / 8) ** 2) };
})).flat();
/** The long cloth on the front girder. */
export const HEADER = { half: 14.5, high: 1.36, y: 20.6, z: -38.6 } as const;
/** Flames come out of the front edge here. */
export const JETS = [-23, -16.5, -10, 10, 16.5, 23] as const;

/** On the stage everything is lit from above and in front. */
export const stageLight = (x: number, y: number, z: number, n: readonly [number, number, number]): Rgb => {
  const hall = lightAt(x, y, z, n);
  if (z > STAGE.front + 0.5) return hall;
  const k = 0.25 + 0.9 * Math.max(0, n[1]) + 0.75 * Math.max(0, n[2]);
  const side = Math.min(1, Math.abs(x) / 24);
  return [hall[0] * 0.4 + 1.0 * k, hall[1] * 0.4 + (0.62 - 0.5 * side) * k, hall[2] * 0.4 + (0.42 - 0.36 * side) * k];
};

/** A hanging row of loudspeakers, bent towards the front rows. */
function array(s: Solid, x: number, z: number, top: number, boxes: number, from = 38): void {
  let [y, back] = [top, z];
  for (let i = 0; i < boxes; i++) {
    const tilt = (i / boxes) ** 2 * 0.5;
    s.box(x - 0.75, x + 0.75, y - 0.52, y, back - 0.5, back + 0.45, GRILLE);
    s.box(x - 0.78, x + 0.78, y - 0.56, y - 0.52, back - 0.5, back + 0.47, BLACK);
    y -= 0.56;
    back -= tilt * 0.56;
  }
  s.bar([x, top, z], [x, from, z], 0.04, STEEL, 3);
}

function cabinet(s: Solid, x: number, y: number, z: number, head: boolean): void {
  s.box(x - 0.38, x + 0.38, y, y + 0.76, z - 0.18, z + 0.18, BLACK);
  s.box(x - 0.33, x + 0.33, y + 0.06, y + 0.7, z + 0.18, z + 0.2, GRILLE);
  if (!head) return;
  s.box(x - 0.36, x + 0.36, y + 0.78, y + 1.04, z - 0.13, z + 0.13, BLACK);
  s.box(x - 0.32, x + 0.32, y + 0.82, y + 0.9, z + 0.13, z + 0.14, [0.6, 0.5, 0.25]);
}

export function stageGeometry(): THREE.BufferGeometry {
  const s = new Solid(stageLight);
  const { half, back, front, height: h, walk } = STAGE;
  s.box(-half, half, 0, h, back, front, DECK, 8);
  s.box(-walk.half, walk.half, 0, h, front, walk.end, DECK, 4);
  s.bar([0, 0, walk.end], [0, h, walk.end], walk.round, DECK, 20, walk.round, true);
  s.lit = false;
  // a line of small lamps along the edge
  for (const [x0, x1] of [[-half, -walk.half], [walk.half, half]] as const) s.box(x0, x1, h - 0.1, h - 0.03, front, front + 0.03, [1.3, 0.1, 0.05]);
  for (const x of [-walk.half - 0.02, walk.half + 0.02]) s.box(x - 0.01, x + 0.01, h - 0.1, h - 0.03, front, walk.end - 3, [1.3, 0.1, 0.05]);
  s.lit = true;

  // roof of the stage: three girders for lamps, four towers, cross pieces
  for (const r of RIGS) {
    s.truss([-r.half - 1.5, r.y + 0.7, r.z], [r.half + 1.5, r.y + 0.7, r.z], 0.9, STEEL, 0.06);
    for (let i = 0; i < r.lamps; i++) {
      const x = -r.half + (2 * r.half * i) / (r.lamps - 1);
      s.box(x - 0.2, x + 0.2, r.y - 0.45, r.y + 0.2, r.z - 0.2, r.z + 0.2, BLACK);
    }
  }
  for (const x of [-half + 1, half - 1]) {
    for (const z of [front - 0.8, back + 1]) s.truss([x, 0, z], [x, 20.5, z], 1.1, STEEL, 0.07);
    s.truss([x, 18.6, front], [x, 18.6, back], 0.9, STEEL, 0.06);
  }
  // loudspeakers: main and side rows, bass boxes on the floor
  for (const side of [-1, 1]) {
    array(s, side * 28, -38, 17.2, 15);
    array(s, side * 45, -39, 17, 11);
    for (let i = 0; i < 6; i++) for (let j = 0; j < 2; j++) s.box(side * (6 + i * 2.4) - 1.1, side * (6 + i * 2.4) + 1.1, j * 0.9, j * 0.9 + 0.84, -39.4, -38.3, BLACK);
    const m = SCREENS[side > 0 ? 1 : 0]!;
    s.box(m.x - m.half - 0.35, m.x + m.half + 0.35, m.y - m.high - 0.35, m.y + m.high + 0.35, m.z - 0.7, m.z - 0.1, BLACK);
    for (const x of [m.x - m.half, m.x + m.half]) s.bar([x, m.y + m.high, m.z - 0.4], [x, 18.9, m.z - 0.4], 0.05, STEEL, 4);
  }
  // amplifiers left and right of the drums, monitors at the front
  for (const side of [-1, 1])
    for (let i = 0; i < 8; i++) for (let j = 0; j < 2; j++) cabinet(s, side * (4.6 + i * 0.84), h + j * 0.78, -51.5, j === 1);
  for (const x of [-9, -4.5, -1.2, 1.2, 4.5, 9]) s.box(x - 0.35, x + 0.35, h, h + 0.36, front - 0.9, front - 0.35, BLACK);
  s.box(-2.2, 2.2, h, h + 1, -53.5, -49.6, BLACK);

  // barrier before the stage and along the walk
  const fence = (a: P, b: P): void => {
    const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[2] - a[2]) / 1.1));
    for (const y of [0.1, 1.15]) s.bar([a[0], y, a[2]], [b[0], y, b[2]], 0.035, STEEL, 3);
    for (let i = 0; i <= n; i++) s.bar([a[0] + ((b[0] - a[0]) * i) / n, 0, a[2] + ((b[2] - a[2]) * i) / n], [a[0] + ((b[0] - a[0]) * i) / n, 1.15, a[2] + ((b[2] - a[2]) * i) / n], 0.03, STEEL, 3);
  };
  for (const side of [-1, 1]) {
    fence([side * 37, 0, front + 2.1], [side * 3.8, 0, front + 2.1]);
    fence([side * 3.8, 0, front + 2.1], [side * 3.8, 0, walk.end - 4]);
    fence([side * 3.8, 0, walk.end - 4], [side * 5.7, 0, walk.end]);
    fence([side * 5.7, 0, walk.end], [side * 4, 0, walk.end + 4]);
    fence([side * 4, 0, walk.end + 4], [0, 0, walk.end + 5.7]);
  }

  // the desk under its roof, and the towers
  const [desk, ...towers] = TOWERS;
  const { x, z, hx, hz } = desk;
  s.box(x - hx, x + hx, 0, 0.6, z - hz, z + hz, BLACK);
  for (const px of [x - hx, x, x + hx]) for (const pz of [z - hz, z + hz]) s.bar([px, 0, pz], [px, 4.2, pz], 0.05, STEEL, 4);
  for (const y of [2.8, 4.2]) for (const pz of [z - hz, z + hz]) s.bar([x - hx, y, pz], [x + hx, y, pz], 0.05, STEEL, 4);
  s.quad([x - hx - 0.4, 4.3, z + hz + 0.4], [x + hx + 0.4, 4.3, z + hz + 0.4], [x + hx + 0.4, 5, z], [x - hx - 0.4, 5, z], BLACK);
  s.quad([x + hx + 0.4, 4.3, z - hz - 0.4], [x - hx - 0.4, 4.3, z - hz - 0.4], [x - hx - 0.4, 5, z], [x + hx + 0.4, 5, z], BLACK);
  s.box(x - 3.6, x + 3.6, 1.3, 1.5, z - 1.6, z - 0.4, GRILLE);
  s.lit = false;
  const next = random(4);
  for (let i = 0; i < 22; i++) {
    const px = x - 3.4 + next() * 6.8;
    const c = ([[0.5, 0.1, 0.03], [0.05, 0.25, 0.07], [0.4, 0.3, 0.1]] as Rgb[])[Math.floor(next() * 3)]!;
    s.box(px, px + 0.05, 1.5, 1.53, z - 1.5 + next(), z - 1.45 + next(), c);
  }
  s.lit = true;
  for (const t of towers) {
    for (const px of [t.x - t.hx, t.x + t.hx]) for (const pz of [t.z - t.hz, t.z + t.hz]) s.truss([px, 0, pz], [px, 11, pz], 0.42, STEEL, 0.028);
    for (const y of [2.6, 10.8]) {
      for (const pz of [t.z - t.hz, t.z + t.hz]) s.truss([t.x - t.hx, y, pz], [t.x + t.hx, y, pz], 0.42, STEEL, 0.028);
      for (const px of [t.x - t.hx, t.x + t.hx]) s.truss([px, y, t.z - t.hz], [px, y, t.z + t.hz], 0.42, STEEL, 0.028);
    }
    // black cloth all round between the posts, a flat roof, the loudspeakers looking to the back of the hall
    s.box(t.x - t.hx + 0.1, t.x + t.hx - 0.1, 0, 10.6, t.z - t.hz + 0.1, t.z + t.hz - 0.1, CLOTH, 3);
    s.box(t.x - t.hx - 0.3, t.x + t.hx + 0.3, 11, 11.25, t.z - t.hz - 0.3, t.z + t.hz + 0.3, BLACK);
    for (const px of [t.x - 0.9, t.x + 0.9]) array(s, px, t.z + t.hz + 0.6, 10.4, 8, 11);
  }
  return s.geometry();
}
