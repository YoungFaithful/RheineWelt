// One hut, in one of the styles of the town's markets. Every part faces −z at heading 0, its foot at y = 0; lengths in metres.
import * as THREE from 'three';
import { PICTURE } from './look';
import { HUT, KINDS, type Goods, type Hut, type Style } from './plan';
import { capOn, dressHut, folded, scarfHung } from './photo';
import { rgb, type Rgb, type Shape } from './shape';

export const WARM: Rgb = [1, 0.86, 0.62];
export const GREENERY = rgb(0x1d3a22);
export const RED = rgb(0xa8201c);
export const GOLD = rgb(0xd19a2e);
export const IRON = rgb(0x2a2b2c);
const WHITE = rgb(0xf1ece0);

type P3 = readonly [number, number, number];
export type Bulb = (x: number, y: number, z: number, halo: boolean, colour?: Rgb, r?: number) => void;
/** Where a hut puts its things: `s` throws shadows, `l` (bulbs, garlands, small goods) does not. */
export interface Into {
  s: Shape;
  l: Shape;
  bulb: Bulb;
  /** Steam rises here (in the hut's frame). */
  steam(x: number, y: number, z: number, much: number): void;
}

interface Paint {
  walls: number[];
  picture: 'boards' | 'plaster';
  trim: number;
  roof: number[];
  tiles: 'shingles' | 'tiles';
  /** Ridge along the counter, ridge towards the lane, or a tent; by the hut's number. */
  shape: ('slope' | 'gable' | 'tent')[];
  ridge: number;
}
const PAINT: Record<Style, Paint> = {
  wood: { walls: [0xa8733f, 0x99683a, 0xb07c4a], picture: 'boards', trim: 0x5a3218, roof: [0x6a4a35, 0x5d4635], tiles: 'shingles', shape: ['slope', 'slope', 'gable'], ridge: 3.35 },
  red: { walls: [0x8f3a2a, 0x9a4030], picture: 'boards', trim: 0xe2d6bd, roof: [0x4d4542], tiles: 'shingles', shape: ['slope', 'gable'], ridge: 3.35 },
  white: { walls: [0xd9d4c8, 0xe2ded4], picture: 'boards', trim: 0x8a8f94, roof: [0x7d8288], tiles: 'shingles', shape: ['slope'], ridge: 3.2 },
  timber: { walls: [0xe8dcc2, 0xe3d2ac, 0xeee6d6, 0xdfc79c], picture: 'plaster', trim: 0x3a2214, roof: [0x8a3f2a, 0x7a3826, 0x59463c], tiles: 'tiles', shape: ['gable', 'slope', 'gable', 'gable', 'slope'], ridge: 4 },
  house: { walls: [0xd2a457, 0x9c4431, 0x8aa59a, 0xe0d3ba, 0x7892b0, 0xc67f62, 0xb9b08c], picture: 'plaster', trim: 0xf0e8d8, roof: [0x7a3826, 0x4d4542], tiles: 'tiles', shape: ['gable'], ridge: 3.9 },
  angel: { walls: [0xf4efe4], picture: 'boards', trim: 0xd3a546, roof: [0xf3eddc], tiles: 'shingles', shape: ['tent'], ridge: 4 },
  star: { walls: [0x7fb2d8, 0x8dbcdd], picture: 'boards', trim: 0xf4f1e8, roof: [0x33557d], tiles: 'shingles', shape: ['gable', 'slope'], ridge: 3.6 },
};
export const styleOf = (h: Hut, market: Style): Style => h.style ?? market;
const FOOT = -0.4;
const SILL = 1.02;
/** Edge of the roof in front: height, distance. */
const EDGE = { y: 2.5, z: -(HUT.half + HUT.front) };
const TOP = 2.42;

/** Highest point of a hut, where the poles for the strings of lights stand. */
export const ridgeOf = (style: Style): number => PAINT[style].ridge;

/** A simple body for the far shadows. */
export function shadowOf(cast: Shape, h: Hut, style: Style): void {
  cast.box(0, HUT.eaves / 2, 0, h.w, HUT.eaves, 2 * HUT.half, WARM);
  const [x, r, f, b] = [h.w / 2 + HUT.side, PAINT[style].ridge, EDGE.z, HUT.half + 0.2];
  cast.quad([x, EDGE.y, f], [-x, EDGE.y, f], [-x, r, 0], [x, r, 0], WARM);
  cast.quad([-x, 2.3, b], [x, 2.3, b], [x, r, 0], [-x, r, 0], WARM);
}

