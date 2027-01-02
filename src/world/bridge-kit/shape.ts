// A small bridge as one thing (switch `bridgeKit`): from the line of its deck come the arch, the walls down to the bank, the
// parapets with their coping, end pillars and the paving in straight rows. Pure maths, no three.js; what is drawn: index.ts.
import type { BoxCollision } from '../../core/types';

export interface BridgeData {
  id: string;
  name: string;
  tile: string;
  /** `arch`: of brick with parapets; `slab`: a deck of concrete that lies on walls in the bank. */
  kind: 'arch' | 'slab';
  from: number[];
  to: number[];
  /** Kind of the surface in the files. */
  deck: string;
  /** Outer faces, metres to the right of the line. */
  edges: number[];
  /** Where the parapets or railings of the files begin and end. */
  parapet: number[];
  /** Where the walls stand between which the water passes. */
  faces: number[];
  crown?: number;
  spring?: number;
  /** Of a slab: from the surface to the underside. */
  depth?: number;
  water: number;
  /** Built of old natural stone in rough courses, with long slabs on top, instead of bricks. */
  stone?: boolean;
  /** The same low shape and the setts in arcs, but its walls are of old bricks. */
  bricks?: boolean;
  /** Whether there are pillars at the beginning and at the end; a gate may stand there instead. */
  pillars?: boolean[];
  /** How far the walls beside the way go on beyond the bridge, until the way lies on the ground. */
  sides?: (number | null)[];
  /** Houses of the data that are parts of the bridge. */
  gone?: { house: string; why: string }[];
  /** Bank walls that join it, of the same bricks. */
  walls?: { line: number[]; top: number; foot: number; thick: number; /** Height of its top at the far end, where it sinks into the bank. */ end?: number }[];
  /** Grass that lies level behind such a wall, as the survey's grid of 2 m lets the ground fall there: corners x, z in turn, and its height. */
  turf?: { ring: number[]; y: number }[];
  /** The setts go on before the bridge and widen towards the street: s, t, … round them, along the line and to the right of it. */
  apron?: number[];
  /** Where the paving of the deck begins, if the setts before the bridge run in between its walls (the street's own edge may reach onto it). */
  deckFrom?: number;
}

/** s along, t to the right, y up. */
export type P = readonly [s: number, t: number, y: number];
export interface Part {
  position: number[];
  normal: number[];
  /** Metres. Walls: up, along; paving: along the way, across. */
  uv: number[];
  /** Dirt 0 … 1 and a second value that only paving uses. */
  uv1: number[];
  index: number[];
}

export const KIT = { ring: 0.37, proud: 0.03, parapet: 0.92, thick: 0.42, coping: 0.12, over: 0.05, pillar: 0.6, high: 1.15, cap: 0.7, under: 0.7, side: 0.3 };
/** Parapets of old stone are low, and step down once towards the street, where `from` is. */
export const LOW = { parapet: 0.72, side: 0.44 };
const STEP = 0.5;

export class Frame {
  readonly d: readonly [number, number];
  readonly length: number;
  constructor(readonly a: readonly number[], b: readonly number[]) {
    const [x, z] = [b[0]! - a[0]!, b[1]! - a[1]!];
    this.length = Math.hypot(x, z);
    this.d = [x / this.length, z / this.length];
  }
  /** World place. */
  to([s, t, y]: P): [number, number, number] {
    const [x, z] = this.d;
    return [this.a[0]! + x * s - z * t, y, this.a[1]! + z * s + x * t];
  }
  /** Along and across of a world place. */
  of(x: number, z: number): [number, number] {
    const [a, b] = [x - this.a[0]!, z - this.a[1]!];
    return [a * this.d[0] + b * this.d[1], b * this.d[0] - a * this.d[1]];
  }
}

/** The parts of a bridge by material, in world metres. */
export class Parts {
  readonly by = new Map<string, Part>();
  constructor(private f: Frame) {}

