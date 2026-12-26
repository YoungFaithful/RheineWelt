// What stands on the bank for the fish market: stalls and sales vans in two lanes, tables for eating, and the crier's trailer. One mesh
// in the material of the river wall. Signs and prices: trimmings.ts, their words are the region's.
import type { BoxCollision } from '../../../core/types';
import { leaf, plain, wood } from '../../../world/riverside/build';
import type { Shape, V } from '../../../world/riverside/shape';
import { banner, board, gull, lemon, parsley, pile, scales, sign, signOf, smoker, stores, tray, wet } from './trimmings';

export type Kind = 'fish' | 'smoked' | 'van' | 'cheese' | 'flowers' | 'sausage' | 'fruit' | 'tables';
export interface Stall {
  kind: Kind;
  x: number;
  z: number;
  /** Customers stand where this looks to; radians, 0 = −z, positive to the left. */
  heading: number;
}
const CLOTH: readonly (readonly [string, string])[] = [['#2a5fa8', '#f2efe6'], ['#c8271e', '#f2efe6'], ['#2f6b45', '#f2efe6'], ['#e0a92c', '#f2efe6'], ['#f2efe6', '#f2efe6']];
const STEEL = '#aeb4b6';
/** Half the length of a counter, half its depth. */
const [L, W] = [2.1, 0.5];

const dice = (i: number, k: number): number => {
  const v = Math.sin(i * 45.7 + k * 97.3) * 43758.5453;
  return v - Math.floor(v);
};

/** A fish on ice: body, tail, a pale belly, an eye. `y` = height or how the ice lies; `flat` = a plaice, brown and wide. */
function fish(m: Shape, x: number, y: number | ((z: number) => number), z: number, long: number, turn: number, colour: string, flat = false): void {
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  const at = (u: number, up: number, w: number): V => {
    const q = z - u * s + w * c;
    return [x + u * c + w * s, (typeof y === 'number' ? y : y(q)) + up, q];
  };
  const [wide, high] = flat ? [2.1, 0.5] : [1, 1.25];
  // half round, from the belly on one side over the back to the other
  const ring = [[-0.5, 0.012], [-0.4, 0.06], [-0.2, 0.105], [0.05, 0.11], [0.28, 0.06], [0.44, 0.022]].map(([p, q]) => [p! * long, q! * long] as const);
  const back = plain(colour);
  const belly = plain('#d3d8d6');
  const N = 6;
  const point = (i: number, k: number): V => at(ring[i]![0], ring[i]![1] * high * Math.sin((k / N) * Math.PI), ring[i]![1] * wide * Math.cos((k / N) * Math.PI));
  for (let i = 0; i + 1 < ring.length; i++) for (let k = 0; k < N; k++) m.quad(point(i, k), point(i + 1, k), point(i + 1, k + 1), point(i, k + 1), k > 0 && k < N - 1 ? back : belly);
  m.tri(at(0.42 * long, 0.01, 0), at(0.58 * long, 0.012, 0.09 * long), at(0.58 * long, 0.012, -0.09 * long), back);
  // the eye looks up and to the side
  for (const e of [-1, 1]) m.box(at(-0.4 * long, 0, 0)[0] + e * 0.036 * long * s, at(-0.4 * long, 0.05 * long * high, 0)[1], at(-0.4 * long, 0, 0)[2] + e * 0.036 * long * c, 0.007, 0.007, 0.007, plain('#101214'), 'u');
  if (flat) for (let i = 0; i < 5; i++) m.box(at((-0.2 + i * 0.1) * long, 0, 0)[0] + (i % 2 ? 0.02 : -0.03), at((-0.2 + i * 0.1) * long, 0.052 * long, 0)[1], at((-0.2 + i * 0.1) * long, 0, 0)[2], 0.011, 0.004, 0.011, plain('#d9732a'), 'u');
}

