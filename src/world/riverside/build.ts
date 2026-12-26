// The river wall itself: masonry with its openings, the vaulted rooms, parapet, stairs, paving, the clock tower.
// Bank frame: x along the wall from north to south, y up, z out to the river.
import { FLIGHT, ROOM, type Bank } from './bank';
import { FACE, layer, SIGN, signRect } from './look';
import { gaps, holes, RAILS, stretches, type Hole } from './plan';
import { rgb, type Paint, type Rgb, type Shape, type V } from './shape';
import { across, ends, wing, WING, wings } from './solids';

const paint = (name: Parameters<typeof layer>[0], size: number, colour = '#ffffff'): Paint => ({ layer: layer(name), size, colour: rgb(colour) });
const bright = (p: Paint, colour: Rgb): Paint => ({ ...p, colour });
export const P = {
  basalt: paint('basalt', 2.6),
  ashlar: paint('ashlar', 2.2),
  dark: paint('ashlar', 2.2, '#b9b6b2'),
  setts: paint('setts', 1.9),
  asphalt: paint('asphalt', 3.4, '#e9e2d6'),
  slabs: paint('slabs', 4.8),
  sand: paint('sandstone', 2.4),
  /** Light dressed stone of the parapets. */
  pale: bright(paint('ashlar', 3.4), [1.62, 1.52, 1.34]),
  /** Loose stones on the bank. */
  rocks: bright(paint('basalt', 3.4), [2.1, 1.98, 1.76]),
  gravel: bright(paint('asphalt', 3), [1.35, 1.22, 1.0]),
  plaster: paint('plaster', 2.4, '#d8c9ae'),
  plain: paint('plain', 2),
  dim: paint('plaster', 2.4, '#b7ab98'),
  shelves: paint('shelves', 1),
  signs: paint('signs', 1),
  faces: paint('faces', 1),
  posters: paint('posters', 1),
  fans: paint('fans', 3.2, '#e2dcd2'),
};
export const plain = (colour: string): Paint => paint('plain', 2, colour);
export const wood = (colour: string): Paint => paint('wood', 1.1, colour);
export const leaf = (colour: string): Paint => paint('leaf', 1.4, colour);

/** Warm light on the paving in front of a bar, 0 … 1; `s`, `d` = place on the quay. */
export function lit(b: Bank, s: number, d: number): number {
  let v = 0;
  for (const q of b.data.bars) {
    const along = Math.min(s - q.from + 3, q.to + 3 - s) / 4;
    if (along > 0) v = Math.max(v, Math.min(1, along) * Math.min(1, Math.max(0, 1.12 - d / 13.5)));
  }
  return v * v;
}