  /** A face with three or four corners in turn that looks towards `out`; `uv` and dirt for each corner. */
  face(kind: string, corners: readonly P[], out: P, uv: (p: P) => readonly [number, number], dirt: (p: P) => number = () => 0.25, second = 0): void {
    let part = this.by.get(kind);
    if (!part) this.by.set(kind, (part = { position: [], normal: [], uv: [], uv1: [], index: [] }));
    const [a, b, c] = [corners[0]!, corners[1]!, corners[2]!];
    const [u, v] = [[0, 1, 2].map((i) => b[i]! - a[i]!), [0, 1, 2].map((i) => c[i]! - a[i]!)];
    // of (s, t, y): turning s into t looks down, as x into z
    let n = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
    const l = Math.hypot(n[0]!, n[1]!, n[2]!);
    if (l < 1e-9) return;
    const way = n[0]! * out[0] + n[1]! * out[1] + n[2]! * out[2] < 0 ? -1 : 1;
    n = n.map((k) => (k * way) / l);
    const [x, z] = this.f.d;
    const first = part.position.length / 3;
    for (const p of corners) {
      part.position.push(...this.f.to(p));
      part.normal.push(x * n[0]! - z * n[1]!, n[2]!, z * n[0]! + x * n[1]!);
      part.uv.push(...uv(p));
      part.uv1.push(Math.min(1, Math.max(0, dirt(p))), second);
    }
    // seen from outside the corners go against the clock; (s, t, y) is a left-handed frame
    for (let k = 1; k + 1 < corners.length; k++) part.index.push(first, first + (way > 0 ? k + 1 : k), first + (way > 0 ? k : k + 1));
  }

  /** A block between two places; `lift`: height of its top and foot along s. Faces not named in `skip` ('s0', 's1', 't0', 't1', 'top', 'low'). */
  block(kind: string, s: readonly [number, number], t: readonly [number, number], y0: (s: number) => number, y1: (s: number) => number, skip = '', dirt?: (p: P) => number): void {
    const cuts = steps(s[0], s[1]);
    for (let k = 0; k + 1 < cuts.length; k++) {
      const [a, b] = [cuts[k]!, cuts[k + 1]!];
      for (const [side, name] of [[0, 't0'], [1, 't1']] as const) if (!skip.includes(name)) this.face(kind, [[a, t[side], y0(a)], [b, t[side], y0(b)], [b, t[side], y1(b)], [a, t[side], y1(a)]], [0, side ? 1 : -1, 0], upAlong, dirt);
      if (!skip.includes('top')) this.face(kind, [[a, t[0], y1(a)], [b, t[0], y1(b)], [b, t[1], y1(b)], [a, t[1], y1(a)]], [0, 0, 1], flat, dirt);
      if (!skip.includes('low')) this.face(kind, [[a, t[0], y0(a)], [b, t[0], y0(b)], [b, t[1], y0(b)], [a, t[1], y0(a)]], [0, 0, -1], flat, dirt);
    }
    for (const [i, name] of [[0, 's0'], [1, 's1']] as const) if (!skip.includes(name)) this.face(kind, [[s[i], t[0], y0(s[i])], [s[i], t[1], y0(s[i])], [s[i], t[1], y1(s[i])], [s[i], t[0], y1(s[i])]], [i ? 1 : -1, 0, 0], (p) => [p[2], p[1]], dirt);
  }
}
const upAlong = (p: P): [number, number] => [p[2], p[0]];
const flat = (p: P): [number, number] => [p[1], p[0]];

/** From a to b in steps of half a metre, with the places in `more` among them. */
export function steps(a: number, b: number, more: readonly number[] = []): number[] {
  const n = Math.max(1, Math.round((b - a) / STEP));
  return [...Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n), ...more.filter((m) => m > a && m < b)].sort((p, q) => p - q).filter((v, i, l) => !i || v - l[i - 1]! > 1e-4);
}

/** Height of the underside of an arch at s; outside of its faces nothing. */
export function archOf(b: BridgeData): { at(s: number): number; radius: number; middle: number; centre: number } {
  const [w, rise] = [b.faces[1]! - b.faces[0]!, b.crown! - b.spring!];
  const radius = (w * w / 4 + rise * rise) / (2 * rise);
  const middle = (b.faces[0]! + b.faces[1]!) / 2;
  const centre = b.crown! - radius;
  return { radius, middle, centre, at: (s) => centre + Math.sqrt(Math.max(0, radius * radius - (s - middle) ** 2)) };
}