export function hut(into: Into, h: Hut, style: Style, number: number): void {
  const { s, l, bulb } = into;
  const look = PAINT[style];
  const kind = KINDS[h.kind];
  const wall = rgb(look.walls[number % look.walls.length]!);
  const trim = rgb(look.trim);
  const cover = rgb(look.roof[number % look.roof.length]!);
  const shape = look.shape[number % look.shape.length]!;
  const [x, z] = [h.w / 2, HUT.half];
  const picture = PICTURE[look.picture];
  /** As much of the picture as the wall is wide: it shows four metres. */
  const part = (metres: number): typeof picture => [picture[0], picture[1], picture[0] + (picture[2] - picture[0]) * Math.min(1, metres / 4), picture[3]];
  const [wide, deep] = [part(h.w), part(2 * z)];
  const ridge = look.ridge;
  /** The slope whose ridge runs along the counter. */
  const slopeAt = (d: number): number => (d < 0 ? ridge + ((EDGE.y - ridge) * d) / EDGE.z : ridge + ((2.25 - ridge) * d) / (z + 0.2));
  const span = x + HUT.side;
  /** The one whose ridge runs towards the lane. */
  const gableAt = (d: number): number => ridge + ((2.4 - ridge) * Math.abs(d)) / span;

  // ── walls: back, sides, the panel under the counter lit from the lamps over it ──
  const eave = shape === 'slope' ? 2.25 : TOP;
  s.quad([-x, FOOT, z], [x, FOOT, z], [x, eave, z], [-x, eave, z], wall, 0.03, wide);
  for (const k of [-1, 1]) {
    const [a, b] = k < 0 ? [-z, z] : [z, -z];
    const [ya, yb] = shape === 'slope' ? [slopeAt(a), slopeAt(b)] : [TOP, TOP];
    s.quad([k * x, FOOT, a], [k * x, FOOT, b], [k * x, yb, b], [k * x, ya, a], wall, k < 0 ? [0.16, 0.05, 0.08, 0.3] : [0.05, 0.16, 0.3, 0.08], deep);
    if (shape === 'slope') s.tri([k * x, ya, a], [k * x, yb, b], [k * x, ridge, 0], wall, 0.15);
    s.box(k * (x - 0.05), (FOOT + TOP) / 2, -z, 0.14, TOP - FOOT, 0.14, trim, 0.3);
    s.box(k * x, (FOOT + 2.25) / 2, z, 0.12, 2.25 - FOOT, 0.1, trim, 0.04);
  }
  s.quad([x, FOOT, -z], [-x, FOOT, -z], [-x, SILL, -z], [x, SILL, -z], wall, [0.12, 0.12, 0.4, 0.4], wide);
  if (style === 'timber') beams(s, x, z, trim, shape === 'slope' ? slopeAt : null);
  if (style === 'star') for (let i = 0; i < 4; i++) star(l, -x + ((i + 0.5) * h.w) / 4, 0.55 + 0.12 * (i % 2), -z - 0.03, 0.13, WHITE, 0.5);
  if (style === 'angel') for (const k of [-0.5, 0, 0.5]) {
    l.strip([k * h.w - 0.35, 0.18, -z], [k * h.w * 0.98 - 0.35 + 0.7, 0.18, -z], [0, 0, -1], 0.03, GOLD, 0.45);
    l.strip([k * h.w - 0.35, 0.86, -z], [k * h.w * 0.98 - 0.35 + 0.7, 0.86, -z], [0, 0, -1], 0.03, GOLD, 0.6);
  }

  // ── roof ──
  const t = 0.06;
  const tiles = PICTURE[look.tiles];
  const sheet = (a: P3, b: P3, c: P3, d: P3): void => {
    const up = (q: P3): P3 => [q[0], q[1] + t, q[2]];
    s.quad(up(a), up(b), up(c), up(d), cover, 0.05, tiles);
    s.quad(b, a, d, c, trim, 0.22);
  };
  const back = z + 0.2;
  if (shape === 'slope') {
    sheet([span, EDGE.y, EDGE.z], [-span, EDGE.y, EDGE.z], [-span, ridge, 0], [span, ridge, 0]);
    sheet([-span, 2.25, back], [span, 2.25, back], [span, ridge, 0], [-span, ridge, 0]);
    s.box(0, ridge + t, 0, span * 2, 0.09, 0.16, cover, 0.05);
    for (const k of [-1, 1]) for (const [from, to] of [[EDGE.z, 0], [back, 0]] as const) s.strip([k * span, slopeAt(from) - 0.02, from], [k * span, slopeAt(to) - 0.02, to], [k, 0, 0], 0.2, trim, 0.2, 0.02);
  } else if (shape === 'gable') {
    const front = EDGE.z + (style === 'house' ? 0.35 : 0.05);
    for (const k of [-1, 1]) {
      const [a, b] = k > 0 ? [back, front] : [front, back];
      sheet([k * span, 2.4, a], [k * span, 2.4, b], [0, ridge, b], [0, ridge, a]);
      if (style !== 'house') s.strip([k * (span + 0.02), 2.36, front], [0, ridge + 0.02, front], [0, 0, -1], 0.2, trim, 0.45, 0.02);
    }
    s.box(0, ridge + t, (front + back) / 2, 0.14, 0.08, back - front, cover, 0.05);
    s.tri([-x, TOP, z], [x, TOP, z], [0, ridge - 0.05, z], wall, 0.03);
    // the wall over the opening stands forward and carries the sign
    const face = front + 0.12;
    if (style === 'house') oldHouse(into, h.w, face, wall, trim, number);
    else {
      s.tri([span - 0.1, TOP, face], [-span + 0.1, TOP, face], [0, ridge - 0.02, face], wall, [0.55, 0.55, 0.3], [wide[2], wide[1], wide[0], wide[1], (wide[0] + wide[2]) / 2, wide[3]]);
      s.quad([-span + 0.1, TOP, face], [span - 0.1, TOP, face], [span - 0.1, TOP, -z], [-span + 0.1, TOP, -z], trim, 0.5);
      if (style === 'timber') {
        for (const k of [-1, 1]) s.strip([k * 0.62, TOP, face], [k * 0.28, gableAt(0.3) - 0.1, face], [0, 0, -1], 0.1, trim, 0.35);
        s.strip([0, TOP, face], [0, ridge - 0.1, face], [0, 0, -1], 0.11, trim, 0.35);
      }
      if (style === 'star') star(l, 0, 3.12, face - 0.06, 0.24, rgb(0xffd98a), 2.2);
      // one thick line of light along the gable, as in photographs of these markets; the bulbs give it its halo
      for (const k of [-1, 1]) l.strip([k * span, gableAt(span) - 0.13, front - 0.04], [0, ridge - 0.13, front - 0.04], [0, 0, -1], 0.05, WARM, 5);
      const n = Math.round(Math.hypot(span, ridge - 2.4) / 0.3);
      for (const k of [-1, 1]) for (let i = 0; i <= n; i++) bulb(k * span * (1 - i / n), gableAt(span * (1 - i / n)) - 0.13, front - 0.05, i % 2 === 0);
    }
  } else tent(into, h.w, cover, number);

  // ── the lit room: shelves at the back, sides, ceiling, floor behind the counter ──
  // far brighter than the evening outside: whoever stands before it is dark against it
  s.gain = l.gain = 1.9;
  const [ix, iz] = [x - 0.06, z - 0.12];
  s.quad([ix, SILL - 0.1, iz], [-ix, SILL - 0.1, iz], [-ix, 2.35, iz], [ix, 2.35, iz], [1, 1, 1], 0.95, PICTURE.goods[kind.goods]);
  const room = style === 'timber' || style === 'house' ? rgb(0xb98a55) : wall;
  const inside = PICTURE.boards;
  for (const k of [-1, 1]) {
    const [a, b] = k < 0 ? [iz, -z] : [-z, iz];
    s.quad([k * ix, SILL - 0.1, a], [k * ix, SILL - 0.1, b], [k * ix, TOP, b], [k * ix, TOP, a], room, 0.6, inside);
    // shelves on the sides too
    const f = k * (ix - 0.012);
    const [g0, , g1] = PICTURE.goods[kind.goods];
    const [c, d] = k < 0 ? [iz - 0.05, -z + 0.55] : [-z + 0.55, iz - 0.05];
    s.quad([f, SILL, c], [f, SILL, d], [f, 2.2, d], [f, 2.2, c], [1, 1, 1], 0.8, [g0, PICTURE.goods[kind.goods][1], g0 + (g1 - g0) * 0.5, PICTURE.goods[kind.goods][3]]);
  }
  s.quad([-ix, TOP, -z], [ix, TOP, -z], [ix, 2.36, iz], [-ix, 2.36, iz], room, 0.7);
  s.quad([-ix, SILL - 0.1, iz], [ix, SILL - 0.1, iz], [ix, SILL - 0.1, -z], [-ix, SILL - 0.1, -z], trim, 0.3);
  s.box(0, SILL, -z - 0.12, h.w - 0.1, 0.06, 0.62, rgb(0x9a6a3c), 0.55);
  counter(into, kind.goods, h.w, number);
  s.gain = l.gain = 1;
  for (const at of h.w > 3.3 ? [-0.9, 0.9] : [-0.55, 0.55]) {
    bulb(at, 2.14, -0.45, true, WARM, 0.07);
    l.turned(at, -0.45, [[0.16, 2.15], [0.05, 2.27], [0, 2.27]], 10, rgb(0x2f4a3a), 0.25);
    l.turned(at, -0.45, [[0.05, 2.262], [0.155, 2.145]], 10, WARM, 3);
  }
  // the prices, in chalk on a board at the post
  const board = (number % 2 ? 1 : -1) * (x - 0.36);
  s.box(board, 1.72, -z - 0.09, 0.56, 0.42, 0.03, rgb(0x6a4526), 0.35);
  s.quad([board + 0.25, 1.54, -z - 0.107], [board - 0.25, 1.54, -z - 0.107], [board - 0.25, 1.9, -z - 0.107], [board + 0.25, 1.9, -z - 0.107], [1, 1, 1], 0.9, PICTURE.price(h.kind));

  // ── sign, garland and lights along the front ──
  const front = shape === 'gable' ? EDGE.z + (style === 'house' ? 0.35 : 0.05) : EDGE.z;
  const edge = shape === 'gable' ? 2.44 : shape === 'tent' ? 2.52 : EDGE.y;
  const signWide = Math.min(h.w - 0.25, 2.7);
  const sy = shape === 'gable' ? 2.5 : shape === 'tent' ? 2.18 : edge - 0.02;
  const sz = front - 0.05;
  s.box(0, sy + 0.17, sz + 0.03, signWide + 0.08, 0.42, 0.05, trim, 0.25);
  s.quad([signWide / 2, sy, sz], [-signWide / 2, sy, sz], [-signWide / 2, sy + 0.34, sz], [signWide / 2, sy + 0.34, sz], [1, 1, 1], 0.9, PICTURE.sign(h));
  const low = shape === 'tent' ? edge + 0.2 : sy - 0.02;
  const steps = Math.round((span * 2) / 0.085);
  for (let i = 0; i <= steps; i++) {
    const gx = -span + (i * span * 2) / steps;
    const sag = Math.abs(Math.sin((i / steps) * Math.PI * 4)) * 0.13;
    sprig(l, gx, low - sag, front - 0.06, i);
    if (i % 4 === 0) bulb(gx, low - 0.05 - sag, front - 0.11, i % 8 === 0);
    if (i % 9 === 4) l.ball(gx, low - 0.09 - sag, front - 0.1, 0.045, i % 2 ? RED : GOLD, 0.7);
  }
  if (kind.awning) {
    const [far, y] = [front - 0.55, sy - 0.24];
    const cloth = PICTURE[style === 'angel' ? 'gold' : style === 'star' ? 'blue' : kind.awning];
    const w = span - 0.05;
    s.quad([w, y, far], [-w, y, far], [-w, sy - 0.03, front], [w, sy - 0.03, front], [1, 1, 1], 0.16, cloth);
    s.quad([-w, y - 0.01, far], [w, y - 0.01, far], [w, sy - 0.04, front], [-w, sy - 0.04, front], [1, 1, 1], 0.6, cloth);
    s.quad([w, y - 0.17, far], [-w, y - 0.17, far], [-w, y, far], [w, y, far], [1, 1, 1], 0.35, cloth);
    s.quad([-w, y - 0.17, far], [w, y - 0.17, far], [w, y, far], [-w, y, far], [1, 1, 1], 0.5, cloth);
  }
  // a garland along the counter, with bows
  for (let i = 0; i <= 26; i++) sprig(l, -x + (i * h.w) / 26, 0.96 - Math.abs(Math.sin((i / 26) * Math.PI * 3)) * 0.12, -z - 0.45, i + 3);
  for (const k of [-1, 0, 1]) bow(l, k * (x / 1.5), 0.94, -z - 0.5, style === 'angel' ? GOLD : style === 'star' ? WHITE : RED);
  if (l.fine) dressHut(into, h, number);
  // a paper star on both gables
  if (shape === 'slope') {
    const was = l.at.clone();
    for (const k of [-1, 1]) {
      l.at.copy(was).multiply(new THREE.Matrix4().makeRotationY(Math.PI / 2).setPosition(k * (x + 0.07), 2.7, 0));
      star(l, 0, 0, 0, 0.26, rgb(0xffc45a), 1.6);
    }
    l.at.copy(was);
  }
}