function ground(m: Shape, b: Bank): void {
  const L = b.length;
  const y = (s: number, d: number): number => (s < 0 || s > L ? b.surveyed(s, d) + 0.04 : b.floor(s, d));
  const net = (s0: number, s1: number, ds: (s: number) => readonly number[], paints: (d: number, to: number) => Paint): void => {
    for (const [a, c] of stretches(s0, s1, [], 2)) {
      const [p, q] = [ds(a), ds(c)];
      for (let k = 0; k + 1 < p.length; k++) {
        const g = (s: number, d: number): number => 0.42 * lit(b, s, d);
        m.quad([a, y(a, p[k + 1]!), p[k + 1]!], [c, y(c, q[k + 1]!), q[k + 1]!], [c, y(c, q[k]!), q[k]!], [a, y(a, p[k]!), p[k]!], paints(p[k]!, p[k + 1]!), [g(a, p[k + 1]!), g(c, q[k + 1]!), g(c, q[k]!), g(a, p[k]!)]);
      }
    }
  };
  // the last half metre is the edge stone's; where the quay goes over into a square there is none
  const joined = b.data.joined ?? 0;
  for (const [s0, s1, stone] of [[0, joined, 0], [joined, L, 0.55]] as const) if (s1 > s0) net(s0, s1, (s) => across(b, s, b.data.steps ? [b.data.steps.depth, 12, 14, 16] : [0, 1.1, 2.2, 3.6, 5, 6.4, 7.8, 9.2, 10.6, 12, 13.8, 15.5], stone), (_, to) => (to < 2.4 && b.data.reach > 9 ? P.setts : P.asphalt));
  for (const [s0, s1] of ends(b)) net(s0, s1, (s) => across(b, s, [-3, 0, 2, 4, 6, 8, 10, 12, 15], 0), (d) => (d < 10 ? P.setts : P.asphalt));
  for (const [a, c] of stretches(joined, L, [], 4)) edge(a, c);
  for (const [a, c] of stretches(0, L, [], 4)) {
    // the promenade over the rooms or the tunnel
    const e = b.data.deck;
    const strip = (d0: number, d1: number, paint: Paint): void => m.quad([a, b.deck(a, d0), d0], [c, b.deck(c, d0), d0], [c, b.deck(c, d1), d1], [a, b.deck(a, d1), d1], paint);
    strip(b.data.steps ? 0 : -0.3, -1.5, P.setts);
    strip(-1.5, -Math.min(e, 6.4), b.data.paving ? P.fans : P.slabs);
    if (e > 6.5) strip(-6.4, -e, b.data.paving ? P.fans : P.gravel);
    m.quad([c, b.deck(c, -e) - 0.4, -e], [a, b.deck(a, -e) - 0.4, -e], [a, b.deck(a, -e), -e], [c, b.deck(c, -e), -e], P.ashlar);
  }

  /** Edge stones and the wall down to the water. */
  function edge(a: number, c: number): void {
    const [wa, wc] = [b.wide(a), b.wide(c)];
    const [ya, yc] = [b.floor(a, wa), b.floor(c, wc)];
    m.quad([a, ya + 0.1, wa], [c, yc + 0.1, wc], [c, yc + 0.1, wc - 0.55], [a, ya + 0.1, wa - 0.55], P.ashlar);
    m.quad([c, yc - 0.05, wc - 0.55], [a, ya - 0.05, wa - 0.55], [a, ya + 0.1, wa - 0.55], [c, yc + 0.1, wc - 0.55], P.ashlar);
    m.quad([a, ya - 0.5, wa], [c, yc - 0.5, wc], [c, yc + 0.1, wc], [a, ya + 0.1, wa], P.ashlar);
    if (b.data.quayWall) {
      m.quad([a, b.data.water - 2, wa - 0.08], [c, b.data.water - 2, wc - 0.08], [c, yc - 0.5, wc - 0.08], [a, ya - 0.5, wa - 0.08], P.basalt);
      // stones at its foot, down into the water
      m.quad([a, b.data.water - 1, wa + 5.5], [c, b.data.water - 1, wc + 5.5], [c, b.data.water + 0.9, wc - 0.08], [a, b.data.water + 0.9, wa - 0.08], P.basalt);
    }
    if (b.data.rocks) {
      const n = Math.round(b.data.rocks / 1.5);
      const at = (s: number, k: number): V => {
        const d = b.wide(s) + (b.data.rocks * k) / n;
        return [s, k ? Math.min(b.floor(s, b.wide(s)), b.surveyed(s, d) + 0.25) : b.floor(s, b.wide(s)) - 0.3, d];
      };
      const mid = (a + c) / 2;
      for (let k = 0; k < n; k++) for (const [p, q] of [[a, mid], [mid, c]] as const) m.quad(at(p, k + 1), at(q, k + 1), at(q, k), at(p, k), P.rocks, 0, [p / P.rocks.size, (k + 1) / 2.27, q / P.rocks.size, k / 2.27]);
    }
  }
}

/** A steel railing at the edge of the quay. */
function railing(m: Shape, b: Bank): void {
  const steel = plain('#767d80');
  const at = (s: number, h: number): V => [s, b.floor(s, b.wide(s)) + h, b.wide(s) - 0.28];
  for (const [a, c] of stretches(b.data.joined ?? 0, b.length, b.gates, 2.4)) {
    for (const h of [0.35, 0.65, 1.0]) m.rod(at(a, h), at(c, h), h === 1 ? 0.03 : 0.018, steel, h === 1 ? 6 : 4);
    m.rod(at(a, 0), at(a, 1), 0.026, steel, 5);
  }
}

/** Points of an arch from left to right, [x, y]. */
function arch(h: Hole, y0: number, grow = 0): [number, number][] {
  const half = h.w / 2;
  if (!h.rise) return [[h.s - half - grow, y0 + h.y1 + grow], [h.s + half + grow, y0 + h.y1 + grow]];
  const r = (half * half + h.rise * h.rise) / (2 * h.rise);
  const [cy, a] = [y0 + h.y1 - r, Math.asin(half / r)];
  return Array.from({ length: 9 }, (_, i) => {
    const t = -a + (2 * a * i) / 8;
    return [h.s + Math.sin(t) * (r + grow), cy + Math.cos(t) * (r + grow)];
  });
}

