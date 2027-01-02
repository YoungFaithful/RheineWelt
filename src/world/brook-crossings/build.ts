// What stands at a small bridge over a brook: a concrete frame round the opening, wing walls into the banks, a slab as coping laid dead
// level, a railing on it with posts on base plates, the dark passage, stones at the foot. Rain, damp and moss are in the colours of the
// corners. In world metres less the origin of the form.
import { Form } from '../boulevard/form';
import { paint } from '../boulevard/look';
import type { Paint, Rgb, V } from '../riverside/shape';
import type { BoxCollision } from '../../core/types';
import { type Crossing, concreteOf, lineAt, placeOf, type Side, SLAB, topAt, type XZ, open } from './plan';

const CONCRETE = paint('stucco', '#b5b0a4', 1.6);
const SLABS = paint('granite', '#a8a499', 1.3);
const STEEL = paint('brushed', '#90979b');
const STONE = paint('rock', '#8b867a');
const BLACK = paint('plain', '#15140f');
/** The slab: how wide and thick, how far it stands out of the wall; on its inner side it reaches down to the deck. */
const CAP = { wide: 0.42, high: 0.13, out: 0.08, inner: 0.34, piece: 1.6, end: 0.4 };
/** Posts and beam round the opening stand out a little. */
const FRAME = { wide: 0.3, out: 0.05 };
const WING = { thick: 0.22, cap: 0.09 };
/** The thin coping of a head wall that stands in the grass: as thick as the caps of the wing walls it meets, the lawn begins behind it. */
const THIN = { high: 0.09, over: 0.02, out: 0.04, wide: 0.24 };
/** The walls go down this far below the bed. */
const FOOT = 0.6;
/** Metres between the joints of the boards it was cast in. */
const JOINT = 0.5;
export const RAIL = { high: 1, step: 1.5, in: 0.13 };

const noise = (x: number, y: number): number => {
  const at = (i: number, j: number): number => {
    const h = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
    return h - Math.floor(h);
  };
  const [i, j] = [Math.floor(x), Math.floor(y)];
  const [u, v] = [x - i, y - j].map((t) => t * t * (3 - 2 * t)) as [number, number];
  return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v;
};
const ramp = (a: number, b: number, t: number): number => Math.max(0, Math.min(1, (t - a) / (b - a)));
const mix = (a: Rgb, b: Rgb, t: number): Rgb => a.map((v, i) => v + (b[i]! - v) * t) as unknown as Rgb;
const MOSS: Rgb = [0.085, 0.115, 0.03];
const DAMP: Rgb = [0.34, 0.33, 0.28];

/** What rain and water did to concrete: `a` metres along, `below` metres under the slab, `over` metres over the water. */
export function weather(a: number, below: number, over: number): { tone: Rgb; moss: number } {
  const patch = 0.84 + 0.2 * noise(a * 1.3, below * 2.1);
  const streak = ramp(0.52, 0.85, noise(a * 5.1, 3)) * Math.exp(-below / 0.5);
  const k = patch * (1 - 0.42 * streak) * (1 - 0.5 * Math.exp(-below / 0.05));
  const wet = 1 - ramp(0.14, 0.42, over - 0.16 * noise(a * 2.3, 9));
  return { tone: mix([k, k, k], DAMP, wet), moss: ramp(0.35, 0.7, noise(a * 1.9, 21)) * ramp(-0.05, 0.05, over) * (1 - ramp(0.2, 0.48, over)) };
}

/** A form whose corners can have colours of their own. */
export class Weathered extends Form {
  /** Four corners anticlockwise, each with its colour. */
  shaded(at: readonly [V, V, V, V], colours: readonly Rgb[], p: Paint, uv: readonly (readonly [number, number])[]): void {
    for (const t of [[0, 1, 2], [0, 2, 3]]) {
      const from = this.c.length;
      this.tri(at[t[0]!]!, at[t[1]!]!, at[t[2]!]!, p, 0, t.flatMap((i) => [uv[i]![0] / p.size, uv[i]![1] / p.size]));
      t.forEach((i, k) => colours[i]!.forEach((v, c) => (this.c[from + k * 3 + c] = v)));
    }
  }
}

