// The bridge with the glass pavilion: deck of planks with its white cubes, the house on the water, the low platform with its
// stair and striped poles. Built in the frame of the bridge: x along it, z across, y above the sea. Every part returns what of it
// is solid; the floors are in tile.ts.
import type { BoxCollision } from '../../core/types';
import type { Form } from '../boulevard/form';
import { paint } from '../boulevard/look';
import type { Paint, V } from '../riverside/shape';
import { deckAt, DOOR_HIGH, edgeOfPlanks, HOUSE_FLOOR, joints, LEDGES, PAVILION as P, PAVILION_AXIS as AXIS, railings } from './plan';

const PLANKS = paint('planks', '#b39f92');
const DARK_PLANKS = paint('planks', '#8b7a70');
const NEW_PLANKS = paint('planks', '#c0a797');
const CONCRETE = paint('stucco', '#a5a299');
const WET = paint('stucco', '#6f6e64');
const UNDER = paint('stucco', '#6a6862');
const STEEL = paint('plain', '#7d8486');
const DARK = paint('plain', '#3a4043');
const RAIL = paint('plain', '#aab0b0');
const WHITE = paint('plain', '#f2f2ee');
const BAND = paint('stucco', '#dcdad2');
const SLOT = paint('plain', '#4b4c49');
const BLIND = paint('plain', '#d9ddd4');
const CORE = paint('plain', '#8a5242');
const ROOM = paint('plain', '#b3a890');
const FLOOR = paint('wood', '#7a6a5c');
const RED = paint('plain', '#b3251d');
const LATTICE = paint('plain', '#54595a');
const CANVAS = paint('stucco', '#d8cdbf');

const inFrame = (f: Form, what: () => void): void => f.at(AXIS.a[0], 0, AXIS.a[1], AXIS.turn, what);
function solid(out: BoxCollision[], s0: number, s1: number, o0: number, o1: number, y0: number, y1: number): void {
  const [x, z] = AXIS.at((s0 + s1) / 2, (o0 + o1) / 2);
  out.push({ x, z, y0, y1, hx: (s1 - s0) / 2, hz: (o1 - o0) / 2, rotation: AXIS.turn });
}

/** Level boards between two lines across the bridge: `along` = they lie along it, else across. */
function boards(f: Form, s0: number, s1: number, [a0, b0]: readonly [number, number], [a1, b1]: readonly [number, number], y: readonly [number, number], p: Paint, along = false): void {
  const c: V[] = [[s0, y[0], a0], [s0, y[0], b0], [s1, y[1], b1], [s1, y[1], a1]];
  const uv = c.map(([s, , o]) => (along ? [o / p.size, s / p.size] : [s / p.size, o / p.size]));
  f.tri(c[0]!, c[1]!, c[2]!, p, 0, [...uv[0]!, ...uv[1]!, ...uv[2]!]);
  f.tri(c[0]!, c[2]!, c[3]!, p, 0, [...uv[0]!, ...uv[2]!, ...uv[3]!]);
}

/** Length of a pane of the railing, and its height. */
const PANE = 2.45;
const HIGH = 1.15;
/** How thick the edge of the deck looks, and how far its body reaches down in the middle. */
const RIM = 0.5;
const BODY = 1.15;