function opening(m: Shape, b: Bank, h: Hole, face: Paint): void {
  const y0 = b.floor(h.s, 0);
  const [x0, x1] = [h.s - h.w / 2, h.s + h.w / 2];
  const line = arch(h, y0);
  const deep = h.kind === 'room' ? ROOM : h.kind === 'door' ? 0.4 : 0.3;
  const bottom = y0 + h.y0;
  const inside = h.kind === 'room' ? P.plaster : P.ashlar;
  const G = h.kind === 'room' ? 1 : 0;
  // masonry over and under the opening
  if (h.y0) m.quad([x0, y0 - 0.2, 0], [x1, y0 - 0.2, 0], [x1, bottom, 0], [x0, bottom, 0], face);
  for (let i = 0; i + 1 < line.length; i++) {
    const [p, q] = [line[i]!, line[i + 1]!];
    m.quad([p[0], p[1], 0], [q[0], q[1], 0], [q[0], b.top(q[0]), 0], [p[0], b.top(p[0]), 0], face);
    // the vault, brightest over its lamp in the middle
    m.quad([p[0], p[1], -deep], [q[0], q[1], -deep], [q[0], q[1], 0], [p[0], p[1], 0], inside, [1.0 * G, 1.0 * G, 0.6 * G, 0.6 * G]);
  }
  const side = line[0]![1];
  m.quad([x0, bottom, 0], [x0, bottom, -deep], [x0, side, -deep], [x0, side, 0], inside, [0.35 * G, 0.6 * G, 1.1 * G, 0.7 * G]);
  m.quad([x1, bottom, -deep], [x1, bottom, 0], [x1, side, 0], [x1, side, -deep], inside, [0.6 * G, 0.35 * G, 0.7 * G, 1.1 * G]);
  // frame of dressed stone, a hand in front of the wall
  const t = h.kind === 'recess' ? 0.13 : 0.27;
  const outer = arch(h, y0, t);
  const f = 0.07;
  for (let i = 0; i + 1 < line.length; i++) {
    const [p, q, r, o] = [line[i]!, line[i + 1]!, outer[i + 1]!, outer[i]!];
    m.quad([p[0], p[1], f], [q[0], q[1], f], [r[0], r[1], f], [o[0], o[1], f], P.ashlar);
    m.quad([o[0], o[1], f], [r[0], r[1], f], [r[0], r[1], 0], [o[0], o[1], 0], P.ashlar);
    m.quad([p[0], p[1], 0], [q[0], q[1], 0], [q[0], q[1], f], [p[0], p[1], f], P.ashlar);
  }
  for (const e of [-1, 1]) {
    const [a, c] = e < 0 ? [x0 - t, x0] : [x1, x1 + t];
    m.block(a, c, 0, f, [bottom, bottom], [h.rise ? side + (e < 0 ? (outer[0]![1] - side) : (outer[8]![1] - side)) : side, h.rise ? side : side], P.ashlar, 'ubt');
  }
  if (h.y0) m.block(x0 - t, x1 + t, 0, f + 0.05, [bottom - 0.14, bottom - 0.14], [bottom, bottom], P.ashlar, 'b');
  if (h.kind === 'recess') return m.quad([x0, bottom, -deep], [x1, bottom, -deep], [x1, side, -deep], [x0, side, -deep], P.dim);
  if (h.kind === 'door') return m.quad([x0, bottom, -deep], [x1, bottom, -deep], [x1, side, -deep], [x0, side, -deep], wood('#5a6a58'));
  room(m, b, h, y0, line);
}

