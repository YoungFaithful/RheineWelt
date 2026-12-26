// The cargo ships: motor vessels of 85 to 110 m and the pushed convoy. What a real one shows and a box does not: the
// raised white bow that leans forward, black sides with scraped plates, a ribbed coaming along the hold with a narrow
// walkway beside it, winches and bollards, the white house aft with the wheelhouse on top, a car on its roof, a mast.
import { rgb, type Rect, type Rgb } from '../../world/market/shape';
import { PICTURE } from './look';
import { bar, bollards, type Built, C, car, flag, house, hull, lettering, outline, person, rail, type Rib, sign, slab, start, taper, winch } from './parts';

export type Cargo = 'containers' | 'coal' | 'gravel' | 'tanker' | 'covers' | 'empty' | 'convoy';

export interface BargeLook {
  cargo: Cargo;
  length: number;
  side: Rgb;
  coaming: Rgb;
  /** Parts of the picture with the name for the bow and with name and port for the stern. */
  name: Rect;
  home: Rect;
  seed: number;
}

export const BEAM = 11.4;
/** Metres of hull over the water, loaded and empty. */
const LOW = 0.75;
const HIGH = 2.9;
/** Paint of a barge by its number. */
const SIDES = [0x1b1d20, 0x20262c, 0x2a2d31, 0x1d2a3d, 0x3a1f1c].map(rgb);
const COAMINGS = [0x2a5d9c, 0x7d8b93, 0x3b7050, 0x9a3a2c, 0xc9c5b8, 0x4a5b68].map(rgb);
const BOXES = [0xb4552a, 0x2f5f8f, 0x8e2f2a, 0xcfcac0, 0x3d7a5a, 0x6b7278, 0xd8a53a, 0x274a78, 0x9c4a33].map(rgb);
const CARS = [0xb8bcc0, 0x8c1f22, 0x24324a, 0xe6e4dd, 0x3f5a45].map(rgb);
export const lengthOf = (cargo: Cargo, seed: number): number => (cargo === 'convoy' ? 186 : cargo === 'containers' ? 110 : [86, 100, 105, 110][seed % 4]!);
export const beamOf = (cargo: Cargo): number => (cargo === 'convoy' ? 22.9 : BEAM);
export const paintOf = (seed: number): { side: Rgb; coaming: Rgb } => ({ side: SIDES[seed % SIDES.length]!, coaming: COAMINGS[(seed * 5 + 2) % COAMINGS.length]! });

const chance = (seed: number): (() => number) => {
  let v = seed * 7919 + 13;
  return () => (v = (v * 16807) % 2147483647) / 2147483647;
};

/** Ribs of a motor vessel. The bow leans forward over the water and stands higher; the stern is round and a little raised. */
function ribs(length: number, deck: number): Rib[] {
  const [bow, stern] = [-length / 2, length / 2];
  const half = BEAM / 2;
  const list: Rib[] = [];
  for (const u of [0, 0.25, 0.8, 1.7, 3, 4.6, 6.4, 8.6, 11.5, 14.5]) {
    const up = Math.max(0, 1 - u / 14.5);
    list.push({ z: bow + u, edge: Math.max(0.5, taper(u + 0.05, 11, half, 2.3)), foot: Math.max(0.1, taper(u - 1.6, 13, half, 1.9)), deck: deck + 1.4 * up ** 1.2, above: 0.95 });
  }
  list.push({ z: bow + 14.7, edge: half, foot: half, deck, above: 0.08 });
  const n = Math.round((length - 34) / 12);
  for (let i = 1; i <= n; i++) list.push({ z: bow + 14.7 + ((length - 33.2) * i) / n, edge: half, foot: half, deck, above: 0.08 });
  list.push({ z: stern - 18.3, edge: half, foot: half, deck: deck + 0.25, above: 0.55 });
  for (const u of [10, 6.5, 4, 2.2, 1, 0.3, 0]) list.push({ z: stern - u, edge: Math.max(2.2, taper(u + 0.25, 7, half, 2.4)), foot: Math.max(1.2, taper(u - 0.6, 9, half, 2)), deck: deck + 0.25 + 0.35 * (1 - u / 18), above: 0.6 });
  return list;
}

