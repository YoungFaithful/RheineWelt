// Builds what a brewery, a serving window and a lane get on top of the houses that stand. Lengths in metres.
// In a front's own frame x runs along the wall, y up, z out of the wall towards the street.
import * as THREE from 'three';
import type { GroundAt } from '../../../core/types';
import { rgb, Shape, type Rgb } from '../../../world/market/shape';
import { PICTURE } from './look';
import { alongLine, BARREL, BENCH, frameOf, PLACES, TABLE, tableId, type Brewery, type Frame, type Hatch, type Lane } from './plan';

const WARM: Rgb = [1, 0.84, 0.58];
const IRON = rgb(0x1f2021);
const OAK = rgb(0xb98a52);
const DARK_OAK = rgb(0x6d4526);
const HOOP = rgb(0x4a4c4e);
const BEER = rgb(0x5a1f0c);
const FOAM = rgb(0xf4ead2);
const GLASS = rgb(0xcfd6d2);
const hex = (s: string): Rgb => rgb(parseInt(s.slice(1), 16));

export interface Built {
  body: THREE.BufferGeometry;
  /** Lamps with a halo at night: x, y, z in turn. */
  halos: number[];
  /** Warm light on the ground: x, z in the world, radius. */
  pools: { x: number; z: number; r: number }[];
  /** Points of the body that belong to each table that can fall. */
  tables: { id: string; from: number; count: number; foot: THREE.Matrix4 }[];
}
export interface Origin {
  x: number;
  y: number;
  z: number;
}

class Site {
  readonly s = new Shape(PICTURE.white);
  readonly halos: number[] = [];
  readonly pools: Built['pools'] = [];
  readonly tables: Built['tables'] = [];
  private v = new THREE.Vector3();
  constructor(readonly origin: Origin, readonly standAt: GroundAt) {}

  ground(x: number, z: number): number {
    return (this.standAt(x, z) ?? this.origin.y) - this.origin.y;
  }
  /** The front's own frame from now on; y counts from the ground at `along`, `out`. */
  stand(f: Frame, along: number, out: number, turn = 0): void {
    const p = f.at(along, out);
    const [c, k] = [Math.cos(turn), Math.sin(turn)];
    const [ax, az] = [f.dx * c - f.nx * k, f.dz * c - f.nz * k];
    this.s.at.set(ax, 0, -az, p.x - this.origin.x, 0, 1, 0, this.ground(p.x, p.z), az, 0, ax, p.z - this.origin.z, 0, 0, 0, 1);
  }
  lamp(x: number, y: number, z: number, r: number, glow: number, halo = true): void {
    this.s.drop(x, y, z, r, WARM, glow);
    if (!halo) return;
    this.v.set(x, y, z).applyMatrix4(this.s.at);
    this.halos.push(this.v.x, this.v.y, this.v.z);
  }
  done(): Built {
    return { body: this.s.geometry(), halos: this.halos, pools: this.pools, tables: this.tables };
  }
}

type P3 = readonly [number, number, number];
/** A flat bar from `a` to `b` that is seen from the side `n`; `off` = metres it lies in front of the line. */
function strip(s: Shape, a: P3, b: P3, n: P3, wide: number, colour: Rgb, glow = 0, off = 0): void {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as const;
  const up = [n[1] * d[2] - n[2] * d[1], n[2] * d[0] - n[0] * d[2], n[0] * d[1] - n[1] * d[0]] as const;
  const k = wide / 2 / (Math.hypot(...up) || 1);
  const at = (p: P3, side: number): [number, number, number] => [p[0] + up[0] * k * side + n[0] * off, p[1] + up[1] * k * side + n[1] * off, p[2] + up[2] * k * side + n[2] * off];
  s.quad(at(a, -1), at(b, -1), at(b, 1), at(a, 1), colour, glow);
}