/** What is to be seen in a vault: floor, shelves, counter, lamps. */
function room(m: Shape, b: Bank, h: Hole, y0: number, line: readonly [number, number][]): void {
  const [x0, x1, z] = [h.s - h.w / 2, h.s + h.w / 2, -ROOM];
  const top = line[0]![1];
  m.quad([x0, y0, 0], [x1, y0, 0], [x1, y0, z], [x0, y0, z], wood('#8a5a38'), [0.35, 0.35, 0.6, 0.6]);
  const u = (h.s * 0.37) % 1;
  m.quad([x0, y0, z], [x1, y0, z], [x1, top, z], [x0, top, z], P.shelves, 1.5, [u, 0.02, u + 1.15, 0.98]);
  for (let i = 1; i + 2 < line.length; i++) m.tri([h.s, top, z], [line[i + 1]![0], line[i + 1]![1], z], [line[i]![0], line[i]![1], z], P.plaster, 1.3);
  m.tri([h.s, top, z], [line[1]![0], line[1]![1], z], [x0, top, z], P.plaster, 1.3);
  m.tri([h.s, top, z], [x1, top, z], [line[7]![0], line[7]![1], z], P.plaster, 1.3);
  const bar = b.data.bars[h.bar]!;
  m.block(x0, x1, z + 0.55, z + 1.05, [y0, y0], [y0 + 1.04, y0 + 1.04], wood('#7a3f22'), 'ulrb', 0.4);
  m.block(x0, x1, z + 0.48, z + 1.14, [y0 + 1.04, y0 + 1.04], [y0 + 1.1, y0 + 1.1], wood('#4a2413'), 'lrb', 0.7);
  // taps, glasses, two lamps over the counter
  m.turned(h.s - 0.4, z + 0.8, [[0.05, y0 + 1.1], [0.04, y0 + 1.5], [0, y0 + 1.52]], 6, plain('#d8b04a'), 0.8);
  for (let i = 0; i < 5; i++) m.turned(h.s + 0.15 + i * 0.16, z + 0.78 + (i % 2) * 0.1, [[0.032, y0 + 1.1], [0.035, y0 + 1.24]], 6, plain(i % 3 ? '#5a2a10' : '#f0e8d0'), 1.4);
  for (const e of [-0.65, 0.65]) {
    m.turned(h.s + e, z + 1.0, [[0.16, top - 0.02], [0.05, top + 0.12], [0, top + 0.13]], 8, plain(bar.sign[0]!), 0.6);
    m.turned(h.s + e, z + 1.0, [[0, top - 0.09], [0.06, top - 0.05], [0.05, top + 0.03]], 7, plain('#fff2d0'), 7);
  }
}

function wall(m: Shape, b: Bank): void {
  const L = b.length;
  const all = holes(b);
  const open = all.map((h) => [h.s - h.w / 2, h.s + h.w / 2] as const);
  const y = (): number => b.data.foot - 0.25;
  for (const [a, c] of stretches(0, L, open)) m.quad([a, y(), 0], [c, y(), 0], [c, b.top(c), 0], [a, b.top(a), 0], P.basalt);
  for (const h of all) opening(m, b, h, P.basalt);
  // foot of dressed stone between the openings down to the ground
  for (const [a, c] of stretches(0, L, all.filter((h) => !h.y0).map((h) => [h.s - h.w / 2 - 0.27, h.s + h.w / 2 + 0.27] as const))) m.block(a, c, 0, 0.1, [y(), y()], [b.data.foot + 0.34, b.data.foot + 0.34], P.ashlar, 'ub');
  // corbels, cornice, parapet
  for (let s = 0.4; s < L; s += 0.62) m.block(s - 0.14, s + 0.14, 0, 0.17, [b.top(s) - 0.45, b.top(s) - 0.45], [b.top(s) - 0.25, b.top(s) - 0.25], P.dark, 'bt');
  for (const [a, c] of stretches(0, L, [])) {
    const [p, q] = [b.top(a), b.top(c)];
    m.block(a, c, 0, 0.13, [p - 0.52, q - 0.52], [p - 0.45, q - 0.45], P.dark, 'blr');
    m.block(a, c, 0, 0.26, [p - 0.25, q - 0.25], [p + 0.02, q + 0.02], P.dark, 'blr');
  }
  if (b.data.parapet === 'rail') return sides(m, b), rail(m, b);
  for (const [a, c] of stretches(0, L, gaps(b), 3.6)) {
    const [p, q] = [b.top(a), b.top(c)];
    m.block(a, c, -0.3, -0.02, [p, q], [p + 0.9, q + 0.9], P.pale, 'ut');
    m.block(a, c, -0.36, 0.05, [p + 0.88, q + 0.88], [p + 1.02, q + 1.02], P.pale, '');
    m.block(a, a + 0.42, -0.35, 0.04, [p, p], [p + 0.89, p + 0.89], P.pale, 'ut');
    if (c - a > 2) for (const e of [0.62, 0.62 + (c - a - 0.8) / 2]) {
      // a sunk panel, drawn as its darker edge
      const w = (c - a - 0.8) / 2 - 0.2;
      m.quad([a + e, p + 0.2, -0.012], [a + e + w, p + 0.2, -0.012], [a + e + w, p + 0.72, -0.012], [a + e, p + 0.72, -0.012], P.dim);
    }
  }
  sides(m, b);
}