/** Ridges of coal or gravel along a hold, as a grab leaves them. */
function heaps(b: Built, half: number, z0: number, z1: number, floor: number, top: number, rect: Rect, colour: Rgb, seed: number): void {
  const [nx, nz] = [8, Math.round((z1 - z0) / 2.6)];
  // well inside its part of the picture: from afar the neighbours would shine in as lines
  const [u, v] = [(rect[2] - rect[0]) * 0.2, (rect[3] - rect[1]) * 0.2];
  const inner: Rect = [rect[0] + u, rect[1] + v, rect[2] - u, rect[3] - v];
  const rnd = chance(seed);
  const n = Math.max(3, Math.round((z1 - z0) / 13));
  const cones = Array.from({ length: n }, (_, i) => ({ z: z0 + ((i + 0.5) * (z1 - z0)) / n, h: 0.7 + rnd() * 0.3 }));
  const h = (x: number, z: number): number => {
    let y = 0;
    for (const c of cones) y = Math.max(y, c.h - Math.hypot(x / half, (z - c.z) / 9) * 0.55);
    return floor + (top - floor) * Math.max(0.48, y) + Math.sin(x * 3.1 + z * 1.7) * 0.07;
  };
  const p = (i: number, j: number): [number, number, number] => {
    const [x, z] = [-half + (2 * half * i) / nx, z0 + ((z1 - z0) * j) / nz];
    return [x, h(x, z), z];
  };
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) b.shape.quad(p(i, j + 1), p(i + 1, j + 1), p(i + 1, j), p(i, j), colour, 0, inner);
}

