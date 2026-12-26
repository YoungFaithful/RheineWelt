// What stands on the quay and on the promenade: terraces of the bars, lamps, benches, bollards, and the ship at its pontoon.
import type { Bank } from './bank';
import { leaf, P, plain, wood } from './build';
import { FACE, SIGN, signRect } from './look';
import { ROOF, stretches, type Item } from './plan';
import { type Paint, type Shape, type V } from './shape';

export interface Lamps {
  /** Lamps with a halo at night, in the frame of the shape: x, y, z in turn. */
  halos: number[];
}

const STEEL = '#3a3f42';
const WHITE = '#e9e8e2';
const CHAIR = ['#b9bec0', '#7d2a22', '#b9bec0', '#c9b48a'];

/** Puts what follows at a place on the bank, turned by `turn`. */
export function stand(m: Shape, b: Bank, s: number, d: number, turn = 0, y = d < 0 ? b.deck(s, d) : b.floor(s, d)): void {
  const [c, n] = [Math.cos(turn), Math.sin(turn)];
  m.warp = ([x, h, z]) => onBank(b, s + x * c + z * n, y + h, d - x * n + z * c);
}
export function onBank(b: Bank, s: number, y: number, d: number): V {
  const p = b.at(s, d);
  return [p.x, y, p.z];
}

export function buildItems(m: Shape, b: Bank, list: readonly Item[], out: Lamps, back: (v: V) => V): void {
  const free = m.warp;
  const halo = (x: number, y: number, z: number): void => void out.halos.push(...m.warp([x, y, z]));
  for (const o of list) {
    stand(m, b, o.s, o.d, o.turn);
    const plainWarp = m.warp;
    m.warp = (v) => back(plainWarp(v));
    ITEMS[o.kind]?.(m, b, o, halo);
  }
  m.warp = free;
}

type Make = (m: Shape, b: Bank, o: Item, halo: (x: number, y: number, z: number) => void) => void;
const DARKWOOD = wood('#6b2a1c');

