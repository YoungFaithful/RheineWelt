// The cable-stayed footbridge at the harbour mouth: a slim deck of planks between white railings, and over it four tubes of dark
// steel that lean together and meet high over its middle. Built in the frame of the bridge: x along it, z across, y above the sea.
import type { BoxCollision } from '../../core/types';
import type { Form } from '../boulevard/form';
import { paint } from '../boulevard/look';
import type { V } from '../riverside/shape';
import { joints, landingSides, MOUTH as M, MOUTH_AXIS as AXIS, mouthAt } from './plan';

const PLANKS = paint('planks', '#a79c92');
const KERB = paint('plain', '#6c6b68');
const TUBE = paint('plain', '#5f6163');
const WHITE = paint('plain', '#eeeeea');
const ROPE = paint('plain', '#8d9294');
const BELOW = paint('plain', '#4b4e50');
const CONCRETE = paint('stucco', '#a09c92');
const STONE = paint('stucco', '#837c71');

const inFrame = (f: Form, what: () => void): void => f.at(AXIS.a[0], 0, AXIS.a[1], AXIS.turn, what);
const HIGH = 1.15;
/** Half the depth of the deck's steel. */
const DEEP = 0.5;
/** Metres from bar to bar of the railing. */
const BARS = 0.12;

/** An upright box round a line on the deck. */
function guard(out: BoxCollision[], a: readonly [number, number], b: readonly [number, number], y0: number, y1: number): void {
  const [p, q] = [AXIS.at(...a), AXIS.at(...b)];
  out.push({ x: (p[0] + q[0]) / 2, z: (p[1] + q[1]) / 2, y0, y1, hx: Math.hypot(q[0] - p[0], q[1] - p[1]) / 2, hz: 0.06, rotation: Math.atan2(-(q[1] - p[1]), q[0] - p[0]) });
}

/** White railing from a to b: a post at least every 2.4 m, thin bars close together, a flat rail for the hand. */
function railing(f: Form, solids: BoxCollision[], a: readonly [number, number], b: readonly [number, number]): void {
  const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const at = (t: number, up: number, side = 0): V => {
    const s = a[0] + ((b[0] - a[0]) * t) / long;
    return [s - ((b[1] - a[1]) / long) * side, mouthAt(s) + up, a[1] + ((b[1] - a[1]) * t) / long + ((b[0] - a[0]) / long) * side];
  };
  const posts = joints(0, long, 2.4);
  posts.forEach((t, i) => {
    f.rod(at(t, -0.1), at(t, HIGH), 0.035, WHITE, 4);
    if (!i) return;
    const was = posts[i - 1]!;
    f.quad(at(was, HIGH + 0.02, -0.06), at(t, HIGH + 0.02, -0.06), at(t, HIGH + 0.02, 0.06), at(was, HIGH + 0.02, 0.06), WHITE);
    for (const side of [-0.06, 0.06]) f.quad(at(was, HIGH - 0.03, side), at(t, HIGH - 0.03, side), at(t, HIGH + 0.02, side), at(was, HIGH + 0.02, side), WHITE);
    f.rod(at(was, 0.1), at(t, 0.1), 0.02, WHITE, 4);
    const n = Math.max(1, Math.round((t - was) / BARS));
    for (let k = 1; k < n; k++) f.rod(at(was + ((t - was) * k) / n, 0.1), at(was + ((t - was) * k) / n, HIGH - 0.02), 0.011, WHITE, 3);
  });
  for (const [p, q] of joints(0, long, 8).map((t, i, all) => [all[i - 1], t] as const)) if (p !== undefined) {
    const [c, d] = [at(p, 0), at(q, 0)];
    guard(solids, [c[0], c[2]], [d[0], d[2]], Math.min(c[1], d[1]) - 0.3, Math.max(c[1], d[1]) + HIGH);
  }
}