/** Round the bastion: a low kerb of stone with a steel railing of many rods on it. */
function rail(m: Shape, b: Bank): void {
  const steel = plain('#6c7376');
  for (const [a, c] of stretches(0, b.length, [], 1.9)) {
    const [p, q] = [b.top(a), b.top(c)];
    m.block(a, c, -0.42, 0.04, [p, q], [p + 0.42, q + 0.42], P.pale, 'ut');
    m.block(a, c, -0.45, 0.08, [p + 0.41, q + 0.41], [p + 0.49, q + 0.49], P.pale, '');
    for (const h of [0.6, 0.72, 0.84, 0.96]) m.rod([a, p + h, -0.2], [c, q + h, -0.2], 0.012, steel, 4);
    m.rod([a, p + 1.1, -0.24], [c, q + 1.1, -0.24], 0.032, steel, 7);
    m.rod([a, p + 0.45, -0.18], [a, p + 1.08, -0.23], 0.022, steel, 5);
  }
}

/** Walls that hold the slope at the ends. */
function sides(m: Shape, b: Bank): void {
  for (const [s, e] of wings(b)) for (let d = 0; d < b.data.wing; d += 1.5) {
    const h = (z: number): number => wing(b, s, z);
    const [x0, x1] = [Math.min(s, s + e * WING), Math.max(s, s + e * WING)];
    const f = b.data.foot - 1;
    m.quad([x0, f, d], [x0, f, d + 1.5], [x0, h(d + 1.5), d + 1.5], [x0, h(d), d], P.basalt);
    m.quad([x1, f, d + 1.5], [x1, f, d], [x1, h(d), d], [x1, h(d + 1.5), d + 1.5], P.basalt);
    m.quad([x0 - 0.05, h(d + 1.5), d + 1.5], [x1 + 0.05, h(d + 1.5), d + 1.5], [x1 + 0.05, h(d), d], [x0 - 0.05, h(d), d], P.pale);
    const w = b.data.wing;
    if (d + 1.5 >= w) m.quad([x0, f, w], [x1, f, w], [x1, h(w), w], [x0, h(w), w], P.ashlar);
  }
}

/** The wide open steps, with steel rails between them. */
function steps(m: Shape, b: Bank): void {
  const { depth, groups, each, run } = b.data.steps!;
  const landing = depth / groups - each * run;
  const n = groups * each;
  for (const [a, c] of stretches(0, b.length, [], 4)) {
    const y = (s: number, k: number): number => b.top(s) - ((b.top(s) - b.data.foot) * k) / n;
    m.quad([a, y(a, 0), 0], [c, y(c, 0), 0], [c, y(c, 0), -0.4], [a, y(a, 0), -0.4], P.pale);
    let d = 0;
    for (let k = 1; k <= n; k++) {
      m.quad([a, y(a, k), d], [c, y(c, k), d], [c, y(c, k - 1), d], [a, y(a, k - 1), d], P.ashlar);
      const to = d + run + (k % each ? 0 : landing);
      if (k < n) m.quad([a, y(a, k), to], [c, y(c, k), to], [c, y(c, k), d], [a, y(a, k), d], k % each ? P.pale : P.slabs);
      else m.quad([a, y(a, k) + 0.004, depth], [c, y(c, k) + 0.004, depth], [c, y(c, k), d], [a, y(a, k), d], P.pale);
      d = to;
    }
  }
  const steel = plain('#4a5054');
  for (let s = RAILS.from; s < b.length; s += RAILS.step) {
    const at = (d: number, h: number): V => [s, b.floor(s, d) + h, d];
    for (const h of [0.5, 0.95]) m.rod(at(0.2, h), at(depth - 0.1, h), 0.025, steel);
    for (let d = 0.2; d < depth; d += 1.68) m.rod(at(d, -0.1), at(d, 0.95), 0.02, steel, 4);
  }
}

