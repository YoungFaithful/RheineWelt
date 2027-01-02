// The houses themselves. Every wall is a dark frame with panels a hand before it: what shows between two panels is the frame. They
// stand a little before the baked walls, which stay what is solid.
import type { BoxCollision } from '../../core/types';
import type { Form } from '../boulevard/form';
import { paint } from '../boulevard/look';
import type { Paint, V } from '../riverside/shape';
import { barrel, lot, middle, MOSAIC, ROUND, roundOutline, TWINS, Wall, walls, WAREHOUSE, type XZ } from './plan';

const plain = (c: string): Paint => paint('plain', c);
const FRAME = plain('#2b3032');
/** Polished like a pane; with a lamp behind it at night. */
const GLASS = -1;
const LAMP = 0.5;

type Put = (t0: number, t1: number, y0: number, y1: number, p: Paint, glow?: number, out?: number) => void;
function onWall(f: Form, w: Wall, out: number): Put {
  return (t0, t1, y0, y1, p, glow = 0, more = 0) => {
    const [[ax, az], [bx, bz]] = [w.at(t0, out + more), w.at(t1, out + more)];
    f.quad([ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az], p, glow);
  };
}
/** A flat roof or ceiling over a convex outline, pushed outwards by `wide`. */
function lid(f: Form, ring: readonly XZ[], y: number, p: Paint, wide = 0): XZ[] {
  const [mx, mz] = middle(ring);
  const r = ring.map(([x, z]): XZ => { const l = Math.hypot(x - mx, z - mz); return [x + ((x - mx) / l) * wide * 1.41, z + ((z - mz) / l) * wide * 1.41]; });
  for (let i = 1; i + 1 < r.length; i++) f.tri([r[0]![0], y, r[0]![1]], [r[i]![0], y, r[i]![1]], [r[i + 1]![0], y, r[i + 1]![1]], p);
  return r;
}
const pick = <T>(of: readonly (readonly [number, T])[], v: number): T => {
  let sum = 0;
  for (const [share, what] of of) if ((sum += share) > v) return what;
  return of[of.length - 1]![1];
};

// ---- the tower of coloured panes
const PANE = [[0.3, '#39474a'], [0.12, '#6d8383'], [0.4, '#b9cfc8'], [0.06, '#4f8f86'], [0.05, '#a81f28'], [0.04, '#263a86'], [0.03, '#d8cf4e']].map(([s, c]) => [s, plain(c as string)] as const) as [number, Paint][];
const STRIPE = [[0.38, '#bcd2ca'], [0.2, '#d9d65a'], [0.14, '#eef1ea'], [0.1, '#3f6f5f'], [0.07, '#7fb5ab'], [0.06, '#cf8a3c'], [0.05, '#2f3c40']].map(([s, c]) => [s, plain(c as string)] as const) as [number, Paint][];
const CAP = plain('#a5141c');
const BALCONY = plain('#eceee9');