const ITEMS: Partial<Record<Item['kind'], Make>> = {
  /** A narrow high table with a porthole at its end, and two high benches. */
  high: (m, _b, o) => {
    m.block(-0.28, 0.28, -0.62, 0.62, [0, 0], [1.04, 1.04], DARKWOOD, 'ut');
    m.block(-0.34, 0.34, -0.7, 0.68, [1.04, 1.04], [1.1, 1.1], DARKWOOD, '');
    m.quad([-0.17, 0.62, 0.625], [0.17, 0.62, 0.625], [0.17, 0.96, 0.625], [-0.17, 0.96, 0.625], P.faces, 0, o.n % 3 ? FACE.porthole : FACE.ring);
    for (const e of [-0.78, 0.78]) {
      m.block(e - 0.15, e + 0.15, -0.6, 0.6, [0, 0], [0.68, 0.68], DARKWOOD, 'ut');
      m.block(e - 0.17, e + 0.17, -0.62, 0.62, [0.68, 0.68], [0.73, 0.73], o.n % 2 ? plain('#c97a2a') : DARKWOOD, 'u');
    }
    glasses(m, o, 1.1, 0.45);
  },
  table: (m, _b, o) => {
    const w = wood('#b0703a');
    m.block(-0.37, 0.37, -0.95, 0.95, [0.71, 0.71], [0.76, 0.76], w, '');
    for (const e of [-0.68, 0.68]) m.block(e - 0.14, e + 0.14, -0.95, 0.95, [0.42, 0.42], [0.46, 0.46], w, '');
    for (const z of [-0.72, 0.72]) {
      m.box(0, 0, z, 0.6, 0.71, 0.05, plain('#4b5a4e'), 'ut');
      for (const e of [-0.68, 0.68]) m.box(e, 0, z, 0.22, 0.42, 0.05, plain('#4b5a4e'), 'ut');
    }
    glasses(m, o, 0.76, 0.75);
  },
  bistro: (m, _b, o) => {
    m.turned(0, 0, [[0.22, 0], [0.03, 0.05], [0.03, 0.7]], 6, plain(STEEL));
    m.turned(0, 0, [[0.36, 0.71], [0.37, 0.74], [0, 0.741]], 12, plain('#cfd3d2'));
    glasses(m, o, 0.74, 0.2);
    const c = plain(CHAIR[o.bar % 4]!);
    const metal = plain('#a5abad');
    for (const [x, z] of [[0.66, 0], [-0.66, 0], [0, 0.66], [0, -0.66]] as const) {
      // seat, round back, four legs
      m.block(x - 0.2, x + 0.2, z - 0.2, z + 0.2, [0.42, 0.42], [0.455, 0.455], c, '');
      const [ux, uz] = [Math.sign(x), Math.sign(z)];
      for (const h of [0.6, 0.72, 0.84]) for (let k = -1; k < 1; k++) {
        const at = (t: number): V => [x + ux * (0.22 - 0.06 * Math.abs(t)) + uz * t * 0.21, h, z + uz * (0.22 - 0.06 * Math.abs(t)) + ux * t * 0.21];
        m.rod(at(k), at(k + 1), 0.022, c, 4);
      }
      for (const e of [-1, 1]) for (const f of [-1, 1]) {
        const rear = e * ux + f * uz > 0;
        m.rod([x + e * 0.19, 0, z + f * 0.19], [x + e * 0.18, rear ? 0.86 : 0.43, z + f * 0.18], 0.013, metal, 3);
      }
    }
  },
  parasol: (m, b, o) => {
    const cloth = b.data.bars[o.bar]!.cloth.map((c) => plain(c));
    const [r, low, top] = [1.72, 2.38, 3.02];
    m.rod([0, 0, 0], [0, top + 0.12, 0], 0.03, plain('#d8d5cc'), 6);
    m.box(0, 0, 0, 0.6, 0.09, 0.6, plain('#77756f'));
    const pts = Array.from({ length: 16 }, (_, k): [number, number] => {
      const q = Math.floor(k / 4);
      const t = -1 + (k % 4) / 2;
      return ([[t, 1], [1, -t], [-t, -1], [-1, t]] as [number, number][])[q]!;
    });
    pts.forEach(([x, z], k) => {
      const [x2, z2] = pts[(k + 1) % 16]!;
      const p = cloth[Math.floor(k / 2) % 2 === 0 ? 0 : 1]!;
      const dip = (a: number, c: number): number => low + 0.09 * (Math.abs(Math.abs(a) - Math.abs(c)));
      const mid = 0.5;
      m.tri([0, top, 0], [x * r * mid, (top + dip(x, z)) / 2 + 0.05, z * r * mid], [x2 * r * mid, (top + dip(x2, z2)) / 2 + 0.05, z2 * r * mid], p, 0.16);
      m.quad([x * r, dip(x, z), z * r], [x2 * r, dip(x2, z2), z2 * r], [x2 * r * mid, (top + dip(x2, z2)) / 2 + 0.05, z2 * r * mid], [x * r * mid, (top + dip(x, z)) / 2 + 0.05, z * r * mid], p, 0.12);
      m.quad([x * r, dip(x, z) - 0.17, z * r], [x2 * r, dip(x2, z2) - 0.17, z2 * r], [x2 * r, dip(x2, z2), z2 * r], [x * r, dip(x, z), z * r], p, 0.08);
    });
  },
  closed: (m, b, o) => {
    const c = plain(b.data.bars[o.bar]!.cloth[o.n % 2]!);
    m.box(0, 0, 0, 0.6, 0.09, 0.6, plain('#77756f'));
    m.rod([0, 0, 0], [0, 1.2, 0], 0.03, plain('#d8d5cc'), 6);
    m.turned(0, 0, [[0.05, 1.1], [0.2, 1.3], [0.14, 2.1], [0.05, 3.1], [0, 3.15]], 8, c, 0, true);
  },
  /** As high as a floor, closed: the parasols of the cafés on the square. */
  tall: (m, b, o) => {
    const c = plain(b.data.bars[o.bar]!.cloth[o.n % 2]!);
    m.box(0, 0, 0, 0.75, 0.1, 0.75, plain('#6d6b66'));
    m.rod([0, 0, 0], [0, 1.5, 0], 0.045, plain('#d8d5cc'), 6);
    m.turned(0, 0, [[0.06, 1.35], [0.3, 1.6], [0.24, 2.5], [0.1, 4.1], [0.03, 4.35], [0, 4.4]], 10, (_, k) => (k % 2 ? c : { ...c, colour: [c.colour[0] * 0.78, c.colour[1] * 0.78, c.colour[2] * 0.78] }));
  },
  palm: (m, _b, o) => {
    m.turned(0, 0, [[0.24, 0], [0.31, 0.5], [0.33, 0.52], [0.27, 0.5]], 10, plain(o.n % 2 ? '#a5532f' : '#d9d6cc'));
    m.turned(0, 0, [[0.27, 0.47], [0, 0.48]], 10, leaf('#3a2c1e'));
    m.turned(0, 0, [[0.09, 0.45], [0.075, 1.1], [0.1, 1.5], [0, 1.6]], 7, leaf('#8a6a44'));
    for (let k = 0; k < 15; k++) {
      const t = k * 2.4 + o.n;
      const up = 0.95 - (k / 15) * 1.15;
      const reach = 0.95 + ((k * 7) % 5) * 0.06;
      const g = leaf(k % 3 ? '#5f8a3e' : '#7da24a');
      const at = (l: number, side: number): V => {
        const r = l * reach;
        const w = side * 0.13 * Math.sin(Math.min(1, l + 0.1) * Math.PI * 0.95);
        return [Math.sin(t) * r + Math.cos(t) * w, 1.55 + up * r - r * r * 0.62 - Math.abs(side) * 0.05, Math.cos(t) * r - Math.sin(t) * w];
      };
      for (let l = 0; l < 4; l++) for (const e of [-1, 1]) m.quad(at(l / 4, 0), at((l + 1) / 4, 0), at((l + 1) / 4, e), at(l / 4, e), g);
    }
  },
  heater: (m) => {
    const steel = plain('#c2c6c6');
    m.turned(0, 0, [[0.23, 0], [0.23, 0.72], [0.05, 0.8], [0.035, 1.9]], 10, steel);
    m.turned(0, 0, [[0.1, 1.86], [0.11, 2.05]], 10, plain('#ff8a4a'), 2.6);
    m.turned(0, 0, [[0.42, 2.1], [0.1, 2.24], [0, 2.25]], 12, steel);
  },
  planter: (m, _b, o) => {
    m.block(-1.3, 1.3, -0.24, 0.24, [0, 0], [0.5, 0.5], wood('#6d4a30'), 'u');
    // a dark core, and leaves standing out of it all round
    m.block(-1.22, 1.22, -0.17, 0.17, [0.44, 0.44], [0.95, 0.95], leaf('#2f4d25'), '');
    const greens = ['#4f7a3a', '#6b9a4c', '#3f6a33', '#7fa85a'];
    const r = (k: number): number => ((Math.sin((k + o.n * 7) * 12.9898) * 43758.5453) % 1 + 1) % 1;
    for (let k = 0; k < 110; k++) {
      const [x, turn, up] = [-1.26 + r(k) * 2.52, r(k + 200) * 2 * Math.PI, r(k + 400)];
      const [dx, dz] = [Math.cos(turn), Math.sin(turn)];
      const [y, z] = [0.5 + up * 0.52, dz * 0.17];
      const [l, w, lift] = [0.1 + r(k + 600) * 0.1, 0.035 + r(k + 800) * 0.03, 0.02 + up * 0.14];
      const [root, tip]: V[] = [[x, y, z], [x + dx * l, y + lift, z + dz * l]];
      const [a, b]: V[] = [[(root[0] + tip[0]) / 2 - dz * w, y + lift * 0.7, (root[2] + tip[2]) / 2 + dx * w], [(root[0] + tip[0]) / 2 + dz * w, y + lift * 0.7, (root[2] + tip[2]) / 2 - dx * w]];
      const c = leaf(greens[k % 4]!);
      m.quad(root, a, tip, b, c);
      m.quad(b, tip, a, root, c);
      if (k % 6 === 0) m.turned(tip[0], tip[2], [[0, tip[1] - 0.03], [0.045, tip[1] + 0.01], [0, tip[1] + 0.05]], 5, plain(['#d8402e', '#e9b52e', '#e06a9a'][o.bar % 3]!));
    }
  },
  board: (m) => {
    for (const e of [-1, 1]) {
      const v = (x: number, y: number): V => [x, y, e * (0.27 - y * 0.22)];
      if (e > 0) m.quad(v(-0.33, 0), v(0.33, 0), v(0.33, 1.18), v(-0.33, 1.18), P.faces, 0.25, FACE.menu);
      else m.quad(v(0.33, 0), v(-0.33, 0), v(-0.33, 1.18), v(0.33, 1.18), P.faces, 0.25, FACE.menu);
    }
  },
  flag: (m, b, o) => {
    m.rod([0, 2.8, 0], [0, 6.6, 0], 0.03, plain(WHITE), 5);
    const c = o.n % 2 ? ['#c8271e', '#f2efe6', '#c8271e'] : b.data.bars[o.bar]!.cloth.concat(b.data.bars[o.bar]!.cloth[0]!);
    const x = (k: number): number => 0.03 + k * 0.2;
    const w = (k: number, h: number): number => 0.1 * Math.sin(k * 1.4 + o.n) * (k / 5) + h * 0.02;
    for (let k = 0; k < 5; k++) for (let r = 0; r < 3; r++) {
      const [y0, y1] = [6.5 - (r + 1) * 0.6, 6.5 - r * 0.6];
      m.quad([x(k), y0 - k * 0.03, w(k, r)], [x(k + 1), y0 - k * 0.03 - 0.03, w(k + 1, r)], [x(k + 1), y1 - k * 0.03 - 0.03, w(k + 1, r)], [x(k), y1 - k * 0.03, w(k, r)], plain(c[r]!));
    }
  },
  bollard: (m) => m.turned(0, 0, [[0.24, 0], [0.24, 0.05], [0.15, 0.08], [0.13, 0.38], [0.23, 0.46], [0.24, 0.56], [0.13, 0.62], [0, 0.63]], 12, plain('#2b2f33')),
  /** A white post with a globe, on the promenade. */
  lamp: (m, _b, _o, halo) => {
    m.turned(0, 0, [[0.11, 0], [0.11, 0.5], [0.07, 0.55], [0.055, 4.5], [0.12, 4.55], [0.12, 4.62]], 9, plain(WHITE));
    m.turned(0, 0, [[0.08, 4.6], [0.2, 4.68], [0.27, 4.86], [0.2, 5.05], [0.09, 5.12], [0, 5.13]], 12, plain('#fff3d8'), 5);
    halo(0, 4.86, 0);
  },
  bench: (m) => {
    const w = wood('#9a6b43');
    m.block(-0.9, 0.9, -0.22, 0.2, [0.42, 0.42], [0.46, 0.46], w, '');
    m.block(-0.9, 0.9, -0.3, -0.26, [0.56, 0.56], [0.86, 0.86], w, '');
    for (const e of [-0.7, 0.7]) m.box(e, 0, -0.05, 0.07, 0.42, 0.4, plain(STEEL), 'ut'), m.box(e, 0.42, -0.25, 0.05, 0.4, 0.03, plain(STEEL), 'ut');
  },
  /** Lantern on the pier between two vaults. */
  lantern: (m, _b, _o, halo) => {
    m.rod([0, 1.95, 0], [0, 1.95, 0.26], 0.018, plain('#1f2224'), 4);
    m.turned(0, 0.28, [[0.05, 1.66], [0.09, 1.72], [0.11, 1.98], [0.02, 2.08], [0, 2.1]], 6, (i) => plain(i === 1 ? '#ffe2a8' : '#1f2224'), 0, true);
    m.turned(0, 0.28, [[0, 1.71], [0.085, 1.74], [0.09, 1.95], [0, 1.96]], 6, plain('#ffe2a8'), 5);
    halo(0, 1.84, 0.28);
  },
};

