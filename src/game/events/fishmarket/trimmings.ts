// The small things of the fish market: signs and chalk boards, scales, crates and cool boxes, bunting, wet ground, cables,
// the smoker, gulls. Everything goes into the one mesh of the stalls, in their frame: x along the counter, +z to the customers.
import { leaf, plain, wood } from '../../../world/riverside/build';
import { layer } from '../../../world/riverside/look';
import type { Paint, Shape, V } from '../../../world/riverside/shape';

const STEEL = '#aeb4b6';
const of = (name: 'market' | 'ice' | 'plain' | 'setts', size: number, colour: Paint['colour'] = [1, 1, 1]): Paint => ({ layer: layer(name), size, colour });
/** Crushed ice, brighter than paper. */
export const ICE = of('ice', 0.7, [1.25, 1.3, 1.34]);
const LETTERS = of('market', 1);
/** Ground that has had water on it; own light below 0 = wet, it shines (look.ts). */
const SETTS = of('setts', 1.15, [0.5, 0.52, 0.56]);
const WET = of('plain', 2.3, [0.035, 0.038, 0.043]);

/** Part of the picture `market`: the banner, sign `n` of eight, chalk board `n` of eight (rows of 64 points, two of 96). */
export const banner = [0.004, 1 - 62 / 512, 0.996, 1 - 2 / 512];
export const signOf = (n: number): number[] => [(n % 2) / 2 + 0.004, 1 - (64 * (2 + Math.floor(n / 2)) - 2) / 512, (n % 2) / 2 + 0.496, 1 - (64 * (1 + Math.floor(n / 2)) + 2) / 512];
export const boardOf = (n: number): number[] => [(n % 4) / 4 + 0.006, 1 - (320 + 96 * (1 + Math.floor((n % 8) / 4)) - 3) / 512, (n % 4) / 4 + 0.244, 1 - (320 + 96 * Math.floor((n % 8) / 4) + 3) / 512];

const dice = (i: number, k: number): number => {
  const v = Math.sin(i * 37.9 + k * 83.1) * 43758.5453;
  return v - Math.floor(v);
};

/** A chalk board on a pin, leaning back a little. */
export function board(m: Shape, x: number, y: number, z: number, n: number, wide = 0.27): void {
  const h = wide * 0.75;
  m.rod([x, y, z], [x, y + 0.16, z - 0.01], 0.005, plain(STEEL), 3);
  m.block(x - wide / 2 - 0.012, x + wide / 2 + 0.012, z - 0.02, z - 0.004, [y + 0.14, y + 0.14], [y + 0.165 + h, y + 0.165 + h], wood('#8a5a34'), 'f');
  m.quad([x - wide / 2, y + 0.152, z], [x + wide / 2, y + 0.152, z], [x + wide / 2, y + 0.152 + h, z], [x - wide / 2, y + 0.152 + h, z], LETTERS, 0.12, boardOf(n));
}

/** A painted sign, seen from both sides; `y` = its lower edge. */
export function sign(m: Shape, x: number, y: number, z: number, wide: number, high: number, rect: readonly number[]): void {
  m.quad([x - wide / 2, y, z + 0.006], [x + wide / 2, y, z + 0.006], [x + wide / 2, y + high, z + 0.006], [x - wide / 2, y + high, z + 0.006], LETTERS, 0.25, rect);
  m.quad([x + wide / 2, y, z - 0.006], [x - wide / 2, y, z - 0.006], [x - wide / 2, y + high, z - 0.006], [x + wide / 2, y + high, z - 0.006], LETTERS, 0.25, rect);
}

