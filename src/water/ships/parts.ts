// What all ships are put together from: hulls drawn over ribs, deckhouses, rails, winches, masts, people. In the frame of
// a ship the bow points to −z, starboard is +x and y = 0 is the water. Numbers only besides `Shape`, which collects the triangles.
import { rgb, Shape, type Rect, type Rgb } from '../../world/market/shape';
import { PICTURE } from './look';

export const C = {
  white: rgb(0xeeeeea), cream: rgb(0xe4dccb), black: rgb(0x17191c), grey: rgb(0x8d9296), dark: rgb(0x3c4146), steel: rgb(0x5c6469), red: rgb(0xa8231c), antifouling: rgb(0x6e2a20), blue: rgb(0x1e4f94),
  green: rgb(0x2c5a43), deckGreen: rgb(0x3f5a4b), deckRed: rgb(0x7a3a2c), wood: rgb(0xa9855c), yellow: rgb(0xe0b02a), orange: rgb(0xd85a1c), rope: rgb(0xb7a27c), skin: rgb(0xd2a27e), glass: rgb(0x9fb2bd), full: rgb(0xffffff),
};

export interface Lamp {
  x: number;
  y: number;
  z: number;
  /** Linear colour, 1 = a street lamp's. */
  colour: Rgb;
}

/** What a model is besides its triangles. */
export interface Built {
  shape: Shape;
  /** Seen only from close by: rails, people, small things. */
  fine: Shape;
  lamps: Lamp[];
  /** Guests who move to the music, in two groups that take turns; or none. */
  dancers: Shape[];
  /** What is solid: blocks from the middle line, in the ship's frame. */
  solids: { x0: number; x1: number; y1: number; z0: number; z1: number }[];
  /** Outlines of the hulls at the edge of the deck (x and z in turn) and their height; solid too. */
  outlines: { plan: number[]; y1: number }[];
}

/** The outline of a hull over its ribs. */
export const outline = (ribs: readonly Rib[]): Built['outlines'][number] => ({ plan: ribs.flatMap((r) => [r.edge, r.z, -r.edge, r.z]), y1: Math.min(...ribs.map((r) => r.deck)) });

export const start = (): Built => ({ shape: new Shape(PICTURE.white), fine: new Shape(PICTURE.white), lamps: [], dancers: [], solids: [], outlines: [] });

/** One rib: how far along (z), half the breadth at the foot of the wall, at the edge of the deck, and the deck's height there. */
export interface Rib {
  z: number;
  foot: number;
  edge: number;
  deck: number;
  /** How far the plating stands above the deck: the bulwark. */
  above: number;
}

export interface HullLook {
  under: Rgb;
  side: Rgb;
  /** The bulwark, and its inner side. */
  above: Rgb;
  deck: Rgb;
  deckRect?: Rect;
  /** Height of the line where the paint of the underbody ends. */
  line: number;
  /** The hold: here the deck is only a walkway along both sides of it. */
  open?: { z0: number; z1: number; half: number };
}

/** Half the breadth of the plating outside, at a place and a height. */
export function outside(ribs: readonly Rib[], z: number, y: number): number {
  const i = Math.max(0, Math.min(ribs.length - 2, ribs.findIndex((r) => r.z > z) - 1));
  const [a, b] = [ribs[i]!, ribs[i + 1]!];
  const t = Math.max(0, Math.min(1, (z - a.z) / (b.z - a.z)));
  const at = (r: Rib): number => (y <= r.deck ? r.foot + (r.edge - r.foot) * ((y - LOW) / (r.deck - LOW)) : r.edge + (r.edge - r.foot) * 0.25 * (y - r.deck));
  return at(a) + (at(b) - at(a)) * t;
}

const LOW = -0.9;