/** Beer, coffee and a candle: small bodies on a table that is `long` to both sides. */
function glasses(m: Shape, o: Item, y: number, long: number): void {
  for (let k = 0; k < 4; k++) {
    const [x, z] = [0.19 * (k % 2 ? 1 : -1) + 0.03 * Math.sin(o.n + k), long * (k < 2 ? 0.55 : -0.55) + 0.08 * Math.sin(o.n * 3 + k * 2)];
    if ((o.n + k) % 5 === 0) continue;
    m.turned(x, z, [[0.032, y], [0.034, y + 0.1]], 6, plain('#5a2a0e'), 0.5);
    m.turned(x, z, [[0.034, y + 0.1], [0.034, y + 0.13], [0, y + 0.131]], 6, plain('#efe4c8'), 0.4);
  }
  m.turned(0, 0, [[0.04, y], [0.045, y + 0.08], [0, y + 0.081]], 6, plain('#ffcf85'), 3);
}

/** The long roof strip over a terrace with lettering to both sides, awnings, and bulbs. */
export function buildRoof(m: Shape, b: Bank, { from, to, cloth }: { from: number; to: number; cloth: readonly string[] }, bar: number, out: Lamps): void {
  const keep = m.warp;
  const { d, y } = ROOF;
  const Y = b.data.foot + y - 0.12;
  const box = plain('#4a4642');
  for (const [a, c] of stretches(from, to, [])) {
    m.block(a, c, d - 0.2, d + 0.2, [Y, Y], [Y + 0.34, Y + 0.34], box, '');
    // cloth down to both sides, in stripes
    const n = Math.max(2, Math.round((c - a) / 0.5));
    for (let i = 0; i < n; i++) {
      const [p, q] = [a + ((c - a) * i) / n, a + ((c - a) * (i + 1)) / n];
      const col = plain(cloth[(Math.round(p / 0.5) & 1) as 0 | 1]!);
      for (const [z0, z1, h] of [[d - 0.2, 2.5, 0.46], [d + 0.2, d + 1.5, 0.3]] as const) {
        // it hangs a little between box and bar, and between the arms that hold it
        const at = (s: number, t: number): V => [s, Y + 0.3 - h * t - 0.16 * Math.sin(t * Math.PI) - 0.05 * Math.sin((((s - from) / 2.7) % 1) * Math.PI) * t, z0 + (z1 - z0) * t];
        for (let k = 0; k < 4; k++) m.quad(at(p, (k + 1) / 4), at(q, (k + 1) / 4), at(q, k / 4), at(p, k / 4), col, [0.2, 0.2, 0.3, 0.3]);
        // the valance, cut round below each stripe
        const [e, f, g] = [at(p, 1), at(q, 1), at((p + q) / 2, 1)];
        const low = (v: V, by: number): V => [v[0], v[1] - by, v[2]];
        const [a1, a2] = [low([p + (q - p) * 0.2, e[1], z1], 0.2), low([q - (q - p) * 0.2, f[1], z1], 0.2)];
        m.quad(low(e, 0.13), low(f, 0.13), f, e, col, 0.15);
        m.quad(a1, a2, low(f, 0.13), low(e, 0.13), col, 0.15);
        m.tri(a1, low(g, 0.225), a2, col, 0.15);
        // the arm under it follows the cloth
        const under = (t: number): V => low(at(p, t), 0.03);
        if (i % 5 === 0) for (let k = 0; k < 4; k++) m.rod(under(k / 4), under((k + 1) / 4), 0.014, plain('#8d9294'), 4);
      }
    }
  }
  const signs = Math.max(2, Math.round((to - from) / 6));
  for (let i = 0; i < signs; i++) {
    const s = from + ((i + 0.5) * (to - from)) / signs;
    for (const e of [1, -1]) m.quad([s - e * 1.7, Y + 0.36, d + e * 0.21], [s + e * 1.7, Y + 0.36, d + e * 0.21], [s + e * 1.7, Y + 0.78, d + e * 0.21], [s - e * 1.7, Y + 0.78, d + e * 0.21], P.signs, 1.1, signRect(bar));
    m.block(s - 1.74, s + 1.74, d - 0.2, d + 0.2, [Y + 0.34, Y + 0.34], [Y + 0.8, Y + 0.8], box, 'u');
  }
  const bulb = plain('#ffe0a0');
  let k = 0;
  for (let s = from + 0.4; s < to; s += 0.85, k++) for (const z of [d + 1.56, 2.44]) {
    const h = Y + (z > d ? -0.26 : -0.4) + 0.03 * Math.sin(s * 3.7);
    m.turned(s, z, [[0, h - 0.04], [0.032, h - 0.02], [0.036, h + 0.01], [0.016, h + 0.05], [0, h + 0.055]], 7, bulb, 6);
    if ((k + (z > d ? 0 : 1)) % 2 === 0) out.halos.push(...m.warp([s, h, z]));
  }
  // a chain of coloured bulbs in bows along the wall
  const wire = plain('#1c1d1f');
  const bow = (s: number): V => [s, b.top(s) - 0.62 - 0.3 * Math.sin((((s - from) / 3.7) % 1) * Math.PI), 0.24];
  for (let s = from; s < to - 0.2; s += 0.37, k++) {
    m.rod(bow(s), bow(Math.min(to, s + 0.37)), 0.006, wire, 3);
    const [x, h, z] = bow(s + 0.18);
    m.turned(x, z, [[0, h - 0.075], [0.028, h - 0.05], [0.026, h - 0.02], [0.012, h]], 6, plain(['#ffd98a', '#ff9a5a', '#ffd98a', '#8fd6a0', '#ffd98a', '#8ab8ff'][k % 6]!), 5);
  }
  for (let i = 0; i <= Math.round((to - from) / 5.4); i++) {
    const s = from + 0.2 + ((to - from - 0.4) * i) / Math.round((to - from) / 5.4);
    m.box(s, b.floor(s, d), d, 0.12, y - 0.1, 0.12, box, 'ut');
  }
  m.warp = keep;
}

