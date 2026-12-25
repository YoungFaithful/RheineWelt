// Builds the shapes of one market. Lengths in metres; every part faces −z at heading 0, its foot at y = 0.
import * as THREE from 'three';
import { compassToHeading } from '../../core/coords';
import type { GroundAt } from '../../core/types';
import { PICTURE } from './look';
import { HUT, KINDS, TABLE, tables, type Hut, type MarketPlace, type Style } from './plan';
import { rgb, Shape, type Rgb } from './shape';

const WARM: Rgb = [1, 0.86, 0.62];
const CABLE = rgb(0x1c1a18);
const GREENERY = rgb(0x1d3a22);
const RED = rgb(0xa8201c);
const GOLD = rgb(0xd19a2e);
const IRON = rgb(0x2a2b2c);
/** Wall and trim boards, roof. */
const PAINT: Record<Style, { walls: number[]; trim: number; roof: number }> = {
  wood: { walls: [0xa8733f, 0x99683a, 0xb07c4a], trim: 0x5a3218, roof: 0x6a4a35 },
  red: { walls: [0x8f3a2a, 0x9a4030], trim: 0xe2d6bd, roof: 0x4d4542 },
  white: { walls: [0xd9d4c8, 0xe2ded4], trim: 0x8a8f94, roof: 0x7d8288 },
};
const BULB = 5;
/** Height of the poles on the ridge that carry the strings of lights, above the ground; and where they meet the tree. */
const POLE = 4;
const AT_TREE = 6.5;

export interface Built {
  body: THREE.BufferGeometry;
  /** Turns round the middle of the carousel. */
  rotor: THREE.BufferGeometry | null;
  /** Simple shapes for the far shadows and for shelter from the rain. */
  caster: THREE.BufferGeometry;
  /** Lamps that get a halo at night: x, y, z in turn. */
  halos: number[];
  /** Points of the body that belong to each table: from, count; its foot and heading as built. */
  tables: { id: string; from: number; count: number; foot: THREE.Matrix4 }[];
  /** Warm light on the ground: x, z, radius. */
  pools: { x: number; z: number; r: number }[];
}

/** Where a string of lights ends. */
interface End {
  x: number;
  y: number;
  z: number;
  tree: boolean;
}

type P3 = readonly [number, number, number];

/** Everything is built round `origin`, so that the numbers stay small. */
export function buildMarket(m: MarketPlace, origin: { x: number; y: number; z: number }, standAt: GroundAt): Built {
  const s = new Shape(PICTURE.white);
  const cast = new Shape(PICTURE.white);
  const halos: number[] = [];
  const pools: Built['pools'] = [];
  const lamp = new THREE.Vector3();
  const bulb = (x: number, y: number, z: number, halo: boolean, colour: Rgb = WARM, r = 0.035): void => {
    s.drop(x, y, z, r, colour, BULB);
    if (halo) lamp.set(x, y, z).applyMatrix4(s.at), halos.push(lamp.x, lamp.y, lamp.z);
  };
  const ground = (x: number, z: number): number => (standAt(x, z) ?? origin.y) - origin.y;
  const put = (x: number, z: number, heading: number): void => {
    s.place(x - origin.x, ground(x, z), z - origin.z, heading);
    cast.at.copy(s.at);
  };

  m.huts.forEach((h, i) => {
    const heading = compassToHeading(h.to);
    put(h.x, h.z, heading);
    hut(s, h, m.style, i, bulb);
    cast.box(0, HUT.eaves / 2, 0, h.w, HUT.eaves, 2 * HUT.half, WARM);
    roof(cast, h.w, WARM);
    const [fx, fz] = [-Math.sin(heading), -Math.cos(heading)];
    pools.push({ x: h.x + fx * 2.2, z: h.z + fz * 2.2, r: 4.2 });
  });
  if (m.tree) {
    put(m.tree.x, m.tree.z, 0);
    tree(s, m.tree.h, bulb);
    cast.turned(0, 0, [[m.tree.h * 0.2, 1.3], [0, m.tree.h]], 8, WARM);
    pools.push({ x: m.tree.x, z: m.tree.z, r: 7 });
  }
  let rotor: Shape | null = null;
  if (m.carousel) {
    const { x, z, r } = m.carousel;
    put(x, z, 0);
    s.turned(0, 0, [[r + 0.25, -0.3], [r + 0.25, 0.14], [0, 0.14]], 24, rgb(0x6b2a20));
    cast.turned(0, 0, [[r, 2.6], [0, 4.1]], 10, WARM);
    rotor = new Shape(PICTURE.white);
    carousel(rotor, r);
    for (let k = 0; k < 12; k++) {
      const t = ((k + 0.5) / 12) * 2 * Math.PI;
      halos.push(s.at.elements[12]! + Math.sin(t) * (r + 0.1), s.at.elements[13]! + 2.75, s.at.elements[14]! + Math.cos(t) * (r + 0.1));
    }
    pools.push({ x, z, r: r + 3 });
  }

  // strings of lights, before the tables: those stay last in the list
  const anchor = (name: string): End => {
    const t = name === 'tree';
    const p = t ? m.tree! : m.huts[Number(name.slice(1))]!;
    return { x: p.x - origin.x, z: p.z - origin.z, y: ground(p.x, p.z) + (t ? AT_TREE : POLE), tree: t };
  };
  s.place(0, 0, 0);
  for (const [from, to] of m.strings) string(s, anchor(from), anchor(to), m.tree?.h ?? 0, bulb);

  const stands = tables(m, standAt).map((o) => {
    s.place(o.x - origin.x, o.y - origin.y, o.z - origin.z, o.rotation);
    const from = s.points;
    table(s);
    return { id: o.id, from, count: s.points - from, foot: s.at.clone() };
  });
  return { body: s.geometry(), rotor: rotor?.geometry() ?? null, caster: cast.geometry(), halos, tables: stands, pools };
}