/** Scales with a dial over the pan. */
export function scales(m: Shape, x: number, y: number, z: number): void {
  m.block(x - 0.15, x + 0.15, z - 0.14, z + 0.14, [y, y], [y + 0.13, y + 0.1], plain('#d9dcd6'), '');
  m.turned(x, z, [[0.02, y + 0.12], [0.02, y + 0.17], [0.2, y + 0.18], [0.21, y + 0.21]], 16, plain('#c9cfd1'));
  m.rod([x, y + 0.1, z - 0.13], [x, y + 0.42, z - 0.13], 0.03, plain('#d9dcd6'), 6);
  m.rod([x, y + 0.52, z - 0.164], [x, y + 0.52, z - 0.096], 0.149, plain('#a8322b'), 14);
  for (const e of [1, -1]) for (let i = 0; i < 12; i++) {
    const at = (k: number, r: number): V => [x + Math.cos((k / 12) * 2 * Math.PI) * r, y + 0.52 + Math.sin((k / 12) * 2 * Math.PI) * r, z - 0.13 + e * 0.035];
    m.tri([x, y + 0.52, z - 0.13 + e * 0.036], at(i, 0.13), at(i + 1, 0.13), plain('#f7f5ec'));
    m.quad(at(i, 0.13), at(i, 0.15), at(i + 1, 0.15), at(i + 1, 0.13), plain('#a8322b'));
  }
  for (const e of [1, -1]) m.tri([x - 0.008, y + 0.52, z - 0.13 + e * 0.04], [x + 0.008, y + 0.52, z - 0.13 + e * 0.04], [x + 0.07, y + 0.61, z - 0.13 + e * 0.04], plain('#1d1d1f'));
}

/** A steel tray that leans towards the customers, heaped with ice. Returns the height of the ice at a place. */
export function tray(m: Shape, x0: number, x1: number, y: number, half: number, rise: number): (z: number) => number {
  const at = (z: number, up = 0): number => y + ((half - z) / (2 * half)) * rise + up;
  const rim = plain('#c3c9cb');
  m.quad([x0, at(half), half], [x1, at(half), half], [x1, at(half, 0.07), half], [x0, at(half, 0.07), half], rim);
  for (const [x, e] of [[x0, -1], [x1, 1]] as const) m.quad([x, at(e > 0 ? half : -half), e > 0 ? half : -half], [x, at(e > 0 ? -half : half), e > 0 ? -half : half], [x, at(e > 0 ? -half : half, 0.07), e > 0 ? -half : half], [x, at(e > 0 ? half : -half, 0.07), e > 0 ? half : -half], rim);
  // the ice in humps
  const [n, k] = [6, 6];
  const p = (i: number, j: number): V => {
    const [x, z] = [x0 + 0.01 + ((x1 - x0 - 0.02) * i) / n, -half + 0.01 + ((2 * half - 0.02) * j) / k];
    const edge = i === 0 || i === n || j === 0 || j === k;
    return [x, at(z, edge ? 0.05 : 0.065 + 0.035 * dice(i * 7 + j, Math.round(x0 * 10))), z];
  };
  for (let i = 0; i < n; i++) for (let j = 0; j < k; j++) m.quad(p(i, j + 1), p(i + 1, j + 1), p(i + 1, j), p(i, j), ICE, 0.1);
  return (z) => at(z, 0.075);
}

export function lemon(m: Shape, x: number, y: number, z: number): void {
  m.turned(x, z, [[0, y], [0.028, y + 0.012], [0.03, y + 0.024], [0, y + 0.026]], 9, plain('#f2d23c'));
}
export const parsley = (m: Shape, x: number, y: number, z: number): void => m.turned(x, z, [[0.02, y], [0.045, y + 0.025], [0.025, y + 0.045], [0, y + 0.05]], 7, leaf('#9ad65c'));