/** `water`: its level on the two sides. */
export function buildCrossing(f: Weathered, c: Crossing, water: readonly [number, number]): void {
  const point = (s: number, y: number, o: number): V => {
    const [x, z] = placeOf(c, s, o);
    return [x, y, z];
  };
  /** An upright wall over a line on the ground, from `low` up to `high(t)`. */
  const wall = (p: XZ, q: XZ, low: number, high: (t: number) => number, level: number, cell = 0.14): void => {
    const long = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const cols = Math.max(1, Math.ceil(long / cell));
    const rows = Math.max(1, Math.ceil((Math.max(high(0), high(1)) - low) / cell));
    const at = (i: number, j: number): { v: V; c: Rgb; uv: [number, number] } => {
      const t = i / cols;
      const top = high(t);
      const y = low + ((top - low) * j) / rows;
      const [s, o] = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
      const a = s + o * 0.7;
      const { tone, moss } = weather(a, top - y, y - level);
      return { v: point(s, y, o), c: mix(CONCRETE.colour.map((v, k) => v * tone[k]!) as unknown as Rgb, MOSS, moss * 0.75), uv: [a, y] };
    };
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
      const k = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)];
      f.shaded(k.map((e) => e.v) as [V, V, V, V], k.map((e) => e.c), CONCRETE, k.map((e) => e.uv));
    }
  };
  /** Level joints on a wall, cut off where its top slopes below them. `side`: which way is out. */
  const joints = (p: XZ, q: XZ, high: (t: number) => number, level: number, from: number, side: XZ): void => {
    for (let y = from - JOINT; y > level - 0.1; y -= JOINT) {
      const end = high(1) >= y + 0.05 ? 1 : (high(0) - y - 0.05) / (high(0) - high(1));
      if (end <= 0) continue;
      const a = (t: number, h: number): V => point(p[0] + (q[0] - p[0]) * t + side[0] * 0.004, h, p[1] + (q[1] - p[1]) * t + side[1] * 0.004);
      f.quad(a(0, y), a(end, y), a(end, y + 0.014), a(0, y + 0.014), { ...CONCRETE, colour: mix(CONCRETE.colour, [0, 0, 0], y - level < 0.3 ? 0.85 : 0.6) });
    }
  };
  /** A slab on a wall: along p → q, `half` to both sides, underside on `y`. */
  const slab = (p: XZ, q: XZ, yp: number, yq: number, out: XZ, inn: XZ, high: number, inner = 0): void => {
    const at = (e: XZ, y: number, by: XZ): V => point(e[0] + by[0], y, e[1] + by[1]);
    const long = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const n = Math.max(1, Math.round(long / CAP.piece));
    for (let i = 0; i < n; i++) {
      const [t, u] = [(i + (i ? 0.006 / (long / n) : 0)) / n, (i + 1) / n];
      const [a, b] = [t, u].map((k): XZ => [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k]) as [XZ, XZ];
      const [ya, yb] = [yp + (yq - yp) * t, yp + (yq - yp) * u];
      const tone = 0.9 + 0.14 * noise(i * 3.7 + p[0], p[1]);
      const own = { ...SLABS, colour: SLABS.colour.map((v) => v * tone) as unknown as Rgb };
      f.quad(at(a, ya + high, out), at(b, yb + high, out), at(b, yb + high, inn), at(a, ya + high, inn), own);
      f.quad(at(a, ya, out), at(b, yb, out), at(b, yb + high, out), at(a, ya + high, out), own);
      f.quad(at(a, ya - inner, inn), at(b, yb - inner, inn), at(b, yb + high, inn), at(a, ya + high, inn), own);
      f.quad(at(a, ya, out), at(b, yb, out), at(b, yb, [0, 0]), at(a, ya, [0, 0]), BLACK);
      // dark in the joints, closed at the two ends
      if (i) f.quad(at(a, ya + 0.004, out.map((v) => v * 0.98) as unknown as XZ), at(a, ya + 0.004, inn), at(a, ya + high - 0.004, inn), at(a, ya + high - 0.004, out), BLACK);
      for (const [e, y] of [...(i ? [] : [[a, ya] as const]), ...(i < n - 1 ? [] : [[b, yb] as const])]) f.quad(at(e, y - inner, out), at(e, y - inner, inn), at(e, y + high, inn), at(e, y + high, out), own);
      // its two ends stand in the ground
      if (inner) for (const [e, y, d] of [...(i ? [] : [[a, ya, 1] as const]), ...(i < n - 1 ? [] : [[b, yb, -1] as const])]) {
        const g: XZ = [e[0] + ((q[0] - p[0]) / long) * d * CAP.end, e[1] + ((q[1] - p[1]) / long) * d * CAP.end];
        f.quad(at(e, y - inner, out), at(g, y - inner, out), at(g, y, out), at(e, y, out), own);
        f.quad(at(g, y - inner, out), at(g, y - inner, inn), at(g, y, inn), at(g, y, out), own);
      }
    }
  };
  /** Underside of the deck over the opening. */
  const ceiling = (w: Side): number => Math.min(...[0, 0.5, 1].map((t) => topAt(w, w.open[0] + (w.open[1] - w.open[0]) * t))) - SLAB;

  c.sides.forEach((w, n) => {
    if (n === c.blind) return;
    const way = Math.sign(w.o);
    const [foot, level, roof] = [w.bed - FOOT, water[n]!, ceiling(w)];
    const high = (p: number, q: number) => (t: number): number => lineAt(w, p + (q - p) * t);
    // behind the filled corners it is only there so that nothing gapes
    if (!c.grass) for (const [p, q] of [[w.from, w.wings[0].s], [w.wings[1].s, w.to]] as const) if (q - p > 0.05) wall([p, w.o], [q, w.o], foot, high(p, q), level, 0.45);
    // posts and beam of the frame
    const front = w.o + way * FRAME.out;
    const [l, r] = w.open;
    for (const [p, q] of [[w.wings[0].s, l], [r, w.wings[1].s]] as const) wall([p, front], [q, front], foot, high(p, q), level);
    wall([l, front], [r, front], roof, high(l, r), level);
    f.quad(point(l, roof, front), point(r, roof, front), point(r, roof, w.o - way * 0.3), point(l, roof, w.o - way * 0.3), { ...CONCRETE, colour: mix(CONCRETE.colour, [0, 0, 0], 0.75) });
    // the slab from end to end; no way on it, no slab
    if (c.grass) slab([w.wings[0].s, w.o], [w.wings[1].s, w.o], lineAt(w, w.wings[0].s) + THIN.over - THIN.high, lineAt(w, w.wings[1].s) + THIN.over - THIN.high, [0, way * (FRAME.out + THIN.out)], [0, way * (FRAME.out + THIN.out - THIN.wide)], THIN.high);
    else slab([w.from, w.o], [w.to, w.o], w.line[0], w.line[1], [0, way * (FRAME.out + CAP.out)], [0, way * (CAP.out + FRAME.out - CAP.wide)], CAP.high, CAP.inner);
    for (const v of w.wings) {
      const d = Math.sign(v.end[0] - v.s);
      const long = Math.hypot(v.end[0] - v.s, v.end[1] - w.o);
      const start: XZ = [v.s, w.o + way * 0.02];
      const [u0, u1] = [(v.end[0] - v.s) / long, (v.end[1] - w.o) / long];
      // towards the water
      const out: XZ = [-d * Math.abs(u1), way * Math.abs(u0)];
      const from = lineAt(w, v.s) - WING.cap;
      const top = (t: number): number => from + (v.y - from) * t;
      wall(start, v.end, foot, top, level);
      joints(start, v.end, top, level, lineAt(w, v.s), out);
      const back: XZ = [v.end[0] - out[0] * WING.thick, v.end[1] - out[1] * WING.thick];
      wall(v.end, back, foot, () => v.y, level, 0.22);
      const by = (k: number): XZ => [out[0] * k, out[1] * k];
      slab(start, [v.end[0] + u0 * 0.05, v.end[1] + u1 * 0.05], from, v.y, by(0.05), by(-WING.thick - 0.05), WING.cap);
      // stones washed against its foot
      for (let i = 0; i < 6; i++) {
        const [a, b, e] = [noise(v.s * 7 + i * 5.3, n), noise(v.s * 3 + i * 7.7, n + 4), noise(i * 9.1, v.s)];
        const size = 0.09 + 0.15 * a * b + 0.05 * e;
        const t = 0.15 + (0.9 * (i + a)) / 6;
        const [x, y, z] = point(start[0] + u0 * long * t + out[0] * (0.1 + 0.25 * b), level - size * 0.25, start[1] + u1 * long * t + out[1] * (0.1 + 0.25 * b));
        const k = 0.45 + 0.5 * e;
        f.ball(x, y, z, size, { ...STONE, colour: STONE.colour.map((q) => q * k) as unknown as Rgb }, 0, [1.25, 0.65, 0.9 + 0.3 * b], 7);
      }
    }
    if (!c.bare && !c.grass) railing(f, point, w, way);
  });

  // the passage: light falls in from both ends and is soon gone; the water in it is as dark
  const [l, r] = c.sides;
  const cuts = [0, 0.07, 0.16, 0.3, 0.5, 0.7, 0.84, 0.93, 1];
  /** Share of the passage to its nearest open end. */
  const inward = (t: number): number => (c.blind === undefined ? Math.min(t, 1 - t) : c.blind ? t : 1 - t);
  const light = (t: number): number => 0.03 + 0.4 * Math.max(0, 1 - inward(t) / 0.28) ** 2;
  const at = (i: 0 | 1, t: number, y: readonly [number, number], lift = 0): V => point(l.open[i] + (r.open[i] - l.open[i]) * t, y[0] + (y[1] - y[0]) * t + lift, l.o + (r.o - l.o) * t);
  const [low, up] = [[l.bed - FOOT, r.bed - FOOT], [ceiling(l), ceiling(r)]] as [[number, number], [number, number]];
  const grey = (t: number, k = 1): Rgb => CONCRETE.colour.map((v) => v * light(t) * k) as unknown as Rgb;
  const plain = [[0, 0], [1, 0], [1, 1], [0, 1]] as const;
  // where it goes on as a pipe one looks into the dark
  const end = c.blind ? 0.45 : 0.55;
  if (c.blind !== undefined) f.quad(at(0, end, low), at(1, end, low), at(1, end, up), at(0, end, up), BLACK);
  cuts.slice(1).forEach((q, k) => {
    const p = cuts[k]!;
    for (const i of [0, 1] as const) f.shaded([at(i, p, low), at(i, q, low), at(i, q, up), at(i, p, up)], [grey(p, 0.5), grey(q, 0.5), grey(q), grey(p)], CONCRETE, plain);
    f.shaded([at(0, p, up), at(1, p, up), at(1, q, up), at(0, q, up)], [grey(p, 0.6), grey(p, 0.6), grey(q, 0.6), grey(q, 0.6)], CONCRETE, plain);
    {
      // at the ends as the water before it, so that it does not look like a floor
      const dark = (t: number): Rgb => [0.1, 0.12, 0.11].map((v) => v * (0.16 + 0.84 * Math.max(0, 1 - inward(t) / 0.35) ** 1.5)) as unknown as Rgb;
      f.shaded([at(0, p, water as [number, number], 0.015), at(1, p, water as [number, number], 0.015), at(1, q, water as [number, number], 0.015), at(0, q, water as [number, number], 0.015)], [dark(p), dark(p), dark(q), dark(q)], BLACK, plain);
    }
  });
}