export function buildDeck(f: Form): BoxCollision[] {
  const { deck, cubes, piers, water, house } = P;
  const [south, north] = deck.edges;
  const solids: BoxCollision[] = [];
  const s = joints(deck.from, deck.to, 2.4);
  inFrame(f, () => {
    for (let i = 0; i + 1 < s.length; i++) {
      const [a, b] = [s[i]!, s[i + 1]!];
      const y = [deckAt(a), deckAt(b)] as const;
      const line = (side: 'south' | 'north'): readonly [number, number] => [edgeOfPlanks(side, a), edgeOfPlanks(side, b)];
      const [l, r] = [line('south'), line('north')];
      boards(f, a, b, [l[0], r[0]], [l[1], r[1]], y, PLANKS);
      // on the quay the planks across go on to both edges
      const quay = (b + a) / 2 < 5;
      for (const [from, edge, n] of [[l, south, 0], [r, north, 1]] as const) {
        if (quay) {
          boards(f, a, b, [from[0], edge], [from[1], edge], y, PLANKS);
          continue;
        }
        // strips of planks along the deck, each a little lower than the one before
        let [was, low] = [[from[0], from[1]] as [number, number], 0];
        for (const [share, down] of LEDGES) {
          const to: [number, number] = [from[0] + (edge - from[0]) * share, from[1] + (edge - from[1]) * share];
          f.quad([a, y[0] - low, was[0]], [b, y[1] - low, was[1]], [b, y[1] - down, was[1]], [a, y[0] - down, was[0]], DARK);
          boards(f, a, b, [was[0], to[0]], [was[1], to[1]], [y[0] - down, y[1] - down], DARK_PLANKS, true);
          [was, low] = [to, down];
        }
        // the edge and the body below it
        const out = n ? 1 : -1;
        const foot = edge - out * 1.9;
        f.quad([a, y[0] - 0.18, edge], [b, y[1] - 0.18, edge], [b, y[1] - RIM, edge], [a, y[0] - RIM, edge], STEEL);
        f.quad([a, y[0] - RIM, edge], [b, y[1] - RIM, edge], [b, y[1] - BODY, foot], [a, y[0] - BODY, foot], UNDER);
      }
      if (!quay) f.quad([a, y[0] - BODY, south + 1.9], [b, y[1] - BODY, south + 1.9], [b, y[1] - BODY, north - 1.9], [a, y[0] - BODY, north - 1.9], UNDER);
    }
    // a white line of light strips where the planks meet the quay, at a slant
    f.quad([-2, deckAt(0) + 0.012, 5.2], [-1.7, deckAt(0) + 0.012, 5.2], [1.95, deckAt(0) + 0.012, -5.9], [1.65, deckAt(0) + 0.012, -5.9], WHITE);
    const k = cubes.size;
    for (const [at, o] of [...cubes.south, ...cubes.north]) {
      const y = deckAt(at);
      f.box(at, y - 0.02, o, k, k + 0.09, k, WHITE);
      solid(solids, at - k / 2, at + k / 2, o - k / 2, o + k / 2, y - 0.2, y + k + 0.07);
    }
    for (const { s: at, o: [o0, o1], long } of piers) {
      f.block(at - long / 2, at + long / 2, o0, o1, [water - 1.5, water - 1.5], [deckAt(at) - BODY + 0.02, deckAt(at) - BODY + 0.02], CONCRETE, 'ut');
      f.block(at - long / 2 - 0.01, at + long / 2 + 0.01, o0 - 0.01, o1 + 0.01, [water - 1.5, water - 1.5], [water + 0.55, water + 0.55], WET, 'ut');
      solid(solids, at - long / 2, at + long / 2, o0, o1, water - 3, deckAt(at) - BODY);
    }
    // bollards across both ends
    for (let i = 0; i < 6; i++) for (const at of [5.9 - i * 0.43, 145.4]) {
      const o = at > 100 ? -4.6 + i * 1.75 : -4.6 + i * 1.5;
      f.turned(at, o, [[0.05, deckAt(at)], [0.05, deckAt(at) + 0.95], [0, deckAt(at) + 0.97]], 8, STEEL);
      solid(solids, at - 0.07, at + 0.07, o - 0.07, o + 0.07, deckAt(at) - 0.1, deckAt(at) + 0.95);
    }
    // railing of glass between thin posts
    for (const { o, from, to } of railings()) {
      const p = joints(from, to, PANE);
      const foot = (x: number): number => deckAt(x) - 0.18;
      p.forEach((x, i) => {
        f.box(x, foot(x) - 0.25, o, 0.045, HIGH + 0.25, 0.07, RAIL);
        if (!i) return;
        const was = p[i - 1]!;
        f.block(was, x, o - 0.022, o + 0.022, [foot(was) + HIGH, foot(x) + HIGH], [foot(was) + HIGH + 0.035, foot(x) + HIGH + 0.035], RAIL, 'lr');
        if (i % 2 === 0 || i === p.length - 1) {
          const back = p[i - (i % 2 === 0 ? 2 : 1)]!;
          solid(solids, back, x, o - 0.06, o + 0.06, Math.min(foot(back), foot(x)) - 0.3, Math.max(foot(back), foot(x)) + HIGH);
        }
      });
    }
    // the way into the house: a dark floor between two plates
    const [d0, d1] = house.door;
    const sill = deckAt((d0 + d1) / 2);
    const end = edgeOfPlanks('south', d0);
    f.block(d0, d1, house.o[1], end, [sill - 0.4, sill - 0.4], [sill + 0.015, sill + 0.015], DARK, '');
    for (const x of [d0, d1]) {
      f.box(x, sill - 0.4, (house.o[1] + end) / 2, 0.08, 1.6, end - house.o[1], RAIL, '');
      solid(solids, x - 0.08, x + 0.08, house.o[1], end, sill - 0.4, sill + 1.2);
    }
  });
  return solids;
}