/** A glass of dark beer with foam; `full` 0 = empty. */
function glass(s: Shape, x: number, y: number, z: number, full = 1): void {
  const h = 0.13;
  if (full > 0) {
    s.turned(x, z, [[0, y], [0.028, y], [0.03, y + h * 0.78 * full]], 8, BEER, 0.12);
    s.turned(x, z, [[0.03, y + h * 0.78 * full], [0.031, y + h * full], [0, y + h * full]], 8, FOAM, 0.1);
  } else s.turned(x, z, [[0, y], [0.029, y], [0.031, y + h]], 8, GLASS);
}
function mat(s: Shape, x: number, y: number, z: number): void {
  s.quad([x - 0.05, y, z + 0.05], [x + 0.05, y, z + 0.05], [x + 0.05, y, z - 0.05], [x - 0.05, y, z - 0.05], [1, 1, 1], 0, PICTURE.mat);
}

/** A tall trestle table of pale wood: crossed legs at both ends, a rail between them. */
function trestle(s: Shape, seed: number): void {
  const [w, d, h] = [0.95, 0.5, TABLE.height];
  s.box(0, h, 0, w, 0.045, d, OAK, 0, PICTURE.boards);
  for (const x of [-w / 2 + 0.1, w / 2 - 0.1]) {
    strip(s, [x, 0, -d / 2], [x, h, d / 2], [1, 0, 0], 0.07, OAK);
    strip(s, [x, 0, -d / 2], [x, h, d / 2], [-1, 0, 0], 0.07, OAK);
    strip(s, [x, 0, d / 2], [x, h, -d / 2], [1, 0, 0], 0.07, OAK, 0, 0.03);
    strip(s, [x, 0, d / 2], [x, h, -d / 2], [-1, 0, 0], 0.07, OAK, 0, 0.03);
  }
  s.box(0, h * 0.5, 0, w - 0.2, 0.06, 0.04, OAK, 0, PICTURE.boards);
  const n = 3 + (seed % 3);
  for (let i = 0; i < n; i++) {
    const [x, z] = [-0.36 + (0.72 * i) / (n - 1), ((i * 37 + seed * 13) % 10) / 26 - 0.18];
    mat(s, x, h + 0.024, z);
    glass(s, x, h + 0.026, z, [1, 0.6, 0, 0.85, 0.3][(i + seed) % 5]!);
  }
  // a small lantern in the middle
  s.box(0.02, h + 0.09, 0.02, 0.07, 0.12, 0.07, WARM, 2.6);
}

function bench(s: Shape): void {
  const l = BENCH.half * 2;
  s.box(0, BENCH.height, 0, l, 0.04, 0.5, OAK, 0, PICTURE.boards);
  for (const z of [-0.52, 0.52]) s.box(0, 0.45, z, l, 0.04, 0.25, OAK, 0, PICTURE.boards);
  for (const x of [-l / 2 + 0.25, l / 2 - 0.25]) {
    s.box(x, BENCH.height / 2, 0, 0.04, BENCH.height, 0.4, IRON);
    for (const z of [-0.52, 0.52]) s.box(x, 0.22, z, 0.04, 0.44, 0.2, IRON);
  }
  for (let i = 0; i < 6; i++) mat(s, -0.85 + i * 0.34, BENCH.height + 0.022, i % 2 ? 0.13 : -0.13), glass(s, -0.85 + i * 0.34, BENCH.height + 0.024, i % 2 ? 0.13 : -0.13, [1, 0.7, 0.3, 1, 0, 0.8][i]!);
}

function barrel(s: Shape): void {
  const { radius: r, height: h } = BARREL;
  const rings = [[r * 0.8, 0], [r * 0.94, h * 0.2], [r, h * 0.5], [r * 0.94, h * 0.8], [r * 0.8, h]] as const;
  for (let k = 0; k < 14; k++) {
    const [a, b] = [(k / 14) * 2 * Math.PI, ((k + 1) / 14) * 2 * Math.PI];
    const shade = 0.82 + 0.18 * ((k * 7) % 3) / 2;
    const c: Rgb = [DARK_OAK[0] * 1.5 * shade, DARK_OAK[1] * 1.5 * shade, DARK_OAK[2] * 1.5 * shade];
    for (let i = 0; i + 1 < rings.length; i++) {
      const [[r0, y0], [r1, y1]] = [rings[i]!, rings[i + 1]!];
      s.quad([Math.sin(a) * r0, y0, Math.cos(a) * r0], [Math.sin(b) * r0, y0, Math.cos(b) * r0], [Math.sin(b) * r1, y1, Math.cos(b) * r1], [Math.sin(a) * r1, y1, Math.cos(a) * r1], c);
    }
  }
  for (const y of [0.07, 0.24, h - 0.3, h - 0.1]) {
    const at = r * (1 - 0.2 * Math.abs((y / h) * 2 - 1) ** 2) + 0.008;
    s.turned(0, 0, [[at, y], [at, y + 0.04]], 14, HOOP);
  }
  s.turned(0, 0, [[r * 0.78, h - 0.02], [0, h - 0.02]], 14, OAK);
  glass(s, 0.08, h - 0.015, 0.06, 0.5);
  glass(s, -0.1, h - 0.015, -0.04, 0);
}