/** A hull over its ribs from bow to stern. */
export function hull(s: Shape, ribs: readonly Rib[], look: HullLook): void {
  const at = (r: Rib, y: number): number => r.foot + (r.edge - r.foot) * Math.max(0, Math.min(1, (y - LOW) / (r.deck - LOW)));
  for (let i = 0; i + 1 < ribs.length; i++) {
    const [a, b] = [ribs[i]!, ribs[i + 1]!];
    const plates = b.z - a.z > 3 ? PICTURE.hull : undefined;
    for (const side of [1, -1]) {
      const face = (ya0: number, yb0: number, ya1: number, yb1: number, colour: Rgb, rect?: Rect): void => {
        const [p, q, r, t] = [[side * at(a, ya0), ya0, a.z], [side * at(b, yb0), yb0, b.z], [side * at(b, yb1), yb1, b.z], [side * at(a, ya1), ya1, a.z]] as const;
        if (side > 0) s.quad(q, p, t, r, colour, 0, rect);
        else s.quad(p, q, r, t, colour, 0, rect);
      };
      const line = Math.min(look.line, a.deck - 0.05, b.deck - 0.05);
      face(LOW, LOW, line, line, look.under);
      face(line, line, a.deck, b.deck, look.side, plates);
      if (a.above > 0.02 || b.above > 0.02) {
        const [ta, tb] = [a.deck + a.above, b.deck + b.above];
        const [ea, eb] = [a.edge + (a.above * (a.edge - a.foot) * 0.25), b.edge + (b.above * (b.edge - b.foot) * 0.25)];
        const o: [readonly [number, number, number], readonly [number, number, number], readonly [number, number, number], readonly [number, number, number]] = [[side * a.edge, a.deck, a.z], [side * b.edge, b.deck, b.z], [side * eb, tb, b.z], [side * ea, ta, a.z]];
        if (side > 0) s.quad(o[1], o[0], o[3], o[2], look.above);
        else s.quad(o[0], o[1], o[2], o[3], look.above);
        // the inner side
        const inn = o.map(([x, y, z]) => [x - side * 0.08 * Math.min(1, Math.abs(x) * 4), y, z] as const);
        if (side > 0) s.quad(inn[0]!, inn[1]!, inn[2]!, inn[3]!, look.above);
        else s.quad(inn[1]!, inn[0]!, inn[3]!, inn[2]!, look.above);
      }
    }
    // the deck, in pieces where a hold begins or ends
    const o = look.open;
    const cuts = [a.z, ...(o ? [o.z0, o.z1].filter((z) => z > a.z + 0.01 && z < b.z - 0.01) : []), b.z];
    for (let k = 0; k + 1 < cuts.length; k++) {
      const [za, zb] = [cuts[k]!, cuts[k + 1]!];
      const on = (z: number): [number, number] => {
        const t = (z - a.z) / (b.z - a.z);
        return [a.edge + (b.edge - a.edge) * t, a.deck + (b.deck - a.deck) * t];
      };
      const [[wa, ya], [wb, yb]] = [on(za), on(zb)];
      if (o && (za + zb) / 2 > o.z0 && (za + zb) / 2 < o.z1) {
        s.quad([-wb, yb, zb], [-o.half, yb, zb], [-o.half, ya, za], [-wa, ya, za], look.deck);
        s.quad([o.half, yb, zb], [wb, yb, zb], [wa, ya, za], [o.half, ya, za], look.deck);
      } else s.quad([-wb, yb, zb], [wb, yb, zb], [wa, ya, za], [-wa, ya, za], look.deck, 0, look.deckRect);
    }
  }
  // both ends are closed by a flat plate
  for (const [r, bow] of [[ribs[0]!, true], [ribs[ribs.length - 1]!, false]] as const) {
    for (const [w0, y0, w1, y1, colour] of [[r.foot, LOW, r.edge, r.deck, look.side], [r.edge, r.deck, r.edge + r.above * (r.edge - r.foot) * 0.25, r.deck + r.above, look.above]] as const) {
      const [p, q, t, u] = [[-w0, y0, r.z], [w0, y0, r.z], [w1, y1, r.z], [-w1, y1, r.z]] as const;
      if (bow) s.quad(q, p, u, t, colour);
      else s.quad(p, q, t, u, colour);
    }
  }
}

/** Half the breadth at `u` metres behind the stem of a bow that is `length` long; `full` = how blunt. */
export const taper = (u: number, length: number, half: number, full: number): number => half * (1 - (1 - Math.min(1, Math.max(0, u / length))) ** full) ** (1 / full);