/** Beams on plaster: both side walls and the back. */
function beams(s: Shape, x: number, z: number, wood: Rgb, slopeAt: ((d: number) => number) | null): void {
  const at = (d: number): number => (slopeAt ? slopeAt(d) - 0.1 : 2.36);
  for (const k of [-1, 1]) {
    const n: P3 = [k, 0, 0];
    const lit = 0.12;
    for (const y of [0.06, 1.12]) s.strip([k * x, y, -z], [k * x, y, z], n, 0.12, wood, lit);
    s.strip([k * x, 2.2, -z], [k * x, 2.2, z], n, 0.12, wood, lit);
    s.strip([k * x, FOOT, 0], [k * x, at(0), 0], n, 0.12, wood, lit);
    for (const f of [-1, 1]) {
      s.strip([k * x, 0.1, f * z * 0.94], [k * x, 1.1, f * 0.1], n, 0.1, wood, lit);
      s.strip([k * x, 2.16, f * z * 0.94], [k * x, 1.16, f * 0.1], n, 0.1, wood, lit);
      if (slopeAt) s.strip([k * x, 2.24, f * 0.75], [k * x, at(0) - 0.12, f * 0.06], n, 0.1, wood, lit);
    }
  }
  const n: P3 = [0, 0, 1];
  for (const y of [0.06, 1.12, 2.18]) s.strip([-x, y, z], [x, y, z], n, 0.12, wood, 0.02);
  for (let i = 1; i < 4; i++) s.strip([-x + (i * x) / 2, FOOT, z], [-x + (i * x) / 2, 2.2, z], n, 0.12, wood, 0.02);
  for (const k of [-1, 1]) s.strip([k * x * 0.95, 0.1, z], [k * x * 0.52, 1.1, z], n, 0.1, wood, 0.02);
  // crosses under the counter
  for (let i = 0; i < 3; i++) {
    const [a, b] = [-x + 0.1 + (i * (2 * x - 0.2)) / 3, -x + 0.1 + ((i + 1) * (2 * x - 0.2)) / 3];
    s.strip([a, 0.06, -z], [b, 0.9, -z], [0, 0, -1], 0.09, wood, 0.25);
    s.strip([b, 0.06, -z], [a, 0.9, -z], [0, 0, -1], 0.09, wood, 0.25, 0.02);
    s.strip([b, FOOT, -z], [b, 0.98, -z], [0, 0, -1], 0.1, wood, 0.25, 0.026);
  }
}