export interface Built {
  parts: Parts;
  boxes: BoxCollision[];
}

/** `top`: height of the way at (s, t). */
export function buildBridge(b: BridgeData, top: (s: number, t: number) => number): Built {
  const f = new Frame(b.from, b.to);
  const parts = new Parts(f);
  const boxes: BoxCollision[] = [];
  const foot = b.water - KIT.under;
  /** Streaks below the coping and the way, a band the water keeps dark. */
  const dirt = (p: P): number => 0.18 + 0.75 * (1 - Math.min(1, Math.max(0, (p[2] - b.water - 0.1) / 0.45)));
  const solid = (s: readonly [number, number], t: readonly [number, number], y0: number, y1: number): void => {
    const [x, , z] = f.to([(s[0] + s[1]) / 2, (t[0] + t[1]) / 2, 0]);
    boxes.push({ x, z, y0, y1, hx: (t[1] - t[0]) / 2, hz: (s[1] - s[0]) / 2, rotation: Math.atan2(f.d[0], f.d[1]), sort: 'wall' });
  };
  const [lo, hi] = [b.edges[0]!, b.edges[1]!];
  if (b.kind === 'arch') {
    brickArch(b, parts, top, foot, dirt, solid);
    for (const w of b.walls ?? []) bankWall(w, parts, boxes, dirt, b.stone);
    if (b.stone) ofStone(parts, b.bricks);
  } else {
    const [f0, f1] = [b.faces[0]!, b.faces[1]!];
    const soffit = (s: number, t: number): number => top(s, t) - b.depth!;
    // the walls the deck lies on, with a dark gap below it, and their sides back into the bank
    for (const [i, s] of [[0, f0], [1, f1]] as const) {
      const [back, end] = i ? [1, b.sides?.[1] ?? b.parapet[1]!] : [-1, b.sides?.[0] ?? b.parapet[0]!];
      const across = steps(lo + KIT.proud, hi - KIT.proud);
      for (let k = 0; k + 1 < across.length; k++) {
        const [t0, t1] = [across[k]!, across[k + 1]!];
        const [y0, y1] = [soffit(s, t0) - 0.05, soffit(s, t1) - 0.05];
        parts.face('concrete', [[s, t0, foot], [s, t1, foot], [s, t1, y1], [s, t0, y0]], [-back, 0, 0], (p) => [p[2], p[1]], dirt);
        parts.face('joint', [[s + 0.12 * back, t0, y0 - 0.02], [s + 0.12 * back, t1, y1 - 0.02], [s + 0.12 * back, t1, y1 + 0.08], [s + 0.12 * back, t0, y0 + 0.08]], [-back, 0, 0], flat);
        parts.face('concrete', [[s, t0, y0], [s, t1, y1], [s + 0.13 * back, t1, y1], [s + 0.13 * back, t0, y0]], [0, 0, 1], flat);
      }
      for (const [t, out] of [[lo + KIT.proud, -1], [hi - KIT.proud, 1]] as const) {
        const cuts = back > 0 ? steps(s, end) : steps(end, s);
        for (let k = 0; k + 1 < cuts.length; k++) {
          const [p, q] = [cuts[k]!, cuts[k + 1]!];
          parts.face('concrete', [[p, t, foot], [q, t, foot], [q, t, top(q, t) - 0.03], [p, t, top(p, t) - 0.03]], [0, out, 0], upAlong, dirt);
        }
        solid(back > 0 ? [s, end] : [end, s], out > 0 ? [t - 0.2, t] : [t, t + 0.2], foot, Math.min(top(s, t), top(end, t)) - 0.1);
      }
      parts.block('concrete', back > 0 ? [s - 0.4, s] : [s, s + 0.4], [lo - 0.05, hi + 0.05], () => foot, () => b.water + 0.12, back > 0 ? 's1 low' : 's0 low', dirt);
    }
  }
  return { parts, boxes };
}

type Solid = (s: readonly [number, number], t: readonly [number, number], y0: number, y1: number) => void;