/** Places of the posts, metres along the way: evenly spaced, one at each end. */
export function postsOf(w: Side): number[] {
  const [a, b] = [w.from + 0.15, w.to - 0.15];
  const n = Math.max(1, Math.round((b - a) / RAIL.step));
  return Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n);
}

function railing(f: Form, point: (s: number, y: number, o: number) => V, w: Side, way: number): void {
  const o = w.o - way * RAIL.in;
  const base = (s: number): number => lineAt(w, s) + CAP.high;
  const s = postsOf(w);
  for (const p of s) {
    f.rod(point(p, base(p), o), point(p, base(p) + RAIL.high, o), 0.024, STEEL, 8);
    const k = 0.07;
    const corner = (i: number, h: number): V => point(p + (i === 0 || i === 3 ? -k : k), base(p) + h, o + (i < 2 ? -k : k));
    f.quad(corner(0, 0.012), corner(1, 0.012), corner(2, 0.012), corner(3, 0.012), STEEL);
    for (let i = 0; i < 4; i++) f.quad(corner(i, 0), corner((i + 1) % 4, 0), corner((i + 1) % 4, 0.012), corner(i, 0.012), STEEL);
  }
  const [a, b] = [s[0]!, s.at(-1)!];
  for (const [h, r] of [[RAIL.high, 0.026], [0.52, 0.018]] as const) f.rod(point(a, base(a) + h, o), point(b, base(b) + h, o), r, STEEL, 8);
  for (const e of [a, b]) f.ball(...(point(e, base(e) + RAIL.high, o) as [number, number, number]), 0.027, STEEL, 0, [1, 1, 1], 8);
}