/** The front of an old town house over the opening: a gable in steps, small lit windows. */
function oldHouse({ s, l, bulb }: Into, w: number, face: number, wall: Rgb, trim: Rgb, number: number): void {
  const steps = 4;
  const high = 0.52;
  for (let i = 0; i < steps; i++) {
    const half = (w / 2 + 0.2) * (1 - i * 0.235);
    const y = TOP + i * high;
    s.box(0, y + high / 2, face, half * 2, high, 0.14, wall, 0.5 - i * 0.09, PICTURE.plaster);
    s.box(0, y + high + 0.02, face, half * 2 + 0.1, 0.06, 0.22, trim, 0.45 - i * 0.08);
    for (const k of [-1, 1]) for (let q = 0; q < 2; q++) bulb(k * (half + 0.03), y + 0.18 + q * 0.26, face - 0.1, q === 0);
    if (i === 0) continue;
    const n = steps - i;
    for (let q = 0; q < n; q++) {
      const wx = (q - (n - 1) / 2) * 0.62;
      const on = (number + q + i) % 4 !== 0;
      s.box(wx, y + 0.25, face - 0.075, 0.36, 0.4, 0.03, trim, 0.35);
      s.quad([wx + 0.14, y + 0.09, face - 0.096], [wx - 0.14, y + 0.09, face - 0.096], [wx - 0.14, y + 0.41, face - 0.096], [wx + 0.14, y + 0.41, face - 0.096], on ? rgb(0xffcf7a) : rgb(0x26303a), on ? 1.5 : 0.1);
      l.strip([wx, y + 0.09, face - 0.096], [wx, y + 0.41, face - 0.096], [0, 0, -1], 0.025, trim, 0.3, 0.005);
      l.strip([wx - 0.14, y + 0.25, face - 0.096], [wx + 0.14, y + 0.25, face - 0.096], [0, 0, -1], 0.025, trim, 0.3, 0.005);
    }
  }
  star(l, 0, TOP + steps * high + 0.28, face, 0.2, rgb(0xffc45a), 1.8);
  s.quad([-w / 2 - 0.2, TOP, face], [w / 2 + 0.2, TOP, face], [w / 2 + 0.2, TOP, -HUT.half], [-w / 2 - 0.2, TOP, -HUT.half], trim, 0.5);
}