/** A round bar from a to b with few sides. */
export function bar(s: Shape, a: readonly [number, number, number], b: readonly [number, number, number], r: number, colour: Rgb, glow = 0): void {
  const [dx, dy, dz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const l = Math.hypot(dx, dy, dz) || 1;
  const d = [dx / l, dy / l, dz / l] as const;
  // two directions across it
  const u = Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [d[2] / Math.hypot(d[0], d[2]), 0, -d[0] / Math.hypot(d[0], d[2])];
  const v = [d[1] * u[2]! - d[2] * u[1]!, d[2] * u[0]! - d[0] * u[2]!, d[0] * u[1]! - d[1] * u[0]!];
  const n = r > 0.09 ? 6 : 3;
  const ring = (p: readonly [number, number, number], k: number): [number, number, number] => {
    const t = (k / n) * 2 * Math.PI;
    const [c, q] = [Math.cos(t) * r, Math.sin(t) * r];
    return [p[0] + u[0]! * c + v[0]! * q, p[1] + u[1]! * c + v[1]! * q, p[2] + u[2]! * c + v[2]! * q];
  };
  for (let k = 0; k < n; k++) s.quad(ring(a, k + 1), ring(a, k), ring(b, k), ring(b, k + 1), colour, glow);
}

/** A railing along points: posts, a hand rail and a middle one. */
export function rail(s: Shape, points: readonly (readonly [number, number, number])[], colour: Rgb = C.white, height = 1, apart = 2.4): void {
  for (let i = 0; i + 1 < points.length; i++) {
    const [a, b] = [points[i]!, points[i + 1]!];
    const l = Math.hypot(b[0] - a[0], b[2] - a[2]);
    const n = Math.max(1, Math.round(l / apart));
    for (let k = 0; k < n + (i + 2 === points.length ? 1 : 0); k++) {
      const t = k / n;
      const p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t] as const;
      bar(s, p, [p[0], p[1] + height, p[2]], 0.025, colour);
    }
    for (const h of [1, 0.52]) bar(s, [a[0], a[1] + height * h, a[2]], [b[0], b[1] + height * h, b[2]], h === 1 ? 0.03 : 0.018, colour);
  }
}

/** A house on deck; `wall` = the part of the picture on its long sides, `front` on the short ones. */
export function house(s: Shape, x: number, y: number, z: number, w: number, h: number, d: number, colour: Rgb, wall: Rect | undefined, front: Rect | undefined, glow = 0, panes = 1): void {
  const [x0, x1, y1, z0, z1] = [x - w / 2, x + w / 2, y + h, z - d / 2, z + d / 2];
  const run = (n: number, f: (a: number, b: number) => void): void => {
    for (let i = 0; i < n; i++) f(i / n, (i + 1) / n);
  };
  run(panes, (a, b) => {
    const [za, zb] = [z0 + (z1 - z0) * a, z0 + (z1 - z0) * b];
    s.quad([x0, y, za], [x0, y, zb], [x0, y1, zb], [x0, y1, za], colour, wall ? glow : 0, wall);
    s.quad([x1, y, zb], [x1, y, za], [x1, y1, za], [x1, y1, zb], colour, wall ? glow : 0, wall);
  });
  s.quad([x1, y, z0], [x0, y, z0], [x0, y1, z0], [x1, y1, z0], colour, front ? glow : 0, front);
  s.quad([x0, y, z1], [x1, y, z1], [x1, y1, z1], [x0, y1, z1], colour, front ? glow : 0, front);
  s.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], colour);
}

/** A slab with its own edge: roofs, awnings. */
export const slab = (s: Shape, x: number, y: number, z: number, w: number, d: number, colour: Rgb, thick = 0.14): void => {
  s.box(x, y + thick / 2, z, w, thick, d, colour);
  s.quad([x - w / 2, y, z - d / 2], [x + w / 2, y, z - d / 2], [x + w / 2, y, z + d / 2], [x - w / 2, y, z + d / 2], colour);
};

/** A pair of bollards on a plate. */
export function bollards(s: Shape, x: number, y: number, z: number): void {
  s.box(x, y + 0.04, z, 0.34, 0.08, 1.1, C.dark);
  for (const k of [-0.32, 0.32]) {
    bar(s, [x, y, z + k], [x, y + 0.55, z + k], 0.12, C.black);
    s.box(x, y + 0.56, z + k, 0.34, 0.06, 0.34, C.dark);
  }
}

/** An anchor winch: two side plates, a drum with chain, a motor and a hand wheel. */
export function winch(s: Shape, x: number, y: number, z: number, colour: Rgb): void {
  for (const k of [-0.6, 0.6]) s.box(x + k, y + 0.5, z, 0.12, 1, 1.1, colour);
  bar(s, [x - 0.55, y + 0.65, z], [x + 0.55, y + 0.65, z], 0.32, C.steel);
  s.box(x + 0.98, y + 0.4, z, 0.55, 0.6, 0.6, colour);
  bar(s, [x - 0.66, y + 0.8, z], [x - 0.72, y + 0.8, z], 0.4, colour);
  s.box(x, y + 0.08, z - 1.2, 0.3, 0.14, 1.6, C.black);
}