function awning(m: Shape, y: number, from: number, to: number, drop: number, half: number, cloth: readonly [string, string]): void {
  const n = 12;
  for (let k = 0; k < n; k++) {
    const [a, b] = [-half + (2 * half * k) / n, -half + (2 * half * (k + 1)) / n];
    const c = plain(cloth[k % 2]!);
    m.quad([a, y - drop, to], [b, y - drop, to], [b, y, from], [a, y, from], c, 0.12);
    m.quad([b, y - drop - 0.01, to], [a, y - drop - 0.01, to], [a, y - 0.01, from], [b, y - 0.01, from], c, 0.12);
    // the valance ends in half rounds
    const [mid, r] = [(a + b) / 2, (b - a) / 2];
    for (const e of [0, 0.012]) {
      const p = (u: number, v: number): V => [u, y - drop - v, to - e];
      m.quad(p(a, 0.12), p(b, 0.12), p(b, 0), p(a, 0), c, 0.12);
      for (let i = 0; i < 6; i++) m.tri(p(mid, 0.12), p(mid - r * Math.cos((i / 6) * Math.PI), 0.12 + 0.12 * Math.sin((i / 6) * Math.PI)), p(mid - r * Math.cos(((i + 1) / 6) * Math.PI), 0.12 + 0.12 * Math.sin(((i + 1) / 6) * Math.PI)), c, 0.12);
    }
  }
}