/** Crates of plastic, boxes of white foam with lids, a gas bottle, a bucket: behind and beside a stall. */
export function stores(m: Shape, n: number, half: number): void {
  for (let i = 0; i < 7; i++) {
    const [x, z] = [-half + 0.4 + (i % 4) * 0.62 + dice(n, i) * 0.1, -1.95 - (i > 3 ? 0.46 : 0)];
    for (let k = 0; k <= Math.floor(dice(n, i + 9) * 3); k++) {
      const foam = dice(n + i, k) < 0.45;
      m.box(x, k * 0.29, z, 0.56, 0.24, 0.38, plain(foam ? '#f3f5f4' : ['#2a5fa8', '#b5322a', '#3d7a4a', '#d9a32c'][(n + i + k) % 4]!), '');
      if (foam) m.box(x, k * 0.29 + 0.24, z, 0.6, 0.045, 0.42, plain('#fbfcfb'), '');
    }
  }
  const [x, z] = [half + 0.35, -1.2];
  if (n % 2) m.turned(x, z, [[0.15, 0], [0.155, 0.05], [0.155, 0.5], [0.08, 0.6], [0.09, 0.7], [0.09, 0.72]], 12, plain(n % 4 === 1 ? '#c5412f' : '#8b9296'));
  else m.turned(x, z, [[0.12, 0], [0.15, 0.3], [0.13, 0.3], [0.1, 0.05]], 12, plain('#3b4045'));
}

/** Between two stalls: crates one on the other, an open one with ice, a bin, a hand truck. */
export function pile(m: Shape, n: number, x: number): void {
  const colours = ['#2a5fa8', '#b5322a', '#3d7a4a', '#d9a32c'];
  const kind = n % 3;
  for (let k = 0; k < 3 - (n % 2); k++) crate(m, x - 0.45, k * 0.3, -0.4, colours[(n + k) % 4]!, k === 2 - (n % 2));
  if (kind === 0) {
    // a bin with a black bag in it
    m.turned(x + 0.35, -0.35, [[0.2, 0], [0.24, 0.72], [0.25, 0.74], [0.22, 0.74], [0.16, 0.7], [0, 0.66]], 14, plain('#33383b'));
  } else if (kind === 1) {
    m.rod([x + 0.2, 0.1, -0.55], [x + 0.2, 1.15, -0.8], 0.018, plain(STEEL), 5), m.rod([x + 0.6, 0.1, -0.55], [x + 0.6, 1.15, -0.8], 0.018, plain(STEEL), 5);
    m.rod([x + 0.2, 1.15, -0.8], [x + 0.6, 1.15, -0.8], 0.02, plain('#b5322a'), 5), m.box(x + 0.4, 0.02, -0.42, 0.42, 0.02, 0.26, plain(STEEL), '');
    for (const e of [0.14, 0.66]) m.rod([x + e - 0.02, 0.11, -0.6], [x + e + 0.02, 0.11, -0.6], 0.11, plain('#1d1d1f'), 12);
    for (let k = 0; k < 2; k++) m.box(x + 0.4, 0.05 + k * 0.29, -0.4, 0.5, 0.25, 0.34, plain('#f3f5f4'), ''), m.box(x + 0.4, 0.3 + k * 0.29, -0.4, 0.54, 0.035, 0.38, plain('#fbfcfb'), '');
  } else crate(m, x + 0.35, 0, -0.25, colours[(n + 2) % 4]!, true), crate(m, x + 0.35, 0, -0.75, colours[(n + 1) % 4]!, false);
}
/** An open crate of plastic with a rim; full of ice with fish on it, or empty. */
function crate(m: Shape, x: number, y: number, z: number, colour: string, full: boolean): void {
  const c = plain(colour);
  for (const e of [-1, 1]) m.box(x + e * 0.27, y, z, 0.025, 0.28, 0.4, c, ''), m.box(x, y, z + e * 0.19, 0.55, 0.28, 0.025, c, '');
  m.box(x, y + 0.02, z, 0.53, 0.02, 0.37, c, '');
  if (!full) return;
  m.box(x, y + 0.04, z, 0.52, 0.17, 0.36, ICE, '');
  for (let i = 0; i < 6; i++) m.rod([x - 0.2 + i * 0.075, y + 0.225, z - 0.12], [x - 0.17 + i * 0.075, y + 0.225, z + 0.13], 0.024, plain(i % 2 ? '#7f97a6' : '#5b7585'), 6);
}

