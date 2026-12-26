// What is set up round the lanes for the contest: arches at start and finish, tape on posts, the judges' table with the cup,
// loudspeakers. One mesh in the material of the river wall. Places in the measures of the bank: along the wall, out to the river.
import type { BoxCollision } from '../../../core/types';
import type { Bank } from '../../../world/riverside/bank';
import { plain, wood } from '../../../world/riverside/build';
import { Shape, type V } from '../../../world/riverside/shape';

export interface Course {
  from: number;
  to: number;
  near: number;
  wide: number;
  count: number;
}
const RED = '#c8271e';
const WHITE = '#f2efe6';

export function buildStage(b: Bank, l: Course, origin: V): { shape: Shape; solids: BoxCollision[] } {
  const m = new Shape();
  const solids: BoxCollision[] = [];
  const far = l.near + l.wide * l.count;
  m.warp = ([s, y, d]) => {
    const p = b.at(s, d);
    return [p.x - origin[0], b.floor(s, d) + y - origin[1], p.z - origin[2]];
  };
  const block = (s: number, d: number, hs: number, hd: number, high: number): void => {
    const [p, [tx, tz], y] = [b.at(s, d), b.dir(s), b.floor(s, d)];
    solids.push({ x: p.x, z: p.z, y0: y - 0.1, y1: y + high, hx: hs, hz: hd, rotation: Math.atan2(-tz, tx) });
  };

  // two arches: posts with rings, a banner between them
  for (const [s, colour] of [[l.from - 0.6, '#2a5fa8'], [l.to + 0.6, RED]] as const) {
    for (const d of [l.near - 0.35, far + 0.35]) {
      for (let k = 0; k < 6; k++) m.turned(s, d, [[0.09, k * 0.5], [0.09, k * 0.5 + 0.5]], 10, plain(k % 2 ? WHITE : colour));
      m.turned(s, d, [[0.26, 0], [0.26, 0.06], [0.1, 0.1]], 12, plain('#5a6064'));
      m.turned(s, d, [[0.09, 3], [0.13, 3.06], [0.1, 3.18], [0, 3.22]], 10, plain('#d8a531'));
      block(s, d, 0.14, 0.14, 3);
    }
    const n = 24;
    for (let k = 0; k < n; k++) {
      const at = (i: number, up: number): V => [s + 0.03 * Math.sin(i * 0.9), 2.3 + up + 0.05 * Math.cos((i / n) * Math.PI * 2), l.near - 0.3 + ((far - l.near + 0.6) * i) / n];
      m.quad(at(k, 0), at(k + 1, 0), at(k + 1, 0.62), at(k, 0.62), plain(Math.floor(k / 2) % 2 ? WHITE : colour));
    }
  }
  // red and white tape on both sides
  for (const d of [l.near - 0.7, far + 0.7]) {
    const posts = 8;
    const at = (i: number): number => l.from - 2 + ((l.to - l.from + 5) * i) / posts;
    for (let i = 0; i <= posts; i++) {
      m.turned(at(i), d, [[0.15, 0], [0.15, 0.03], [0.025, 0.05], [0.025, 0.95], [0, 0.97]], 8, plain('#c9cccc'));
      if (i === posts) break;
      const parts = 12;
      for (let k = 0; k < parts; k++) {
        const p = (j: number, up: number): V => [at(i) + ((at(i + 1) - at(i)) * j) / parts, 0.86 - 0.08 * Math.sin((j / parts) * Math.PI) + up, d + 0.01 * Math.sin(j * 2 + i)];
        m.quad(p(k, 0), p(k + 1, 0), p(k + 1, 0.07), p(k, 0.07), plain(k % 2 ? WHITE : RED));
      }
    }
  }
  // the judges at the finish: table with a cloth, papers, cup, medals, a sunshade
  const [s, d] = [l.to + 3.4, l.near + 1.4];
  m.block(s - 0.4, s + 0.4, d - 1.3, d + 1.3, [0.05, 0.05], [0.74, 0.74], plain(WHITE), 'u');
  m.block(s - 0.41, s + 0.41, d - 1.31, d + 1.31, [0.52, 0.52], [0.6, 0.6], plain(RED), 'ut');
  block(s, d, 0.42, 1.32, 0.8);
  for (let i = 0; i < 5; i++) m.box(s - 0.1 + 0.06 * (i % 3), 0.742, d - 1 + i * 0.42, 0.21, 0.006, 0.3, plain(i % 2 ? '#fbfaf5' : '#e8e2d0'));
  m.turned(s + 0.12, d + 0.95, [[0.1, 0.74], [0.1, 0.8], [0.03, 0.84], [0.03, 0.94], [0.1, 1.0], [0.14, 1.12], [0.13, 1.22], [0.11, 1.2]], 16, plain('#d8a531'));
  for (const e of [-1, 1]) m.rod([s + 0.12, 1.16, d + 0.95 + e * 0.13], [s + 0.12, 1.04, d + 0.95 + e * 0.19], 0.012, plain('#d8a531'), 5);
  for (let i = 0; i < 3; i++) m.turned(s - 0.2, d + 0.5 + i * 0.16, [[0.045, 0.745], [0.045, 0.752], [0, 0.753]], 12, plain(['#d8a531', '#b9bcbf', '#a8693a'][i]!));
  m.turned(s + 0.9, d, [[0.3, 0], [0.3, 0.08], [0.03, 0.1], [0.03, 2.4]], 10, plain('#8d9496'));
  for (let k = 0; k < 8; k++) {
    const rim = (i: number): V => [s + 0.9 + Math.cos((i / 8) * 2 * Math.PI) * 1.5, 2.05, d + Math.sin((i / 8) * 2 * Math.PI) * 1.5];
    m.tri([s + 0.9, 2.5, d], rim(k + 1), rim(k), plain(k % 2 ? WHITE : '#2a5fa8'));
  }
  for (const e of [-0.8, 0, 0.8]) m.box(s + 1, 0.42, d + e, 0.4, 0.04, 0.4, wood('#a8805a')), m.box(s + 1.18, 0.44, d + e, 0.04, 0.42, 0.4, wood('#a8805a'));
  // loudspeakers on stands, crates of water
  for (const [p, q] of [[l.from - 2.4, l.near - 0.2], [l.to + 2.2, far + 0.2]] as const) {
    for (const t of [0, 2.1, 4.2]) m.rod([p + 0.45 * Math.cos(t), 0, q + 0.45 * Math.sin(t)], [p, 0.9, q], 0.018, plain('#1c1d1f'));
    m.rod([p, 0.6, q], [p, 1.8, q], 0.022, plain('#1c1d1f'));
    m.box(p, 1.8, q, 0.34, 0.62, 0.4, plain('#1f2023'), '');
    m.turned(p, q, [[0, 0], [0, 0]], 3, plain('#1f2023'));
    block(p, q, 0.25, 0.25, 2.3);
  }
  for (let i = 0; i < 4; i++) m.box(l.from - 3.2 + (i % 2) * 0.44, Math.floor(i / 2) * 0.3, l.near - 0.9, 0.4, 0.28, 0.3, plain(i % 2 ? '#2a5fa8' : '#2f6b45'), '');
  return { shape: m, solids };
}
