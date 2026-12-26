// The small things on the square: light masts, flags, steel posts, an advertising column, bottle banks, bicycles at their
// stands, bins, manhole covers. Placed by the region's content/riverside/castle-square.json.
import type { BoxCollision } from '../../core/types';
import { compassToHeading } from '../../core/coords';
import { leaf, P, plain } from './build';
import type { Shape, V } from './shape';

export type Thing = [kind: string, x: number, z: number, to?: number];
type Make = (m: Shape, n: number, halo: (x: number, y: number, z: number) => void) => void;

const ZINC = '#8d9496';
const GREY = '#4c5154';
const FRAMES = ['#1f3f6e', '#20242a', '#8c1f1c', '#3f6b46', '#b9bcbd'];
const FLAGS = [['#c8271e', '#f2efe6'], ['#f2efe6', '#c8271e'], ['#2a5fa8', '#f2efe6']];

function wheel(m: Shape, z: number, r: number): void {
  const n = 14;
  const at = (k: number, q: number): V => [0, r + Math.cos((k / n) * 2 * Math.PI) * q, z + Math.sin((k / n) * 2 * Math.PI) * q];
  for (let k = 0; k < n; k++) m.rod(at(k, r - 0.02), at(k + 1, r - 0.02), 0.018, plain('#17181a'), 4);
  for (let k = 0; k < n; k += 2) m.rod(at(k, 0), at(k, r - 0.03), 0.0025, plain('#c9cccc'), 3);
}