/** The hold: coaming with ribs, and what lies in it. */
function hold(b: Built, look: { cargo: Cargo; coaming: Rgb; seed: number }, z0: number, z1: number, deck: number, half: number): void {
  const { shape: s, fine } = b;
  const top = deck + 1.35;
  const wall = 0.16;
  const [mid, long] = [(z0 + z1) / 2, z1 - z0];
  for (const side of [1, -1]) {
    s.box(side * half, (deck + top) / 2, mid, wall, top - deck, long, look.coaming);
    s.box(side * (half + 0.12), top - 0.06, mid, 0.34, 0.12, long + 0.4, look.coaming);
    for (let z = z0 + 1; z < z1; z += 2.05) fine.box(side * (half + 0.15), deck + 0.62, z, 0.16, 1.2, 0.09, look.coaming);
  }
  for (const z of [z0, z1]) s.box(0, (deck + top) / 2, z, half * 2 + wall, top - deck, wall, look.coaming);
  if (look.cargo === 'covers') {
    const n = Math.round(long / 6.4);
    for (let i = 0; i < n; i++) {
      const [a, c] = [z0 + (long * i) / n, z0 + (long * (i + 1)) / n - 0.05];
      const up = top + (i % 2 ? 0.34 : 0.22);
      const shine = rgb(0xc9cdd0);
      // a flat arch in three strips
      const x = [-half - 0.1, -half * 0.55, half * 0.55, half + 0.1];
      const y = [up, up + 0.42, up + 0.42, up];
      for (let k = 0; k < 3; k++) s.quad([x[k]!, y[k]!, c], [x[k + 1]!, y[k + 1]!, c], [x[k + 1]!, y[k + 1]!, a], [x[k]!, y[k]!, a], shine, 0, PICTURE.lids);
      for (const [z, d] of [[a, 1], [c, -1]] as const) for (const [q, r] of [[0, 1], [1, 2], [2, 3]] as const) {
        const f = [[x[q]!, top, z], [x[r]!, top, z], [x[r]!, y[r]!, z], [x[q]!, y[q]!, z]] as const;
        if (d > 0) s.quad(f[1], f[0], f[3], f[2], C.grey);
        else s.quad(f[0], f[1], f[2], f[3], C.grey);
      }
    }
    return;
  }
  // inner walls and floor
  const floor = deck - 2.2;
  const inside = rgb(look.cargo === 'coal' ? 0x2b2826 : 0x6d5a4d);
  s.quad([-half, floor, z1], [half, floor, z1], [half, floor, z0], [-half, floor, z0], inside, 0, PICTURE.hull);
  s.quad([-half, floor, z0], [-half, top, z0], [-half, top, z1], [-half, floor, z1], inside);
  s.quad([half, floor, z1], [half, top, z1], [half, top, z0], [half, floor, z0], inside);
  s.quad([-half, floor, z0], [half, floor, z0], [half, top, z0], [-half, top, z0], inside);
  s.quad([half, floor, z1], [-half, floor, z1], [-half, top, z1], [half, top, z1], inside);
  if (look.cargo === 'coal' || look.cargo === 'convoy') heaps(b, half - 0.1, z0 + 0.6, z1 - 0.6, floor, deck + 2.3, PICTURE.coal, rgb(0x9a9a9c), look.seed);
  if (look.cargo === 'gravel') heaps(b, half - 0.1, z0 + 0.6, z1 - 0.6, floor, deck + 1.7, PICTURE.gravel, rgb(0xc9b590), look.seed);
  if (look.cargo === 'containers') {
    const rnd = chance(look.seed);
    const [L, B, H] = [12.19, 2.44, 2.59];
    const bays = Math.floor(long / (L + 0.45));
    const from = mid - (bays * (L + 0.45)) / 2 + L / 2;
    for (let i = 0; i < bays; i++) for (let k = 0; k < 4; k++) {
      const high = 2 + (rnd() < 0.72 ? 1 : 0) - (rnd() < 0.12 ? 1 : 0);
      for (let h = 0; h < high; h++) {
        const [x, y, z] = [(k - 1.5) * (B + 0.03), floor + H * (h + 0.5), from + i * (L + 0.45)];
        if (y + H / 2 < top - 0.3) continue; // nobody sees it
        const colour = BOXES[Math.floor(rnd() * BOXES.length)]!;
        const twenty = rnd() < 0.3;
        for (const [len, at] of twenty ? ([[6.05, -3.06], [6.05, 3.06]] as const) : ([[L, 0]] as const)) {
          const c = twenty && at > 0 ? BOXES[Math.floor(rnd() * BOXES.length)]! : colour;
          house(s, x, y - H / 2, z + at, B, H, len, c, PICTURE.corrugated, PICTURE.doors);
        }
      }
    }
  }
}