type Bulb = (x: number, y: number, z: number, halo: boolean, colour?: Rgb, r?: number) => void;

/** Height of the roof over a point in front of (−) or behind the ridge. */
const roofAt = (z: number): number => HUT.ridge - (z < 0 ? -z * 0.5 : (z * (HUT.ridge - HUT.eaves)) / HUT.half);

function roof(s: Shape, w: number, colour: Rgb, rect?: Parameters<Shape['quad']>[6]): void {
  const x = w / 2 + HUT.side;
  const [front, back] = [-(HUT.half + HUT.front), HUT.half + 0.2];
  const t = 0.05;
  for (const up of [t, 0]) {
    const at = (px: number, z: number): P3 => [px, roofAt(z) + up, z];
    const sheet = (a: P3, b: P3, c: P3, d: P3): void => (up ? s.quad(a, b, c, d, colour, 0, rect) : s.quad(b, a, d, c, colour, 0, rect));
    sheet(at(x, front), at(-x, front), at(-x, 0), at(x, 0));
    sheet(at(-x, back), at(x, back), at(x, 0), at(-x, 0));
  }
}

function hut(s: Shape, h: Hut, style: Style, number: number, bulb: Bulb): void {
  const look = PAINT[style];
  const kind = KINDS[h.kind];
  const wall = rgb(look.walls[number % look.walls.length]!);
  const trim = rgb(look.trim);
  const { boards } = PICTURE;
  const [x, z] = [h.w / 2, HUT.half];
  const foot = -0.4;
  /** Boards as wide as they are: the picture shows four metres of them. */
  const part = (metres: number): typeof boards => [boards[0], boards[1], boards[0] + (boards[2] - boards[0]) * Math.min(1, metres / 4), boards[3]];
  const [wide, deep] = [part(h.w), part(2 * z)];
  const [top, sill] = [roofAt(-z), 1.02];

  // outside: back, sides with their gables, the panel under the counter lit from the lamps over it
  s.quad([-x, foot, z], [x, foot, z], [x, roofAt(z), z], [-x, roofAt(z), z], wall, 0, wide);
  for (const k of [-1, 1]) {
    const [a, b] = k < 0 ? [-z, z] : [z, -z];
    s.quad([k * x, foot, a], [k * x, foot, b], [k * x, roofAt(b), b], [k * x, roofAt(a), a], wall, 0, deep);
    s.tri([k * x, roofAt(a), a], [k * x, roofAt(b), b], [k * x, HUT.ridge, 0], wall);
    // corner posts and the boards along the roof's edge
    s.box(k * (x - 0.05), (foot + top) / 2, -z, 0.14, top - foot, 0.14, trim, 0.12);
    s.box(k * x, (foot + 2.3) / 2, z, 0.12, 2.3 - foot, 0.1, trim);
    for (const [from, to] of [[-(z + HUT.front), 0], [0, z + 0.2]] as const) {
      const e = k * (x + HUT.side + 0.015);
      const [c, d] = k < 0 ? [from, to] : [to, from];
      s.quad([e, roofAt(c) - 0.12, c], [e, roofAt(d) - 0.12, d], [e, roofAt(d) + 0.08, d], [e, roofAt(c) + 0.08, c], trim, 0.1);
    }
  }
  s.quad([x, foot, -z], [-x, foot, -z], [-x, sill, -z], [x, sill, -z], wall, [0.04, 0.04, 0.3, 0.3], wide);
  roof(s, h.w, rgb(look.roof), PICTURE.shingles);

  // the lit room: shelves at the back, sides, ceiling, floor behind the counter
  const [ix, iz] = [x - 0.06, z - 0.12];
  s.quad([ix, sill - 0.1, iz], [-ix, sill - 0.1, iz], [-ix, 2.35, iz], [ix, 2.35, iz], [1, 1, 1], 0.95, PICTURE.goods[kind.goods]);
  for (const k of [-1, 1]) {
    const [a, b] = k < 0 ? [iz, -z] : [-z, iz];
    s.quad([k * ix, sill - 0.1, a], [k * ix, sill - 0.1, b], [k * ix, 2.5, b], [k * ix, 2.5, a], wall, 0.75, deep);
  }
  s.quad([-ix, 2.42, -z], [ix, 2.42, -z], [ix, 2.36, iz], [-ix, 2.36, iz], wall, 0.7);
  s.quad([-ix, sill - 0.1, iz], [ix, sill - 0.1, iz], [ix, sill - 0.1, -z], [-ix, sill - 0.1, -z], trim, 0.3);
  // the counter, with a cloth and what is offered on it
  s.box(0, sill, -z - 0.12, h.w - 0.1, 0.06, 0.62, wall, 0.55);
  counter(s, kind.goods, h.w, number);
  for (const at of h.w > 3.5 ? [-0.9, 0.9] : [0]) bulb(at, 2.2, -0.45, true, WARM, 0.07);

  // sign on the front edge of the roof, garland and lights along it
  const front = -(z + HUT.front);
  const edge = roofAt(front);
  const wideSign = Math.min(h.w - 0.2, 2.7);
  s.box(0, edge + 0.16, front - 0.02, wideSign + 0.08, 0.44, 0.05, trim, 0.1);
  s.quad([wideSign / 2, edge - 0.03, front - 0.05], [-wideSign / 2, edge - 0.03, front - 0.05], [-wideSign / 2, edge + 0.35, front - 0.05], [wideSign / 2, edge + 0.35, front - 0.05], [1, 1, 1], 0.85, PICTURE.sign(h.kind));
  const span = x + HUT.side;
  s.box(0, edge - 0.04, front, span * 2, 0.13, 0.03, trim, 0.25);
  const steps = Math.round((span * 2) / 0.1);
  for (let i = 0; i <= steps; i++) {
    const gx = -span + (i * span * 2) / steps;
    const sag = Math.abs(Math.sin((i / steps) * Math.PI * 3)) * 0.13;
    sprig(s, gx, edge - 0.1 - sag, front - 0.04, i);
    if (i % 3 === 0) bulb(gx, edge - 0.14 - sag, front - 0.08, i % 6 === 0);
  }
  // lights up the gables
  for (const k of [-1, 1]) for (let i = 1; i < 10; i++) {
    const gz = front + (i / 10) * (z + 0.2 - front);
    bulb(k * (span + 0.05), roofAt(gz) - 0.12, gz, i % 2 === 0);
  }
  if (kind.awning) {
    const [far, low] = [front - 0.62, edge - 0.24];
    const cloth = PICTURE[kind.awning];
    const w = span - 0.05;
    s.quad([w, low, far], [-w, low, far], [-w, edge - 0.06, front], [w, edge - 0.06, front], [1, 1, 1], 0.12, cloth);
    s.quad([-w, low - 0.01, far], [w, low - 0.01, far], [w, edge - 0.07, front], [-w, edge - 0.07, front], [1, 1, 1], 0.5, cloth);
    s.quad([w, low - 0.17, far], [-w, low - 0.17, far], [-w, low, far], [w, low, far], [1, 1, 1], 0.3, cloth);
    s.quad([-w, low - 0.17, far], [w, low - 0.17, far], [w, low, far], [-w, low, far], [1, 1, 1], 0.4, cloth);
  }
  // a paper star on both gables, a large one on the ridge of every third hut
  const was = s.at.clone();
  for (const k of [-1, 1]) {
    s.at.copy(was).multiply(new THREE.Matrix4().makeRotationY(Math.PI / 2).setPosition(k * (x + 0.07), 2.5, 0));
    star(s, 0, 0, 0, 0.26, rgb(0xffc45a), 1.6);
  }
  s.at.copy(was);
  if (number % 3 === 1) star(s, 0, HUT.ridge + 0.42, -0.1, 0.36, rgb(0xffc45a), 2.2);
}