/** Iron arm, glass box with a flame in it, on the wall. */
function lantern(site: Site, x: number, y: number, out = 0): void {
  const { s } = site;
  const was = s.at.clone();
  s.at.multiply(new THREE.Matrix4().makeTranslation(0, 0, out));
  s.box(x, y + 0.24, 0.16, 0.025, 0.025, 0.3, IRON);
  s.box(x, y + 0.12, 0.04, 0.05, 0.3, 0.03, IRON);
  s.turned(x, 0.3, [[0.045, y - 0.16], [0.095, y + 0.1]], 6, WARM, 3.2);
  s.turned(x, 0.3, [[0.12, y + 0.1], [0.05, y + 0.2], [0, y + 0.25]], 6, IRON);
  s.turned(x, 0.3, [[0, y - 0.2], [0.05, y - 0.16]], 6, IRON);
  site.lamp(x, y, 0.42, 0.012, 5);
  s.at.copy(was);
}

/** The chalk board that stands before the door, two leaves. */
function chalkBoard(s: Shape, picture: number): void {
  const [w, h, lean] = [0.29, 1.02, 0.17];
  s.quad([-w, 0, lean], [w, 0, lean], [w, h, 0.02], [-w, h, 0.02], [1, 1, 1], 0.18, PICTURE.chalk(picture));
  s.quad([w, 0, -lean], [-w, 0, -lean], [-w, h, -0.02], [w, h, -0.02], [1, 1, 1], 0.05, PICTURE.chalk(picture));
}

/** A steel keg; `y` = what it stands on. */
function keg(s: Shape, x: number, y: number, z: number): void {
  const steel = rgb(0x9da3a6);
  s.turned(x, z, [[0.17, y], [0.17, y + 0.06], [0.19, y + 0.09], [0.19, y + 0.26], [0.2, y + 0.28], [0.19, y + 0.3], [0.19, y + 0.47], [0.17, y + 0.5], [0.17, y + 0.56], [0.13, y + 0.56], [0.13, y + 0.52], [0, y + 0.52]], 14, steel);
}
/** What stands and lies about on a full evening: kegs and crates at the end of the wall, the lit card beside the door, mats and napkins on the paving. */
function clutter(site: Site, f: Frame, door: number, card: number): void {
  const { s } = site;
  const L = f.length;
  const wall = s.at.clone();
  keg(s, 0.36, 0, 0.55);
  keg(s, 0.8, 0, 0.53);
  keg(s, 0.58, 0.56, 0.54);
  for (let i = 0; i < 3; i++) {
    const y = i * 0.27;
    s.box(1.35 + (i % 2) * 0.03, y + 0.135, 0.52, 0.4, 0.25, 0.3, i === 1 ? rgb(0x7a2a1c) : rgb(0x8a5a2a), 0, PICTURE.boards);
    if (i === 2) for (let k = 0; k < 12; k++) s.turned(1.2 + (k % 4) * 0.1, 0.43 + Math.floor(k / 4) * 0.09, [[0.03, y + 0.2], [0.03, y + 0.29], [0.012, y + 0.34], [0, y + 0.35]], 6, rgb(0x2a160a));
  }
  // the card in a lit case, and an ashtray on a post
  const x = door + 0.98;
  s.box(x, 1.62, PROUD + 0.07, 0.34, 0.5, 0.06, IRON);
  s.quad([x - 0.14, 1.4, PROUD + 0.105], [x + 0.14, 1.4, PROUD + 0.105], [x + 0.14, 1.84, PROUD + 0.105], [x - 0.14, 1.84, PROUD + 0.105], [1, 1, 1], 1.2, PICTURE.chalk(card));
  s.turned(x + 0.45, PROUD + 0.25, [[0.13, 0], [0.13, 0.03], [0.02, 0.04], [0.02, 0.8], [0.09, 0.82], [0.1, 0.92], [0, 0.9]], 10, IRON);
  const paper = rgb(0xd9d4c6);
  for (let i = 0; i < L * 2.2; i++) {
    const [u, o] = [((i * 0.618 + 0.13) % 1) * L, 1.1 + ((i * 0.377 + 0.4) % 1) * 5.4];
    site.stand(f, u, o, i * 1.7);
    if (i % 3) mat(s, 0, 0.055, 0); // over the patches of light, which lie at 0.045
    else s.quad([-0.07, 0.053, 0.05], [0.06, 0.057, 0.07], [0.07, 0.063, -0.05], [-0.05, 0.053, -0.06], paper);
  }
  s.at.copy(wall);
}