function brickArch(b: BridgeData, parts: Parts, top: (s: number, t: number) => number, foot: number, dirt: (p: P) => number, solid: Solid): void {
  const [lo, hi, f0, f1] = [b.edges[0]!, b.edges[1]!, b.faces[0]!, b.faces[1]!];
  const arch = archOf(b);
  const wall0 = b.parapet[0]!, wall1 = b.parapet[1]!;
  const curve = Array.from({ length: 17 }, (_, i) => f0 + ((f1 - f0) * (1 - Math.cos((i / 16) * Math.PI))) / 2);
  for (const [t, out] of [[lo, -1], [hi, 1]] as const) {
    const inner = t - out * KIT.thick;
    // seen from the water: from the foot, or from the arch, up to the coping in one face
    const cuts = steps(wall0, wall1, [f0 - 1e-3, f1 + 1e-3, ...curve]);
    const brow = (s: number): number => top(s, t - out * 0.6) + (b.stone ? LOW.parapet : KIT.parapet) - KIT.coping;
    for (let k = 0; k + 1 < cuts.length; k++) {
      const [p, q] = [cuts[k]!, cuts[k + 1]!];
      const open = (p + q) / 2 > f0 && (p + q) / 2 < f1;
      const low = (s: number): number => (open ? arch.at(Math.min(f1, Math.max(f0, s))) : foot);
      const rows = (s: number): number[] => (open ? [low(s), brow(s)] : [foot, b.water + 0.1, b.water + 0.55, brow(s)]);
      const [y, z] = [rows(p), rows(q)];
      for (let r = 0; r + 1 < y.length; r++) parts.face('brick', [[p, t, y[r]!], [q, t, z[r]!], [q, t, z[r + 1]!], [p, t, y[r + 1]!]], [0, out, 0], upAlong, dirt);
      parts.face('brick', [[p, inner, top(p, inner) - 0.05], [q, inner, top(q, inner) - 0.05], [q, inner, brow(q)], [p, inner, brow(p)]], [0, -out, 0], upAlong);
    }
    const [c0, c1] = out > 0 ? [inner - KIT.over, t + KIT.over] : [t - KIT.over, inner + KIT.over];
    parts.block('concrete_light', [wall0, wall1], [c0, c1], brow, (s) => brow(s) + KIT.coping);
    // the ring of standing bricks, a little in front of the wall
    const at = (s: number, r: number): P => {
      const a = Math.asin((Math.min(f1, Math.max(f0, s)) - arch.middle) / arch.radius);
      return [arch.middle + Math.sin(a) * r, t + out * KIT.proud, arch.centre + Math.cos(a) * r];
    };
    if (b.stone && !b.bricks) wedges(b, arch, t, out, parts);
    else for (let k = 0; k < 16; k++) {
      const [p, q] = [curve[k]!, curve[k + 1]!];
      const [r0, r1] = [arch.radius, arch.radius + KIT.ring];
      const round = (c: P): [number, number] => [Math.asin((c[0] - arch.middle) / Math.hypot(c[0] - arch.middle, c[2] - arch.centre)) * arch.radius, Math.hypot(c[0] - arch.middle, c[2] - arch.centre)];
      const [a, c, d, e] = [at(p, r0), at(q, r0), at(q, r1), at(p, r1)];
      parts.face('brick', [a, c, d, e], [0, out, 0], round, () => 0.1);
      parts.face('brick', [e, d, [d[0], t, d[2]], [e[0], t, e[2]]], [0, 0, 1], round, () => 0.3);
    }
    // pillars at both ends: the bare cut of the wall is behind them, and the railing of the street ends at them
    for (const [i, s] of [[0, wall0], [1, wall1]] as const) {
      if (b.stone) parts.face('brick', [[s, t, foot], [s, inner, foot], [s, inner, brow(s)], [s, t, brow(s)]], [i ? 1 : -1, 0, 0], (c) => [c[2], c[1]], dirt);
      const at0 = b.stone ? (i ? s - KIT.pillar : s) : i ? s - 0.1 : s - KIT.pillar + 0.1;
      if (b.pillars?.[i] ?? true) {
        const m = t - (out * KIT.thick) / 2, r = KIT.pillar / 2, y = top(at0 + r, inner) + KIT.high;
        parts.block('brick', [at0, at0 + KIT.pillar], [m - r, m + r], () => foot, () => y - KIT.coping, 'low top', dirt);
        parts.block('concrete_light', [at0 - 0.05, at0 + KIT.pillar + 0.05], [m - KIT.cap / 2, m + KIT.cap / 2], () => y - KIT.coping, () => y);
        solid([at0, at0 + KIT.pillar], [m - r, m + r], foot, y);
      }
      // the wall goes on beside the way, low, until the way lies on the ground
      const end = b.sides?.[i] ?? null;
      if (end === null) continue;
      const run: [number, number] = i ? [at0 + KIT.pillar, end] : [end, at0];
      const slim = b.stone ? 0 : 0.1; // of stone the parapet itself runs on
      const [w0, w1] = out > 0 ? [inner + slim, t] : [t, inner - slim];
      const rim = (q: number): number => top(q, inner) + (!b.stone ? KIT.side : i ? LOW.parapet - KIT.coping : LOW.side);
      parts.block('brick', run, [w0, w1], () => foot, rim, 'low top', dirt);
      parts.block('concrete_light', [i ? run[0] : run[0] - 0.04, i ? run[1] + 0.04 : run[1]], [w0 - 0.04, w1 + 0.04], rim, (q) => rim(q) + 0.09);
      solid(run, [w0, w1], foot, Math.max(rim(run[0]), rim(run[1])) + 0.09);
    }
  }
  // below: the vault and the walls it stands on, a foot of stone along them at the water
  const [t0, t1] = [lo - KIT.proud, hi + KIT.proud];
  const across = steps(t0, t1);
  for (let k = 0; k + 1 < across.length; k++) {
    const [u, v] = [across[k]!, across[k + 1]!];
    for (let i = 0; i < 16; i++) {
      const [p, q] = [curve[i]!, curve[i + 1]!];
      parts.face('brick', [[p, u, arch.at(p)], [q, u, arch.at(q)], [q, v, arch.at(q)], [p, v, arch.at(p)]], [0, 0, -1], (c) => [c[0], c[1]], () => 0.55);
    }
    for (const [s, way] of [[f0, 1], [f1, -1]] as const) parts.face('brick', [[s, u, foot], [s, v, foot], [s, v, b.spring!], [s, u, b.spring!]], [way, 0, 0], (c) => [c[2], c[1]], dirt);
  }
  for (const [s, way] of [[f0, 1], [f1, -1]] as const) parts.block('concrete', way > 0 ? [s, s + 0.4] : [s - 0.4, s], [t0 - 0.05, t1 + 0.05], () => foot, () => b.water + 0.1, way > 0 ? 's0 low' : 's1 low', () => 0.8);
}