/** White pavilion: a curved tent roof with golden ribs, and an angel on top. */
function tent({ s, l, bulb }: Into, w: number, cover: Rgb, number: number): void {
  const [bx, bz0, bz1] = [w / 2 + HUT.side, EDGE.z, HUT.half + 0.2];
  const mid = (bz0 + bz1) / 2;
  const rings = [[1, 2.5], [0.62, 2.86], [0.32, 3.3], [0.13, 3.72], [0.05, 4]] as const;
  const corner = (r: number, y: number, k: number): P3 => {
    const q = 0.55; // cut corners: eight sides
    const [cx, cz] = ([[1, -q], [1, q], [q, 1], [-q, 1], [-1, q], [-1, -q], [-q, -1], [q, -1]] as const)[k % 8]!;
    return [cx * bx * r, y, mid + cz * ((bz1 - bz0) / 2) * r];
  };
  for (let i = 0; i + 1 < rings.length; i++) for (let k = 0; k < 8; k++) {
    const [a, b] = [rings[i]!, rings[i + 1]!];
    const [p, q, u, v] = [corner(a[0], a[1], k + 1), corner(a[0], a[1], k), corner(b[0], b[1], k), corner(b[0], b[1], k + 1)];
    s.quad(p, q, u, v, cover, 0.28 - i * 0.03);
    if (i === 0) s.quad(q, p, [p[0] * 0.8, 2.46, mid + (p[2] - mid) * 0.8], [q[0] * 0.8, 2.46, mid + (q[2] - mid) * 0.8], cover, 0.6);
    // ribs, and lights along them
    const [m, n] = [corner(a[0] * 1.01, a[1] + 0.03, k), corner(b[0] * 1.01, b[1] + 0.03, k)];
    const out: P3 = [m[0] / (Math.hypot(m[0], m[2] - mid) || 1), 0.8, (m[2] - mid) / (Math.hypot(m[0], m[2] - mid) || 1)];
    l.strip(m, n, out, 0.07, GOLD, 0.55);
    if (i < 3) for (const f of [0.15, 0.6]) bulb(m[0] + (n[0] - m[0]) * f, m[1] + (n[1] - m[1]) * f + 0.04, m[2] + (n[2] - m[2]) * f, f < 0.3);
    if (i === 0) {
      // a scalloped edge
      for (let c = 0; c < 4; c++) {
        const on = (f: number, y: number): P3 => [q[0] + (p[0] - q[0]) * f, y, q[2] + (p[2] - q[2]) * f];
        const [f0, f1] = [c / 4, (c + 1) / 4];
        for (const flip of [false, true]) {
          const e: [P3, P3, P3] = [on(f0, 2.52), on(f1, 2.52), on((f0 + f1) / 2, 2.3)];
          l.tri(flip ? e[1] : e[0], flip ? e[0] : e[1], e[2], c % 2 ? GOLD : cover, 0.5);
        }
      }
    }
  }
  angel(s, l, 0, 4, mid, number);
}