/** Metres the ground floor stands before the wall of the world: over the shop windows that are there. */
const PROUD = 0.3;
/** The pub's own ground floor: panelled wall, windows with a lit room behind round panes, sills full of glasses, the door. */
function groundFloor(site: Site, L: number, look: { wall: string; frame: string; door: number; high: number }, salt: number): void {
  const { s } = site;
  const [wall, frame] = [hex(look.wall), hex(look.frame)];
  const top = look.high - 0.05;
  const [low, high] = [0.95, 2.72];
  /** A stretch of wall between heights, its boards about 13 cm wide. */
  const panel = (x0: number, x1: number, y0: number, y1: number): void => {
    const n = Math.max(1, Math.round((x1 - x0) / 2.1));
    for (let i = 0; i < n; i++) s.quad([x0 + ((x1 - x0) * i) / n, y0, PROUD], [x0 + ((x1 - x0) * (i + 1)) / n, y0, PROUD], [x0 + ((x1 - x0) * (i + 1)) / n, y1, PROUD], [x0 + ((x1 - x0) * i) / n, y1, PROUD], wall, 0.03, PICTURE.panel);
  };
  // the ends, so that it does not float
  s.quad([0, 0, 0], [0, 0, PROUD], [0, top, PROUD], [0, top, 0], wall);
  s.quad([L, 0, PROUD], [L, 0, 0], [L, top, 0], [L, top, PROUD], wall);
  panel(0, L, high, top);
  const half = 0.72;
  s.quad([look.door - half, 0, PROUD - 0.02], [look.door + half, 0, PROUD - 0.02], [look.door + half, high, PROUD - 0.02], [look.door - half, high, PROUD - 0.02], [1, 1, 1], 1.1, PICTURE.door);
  for (const k of [-1, 1]) s.box(look.door + k * (half + 0.05), high / 2, PROUD + 0.03, 0.12, high, 0.1, frame);
  let nth = salt;
  for (const [from, to] of [[0, look.door - half - 0.1], [look.door + half + 0.1, L]] as const) {
    if (to - from < 0.3) continue;
    const n = Math.floor((to - from + 0.35) / 1.95);
    if (!n) {
      panel(from, to, 0, high);
      continue;
    }
    panel(from, to, 0, low);
    const bay = (to - from) / n;
    const w = Math.min(1.55, bay - 0.3);
    for (let i = 0; i < n; i++, nth++) {
      const x = from + bay * (i + 0.5);
      s.quad([x - w / 2, low, PROUD - 0.03], [x + w / 2, low, PROUD - 0.03], [x + w / 2, high, PROUD - 0.03], [x - w / 2, high, PROUD - 0.03], [1, 1, 1], 1.5, PICTURE.window(nth));
      for (const k of [-1, 1]) {
        s.box(x + k * (w / 2 + 0.035), (low + high) / 2, PROUD + 0.01, 0.09, high - low, 0.08, frame);
        s.box(x + (k * (w / 2 + bay / 2)) / 2 + k * 0.035, (low + high) / 2, PROUD - 0.02, (bay - w) / 2 - 0.02, high - low, 0.04, wall, 0.03);
      }
      s.box(x, high, PROUD + 0.01, w + 0.16, 0.09, 0.08, frame);
      s.box(x, low - 0.02, PROUD + 0.11, w + 0.2, 0.05, 0.27, frame, 0.05);
      for (let k = 0; k < 4; k++) if ((k + nth) % 4) glass(s, x - w / 2 + 0.2 + k * 0.36, low + 0.005, PROUD + 0.13, [1, 0.35, 0, 0.7][(k * 3 + nth) % 4]!);
    }
  }
}