export function buildMosaic(f: Form): BoxCollision[] {
  const { ring, foot, roof, cap, storeys, balconies: b } = MOSAIC;
  const top = roof - cap;
  const high = (top - foot) / storeys;
  walls(ring).forEach((w, side) => {
    const put = onWall(f, w, 0.14);
    put(0, w.long, foot - 2, top, FRAME, 0, -0.05);
    const n = Math.round(w.long / 1.32);
    const wide = w.long / n;
    const open = side === b.wall ? [Math.round(b.from / wide), Math.round(b.to / wide)] as const : [0, 0] as const;
    const low = storeys - b.rows;
    for (let k = 0; k < storeys; k++) {
      const y = foot + k * high;
      for (let i = 0; i < n; i++) {
        if (k >= low && i >= open[0] && i < open[1]) continue;
        const [t0, t1] = [i * wide + 0.03, (i + 1) * wide - 0.03];
        // the breast: printed panes of unequal length in four rows
        for (let r = 0; r < 4; r++) {
          const [y0, y1] = [y + 0.05 + r * 0.38, y + 0.05 + (r + 1) * 0.38 - 0.03];
          const cut = t0 + (t1 - t0) * (0.3 + 0.4 * lot(side, k, i, r, 1));
          put(t0, cut, y0, y1, pick(STRIPE, lot(side, k, i, r, 2)), GLASS);
          put(cut + 0.03, t1, y0, y1, pick(STRIPE, lot(side, k, i, r, 3)), GLASS);
        }
        const lit = lot(side, k, i >> 1, 5) > 0.72;
        put(t0, t1, y + 1.6, y + high - 0.04, pick(PANE, lot(side, k, i, 4)), lit ? LAMP : GLASS);
      }
      if (k < low || !open[1]) continue;
      // balconies: white breasts that get deeper towards one end, dark rooms behind
      const [t0, t1] = [open[0] * wide, open[1] * wide];
      const m = 3;
      for (let i = 0; i < m; i++) {
        const [a, c] = [t0 + ((t1 - t0) * i) / m, t0 + ((t1 - t0) * (i + 1)) / m];
        const deep = 0.9 + i * 0.35;
        const [p, q, r, s] = [w.at(a, 0.15), w.at(c, 0.15), w.at(c, deep), w.at(a, deep)];
        const at = ([x, z]: XZ, h: number): V => [x, y + h, z];
        f.quad(at(s, -0.15), at(r, -0.15), at(r, 1.05 + i * 0.2), at(s, 1.05 + i * 0.2), BALCONY);
        f.quad(at(p, -0.15), at(q, -0.15), at(r, -0.15), at(s, -0.15), BALCONY);
        f.quad(at(p, 0), at(q, 0), at(r, 0), at(s, 0), BALCONY);
        for (const [g, h] of [[p, s], [q, r]] as const) f.quad(at(g, -0.15), at(h, -0.15), at(h, 1.05 + i * 0.2), at(g, 1.05 + i * 0.2), BALCONY);
        for (let j = 0; j < 4; j++) put(a + ((c - a) * j) / 4 + 0.04, a + ((c - a) * (j + 1)) / 4 - 0.04, y + 0.1, y + high - 0.3, PANE[0]![1], lot(k, i, j, 9) > 0.7 ? LAMP : GLASS);
      }
    }
  });
  // the red storey on top, wider than the house
  const wide = 0.9;
  const r = lid(f, ring, roof, CAP, wide);
  lid(f, ring, top, CAP, wide);
  r.forEach((a, i) => { const q = r[(i + 1) % r.length]!; f.quad([a[0], top, a[1]], [q[0], top, q[1]], [q[0], roof, q[1]], [a[0], roof, a[1]], CAP, GLASS); });
  return [];
}

// ---- the warehouse with climbing figures
const CREAM = paint('stucco', '#e9e4d4');
const WHITE = plain('#eef0ee');
const BRICK = paint('brick', '#cf7350');
const SIDE = paint('stucco', '#857f70');
const COLOURS = ['#d8281f', '#f2c21a', '#1d5fb4', '#2f9a47', '#ee7d1a', '#e0559a', '#36b2c9', '#7a3a9a', '#f4f2ea', '#1f2226'].map(plain);

/** A climber of plastic: round head, flat trunk, long limbs with broad hands and feet. `p(t, y, out)` = a point before the wall. */
function climber(f: Form, p: (t: number, y: number, out: number) => V, size: number, lean: number, seed: number): void {
  const [skin, other] = [COLOURS[seed % COLOURS.length]!, COLOURS[(seed * 3 + 4) % COLOURS.length]!];
  const q = (x: number, y: number, out: number): V => p((x * Math.cos(lean) - y * Math.sin(lean)) * size, (x * Math.sin(lean) + y * Math.cos(lean)) * size, out);
  const ball = (x: number, y: number, out: number, r: number, c: Paint): void => { const v = q(x, y, out); f.ball(v[0], v[1], v[2], r * size, c); };
  f.rod(q(0, 0.3, 0.28), q(0, 0.58, 0.3), 0.15 * size, skin, 6);
  ball(0, 0.58, 0.3, 0.16, skin);
  ball(0, 0.28, 0.28, 0.15, skin);
  ball(0, 0.85, 0.34, 0.14, skin);
  const jig = (k: number): number => (lot(seed, k) - 0.5) * 0.16;
  const limb = (x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, k: number): void => {
    const [a, b, c] = [q(x0, y0, 0.3), q(x1 + jig(k), y1 + jig(k + 1), 0.42), q(x2 + jig(k + 2), y2 + jig(k + 3), 0.16)];
    f.rod(a, b, 0.06 * size, skin, 5);
    f.rod(b, c, 0.055 * size, skin, 5);
    f.ball(c[0], c[1], c[2], 0.13 * size, other);
  };
  limb(-0.12, 0.6, -0.4, 0.68, -0.44, 1.02, 1);
  limb(0.12, 0.6, 0.42, 0.56, 0.5, 0.9, 5);
  limb(-0.09, 0.26, -0.42, 0.2, -0.34, -0.16, 9);
  limb(0.09, 0.26, 0.36, 0.08, 0.3, -0.3, 13);
}