/** The panes of the deck's railing. */
export function buildDeckGlass(f: Form): BoxCollision[] {
  inFrame(f, () => {
    for (const { o, from, to } of railings()) {
      const p = joints(from, to, PANE);
      for (let i = 1; i < p.length; i++) {
        const [a, b] = [p[i - 1]! + 0.03, p[i]! - 0.03];
        f.quad([a, deckAt(a) - 0.12, o], [b, deckAt(b) - 0.12, o], [b, deckAt(b) - 0.18 + HIGH, o], [a, deckAt(a) - 0.18 + HIGH, o], RAIL);
      }
    }
  });
  return [];
}

/** Thickness of the glass walls for who walks into them. */
const WALL = 0.25;
const BANDS = 8;
/** Distance between the thin blades before the glass. */
const BLADE = 0.34;
/** The four sides of the house: from corner to corner seen from outside, with the way out. */
function sides(inset = 0): { a: V; b: V; out: readonly [number, number]; long: number; door: boolean }[] {
  const { s: [s0, s1], o: [o0, o1] } = P.house;
  const [a, b, c, d] = [[s0 + inset, 0, o1 - inset], [s1 - inset, 0, o1 - inset], [s1 - inset, 0, o0 + inset], [s0 + inset, 0, o0 + inset]] as const;
  return [
    { a, b, out: [0, 1], long: b[0] - a[0], door: true },
    { a: b, b: c, out: [1, 0], long: b[2] - c[2], door: false },
    { a: c, b: d, out: [0, -1], long: c[0] - d[0], door: false },
    { a: d, b: a, out: [-1, 0], long: a[2] - d[2], door: false },
  ];
}