/** The deck of a tanker: a low trunk, pipes along it, the cross pipes with their valves amidships, vents, a hose crane. */
function tanks(b: Built, z0: number, z1: number, deck: number, seed: number): void {
  const { shape: s, fine } = b;
  const [mid, long] = [(z0 + z1) / 2, z1 - z0];
  const paint = [rgb(0x6f7d74), C.deckRed, C.deckGreen][seed % 3]!;
  s.box(0, deck + 0.3, mid, 8.2, 0.6, long, paint);
  const y = deck + 0.6;
  const pipes = [C.white, C.white, C.yellow, C.grey, C.red];
  pipes.forEach((c, i) => bar(s, [-1.5 + i * 0.62, y + 0.5, z0 + 1.5], [-1.5 + i * 0.62, y + 0.5, z1 - 1.5], i > 2 ? 0.1 : 0.17, c));
  for (let z = z0 + 3; z < z1 - 2; z += 5.5) fine.box(-0.26, y + 0.17, z, 3, 0.34, 0.14, C.dark);
  // where the hoses are coupled
  for (let i = 0; i < 4; i++) {
    const z = mid - 2.7 + i * 1.8;
    bar(s, [-4.7, y + 0.75, z], [4.7, y + 0.75, z], 0.15, i % 2 ? C.white : C.grey);
    for (const x of [-4.7, 4.7]) bar(s, [x, y + 0.75, z], [x + Math.sign(x) * 0.12, y + 0.75, z], 0.27, C.steel);
    for (const x of [-3.4, 3.4]) {
      bar(fine, [x, y + 0.75, z], [x, y + 1.35, z], 0.05, C.dark);
      bar(fine, [x, y + 1.33, z], [x, y + 1.39, z], 0.24, C.red);
    }
  }
  s.box(0, y + 0.05, mid, 10.4, 0.1, 7.6, C.steel);
  const n = Math.round(long / 9);
  for (let i = 0; i < n; i++) {
    const z = z0 + ((i + 0.5) * long) / n;
    for (const x of [-3.2, 3.2]) {
      bar(s, [x, y, z], [x, y + 0.55, z], 0.42, C.grey);
      bar(s, [x, y + 0.55, z], [x, y + 0.62, z], 0.5, i % 2 ? C.white : C.yellow);
      bar(fine, [x + 0.7, y, z + 1.1], [x + 0.7, y + 1.7, z + 1.1], 0.07, C.white);
    }
    fine.box(2.1, y + 0.25, z, 0.9, 0.5, 0.7, [C.orange, C.blue, C.white][i % 3]!);
  }
  // hose crane
  const at = mid + 5.5;
  bar(s, [0, y, at], [0, y + 3.4, at], 0.22, C.yellow);
  bar(s, [0, y + 3.3, at], [0.5, y + 2.2, at - 6.4], 0.13, C.yellow);
  bar(fine, [0, y + 1.5, at], [0.25, y + 2.75, at - 3], 0.07, C.steel);
  // the gangway in the middle and its rails
  s.box(3.95, y + 0.05, mid, 0.7, 0.06, long - 3, C.grey);
  for (const x of [-4.1, 4.1]) rail(fine, [[x, y, z0 + 1], [x, y, mid - 4.4]], C.white), rail(fine, [[x, y, mid + 4.4], [x, y, z1 - 1]], C.white);
}