/** A golden angel with wings and a halo, 0.7 m tall. */
export function angel(s: Shape, l: Shape, x: number, y: number, z: number, number: number): void {
  const gold = rgb(0xe9b84a);
  s.turned(x, z, [[0.17, y], [0.13, y + 0.12], [0.075, y + 0.36], [0.05, y + 0.42]], 8, WHITE, 1);
  s.ball(x, y + 0.5, z, 0.075, rgb(0xf3cfa6), 0.9);
  for (const k of [-1, 1]) {
    const wing: [number, number][] = [[-0.14 * k, -0.08], [0.02 * k, -0.2], [0.17 * k, -0.02], [0.24 * k, 0.24], [0.08 * k, 0.17], [-0.12 * k, 0.08]];
    l.flat(x + k * 0.2, y + 0.36, z + 0.07, k > 0 ? wing : wing.reverse(), 0.02, gold, 1.3);
    l.strip([x + k * 0.06, y + 0.36, z - 0.05], [x + k * (0.12 + 0.03 * (number % 2)), y + 0.28, z - 0.2], [0, 1, 0], 0.05, WHITE, 0.9);
  }
  for (let i = 0; i < 10; i++) {
    const [a, b] = [(i / 10) * 2 * Math.PI, ((i + 1) / 10) * 2 * Math.PI];
    l.strip([x + Math.sin(a) * 0.1, y + 0.63, z + Math.cos(a) * 0.1], [x + Math.sin(b) * 0.1, y + 0.63, z + Math.cos(b) * 0.1], [0, 1, 0], 0.025, gold, 2.5);
  }
}

export function sprig(s: Shape, x: number, y: number, z: number, i: number): void {
  const t = 0.075;
  const lean = ((i * 37) % 11) / 11 - 0.5;
  s.tri([x + t, y - t, z], [x - t, y - t * (0.6 + lean), z], [x + lean * 0.1, y + t, z - 0.03], GREENERY, 0.6);
  s.tri([x - t, y + t * 0.6, z - 0.02], [x + t, y + t * (0.8 + lean), z - 0.02], [x - lean * 0.1, y - t, z - 0.05], GREENERY, 1);
}
function bow(s: Shape, x: number, y: number, z: number, colour: Rgb): void {
  for (const k of [-1, 1]) {
    s.tri([x, y, z], [x - k * 0.12, y - 0.07 * k, z], [x - k * 0.12, y + 0.07 * k, z], colour, 0.6);
    s.tri([x + 0.02 * k, y, z], [x + 0.02 * k + 0.03, y - 0.2, z], [x + 0.02 * k - 0.03, y - 0.2, z], colour, 0.5);
  }
}

/** A flat five-pointed star seen from both sides. */
export function star(s: Shape, x: number, y: number, z: number, r: number, colour: Rgb, glow: number): void {
  const at = (k: number): P3 => {
    const t = (k / 10) * 2 * Math.PI;
    const q = k % 2 ? r * 0.42 : r;
    return [x + Math.sin(t) * q, y + Math.cos(t) * q, z];
  };
  for (let k = 0; k < 10; k++) {
    s.tri([x, y, z + r * 0.18], at(k + 1), at(k), colour, glow);
    s.tri([x, y, z - r * 0.18], at(k), at(k + 1), colour, glow);
  }
}