const TOP = 0.92;
/** What lies on the counter; customers stand at +z, the board leans towards them. */
const GOODS: Record<Kind, (m: Shape, n: number) => void> = {
  fish: (m, n) => {
    for (let t = 0; t < 3; t++) {
      const x0 = -L + 0.06 + t * 1.18;
      const y = tray(m, x0, x0 + 1.12, TOP + 0.02, W, 0.26);
      // as on the chalk board: plaice, herring, salmon, mackerel
      const what = (t * 3 + n) % 4;
      if (what === 0) for (let i = 0; i < 12; i++) fish(m, x0 + 0.13 + (i % 4) * 0.25 + (Math.floor(i / 4) % 2) * 0.12, (z) => y(z) + 0.022, -0.3 + Math.floor(i / 4) * 0.27, 0.29, 1.45 + dice(i, n) * 0.3, i % 3 ? '#8a6f49' : '#79603e', true);
      else if (what === 2) {
        // slices behind, prawns before them
        for (let i = 0; i < 15; i++) {
          const [x, z] = [x0 + 0.13 + (i % 5) * 0.21, -0.36 + Math.floor(i / 5) * 0.15];
          m.block(x - 0.085, x + 0.085, z - 0.055, z + 0.055, [y(z) - 0.02, y(z) - 0.02], [y(z) + 0.028, y(z) + 0.02], plain('#ff9a6e'), 'u');
          m.block(x - 0.085, x + 0.085, z - 0.06, z - 0.052, [y(z), y(z)], [y(z) + 0.031, y(z) + 0.023], plain('#c9d0d3'), 'u');
        }
        for (let i = 0; i < 90; i++) {
          const z = 0.13 + dice(i, n + 1) * 0.28;
          m.turned(x0 + 0.08 + dice(i, n) * 0.96, z, [[0.014, y(z) - 0.01], [0.028, y(z) + 0.02], [0, y(z) + 0.04]], 5, plain(i % 3 ? '#ee8d62' : '#f7bb9b'));
        }
      } else for (let i = 0; i < 27; i++) fish(m, x0 + 0.1 + (i % 9) * 0.115, y, -0.31 + Math.floor(i / 9) * 0.3, what === 1 ? 0.3 : 0.34, 1.45 + dice(i, 4 + t) * 0.22, what === 1 ? (i % 2 ? '#7f97a6' : '#6b8496') : i % 2 ? '#3f7383' : '#4d8a92');
      for (let i = 0; i < 4; i++) lemon(m, x0 + 0.14 + i * 0.27, y(-0.16), -0.16), parsley(m, x0 + 0.26 + i * 0.27, y(0.02) - 0.02, 0.02);
      board(m, x0 + 0.56, y(0.4), 0.42, what);
    }
    scales(m, L - 0.27, TOP, -0.05);
  },
  smoked: (m, n) => {
    for (let i = 0; i < 26; i++) fish(m, -L + 0.2 + (i % 13) * 0.27, TOP + 0.04, i < 13 ? -0.22 : 0.2, i % 5 ? 0.38 : 0.44, 1.5 + dice(i, n) * 0.1, i % 2 ? '#b5772c' : '#8f5520');
    // eels in long rows
    for (let i = 0; i < 8; i++) m.rod([1.3 + i * 0.045, TOP + 0.03, -0.42], [1.32 + i * 0.045, TOP + 0.03, 0.4], 0.018, plain('#5a3a1c'), 6);
    for (let i = 0; i < 3; i++) board(m, -1.4 + i * 1.3, TOP, 0.44, i % 2 ? 1 : 3);
    scales(m, L - 0.27, TOP, -0.05);
    smoker(m, (x, y, z) => {
      m.turned(x, z, [[0, y], [0.03, y - 0.08], [0.036, y - 0.18], [0.014, y - 0.3], [0.034, y - 0.36]], 7, plain('#b8752a'));
    });
  },
  van: (m, n) => {
    // rolls with a fillet and a leaf looking out of them, a tray of fried fish, bottles of sauce
    for (let i = 0; i < 10; i++) {
      const [x, z] = [-1.6 + (i % 5) * 0.27, 0.36 + Math.floor(i / 5) * 0.2];
      m.turned(x, z, [[0.06, TOP + 0.18], [0.09, TOP + 0.2], [0.09, TOP + 0.22]], 9, plain('#d9a562'));
      m.box(x, TOP + 0.22, z, 0.2, 0.012, 0.13, leaf('#7fae4a')), m.box(x, TOP + 0.232, z, 0.23, 0.02, 0.08, plain(i % 2 ? '#c9d0d2' : '#d9a04a'));
      m.turned(x, z, [[0.092, TOP + 0.255], [0.08, TOP + 0.29], [0, TOP + 0.31]], 9, plain('#c98a45'));
    }
    for (let i = 0; i < 3; i++) board(m, 0.2 + i * 0.95, TOP + 0.16, 0.66, 4 + ((i + n) % 2));
    for (let i = 0; i < 16; i++) m.turned(-1.6 + (i % 8) * 0.17, -0.1 + Math.floor(i / 8) * 0.2, [[0.05, TOP + 0.22], [0.085, TOP + 0.27], [0.05, TOP + 0.33], [0, TOP + 0.34]], 8, plain('#c98a45'));
    m.block(0.1, 1.2, -0.3, 0.3, [TOP + 0.2, TOP + 0.2], [TOP + 0.24, TOP + 0.24], plain(STEEL), '');
    for (let i = 0; i < 18; i++) m.box(0.2 + (i % 6) * 0.17, TOP + 0.24, -0.2 + Math.floor(i / 6) * 0.19, 0.14, 0.05, 0.09, plain(i % 4 ? '#d9a04a' : '#c5853a'));
    for (let i = 0; i < 4; i++) m.turned(1.45 + i * 0.12, 0.3, [[0.035, TOP + 0.2], [0.035, TOP + 0.36], [0.01, TOP + 0.42], [0, TOP + 0.42]], 7, plain(['#c8271e', '#e9c21f', '#f2efe6', '#6b4a2c'][i]!));
  },
  cheese: (m, n) => {
    for (let i = 0; i < 14; i++) {
      const [x, z, r] = [-1.8 + (i % 7) * 0.58, i < 7 ? -0.22 : 0.22, 0.15 + dice(i, n) * 0.07];
      const c = plain(['#e2b04a', '#d9862f', '#efe0a8', '#b5562a'][(i + n) % 4]!);
      m.turned(x, z, [[r, TOP + 0.02], [r + 0.01, TOP + 0.08], [r, TOP + 0.15], [0, TOP + 0.155]], 14, c);
      if (i % 3 === 0) m.turned(x, z, [[r * 0.8, TOP + 0.155], [r * 0.8, TOP + 0.24], [0, TOP + 0.245]], 12, c);
    }
    for (let i = 0; i < 4; i++) board(m, -1.5 + i, TOP, 0.46, 6);
  },
  flowers: (m, n) => {
    for (let i = 0; i < 18; i++) {
      const [x, z, y] = [-1.9 + (i % 9) * 0.475, i < 9 ? -0.25 : 0.72, i < 9 ? TOP : 0];
      m.turned(x, z, [[0.12, y], [0.16, y + 0.28], [0.14, y + 0.28]], 9, plain(i % 2 ? '#3a3f42' : '#7b8a5a'));
      m.turned(x, z, [[0.1, y + 0.26], [0.2, y + 0.46], [0.1, y + 0.6], [0, y + 0.62]], 8, leaf('#4d7a36'));
      const c = plain(['#d8433a', '#f0c63a', '#f3f0ee', '#c45a9c', '#e88a3a', '#7d5fb0'][(i + n) % 6]!);
      for (let k = 0; k < 11; k++) {
        const [t, r] = [k * 2.4, 0.04 + (k % 5) * 0.038];
        m.turned(x + Math.cos(t) * r, z + Math.sin(t) * r, [[0, y + 0.56 - r * 0.4], [0.042, y + 0.66 - r * 0.5], [0, y + 0.7 - r * 0.5]], 5, c);
      }
    }
  },
  sausage: (m, n) => {
    for (let i = 0; i < 26; i++) {
      const x = -1.9 + i * 0.152;
      const c = plain(['#7a2f22', '#9a4a30', '#5d2a24'][(i + n) % 3]!);
      m.rod([x, 2.08, -0.35], [x, 1.98, -0.35], 0.004, plain('#d8cba8'), 3);
      m.rod([x, 1.98, -0.35], [x + 0.01, 1.62 + dice(i, 2) * 0.12, -0.33], 0.028, c, 7);
    }
    m.rod([-L, 2.08, -0.35], [L, 2.08, -0.35], 0.016, plain(STEEL), 5);
    for (let i = 0; i < 20; i++) m.rod([-1.8 + i * 0.18, TOP + 0.05, -0.2], [-1.75 + i * 0.18, TOP + 0.05, 0.3], 0.035, plain(i % 4 < 2 ? '#8a3a28' : '#b5684a'), 7);
    for (let i = 0; i < 3; i++) board(m, -1.2 + i * 1.2, TOP, 0.46, 7);
  },
  fruit: (m, n) => {
    for (let i = 0; i < 7; i++) {
      const x = -1.8 + i * 0.6;
      m.box(x, TOP, 0, 0.54, 0.12, 0.8, wood('#b98f5c'));
      const c = plain(['#c8271e', '#e9c21f', '#6f9a3a', '#e88a2a', '#7a2f4a'][(i + n) % 5]!);
      for (let k = 0; k < 20; k++) m.turned(x - 0.2 + (k % 4) * 0.135, -0.3 + Math.floor(k / 4) * 0.15, [[0, TOP + 0.09], [0.058, TOP + 0.14], [0.03, TOP + 0.19], [0, TOP + 0.195]], 6, c);
      i % 2 || board(m, x, TOP + 0.1, 0.42, 7);
    }
  },
  tables: () => undefined,
};

