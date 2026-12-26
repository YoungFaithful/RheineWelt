// Dressing for a picture only (`riverside.dress(true)`): what real photographs of the bank are full of and what a playing
// machine need not carry. Leaves, crumbs, cups and cigarette ends on the ground, pigeons, bottles and bags beside those who
// sit on the steps, and many more people under way, with rucksacks, cameras and children. The game never loads this file.
import type { Reveller } from '../../game/events/shared/crowd';
import { costume, type Costume } from '../../game/events/shared/crowd/costumes';
import type { Bank } from './bank';
import { plain } from './build';
import type { Shape, V } from './shape';

export { WEAR } from './wear';

const TAU = 2 * Math.PI;
/** The same numbers each time, one after the other. */
function numbers(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Colour of the top, and of the rucksack on it. */
const TOPS: [string, string][] = [['#f3f1ea', '#5d2a24'], ['#5d87b5', '#3f4a3a'], ['#b63a32', '#222428'], ['#23272f', '#7a6242'], ['#dfc37a', '#2c3a52'], ['#7c9a77', '#5d2a24'], ['#e3a3b0', '#3f4a3a'], ['#8f9599', '#222428'], ['#3f5f86', '#7a6242'], ['#c9793f', '#2c3a52']];
const LEGS: [string, string][] = [['#3f5676', '#ffffff'], ['#a8987a', '#ffffff'], ['#26282d', '#ffffff'], ['#6d7f93', '#ffffff'], ['#d8d3c5', '#ffffff']];
const dressed = (wear: string[] = []): Costume => costume(TOPS, 'plain', LEGS, 'plain', wear);
export const COSTUMES: Readonly<Record<string, Costume>> = { walker: dressed(), rucksack: dressed(['rucksack']), satchel: dressed(['satchel']), camera: dressed(['camera']), cup: dressed(['cup']) };

type Ground = (x: number, z: number) => number | null;

const LEAVES = ['#a8893c', '#8a6a32', '#b59a4a', '#6f7a3a', '#9a5f2c'];
const SCRAPS = ['#efece4', '#d8d5cc', '#c8a878', '#b9bcbd', '#c23b30', '#e4c04a'];

function flat(m: Shape, x: number, y: number, z: number, long: number, wide: number, turn: number, curl: number, colour: string): void {
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  const at = (u: number, v: number, h: number): V => [x + u * c - v * s, y + h, z + u * s + v * c];
  m.quad(at(-long, 0, curl), at(0, wide, 0.004), at(long, 0, curl * 0.6), at(0, -wide, 0.004), plain(colour));
}

function pigeon(m: Shape, x: number, y: number, z: number, turn: number, pecks: boolean, n: number): void {
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  const keep = m.warp;
  m.warp = ([u, v, w]) => keep([x + u * c + w * s, y + v, z - u * s + w * c]);
  const [grey, dark] = [plain(['#7f8890', '#6c757e', '#a9a39a'][n % 3]!), plain('#4b535c')];
  const ball = (cx: number, cy: number, cz: number, rx: number, ry: number, rz: number, paint = grey): void => {
    const [N, K] = [8, 6];
    const at = (i: number, k: number): V => [cx + Math.sin((i / K) * Math.PI) * Math.cos((k / N) * TAU) * rx, cy - Math.cos((i / K) * Math.PI) * ry, cz + Math.sin((i / K) * Math.PI) * Math.sin((k / N) * TAU) * rz];
    for (let i = 0; i < K; i++) for (let k = 0; k < N; k++) m.quad(at(i, k + 1), at(i, k), at(i + 1, k), at(i + 1, k + 1), paint);
  };
  ball(0, 0.105, 0, 0.055, 0.055, 0.105);
  ball(0, 0.1, 0.12, 0.028, 0.014, 0.07, dark);
  const [hy, hz] = pecks ? [0.045, -0.14] : [0.2, -0.095];
  m.rod([0, 0.12, -0.07], [0, hy, hz], 0.024, plain('#4f6a5e'), 6);
  ball(0, hy, hz, 0.024, 0.024, 0.028, dark);
  m.rod([0, hy, hz - 0.02], [0, hy - 0.008, hz - 0.05], 0.005, plain('#3a3835'), 4);
  for (const e of [-1, 1]) m.rod([e * 0.02, 0.06, 0], [e * 0.022, 0, -0.01], 0.004, plain('#b0554a'), 4);
  m.warp = keep;
}

function bottle(m: Shape, x: number, y: number, z: number, lies: boolean, turn: number): void {
  if (lies) return m.rod([x, y + 0.032, z], [x + Math.cos(turn) * 0.19, y + 0.03, z + Math.sin(turn) * 0.19], 0.031, plain('#4a2a14'), 8);
  m.turned(x, z, [[0.031, y], [0.031, y + 0.14], [0.013, y + 0.19], [0.013, y + 0.23], [0, y + 0.232]], 9, plain('#4a2a14'));
  m.turned(x, z, [[0.0318, y + 0.04], [0.0318, y + 0.1]], 9, plain('#e0d6b4'));
}

/** A bag set down: soft, higher than deep, its top drawn together, a strap. */
function bag(m: Shape, x: number, y: number, z: number, n: number, turn: number): void {
  const keep = m.warp;
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  m.warp = ([u, v, w]) => keep([x + u * c + w * 0.5 * s, y + v, z - u * s + w * 0.5 * c]);
  const paint = plain(['#2c3a52', '#5d2a24', '#3f4a3a', '#222428', '#8a6f45'][n % 5]!);
  const k = 0.8 + (n % 3) * 0.15;
  m.turned(0, 0, [[0.11 * k, 0], [0.135 * k, 0.05], [0.13 * k, 0.17 * k], [0.09 * k, 0.26 * k], [0.03, 0.29 * k], [0, 0.29 * k]], 12, paint);
  m.turned(0, 0.13 * k, [[0.07 * k, 0.04], [0.085 * k, 0.09], [0.06 * k, 0.15 * k]], 9, paint);
  for (let i = 0; i < 5; i++) m.rod([-0.05 + i * 0.02, 0.27 * k + 0.05 * Math.sin((i / 5) * Math.PI), 0], [-0.03 + i * 0.02, 0.27 * k + 0.05 * Math.sin(((i + 1) / 5) * Math.PI), 0], 0.008, plain('#1c1d20'), 4);
  m.warp = keep;
}

/** Everything that lies and pecks. `spots` = where things gather: x, z, radius. */
export function litter(m: Shape, spots: readonly (readonly [number, number, number])[], ground: Ground, steps: Bank | undefined, floor: (s: number, d: number) => number): void {
  const r = numbers(11);
  spots.forEach(([cx, cz, reach], q) => {
    const place = (): [number, number, number] | null => {
      const [t, d] = [r() * TAU, Math.sqrt(r()) * reach];
      const [x, z] = [cx + Math.cos(t) * d, cz + Math.sin(t) * d];
      const y = ground(x, z);
      return y === null ? null : [x, y + 0.006, z];
    };
    for (let i = 0; i < reach * 26; i++) {
      const p = place();
      if (!p) continue;
      const kind = r();
      if (kind < 0.62) flat(m, ...p, 0.035 + r() * 0.045, 0.02 + r() * 0.03, r() * TAU, 0.01 + r() * 0.025, LEAVES[Math.floor(r() * LEAVES.length)]!);
      else if (kind < 0.8) m.rod([p[0], p[1] + 0.004, p[2]], [p[0] + 0.03 * Math.cos(i), p[1] + 0.004, p[2] + 0.03 * Math.sin(i)], 0.004, plain(i % 3 ? '#e8dfca' : '#c98a4a'), 4);
      else if (kind < 0.985) flat(m, ...p, 0.02 + r() * 0.05, 0.02 + r() * 0.04, r() * TAU, r() * 0.02, SCRAPS[Math.floor(r() * SCRAPS.length)]!);
      else m.rod([p[0], p[1] + 0.035, p[2]], [p[0] + 0.09, p[1] + 0.035, p[2] + 0.02], 0.034, plain('#efece4'), 9);
    }
    if (q % 2 === 0) for (let i = 0; i < 9; i++) {
      const p = place();
      if (p) pigeon(m, p[0], p[1], p[2], r() * TAU, r() < 0.45, i);
    }
  });
  if (!steps?.data.steps) return;
  const { depth, groups } = steps.data.steps;
  for (let g = 1; g < groups; g++) for (let s = 1.5; s < steps.length - 1; s += 1.1 + r() * 2.2) {
    const d = (g * depth) / groups - 0.3 - r() * 0.2;
    const [p, y] = [steps.at(s, d), floor(s, d)];
    if (r() < 0.72) bottle(m, p.x, y, p.z, r() < 0.12, r() * TAU);
    else bag(m, p.x, y, p.z, Math.floor(r() * 30), r() * TAU);
  }
}

/** Lines along which people walk: from, to, half the width, how many. */
export type Way = readonly [x0: number, z0: number, x1: number, z1: number, wide: number, people: number];

/** People under way, alone and in twos and threes, some with a child. */
export function walkers(ways: readonly Way[], ground: Ground, kinds: readonly string[]): Reveller[] {
  const r = numbers(5);
  const out: Reveller[] = [];
  const wear = ['walker', 'walker', 'rucksack', 'satchel', 'walker', 'cup'];
  for (const [x0, z0, x1, z1, wide, people] of ways) {
    const l = Math.hypot(x1 - x0, z1 - z0);
    const [ux, uz] = [(x1 - x0) / l, (z1 - z0) / l];
    for (let n = 0; n < people;) {
      const together = 1 + Math.floor(r() * 2.8);
      const back = r() < 0.5 ? -1 : 1;
      const [a, d] = [r() * l, (r() * 2 - 1) * wide];
      for (let k = 0; k < together; k++, n++) {
        const side = d + k * 0.72;
        const along = a + (r() - 0.5) * 0.5;
        const [x, z] = [x0 + ux * along - uz * side, z0 + uz * along + ux * side];
        const y = ground(x, z);
        const child = k === 2 || (k === 1 && r() < 0.2);
        if (y !== null) out.push({
          x, z, y, heading: Math.atan2(-ux * back, -uz * back) + (r() - 0.5) * 0.25, kind: kinds[Math.floor(r() * kinds.length)]!, costume: child ? 'walker' : wear[Math.floor(r() * wear.length)]!,
          move: 'walk', size: child ? 0.62 + r() * 0.16 : 0.93 + r() * 0.13, pace: 0.8 + r() * 0.35, chance: r(),
        });
      }
    }
  }
  return out;
}