export function buildWarehouse(f: Form): BoxCollision[] {
  const { ring, foot, first, roof, bays } = WAREHOUSE;
  const all = walls(ring);
  const [storeys, edge] = [4, 0.5];
  const high = (roof - edge - first) / storeys;
  all.forEach((w, side) => {
    const put = onWall(f, w, 0.12);
    if (side % 2) {
      put(0, w.long, foot, roof, SIDE);
      return;
    }
    put(0, w.long, foot, roof, FRAME, 0, -0.04);
    const wide = w.long / bays;
    // ground floor of glass between posts
    for (let i = 0; i < bays * 2; i++) put((i * wide) / 2 + 0.06, ((i + 1) * wide) / 2 - 0.06, foot, first - 0.45, FRAME, lot(side, i, 77) > 0.5 ? LAMP : GLASS, 0.02);
    put(0, w.long, first - 0.4, first, CREAM, 0, 0.12);
    for (let k = 0; k < storeys; k++) {
      const y = first + k * high;
      for (let i = 0; i < bays; i++) {
        const [t0, t1] = [i * wide + 0.22, (i + 1) * wide - 0.22];
        // from below: brick, then white, then two rows of small panes
        const red = k === storeys - 1 || lot(side, k, i) > 0.15 ? 1.15 + (k === storeys - 1 ? 0.5 : 0) : 0.35;
        put(t0, t1, y, y + red, BRICK);
        put(t0, t1, y + red, y + 1.95, WHITE);
        const n = 5;
        for (let r = 0; r < 2; r++) for (let j = 0; j < n; j++) {
          const [a, b] = [t0 + ((t1 - t0) * j) / n + 0.06, t0 + ((t1 - t0) * (j + 1)) / n - 0.06];
          put(a, b, y + 2.05 + r * 0.92, y + 2.05 + r * 0.92 + 0.82, FRAME, lot(side, k, i, 7) > 0.66 ? LAMP * 3 : GLASS, 0.02);
        }
        // white bars of the window
        for (let j = 0; j <= n; j++) put(t0 + ((t1 - t0) * j) / n - 0.055, t0 + ((t1 - t0) * j) / n + 0.055, y + 1.95, y + high - 0.25, WHITE, 0, 0.05);
        for (const h of [1.95, 2.88, 3.8]) put(t0, t1, y + h, y + h + 0.09, WHITE, 0, 0.05);
      }
      put(0, w.long, y + high - 0.24, y + high, CREAM, 0, 0.14);
    }
    for (let i = 0; i <= bays; i++) put(Math.max(0, i * wide - 0.22), Math.min(w.long, i * wide + 0.22), first, roof, CREAM, 0, 0.16);
    put(-0.1, w.long + 0.1, roof - edge, roof + 0.35, CREAM, 0, 0.2);
    // the climbers: over the whole wall, some of them already at the edge of the roof
    const many = 12;
    for (let i = 0; i < many; i++) {
      const t = Math.min(w.long - 2.4, Math.max(2.4, ((i + 0.5) * w.long) / many + (lot(side, i, 21) - 0.5) * 1.4));
      const y = i % 4 === 1 ? roof - 1.7 : first + 1 + lot(side, i, 22) * (roof - first - 5);
      climber(f, (x, h, out) => { const [px, pz] = w.at(t + x, 0.25 + out); return [px, y + h, pz]; }, 2.5 + lot(side, i, 24) * 1.1, (lot(side, i, 23) - 0.5) * 1.3, side * 7 + i);
    }
  });
  lid(f, ring, roof + 0.3, SIDE);
  return [];
}

// ---- the round tower of glass
const MIST = ['#a9bdb0', '#9fb4a8', '#b3c5b6'].map(plain);
const DEEP = ['#39474a', '#425357', '#303c40'].map(plain);
const STEEL = plain('#8f9a9c');