function flights(m: Shape, b: Bank): void {
  for (const f of b.data.flights) {
    const [y, half, w, e] = [b.top(f.top), FLIGHT.landing / 2, FLIGHT.wide, f.to];
    const [r, low] = [FLIGHT.rail, b.data.foot - 0.3];
    const span = (a: number, c: number): [number, number] => [Math.min(a, c), Math.max(a, c)];
    const [l0, l1] = span(f.top - half, f.top + half);
    m.block(l0, l1, 0, w, [y - 0.2, y - 0.2], [y, y], P.setts, 'ublrf');
    const start = f.top + e * half;
    const n = b.steps(f);
    const end = start + e * n * FLIGHT.run;
    const rise = (y - b.floor(end, w / 2)) / (n + 1);
    for (let k = 0; k < n; k++) {
      const [a, c] = span(start + e * k * FLIGHT.run, start + e * (k + 1) * FLIGHT.run + e * 0.03);
      const t = y - (k + 1) * rise;
      m.block(a, c, 0, w, [t - rise - 0.06, t - rise - 0.06], [t, t], P.ashlar, 'ubf');
      // masonry of the open side, under a sloping balustrade
      const [p, q] = span(start + e * k * FLIGHT.run, start + e * (k + 1) * FLIGHT.run);
      const h = (s: number): number => y - ((s - start) * e / (n * FLIGHT.run)) * (y - b.floor(end, w));
      m.quad([p, low, w + r], [q, low, w + r], [q, h(q) + 0.05, w + r], [p, h(p) + 0.05, w + r], P.basalt);
      m.block(p, q, w, w + r + 0.03, [h(p) + 0.05, h(q) + 0.05], [h(p) + 0.86, h(q) + 0.86], P.pale, 'lrt');
      m.block(p, q, w - 0.05, w + r + 0.08, [h(p) + 0.84, h(q) + 0.84], [h(p) + 0.98, h(q) + 0.98], P.pale, 'lr');
    }
    // landing: masonry, balustrade on two sides, posts
    m.quad([l0, low, w + r], [l1, low, w + r], [l1, y, w + r], [l0, y, w + r], P.basalt);
    m.block(l0, l1, 0.0, w + r + 0.08, [y - 0.25, y - 0.25], [y - 0.02, y - 0.02], P.dark, 'ubt');
    m.block(l0, l1, w, w + r, [y, y], [y + 0.86, y + 0.86], P.pale, 'ut');
    m.block(l0, l1, w - 0.05, w + r + 0.05, [y + 0.84, y + 0.84], [y + 0.98, y + 0.98], P.pale, '');
    const [b0, b1] = span(f.top - e * half, f.top - e * (half + 0.34));
    m.block(b0, b1, 0, w + r, [low, low], [y, y], P.basalt, 'ut');
    m.block(b0, b1, 0, w + r, [y, y], [y + 0.98, y + 0.98], P.pale, 'u');
    for (const [s, base, h] of [[f.top - e * (half + 0.17), low, y + 1.15], [start, y, y + 1.12], [end + e * 0.2, low, b.floor(end, w) + 1.18]] as const) {
      m.box(s, base, w + r / 2, 0.52, h - base, 0.52, P.pale, 'u');
      m.box(s, h, w + r / 2, 0.62, 0.1, 0.62, P.pale, '');
    }
  }
}

/** A square body between two heights; `w` its widths there. */
function taper(m: Shape, x: number, z: number, y0: number, w0: number, y1: number, w1: number, p: Paint, top = false): void {
  const c = (w: number, y: number, i: number): V => [x + (i === 1 || i === 2 ? w : -w) / 2, y, z + (i < 2 ? w : -w) / 2];
  for (let i = 0; i < 4; i++) m.quad(c(w0, y0, i), c(w0, y0, (i + 1) % 4), c(w1, y1, (i + 1) % 4), c(w1, y1, i), p);
  if (top) m.quad(c(w1, y1, 0), c(w1, y1, 1), c(w1, y1, 2), c(w1, y1, 3), p);
}