function join(into: Part, p: Part): void {
  const first = into.position.length / 3;
  into.position.push(...p.position);
  into.normal.push(...p.normal);
  into.uv.push(...p.uv);
  into.uv1.push(...p.uv1);
  into.index.push(...p.index.map((i) => i + first));
}

/** The ring of an arch in natural stone: upright wedges side by side, no two alike, with open joints. */
function wedges(b: BridgeData, arch: ReturnType<typeof archOf>, t: number, out: number, parts: Parts): void {
  const [a0, a1] = [b.faces[0]!, b.faces[1]!].map((s) => Math.asin((s - arch.middle) / arch.radius)) as [number, number];
  const n = Math.round(((a1 - a0) * arch.radius) / 0.26);
  const by = (k: number, q: number): number => Math.abs(Math.sin(k * 12.9 + q * 78.2 + t) * 43758.5) % 1;
  for (let k = 0; k < n; k++) {
    const gap = 0.008 / arch.radius;
    const [u, v] = [a0 + ((a1 - a0) * k) / n + gap, a0 + ((a1 - a0) * (k + 1)) / n - gap];
    const [r0, r1, front] = [arch.radius + 0.01 * by(k, 1), arch.radius + 0.4 + 0.12 * by(k, 2), t + out * (0.02 + 0.03 * by(k, 3))];
    const at = (a: number, r: number, w: number): P => [arch.middle + Math.sin(a) * r, w, arch.centre + Math.cos(a) * r];
    const own = by(k, 4) * 9;
    const uv = (c: P): [number, number] => [own + Math.hypot(c[0] - arch.middle, c[2] - arch.centre), own * 3 + Math.atan2(c[0] - arch.middle, c[2] - arch.centre) * arch.radius + c[1]];
    const [c0, c1, c2, c3] = [at(u, r0, front), at(v, r0, front), at(v, r1, front), at(u, r1, front)];
    const back = (c: P): P => [c[0], t - out * 0.05, c[2]];
    const dirt = (): number => 0.15 + 0.7 * by(k, 5);
    parts.face('wedge', [c0, c1, c2, c3], [0, out, 0], uv, dirt);
    const m = (u + v) / 2;
    for (const [p, q, way] of [[c0, c1, [-Math.sin(m), 0, -Math.cos(m)]], [c2, c3, [Math.sin(m), 0, Math.cos(m)]], [c1, c2, [Math.cos(m), 0, -Math.sin(m)]], [c3, c0, [-Math.cos(m), 0, Math.sin(m)]]] as const)
      parts.face('wedge', [p, q, back(q), back(p)], way, uv, dirt);
  }
}