export function buildRound(f: Form): BoxCollision[] {
  const { foot, storeys, eaves, core } = ROUND;
  const line = roundOutline(1.5);
  const [mx, mz] = middle(ROUND.nose);
  const high = (eaves - foot) / storeys;
  line.forEach(({ at: [ax, az], o }, i) => {
    const { at: [bx, bz], o: p } = line[(i + 1) % line.length]!;
    const long = Math.hypot(bx - ax, bz - az);
    // outwards: across the wall, away from the middle
    const s = Math.sign((bz - az) * (ax - mx) - (bx - ax) * (az - mz)) || 1;
    const [nx, nz] = [((bz - az) / long) * s, (-(bx - ax) / long) * s];
    const q = (t: number, y: number, out: number): V => [ax + (bx - ax) * t + nx * out, y, az + (bz - az) * t + nz * out];
    const put = (t0: number, t1: number, y0: number, y1: number, c: Paint, glow: number, out: number): void => f.quad(q(t0, y0, out), q(t1, y0, out), q(t1, y1, out), q(t0, y1, out), c, glow);
    f.quad(q(0, foot - 2, 0.12), q(1, foot - 2, 0.12), q(1, barrel(p), 0.12), q(0, barrel(o), 0.12), FRAME);
    for (let k = 0; k < storeys; k++) {
      const y = foot + k * high;
      const [t0, t1] = [0.025, 0.975];
      // behind the glass blinds hang down, whole runs of windows alike
      const blind = k < 1 ? 0 : lot(Math.floor(i / 5), k, 3) > 0.35 ? 0.5 + 0.5 * lot(Math.floor(i / 2), k, 4) : 0;
      const lit = lot(i >> 1, k, 6) > 0.74 ? LAMP : GLASS;
      const [y0, y1] = [y + 0.05, y + high - 0.05];
      const cut = y1 - (y1 - y0) * blind;
      if (cut > y0 + 0.05) put(t0, t1, y0, cut, DEEP[Math.floor(lot(i, k, 8) * 3)]!, lit, 0.17);
      if (blind) put(t0, t1, cut, y1, MIST[Math.floor(lot(i, k, 9) * 3)]!, lit === LAMP ? LAMP * 0.6 : GLASS, 0.17);
    }
    // over the last storey the glass goes on up to the barrel
    f.quad(q(0.025, eaves + 0.05, 0.17), q(0.975, eaves + 0.05, 0.17), q(0.975, Math.max(eaves + 0.05, barrel(p) - 0.1), 0.17), q(0.025, Math.max(eaves + 0.05, barrel(o) - 0.1), 0.17), DEEP[0]!, GLASS);
  });
  // the barrel, in strips along it, each as long as the outline is there
  const [[ax, az], [bx, bz]] = ROUND.nose;
  const long = Math.hypot(bx - ax, bz - az);
  const [ux, uz] = [(bx - ax) / long, (bz - az) / long];
  const r = ROUND.half;
  const n = 12;
  for (let i = 0; i < n; i++) {
    const [c, d] = [i, i + 1].map((k) => -r * Math.cos((Math.PI * k) / n)) as [number, number];
    const end = (o: number): number => Math.sqrt(Math.max(0, r * r - o * o));
    const v = (s: number, o: number): V => [ax + ux * s - uz * o, barrel(o) + 0.02, az + uz * s + ux * o];
    f.quad(v(-end(c), c), v(-end(d), d), v(long + end(d), d), v(long + end(c), c), i % 2 ? STEEL : DEEP[1]!, GLASS);
  }
  // stairs and lifts behind it: narrow bands of glass in steel
  const inner = middle(core.ring);
  core.ring.forEach((a, i) => {
    const w = new Wall(a, core.ring[(i + 1) % core.ring.length]!, inner);
    const put = onWall(f, w, 0.1);
    put(0, w.long, foot - 2, core.roof, STEEL);
    for (let k = 0; k < storeys; k++) put(0.3, w.long - 0.3, foot + k * high + 1, foot + (k + 1) * high - 0.3, DEEP[k % 3]!, lot(i, k, 12) > 0.8 ? LAMP : GLASS, 0.05);
  });
  return [];
}

// ---- the twin towers at the point
const PALE = ['#b6cbc1', '#bfd2c8', '#abc1b8', '#a2b9b0'].map(plain);
const CURTAIN = plain('#f3f5ef');
const NIGHT = ['#37464a', '#2e3b40'].map(plain);

export function buildTwins(f: Form): BoxCollision[] {
  const { rings, foot, roof, storeys } = TWINS;
  const high = (roof - 0.5 - foot) / storeys;
  rings.forEach((ring, tower) => {
    walls(ring).forEach((w, side) => {
      const put = onWall(f, w, 0.14);
      put(-0.14, w.long + 0.14, foot - 2, roof, FRAME, 0, -0.06);
      const n = Math.round(w.long / 1.4);
      for (let k = 0; k < storeys; k++) for (let i = 0; i < n; i++) {
        const room = Math.floor(i / 3);
        const dice = lot(tower, side, k, room, 1);
        const c = k === storeys - 1 && dice > 0.4 ? NIGHT[0]! : dice > 0.86 ? CURTAIN : dice < 0.07 ? NIGHT[1]! : PALE[Math.floor(lot(tower, side, k, i, 2) * 4)]!;
        const y = foot + k * high;
        put((w.long * i) / n + 0.045, (w.long * (i + 1)) / n - 0.045, y + 0.1, y + high - 0.08, c, lot(tower, side, k, room, 3) > 0.72 ? LAMP * 0.8 : GLASS);
      }
    });
    lid(f, ring, roof, FRAME, 0.1);
  });
  return [];
}