/** House, wheelhouse, car, boat, mast and flag; `z` = the front of the house, `y` = the deck. */
function quarters(b: Built, y: number, z: number, stern: number, seed: number, high: boolean): void {
  const { shape: s, fine } = b;
  const long = stern - 4.4 - z;
  const mid = z + long / 2;
  const roof = y + 2.35;
  house(s, 0, y, mid, 9, 2.35, long, C.white, PICTURE.cabins, PICTURE.cabins, 0.7, 1);
  slab(s, 0, roof, mid, 9.5, long + 0.6, C.white, 0.16);
  s.box(0, y + 0.12, mid, 9.06, 0.24, long + 0.06, C.blue);
  // the wheelhouse stands on a shaft so that the crew sees over the load
  const lift = high ? 2 : 0.35;
  const wz = z + 2.9;
  s.box(0, roof + 0.16 + lift / 2, wz, 3.2, lift, 3, C.white);
  const wy = roof + 0.16 + lift;
  s.box(0, wy + 0.42, wz, 5.6, 0.84, 4.2, C.white);
  house(s, 0, wy + 0.84, wz, 5.5, 1.35, 4.1, C.full, PICTURE.bridge, PICTURE.bridge, 0.5);
  slab(s, 0, wy + 2.19, wz, 6.5, 5.2, C.white, 0.2);
  const top = wy + 2.39;
  // radar, horn, aerials, search light
  bar(s, [0, top, wz + 0.4], [0, top + 2.6, wz + 0.4], 0.08, C.white);
  s.box(0, top + 1.2, wz + 0.1, 2.5, 0.16, 0.22, C.white);
  bar(s, [-0.9, top + 2.1, wz + 0.4], [0.9, top + 2.1, wz + 0.4], 0.04, C.white);
  for (const x of [-2.6, -2.2, 2.5]) bar(fine, [x, top, wz + 1.6], [x, top + 3.4, wz + 1.7], 0.025, C.white);
  bar(s, [1.5, top + 0.25, wz - 1.6], [1.5, top + 0.25, wz - 2.3], 0.13, C.grey);
  bar(s, [-1.6, top, wz - 1.8], [-1.6, top + 0.5, wz - 1.8], 0.17, C.dark);
  // the blue board on the starboard side
  s.box(3.35, wy + 1.4, wz - 0.4, 0.05, 1, 1, C.full, 0, PICTURE.blueBoard);
  person(s, 0.4, wy + 0.35, wz - 0.9, 0, 'leans', seed);
  // on the roof behind it
  const back = wz + 3.4;
  const deckTop = roof + 0.16;
  car(s, seed % 2 ? 1.6 : -1.4, deckTop, Math.min(back + 2.6, stern - 7.4), CARS[seed % CARS.length]!);
  bar(s, [-3.6, deckTop, back + 0.4], [-3.6, deckTop + 2.2, back + 0.4], 0.12, C.white);
  bar(s, [-3.6, deckTop + 2.2, back + 0.4], [-0.8, deckTop + 3, back + 2.8], 0.09, C.white);
  bar(s, [3.6, deckTop, stern - 6.4], [3.6, deckTop + 1.3, stern - 6.4], 0.2, C.dark);
  rail(fine, [[-4.6, deckTop, wz + 2.2], [-4.6, deckTop, stern - 4.6], [4.6, deckTop, stern - 4.6], [4.6, deckTop, wz + 2.2]], C.white, 0.95);
  // boxes with flowers, a table with chairs, washing on the line: people live here
  for (const x of [-2.4, 0, 2.4]) fine.box(x, deckTop + 0.14, z + 0.2, 1.3, 0.26, 0.3, C.wood), fine.box(x, deckTop + 0.36, z + 0.2, 1.2, 0.2, 0.26, [C.red, C.full, C.orange][seed % 3]!);
  if (seed % 3) [C.full, C.blue, C.red, C.cream, C.full].forEach((c, i) => fine.box(-1.8 + i * 0.75, deckTop + 1.35, stern - 5.2, 0.5, 0.7, 0.03, c)), bar(fine, [-2.4, deckTop + 1.72, stern - 5.2], [1.7, deckTop + 1.72, stern - 5.2], 0.012, C.rope);
  // the dinghy on its davits
  const by = y + 1.3;
  for (const [k, w] of [[0, 1.5], [0.35, 1.7]] as const) s.box(0, by + k, stern - 2.7, 3.9 - k, 0.35, w, k ? C.orange : C.white);
  for (const x of [-1.4, 1.4]) bar(s, [x, y, stern - 3.7], [x, y + 2.7, stern - 2.9], 0.07, C.white);
  winch(s, 0, y, stern - 1.6, C.steel);
  for (const x of [-3.4, 3.4]) bollards(s, x, y, stern - 3.2), bollards(s, x * 1.42, y - 0.1, z - 2.4);
  flag(s, 0, y + 0.6, stern - 0.35);
  for (const x of [-4.56, 4.56]) sign(s, Math.sign(x), 4.56, y + 1.2, z + long * 0.92, 0.72, 0.72, PICTURE.lifebuoy);
  b.lamps.push({ x: 0, y: top + 2.7, z: wz + 0.4, colour: [2.4, 2.4, 2.2] }, { x: 0, y: y + 2, z: stern - 0.4, colour: [1.6, 1.6, 1.5] }, { x: 3.1, y: wy + 0.7, z: wz - 2, colour: [0.1, 2, 0.45] }, { x: -3.1, y: wy + 0.7, z: wz - 2, colour: [2.2, 0.08, 0.05] });
  s.box(3.0, wy + 0.6, wz - 1.9, 0.3, 0.3, 0.5, C.green);
  s.box(-3.0, wy + 0.6, wz - 1.9, 0.3, 0.3, 0.5, C.red);
  b.solids.push({ x0: -4.6, x1: 4.6, y1: roof, z0: z, z1: stern - 4 }, { x0: -2.8, x1: 2.8, y1: top, z0: wz - 2.2, z1: wz + 2.2 });
}