export function buildBrewery(b: Brewery, index: number, origin: Origin, standAt: GroundAt): Built {
  const site = new Site(origin, standAt);
  const { s } = site;
  const f = frameOf(b.front);
  const { look } = b;
  const L = f.length;
  const cloth = hex(look.awning);
  const pale: Rgb = [Math.min(1, cloth[0] * 1.25 + 0.02), Math.min(1, cloth[1] * 1.25 + 0.02), Math.min(1, cloth[2] * 1.25 + 0.02)];
  site.stand(f, 0, 0.3);
  s.at.elements[12] -= f.nx * 0.3;
  s.at.elements[14] -= f.nz * 0.3; // the wall stands at z = 0, the height is that of the pavement before it

  groundFloor(site, L, look, b.id.length);
  // the board with the name, lit from below by the lamps under it
  const wide = Math.min(L - 0.6, 6.6);
  const mid = look.name ?? L / 2;
  const tall = (wide * 96) / 640;
  s.box(L / 2, look.sign, -0.05, L - 0.12, tall + 0.1, 0.28, hex(look.board), 0.5);
  s.quad([mid - wide / 2, look.sign - tall / 2, 0.1], [mid + wide / 2, look.sign - tall / 2, 0.1], [mid + wide / 2, look.sign + tall / 2, 0.1], [mid - wide / 2, look.sign + tall / 2, 0.1], [1, 1, 1], 0.5, PICTURE.sign(index));
  // a long house has the name twice
  const twice = L > 20 ? mid + 12.6 : null;
  if (twice) s.quad([twice - wide / 2, look.sign - tall / 2, 0.1], [twice + wide / 2, look.sign - tall / 2, 0.1], [twice + wide / 2, look.sign + tall / 2, 0.1], [twice - wide / 2, look.sign + tall / 2, 0.1], [1, 1, 1], 0.5, PICTURE.sign(index));
  s.box(L / 2, look.sign + tall / 2 + 0.09, 0.05, L - 0.04, 0.07, 0.24, hex(look.letters));

  // the awning in strips, its scalloped edge, two arms; warm from below by the lamps on the wall
  const fall = 0.62;
  const n = Math.max(4, Math.round(L / 0.62));
  const [hi, lo] = [look.high, look.high - fall];
  for (let i = 0; i < n; i++) {
    const [x0, x1] = [0.06 + ((L - 0.12) * i) / n, 0.06 + ((L - 0.12) * (i + 1)) / n];
    const c = i % 2 ? pale : cloth;
    s.quad([x0, lo, look.reach], [x1, lo, look.reach], [x1, hi, 0.08], [x0, hi, 0.08], c);
    s.quad([x1, lo - 0.01, look.reach], [x0, lo - 0.01, look.reach], [x0, hi - 0.01, 0.08], [x1, hi - 0.01, 0.08], c, [0.25, 0.25, 1.1, 1.1]);
    const xm = (x0 + x1) / 2;
    s.quad([x0, lo - 0.17, look.reach], [x1, lo - 0.17, look.reach], [x1, lo, look.reach], [x0, lo, look.reach], c);
    s.tri([x0, lo - 0.17, look.reach], [xm, lo - 0.25, look.reach], [x1, lo - 0.17, look.reach], c);
    s.quad([x1, lo - 0.17, look.reach - 0.005], [x0, lo - 0.17, look.reach - 0.005], [x0, lo, look.reach - 0.005], [x1, lo, look.reach - 0.005], c, 0.4);
  }
  for (const x of [0.3, L - 0.3]) strip(s, [x, hi - 0.85, 0.05], [x, lo - 0.02, look.reach - 0.05], [1, 0, 0], 0.03, IRON), strip(s, [x, hi - 0.85, 0.05], [x, lo - 0.02, look.reach - 0.05], [-1, 0, 0], 0.03, IRON);
  // small bulbs along the edge
  for (let x = 0.4; x < L - 0.2; x += 0.55) site.lamp(x, lo - 0.3, look.reach - 0.02, 0.028, 5, false);

  for (let i = 0; i < look.lanterns; i++) {
    const x = (L * (i + 0.5)) / look.lanterns;
    lantern(site, x, 2.15, PROUD);
    site.pools.push({ ...f.at(x, 1.9), r: 4.2 });
  }
  // boxes of geraniums on the ledge over the board
  for (let x = 0.7; x < L - 1; x += 1.9) {
    const y = look.sign + tall / 2 + 0.22;
    s.box(x + 0.6, y, 0.2, 1.25, 0.2, 0.24, rgb(0x4a2f1c));
    for (let k = 0; k < 11; k++) {
      const [q, r] = [x + 0.08 + k * 0.105, 0.07 + ((k * 5) % 4) * 0.012];
      s.ball(q, y + 0.14 + ((k * 7) % 5) * 0.02, 0.2 + ((k * 3) % 4) * 0.05, r, k % 2 ? rgb(0xb3202a) : k % 4 ? rgb(0x2c5a26) : rgb(0xd8486a), 0.05);
    }
  }
  // a hanging sign across the pavement: iron arm, plain oval board, no emblem
  s.box(L - 0.5, look.sign + 0.95, 0.55, 0.04, 0.04, 1.1, IRON);
  strip(s, [L - 0.5, look.sign + 0.4, 0.05], [L - 0.5, look.sign + 0.93, 0.7], [1, 0, 0], 0.03, IRON);
  const [z0, z1, y0, y1] = [0.12, 1.42, look.sign + 0.5, look.sign + 0.82];
  s.quad([L - 0.47, y0, z1], [L - 0.47, y0, z0], [L - 0.47, y1, z0], [L - 0.47, y1, z1], [1, 1, 1], 0.7, PICTURE.sign(index));
  s.quad([L - 0.53, y0, z0], [L - 0.53, y0, z1], [L - 0.53, y1, z1], [L - 0.53, y1, z0], [1, 1, 1], 0.7, PICTURE.sign(index));

  clutter(site, f, look.door, index);
  for (const [u, o] of b.barrels) site.stand(f, u, o), barrel(s);
  for (const [u, o] of b.benches) site.stand(f, u, o), bench(s);
  site.stand(f, ...b.board, 0.12);
  chalkBoard(s, index);
  b.tables.forEach(([u, o], i) => {
    site.stand(f, u, o);
    const from = s.points;
    trestle(s, i + index * 3);
    if (i) site.tables.push({ id: tableId(b, i), from, count: s.points - from, foot: s.at.clone() });
    site.halos.push(s.at.elements[12]!, s.at.elements[13]! + TABLE.height + 0.12, s.at.elements[14]!);
  });
  return site.done();
}