/** What the years leave on old bricks, 0 … 1. */
const WEATHERED = 0.6;

/** The same shapes in natural stone: rough courses, slabs on top. `bricks`: only the foot and the slabs are of stone. */
function ofStone(parts: Parts, bricks = false): void {
  for (const [from, to] of [['brick', 'old_stone'], ['concrete', 'old_stone'], ['concrete_light', 'stone_slab'], ['wedge', 'stone_slab']] as const) {
    const p = parts.by.get(from);
    if (!p) continue;
    if (bricks && from === 'brick') {
      for (let i = 0; i < p.uv1.length; i += 2) p.uv1[i] = Math.max(WEATHERED, p.uv1[i]!);
      continue;
    }
    parts.by.delete(from);
    const into = parts.by.get(to);
    if (into) join(into, p);
    else parts.by.set(to, p);
  }
}

/** A bank wall of the same bricks that runs up to the bridge. */
function bankWall(w: NonNullable<BridgeData['walls']>[number], parts: Parts, boxes: BoxCollision[], dirt: (p: P) => number, bare = false): void {
  const own = new Frame(w.line.slice(0, 2), w.line.slice(2, 4));
  const made = new Parts(own);
  const half = w.thick / 2;
  // old stone has no coping: grass grows to its edge
  const rim = (s: number): number => w.top + ((w.end ?? w.top) - w.top) * Math.min(1, Math.max(0, s / own.length));
  made.block('brick', [0, own.length], [-half, half], () => w.foot, (s) => rim(s) - (bare ? 0 : KIT.coping), bare ? 'low' : 'low top', dirt);
  if (!bare) made.block('concrete_light', [-0.04, own.length + 0.04], [-half - KIT.over, half + KIT.over], (s) => rim(s) - KIT.coping, rim);
  for (const [kind, p] of made.by) {
    const into = parts.by.get(kind);
    if (!into) {
      parts.by.set(kind, p);
      continue;
    }
    join(into, p);
  }
  const [x, , z] = own.to([own.length / 2, 0, 0]);
  boxes.push({ x, z, y0: w.foot, y1: (w.top + (w.end ?? w.top)) / 2, hx: half, hz: own.length / 2, rotation: Math.atan2(own.d[0], own.d[1]), sort: 'wall' });
}

/** Setts in arcs: how wide an arc is, its radius, and the straight rows at the edge; metres. */
export const ARC = { wide: 1.25, radius: 0.88, edge: 0.3 };

/** Where the arcs of old setts lie between e0 and e1: how many side by side, and how far each has come up at t. */
function arcsOf(e0: number, e1: number): { n: number; rise(t: number): number } {
  const n = Math.max(1, Math.round((e1 - e0) / ARC.wide));
  const wide = (e1 - e0) / n;
  return {
    n,
    rise: (t) => {
      const u = ((((t - e0) / wide) % 1) + 1) % 1;
      const x = (u - 0.5) * wide;
      return Math.sqrt(ARC.radius ** 2 - x * x);
    },
  };
}

/** From one edge of the paving of the deck to the other. */
const between = (b: BridgeData): [number, number] => {
  const brick = b.kind === 'arch' ? KIT.thick : 0;
  return [b.edges[0]! + brick - 0.02, b.edges[1]! - brick + 0.02];
};