/** What one bumps into: the slab with its railing, the frame beside the opening, the wing walls. */
export function boxesOf(c: Crossing): BoxCollision[] {
  const box = (p: XZ, q: XZ, half: number, y0: number, y1: number): BoxCollision => {
    const [[ax, az], [bx, bz]] = [placeOf(c, ...p), placeOf(c, ...q)];
    return { x: (ax + bx) / 2, z: (az + bz) / 2, y0, y1, hx: Math.hypot(bx - ax, bz - az) / 2, hz: half, rotation: Math.atan2(az - bz, bx - ax), sort: 'wall' };
  };
  return open(c).flatMap((w) => {
    const way = Math.sign(w.o);
    const [high, low] = [Math.max(...w.line), w.bed - FOOT];
    const o = w.o - way * RAIL.in;
    const [from, to] = concreteOf(c, w);
    return [
      box([from, o], [to, o], 0.16, Math.min(...w.line) - 0.2, high + (c.grass ? 0 : CAP.high + (c.bare ? 0 : RAIL.high))),
      ...w.wings.flatMap((v, i) => [
        box([i ? w.open[1] : from, w.o - way * 0.1], [i ? to : w.open[0], w.o - way * 0.1], 0.15, low, high),
        box([v.s, w.o], [(v.s + v.end[0]) / 2, (w.o + v.end[1]) / 2], 0.12, low, (high + v.y) / 2),
        box([(v.s + v.end[0]) / 2, (w.o + v.end[1]) / 2], v.end, 0.12, low, v.y),
      ]),
    ];
  });
}

/** An edging stone that holds the end of a paving: flush with it, a hand wide, its foot in the ground. `line`: along the paving's edge. */
export function edging(f: Form, line: readonly V[]): void {
  const [p, q] = [line[0]!, line.at(-1)!];
  const long = Math.hypot(q[0] - p[0], q[2] - p[2]);
  const [nx, nz] = [(q[2] - p[2]) / long, -(q[0] - p[0]) / long];
  const side = (v: V, by: number, y: number): V => [v[0] + nx * by, v[1] + y, v[2] + nz * by];
  for (let i = 0; i + 1 < line.length; i++) {
    const [a, b] = [line[i]!, line[i + 1]!];
    f.quad(side(a, -0.06, 0.012), side(b, -0.06, 0.012), side(b, 0.06, 0.012), side(a, 0.06, 0.012), SLABS);
    for (const by of [-0.06, 0.06]) f.quad(side(a, by, -0.4), side(b, by, -0.4), side(b, by, 0.012), side(a, by, 0.012), SLABS);
  }
  for (const e of [p, q]) f.quad(side(e, -0.06, -0.4), side(e, 0.06, -0.4), side(e, 0.06, 0.012), side(e, -0.06, 0.012), SLABS);
}
