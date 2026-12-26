// Puts the shapes of one market together. The work is spread over many pictures: `buildMarket` stops after each part (`yield`).
import * as THREE from 'three';
import { compassToHeading } from '../../core/coords';
import type { GroundAt } from '../../core/types';
import { hut, IRON, ridgeOf, shadowOf, styleOf, WARM, type Bulb } from './hut';
import { PICTURE } from './look';
import * as pieces from './pieces';
import { HUT, KINDS, tables, type MarketPlace } from './plan';
import { dressPlace } from './photo';
import { rgb, Shape, type Rgb } from './shape';

const BULB = 5;
/** Height of the poles on the ridge that carry the strings of lights, above it; and where they meet the tree. */
const POLE = 0.85;
const AT_TREE = 6.5;

export interface Rotor {
  geometry: THREE.BufferGeometry;
  x: number;
  y: number;
  z: number;
  /** Rounds a second. */
  turns: number;
}
export interface Built {
  /** What throws shadows … */
  body: THREE.BufferGeometry;
  /** … and what does not: bulbs, garlands, small goods. */
  sparkle: THREE.BufferGeometry;
  rotors: Rotor[];
  /** The big wheel: its rim, one gondola, the axle's place and heading, radius of the ring they hang on. */
  wheel: { rim: THREE.BufferGeometry; gondola: THREE.BufferGeometry; x: number; y: number; z: number; heading: number; r: number } | null;
  /** Simple shapes for the far shadows and for shelter from the rain. */
  caster: THREE.BufferGeometry;
  /** Lamps that get a halo at night: x, y, z in turn. */
  halos: number[];
  /** Where steam rises: x, y, z, how much, in turn. */
  steam: number[];
  /** Points of the body that belong to each table: from, count; its foot and heading as built. */
  tables: { id: string; from: number; count: number; foot: THREE.Matrix4 }[];
  /** Warm light on the ground: x, z, radius. */
  pools: { x: number; z: number; r: number }[];
}