/** A flat picture on the ship's side, just outside it; `side` 1 = starboard. */
export function sign(s: Shape, side: number, x: number, y: number, z: number, w: number, h: number, picture: Rect, lean = 0, glow = 0): void {
  const [a, b] = [z - w / 2, z + w / 2];
  // read from outside: from the left to the right
  if (side > 0) s.quad([x, y, b], [x, y, a], [x + lean, y + h, a], [x + lean, y + h, b], C.full, glow, picture);
  else s.quad([-x, y, a], [-x, y, b], [-x - lean, y + h, b], [-x - lean, y + h, a], C.full, glow, picture);
}

/** A word on the curved plating, between two places along the ship; it follows the hull. */
export function lettering(s: Shape, ribs: readonly Rib[], z0: number, z1: number, y0: number, y1: number, picture: Rect): void {
  const p = (side: number, z: number, y: number): [number, number, number] => [side * (outside(ribs, z, y) + 0.09), y, z];
  const [u0, v0, u1, v1] = picture;
  const n = 5;
  for (let i = 0; i < n; i++) {
    const [a, b] = [i / n, (i + 1) / n];
    const [za, zb] = [z0 + (z1 - z0) * a, z0 + (z1 - z0) * b];
    // to starboard one reads from the stern to the bow, to port from the bow to the stern
    s.quad(p(1, zb, y0), p(1, za, y0), p(1, za, y1), p(1, zb, y1), C.full, 0, [u0 + (u1 - u0) * (1 - b), v0, u0 + (u1 - u0) * (1 - a), v1]);
    s.quad(p(-1, za, y0), p(-1, zb, y0), p(-1, zb, y1), p(-1, za, y1), C.full, 0, [u0 + (u1 - u0) * a, v0, u0 + (u1 - u0) * b, v1]);
  }
}

/** Flag of the country at a pole that leans aft, blown out a little. */
export function flag(s: Shape, x: number, y: number, z: number, size = 1): void {
  bar(s, [x, y, z], [x, y + 2.6 * size, z + 0.9 * size], 0.035, C.white);
  const [u0, v0, u1, v1] = PICTURE.flag;
  const n = 5;
  for (let i = 0; i < n; i++) {
    const wave = (t: number): number => Math.sin(t * 5) * 0.14 * size * t;
    const part = (t: number, up: number): [number, number, number] => [x + wave(t), y + (1.45 + up * 1.05 - t * 0.25) * size, z + (0.5 + up * 0.36 + t * 1.7) * size];
    const [a, b] = [i / n, (i + 1) / n];
    const r: Rect = [u0 + (u1 - u0) * a, v0, u0 + (u1 - u0) * b, v1];
    s.quad(part(a, 0), part(b, 0), part(b, 1), part(a, 1), C.full, 0, r);
    s.quad(part(b, 0), part(a, 0), part(a, 1), part(b, 1), C.full, 0, [r[2], v0, r[0], v1]);
  }
}

/** A small car as it stands on a barge's roof. */
export function car(s: Shape, x: number, y: number, z: number, paint: Rgb): void {
  s.box(x, y + 0.58, z, 1.7, 0.56, 4.1, paint);
  const [w0, w1, y0, y1] = [0.8, 0.62, y + 0.86, y + 1.42];
  const [f0, f1, b1, b0] = [z - 0.95, z - 0.35, z + 1.15, z + 1.75];
  for (const k of [1, -1]) {
    const q = [[x + k * w0, y0, f0], [x + k * w0, y0, b0], [x + k * w1, y1, b1], [x + k * w1, y1, f1]] as const;
    if (k > 0) s.quad(q[1], q[0], q[3], q[2], C.glass);
    else s.quad(q[0], q[1], q[2], q[3], C.glass);
  }
  s.quad([x + w0, y0, f0], [x - w0, y0, f0], [x - w1, y1, f1], [x + w1, y1, f1], C.glass);
  s.quad([x - w0, y0, b0], [x + w0, y0, b0], [x + w1, y1, b1], [x - w1, y1, b1], C.glass);
  s.quad([x - w1, y1, b1], [x + w1, y1, b1], [x + w1, y1, f1], [x - w1, y1, f1], paint);
  for (const k of [1, -1]) for (const q of [-1.25, 1.25]) bar(s, [x + k * 0.7, y + 0.31, z + q], [x + k * 0.88, y + 0.31, z + q], 0.31, C.black);
}