export function buildHouse(f: Form): BoxCollision[] {
  const { house: h, water } = P;
  const [[s0, s1], [o0, o1]] = [h.s, h.o];
  const solids: BoxCollision[] = [];
  const middle = (h.glass + h.eaves) / 2 + 0.1;
  inFrame(f, () => {
    const foot = water + 0.55;
    const band = (h.glass - foot) / BANDS;
    f.block(s0 + 0.3, s1 - 0.3, o0 + 0.3, o1 - 0.3, [water - 1.5, water - 1.5], [h.glass, h.glass], SLOT, 'u');
    for (let i = 0; i < BANDS; i++) {
      // boards that lean out over the next one below
      const [y0, y1] = [foot + i * band, foot + (i + 1) * band - 0.09];
      const [low, high] = [0.02, 0.2];
      for (const { a, b, out } of sides()) {
        const at = (c: V, y: number, back: number): V => [c[0] - out[0] * back, y, c[2] - out[1] * back];
        f.quad(at(a, y0, low), at(b, y0, low), at(b, y1, high), at(a, y1, high), BAND);
        f.quad(at(a, y0, 0.3), at(b, y0, 0.3), at(b, y0, low), at(a, y0, low), CONCRETE);
      }
    }
    // glass storeys: rooms behind, posts, a beam at half height, blades
    f.block(s0 + 0.15, s1 - 0.15, o0 + 0.15, o1 - 0.15, [h.glass - 0.02, h.glass - 0.02], [h.glass + HOUSE_FLOOR, h.glass + HOUSE_FLOOR], DARK, 'u', 0.7, FLOOR);
    f.block(s0 + 0.5, s1 - 0.5, o0 + 0.5, o1 - 0.5, [middle - 0.3, middle - 0.3], [middle, middle], ROOM, '', 1, FLOOR);
    f.block(s0 + 4.6, s0 + 9.4, o0 + 4.2, o0 + 10.2, [h.glass, h.glass], [h.eaves - 0.5, h.eaves - 0.5], CORE, 'u', 0.8);
    // lamps below both ceilings, two rows round the core
    for (const y of [middle - 0.36, h.eaves - 0.5]) for (const z of [o0 + 2.2, o1 - 2.2]) for (let x = s0 + 2.5; x < s1 - 1.5; x += 3) f.box(x, y, z, 1.8, 0.05, 0.16, WHITE, '', 1);
    for (const { a, b, out, long, door } of sides(0.06)) {
      const u = [(b[0] - a[0]) / long, (b[2] - a[2]) / long] as const;
      const p = (t: number, y: number, back = 0): V => [a[0] + u[0] * t - out[0] * back, y, a[2] + u[1] * t - out[1] * back];
      const bar = (t0: number, t1: number, y0: number, y1: number, deep: number, c: Paint): void => {
        f.quad(p(t0, y0), p(t1, y0), p(t1, y1), p(t0, y1), c);
        f.quad(p(t0, y1), p(t1, y1), p(t1, y1, deep), p(t0, y1, deep), c);
        f.quad(p(t0, y0, deep), p(t1, y0, deep), p(t1, y0), p(t0, y0), c);
      };
      const [d0, d1] = [h.door[0] - s0, h.door[1] - s0];
      const head = deckAt((h.door[0] + h.door[1]) / 2) + DOOR_HIGH;
      const n = 8;
      for (let i = 0; i <= n; i++) {
        const t = (long * i) / n;
        const w = i % n ? 0.05 : 0.09;
        // none stands in the open door
        const y0 = door && t > d0 + 0.1 && t < d1 - 0.1 ? head : h.glass;
        f.quad(p(Math.max(0, t - w), y0), p(Math.min(long, t + w), y0), p(Math.min(long, t + w), h.eaves), p(Math.max(0, t - w), h.eaves), DARK);
        for (const q of [Math.max(0, t - w), Math.min(long, t + w)]) f.quad(p(q, y0), p(q, y0, 0.3), p(q, h.eaves, 0.3), p(q, h.eaves), DARK);
      }
      if (door) {
        for (const t of [d0, d1]) for (const q of [t - 0.05, t + 0.05]) f.quad(p(q, h.glass), p(q, h.glass, 0.3), p(q, head, 0.3), p(q, head), DARK);
        for (const t of [d0, d1]) f.quad(p(t - 0.05, h.glass), p(t + 0.05, h.glass), p(t + 0.05, head), p(t - 0.05, head), DARK);
        bar(d0, d1, head, head + 0.1, 0.3, DARK);
      }
      bar(0, long, middle - 0.16, middle + 0.16, 0.3, DARK);
      bar(0, long, h.eaves - 0.16, h.eaves, 0.3, RAIL);
      bar(0, long, h.glass - 0.03, h.glass + 0.1, 0.3, RAIL);
      // closer blades in white before half of the lower storey, as sun shades
      for (let y = h.glass + BLADE; y < h.eaves - 0.25; y += BLADE) {
        if (Math.abs(y - middle) < 0.25) continue;
        const gaps = door && y < head ? [[0, d0], [d1, long]] as const : [[0, long]] as const;
        for (const [t0, t1] of gaps) bar(t0, t1, y - 0.02, y + 0.02, 0.14, RAIL);
      }
      for (let y = middle - 1.25; y < middle - 0.2; y += 0.17) bar(door ? d1 + 0.1 : long * 0.5, long - 0.1, y, y + 0.12, 0.05, BAND);
    }
    // the flat pyramid of the roof: bars over the glass, blinds in nine fields below it
    const [ms, mo] = [(s0 + s1) / 2, (o0 + o1) / 2];
    const half = (s1 - s0) / 2;
    const roof = (x: number, z: number): number => h.top - ((h.top - h.eaves) * Math.max(Math.abs(x - ms), Math.abs(z - mo))) / half;
    const across = (x0: number, z0: number, x1: number, z1: number, r: number): void => f.rod([x0, roof(x0, z0) + 0.05, z0], [x1, roof(x1, z1) + 0.05, z1], r, RAIL, 4);
    for (let i = 0; i <= 12; i++) {
      const k = -half + (2 * half * i) / 12;
      const r = i % 4 ? 0.035 : 0.06;
      // a bar is level between the two ridges and falls outside of them
      const m = Math.abs(k);
      for (const [p, q] of [[-half, -m], [-m, m], [m, half]] as const) if (q - p > 0.05) {
        across(ms + k, mo + p, ms + k, mo + q, r);
        across(ms + p, mo + k, ms + q, mo + k, r);
      }
    }
    for (const e of [-1, 1]) for (const g of [-1, 1]) across(ms, mo, ms + e * half, mo + g * half, 0.06);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
      const [x, z] = [ms - half + ((i + 0.5) * 2 * half) / 3, mo - half + ((j + 0.5) * 2 * half) / 3];
      f.box(x, h.eaves - 0.42, z, half * 0.5, 0.04, half * 0.5, BLIND, '', 0.7);
    }
    f.box(s0 + 3.6, h.eaves + 0.12, o1 - 1.1, 1.3, 0.55, 0.85, WHITE);
    // a walkway of grating round the foot
    const w = water + 0.5;
    for (const { a, b, out, long } of sides()) {
      const u = [(b[0] - a[0]) / long, (b[2] - a[2]) / long] as const;
      const p = (t: number, off: number, y = w): V => [a[0] + u[0] * t + out[0] * off, y, a[2] + u[1] * t + out[1] * off];
      for (const off of [0.08, 1.25]) f.rod(p(-off, off), p(long + off, off), 0.05, CANVAS, 4);
      for (let t = 0; t <= long + 0.01; t += long / 14) f.rod(p(t, 0), p(t, 1.25), 0.035, CANVAS, 4);
      for (const t of [0, long]) f.rod(p(t, 0), p(t + (t ? 1.25 : -1.25), 1.25), 0.035, CANVAS, 4);
    }
  });
  // one walks in: a floor, four walls with the door left open, the core, the roof
  solid(solids, s0, s1, o0, o1, water - 2, h.glass + HOUSE_FLOOR - 0.03);
  solid(solids, s0, s1, o0, o1, h.eaves, h.eaves + 0.2);
  for (const [a, b, c, d] of [[s0, s0 + WALL, o0, o1], [s1 - WALL, s1, o0, o1], [s0, s1, o0, o0 + WALL], [s0, h.door[0], o1 - WALL, o1], [h.door[1], s1, o1 - WALL, o1]] as const) solid(solids, a, b, c, d, h.glass, h.eaves);
  solid(solids, s0 + 4.6, s0 + 9.4, o0 + 4.2, o0 + 10.2, h.glass, h.eaves);
  return solids;
}