/** Paving of the market place between two corners, damp from hosing down: here more, there less. `y` = its height. */
export function paving(m: Shape, x0: number, x1: number, z0: number, z1: number, y: (x: number, z: number) => number): void {
  const at = (x: number, z: number): V => [x, y(x, z), z];
  const damp = (x: number, z: number): number => -Math.min(0.85, Math.max(0.15, 0.48 + 0.3 * Math.sin(x * 0.83 + 1.7 * Math.sin(z * 0.31)) + 0.24 * Math.sin(z * 0.57 + x * 0.21)));
  for (let x = x0; x < x1; x++) for (let z = z0; z < z1; z++) {
    const [p, q] = [x + 1, z + 1];
    m.quad(at(x, q), at(p, q), at(p, z), at(x, z), SETTS, [damp(x, q), damp(p, q), damp(p, z), damp(x, z)]);
  }
}

/** Water that has run out from under the counter: a dark patch without a straight edge, and a run away from it. */
export function wet(m: Shape, n: number, half: number): void {
  const blob = (x: number, z: number, a: number, b: number, k: number): void => {
    const at = (i: number): V => {
      const t = (i / 18) * 2 * Math.PI;
      const r = 0.72 + 0.3 * dice(i % 18, n * 3 + k) + 0.16 * Math.sin(3 * t + n);
      return [x + Math.cos(t) * a * r, 0.035, z + Math.sin(t) * b * r];
    };
    for (let i = 0; i < 18; i++) m.tri([x, 0.035, z], at(i + 1), at(i), WET, -1);
  };
  blob(-0.3 + dice(n, 1), 0.85, half * 0.95, 0.75, 1);
  blob(half * 0.5 - dice(n, 2) * 2, 1.7, 0.75, 0.4, 2);
  blob(dice(n, 3) - 0.5, -1.9, half * 0.7, 0.6, 3);
}

const FLAGS = ['#c8271e', '#f2efe6', '#2a5fa8', '#e9c21f', '#2f6b45'];
/** Small flags on a line that sags, from a to b in the frame of the shape. */
export function bunting(m: Shape, a: V, b: V, sag: number, first = 0): void {
  const long = Math.hypot(b[0] - a[0], b[2] - a[2]);
  const n = Math.round(long / 0.36);
  const at = (k: number): V => {
    const t = k / n;
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t];
  };
  for (let k = 0; k < n; k++) {
    const [p, q] = [at(k), at(k + 1)];
    m.rod(p, q, 0.006, plain('#e8e4d8'), 3);
    const [u, v] = [at(k + 0.12), at(k + 0.88)];
    const mid = at(k + 0.5);
    const swing = 0.05 * Math.sin(k * 1.7 + first);
    m.tri(u, [mid[0] + swing, mid[1] - 0.3, mid[2] + swing], v, plain(FLAGS[(k + first) % FLAGS.length]!), 0.08);
  }
}