/** The foredeck: winch, bollards, mast with the head light, anchors at the bow. */
function foredeck(b: Built, y: number, bow: number): void {
  const { shape: s, fine } = b;
  winch(s, 0, y + 0.55, bow + 7.4, C.steel);
  for (const x of [-2.9, 2.9]) bollards(s, x, y + 0.75, bow + 5.6), bollards(s, x * 1.45, y + 0.2, bow + 11.6);
  s.box(-1.6, y + 0.45, bow + 11, 1.3, 0.9, 1.6, C.white);
  s.box(1.8, y + 0.4, bow + 12, 1, 0.5, 1, C.steel);
  bar(s, [0, y + 0.8, bow + 4.6], [0, y + 6.4, bow + 4.6], 0.09, C.white);
  bar(s, [-0.8, y + 5.4, bow + 4.6], [0.8, y + 5.4, bow + 4.6], 0.04, C.white);
  bar(fine, [0, y + 6.2, bow + 4.6], [0, y + 1.6, bow + 0.6], 0.015, C.steel);
  bar(fine, [0, y + 6.2, bow + 4.6], [0, y + 0.5, bow + 13.6], 0.015, C.steel);
  for (const x of [-1, 1]) {
    // an anchor in its pocket
    s.box(x * 3.3, y + 0.55, bow + 2.4, 0.5, 0.9, 0.4, C.black);
    s.box(x * 3.35, y + 0.1, bow + 2.4, 0.4, 0.2, 1, C.black);
  }
  b.lamps.push({ x: 0, y: y + 6.5, z: bow + 4.6, colour: [2.6, 2.6, 2.4] });
}

export function barge(look: BargeLook): Built {
  if (look.cargo === 'convoy') return convoy(look);
  const b = start();
  const { shape: s, fine } = b;
  const { length } = look;
  const empty = look.cargo === 'empty' || (look.cargo === 'covers' && look.seed % 2 === 1);
  const deck = empty ? HIGH : LOW + (look.seed % 3) * 0.12;
  const [bow, stern] = [-length / 2, length / 2];
  const frame = ribs(length, deck);
  const [z0, z1] = [bow + 16, stern - 21.5];
  hull(s, frame, { under: C.antifouling, side: look.side, above: C.white, deck: [C.deckGreen, C.deckRed, C.steel][look.seed % 3]!, line: empty ? 1.9 : 0.12, open: look.cargo === 'tanker' ? undefined : { z0, z1, half: BEAM / 2 - 0.85 } });
  if (look.cargo === 'tanker') tanks(b, z0, z1, deck, look.seed);
  else hold(b, look, z0, z1, deck, BEAM / 2 - 0.85);
  foredeck(b, deck, bow);
  quarters(b, deck + 0.3, stern - 18, stern, look.seed, look.cargo === 'containers' || empty);
  // rubbing strake, side rails along the walkway, spare tyres, a bicycle, coiled ropes
  for (const x of [-1, 1]) {
    s.box(x * (BEAM / 2 + 0.04), deck - 0.12, (z0 + z1) / 2, 0.12, 0.2, z1 - z0 + 4, C.dark);
    if (look.cargo !== 'tanker') rail(fine, [[x * (BEAM / 2 - 0.08), deck, z0 - 1], [x * (BEAM / 2 - 0.08), deck, z1 + 2.6]], C.grey, 0.9, 6);
    for (let i = 0; i < 4; i++) bar(fine, [x * (BEAM / 2 + 0.02), deck - 0.5, bow + 22 + i * (length - 50) / 3], [x * (BEAM / 2 + 0.24), deck - 0.5, bow + 22 + i * (length - 50) / 3], 0.42, C.black);
  }
  // the name on the white of the bow, and with the port on the stern
  lettering(s, frame, bow + 8.7, bow + 14.3, deck + 0.5, deck + 1.12, look.name);
  sign(s, 1, BEAM / 2 + 0.1, deck + 0.42, stern - 14.2, 4.4, 0.55, look.home);
  sign(s, -1, BEAM / 2 + 0.1, deck + 0.42, stern - 14.2, 4.4, 0.55, look.home);
  fine.box(4.2, deck + 0.55, stern - 20, 0.06, 0.5, 1.5, C.blue);
  bar(fine, [-3.2, deck + 0.1, bow + 13.4], [-3.2, deck + 0.35, bow + 13.4], 0.5, C.rope);
  person(s, -4.2, deck, bow + 17 + (look.seed % 5) * 5, 1.2, 'stands', look.seed + 3);
  b.outlines.push(outline(frame));
  b.solids.push({ x0: -BEAM / 2, x1: BEAM / 2, y1: look.cargo === 'containers' ? deck + 5.2 : deck + 1.4, z0: bow + 14, z1: stern - 18 });
  return b;
}