/** A small window that opens on the lane: dark frame with yellow panes, a shelf of bottles behind, a counter, the name over it. */
export function buildHatch(h: Hatch, index: number, origin: Origin, standAt: GroundAt): Built {
  const site = new Site(origin, standAt);
  const { s } = site;
  const f = frameOf(h.front);
  site.stand(f, h.at, 0.3);
  s.at.elements[12] -= f.nx * 0.3;
  s.at.elements[14] -= f.nz * 0.3;
  const frame = rgb(0x17110e);
  s.box(0, 1.5, 0.05, 3.1, 2.1, 0.1, frame);
  const panes = [rgb(0xd9a640), rgb(0xb67a22), rgb(0xe5c67a), rgb(0xc98f2e)];
  for (let i = 0; i < 6; i++) for (let k = 0; k < 4; k++) {
    const [x, y] = [-1.3 + i * 0.52, 0.72 + k * 0.46];
    if ((i === 2 || i === 3) && (k === 1 || k === 2)) continue; // the open window
    s.quad([x - 0.22, y - 0.19, 0.105], [x + 0.22, y - 0.19, 0.105], [x + 0.22, y + 0.19, 0.105], [x - 0.22, y + 0.19, 0.105], panes[(i * 3 + k * 5 + index) % 4]!, 0.95);
  }
  // inside: a warm shelf with bottles
  s.quad([-0.5, 0.98, 0.106], [0.5, 0.98, 0.106], [0.5, 1.86, 0.106], [-0.5, 1.86, 0.106], rgb(0x8a5a2a), 1.1);
  for (const y of [1.0, 1.44]) for (let i = 0; i < 9; i++) {
    const x = -0.43 + i * 0.107;
    s.turned(x, 0.14, [[0.03, y], [0.03, y + 0.2], [0.011, y + 0.27], [0.011, y + 0.33]], 6, index ? rgb(i % 3 ? 0x7d1420 : 0xd8cfc0) : rgb(i % 3 ? 0x1c2a18 : 0x7a2015), 0.3);
  }
  s.box(0, 0.95, 0.24, 1.2, 0.05, 0.34, rgb(0x4b2c18), 0.1, PICTURE.boards);
  for (const x of [-0.3, -0.12, 0.2]) s.turned(x, 0.28, [[0.012, 0.975], [0.02, 1.04]], 6, index ? rgb(0x8f1622) : rgb(0x3a150a), 0.4);
  s.quad([-1.45, 2.62, 0.12], [1.45, 2.62, 0.12], [1.45, 3.03, 0.12], [-1.45, 3.03, 0.12], [1, 1, 1], 1.7, PICTURE.hatch(index));
  s.box(0, 2.82, 0.055, 3.0, 0.5, 0.11, frame);
  s.quad([-0.62, 0.42, 0.112], [0.62, 0.42, 0.112], [0.62, 0.65, 0.112], [-0.62, 0.65, 0.112], [1, 1, 1], 0.9, PICTURE.drink(index));
  for (const x of [-1.25, 1.25]) lantern(site, x, 2.35);
  site.pools.push({ ...f.at(h.at, 1.0), r: 2.8 });
  return site.done();
}