/** The smoker: a tall iron box on wheels with an open door, fish hanging in it on rods, a chimney, wood beside it. */
export const CHIMNEY = [2.75, 2.75, -0.7] as const;
export function smoker(m: Shape, fish: (x: number, y: number, z: number) => void): void {
  const iron = plain('#3a3634');
  const [x, z] = [CHIMNEY[0], CHIMNEY[2]];
  m.block(x - 0.5, x + 0.5, z - 0.4, z + 0.4, [0.3, 0.3], [0.5, 0.5], iron, '');
  for (const [a, b] of [[x - 0.5, x - 0.46], [x + 0.46, x + 0.5]] as const) m.block(a, b, z - 0.4, z + 0.4, [0.5, 0.5], [1.95, 1.95], iron, '');
  m.quad([x - 0.5, 0.5, z - 0.38], [x + 0.5, 0.5, z - 0.38], [x + 0.5, 1.95, z - 0.38], [x - 0.5, 1.95, z - 0.38], plain('#221d1a'));
  m.block(x - 0.52, x + 0.52, z - 0.42, z + 0.42, [1.95, 1.95], [2.02, 2.02], iron, '');
  m.turned(x, z, [[0.09, 2.02], [0.09, 2.6], [0.15, 2.62], [0.15, 2.68], [0, 2.75]], 10, iron);
  // the door stands open
  m.quad([x + 0.5, 0.5, z + 0.4], [x + 1.0, 0.5, z + 1.0], [x + 1.0, 1.95, z + 1.0], [x + 0.5, 1.95, z + 0.4], iron);
  m.quad([x - 0.45, 0.52, z - 0.3], [x + 0.45, 0.52, z - 0.3], [x + 0.45, 0.52, z + 0.35], [x - 0.45, 0.52, z + 0.35], plain('#2a201b'));
  for (let i = 0; i < 60; i++) m.box(x - 0.42 + dice(i, 1) * 0.84, 0.52, z - 0.28 + dice(i, 2) * 0.58, 0.05, 0.03, 0.04, plain(i % 4 ? '#3a2a22' : '#ff6a24'), 'u');
  for (const up of [1.82, 1.32]) for (const d of [-0.16, 0.14]) {
    m.rod([x - 0.46, up, z + d], [x + 0.46, up, z + d], 0.008, plain('#8d8780'), 4);
    for (let i = 0; i < 5; i++) fish(x - 0.36 + i * 0.18, up, z + d);
  }
  for (const e of [-0.36, 0.36]) m.rod([x + e, 0.16, z - 0.34], [x + e, 0.16, z - 0.26], 0.16, plain('#1d1d1f'), 12);
  for (let i = 0; i < 9; i++) m.rod([x + 0.75 + (i % 3) * 0.13, 0.07 + Math.floor(i / 3) * 0.12, z - 0.3], [x + 0.75 + (i % 3) * 0.13, 0.07 + Math.floor(i / 3) * 0.12, z + 0.25], 0.06, wood('#a07a50'), 7);
}

/** A gull, wings out (`up` = tips over the body) or sitting; it looks along −z. */
export function gull(m: Shape, x: number, y: number, z: number, sits: boolean, turn = 0): void {
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  const at = (u: number, v: number, w: number): V => [x + u * c + w * s, y + v, z - u * s + w * c];
  const [white, grey, black] = [plain('#fbfbf8'), plain('#b3bac0'), plain('#2b2d30')];
  const ring: [number, number, number][] = [[-0.25, 0.02, 0.03], [-0.2, 0.045, 0.05], [-0.08, 0.075, 0.02], [0.08, 0.06, 0], [0.24, 0.012, 0.01]];
  const p = (i: number, k: number): V => at(Math.cos((k / 6) * 2 * Math.PI) * ring[i]![1], ring[i]![2] + Math.sin((k / 6) * 2 * Math.PI) * ring[i]![1], ring[i]![0]);
  for (let i = 0; i < 4; i++) for (let k = 0; k < 6; k++) m.quad(p(i, k), p(i + 1, k), p(i + 1, k + 1), p(i, k + 1), white);
  for (const e of [-1, 1]) m.tri(at(e * 0.015, 0.03, -0.25), at(0, 0.045, -0.25), at(0, 0.02, -0.32), plain('#e9b52c'));
  if (sits) {
    for (const e of [-1, 1]) {
      m.tri(at(e * 0.075, 0.05, -0.12), at(e * 0.05, -0.02, 0.05), at(e * 0.03, 0.05, 0.32), grey), m.tri(at(e * 0.075, 0.05, -0.12), at(e * 0.03, 0.05, 0.32), at(e * 0.02, 0.1, 0), grey);
      m.rod(at(e * 0.03, -0.06, 0), at(e * 0.03, -0.17, 0), 0.006, plain('#e0a08a'), 3);
    }
    return;
  }
  for (const e of [-1, 1]) {
    const w = [at(e * 0.05, 0.05, -0.09), at(e * 0.05, 0.05, 0.1), at(e * 0.32, 0.17, 0.05), at(e * 0.32, 0.17, -0.13), at(e * 0.62, 0.1, 0.1), at(e * 0.7, 0.08, 0.14)] as const;
    m.quad(w[0], w[1], w[2], w[3], grey), m.tri(w[3], w[2], w[4], grey), m.tri(w[4], w[5], w[3], black);
  }
}