/** Which of the eight signs hangs over a stall. */
const SIGNS: Partial<Record<Kind, readonly number[]>> = { fish: [0], smoked: [1], van: [2, 3], cheese: [4], sausage: [5], fruit: [6], flowers: [7] };

/** One stall in its own frame: x along the counter, +z to the customers. */
export function buildStall(m: Shape, q: Stall, n: number): void {
  const cloth = CLOTH[n % CLOTH.length]!;
  if (q.kind === 'tables') {
    for (const x of [-1.5, 0, 1.5]) {
      m.turned(x, 0, [[0.24, 0], [0.24, 0.03], [0.03, 0.06], [0.03, 1.08], [0.36, 1.09], [0.36, 1.12], [0, 1.12]], 14, plain('#e6e2d6'));
      for (let i = 0; i < 4; i++) m.turned(x + 0.2 * Math.cos(i * 1.7 + n), 0.2 * Math.sin(i * 1.7 + n), [[0.03, 1.12], [0.036, 1.27], [0.03, 1.27]], 7, plain(i % 2 ? '#7a3a12' : '#e0b23c'));
    }
    return;
  }
  if (q.kind === 'van') {
    // a sales van: body with an open side, flap up, counter, light inside
    const body = plain(['#f0ede2', '#d9e3e8', '#efe0b8'][n % 3]!);
    const [h, back] = [2.75, -2.1];
    m.block(-2.6, 2.6, back, 0.35, [0.38, 0.38], [0.44, 0.44], plain('#4c5154'), '');
    m.quad([2.6, 0.4, back], [-2.6, 0.4, back], [-2.6, h, back], [2.6, h, back], body);
    m.quad([-2.6, 0.45, back + 0.03], [2.6, 0.45, back + 0.03], [2.6, h, back + 0.03], [-2.6, h, back + 0.03], plain('#dfe4e4'), 0.5);
    for (const e of [-1, 1]) m.block(Math.min(e * 2.6, e * 2.54), Math.max(e * 2.6, e * 2.54), back, 0.35, [0.4, 0.4], [h, h], body, '');
    m.block(-2.65, 2.65, back - 0.04, 0.42, [h, h], [h + 0.08, h + 0.08], body, '');
    m.block(-2.6, 2.6, 0.3, 0.35, [0.4, 0.4], [TOP + 0.12, TOP + 0.12], body, '');
    m.block(-2.6, 2.6, 0.3, 0.36, [0.62, 0.62], [0.78, 0.78], plain(cloth[0]), '');
    m.block(-2.5, 2.5, -0.35, 0.72, [TOP + 0.12, TOP + 0.12], [TOP + 0.18, TOP + 0.18], plain(STEEL), '');
    m.quad([-2.5, h + 0.62, 1.5], [2.5, h + 0.62, 1.5], [2.5, h, 0.35], [-2.5, h, 0.35], body);
    m.quad([2.5, h + 0.6, 1.5], [-2.5, h + 0.6, 1.5], [-2.5, h - 0.02, 0.35], [2.5, h - 0.02, 0.35], plain('#eef0ee'), 0.25);
    for (const x of [-1.6, 1.6]) m.rod([x, h - 0.7, 0.35], [x, h + 0.45, 1.25], 0.02, plain(STEEL), 5), m.turned(x, -0.6, [[0, h - 0.16], [0.09, h - 0.14], [0.09, h - 0.04]], 8, plain('#fff1d0'), 3);
    for (const [x, z] of [[-1.7, back + 0.1], [1.7, back + 0.1], [-1.7, 0.2], [1.7, 0.2]] as const) for (const e of [0, 0.02]) m.rod([x, 0.34, z - 0.09 + e], [x, 0.34, z + 0.09 - e], 0.33 - e * 8, plain(e ? '#8d9496' : '#1b1c1e'), 14);
    m.box(-2.2, 1.35, back + 0.35, 0.7, 0.7, 0.5, plain(STEEL)), m.box(1.9, 1.35, back + 0.35, 0.9, 1.0, 0.5, plain('#e9ecec'));
    m.quad([-0.7, 1.5, back + 0.05], [0.9, 1.5, back + 0.05], [0.9, 2.3, back + 0.05], [-0.7, 2.3, back + 0.05], plain('#1d2422'));
    for (let i = 0; i < 6; i++) m.quad([-0.6, 1.58 + i * 0.11, back + 0.06], [0.2 + dice(i, n) * 0.5, 1.58 + i * 0.11, back + 0.06], [0.2 + dice(i, n) * 0.5, 1.61 + i * 0.11, back + 0.06], [-0.6, 1.61 + i * 0.11, back + 0.06], plain('#e8e6da'));
    sign(m, 0, h + 0.58, 1.5, 2.6, 0.62, signOf(SIGNS.van![n % 2]!));
    wet(m, n, 1.6);
    return GOODS.van(m, n);
  }
  // a stall: posts, counter with a skirt, roof of cloth, crates behind
  for (const x of [-L - 0.05, L + 0.05]) for (const z of [-1.6, W + 0.05]) m.rod([x, 0, z], [x, z < 0 ? 2.75 : 2.42, z], 0.024, plain(STEEL), 6);
  m.block(-L, L, -W, W, [TOP - 0.05, TOP - 0.05], [TOP, TOP], wood('#a8805a'), '');
  m.quad([-L, 0.06, W + 0.01], [L, 0.06, W + 0.01], [L, TOP - 0.02, W + 0.01], [-L, TOP - 0.02, W + 0.01], plain(cloth[0]), 0.05);
  for (const e of [-1, 1]) e > 0 ? m.quad([L, 0.06, W], [L, 0.06, -W], [L, TOP, -W], [L, TOP, W], plain(cloth[0])) : m.quad([-L, 0.06, -W], [-L, 0.06, W], [-L, TOP, W], [-L, TOP, -W], plain(cloth[0]));
  awning(m, 2.78, -1.7, 1.35, 0.52, L + 0.2, cloth);
  m.quad([L + 0.05, 0.3, -1.62], [-L - 0.05, 0.3, -1.62], [-L - 0.05, 2.75, -1.62], [L + 0.05, 2.75, -1.62], plain(cloth[1]), 0.06);
  m.quad([-L - 0.05, 0.3, -1.6], [L + 0.05, 0.3, -1.6], [L + 0.05, 2.75, -1.6], [-L - 0.05, 2.75, -1.6], plain(cloth[1]), 0.12);
  stores(m, n, L);
  if (q.kind !== 'smoked') pile(m, n, L + 1.3);
  sign(m, 0, 2.27, 1.38, 1.9, 0.46, signOf(SIGNS[q.kind]![0]!));
  if (q.kind === 'fish' || q.kind === 'flowers' || q.kind === 'smoked') wet(m, n, L);
  if (n % 3 === 0) gull(m, 1.1, 2.72, -0.9, true, n);
  for (const x of [-1, 1]) m.turned(x, 0.1, [[0, 2.28], [0.07, 2.32], [0.05, 2.42], [0, 2.44]], 8, plain('#fff1d0'), 3);
  GOODS[q.kind](m, n);
}