/** Tables of a small pub: metres along its front, metres before it. */
export const SMALL: readonly (readonly [number, number])[] = [[1.0, 1.35], [3.5, 1.45]];
export const SMALL_WIDE = 4.4;
const SMALL_LOOKS = [{ wall: '#4a2a1a', frame: '#24130a' }, { wall: '#1f3329', frame: '#142019' }, { wall: '#5a1f1c', frame: '#2c100d' }, { wall: '#2b2f3a', frame: '#d8d2c4' }];
/** A small pub in a lane: a lit word over the door, two lanterns, two tables, a chalk board. `front` = where its wall was found. */
export function buildSmall(front: readonly [number, number, number, number], word: number, origin: Origin, standAt: GroundAt): Built {
  const site = new Site(origin, standAt);
  const { s } = site;
  const f = frameOf(front);
  const L = f.length;
  site.stand(f, 0, 0.3);
  s.at.elements[12] -= f.nx * 0.3;
  s.at.elements[14] -= f.nz * 0.3;
  const colours = SMALL_LOOKS[word % SMALL_LOOKS.length]!;
  groundFloor(site, L, { ...colours, door: word % 2 ? 0.85 : L - 0.85, high: 2.8 }, word);
  const [y, w, t, z] = [3.06, 2.6, 0.57, PROUD + 0.06];
  s.box(L / 2, y, z / 2, L - 0.06, t + 0.08, z, [0.012, 0.011, 0.012]);
  s.quad([L / 2 - w / 2, y - t / 2, z + 0.01], [L / 2 + w / 2, y - t / 2, z + 0.01], [L / 2 + w / 2, y + t / 2, z + 0.01], [L / 2 - w / 2, y + t / 2, z + 0.01], [1, 1, 1], 1.5, PICTURE.word(word));
  for (let x = 0.3; x < L - 0.2; x += 0.42) site.lamp(x, y - t / 2 - 0.07, z + 0.03, 0.028, 5, false);
  for (const x of [L * 0.32, L * 0.68]) lantern(site, x, 2.15, PROUD);
  site.pools.push({ ...f.at(L / 2, 1.2), r: 3.4 });
  SMALL.forEach(([u, o], i) => {
    site.stand(f, u, o);
    trestle(s, word + i);
    site.halos.push(s.at.elements[12]!, s.at.elements[13]! + TABLE.height + 0.12, s.at.elements[14]!);
  });
  if (word % 2 === 0) site.stand(f, L / 2, 1.9, 0.2), chalkBoard(s, 0);
  return site.done();
}