/** Poses of the people on board: seen from the bank, a crowd. Nobody raises a single stiff arm: arms hang, hold a cup, clap, or both go up with bent elbows. */
export type Pose = 'stands' | 'cup' | 'claps' | 'cheers' | 'leans' | 'sits';
/** For each arm (left, right): elbow and hand from the shoulder; x outwards, y up, z back. */
export const ARMS: Record<Pose, readonly [readonly [number, number, number][], readonly [number, number, number][]]> = {
  stands: [[[0.07, -0.29, 0], [0.09, -0.55, -0.05]], [[0.07, -0.29, 0], [0.08, -0.54, -0.07]]],
  cup: [[[0.08, -0.28, 0.02], [0.08, -0.54, -0.02]], [[0.08, -0.27, 0.03], [-0.04, -0.13, -0.23]]],
  claps: [[[0.07, -0.25, -0.08], [-0.16, -0.12, -0.3]], [[0.07, -0.25, -0.08], [-0.16, -0.12, -0.3]]],
  cheers: [[[0.24, 0.05, -0.04], [0.12, 0.3, -0.06]], [[0.25, 0.02, -0.03], [0.14, 0.27, -0.08]]],
  leans: [[[0.1, -0.22, -0.14], [0.02, -0.38, -0.36]], [[0.1, -0.22, -0.14], [0.02, -0.38, -0.36]]],
  sits: [[[0.07, -0.27, -0.04], [0, -0.4, -0.26]], [[0.07, -0.27, -0.04], [0, -0.4, -0.26]]],
};

const CLOTHES = [0x23364f, 0x8c2f2b, 0xd9d2c3, 0x3f6b4a, 0x2a2b2e, 0xc79a3a, 0x7a92ab, 0xb9a48a, 0x5d3a5e, 0xe8e6e0, 0x9b4d6b, 0x4d5a63].map(rgb);
const HAIR = [0x2a1c12, 0x5a3a1e, 0xb08a4c, 0x8a8580, 0x17120f].map(rgb);

/** A person with the feet (or the seat) at y, looking to `heading` (0 = to the bow, positive to the left). `n` picks clothes and size. */
export function person(s: Shape, x: number, y: number, z: number, heading: number, pose: Pose, n: number): void {
  const was = s.at.clone();
  const k = 0.92 + ((n * 7) % 11) * 0.012;
  s.at.multiply(was.clone().makeRotationY(heading).setPosition(x, y, z));
  const [top, legs, hair] = [CLOTHES[(n * 5 + 1) % CLOTHES.length]!, CLOTHES[(n * 3) % 5]!, HAIR[(n * 11) % HAIR.length]!];
  const sits = pose === 'sits';
  const hip = (sits ? 0.1 : 0.84) * k;
  const shoulder = hip + 0.55 * k;
  for (const q of [-0.1, 0.1]) {
    if (sits) {
      s.box(q, hip + 0.02, -0.22, 0.15, 0.15, 0.46, legs);
      s.box(q, hip - 0.24, -0.42, 0.12, 0.44, 0.13, legs);
    } else s.box(q, hip / 2, 0, 0.14, hip, 0.17, legs);
  }
  s.box(0, (hip + shoulder) / 2 + 0.02, 0, 0.38 * k, 0.6 * k, 0.22, top);
  s.box(0, shoulder + 0.09, 0, 0.11, 0.1, 0.11, C.skin);
  s.turned(0, 0, [[0, shoulder + 0.11], [0.1, shoulder + 0.18], [0.105, shoulder + 0.28]], 6, C.skin);
  s.turned(0, 0.015, [[0.118, shoulder + 0.24], [0.115, shoulder + 0.33], [0, shoulder + 0.39]], 6, hair);
  ARMS[pose].forEach((arm, i) => {
    const side = i ? 1 : -1;
    const from: [number, number, number] = [side * 0.21 * k, shoulder - 0.04, 0];
    const [e, h] = arm.map(([ax, ay, az]): [number, number, number] => [from[0] + side * ax!, from[1] + ay!, from[2] + az!]) as [[number, number, number], [number, number, number]];
    bar(s, from, e, 0.05, top);
    bar(s, e, h, 0.042, (n + i) % 3 ? top : C.skin);
  });
  if (pose === 'cup') s.box(0.17, shoulder - 0.12, -0.26, 0.07, 0.12, 0.07, C.yellow);
  s.at.copy(was);
}