function sprig(s: Shape, x: number, y: number, z: number, i: number): void {
  const t = 0.065;
  const lean = ((i * 37) % 11) / 11 - 0.5;
  s.tri([x + t, y - t, z], [x - t, y - t * (0.6 + lean), z], [x + lean * 0.1, y + t, z - 0.03], GREENERY, 0.5);
  s.tri([x - t, y + t * 0.6, z - 0.02], [x + t, y + t * (0.8 + lean), z - 0.02], [x - lean * 0.1, y - t, z - 0.05], GREENERY, 0.9);
}

function counter(s: Shape, goods: 'drink' | 'food' | 'sweet' | 'toys', w: number, number: number): void {
  const n = Math.floor((w - 0.5) / 0.3);
  const y = 1.05;
  for (let i = 0; i < n; i++) {
    const x = -((n - 1) * 0.3) / 2 + i * 0.3;
    const k = (i * 7 + number * 3) % 5;
    const z = -1.2 - (k % 2) * 0.1;
    if (goods === 'drink') s.turned(x, z, [[0.045, y], [0.05, y + 0.11], [0, y + 0.1]], 6, k < 3 ? RED : rgb(0x23508a), 0.6);
    else if (goods === 'food') {
      if (i % 3 === 0) s.turned(x, z, [[0.13, y], [0.14, y + 0.16], [0, y + 0.17]], 8, rgb(0x8d8a84), 0.45);
      else s.box(x, y + 0.03, z, 0.22, 0.05, 0.16, k < 2 ? rgb(0xc98a35) : rgb(0xeee6d6), 0.6);
    } else if (goods === 'sweet') {
      if (k < 2) s.turned(x, z, [[0.09, y], [0.11, y + 0.2], [0, y + 0.24]], 6, k ? RED : GOLD, 0.55);
      else s.box(x, y + 0.06, z, 0.2, 0.12, 0.14, rgb(k === 2 ? 0x6b3516 : k === 3 ? 0xe9d9b8 : 0x9c2f28), 0.55);
    } else if (k < 2) s.ball(x, y + 0.08, z, 0.075, k ? RED : GOLD, 0.7);
    else s.box(x, y + 0.08, z, 0.1, 0.16, 0.1, rgb([0xb77a3a, 0x2f6b45, 0xe9e2d2][k - 2]!), 0.6);
  }
}