/** The crier's trailer: a low flatbed with a roof of canvas, boxes full of bags, a table. Same frame; he stands in the middle. */
export const DECK = 0.95;
export function buildTrailer(m: Shape): void {
  m.block(-3.2, 3.2, -1.5, 1.1, [DECK - 0.12, DECK - 0.12], [DECK, DECK], wood('#8a6a48'), '');
  m.quad([-3.2, 0.12, 1.11], [3.2, 0.12, 1.11], [3.2, DECK - 0.02, 1.11], [-3.2, DECK - 0.02, 1.11], plain('#c8271e'));
  for (let k = 0; k < 13; k++) m.quad([-3.2 + k * 0.5, DECK - 0.28, 1.12], [-2.95 + k * 0.5, DECK - 0.28, 1.12], [-2.95 + k * 0.5, DECK - 0.04, 1.12], [-3.2 + k * 0.5, DECK - 0.04, 1.12], plain('#f2efe6'));
  for (const x of [-3.1, 3.1]) for (const z of [-1.4, 1.0]) m.rod([x, DECK, z], [x, DECK + 2.35, z], 0.03, plain(STEEL), 6);
  awning(m, DECK + 2.5, -1.6, 1.5, 0.35, 3.35, ['#c8271e', '#f2efe6']);
  m.quad([-3.1, DECK, -1.42], [3.1, DECK, -1.42], [3.1, DECK + 2.4, -1.42], [-3.1, DECK + 2.4, -1.42], plain('#f2efe6'), 0.15);
  sign(m, 0, DECK + 2.2, 1.53, 4.2, 0.5, banner);
  for (const x of [-1.9, 1.4]) gull(m, x, DECK + 2.62, -0.6, true, x);
  // painted on the canvas behind him: waves, and three fish
  for (let k = 0; k < 24; k++) {
    const [a, b, up] = [-3 + k * 0.25, -2.75 + k * 0.25, (i: number): number => DECK + 1.28 + 0.07 * Math.sin(i * 1.3)];
    m.quad([a, DECK + 0.02, -1.41], [b, DECK + 0.02, -1.41], [b, up(k + 1), -1.41], [a, up(k), -1.41], plain('#2a5fa8'), 0.12);
  }
  for (const [x, up, long, c] of [[-2.1, 1.85, 1.1, '#c8271e'], [2.1, 1.85, -1.1, '#c8271e'], [0, 2.12, 0.8, '#2a5fa8']] as const) {
    const at = (u: number, v: number): V => [x + u * long, DECK + up + v, -1.405];
    const side = Array.from({ length: 9 }, (_, i): [number, number] => [-0.5 + i * 0.1, 0.17 * Math.sin((i / 8) * Math.PI) ** 0.8]);
    const both = (a: V, b: V, d: V): void => (m.tri(a, b, d, plain(c), 0.12), m.tri(a, d, b, plain(c), 0.12));
    for (let i = 0; i < 8; i++) {
      const [[u, v], [p, q]] = [side[i]!, side[i + 1]!];
      both(at(u, -v), at(p, -q), at(p, q)), both(at(u, -v), at(p, q), at(u, v));
    }
    both(at(0.25, 0), at(0.52, -0.16), at(0.52, 0.16));
  }
  for (const x of [-2.2, 2.2]) m.rod([x, 0.36, -0.9], [x, 0.36, -0.7], 0.35, plain('#1b1c1e'), 14);
  // boxes with bags on both sides of him
  for (const e of [-1, 1]) for (let i = 0; i < 5; i++) {
    const [x, y, z] = [e * (1.35 + (i % 3) * 0.62), DECK + (i > 2 ? 0.42 : 0), -0.75 + (i % 2) * 0.1];
    m.box(x, y, z, 0.56, 0.4, 0.42, plain(i % 2 ? '#f2f3f1' : '#2a5fa8'));
    bag(m, x, y + 0.36, z, i % 2 ? '#f3f1ea' : '#5d87b5');
  }
  m.box(-0.0, DECK, 0.72, 1.3, 0.74, 0.42, plain('#f2efe6')), m.box(0, DECK + 0.74, 0.72, 1.4, 0.04, 0.5, wood('#a8805a'));
  for (let i = 0; i < 3; i++) fish(m, -0.35 + i * 0.35, DECK + 0.79, 0.72, 0.4, 1.4, ['#5b6f7a', '#d98a62', '#8a8f86'][i]!);
  for (const x of [-2.9, 2.9]) m.box(x, DECK + 1.5, 0.95, 0.3, 0.5, 0.3, plain('#1f2023'), '');
}