/** Everything is built round `origin`, so that the numbers stay small. `photo`: with the detail for pictures (photo.ts). */
export function* buildMarket(m: MarketPlace, origin: { x: number; y: number; z: number }, standAt: GroundAt, photo = false): Generator<void, Built> {
  const s = new Shape(PICTURE.white);
  const l = new Shape(PICTURE.white);
  s.fine = l.fine = photo;
  const cast = new Shape(PICTURE.white);
  const halos: number[] = [];
  const steam: number[] = [];
  const pools: Built['pools'] = [];
  const rotors: Rotor[] = [];
  const v = new THREE.Vector3();
  const bulb: Bulb = (x, y, z, halo, colour: Rgb = WARM, r = 0.035) => {
    l.drop(x, y, z, r, colour, BULB);
    if (halo) v.set(x, y, z).applyMatrix4(l.at), halos.push(v.x, v.y, v.z);
  };
  const ground = (x: number, z: number): number => (standAt(x, z) ?? origin.y) - origin.y;
  const put = (x: number, z: number, heading = 0): void => {
    s.place(x - origin.x, ground(x, z), z - origin.z, heading);
    l.at.copy(s.at);
    cast.at.copy(s.at);
  };
  const into = {
    s, l, bulb,
    steam: (x: number, y: number, z: number, much: number): void => {
      v.set(x, y, z).applyMatrix4(s.at);
      steam.push(v.x, v.y, v.z, much);
    },
  };

  for (const [i, h] of m.huts.entries()) {
    const heading = compassToHeading(h.to);
    put(h.x, h.z, heading);
    // it stands level on the highest ground under it
    const style = styleOf(h, m.style);
    hut(into, h, style, i);
    shadowOf(cast, h, style);
    const [fx, fz] = [-Math.sin(heading), -Math.cos(heading)];
    pools.push({ x: h.x + fx * 2.2, z: h.z + fz * 2.2, r: 5.2 });
    yield;
  }
  small(m, put, into);
  yield;
  if (m.paving) {
    const [x0, z0, x1, z1] = m.paving;
    const PIECE = 1.5;
    l.place(0, 0, 0);
    for (let z = z0; z < z1; z += PIECE) {
      for (let x = x0; x < x1; x += PIECE) {
        const c = (px: number, pz: number): [number, number, number] => [px - origin.x, ground(px, pz) + 0.03, pz - origin.z];
        l.quad(c(x, z + PIECE), c(x + PIECE, z + PIECE), c(x + PIECE, z), c(x, z), [1, 1, 1], 0, PICTURE.setts);
      }
      yield;
    }
  }
  if (m.tree) {
    put(m.tree.x, m.tree.z);
    pieces.tree(s, l, m.tree.h, bulb);
    cast.turned(0, 0, [[m.tree.h * 0.2, 1.3], [0, m.tree.h]], 8, WARM);
    pools.push({ x: m.tree.x, z: m.tree.z, r: 7 });
    yield;
  }
  if (m.carousel) {
    const { x, z, r } = m.carousel;
    put(x, z);
    s.turned(0, 0, [[r + 0.25, -0.3], [r + 0.25, 0.14], [0, 0.14]], 24, rgb(0x6b2a20));
    cast.turned(0, 0, [[r, 2.6], [0, 4.1]], 10, WARM);
    const rotor = new Shape(PICTURE.white);
    pieces.carousel(rotor, r);
    rotors.push({ geometry: rotor.geometry(), x: x - origin.x, y: ground(x, z), z: z - origin.z, turns: 0.09 });
    for (let k = 0; k < 12; k++) {
      const t = ((k + 0.5) / 12) * 2 * Math.PI;
      halos.push(x - origin.x + Math.sin(t) * (r + 0.1), ground(x, z) + 2.75, z - origin.z + Math.cos(t) * (r + 0.1));
    }
    pools.push({ x, z, r: r + 3 });
    yield;
  }
  if (m.pyramid) {
    const { x, z, h } = m.pyramid;
    put(x, z);
    pieces.pyramidFoot(s, l, h, bulb);
    cast.turned(0, 0, [[h * 0.2, 0], [h * 0.2, 2.6], [0, h]], 8, WARM);
    const rotor = new Shape(PICTURE.white);
    pieces.pyramidRotor(rotor, h);
    rotors.push({ geometry: rotor.geometry(), x: x - origin.x, y: ground(x, z), z: z - origin.z, turns: 0.05 });
    into.steam(0.5, 1.4, -h * 0.17, 1.4);
    into.steam(-h * 0.16, 1.4, 0.3, 1);
    pools.push({ x, z, r: h * 0.2 + 4 });
    yield;
  }
  let wheel: Built['wheel'] = null;
  if (m.wheel) {
    const { x, z, r } = m.wheel;
    const heading = compassToHeading(m.wheel.to);
    put(x, z, heading);
    pieces.wheelStand(s, l, r, bulb);
    cast.turned(0, 0, [[r * 0.36, 0], [0.4, pieces.axleOf(r)]], 4, WARM);
    yield;
    const [rim, one] = [new Shape(PICTURE.white), new Shape(PICTURE.white)];
    pieces.wheelRim(rim, r);
    yield;
    pieces.gondola(one);
    wheel = { rim: rim.geometry(), gondola: one.geometry(), x: x - origin.x, y: ground(x, z) + pieces.axleOf(r), z: z - origin.z, heading, r: pieces.hangAt(r) };
    pools.push({ x, z, r: 13 });
    yield;
  }
  for (const [x, z, h] of m.posts ?? []) {
    put(x, z);
    pieces.post(s, l, h, bulb);
  }

  for (const [x, z] of m.lanterns ?? []) {
    put(x, z);
    pieces.lantern(s, l, bulb);
    pools.push({ x, z, r: 4.5 });
  }
  if (m.arch) {
    put(m.arch.x, m.arch.z, compassToHeading(m.arch.to));
    pieces.arch(s, l, m.arch.w, bulb);
    pools.push({ x: m.arch.x, z: m.arch.z, r: 5 });
  }
  if (photo) dressPlace(m, put, into);

  // strings of lights, before the tables: those stay last in the list
  const anchor = (name: string): pieces.End => {
    const n = Number(name.slice(1));
    if (name === 'tree') return { x: m.tree!.x - origin.x, z: m.tree!.z - origin.z, y: ground(m.tree!.x, m.tree!.z) + AT_TREE, tree: true };
    if (name[0] === 'p') {
      const [x, z, h] = m.posts![n]!;
      return { x: x - origin.x, z: z - origin.z, y: ground(x, z) + h - 0.05, tree: false };
    }
    const h = m.huts[n]!;
    return { x: h.x - origin.x, z: h.z - origin.z, y: ground(h.x, h.z) + ridgeOf(styleOf(h, m.style)) + POLE, tree: false };
  };
  s.place(0, 0, 0);
  l.place(0, 0, 0);
  for (const i of new Set(m.strings.flatMap(([a, b]) => [a, b]).filter((n) => n[0] === 'h'))) {
    const e = anchor(i);
    s.box(e.x, e.y - POLE / 2 - 0.1, e.z, 0.05, POLE + 0.2, 0.05, IRON);
  }
  for (const [from, to, large] of m.strings) {
    const [a, b] = [anchor(from), anchor(to)];
    pieces.string(l, a, b, m.tree?.h ?? 0, bulb, !!large);
    pools.push({ x: (a.x + b.x) / 2 + origin.x, z: (a.z + b.z) / 2 + origin.z, r: 4 });
  }
  yield;

  const stands = tables(m, standAt).map((o) => {
    s.place(o.x - origin.x, o.y - origin.y, o.z - origin.z, o.rotation);
    const from = s.points;
    pieces.table(s);
    pools.push({ x: o.x, z: o.z, r: 1.6 });
    return { id: o.id, from, count: s.points - from, foot: s.at.clone() };
  });
  yield;
  const body = s.geometry();
  yield;
  return { body, sparkle: l.geometry(), rotors, wheel, caster: cast.geometry(), halos, steam, tables: stands, pools };
}

/** Little trees, barrels, bales and bins at the corners of the huts, wherever there is room. */
function small(m: MarketPlace, put: (x: number, z: number, heading?: number) => void, { s, l, bulb }: Parameters<typeof hut>[0]): void {
  const taken: [number, number][] = [];
  m.huts.forEach((h, i) => {
    const a = compassToHeading(h.to);
    for (const k of [-1, 1]) {
      const [lx, lz] = [k * (h.w / 2 + 0.42), -HUT.half - 0.35];
      const [x, z] = [h.x + Math.cos(a) * lx + Math.sin(a) * lz, h.z - Math.sin(a) * lx + Math.cos(a) * lz];
      const busy = m.huts.some((o, n) => n !== i && Math.hypot(o.x - x, o.z - z) < o.w / 2 + 0.55) || taken.some(([tx, tz]) => Math.hypot(tx - x, tz - z) < 0.9);
      if (busy) continue;
      taken.push([x, z]);
      put(x, z, a);
      const what = (i * 3 + (k > 0 ? 1 : 0)) % 4;
      if (what === 0 || what === 3) pieces.littleTree(s, l, 1.7 + (i % 3) * 0.25, bulb);
      else if (KINDS[h.kind].goods === 'drink' || KINDS[h.kind].goods === 'food') pieces.bin(s);
      else if (what === 1) pieces.bale(s);
      else pieces.barrel(s);
    }
  });
}