/** How far beyond the deck its heights go over to those of the street. */
const EASE = 2;
/** Setts lie this much over the ground, as the pavements do. */
const OVER = 0.08;

/** Setts over the whole box round the apron, in the arcs of the deck; index.ts keeps what lies inside its outline. `ground`: height of the bare ground at (s, t). */
export function pavedApron(b: BridgeData, top: (s: number, t: number) => number, ground: (s: number, t: number) => number): Part | null {
  if (!b.apron) return null;
  const parts = new Parts(new Frame(b.from, b.to));
  const [S, T] = [0, 1].map((k) => b.apron!.filter((_, i) => i % 2 === k)) as [number[], number[]];
  const [t0, t1] = between(b);
  const [from] = deckOf(b);
  const { n, rise } = arcsOf(t0 + ARC.edge, t1 - ARC.edge);
  const fine = (t1 - t0 - 2 * ARC.edge) / (n * 8);
  const first = t0 + ARC.edge + Math.floor((Math.min(...T) - t0 - ARC.edge) / fine) * fine;
  const across = Array.from({ length: Math.ceil((Math.max(...T) - first) / fine) + 1 }, (_, i) => first + i * fine);
  const at = (s: number, t: number): P => {
    const u = Math.min(1, Math.max(0, (from - s) / EASE));
    const k = u * u * (3 - 2 * u);
    const low = ground(s, t) + OVER;
    return [s, t, Math.max(low, top(from, Math.min(t1, Math.max(t0, t))) * (1 - k) + low * k)];
  };
  const along = steps(Math.min(...S), Math.max(...S));
  for (let i = 0; i + 1 < along.length; i++) for (let k = 0; k + 1 < across.length; k++)
    parts.face('deck', [at(along[i]!, across[k]!), at(along[i + 1]!, across[k]!), at(along[i + 1]!, across[k + 1]!), at(along[i]!, across[k + 1]!)], [0, 0, 1], (p) => [p[0] - rise(p[1]), p[1]], () => 0.1);
  return parts.by.get('deck') ?? null;
}

/** The paving of the deck in straight rows across it, from pillar to pillar, on the heights of the files. */
export function pavedDeck(b: BridgeData, top: (s: number, t: number) => number): Part {
  const parts = new Parts(new Frame(b.from, b.to));
  const [from, to] = deckOf(b);
  const [t0, t1] = between(b);
  const dirt = (p: P): number => 0.5 * Math.max(0, 1 - Math.min(p[1] - t0, t1 - p[1]) / 0.35);
  const at = (p: number, q: number): P => [p, q, top(p, q)];
  const lay = (across: readonly number[], uv: (p: P) => [number, number]): void => {
    const s = steps(from, to);
    for (let i = 0; i + 1 < s.length; i++) for (let k = 0; k + 1 < across.length; k++)
      parts.face('deck', [at(s[i]!, across[k]!), at(s[i + 1]!, across[k]!), at(s[i + 1]!, across[k + 1]!), at(s[i]!, across[k + 1]!)], [0, 0, 1], uv, dirt);
  };
  if (!b.stone) lay(steps(t0, t1), (p) => [p[0], p[1]]);
  else {
    // old setts: arcs side by side over the width, and two rows along each edge that hold them
    const [e0, e1] = [t0 + ARC.edge, t1 - ARC.edge];
    const { n, rise } = arcsOf(e0, e1);
    const across = Array.from({ length: n * 8 + 1 }, (_, i) => e0 + ((e1 - e0) * i) / (n * 8));
    lay(across, (p) => [p[0] - rise(p[1]), p[1]]);
    for (const [u, v] of [[t0, e0], [e1, t1]] as const) lay([u, v], (p) => [p[1], p[0]]);
  }
  return parts.by.get('deck')!;
}

/** From where to where the rows are laid: as far as the walls beside the way go. */
export const deckOf = (b: BridgeData): [number, number] => [b.deckFrom ?? b.sides?.[0] ?? b.parapet[0]! - KIT.pillar, b.sides?.[1] ?? b.parapet[1]!];