const THINGS: Record<string, { make: Make; solid?: [number, number, number] }> = {
  /** A tall mast with four spotlights, as they light the square. */
  mast: {
    solid: [0.16, 0.16, 6],
    make: (m, _n, halo) => {
      m.turned(0, 0, [[0.26, 0], [0.26, 0.04], [0.13, 0.08], [0.12, 1.2], [0.075, 11.5], [0, 11.55]], 10, plain(ZINC));
      m.box(0, 0.6, 0.12, 0.12, 0.34, 0.02, plain('#7b8284'));
      [8.6, 9.5, 10.4, 11.2].forEach((y, i) => {
        const t = i * 1.5 + 0.4;
        const [c, s] = [Math.cos(t), Math.sin(t)];
        m.rod([0, y, 0], [c * 0.42, y, s * 0.42], 0.025, plain(ZINC));
        m.turned(c * 0.5, s * 0.5, [[0, y - 0.13], [0.15, y - 0.1]], 10, plain('#fff1d0'), 5);
        m.turned(c * 0.5, s * 0.5, [[0.16, y - 0.12], [0.17, y + 0.12], [0.08, y + 0.22], [0, y + 0.23]], 10, plain(GREY));
        halo(c * 0.5, y - 0.14, s * 0.5);
      });
    },
  },
  flag: {
    solid: [0.08, 0.08, 4],
    make: (m, n) => {
      m.turned(0, 0, [[0.16, 0], [0.16, 0.05], [0.07, 0.07], [0.04, 8], [0.07, 8.03], [0, 8.14]], 8, plain('#e6e7e4'));
      const [a, b] = FLAGS[n % 3]!;
      // hangs from an arm, long and narrow, a little in the wind
      m.rod([0, 7.8, 0], [1.15, 7.8, 0], 0.018, plain('#e6e7e4'), 4);
      const w = (k: number, h: number): number => 0.13 * Math.sin(k * 1.3 + h * 0.9 + n) * (h / 6);
      for (let k = 0; k < 4; k++) for (let h = 0; h < 7; h++) {
        const v = (i: number, j: number): V => [0.06 + i * 0.27 + 0.05 * Math.sin(j * 0.6 + n) * (j / 7), 7.76 - j * 0.48, w(i, j)];
        m.quad(v(k, h + 1), v(k + 1, h + 1), v(k + 1, h), v(k, h), plain(k < 2 ? a! : b!));
      }
    },
  },
  post: { solid: [0.05, 0.05, 0.95], make: (m) => m.turned(0, 0, [[0.05, 0], [0.05, 0.92], [0.036, 0.97], [0, 0.975]], 8, plain(ZINC)) },
  /** Advertising column: posters of invented events all round, a cap. */
  column: {
    solid: [0.66, 0.66, 3.4],
    make: (m) => {
      m.turned(0, 0, [[0.74, 0], [0.74, 0.28], [0.64, 0.34]], 20, P.dark);
      const n = 20;
      for (let k = 0; k < n; k++) {
        const at = (q: number, y: number): V => [Math.sin((q / n) * 2 * Math.PI) * 0.64, y, Math.cos((q / n) * 2 * Math.PI) * 0.64];
        const u = (q: number): number => (q % 5) / 5 + 0.0;
        const [u0, v0] = [u(k), Math.floor(k / 5) % 2 ? 0 : 0.5];
        for (const [y0, y1, w] of [[0.34, 1.72, 0], [1.72, 3.1, 0.5]] as const) {
          const e = (v0 + w) % 1;
          m.quad(at(k, y0), at(k + 1, y0), at(k + 1, y1), at(k, y1), P.posters, 0, [u0, e + 0.002, u0 + 0.2, e + 0.498]);
        }
      }
      m.turned(0, 0, [[0.64, 3.1], [0.74, 3.13], [0.76, 3.24], [0.6, 3.36], [0.16, 3.62], [0.05, 3.9], [0, 3.92]], 20, plain('#39464a'));
    },
  },
  bottles: {
    solid: [0.62, 0.62, 1.7],
    make: (m, n) => {
      m.turned(0, 0, [[0.62, 0.06], [0.64, 1.45], [0.56, 1.66], [0, 1.72]], 14, plain(['#2f6b45', '#d9dcd8', '#6b4a2c'][n % 3]!));
      m.turned(0, 0, [[0.66, 0], [0.66, 0.08]], 14, plain(GREY));
      for (const e of [-1, 1]) m.turned(e * 0.62, 0, [[0, 1.12], [0.09, 1.16], [0.09, 1.3], [0, 1.34]], 8, plain('#17181a'));
    },
  },
  bin: {
    solid: [0.22, 0.22, 1],
    make: (m) => {
      m.turned(0, 0, [[0.21, 0.12], [0.23, 0.82], [0.24, 0.84], [0.24, 0.92], [0.12, 1.02], [0, 1.03]], 12, plain('#5a6064'));
      m.turned(0, 0, [[0.05, 0], [0.05, 0.14]], 6, plain('#2f3336'));
      m.quad([-0.12, 0.74, 0.235], [0.12, 0.74, 0.235], [0.12, 0.81, 0.24], [-0.12, 0.81, 0.24], plain('#15171a'));
    },
  },
  /** A bent tube to lock a bicycle to. */
  stand: {
    solid: [0.04, 0.4, 0.8],
    make: (m) => {
      const pts: V[] = [[0, 0, -0.38], [0, 0.66, -0.38], [0, 0.8, -0.26], [0, 0.8, 0.26], [0, 0.66, 0.38], [0, 0, 0.38]];
      for (let i = 0; i + 1 < pts.length; i++) m.rod(pts[i]!, pts[i + 1]!, 0.024, plain(ZINC), 6);
    },
  },
  bicycle: {
    solid: [0.2, 0.85, 1],
    make: (m, n) => {
      const paint = plain(FRAMES[n % 5]!);
      const black = plain('#1c1d20');
      const r = 0.34;
      wheel(m, -0.52, r), wheel(m, 0.54, r);
      const [axle, crank, seat, head]: V[] = [[0, r, 0.54], [0, 0.29, 0.08], [0, 0.78, 0.24], [0, 0.82, -0.32]];
      // a lady's frame every third time: the upper tube runs low
      const low: V = n % 3 === 0 ? [0, 0.46, 0.13] : [0, 0.74, 0.225];
      for (const [a, b, w] of [[crank, seat, 0.016], [low, head, 0.016], [crank, [0, 0.7, -0.34], 0.019], [axle, crank, 0.011], [axle, [0, 0.72, 0.22], 0.01], [head, [0, r, -0.52], 0.014], [head, [0, 1.02, -0.27], 0.012]] as [V, V, number][]) m.rod(a, b, w, paint, 5);
      m.rod([-0.28, 1.04, -0.2], [0, 1.02, -0.28], 0.012, plain('#c9cccc'), 5), m.rod([0.28, 1.04, -0.2], [0, 1.02, -0.28], 0.012, plain('#c9cccc'), 5);
      m.rod([-0.28, 1.04, -0.2], [-0.28, 1.04, -0.1], 0.017, black, 5), m.rod([0.28, 1.04, -0.2], [0.28, 1.04, -0.1], 0.017, black, 5);
      m.rod(seat!, [0, 0.93, 0.28], 0.013, plain('#c9cccc'), 5);
      m.block(-0.075, 0.075, 0.18, 0.42, [0.93, 0.93], [0.98, 0.98], black, '');
      m.rod([-0.09, 0.29, 0.08], [0.09, 0.29, 0.08], 0.02, black, 6);
      m.rod([0.07, 0.29, 0.08], [0.08, 0.13, 0.14], 0.01, black, 4), m.rod([-0.07, 0.29, 0.08], [-0.08, 0.45, 0.02], 0.01, black, 4);
      // luggage rack, lamp, basket
      m.block(-0.07, 0.07, 0.42, 0.8, [0.71, 0.71], [0.725, 0.725], black, '');
      m.rod([0.05, r, 0.54], [0.05, 0.71, 0.68], 0.006, black, 3);
      m.turned(0, -0.4, [[0, 0.78], [0.04, 0.8], [0.04, 0.86], [0, 0.88]], 8, plain('#d5d8d8'));
      if (n % 4 === 1) for (const y of [0.74, 0.82, 0.9, 0.98]) for (const e of [-1, 1]) m.rod([e * 0.15, y, 0.46], [e * 0.16, y, 0.78], 0.006, plain('#8a6b42'), 3), m.rod([-0.15, y, e > 0 ? 0.46 : 0.78], [0.15, y, e > 0 ? 0.46 : 0.78], 0.006, plain('#8a6b42'), 3);
    },
  },
  /** Globe lamp as at the wall. */
  globe: {
    solid: [0.11, 0.11, 4.5],
    make: (m, _n, halo) => {
      m.turned(0, 0, [[0.11, 0], [0.11, 0.5], [0.07, 0.55], [0.055, 4.5], [0.12, 4.55], [0.12, 4.62]], 9, plain('#e9e8e2'));
      m.turned(0, 0, [[0.08, 4.6], [0.2, 4.68], [0.27, 4.86], [0.2, 5.05], [0.09, 5.12], [0, 5.13]], 12, plain('#fff3d8'), 5);
      halo(0, 4.86, 0);
    },
  },
  /** An old ship's anchor on a block of basalt, leaning on its stock. */
  anchor: {
    solid: [1.1, 0.6, 1.2],
    make: (m) => {
      const iron = plain('#25282b');
      m.block(-1.15, 1.15, -0.6, 0.6, [0, 0], [0.42, 0.42], P.basalt, '');
      m.block(-1.2, 1.2, -0.65, 0.65, [0.42, 0.42], [0.5, 0.5], P.ashlar, '');
      const at = (u: number, v: number): V => [u, 0.62 + v * 0.94, 0.28 - v * 0.34];
      m.rod(at(0, 0.02), at(0, 1.75), 0.075, iron, 8);
      // arms in a bow, a fluke at each end
      for (const e of [-1, 1]) {
        const bow = Array.from({ length: 6 }, (_, k) => at(e * Math.sin(k * 0.24) * 0.86, 0.86 - Math.cos(k * 0.24) * 0.86));
        for (let k = 0; k < 5; k++) m.rod(bow[k]!, bow[k + 1]!, 0.08 - k * 0.007, iron, 7);
        const [x, y, z] = bow[5]!;
        m.tri([x - e * 0.26, y - 0.02, z + 0.13], [x + e * 0.02, y - 0.16, z - 0.15], [x + e * 0.12, y + 0.24, z], iron);
        m.tri([x + e * 0.12, y + 0.24, z], [x + e * 0.02, y - 0.16, z - 0.15], [x - e * 0.26, y - 0.02, z + 0.13], iron);
      }
      // the stock lies across, the ring hangs at the top
      const s = at(0, 1.5);
      m.rod([s[0], s[1] - 0.1, s[2] - 0.75], [s[0], s[1] + 0.12, s[2] + 0.75], 0.05, iron, 7);
      for (let k = 0; k < 10; k++) {
        const p = (i: number): V => [Math.sin((i / 10) * 2 * Math.PI) * 0.17, 0.62 + 1.9 * 0.94 + Math.cos((i / 10) * 2 * Math.PI) * 0.17, -0.36];
        m.rod(p(k), p(k + 1), 0.024, iron, 5);
      }
    },
  },
  /** A tub of concrete with flowers. */
  tub: {
    solid: [0.55, 0.55, 0.7],
    make: (m, n) => {
      m.turned(0, 0, [[0.42, 0], [0.55, 0.5], [0.58, 0.56], [0.5, 0.56], [0.48, 0.5]], 14, plain('#a9a69e'));
      m.turned(0, 0, [[0.5, 0.5], [0.44, 0.68], [0.2, 0.8], [0, 0.82]], 12, leaf('#4d7a36'));
      const bloom = plain(['#d8433a', '#f0c63a', '#e9e4ee', '#c45a9c'][n % 4]!);
      for (let i = 0; i < 26; i++) {
        const [t, r] = [i * 2.4, 0.09 + ((i * 7) % 11) * 0.033];
        m.turned(Math.cos(t) * r, Math.sin(t) * r, [[0, 0.7], [0.045, 0.83 - r * 0.24], [0, 0.87 - r * 0.24]], 5, bloom);
      }
    },
  },
  /** Ice cream from a cart with two wheels and a striped roof. */
  ice: {
    solid: [0.65, 0.95, 2],
    make: (m) => {
      const body = plain('#f3ead2');
      m.block(-0.45, 0.45, -0.85, 0.85, [0.16, 0.16], [1.05, 1.05], body, '');
      m.block(-0.5, 0.5, -0.9, 0.9, [1.05, 1.05], [1.1, 1.1], plain('#b9c0c2'), '');
      for (let i = 0; i < 6; i++) m.turned(i % 2 ? 0.18 : -0.18, -0.55 + Math.floor(i / 2) * 0.55, [[0.14, 1.1], [0.13, 1.17], [0.03, 1.22], [0, 1.22]], 10, plain('#ccd2d3'));
      m.block(-0.46, 0.46, -0.86, 0.86, [0.72, 0.72], [0.84, 0.84], plain('#d8607a'), 'ub');
      for (const [x, z] of [[-0.42, -0.8], [0.42, -0.8], [-0.42, 0.8], [0.42, 0.8]] as const) m.rod([x, 1.1, z], [x, 2.05, z], 0.018, plain(ZINC), 5);
      const stripes = 8;
      for (let k = 0; k < stripes; k++) {
        const [a, b] = [-1.05 + (k * 2.1) / stripes, -1.05 + ((k + 1) * 2.1) / stripes];
        const c = plain(k % 2 ? '#f5f1e6' : '#d8607a');
        for (const e of [-1, 1]) {
          const q: [V, V, V, V] = [[e * 0.72, 2.02, a], [e * 0.72, 2.02, b], [0, 2.4, b], [0, 2.4, a]];
          if (e > 0) m.quad(q[1], q[0], q[3], q[2], c), m.quad(q[0], q[1], q[2], q[3], c);
          else m.quad(q[0], q[1], q[2], q[3], c), m.quad(q[1], q[0], q[3], q[2], c);
          m.block(Math.min(e * 0.7, e * 0.73), Math.max(e * 0.7, e * 0.73), a, b, [1.88, 1.88], [2.03, 2.03], c, '');
        }
      }
      m.warp = ((keep) => (v: V): V => keep([v[0] + 0.5, v[1], v[2]]))(m.warp);
      wheel(m, 0, 0.34);
    },
  },
  manhole: {
    make: (m) => {
      m.turned(0, 0, [[0.4, 0.024], [0.33, 0.026]], 18, plain('#6f6d68'));
      m.turned(0, 0, [[0.33, 0.026], [0.05, 0.029], [0, 0.029]], 18, (i, k) => plain((k + i) % 2 ? '#3a3835' : '#4a4743'));
    },
  },
};

const turned = (t: Thing): number => compassToHeading(t[3] ?? 0);

/** `back` = from the world into the frame of the mesh. */
export function buildThings(m: Shape, list: readonly Thing[], groundAt: (x: number, z: number) => number | null, back: (v: V) => V, halos: number[]): void {
  list.forEach((t, n) => {
    const [kind, x, z] = t;
    const y = groundAt(x, z);
    if (y === null) return;
    const h = turned(t);
    const [c, s] = [Math.cos(h), Math.sin(h)];
    m.warp = ([p, q, r]) => back([x + p * c + r * s, y + q, z - p * s + r * c]);
    THINGS[kind]!.make(m, n, (p, q, r) => halos.push(...m.warp([p, q, r])));
  });
}

export const thingSolids = (list: readonly Thing[], groundAt: (x: number, z: number) => number | null): BoxCollision[] =>
  list.flatMap((t) => {
    const size = THINGS[t[0]]?.solid;
    const y = groundAt(t[1], t[2]);
    return size && y !== null ? [{ x: t[1], z: t[2], y0: y - 0.1, y1: y + size[2], hx: size[0], hz: size[1], rotation: turned(t) }] : [];
  });
export const known = (kind: string): boolean => kind in THINGS;
