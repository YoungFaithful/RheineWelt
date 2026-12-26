// The ships that carry people: the white day-trip ship with its saloons, sun deck and awning, and the party boat with
// two decks, strings of bulbs and guests who dance. No line's sign, funnel mark or flag: the operator's name is plain lettering.
import { rgb, type Rect, type Rgb } from '../../world/market/shape';
import { PICTURE } from './look';
import { bar, bollards, type Built, C, flag, house, hull, lettering, outline, person, type Pose, rail, type Rib, sign, slab, start, taper, winch } from './parts';

export const WHITE = { length: 76, beam: 11 };
export const PARTY = { length: 46, beam: 9 };

function ribs(length: number, beam: number, deck: number): Rib[] {
  const [bow, stern, half] = [-length / 2, length / 2, beam / 2];
  const list: Rib[] = [];
  for (const u of [0, 0.7, 1.8, 3.4, 5.5, 8, 11, 14.5]) {
    const up = Math.max(0, 1 - u / 14.5);
    list.push({ z: bow + u, edge: Math.max(0.35, taper(u + 0.15, 13, half, 1.75)), foot: Math.max(0.08, taper(u - 1.8, 15, half * 0.97, 1.5)), deck: deck + 0.9 * up ** 1.4, above: 0.35 + 0.75 * Math.min(1, up * 2) });
  }
  const n = Math.round((length - 24) / 9);
  for (let i = 1; i <= n; i++) list.push({ z: bow + 14.5 + ((length - 22.5) * i) / n, edge: half, foot: half * 0.98, deck, above: 0.3 });
  for (const u of [5.5, 3.4, 1.8, 0.7, 0]) list.push({ z: stern - u, edge: Math.max(1.9, taper(u + 0.3, 7.5, half, 2.1)), foot: Math.max(1, taper(u - 0.8, 9, half * 0.97, 1.9)), deck, above: 0.8 });
  return list;
}

const chance = (seed: number): (() => number) => {
  let v = seed * 104729 + 7;
  return () => (v = (v * 16807) % 2147483647) / 2147483647;
};

/** A string of bulbs that sags between two points. */
function bulbs(b: Built, a: readonly [number, number, number], c: readonly [number, number, number], colours: readonly Rgb[], glow: number, sag = 0.35, every = 0.8, lampEach = 3): void {
  const l = Math.hypot(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
  const n = Math.max(2, Math.round(l / every));
  let before = a;
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    const p = [a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t - sag * 4 * t * (1 - t), a[2] + (c[2] - a[2]) * t] as const;
    bar(b.fine, before, p, 0.012, C.black);
    before = p;
    const colour = colours[i % colours.length]!;
    b.shape.drop(p[0], p[1] - 0.08, p[2], 0.075, colour, glow);
    if (i % lampEach === 0) b.lamps.push({ x: p[0], y: p[1] - 0.08, z: p[2], colour: [colour[0] * 0.8, colour[1] * 0.62, colour[2] * 0.5] });
  }
}

function lights(b: Built, y: number, z: number, x: number, bow: number, stern: number, deck: number): void {
  b.lamps.push({ x: 0, y: y + 3.2, z, colour: [2.6, 2.6, 2.4] }, { x, y: y - 0.6, z: z - 1.4, colour: [0.1, 2, 0.45] }, { x: -x, y: y - 0.6, z: z - 1.4, colour: [2.2, 0.08, 0.05] }, { x: 0, y: deck + 2, z: stern - 0.4, colour: [1.6, 1.6, 1.5] });
  b.shape.box(x, y - 0.6, z - 1.3, 0.25, 0.3, 0.45, C.green);
  b.shape.box(-x, y - 0.6, z - 1.3, 0.25, 0.3, 0.45, C.red);
  bar(b.shape, [0, deck + 1, bow + 2.2], [0, deck + 4.6, bow + 2.2], 0.05, C.white);
}

/** Wheelhouse with its mast; `y` = the deck it stands on. */
function wheelhouse(b: Built, y: number, z: number, w: number): number {
  const { shape: s } = b;
  s.box(0, y + 0.45, z, w, 0.9, 3.2, C.white);
  house(s, 0, y + 0.9, z, w - 0.1, 1.3, 3.1, C.full, PICTURE.bridge, PICTURE.bridge, 0.5);
  slab(s, 0, y + 2.2, z, w + 0.9, 4.2, C.white, 0.18);
  bar(s, [0, y + 2.38, z], [0, y + 5.4, z + 0.4], 0.08, C.white);
  s.box(0, y + 3.4, z - 0.1, 2.1, 0.15, 0.2, C.white);
  bar(s, [-0.8, y + 4.4, z + 0.25], [0.8, y + 4.4, z + 0.25], 0.035, C.white);
  bar(s, [1.2, y + 2.6, z - 1.2], [1.2, y + 2.6, z - 1.9], 0.12, C.yellow);
  person(s, 0.3, y + 0.35, z - 0.6, 0, 'leans', 5);
  return y + 2.38;
}