/** The tower with the gauge: how high the river stands, readable from the ships. */
function clock(m: Shape, b: Bank): void {
  if (!b.data.clock) return;
  const { at: x, out: z } = b.data.clock;
  const f = b.data.foot - 0.3;
  const y = b.top(x);
  taper(m, x, z, f, 4.7, f + 0.8, 4.7, P.ashlar, true);
  taper(m, x, z, f + 0.8, 4.5, y - 0.1, 4.4, P.basalt);
  taper(m, x, z, y - 0.12, 4.85, y + 0.25, 4.85, P.dark, true);
  taper(m, x, z, y + 0.25, 4.3, y + 0.62, 4.2, P.pale, true);
  const s = P.sand;
  const Y = y + 0.62;
  taper(m, x, z, Y, 3.3, Y + 0.7, 3.2, s, true);
  taper(m, x, z, Y + 0.7, 2.95, Y + 7.2, 2.1, s);
  // corner strips make the long sunk field between them
  for (const [a, c] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
    const [p, q] = [1.26, 0.86];
    const at = (h: number, k: number, u: number, v: number): V => [x + a * (k + u * 0.27), h, z + c * (k + v * 0.27)];
    const ring = (h: number, k: number): V[] => [at(h, k, 1, 1), at(h, k, -1, 1), at(h, k, -1, -1), at(h, k, 1, -1)];
    const [lo, hi] = [ring(Y + 0.7, p), ring(Y + 7.2, q)];
    for (let i = 0; i < 4; i++) m.quad(lo[i]!, lo[(i + 1) % 4]!, hi[(i + 1) % 4]!, hi[i]!, s);
  }
  for (const [nx, nz] of [[0, 1], [1, 0], [-1, 0], [0, -1]] as const) {
    // slit window, set in the leaning side
    const at = (u: number, h: number): V => {
      const k = 1.475 - ((h - Y - 0.7) / 6.5) * 0.425 + 0.02;
      return [x + nx * k + nz * u, h, z + nz * k - nx * u];
    };
    m.quad(at(-0.17, Y + 1.9), at(0.17, Y + 1.9), at(0.17, Y + 5.2), at(-0.17, Y + 5.2), plain('#2c3a40'), 0.5);
  }
  taper(m, x, z, Y + 7.2, 2.5, Y + 7.5, 2.75, s, true);
  taper(m, x, z, Y + 7.5, 2.95, Y + 7.8, 2.95, s, true);
  taper(m, x, z, Y + 7.8, 2.35, Y + 10.5, 2.35, s);
  for (const [nx, nz] of [[0, 1], [1, 0], [-1, 0], [0, -1]] as const) {
    const at = (u: number, h: number, k: number): V => [x + nx * k + nz * u, h, z + nz * k - nx * u];
    const Q = Y + 9.15;
    m.quad(at(-0.92, Q - 0.92, 1.19), at(0.92, Q - 0.92, 1.19), at(0.92, Q + 0.92, 1.19), at(-0.92, Q + 0.92, 1.19), P.sand);
    // the dial: a round of sixteen pieces, lit from inside
    const [u0, v0, u1, v1] = FACE.dial as [number, number, number, number];
    for (let i = 0; i < 16; i++) {
      const [t, w] = [(i / 16) * 2 * Math.PI, ((i + 1) / 16) * 2 * Math.PI];
      const uv = (a: number, r: number): number[] => [(u0 + u1) / 2 + (Math.sin(a) * r * (u1 - u0)) / 2, (v0 + v1) / 2 + (Math.cos(a) * r * (v1 - v0)) / 2];
      m.tri(at(0, Q, 1.25), at(Math.sin(w) * 0.9, Q + Math.cos(w) * 0.9, 1.25), at(Math.sin(t) * 0.9, Q + Math.cos(t) * 0.9, 1.25), P.faces, 1.6, [...uv(0, 0), ...uv(w, 0.99), ...uv(t, 0.99)]);
    }
    // round hood
    for (let i = 0; i < 10; i++) {
      const [t, w] = [-1.25 + i * 0.25, -1 + i * 0.25];
      const c = (a: number, r: number, k: number): V => at(Math.sin(a) * r, Q + 0.18 + Math.cos(a) * r, k);
      m.quad(c(t, 0.98, 1.46), c(w, 0.98, 1.46), c(w, 1.18, 1.46), c(t, 1.18, 1.46), s);
      m.quad(c(t, 1.18, 1.46), c(w, 1.18, 1.46), c(w, 1.18, 1.0), c(t, 1.18, 1.0), s);
      m.quad(c(t, 0.98, 1.17), c(w, 0.98, 1.17), c(w, 0.98, 1.46), c(t, 0.98, 1.46), s);
    }
  }
  taper(m, x, z, Y + 10.5, 2.75, Y + 10.7, 2.9, s, true);
  const curve: [number, number][] = [[2.5, 10.7], [1.9, 11.1], [1.35, 11.45], [1.1, 11.9], [1.05, 12.5], [0.75, 12.8], [0.5, 13.2]];
  for (let i = 0; i + 1 < curve.length; i++) taper(m, x, z, Y + curve[i]![1], curve[i]![0], Y + curve[i + 1]![1], curve[i + 1]![0], s, i === curve.length - 2);
  const iron = plain('#25282a');
  m.rod([x, Y + 13.2, z], [x, Y + 15.4, z], 0.035, iron);
  for (let i = 0; i < 8; i++) {
    const t = (i / 8) * 2 * Math.PI;
    const c = (r: number, h: number): V => [x + Math.sin(t) * r, Y + h, z + Math.cos(t) * r];
    m.rod(c(0.28, 13.2), c(0.52, 13.65), 0.025, iron, 4), m.rod(c(0.52, 13.65), c(0.05, 14.25), 0.025, iron, 4);
  }
  m.turned(x, z, [[0, Y + 15.36], [0.11, Y + 15.47], [0, Y + 15.58]], 8, plain('#c9a040'));
  m.quad([x - 1.1, y - 1.15, 2.6 + 2.23], [x + 1.1, y - 1.15, 2.6 + 2.23], [x + 1.1, y - 0.87, 2.6 + 2.23], [x - 1.1, y - 0.87, 2.6 + 2.23], P.signs, 0.9, signRect(SIGN.promenade));
}