/** Excursion ship, pontoon, gangway and ticket hut. */
export function buildShip(m: Shape, b: Bank, out: Lamps): void {
  const ship = b.moored;
  if (!ship) return;
  const free = m.warp;
  const [mid, water] = [b.at(ship.at, ship.off), b.data.water];
  const [tx, tz] = b.dir(ship.at);
  // the ship is straight: x to its bow in the north, z to the quay
  const o = free([ship.at, 0, ship.off]);
  const ref = [mid.x - o[0], mid.z - o[2]];
  m.warp = ([x, y, z]) => [mid.x - ref[0]! - tx * x + tz * z, water + y + o[1], mid.z - ref[1]! - tz * x - tx * z];
  const halo = (x: number, y: number, z: number): void => void out.halos.push(...m.warp([x, y, z]));
  const [L, W] = [ship.length / 2, ship.wide / 2];
  const N = 24;
  const half = (t: number, k: number): number => W * k * (t > 0.55 ? Math.sqrt(Math.max(0, 1 - ((t - 0.55) / 0.45) ** 2)) : t < -0.86 ? 0.86 + 0.14 * Math.sqrt(1 - ((-t - 0.86) / 0.14) ** 2) : 1);
  const sheer = (t: number): number => 1.35 + 0.75 * Math.max(0, t - 0.35) ** 2 * 2.2;
  const white = plain('#eeeee8');
  const blue = plain('#1c4a86');
  const st = Array.from({ length: N + 1 }, (_, i) => -1 + (2 * i) / N);
  for (let i = 0; i < N; i++) {
    const [p, q] = [st[i]!, st[i + 1]!];
    for (const e of [-1, 1]) {
      const v = (t: number, y: number, k: number): V => [t * L, y, e * half(t, k)];
      const flat = (a: V, c: V, d: V, f: V, paint: Paint): void => (e > 0 ? m.quad(c, a, f, d, paint) : m.quad(a, c, d, f, paint));
      flat(v(p, -1, 0.9), v(q, -1, 0.9), v(q, 0.12, 0.96), v(p, 0.12, 0.96), plain('#7a1f1a'));
      flat(v(p, 0.12, 0.96), v(q, 0.12, 0.96), v(q, 0.62, 0.99), v(p, 0.62, 0.99), blue);
      flat(v(p, 0.62, 0.99), v(q, 0.62, 0.99), v(q, sheer(q), 1), v(p, sheer(p), 1), white);
      flat(v(p, sheer(p) - 0.12, 1.012), v(q, sheer(q) - 0.12, 1.012), v(q, sheer(q), 1.012), v(p, sheer(p), 1.012), blue);
    }
    m.quad([p * L, sheer(p) - 0.03, half(p, 1)], [q * L, sheer(q) - 0.03, half(q, 1)], [q * L, sheer(q) - 0.03, -half(q, 1)], [p * L, sheer(p) - 0.03, -half(p, 1)], wood('#a8805a'));
  }
  m.quad([-L, -1, -W * 0.8], [-L, -1, W * 0.8], [-L, 1.35, W * 0.86], [-L, 1.35, -W * 0.86], white);
  // saloon with lit windows, over it the open deck
  const [a, c, z] = [-L * 0.8, L * 0.56, W - 0.75];
  const D = 1.33;
  for (const e of [-1, 1]) {
    const n = 14;
    for (let i = 0; i < n; i++) {
      const [p, q] = [a + ((c - a) * i) / n, a + ((c - a) * (i + 1)) / n];
      const face = (y0: number, y1: number, paint: Paint, glow = 0, rect?: readonly number[]): void => (e > 0 ? m.quad([q, y0, z], [p, y0, z], [p, y1, z], [q, y1, z], paint, glow, rect) : m.quad([p, y0, -z], [q, y0, -z], [q, y1, -z], [p, y1, -z], paint, glow, rect));
      face(D, D + 0.75, white), face(D + 0.75, D + 2.05, P.faces, 1.5, FACE.window), face(D + 2.05, D + 2.5, white);
    }
  }
  m.quad([a, D, -z], [a, D, z], [a, D + 2.5, z], [a, D + 2.5, -z], white);
  m.quad([c, D, z], [c, D, -z], [c, D + 2.5, -z], [c, D + 2.5, z], P.faces, 1.2, FACE.window);
  m.block(a - 0.6, c + 0.8, -W + 0.35, W - 0.35, [D + 2.5, D + 2.5], [D + 2.64, D + 2.64], white, '');
  const U = D + 2.64;
  m.quad([a - 0.5, U + 0.012, W - 0.4], [c + 0.7, U + 0.012, W - 0.4], [c + 0.7, U + 0.012, -W + 0.4], [a - 0.5, U + 0.012, -W + 0.4], wood('#8f7a5e'));
  const rail = plain('#dfe2e0');
  for (const e of [-1, 1]) {
    for (const h of [0.4, 0.72, 1.05]) m.rod([a - 0.5, U + h, e * (W - 0.42)], [c + 0.7, U + h, e * (W - 0.42)], h > 1 ? 0.03 : 0.014, rail, 4);
    for (let x = a - 0.5; x <= c + 0.71; x += 1.5) m.rod([x, U, e * (W - 0.42)], [x, U + 1.05, e * (W - 0.42)], 0.018, rail, 4);
    for (const x of [a + 6, a + 16, a + 26]) m.quad([x + e * 0.36, U + 0.18, e * (W - 0.38)], [x - e * 0.36, U + 0.18, e * (W - 0.38)], [x - e * 0.36, U + 0.9, e * (W - 0.38)], [x + e * 0.36, U + 0.9, e * (W - 0.38)], P.faces, 0, FACE.ring);
  }
  for (const h of [0.72, 1.05]) m.rod([a - 0.5, U + h, -W + 0.42], [a - 0.5, U + h, W - 0.42], 0.02, rail, 4);
  // sun roof over the rear half, wheelhouse in front
  const [r0, r1] = [a + 0.4, a + 15];
  for (let x = r0; x < r1 - 0.1; x += 1.8) {
    const curve = (t: number): V => [x, U + 2.15 + 0.28 * Math.cos(t * 1.4), t * (W - 0.7)];
    for (let k = -3; k < 3; k++) {
      const [p, q] = [curve(k / 3), curve((k + 1) / 3)];
      m.quad([p[0], p[1], q[2]], [p[0] + 1.8, p[1], q[2]], [p[0] + 1.8, p[1], p[2]], [p[0], p[1], p[2]], plain('#e8e4d6'), 0.25);
    }
    for (const e of [-1, 1]) m.rod([x, U, e * (W - 0.7)], [x, U + 2.2, e * (W - 0.7)], 0.025, rail, 4);
    m.turned(x + 0.9, 0, [[0, U + 2.2], [0.05, U + 2.26], [0, U + 2.32]], 5, plain('#ffe6b0'), 6);
    halo(x + 0.9, U + 2.26, 0);
  }
  const w0 = c - 4.4;
  m.block(w0, w0 + 3, -1.5, 1.5, [U, U], [U + 0.95, U + 0.95], white, 'u');
  m.block(w0 + 0.05, w0 + 2.95, -1.45, 1.45, [U + 0.95, U + 0.95], [U + 1.85, U + 1.85], plain('#3d5560'), 'ut', 0.25);
  m.block(w0 - 0.2, w0 + 3.3, -1.7, 1.7, [U + 1.85, U + 1.85], [U + 2.0, U + 2.0], white, '');
  m.rod([w0 + 1.2, U + 2, 0], [w0 + 1.2, U + 4.4, 0], 0.035, rail, 5);
  m.block(w0 - 2.6, w0 - 1.4, -0.7, 0.7, [U, U], [U + 1.5, U + 1.7], blue, 'u');
  for (const e of [-1, 1]) m.quad([L * 0.62 + e * 1.3, 0.72, e * (half(0.62, 1) + 0.05)], [L * 0.62 - e * 1.3, 0.72, e * (half(0.62, 1) + 0.05)], [L * 0.62 - e * 1.3, 1.12, e * (half(0.62, 1) + 0.05)], [L * 0.62 + e * 1.3, 1.12, e * (half(0.62, 1) + 0.05)], P.signs, 0, signRect(SIGN.ship));
  // a string of lights from bow to stern
  for (let k = 0; k <= 36; k++) {
    const t = k / 36;
    const x = L - 0.6 - t * (2 * L - 1.4);
    const top = (w0 + 1.2 - (L - 0.6)) / -(2 * L - 1.4);
    const h = t < top ? 2.4 + (U + 2) * (t / top) : U + 4.4 - (U + 0.6) * ((t - top) / (1 - top)) - Math.sin(((t - top) / (1 - top)) * Math.PI) * 0.5;
    m.turned(x, 0, [[0, h - 0.05], [0.045, h], [0, h + 0.05]], 5, plain('#ffe6b0'), 6);
    if (k % 2 === 0) halo(x, h, 0);
  }

  // pontoon at the gangway, in the frame of the bank again
  m.warp = free;
  const g = ship.gangway;
  const edge = b.wide(g);
  const dock = ship.off - W;
  const grey = plain('#6d7475');
  m.block(g - 9, g + 2.5, edge + 0.4, dock - 0.25, [water - 0.8, water - 0.8], [water + 0.75, water + 0.75], grey, 'u');
  const rust = plain('#7a3620');
  for (const s of [g - 30, g - 16, g + 3.4, g + 12]) for (const e of [0, 0.55]) m.turned(s + e, edge + 1.1, [[0.2, water - 2], [0.2, water + 5.2], [0, water + 5.21]], 8, rust, 0);
  const y = b.floor(g, edge);
  m.block(g - 0.7, g + 0.7, edge - 0.2, edge + 0.6, [y + 0.02, y + 0.02], [y + 0.12, y + 0.12], grey, '');
  // the gangway goes down along the pontoon
  const [x1, y1] = [g - 8, water + 0.78];
  m.block(x1, g + 0.7, edge + 0.5, edge + 1.6, [y1 - 0.1, y - 0.02], [y1, y + 0.1], plain('#8b8f8c'), '');
  for (const e of [0.5, 1.6]) {
    for (const h of [0.55, 1.05]) m.rod([x1, y1 + h, edge + e], [g + 0.7, y + 0.1 + h, edge + e], 0.025, plain('#d9dcd8'), 5);
    for (let k = 0; k <= 6; k++) m.rod([x1 + ((g + 0.7 - x1) * k) / 6, y1 + ((y + 0.1 - y1) * k) / 6, edge + e], [x1 + ((g + 0.7 - x1) * k) / 6, y1 + ((y + 0.1 - y1) * k) / 6 + 1.05, edge + e], 0.02, plain('#d9dcd8'), 4);
  }
  // the hut where the tickets are sold
  const [hs, hd] = [g + 5, edge - 2.4];
  const f = b.floor(hs, hd);
  m.box(hs, f, hd, 2.6, 2.35, 1.7, plain('#1f4f8c'), 'u');
  m.block(hs - 1.55, hs + 1.55, hd - 1.2, hd + 1.05, [f + 2.35, f + 2.35], [f + 2.5, f + 2.5], plain('#f0efe8'), '');
  m.quad([hs + 0.9, f + 1.05, hd - 0.86], [hs - 0.9, f + 1.05, hd - 0.86], [hs - 0.9, f + 1.95, hd - 0.86], [hs + 0.9, f + 1.95, hd - 0.86], P.faces, 1.6, FACE.window);
  m.quad([hs + 1.5, f + 2.5, hd - 1.15], [hs - 1.5, f + 2.5, hd - 1.15], [hs - 1.5, f + 2.88, hd - 1.15], [hs + 1.5, f + 2.88, hd - 1.15], P.signs, 0.8, signRect(SIGN.tickets));
  m.warp = free;
}