export function whiteShip(name: Rect, home: Rect, operator: Rect, seed: number): Built {
  const b = start();
  const { shape: s, fine } = b;
  const { length, beam } = WHITE;
  const [bow, stern, half] = [-length / 2, length / 2, beam / 2];
  const deck = 1.45;
  const frame = ribs(length, beam, deck);
  hull(s, frame, { under: C.blue, side: C.white, above: C.white, deck: C.wood, deckRect: PICTURE.planks, line: 0.32 });
  // round windows and a thin line of paint along the hull
  for (const x of [-1, 1]) {
    s.box(x * (half + 0.02), 1.08, 2, 0.05, 0.3, length - 26, C.blue);
    for (let z = bow + 17; z < stern - 9; z += 3.1) bar(s, [x * (half - 0.05), 0.68, z], [x * (half + 0.03), 0.68, z], 0.17, C.dark);
  }
  // main deck: the long saloon with large panes
  const [m0, m1] = [bow + 12.5, stern - 5];
  const mid = (m0 + m1) / 2;
  house(s, 0, deck, mid, beam - 1.1, 2.55, m1 - m0, C.full, PICTURE.saloon, PICTURE.saloon, 1.7, 5);
  s.box(0, deck + 0.24, mid, beam - 1.04, 0.48, m1 - m0 + 0.06, C.white);
  const up = deck + 2.55;
  slab(s, 0, up, mid + 0.6, beam - 0.1, m1 - m0 + 3, C.white, 0.2);
  for (const x of [-1, 1]) s.box(x * (half - 0.04), up + 0.09, mid + 0.6, 0.06, 0.24, m1 - m0 + 3, C.blue);
  // upper deck: a shorter saloon, an open promenade round it
  const [u0, u1] = [bow + 19, stern - 21];
  const umid = (u0 + u1) / 2;
  const floor = up + 0.2;
  s.quad([-half + 0.15, floor + 0.01, m1 + 1.6], [half - 0.15, floor + 0.01, m1 + 1.6], [half - 0.15, floor + 0.01, m0 - 0.4], [-half + 0.15, floor + 0.01, m0 - 0.4], C.wood, 0, PICTURE.planks);
  house(s, 0, floor, umid, beam - 3, 2.4, u1 - u0, C.full, PICTURE.saloon, PICTURE.saloon, 1.5, 3);
  s.box(0, floor + 0.22, umid, beam - 2.94, 0.44, u1 - u0 + 0.06, C.white);
  const top = floor + 2.4;
  slab(s, 0, top, umid + 0.4, beam - 1.6, u1 - u0 + 2.6, C.white, 0.18);
  const sun = top + 0.18;
  s.quad([-half + 0.9, sun + 0.01, u1 + 1.5], [half - 0.9, sun + 0.01, u1 + 1.5], [half - 0.9, sun + 0.01, u0 - 0.7], [-half + 0.9, sun + 0.01, u0 - 0.7], C.wood, 0, PICTURE.planks);
  const roof = wheelhouse(b, sun, u0 + 2.2, 4.6);
  // the plain funnel, vents, rafts in their white drums
  s.box(0, sun + 1.4, umid + 3, 1.9, 2.8, 2.8, C.blue);
  s.box(0, sun + 2.95, umid + 3, 2, 0.34, 2.9, C.dark);
  for (const x of [-0.45, 0.45]) bar(s, [x, sun + 3, umid + 3], [x, sun + 3.7, umid + 3.3], 0.16, C.dark);
  for (const x of [-1, 1]) for (const z of [u0 + 6.6, u0 + 8.4]) bar(s, [x * 3.9, sun + 0.4, z - 0.6], [x * 3.9, sun + 0.4, z + 0.6], 0.32, C.white);
  // awnings on frames: one on the sun deck, one over the open stern of the upper deck
  const awning = (y: number, z0: number, z1: number, w: number): void => {
    const n = Math.round((z1 - z0) / 3);
    for (let i = 0; i < n; i++) {
      const [a, c] = [z0 + ((z1 - z0) * i) / n, z0 + ((z1 - z0) * (i + 1)) / n];
      for (const x of [1, -1]) {
        const e = [[0, y + 2.75, a], [0, y + 2.75, c], [(x * w) / 2, y + 2.35, c], [(x * w) / 2, y + 2.35, a]] as const;
        if (x > 0) s.quad(e[1], e[2], e[3], e[0], C.full, 0, PICTURE.tarpaulin), s.quad(e[2], e[1], e[0], e[3], C.cream);
        else s.quad(e[2], e[1], e[0], e[3], C.full, 0, PICTURE.tarpaulin), s.quad(e[1], e[2], e[3], e[0], C.cream);
      }
    }
    for (let i = 0; i <= n; i++) for (const x of [-1, 1]) bar(s, [(x * w) / 2, y, z0 + ((z1 - z0) * i) / n], [(x * w) / 2, y + 2.37, z0 + ((z1 - z0) * i) / n], 0.035, C.white);
    for (const x of [-1, 1]) bulbs(b, [(x * w) / 2, y + 2.33, z0], [(x * w) / 2, y + 2.33, z1], [rgb(0xfff0d0)], 7, 0, 1.5, 3);
  };
  awning(sun, umid + 6, u1 + 1, 8);
  awning(floor, u1 + 3, m1 + 0.8, 9.2);
  // rails
  const e = half - 0.12;
  const E = half - 0.9;
  rail(fine, [[-e, floor, m0 - 0.4], [e, floor, m0 - 0.4]]);
  for (const x of [-1, 1]) {
    rail(fine, [[x * e, floor, m0 - 0.4], [x * e, floor, m1 + 1.6]]);
    rail(fine, [[x * E, sun, u0 + 4.6], [x * E, sun, u1 + 1.5]]);
  }
  rail(fine, [[-e, floor, m1 + 1.6], [e, floor, m1 + 1.6]]);
  rail(fine, [[-E, sun, u1 + 1.5], [E, sun, u1 + 1.5]]);
  // benches, tables and passengers
  const rnd = chance(seed);
  const poses: Pose[] = ['stands', 'leans', 'cup', 'stands', 'leans'];
  const seats = (y: number, z0: number, z1: number, w: number, n: number): void => {
    for (let z = z0; z < z1; z += 2.4) for (const x of [-w / 2 + 1.1, w / 2 - 1.1]) {
      fine.box(x, y + 0.7, z, 1.5, 0.06, 0.8, C.wood);
      bar(fine, [x, y, z], [x, y + 0.7, z], 0.05, C.steel);
      for (const q of [-0.85, 0.85]) {
        fine.box(x, y + 0.42, z + q, 1.5, 0.06, 0.4, C.wood);
        for (const k of [-0.38, 0.38]) if (rnd() < 0.55) person(fine, x + k, y + 0.44, z + q, q > 0 ? 0 : Math.PI, 'sits', ++n);
      }
    }
  };
  seats(sun, umid + 7.4, u1 + 0.4, 8, seed * 40);
  seats(floor, u1 + 4.4, m1, 9, seed * 40 + 60);
  for (let i = 0; i < 26; i++) {
    const side = rnd() < 0.5 ? 1 : -1;
    const high = rnd() < 0.45;
    const z = high ? u0 + 9.5 + rnd() * (u1 - u0 - 9) : m0 + rnd() * (m1 - m0);
    person(fine, side * ((high ? E : e) - 0.35), high ? sun : floor, z, side * (-Math.PI / 2 + (rnd() - 0.5) * 0.9), poses[Math.floor(rnd() * poses.length)]!, seed * 40 + 120 + i);
  }
  // doors amidships, lifebuoys, lettering, bollards, winch, flag
  for (const x of [-1, 1]) {
    s.box(x * (half - 0.5), deck + 1.05, 1.5, 0.1, 2.1, 2.2, C.blue);
    for (const z of [m0 + 2, m0 + 9, mid + 9, mid + 16, m1 - 6]) sign(s, x, half - 0.02, floor + 0.15, z, 0.85, 0.85, PICTURE.lifebuoy);
    // boards at the rail: whose ship it is, and on the sun deck its name
    sign(s, x, half + 0.03, floor + 0.02, umid - 2, 9.6, 1.2, operator, 0, 0.35);
    sign(s, x, half - 0.82, sun + 0.05, u0 + 8.6, 6.4, 0.8, name, 0, 0.35);
    bollards(s, x * 3.9, deck, stern - 3.4);
    bollards(s, x * 2.6, deck + 0.35, bow + 6.6);
    bar(s, [x * (half + 0.2), 1.3, bow + 24], [x * (half + 0.2), 0.3, bow + 24], 0.22, C.dark);
    bar(s, [x * (half + 0.2), 1.3, stern - 18], [x * (half + 0.2), 0.3, stern - 18], 0.22, C.dark);
  }
  lettering(s, frame, bow + 8.05, bow + 10.95, deck - 0.1, deck + 0.38, name);
  s.quad([-1.6, 1.05, stern + 0.06], [1.6, 1.05, stern + 0.06], [1.6, 1.5, stern + 0.06], [-1.6, 1.5, stern + 0.06], C.full, 0, home);
  winch(s, 0, deck + 0.5, bow + 5.2, C.white);
  flag(s, 0, floor + 0.2, m1 + 1.7, 1.1);
  // strings of bulbs from the mast to bow and stern
  bulbs(b, [0, roof + 2.9, u0 + 2.6], [0, deck + 2.2, bow + 0.8], [rgb(0xfff0d0)], 7, 1, 1.1, 2);
  bulbs(b, [0, roof + 2.9, u0 + 2.6], [0, floor + 3, m1 + 1.6], [rgb(0xfff0d0)], 7, 0.6, 1.3, 2);
  lights(b, roof, u0 + 2.2, 2.6, bow, stern, deck);
  b.outlines.push(outline(frame));
  b.solids.push({ x0: -half + 0.5, x1: half - 0.5, y1: up, z0: m0, z1: m1 }, { x0: -half + 1.5, x1: half - 1.5, y1: top, z0: u0, z1: u1 });
  return b;
}