/** A flat five-pointed star seen from both sides. */
function star(s: Shape, x: number, y: number, z: number, r: number, colour: Rgb, glow: number): void {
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

/** A tall fir: a dark core and drooping branches, warm lights and balls at their ends. */
function tree(s: Shape, h: number, bulb: Bulb): void {
  let seed = 11;
  const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const [low, wide] = [1.5, h * 0.24];
  const reach = (y: number): number => wide * ((h - y) / (h - low)) ** 0.9;
  // a box of boards round the foot
  s.box(0, 0.25, 0, 1.7, 1.1, 1.7, rgb(0x8a5a30), 0.1, PICTURE.boards);
  s.turned(0, 0, [[0.2, 0.5], [0.16, low + 1]], 7, rgb(0x3a2718));
  s.turned(0, 0, [[0, low], [wide * 0.6, low + 0.35], [wide * 0.34, low + (h - low) * 0.45], [0, h - 0.5]], 12, [0.008, 0.02, 0.01], 0.2);
  const n = Math.round(h * 95);
  for (let i = 0; i < n; i++) {
    const up = 1 - Math.sqrt(1 - (i + rnd()) / (n + 1)); // more of them below, where the tree is wide
    const y = low + (h - low - 0.4) * up;
    const t = i * 2.39996 + rnd() * 0.5;
    const r = reach(y) * (0.82 + rnd() * 0.26) + 0.08;
    const [c, q] = [Math.cos(t), Math.sin(t)];
    const half = 0.12 + r * 0.1;
    const drop = 0.12 + r * 0.2;
    const at = (along: number, across: number, dy: number): P3 => [c * along - q * across, y + dy, q * along + c * across];
    const spine = [0, 1, 2, 3].map((k) => at(r * (0.25 + 0.25 * k), 0, 0.12 - (drop + 0.12) * (k / 3) ** 1.6));
    const tip = spine[3]!;
    const v = 0.7 + rnd() * 0.6;
    const [dark, light]: [Rgb, Rgb] = [[0.03 * v, 0.075 * v, 0.036 * v], [0.09 * v, 0.2 * v, 0.095 * v]];
    // three pairs of twigs, each a tooth of the outline, with needles from the picture
    for (let k = 0; k < 3; k++) {
      const [u, w] = [spine[k]!, spine[k + 1]!];
      const out = half * (1.15 - 0.3 * k);
      const [glow, colours] = [[0.15 + k * 0.15, 0.7, 0.3 + k * 0.2], [dark, light, k === 2 ? light : dark]] as const;
      const [a, b] = [1, -1].map((side) => at(r * (0.25 + 0.25 * (k + 0.95)), side * out, 0.02 - (drop + 0.12) * ((k + 0.8) / 3) ** 1.6 - 0.05)) as [P3, P3];
      const [fu0, fv0, fu1, fv1] = PICTURE.fir;
      s.tri(u, a, w, [colours[0]!, colours[1]!, colours[2]!], glow, [fu0, fv0, fu1, fv1, fu1, fv0]);
      s.tri(u, w, b, [colours[0]!, colours[2]!, colours[1]!], [glow[0]!, glow[2]!, glow[1]!], [fu0, fv0, fu1, fv0, fu1, fv1]);
    }
    // from below
    s.tri(spine[0]!, tip, at(r * 0.7, half, -drop * 0.8), dark, 0.25);
    s.tri(spine[0]!, at(r * 0.7, -half, -drop * 0.8), tip, dark, 0.25);
    if (i % 3 === 0) bulb(tip[0], tip[1] + 0.05, tip[2], i % 9 === 0, WARM, 0.045);
    else if (i % 10 === 1) s.ball(tip[0] * 0.98, tip[1] - 0.12, tip[2] * 0.98, 0.11, i % 20 === 1 ? RED : GOLD, 0.45);
  }
  star(s, 0, h + 0.25, 0, 0.55, rgb(0xffd070), 4);
}

function string(s: Shape, a: End, b: End, treeHeight: number, bulb: Bulb): void {
  // at the tree it ends on the branches, at a hut on a pole over the ridge
  const flat = Math.hypot(b.x - a.x, b.z - a.z);
  const cut = (p: End, o: End): P3 => {
    if (!p.tree) {
      s.box(p.x, p.y - 0.45, p.z, 0.05, 0.9, 0.05, IRON);
      return [p.x, p.y, p.z];
    }
    const r = treeHeight * 0.24 * 0.6;
    return [p.x + ((o.x - p.x) / flat) * r, p.y, p.z + ((o.z - p.z) / flat) * r];
  };
  const [p, q] = [cut(a, b), cut(b, a)];
  const long = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
  const n = Math.max(2, Math.round(long / 0.55));
  const sag = Math.min(0.8, long * 0.05);
  const at = (i: number): P3 => {
    const t = i / n;
    return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t - 4 * sag * t * (1 - t), p[2] + (q[2] - p[2]) * t];
  };
  for (let i = 0; i < n; i++) {
    const [u, v] = [at(i), at(i + 1)];
    const lift = (o: P3): P3 => [o[0], o[1] + 0.018, o[2]];
    s.quad(u, v, lift(v), lift(u), CABLE);
    s.quad(v, u, lift(u), lift(v), CABLE);
    if (i > 0) bulb(u[0], u[1] - 0.05, u[2], i % 2 === 0, WARM, 0.042);
  }
}