export function buildMouthDeck(f: Form): BoxCollision[] {
  const { deck: { from, to, edges: [o0, o1] }, ends, water, post } = M;
  const solids: BoxCollision[] = [];
  inFrame(f, () => {
    const s = joints(from, to, 2.5);
    for (let i = 0; i + 1 < s.length; i++) {
      const [a, b] = [s[i]!, s[i + 1]!];
      const [p, q] = [mouthAt(a), mouthAt(b)];
      const size = PLANKS.size;
      f.quad([a, p, o0], [b, q, o0], [b, q, o1], [a, p, o1], PLANKS, 0, [a / size, o0 / size, b / size, o1 / size]);
      for (const [o, way] of [[o0, -1], [o1, 1]] as const) {
        f.block(a, b, Math.min(o, o + way * 0.16), Math.max(o, o + way * 0.16), [p - DEEP, q - DEEP], [p + 0.07, q + 0.07], KERB, 'lr');
        f.quad([a, p + 0.07, o], [b, q + 0.07, o], [b, q, o], [a, p, o], KERB);
      }
      f.quad([a, p - DEEP, o0], [b, q - DEEP, o0], [b, q - DEEP, o1], [a, p - DEEP, o1], BELOW);
    }
    for (const side of [o0 + 0.03, o1 - 0.03]) railing(f, solids, [from, side], [to, side]);
    ends.forEach((end) => {
      const y = mouthAt(end.ring[0]![0]);
      const c = end.ring.map(([x, z]): V => [x, y, z]);
      for (let i = 1; i + 1 < c.length; i++) {
        const t = [c[0]!, c[i]!, c[i + 1]!] as const;
        f.tri(...t, PLANKS, 0, t.flatMap((v) => [v[0] / PLANKS.size, v[2] / PLANKS.size]));
        const low = t.map((v): V => [v[0], y - DEEP, v[2]]) as [V, V, V];
        f.tri(...low, BELOW);
      }
      c.forEach((a, i) => {
        const b = c[(i + 1) % c.length]!;
        f.quad([a[0], y - DEEP, a[2]], [b[0], y - DEEP, b[2]], [b[0], y + 0.01, b[2]], [a[0], y + 0.01, a[2]], KERB);
      });
      for (const [a, b] of landingSides(end)) {
        // a hand's breadth inside of the edge
        const [x, z] = [end.ring.reduce((n, v) => n + v[0], 0) / 5, end.ring.reduce((n, v) => n + v[1], 0) / 5];
        const inner = ([p, q]: readonly [number, number]): readonly [number, number] => [p + (x - p) * 0.02, q + (z - q) * 0.02];
        railing(f, solids, inner(a), inner(b));
      }
      // the block on which the landing and the feet of the mast rest
      const [b0, b1] = end.block;
      f.block(b0, b1, -3.7, 3.2, [water, water], [y - DEEP - 0.01, y - DEEP - 0.01], CONCRETE, 'ut');
      const [x, z] = AXIS.at((b0 + b1) / 2, -0.25);
      solids.push({ x, z, y0: water, y1: y - DEEP, hx: (b1 - b0) / 2, hz: 3.45, rotation: AXIS.turn });
    });
    const y = mouthAt(post[0]);
    f.box(post[0], y - 0.6, post[1], 0.55, 1.85, 0.55, STONE);
    f.box(post[0], y + 1.25, post[1], 0.66, 0.12, 0.66, STONE, '');
    guard(solids, [post[0] - 0.3, post[1]], [post[0] + 0.3, post[1]], y - 0.6, y + 1.3);
  });
  return solids;
}

/** The mast of four tubes, its ties, and the ropes that carry the deck. */
export function buildMast(f: Form): BoxCollision[] {
  const { tubes: { feet, apart, middle, top: [st, yt], r, ties }, stays, deck: { edges } } = M;
  const solids: BoxCollision[] = [];
  inFrame(f, () => {
    const head = r * 1.02;
    const tube = (s: number, side: number, foot: number): V => {
      const t = (s - foot) / (st - foot);
      const y0 = mouthAt(foot) - DEEP - 0.3;
      return [s, y0 + (yt - y0) * t, middle + side * (apart + (head - apart) * t)];
    };
    feet.forEach((foot, i) => {
      for (const side of [-1, 1]) {
        f.rod(tube(foot, side, foot), tube(st, side, foot), r, TUBE, 14);
        // solid as high as somebody walking beside it
        for (let k = 0; k < 4; k++) {
          const s = foot + (i ? -1 : 1) * (k * 1.6 + 0.4);
          const p = tube(s, side, foot);
          guard(solids, [s - 0.8, p[2]], [s + 0.8, p[2]], p[1] - 1, p[1] + 0.9);
        }
      }
      const tie = ties[i]!;
      f.rod(tube(tie, -1, foot), tube(tie, 1, foot), r * 0.68, TUBE, 12);
    });
    // the knot where all four meet
    f.rod([st - 0.75, yt, middle], [st + 0.75, yt, middle], r * 1.25, TUBE, 12);
    for (const e of [-0.75, 0.75]) for (const side of [-1, 1]) f.ball(st + e * 0.1, yt, middle + side * head, r, TUBE, 0, [1, 1, 1], 12);
    f.box(st, yt - 1.05, middle, 0.7, 0.9, 0.16, TUBE, '');
    for (const s of stays) for (const side of [-1, 1]) {
      const a: V = [s, mouthAt(s) - 0.15, side < 0 ? edges[0] - 0.22 : edges[1] + 0.22];
      const b: V = [st + (s < st ? -0.2 : 0.2), yt - 0.85, middle + side * 0.12];
      const long = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      const on = (d: number): V => [0, 1, 2].map((i) => a[i]! + ((b[i]! - a[i]!) * d) / long) as unknown as V;
      f.rod(a, on(2.3), 0.1, WHITE, 8);
      f.rod(on(2.25), b, 0.032, ROPE, 5);
      f.box(a[0], a[1] - 0.3, a[2], 0.4, 0.34, 0.3, KERB, '');
    }
  });
  return solids;
}