export function buildHouseGlass(f: Form): BoxCollision[] {
  const { house: h } = P;
  inFrame(f, () => {
    const head = deckAt((h.door[0] + h.door[1]) / 2) + DOOR_HIGH;
    for (const { a, b, door } of sides(0.16)) {
      const pane = (x0: number, z0: number, x1: number, z1: number, y0: number): void => f.quad([x0, y0, z0], [x1, y0, z1], [x1, h.eaves, z1], [x0, h.eaves, z0], RAIL);
      if (!door) pane(a[0], a[2], b[0], b[2], h.glass);
      else {
        pane(a[0], a[2], h.door[0], a[2], h.glass);
        pane(h.door[0], a[2], h.door[1], a[2], head);
        pane(h.door[1], a[2], b[0], b[2], h.glass);
      }
    }
    const [ms, mo] = [(h.s[0] + h.s[1]) / 2, (h.o[0] + h.o[1]) / 2];
    for (const { a, b } of sides(0.05)) f.tri([a[0], h.eaves, a[2]], [b[0], h.eaves, b[2]], [ms, h.top, mo], RAIL);
  });
  return [];
}

export function buildPlatform(f: Form): BoxCollision[] {
  const { platform: p, stair, water } = P;
  const [[s0, s1], [o0, o1]] = [p.s, p.o];
  const { y, stone, bench } = p;
  const solids: BoxCollision[] = [];
  inFrame(f, () => {
    f.block(s0, s1, o0, o1, [water - 0.35, water - 0.35], [y - 0.01, y - 0.01], CONCRETE, 't');
    f.block(s0 - 0.01, s1 + 0.01, o0 - 0.01, o1 + 0.01, [water - 0.35, water - 0.35], [water + 0.25, water + 0.25], WET, 'ut');
    f.quad([s0, y, o0], [s0, y, o1], [stone, y, o1], [stone, y, o0], CONCRETE);
    boards(f, stone, s1, [o0, o1], [o0, o1], [y, y], NEW_PLANKS);
    f.block(s1 - 0.95, s1 - 0.8, o0, o1, [y, y], [y + 0.05, y + 0.05], NEW_PLANKS);
    f.block(stone, s1, o1, o1 + bench, [y - 0.95, y - 0.95], [y - 0.45, y - 0.45], NEW_PLANKS, '');
    // lattice of thin upright bars round its outer sides
    const lattice = (a: V, b: V): void => {
      const long = Math.hypot(b[0] - a[0], b[2] - a[2]);
      const at = (t: number, h: number): V => [a[0] + ((b[0] - a[0]) * t) / long, y + h, a[2] + ((b[2] - a[2]) * t) / long];
      f.rod(at(0, 1.08), at(long, 1.08), 0.025, LATTICE, 4);
      f.rod(at(0, 0.1), at(long, 0.1), 0.018, LATTICE, 4);
      const n = Math.round(long / 0.13);
      for (let i = 0; i <= n; i++) f.rod(at((i * long) / n, i % 15 ? 0.1 : 0), at((i * long) / n, 1.08), i % 15 ? 0.008 : 0.025, LATTICE, 3);
      solid(solids, Math.min(a[0], b[0]) - 0.05, Math.max(a[0], b[0]) + 0.05, Math.min(a[2], b[2]) - 0.05, Math.max(a[2], b[2]) + 0.05, y - 0.2, y + 1.1);
    };
    lattice([s0 + 0.08, 0, o0], [s0 + 0.08, 0, o1 - 0.08]);
    lattice([s0 + 0.08, 0, o1 - 0.08], [s1 - 0.08, 0, o1 - 0.08]);
    lattice([s1 - 0.08, 0, o1 - 0.08], [s1 - 0.08, 0, o0]);
    solid(solids, s0, s1, o0, o1, water - 2, y - 0.05);
    solid(solids, stone, s1, o1, o1 + bench, y - 0.95, y - 0.5);
    // the poles it is held by, striped red and white
    p.poles.forEach(([x, z], i) => {
      const [from, n, piece] = [water - 1, 20, 0.34];
      for (let k = 0; k < n; k++) f.rod([x, from + k * piece, z], [x, from + (k + 1) * piece, z], 0.055, k % 2 ? WHITE : RED, 6);
      if (i === 6) f.turned(x, z, [[0.16, from + n * piece], [0.16, from + n * piece + 0.3], [0, from + n * piece + 0.36]], 8, RED);
      solid(solids, x - 0.07, x + 0.07, z - 0.07, z + 0.07, water - 1, from + n * piece);
    });
    // loungers in two columns
    for (const [x, from] of [[48.2, 8.6], [52.7, 10.4]] as const) for (let z = from; z < 27.5; z += 1.25) {
      f.box(x, y, z, 2.1, 0.3, 0.75, CANVAS);
      f.quad([x + 0.4, y + 0.3, z - 0.37], [x + 0.4, y + 0.3, z + 0.37], [x + 1.1, y + 0.72, z + 0.37], [x + 1.1, y + 0.72, z - 0.37], CANVAS);
      solid(solids, x - 1, x + 1, z - 0.37, z + 0.37, y - 0.1, y + 0.35);
    }
    // the stair: open steps between two plates of steel that stand up over the deck
    const head = deckAt((stair.s[0] + stair.s[1]) / 2);
    const [a, b] = stair.o;
    const [e0, e1] = stair.s;
    const slope = (z: number): number => (z < a ? head : head + ((y - head) * (z - a)) / (b - a));
    for (let i = 0; i < stair.steps; i++) {
      const z = a + ((b - a) * (i + 0.5)) / stair.steps;
      f.box((e0 + e1) / 2, slope(z) - 0.05, z, e1 - e0, 0.045, ((b - a) / stair.steps) * 0.78, STEEL, '');
    }
    const plate = [stair.plates, a, ...joints(a, b, 2.1).slice(1)];
    for (const x of [e0, e1]) for (let i = 0; i + 1 < plate.length; i++) {
      const [z0, z1] = [plate[i]!, plate[i + 1]!];
      const [low, high] = [(z: number): number => slope(z) - (z < a ? 0 : 0.3), (z: number): number => slope(z) + 1.05];
      for (const q of [x - 0.03, x + 0.03]) f.quad([q, low(z0), z0], [q, low(z1), z1], [q, high(z1), z1], [q, high(z0), z0], STEEL);
      f.quad([x - 0.06, high(z0), z0], [x + 0.06, high(z0), z0], [x + 0.06, high(z1), z1], [x - 0.06, high(z1), z1], RAIL);
      // a seam where two sheets meet
      f.quad([x - 0.045, low(z1), z1], [x + 0.045, low(z1), z1], [x + 0.045, high(z1), z1], [x - 0.045, high(z1), z1], RAIL);
      solid(solids, x - 0.05, x + 0.05, z0, z1, Math.min(low(z0), low(z1)) + 0.2, Math.max(high(z0), high(z1)) - 0.2);
    }
  });
  return solids;
}