/** What turns: platform, column, roof in red and white, eight horses. */
function carousel(s: Shape, r: number): void {
  const cream = rgb(0xf0e2c4);
  s.turned(0, 0, [[r, 0.16], [r, 0.34], [0, 0.34]], 24, (i, k) => (i ? rgb(0x7b4a26) : k % 2 ? RED : cream), 0.35);
  s.turned(0, 0, [[0.55, 0.34], [0.55, 2.7]], 10, (_, k) => (k % 2 ? GOLD : cream), 0.9);
  s.turned(0, 0, [[r + 0.15, 2.65], [r + 0.15, 2.95], [r * 0.5, 3.6], [0, 4.2]], 24, (i, k) => (i === 0 ? (k % 2 ? GOLD : RED) : k % 2 ? cream : RED), 0.45);
  s.turned(0, 0, [[0, 2.72], [r + 0.15, 2.65]], 24, cream, 0.75);
  s.ball(0, 4.35, 0, 0.16, GOLD, 1);
  for (let k = 0; k < 24; k++) {
    const t = (k / 24) * 2 * Math.PI;
    s.drop(Math.sin(t) * (r + 0.19), 2.66, Math.cos(t) * (r + 0.19), 0.05, WARM, BULB);
  }
  const coats = [0xf2ede2, 0x3a2a20, 0xb98a55, 0xd8d2c6].map(rgb);
  for (let k = 0; k < 8; k++) {
    const t = (k / 8) * 2 * Math.PI;
    const q = r * (k % 2 ? 0.78 : 0.62);
    s.place(Math.sin(t) * q, 0.34, Math.cos(t) * q, t + Math.PI / 2);
    const up = k % 2 ? 0.12 : 0.3;
    const coat = coats[k % 4]!;
    s.box(0, 1.2, 0, 0.035, 2.4, 0.035, GOLD, 0.6);
    const along = (rings: readonly (readonly [number, number])[], y: number, z: number, tilt: number, colour: Rgb, x = 0): void => {
      const was = s.at.clone();
      s.at.multiply(new THREE.Matrix4().makeRotationX(tilt).setPosition(x, y + up, z));
      s.turned(0, 0, rings, 6, colour, 0.4);
      s.at.copy(was);
    };
    along([[0, -0.42], [0.15, -0.3], [0.16, 0.2], [0.13, 0.36], [0, 0.42]], 0.72, 0, Math.PI / 2, coat);
    along([[0.12, 0], [0.07, 0.42], [0, 0.46]], 0.76, -0.3, -0.5, coat);
    along([[0, 0], [0.075, 0.06], [0.045, 0.27], [0, 0.29]], 1.2, -0.46, -2.0, coat);
    along([[0.05, 0], [0.02, 0.4], [0, 0.42]], 0.8, 0.4, 2.5, coats[(k + 1) % 4]!);
    s.box(0, 0.89 + up, 0.02, 0.2, 0.06, 0.26, k % 2 ? RED : rgb(0x23508a), 0.5);
    for (const [x, z, a] of [[0.08, -0.28, -0.6], [-0.08, -0.28, 0.1], [0.08, 0.28, 0.5], [-0.08, 0.28, -0.1]] as const) along([[0, -0.5], [0.03, -0.48], [0.055, 0]], 0.66, z, a, coat, x);
  }
  s.place(0, 0, 0);
}

/** A standing table with a red cloth, two mugs and a small lantern. */
function table(s: Shape): void {
  const { radius: r, height: h } = TABLE;
  s.turned(0, 0, [[0.27, 0], [0.27, 0.04], [0, 0.05]], 8, IRON);
  s.turned(0, 0, [[r * 0.82, 0.03], [r * 0.4, h * 0.52], [r * 0.95, h - 0.09], [r, h], [0, h]], 14, (i, k) => (i < 2 && k % 2 ? rgb(0x8c1916) : RED), 0.12);
  for (const [x, z] of [[0.17, 0.08], [-0.1, 0.19]] as const) s.turned(x, z, [[0.04, h], [0.045, h + 0.1], [0, h + 0.09]], 6, rgb(0x23508a), 0.2);
  s.turned(-0.06, -0.1, [[0.035, h], [0.045, h + 0.09], [0, h + 0.1]], 6, GOLD, 1.8);
}