const DIGITS: Record<number, string> = { 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc' };

/** The course of the cartwheelers, painted on the quay. */
function lanes(m: Shape, b: Bank): void {
  if (!b.data.lanes) return;
  const { from, to, near, wide, count } = b.data.lanes;
  const white = plain('#e6e3da');
  const flat = (s0: number, s1: number, d0: number, d1: number): void => {
    for (const [a, c] of stretches(s0, s1, [], 2)) {
      const y = (s: number, d: number): number => b.floor(s, d) + 0.022;
      m.quad([a, y(a, d1), d1], [c, y(c, d1), d1], [c, y(c, d0), d0], [a, y(a, d0), d0], white);
    }
  };
  const end = near + wide * count;
  for (let i = 0; i <= count; i++) flat(from, to + 1.5, near + wide * i - 0.03, near + wide * i + 0.03);
  for (const s of [from, (from + to) / 2, to]) flat(s - 0.05, s + 0.05, near, end);
  const bone = (s0: number, d0: number, s1: number, d1: number, w: number): void => {
    const [x, z] = [s1 - s0, d1 - d0];
    const l = Math.hypot(x, z);
    const [px, pz] = [(-z / l) * w, (x / l) * w];
    const v = (s: number, d: number): V => [s, b.floor(s, d) + 0.022, d];
    m.quad(v(s0 + px, d0 + pz), v(s1 + px, d1 + pz), v(s1 - px, d1 - pz), v(s0 - px, d0 - pz), white);
  };
  for (let i = 0; i < count; i++) {
    const d = near + wide * (i + 0.5);
    // the lane's number, to be read from the start
    for (const s of [from + 1, (from + to) / 2 + 1]) {
      const [h, w] = [0.27, 0.16];
      const seg: Record<string, [number, number, number, number]> = { a: [2 * h, -w, 2 * h, w], b: [2 * h, w, h, w], c: [h, w, 0, w], d: [0, -w, 0, w], e: [h, -w, 0, -w], f: [2 * h, -w, h, -w], g: [h, -w, h, w] };
      for (const k of DIGITS[i + 1]!) bone(s + seg[k]![0], d + seg[k]![1], s + seg[k]![2], d + seg[k]![3], 0.03);
    }
    const s = from + 4 + (i % 3) * 0.7;
    for (const [a, c] of [[-0.8, 0.42], [-0.85, -0.3], [0.75, 0.38], [0.85, -0.32]] as const) bone(s + a * 0.16, d + c * 0.16, s + a * 0.72, d + c, 0.055);
    bone(s - 0.2, d, s + 0.2, d, 0.11);
    bone(s + 0.02, d + 0.1, s + 0.02, d + 0.34, 0.085);
  }
}

export function buildBank(m: Shape, b: Bank): void {
  ground(m, b);
  if (b.data.steps) steps(m, b), sides(m, b);
  else wall(m, b);
  if (b.data.rail) railing(m, b);
  flights(m, b);
  clock(m, b);
  lanes(m, b);
}