/** Chains of bulbs across a lane, from house to house as far as `wallAt` finds one on each side. */
export function buildLane(l: Lane, origin: Origin, standAt: GroundAt, wallAt: (x: number, z: number, dx: number, dz: number) => number | null): Built {
  const site = new Site(origin, standAt);
  const { s } = site;
  if (!l.chains) return site.done();
  for (const p of alongLine(l.line, l.chains)) {
    const [left, right] = [wallAt(p.x, p.z, p.dz, -p.dx), wallAt(p.x, p.z, -p.dz, p.dx)];
    if (left === null || right === null) continue; // a square or a side lane: nothing to hang it on
    const y = site.ground(p.x, p.z);
    s.place(0, 0, 0);
    const [ax, az, bx, bz] = [p.x + p.dz * left - origin.x, p.z - p.dx * left - origin.z, p.x - p.dz * right - origin.x, p.z + p.dx * right - origin.z];
    const n = Math.max(6, Math.round((left + right) / 0.6));
    let last: [number, number, number] | null = null;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const q: [number, number, number] = [ax + (bx - ax) * t, y + 5.1 - 2.4 * t * (1 - t), az + (bz - az) * t];
      if (last) for (const k of [1, -1]) strip(s, last, q, [p.dx * k, 0, p.dz * k], 0.014, IRON, 0, 0.004);
      if (i && i < n) site.lamp(q[0], q[1] - 0.05, q[2], 0.045, 6, i % 2 === 0);
      last = q;
    }
    site.pools.push({ x: p.x, z: p.z, r: 5 });
  }
  return site.done();
}

/** Where the round begins: a large chalk board between two barrels, with bulbs round it. */
export function buildStart(origin: Origin, standAt: GroundAt): Built {
  const site = new Site(origin, standAt);
  const { s } = site;
  const [x, z, heading] = PLACES.round.start;
  // a frame of its own that looks where the board looks
  const [nx, nz] = [-Math.sin(heading), -Math.cos(heading)];
  const f: Frame = { length: 0, dx: nz, dz: -nx, nx, nz, heading, at: (u, o) => ({ x: x + nz * u + nx * o, z: z - nx * u + nz * o }) };
  site.stand(f, 0, 0);
  const [w, y0, y1] = [0.52, 0.45, 1.9];
  for (const side of [-w - 0.04, w + 0.04]) s.box(side, 1, 0, 0.07, 2, 0.07, OAK);
  s.quad([-w, y0, 0.03], [w, y0, 0.03], [w, y1, 0.03], [-w, y1, 0.03], [1, 1, 1], 0.45, PICTURE.chalk(PLACES.breweries.length));
  s.quad([w, y0, -0.03], [-w, y0, -0.03], [-w, y1, -0.03], [w, y1, -0.03], [1, 1, 1], 0.45, PICTURE.chalk(PLACES.breweries.length));
  for (let i = 0; i <= 8; i++) site.lamp(-w + (2 * w * i) / 8, 2.02 + 0.16 * Math.sin((i / 8) * Math.PI), 0, 0.035, 5, i % 2 === 0);
  site.pools.push({ x, z, r: 2.6 });
  for (const side of [-1.05, 1.05]) site.stand(f, side, 0), barrel(s);
  return site.done();
}