/** Four lighters, two by two, before a push boat: 186 m. */
function convoy(look: BargeLook): Built {
  const b = start();
  const { shape: s, fine } = b;
  const { length } = look;
  const deck = LOW;
  const bow = -length / 2;
  const [L, B] = [76, BEAM];
  for (const row of [0, 1]) for (const side of [-1, 1]) {
    const [x, z] = [side * (B / 2 + 0.04), bow + L / 2 + row * (L + 0.3)];
    const was = s.at.clone();
    s.at.setPosition(x, 0, z);
    fine.at.copy(s.at);
    const half = B / 2;
    // a lighter is a box with a raked, blunt front
    const front = row === 0 ? [{ z: -L / 2, foot: half - 0.3, edge: half - 0.3, deck: deck + 0.5, above: 0.05 }, { z: -L / 2 + 3, foot: half - 0.02, edge: half, deck: deck + 0.35, above: 0.05 }] : [{ z: -L / 2, foot: half, edge: half, deck, above: 0.05 }];
    hull(s, [...front, ...[-24, -12, 0, 12, 24, L / 2].map((q): Rib => ({ z: q, foot: half, edge: half, deck, above: 0.05 }))], { under: C.antifouling, side: look.side, above: look.side, deck: C.steel, line: 0.1, open: { z0: -L / 2 + 6, z1: L / 2 - 4, half: half - 0.85 } });
    hold(b, { ...look, seed: look.seed + row * 2 + side }, -L / 2 + 6, L / 2 - 4, deck, half - 0.85);
    for (const q of [-L / 2 + 2.4, L / 2 - 2]) for (const e of [-3.6, 3.6]) bollards(s, e, deck + (q < 0 && row === 0 ? 0.35 : 0), q);
    if (row === 0) winch(s, 0, deck + 0.4, -L / 2 + 4, C.steel);
    s.at.copy(was);
    fine.at.copy(was);
  }
  // steel ropes across the couplings
  for (const x of [-7, -1.6, 1.6, 7]) bar(s, [x, deck + 0.6, bow + L - 2], [x + (x > 0 ? -1 : 1) * 1.2, deck + 0.6, bow + L + 2.4], 0.05, C.rope);
  // the push boat
  const [p0, p1] = [bow + 2 * L + 0.9, length / 2];
  const half = 5.6;
  const dk = 1.5;
  hull(s, [{ z: p0, foot: half - 0.4, edge: half - 0.4, deck: dk, above: 0.6 }, { z: p0 + 1.5, foot: half, edge: half, deck: dk, above: 0.6 }, { z: (p0 + p1) / 2, foot: half, edge: half, deck: dk, above: 0.6 }, { z: p1 - 2, foot: half, edge: half, deck: dk, above: 0.6 }, { z: p1, foot: half - 0.7, edge: half - 0.5, deck: dk, above: 0.6 }], { under: C.antifouling, side: C.blue, above: C.white, deck: C.deckGreen, line: 0.15 });
  for (const x of [-3.6, 3.6]) s.box(x, 1.9, p0 - 0.35, 1.1, 3.8, 0.7, C.black); // the knees it pushes with
  const mid = (p0 + p1) / 2;
  house(s, 0, dk, mid, 8.4, 2.5, 19, C.white, PICTURE.cabins, PICTURE.cabins, 0.7, 1);
  slab(s, 0, dk + 2.5, mid, 9, 19.8, C.white);
  house(s, 0, dk + 2.64, mid - 2, 7, 2.4, 10.5, C.white, PICTURE.cabins, PICTURE.cabins, 0.7);
  slab(s, 0, dk + 5.04, mid - 2, 7.6, 11.4, C.white);
  const wz = mid - 4.4;
  s.box(0, dk + 6, wz, 3.4, 1.7, 3.2, C.white);
  const wy = dk + 6.85;
  s.box(0, wy + 0.4, wz, 6, 0.8, 4.4, C.white);
  house(s, 0, wy + 0.8, wz, 5.9, 1.4, 4.3, C.full, PICTURE.bridge, PICTURE.bridge, 0.5);
  slab(s, 0, wy + 2.2, wz, 7, 5.4, C.white, 0.2);
  bar(s, [0, wy + 2.4, wz], [0, wy + 5.4, wz], 0.09, C.white);
  s.box(0, wy + 3.4, wz - 0.3, 3, 0.18, 0.24, C.white);
  for (const x of [-2.6, 2.6]) {
    s.box(x, dk + 6, mid + 5.6, 1.3, 2.6, 1.8, C.blue);
    bar(s, [x, dk + 7.2, mid + 5.6], [x, dk + 8, mid + 5.6], 0.26, C.black);
  }
  car(s, 0, dk + 2.64, mid + 7.6, CARS[look.seed % CARS.length]!);
  flag(s, 0, dk + 0.7, p1 - 0.5);
  rail(fine, [[-half + 0.1, dk, p0 + 1], [-half + 0.1, dk, p1 - 1.6]], C.white);
  rail(fine, [[half - 0.1, dk, p0 + 1], [half - 0.1, dk, p1 - 1.6]], C.white);
  rail(fine, [[-4.3, dk + 2.64, p1 - 6], [4.3, dk + 2.64, p1 - 6]], C.white);
  for (const x of [-1, 1]) sign(s, x, 4.52, dk + 2.52, mid + 3.5, 5.6, 0.7, look.name), sign(s, x, half + 0.14, dk + 0.02, p1 - 6, 4.4, 0.55, look.home);
  person(s, 2, dk + 2.64, p1 - 7, 0.4, 'stands', look.seed);
  b.lamps.push({ x: 0, y: wy + 5.5, z: wz, colour: [2.6, 2.6, 2.4] }, { x: -9, y: 3.4, z: bow + 1.5, colour: [2.2, 2.2, 2] }, { x: 9, y: 3.4, z: bow + 1.5, colour: [2.2, 2.2, 2] }, { x: 3.4, y: wy + 0.6, z: wz - 2, colour: [0.1, 2, 0.45] }, { x: -3.4, y: wy + 0.6, z: wz - 2, colour: [2.2, 0.08, 0.05] }, { x: 0, y: dk + 2, z: p1 - 0.4, colour: [1.6, 1.6, 1.5] });
  for (const x of [-9, 9]) bar(s, [x, deck, bow + 1.5], [x, 3.3, bow + 1.5], 0.05, C.white);
  b.solids.push({ x0: -B, x1: B, y1: deck + 1.4, z0: bow, z1: bow + 2 * L }, { x0: -half, x1: half, y1: dk + 5, z0: p0 - 0.6, z1: p1 });
  return b;
}