/** Goods in rows that rise towards the back, and what hangs over them. */
function counter({ l, steam }: Into, goods: Goods, w: number, number: number): void {
  let seed = number * 97 + 11;
  const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const pick = (list: readonly number[]): Rgb => rgb(list[Math.floor(rnd() * list.length)]!);
  const half = w / 2 - 0.25;
  const row = (r: number, step: number, put: (x: number, y: number, z: number, i: number) => void): void => {
    const n = Math.floor((2 * half) / step);
    for (let i = 0; i <= n; i++) put(-half + (i * 2 * half) / n, 1.05 + r * 0.1, -1.42 + r * 0.2, i);
  };
  const pot = (x: number, r: number, colour: Rgb): void => {
    l.turned(x, -1.12, [[r, 1.05], [r * 1.06, 1.05 + r * 1.2], [r * 0.92, 1.05 + r * 1.2], [0, 1.05 + r]], 12, colour, 0.5);
    steam(x, 1.1 + r * 1.2, -1.15, 1);
  };
  const steel = rgb(0xb9b6ae);
  if (goods === 'drink') {
    pot(-half * 0.6, 0.23, rgb(0xb0672f));
    pot(half * 0.65, 0.2, steel);
    const cup = pick([0xb3261f, 0x23508a, 0x2f6b45]);
    row(0, 0.13, (x, y, z, i) => (i * 7 + number) % 5 < 3 && l.turned(x, z + 0.05, [[0.036, y], [0.042, y + 0.1], [0.036, y + 0.08], [0, y + 0.08]], 7, i % 6 ? cup : WHITE, 0.6));
    // their handles
    row(0, 0.13, (x, y, z, i) => (i * 7 + number) % 5 < 3 && l.box(x + 0.052, y + 0.05, z + 0.05, 0.022, 0.055, 0.012, i % 6 ? cup : WHITE, 0.5));
  } else if (goods === 'food') {
    // a round griddle with what fries on it
    pot(-half * 0.65, 0.2, steel);
    l.turned(half * 0.3, -1.16, [[0.42, 1.05], [0.44, 1.12], [0.4, 1.12], [0.38, 1.09], [0, 1.09]], 18, rgb(0x23211f), 0.35);
    for (let i = 0; i < 16; i++) {
      const [t, r] = [i * 2.4, 0.08 + 0.27 * Math.sqrt(i / 16)];
      l.box(half * 0.3 + Math.sin(t) * r, 1.115, -1.16 + Math.cos(t) * r, 0.15, 0.035, 0.05, pick([0xb5692a, 0x8f3f1c, 0xc98a35]), 0.6);
    }
    steam(half * 0.3, 1.15, -1.16, 1.4);
    row(0, 0.22, (x, y, z, i) => i % 3 !== 1 && l.box(x, y + 0.03, z - 0.02, 0.15, 0.05, 0.1, pick([0xc98a35, 0xeee6d6, 0xd8a860]), 0.6));
  } else if (goods === 'nuts') {
    l.turned(-half * 0.45, -1.12, [[0.3, 1.05], [0.36, 1.2], [0.3, 1.18], [0, 1.16]], 16, rgb(0xb0672f), 0.6);
    for (let i = 0; i < 26; i++) l.drop(-half * 0.45 + Math.sin(i * 2.4) * 0.05 * Math.sqrt(i), 1.18, -1.12 + Math.cos(i * 2.4) * 0.05 * Math.sqrt(i), 0.032, rgb(0x6d3414), 0.5);
    steam(-half * 0.45, 1.2, -1.12, 0.8);
    for (let r = 0; r < 2; r++) row(r, 0.16, (x, y, z, i) => x > -half * 0.05 && l.turned(x, z, [[0.012, y], [0.055, y + 0.17], [0, y + 0.18]], 6, (i + r) % 2 ? RED : WHITE, 0.6));
  } else if (goods === 'sweet') {
    for (let r = 0; r < 3; r++) row(r, 0.17, (x, y, z, i) => l.box(x, y + 0.045, z, 0.13, 0.09, 0.13, pick([0x6b3516, 0xe9d9b8, 0x9c2f28, 0x7d4320, 0xd9a531]), 0.55 + 0.05 * (i % 2)));
  } else if (goods === 'honey' || goods === 'candles' || goods === 'pots') {
    const colours = { honey: [0xd98a1a, 0xb8620f, 0xe8b040], candles: [0xe8d9a8, 0xb8322a, 0xd9a531, 0xefe9dc, 0x3f6b45], pots: [0x7f8fa3, 0xb06a3c, 0xd8cdb4, 0x4f6b72, 0x8a4a2c] }[goods];
    for (let r = 0; r < 3; r++) row(r, goods === 'pots' ? 0.24 : 0.14, (x, y, z, i) => {
      const high = goods === 'honey' ? 0.11 : 0.08 + rnd() * 0.14;
      const wide = goods === 'pots' ? 0.07 + rnd() * 0.03 : goods === 'honey' ? 0.045 : 0.03;
      l.turned(x, z, goods === 'pots' ? [[wide * 0.6, y], [wide, y + high * 0.5], [wide * 0.55, y + high], [0, y + high * 0.9]] : [[wide, y], [wide, y + high], [0, y + high]], goods === 'pots' ? 9 : 7, pick(colours), 0.6);
      if (goods === 'candles' && (i + r) % 3 === 0) l.drop(x, y + high + 0.03, z, 0.018, WARM, 5);
    });
  } else if (goods === 'balls') {
    for (let r = 0; r < 3; r++) row(r, 0.13, (x, y, z) => l.ball(x, y + 0.05, z, 0.045 + rnd() * 0.02, pick([0xc02a22, 0xd9a531, 0xc9ced6, 0x2f6b45, 0x2b4f8c, 0xb0407a]), 0.85));
  } else if (goods === 'toys') {
    const wood = [0xe0c090, 0xc79a5c, 0xb77a3a];
    const bright = [0xc02a22, 0xd9a531, 0x2f6b45, 0x2b4f8c];
    for (let r = 0; r < 3; r++) row(r, 0.2, (x, y, z, i) => {
      const what = (i + r * 2 + number) % 4;
      if (what === 0) {
        // a nutcracker
        l.box(x, y + 0.05, z, 0.06, 0.1, 0.05, WHITE, 0.6);
        l.box(x, y + 0.14, z, 0.08, 0.09, 0.06, pick(bright), 0.65);
        l.ball(x, y + 0.215, z, 0.032, rgb(0xeec9a0), 0.7);
        l.turned(x, z, [[0.034, y + 0.235], [0.03, y + 0.29], [0, y + 0.29]], 7, rgb(0x1c1a1a), 0.5);
      } else if (what === 1) {
        // a cart on wheels
        l.box(x, y + 0.07, z, 0.15, 0.06, 0.08, pick(bright), 0.65);
        l.box(x + 0.04, y + 0.125, z, 0.05, 0.05, 0.07, pick(wood), 0.65);
        for (const k of [-0.05, 0.05]) l.ball(x + k, y + 0.026, z - 0.045, 0.026, rgb(0x5a3218), 0.5);
      } else if (what === 2) {
        // a turned tree of three cones
        for (let k = 0; k < 3; k++) l.turned(x, z, [[0.075 - k * 0.018, y + 0.03 + k * 0.06], [0.01, y + 0.12 + k * 0.06]], 9, k % 2 ? rgb(0x2f6b45) : pick(wood), 0.65);
      } else {
        // a little horse
        const c = pick(wood);
        l.box(x, y + 0.1, z, 0.12, 0.05, 0.04, c, 0.65);
        l.box(x - 0.055, y + 0.155, z, 0.035, 0.085, 0.035, c, 0.65);
        l.box(x - 0.08, y + 0.18, z, 0.05, 0.03, 0.032, c, 0.65);
        for (const k of [-0.045, 0.045]) l.box(x + k, y + 0.04, z, 0.018, 0.08, 0.035, c, 0.55);
      }
    });
  } else {
    // folded wool, a stack each
    for (let r = 0; r < 3; r++) row(r, 0.21, (x, y, z, i) => {
      const wool = [0x8e2a26, 0xcfc4ae, 0x2f456a, 0x3d5a40, 0xa87a34, 0x5a3a22, 0x6e6a62];
      if (l.fine && goods === 'knit') {
        if ((i + r) % 3 === 2) capOn(l, x, y, z, pick(wool));
        else for (let k = 0; k < 2 + (i % 3); k++) folded(l, x + (rnd() - 0.5) * 0.008, y + k * 0.036, z - 0.065, 0.165 - (k % 2) * 0.008, 0.035, pick(wool), rnd() < 0.4);
        return;
      }
      for (let k = 0; k < 2 + (i % 3); k++) l.box(x, y + 0.02 + k * 0.036, z, 0.16 - (k % 2) * 0.012, 0.032, 0.13, pick(goods === 'knit' ? wool : [0xffffff]), 0.55);
    });
  }
  // hanging from the front beam
  const n = Math.floor((2 * half) / 0.26);
  for (let i = 0; i <= n; i++) {
    const [x, y] = [-half + (i * 2 * half) / n, 2.06 - (i % 2) * 0.1];
    if (goods === 'sweet') {
      const r = 0.1;
      l.flat(x, y - 0.1, -1.3, ([[0, r * 0.55], [r * 0.5, r], [r, r * 0.5], [r * 0.8, -r * 0.2], [0, -r], [-r * 0.8, -r * 0.2], [-r, r * 0.5], [-r * 0.5, r]] as const).slice().reverse(), 0.015, rgb(i % 3 ? 0x6b3516 : 0x9c2f28), 0.7);
    } else if (goods === 'balls') l.ball(x, y - 0.08, -1.3, 0.055, pick([0xc02a22, 0xd9a531, 0xc9ced6, 0x2b4f8c]), 0.9);
    else if (goods === 'knit' && l.fine) scarfHung(l, x, y, -1.3, 0.38 + 0.08 * (i % 3), pick([0x8e2a26, 0xcfc4ae, 0x2f456a, 0x3d5a40, 0xa87a34, 0x6a2f44]));
    else if (goods === 'knit') l.box(x, y - 0.2, -1.3, 0.1, 0.38 + 0.08 * (i % 3), 0.025, pick([0x8e2a26, 0xcfc4ae, 0x2f456a, 0x3d5a40, 0xa87a34, 0x6a2f44]), 0.55);
    else if (goods === 'toys' && i % 2) star(l, x, y - 0.06, -1.3, 0.09, rgb(0xe0c090), 0.9);
  }
}