const PARTY_COLOURS = [0xff3a5e, 0x35c8ff, 0xffd23a, 0x6dff5a, 0xc05cff].map(rgb);

export function partyBoat(name: Rect, home: Rect, seed: number): Built {
  const b = start();
  const { shape: s, fine } = b;
  const { length, beam } = PARTY;
  const [bow, stern, half] = [-length / 2, length / 2, beam / 2];
  const deck = 1.25;
  const paint = [rgb(0x2c2a55), rgb(0x7a1f3a)][seed % 2]!;
  const frame = ribs(length, beam, deck);
  hull(s, frame, { under: C.black, side: paint, above: C.white, deck: C.wood, deckRect: PICTURE.planks, line: 0.2 });
  const [m0, m1] = [bow + 10.5, stern - 3.6];
  const mid = (m0 + m1) / 2;
  // the lower deck: a dance floor behind panes, lit in colours
  house(s, 0, deck, mid, beam - 0.9, 2.5, m1 - m0, C.full, PICTURE.saloon, PICTURE.saloon, 1.3, 3);
  s.box(0, deck + 0.26, mid, beam - 0.84, 0.52, m1 - m0 + 0.06, paint);
  for (const x of [-1, 1]) for (let i = 0; i < 9; i++) {
    const [z0, z1] = [m0 + ((m1 - m0) * i) / 9 + 0.35, m0 + ((m1 - m0) * (i + 1)) / 9 - 0.35];
    // curtains of coloured light behind the glass
    const c = PARTY_COLOURS[(i * 2 + seed) % 5]!;
    s.box(x * (half - 0.44), deck + 2.16, (z0 + z1) / 2, 0.05, 0.16, z1 - z0, c, 6);
  }
  const floor = deck + 2.7;
  slab(s, 0, deck + 2.5, mid, beam - 0.1, m1 - m0 + 2.4, C.white, 0.2);
  s.quad([-half + 0.15, floor + 0.01, m1 + 1.1], [half - 0.15, floor + 0.01, m1 + 1.1], [half - 0.15, floor + 0.01, m0 - 1.1], [-half + 0.15, floor + 0.01, m0 - 1.1], C.wood, 0, PICTURE.planks);
  const roof = wheelhouse(b, floor, m0 + 1.6, 3.6);
  // the upper deck: bar, loudspeakers, a roof on posts, bulbs all round
  const [t0, t1] = [m0 + 5.2, m1 - 1];
  slab(s, 0, floor + 2.65, (t0 + t1) / 2, beam - 1, t1 - t0, C.cream, 0.12);
  for (const x of [-1, 1]) for (let i = 0; i <= 5; i++) {
    const z = t0 + 0.2 + ((t1 - t0 - 0.4) * i) / 5;
    bar(s, [x * (half - 0.65), floor, z], [x * (half - 0.65), floor + 2.66, z], 0.045, C.white);
  }
  s.box(0, floor + 0.55, t0 + 0.9, 3.6, 1.1, 0.7, paint);
  s.box(0, floor + 1.13, t0 + 0.9, 3.8, 0.07, 0.9, C.wood);
  for (const x of [-2.9, 2.9]) for (const y of [0.45, 1.25]) {
    s.box(x, floor + y, t0 + 0.9, 0.75, 0.78, 0.7, C.black);
    bar(fine, [x, floor + y, t0 + 1.26], [x, floor + y, t0 + 1.3], 0.27, C.steel);
  }
  const e = half - 0.12;
  for (const x of [-1, 1]) {
    rail(fine, [[x * e, floor, m0 - 1.1], [x * e, floor, m1 + 1.1]]);
    bulbs(b, [x * (half - 0.45), floor + 2.6, t0], [x * (half - 0.45), floor + 2.6, t1], PARTY_COLOURS, 8, 0, 0.7, 2);
    bulbs(b, [x * e, floor + 1.02, m0 - 1], [x * e, floor + 1.02, m1 + 1], [rgb(0xffe2a8)], 8, 0, 0.9, 3);
    bulbs(b, [0, roof + 2.9, m0 + 2], [x * 1.4, deck + 2, bow + 1.4], PARTY_COLOURS, 8, 0.7, 0.8, 2);
    sign(s, x, half - 0.02, floor + 0.2, mid + 6, 0.7, 0.7, PICTURE.lifebuoy);
    // a line of blue light along the hull
    s.box(x * (half + 0.03), deck - 0.1, mid, 0.05, 0.08, m1 - m0, rgb(0x4a8cff), 8);
  }
  for (const z of [t0 + 3, t0 + 7, t0 + 11, t0 + 15]) if (z < t1) bulbs(b, [-half + 0.7, floor + 2.6, z], [half - 0.7, floor + 2.6, z], PARTY_COLOURS, 8, 0.25, 0.7, 2);
  bulbs(b, [0, roof + 2.9, m0 + 2], [0, floor + 2.9, m1 + 0.8], PARTY_COLOURS, 8, 0.4, 0.8, 2);
  rail(fine, [[-e, floor, m1 + 1.1], [e, floor, m1 + 1.1]]);
  rail(fine, [[-e, floor, m0 - 1.1], [e, floor, m0 - 1.1]]);
  lettering(s, frame, bow + 5.55, bow + 7.95, deck + 0.2, deck + 0.6, name);
  s.quad([-1.4, 1, stern + 0.06], [1.4, 1, stern + 0.06], [1.4, 1.4, stern + 0.06], [-1.4, 1.4, stern + 0.06], C.full, 0, home);
  flag(s, 0, deck + 0.8, stern - 0.3, 0.9);
  winch(s, 0, deck + 0.4, bow + 4.6, C.white);
  for (const x of [-1, 1]) bollards(s, x * 3.1, deck, stern - 2.6);
  // guests: some at the rail, the others dance in two groups
  const rnd = chance(seed + 3);
  for (let i = 0; i < 16; i++) {
    const side = i % 2 ? 1 : -1;
    person(fine, side * (e - 0.35), floor, t0 + 1.5 + rnd() * (m1 - t0 - 1), side * (-Math.PI / 2 + (rnd() - 0.5)), (['leans', 'cup', 'stands', 'cup'] as const)[i % 4]!, seed * 50 + i);
  }
  const groups = [start().shape, start().shape];
  for (let i = 0; i < 38; i++) {
    const [x, z] = [(rnd() - 0.5) * (beam - 3), t0 + 2.2 + rnd() * (t1 - t0 - 3)];
    person(groups[i % 2]!, x, floor, z, rnd() * 6.3, (['claps', 'cheers', 'cup', 'claps', 'stands'] as const)[i % 5]!, seed * 50 + 20 + i);
  }
  b.dancers.push(...groups);
  lights(b, roof, m0 + 1.6, 2, bow, stern, deck);
  b.outlines.push(outline(frame));
  b.solids.push({ x0: -half + 0.4, x1: half - 0.4, y1: deck + 2.5, z0: m0, z1: m1 }, { x0: -1.9, x1: 1.9, y1: roof, z0: m0, z1: m0 + 3.4 });
  return b;
}