/** A bag full of fish, tails looking out of it. */
export function bag(m: Shape, x: number, y: number, z: number, colour = '#f3f1ea'): void {
  m.turned(x, z, [[0.1, y], [0.15, y + 0.06], [0.16, y + 0.2], [0.12, y + 0.32], [0.14, y + 0.38]], 10, plain(colour));
  m.turned(x, z, [[0.162, y + 0.12], [0.163, y + 0.18]], 10, plain('#2a5fa8'));
  for (let i = 0; i < 3; i++) {
    const t = i * 2.1;
    const [a, b] = [x + Math.cos(t) * 0.05, z + Math.sin(t) * 0.05];
    m.rod([a, y + 0.25, b], [a + Math.cos(t) * 0.05, y + 0.46, b + Math.sin(t) * 0.05], 0.022, plain(i ? '#5b6f7a' : '#d98a62'), 6);
    m.tri([a + Math.cos(t) * 0.05, y + 0.45, b + Math.sin(t) * 0.05], [a + Math.cos(t) * 0.05 + 0.06, y + 0.55, b + Math.sin(t) * 0.05], [a + Math.cos(t) * 0.05 - 0.06, y + 0.55, b + Math.sin(t) * 0.05], plain('#5b6f7a'));
  }
}

export function solids(list: readonly Stall[], ground: (x: number, z: number) => number, trailer: Stall): BoxCollision[] {
  const box = (q: Stall, u0: number, u1: number, w0: number, w1: number, high: number): BoxCollision => {
    const [c, s, u, w] = [Math.cos(q.heading), Math.sin(q.heading), (u0 + u1) / 2, (w0 + w1) / 2];
    const y = ground(q.x, q.z);
    return { x: q.x - u * c - w * s, z: q.z + u * s - w * c, y0: y - 0.2, y1: y + high, hx: (u1 - u0) / 2, hz: (w1 - w0) / 2, rotation: q.heading };
  };
  return [...list.flatMap((q) => (q.kind === 'tables' ? [-1.5, 0, 1.5].map((x) => box(q, x - 0.3, x + 0.3, -0.3, 0.3, 1.1)) : q.kind === 'van' ? [box(q, -2.6, 2.6, -2.1, 0.6, 2.8)] : [box(q, -2.15, 2.15, -1.65, 0.55, 1.6), q.kind === 'smoked' ? box(q, 2.25, 3.3, -1.1, -0.3, 2) : box(q, 2.6, 4.2, -0.9, 0.1, 0.9)])), box(trailer, -3.2, 3.2, -1.5, 1.1, 1)];
}
