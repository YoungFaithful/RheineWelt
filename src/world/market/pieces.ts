// What stands on a market besides the huts: tree, wooden pyramid, carousel, strings of lights, tables and small things.
// Lengths in metres; everything has its foot at y = 0.
import * as THREE from 'three';
import { GOLD, IRON, RED, sprig, star, WARM, type Bulb } from './hut';
import { ARCH, PICTURE } from './look';
import { TABLE } from './plan';
import { rgb, type Rgb, type Shape } from './shape';

const BULB = 5;
const CABLE = rgb(0x1c1a18);
type P3 = readonly [number, number, number];
/** Where a string of lights ends. */
export interface End {
  x: number;
  y: number;
  z: number;
  tree: boolean;
}

/** A tall fir: a dark core and drooping branches, warm lights and balls at their ends. */
/** `small` = one in a pot, only its branches. */
export function tree(s: Shape, l: Shape, h: number, bulb: Bulb, small = false): void {
  let seed = 11;
  const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const [low, wide, q0] = small ? [0.4, h * 0.27, 0.45] : [1.5, h * 0.24, 1];
  const reach = (y: number): number => wide * ((h - y) / (h - low)) ** 0.9;
  // a box of boards round the foot
  if (!small) s.box(0, 0.25, 0, 1.7, 1.1, 1.7, rgb(0x8a5a30), 0.1, PICTURE.boards);
  s.turned(0, 0, [[0.2 * q0, small ? 0.2 : 0.5], [0.16 * q0, low + q0]], 7, rgb(0x3a2718));
  s.turned(0, 0, [[0, low], [wide * 0.6, low + 0.35], [wide * 0.34, low + (h - low) * 0.45], [0, h - 0.5 * q0]], 12, [0.008, 0.02, 0.01], 0.2);
  const n = Math.round(h * 95);
  for (let i = 0; i < n; i++) {
    const up = 1 - Math.sqrt(1 - (i + rnd()) / (n + 1)); // more of them below, where the tree is wide
    const y = low + (h - low - 0.4 * q0) * up;
    const t = i * 2.39996 + rnd() * 0.5;
    const r = reach(y) * (0.82 + rnd() * 0.26) + 0.08 * q0;
    const [c, q] = [Math.cos(t), Math.sin(t)];
    const half = 0.12 * q0 + r * 0.1;
    const drop = 0.12 * q0 + r * 0.2;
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
    if (i % 2 === 0) bulb(tip[0], tip[1] + 0.05, tip[2], i % 8 === 0, WARM, small ? 0.02 : 0.045);
    else if (i % 10 === 1) l.ball(tip[0] * 0.98, tip[1] - 0.12 * q0, tip[2] * 0.98, small ? 0.035 : 0.11, i % 20 === 1 ? RED : GOLD, 0.45);
  }
  if (!small) star(l, 0, h + 0.1, 0, h * 0.02, rgb(0xffd070), 2.6);
}

/** A string of lights that hangs through; `large` = with a big star in the middle. */
export function string(s: Shape, a: End, b: End, treeHeight: number, bulb: Bulb, large = false): void {
  // at the tree it ends on the branches, at a hut on a pole over the ridge
  const flat = Math.hypot(b.x - a.x, b.z - a.z);
  const cut = (p: End, o: End): P3 => {
    if (!p.tree) {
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
  if (!large) return;
  // it hangs across the lane and is seen along it
  const m = at(n / 2);
  const was = s.at.clone();
  s.at.multiply(new THREE.Matrix4().makeRotationY(-Math.atan2(q[2] - p[2], q[0] - p[0])).setPosition(m[0], m[1] - 0.62, m[2]));
  spikes(s, 0.3);
  s.at.copy(was);
}

/** A paper star with many points, lit from inside: dark at the tips, bright where they meet. */
function spikes(s: Shape, r: number): void {
  const n = 22;
  const [inner, tip]: [Rgb, Rgb] = [[1, 0.8, 0.42], [0.9, 0.34, 0.12]];
  for (let i = 0; i < n; i++) {
    const y = 1 - ((i + 0.5) / n) * 2;
    const t = i * 2.39996;
    const d = new THREE.Vector3(Math.cos(t) * Math.sqrt(1 - y * y), y, Math.sin(t) * Math.sqrt(1 - y * y));
    const u = new THREE.Vector3(0.3, 1, 0.2).cross(d).normalize();
    const w = u.clone().cross(d).negate();
    const long = r * (i % 2 ? 1 : 0.8);
    const at = (k: number): P3 => {
      const a = (k / 4) * 2 * Math.PI;
      const q = d.clone().multiplyScalar(r * 0.3).addScaledVector(u, Math.cos(a) * r * 0.17).addScaledVector(w, Math.sin(a) * r * 0.17);
      return [q.x, q.y, q.z];
    };
    const top: P3 = [d.x * long, d.y * long, d.z * long];
    for (let k = 0; k < 4; k++) s.tri(at(k), at(k + 1), top, [inner, inner, tip], [3.4, 2.6, 0.9]);
  }
}

/** What turns: platform, column, roof in red and white, eight horses. */
export function carousel(s: Shape, r: number): void {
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

/** The foot of a pyramid: a round stall, open all round, that sells what is warm. */
export function pyramidFoot(s: Shape, l: Shape, h: number, bulb: Bulb): void {
  const r = h * 0.2;
  const wood = rgb(0x8a5a30);
  s.turned(0, 0, [[r, -0.4], [r, 1.02], [r + 0.16, 1.04], [r + 0.16, 1.1], [0, 1.1]], 12, (i, k) => (i === 0 && k % 2 ? rgb(0x7a4c26) : wood), 0.3);
  // in the middle a scene behind candles: large carved figures round a trunk
  s.turned(0, 0, [[0.16, 1.1], [0.13, 2.5]], 9, rgb(0x6d4422), 0.7);
  s.turned(0, 0, [[r * 0.8, 1.1], [r * 0.8, 1.2], [0, 1.2]], 16, rgb(0xa06a38), 0.8);
  const cloth = [RED, rgb(0xf0e6d2), rgb(0x2b4f8c), rgb(0x2f6b45), GOLD];
  for (let k = 0; k < 9; k++) {
    const t = (k / 9) * 2 * Math.PI;
    const [x, z, g] = [Math.sin(t) * r * 0.5, Math.cos(t) * r * 0.5, k % 3 ? 0.86 : 1.02];
    s.turned(x, z, [[0.17 * g, 1.2], [0.11 * g, 1.2 + 0.5 * g], [0.13 * g, 1.2 + 0.62 * g], [0, 1.2 + 0.7 * g]], 9, (i) => (i === 1 ? GOLD : cloth[k % 5]!), 1.1);
    s.ball(x, 1.2 + 0.79 * g, z, 0.085 * g, rgb(0xeec9a0), 1.1);
    s.turned(x, z, [[0.09 * g, 1.2 + 0.84 * g], [0.075 * g, 1.2 + 0.93 * g], [0, 1.2 + (k % 3 ? 1.02 : 0.95) * g]], 8, k % 3 ? cloth[(k + 2) % 5]! : GOLD, 1);
    const u = ((k + 0.5) / 9) * 2 * Math.PI;
    const [cx, cz] = [Math.sin(u) * r * 0.72, Math.cos(u) * r * 0.72];
    s.turned(cx, cz, [[0.035, 1.2], [0.035, 1.52], [0, 1.52]], 7, rgb(0xf4ead2), 1.2);
    bulb(cx, 1.58, cz, true, WARM, 0.045);
  }
  s.turned(0, 0, [[0, 2.44], [r + 0.5, 2.4]], 16, wood, 0.5);
  s.turned(0, 0, [[r + 0.5, 2.4], [r + 0.5, 2.62], [r * 0.8, 3]], 16, (i, k) => (i ? rgb(0x6d3224) : k % 2 ? GOLD : RED), 0.5);
  for (let k = 0; k < 8; k++) {
    const t = ((k + 0.5) / 8) * 2 * Math.PI;
    s.box(Math.sin(t) * r, 1.75, Math.cos(t) * r, 0.1, 1.4, 0.1, wood, 0.6);
  }
  for (let k = 0; k < 150; k++) {
    const t = (k / 150) * 2 * Math.PI;
    const [x, z] = [Math.sin(t) * (r + 0.54), Math.cos(t) * (r + 0.54)];
    sprig(l, x, 2.38, z, k);
    if (k % 6 === 0) bulb(x, 2.3, z, k % 12 === 0);
  }
  // it is a mulled wine stall: mugs all round, its sign on four sides, globe lamps on red posts at the edge
  for (let k = 0; k < 40; k++) {
    const t = (k / 40) * 2 * Math.PI;
    if (k % 5 < 3) l.turned(Math.sin(t) * (r + 0.05), Math.cos(t) * (r + 0.05), [[0.036, 1.1], [0.042, 1.2], [0.036, 1.18], [0, 1.18]], 7, k % 4 ? RED : rgb(0xf0e6d2), 0.7);
  }
  const was = l.at.clone();
  for (let k = 0; k < 4; k++) {
    l.at.copy(was).multiply(new THREE.Matrix4().makeRotationY((k * Math.PI) / 2));
    const z = -(r + 0.53);
    l.quad([0.85, 2.41, z], [-0.85, 2.41, z], [-0.85, 2.62, z], [0.85, 2.62, z], [1, 1, 1], 1.4, PICTURE.sign({ x: 0, z: 0, to: 0, w: 3, kind: 'gluehwein' }));
  }
  l.at.copy(was);
  for (let k = 0; k < 8; k++) {
    const t = ((k + 0.5) / 8) * 2 * Math.PI;
    const [x, z] = [Math.sin(t) * (r + 0.4), Math.cos(t) * (r + 0.4)];
    s.box(x, 2.8, z, 0.05, 0.36, 0.05, RED, 0.6);
    bulb(x, 3.04, z, true, WARM, 0.09);
  }
}

/** What turns on it: floors that grow smaller with figures and candles, and the wings on top. */
export function pyramidRotor(s: Shape, h: number): void {
  const [r0, low] = [h * 0.2, 2.95];
  const floors = 4;
  const each = (h - low - 0.9) / floors;
  const wood = rgb(0xa06a38);
  const [red, white, blue, green] = [RED, rgb(0xf0e6d2), rgb(0x2b4f8c), rgb(0x2f6b45)];
  for (let f = 0; f < floors; f++) {
    const [r, y] = [r0 * (0.98 - f * 0.2), low + f * each];
    s.turned(0, 0, [[0, y - 0.1], [r, y - 0.08], [r + 0.05, y], [r, y + 0.03], [0, y + 0.03]], 20, wood, 0.3);
    // every floor has an edge of light
    s.turned(0, 0, [[r + 0.055, y - 0.03], [r + 0.055, y + 0.02]], 24, WARM, 3);
    s.turned(0, 0, [[0.1, y], [0.08, y + each]], 7, rgb(0x6d4422), 0.5);
    const n = 12 - f * 2;
    for (let k = 0; k < n; k++) {
      const t = (k / n) * 2 * Math.PI;
      const [x, z] = [Math.sin(t), Math.cos(t)];
      if (k % 2) s.box(x * r * 0.76, y + each / 2 - 0.05, z * r * 0.76, 0.05, each - 0.1, 0.05, wood, 0.4);
      // a little figure: skirt, body, head, hat
      const g = Math.min(0.62, each * 0.62);
      s.turned(x * r * 0.68, z * r * 0.68, [[g * 0.2, y + 0.03], [g * 0.12, y + g * 0.6], [0, y + g * 0.62]], 7, [red, white, blue, green][(k + f) % 4]!, 0.9);
      s.ball(x * r * 0.68, y + g * 0.74, z * r * 0.68, g * 0.12, rgb(0xeec9a0), 0.9);
      s.turned(x * r * 0.68, z * r * 0.68, [[g * 0.13, y + g * 0.82], [0, y + g * 1.02]], 6, (k + f) % 2 ? GOLD : red, 0.9);
    }
  }
  const top = low + floors * each;
  s.turned(0, 0, [[0.12, top - 0.1], [0.16, top + 0.1], [0, top + 0.5]], 8, GOLD, 0.9);
  for (let k = 0; k < 10; k++) {
    const t = (k / 10) * 2 * Math.PI;
    const [c, q] = [Math.cos(t), Math.sin(t)];
    const at = (a: number, b: number, y: number): P3 => [c * a - q * b, y, q * a + c * b];
    const [a, b, d, e] = [at(0.15, -0.05, top + 0.12), at(r0 * 1.25, -0.24, top + 0.08), at(r0 * 1.25, 0.24, top + 0.42), at(0.15, 0.05, top + 0.2)];
    s.quad(a, b, d, e, RED, 0.3);
    s.quad(e, d, b, a, RED, 0.35);
    for (const [u, w] of [[a, b], [b, d], [d, e]] as const) for (const n of [-1, 1]) s.strip(u, w, [0, n, 0], 0.04, WARM, 3);
  }
}

/** A post for strings of lights, wound with a garland. */
export function post(s: Shape, l: Shape, h: number, bulb: Bulb): void {
  s.box(0, h / 2, 0, 0.11, h, 0.11, rgb(0x5a3a20), 0.12);
  s.box(0, 0.12, 0, 0.62, 0.36, 0.62, rgb(0x7d5a38), 0.12, PICTURE.boards);
  for (let i = 0; i < h * 9; i++) {
    const [t, y] = [i * 0.8, 0.4 + i / 9.3];
    if (y > h) break;
    sprig(l, Math.sin(t) * 0.1, y, Math.cos(t) * 0.1, i);
    if (i % 5 === 0) bulb(Math.sin(t) * 0.14, y, Math.cos(t) * 0.14, i % 10 === 0);
  }
}

/** A young fir in a tub. */
export function littleTree(s: Shape, l: Shape, h: number, bulb: Bulb): void {
  s.turned(0, 0, [[0.2, -0.2], [0.24, 0.32], [0, 0.32]], 9, rgb(0x7d5a38), 0.15);
  if (l.fine) return tree(s, l, h, bulb, true);
  const rings = 5;
  for (let i = 0; i < rings; i++) {
    const [y, r] = [0.35 + (i * (h - 0.35)) / rings, 0.5 * (1 - i / rings) + 0.08];
    s.turned(0, 0, [[r, y], [0.04, y + (h - 0.35) / rings + 0.16]], 9, (_, k) => (k % 2 ? [0.03, 0.075, 0.036] : [0.05, 0.12, 0.055]), 0.35);
    for (let k = 0; k < 6; k++) {
      const t = k * 1.05 + i * 0.5;
      bulb(Math.sin(t) * r, y + 0.04, Math.cos(t) * r, k % 3 === 0, WARM, 0.026);
      if (k % 3 === 1) l.ball(Math.sin(t + 0.4) * r * 0.9, y + 0.02, Math.cos(t + 0.4) * r * 0.9, 0.045, i % 2 ? RED : GOLD, 0.6);
    }
  }
}

/** A bin of the town, a bale of straw, a barrel. */
export const bin = (s: Shape): void => {
  s.turned(0, 0, [[0.2, 0], [0.24, 0.86], [0.26, 0.86], [0.26, 0.92], [0.17, 0.92], [0.15, 0.7], [0, 0.7]], 12, rgb(0x2c3a33), 0.12);
};
export const bale = (s: Shape): void => s.box(0, 0.2, 0, 0.95, 0.42, 0.48, rgb(0xc9a653), 0.16, PICTURE.straw);
export const barrel = (s: Shape): void => s.turned(0, 0, [[0.24, -0.1], [0.31, 0.3], [0.32, 0.48], [0.3, 0.66], [0.25, 0.92], [0, 0.92]], 12, (i, k) => (i === 2 ? IRON : k % 2 ? rgb(0x7a4c26) : rgb(0x8a5a30)), 0.18);

/** A standing table with a red cloth, two mugs and a small lantern. */
export function table(s: Shape): void {
  const { radius: r, height: h } = TABLE;
  s.turned(0, 0, [[0.27, 0], [0.27, 0.04], [0, 0.05]], 8, IRON);
  s.turned(0, 0, [[r * 0.82, 0.03], [r * 0.4, h * 0.52], [r * 0.95, h - 0.09], [r, h], [0, h]], 14, (i, k) => (i < 2 && k % 2 ? rgb(0x8c1916) : RED), 0.12);
  for (const [x, z] of [[0.17, 0.08], [-0.1, 0.19]] as const) s.turned(x, z, [[0.04, h], [0.045, h + 0.1], [0, h + 0.09]], 6, rgb(0x23508a), 0.35);
  s.turned(-0.06, -0.1, [[0.035, h], [0.045, h + 0.09], [0, h + 0.1]], 6, GOLD, 1.8);
}

/** Height of the axle of a big wheel over the ground. */
export const axleOf = (r: number): number => r + 3.2;
/** Gondolas of a big wheel, and how far out they hang. */
export const GONDOLAS = 28;
export const hangAt = (r: number): number => r - 0.2;

/** What stands still of a big wheel: platform with steps and railing, two pairs of legs, the pay booth. The axle runs along z. */
export function wheelStand(s: Shape, l: Shape, r: number, bulb: Bulb): void {
  const white = rgb(0xe9ecef);
  const top = axleOf(r);
  s.box(0, 0.35, 0, 15, 0.9, 9, rgb(0x6d7278), 0.06);
  s.box(0, 0.82, 0, 15.2, 0.06, 9.2, rgb(0x8a6a48), 0.2, PICTURE.boards);
  for (const k of [-1, 1]) {
    // steps to both sides, and a railing with lights
    for (let i = 0; i < 4; i++) s.box(k * 4.2, 0.1 + i * 0.2, -4.75 - 0.3 * (3 - i), 3, 0.2, 0.32, rgb(0x8a8f94), 0.12);
    for (let i = 0; i <= 12; i++) {
      const x = -7.4 + (i * 14.8) / 12;
      if (k > 0 || Math.abs(Math.abs(x) - 4.2) > 1.5) {
        s.box(x, 1.35, k * 4.5, 0.05, 1, 0.05, white, 0.25);
        bulb(x, 1.92, k * 4.5, i % 2 === 0, WARM, 0.05);
      }
    }
    for (const y of [1.4, 1.84]) for (const [a, b] of k > 0 ? [[-7.4, 7.4]] : [[-7.4, -5.8], [-2.6, 2.6], [5.8, 7.4]]) s.box((a! + b!) / 2, y, k * 4.5, b! - a!, 0.05, 0.05, white, 0.25);
    // the legs lean against each other and carry the axle
    for (const side of [-1, 1]) {
      const [foot, head]: [P3, P3] = [[side * r * 0.36, 0.8, k * 4], [side * 0.35, top + 0.3, k * 1.9]];
      beam(s, foot, head, 0.42, white, 0.3);
      const n = Math.round(r * 1.6);
      for (let i = 1; i < n; i++) {
        const t = i / n;
        l.drop(foot[0] + (head[0] - foot[0]) * t, foot[1] + (head[1] - foot[1]) * t, foot[2] + (head[2] - foot[2]) * t + k * 0.24, 0.06, WARM, BULB);
      }
    }
    for (const t of [0.3, 0.6]) beam(s, [-r * 0.36 * (1 - t), 0.8 + (top - 0.5) * t, k * (4 - 2.1 * t)], [r * 0.36 * (1 - t), 0.8 + (top - 0.5) * t, k * (4 - 2.1 * t)], 0.2, white, 0.25);
  }
  beam(s, [0, top, -2.3], [0, top, 2.3], 0.7, rgb(0xc9ced3), 0.4);
  // pay booth
  s.box(0, 1.95, -3.7, 1.8, 2.3, 1.3, rgb(0x8e1f22), 0.35);
  s.box(0, 2.15, -4.37, 1.3, 0.8, 0.03, [1, 0.86, 0.6], 2.4);
  s.box(0, 3.2, -3.75, 2.2, 0.14, 1.8, white, 0.6);
}

/** A straight bar of square section between two points. */
function beam(s: Shape, p: P3, q: P3, thick: number, colour: Rgb, glow: number): void {
  const was = s.at.clone();
  const [a, d] = [new THREE.Vector3(...p), new THREE.Vector3(...q).sub(new THREE.Vector3(...p))];
  s.at.multiply(new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize())).setPosition(a));
  s.box(0, d.length() / 2, 0, thick, d.length(), thick, colour, glow);
  s.at.copy(was);
}

/** What turns of it, round the axle at 0, 0: two rims, spokes, and lights on all of them. */
export function wheelRim(s: Shape, r: number): void {
  const white = rgb(0xe9ecef);
  const at = (t: number, q: number, z: number): P3 => [Math.sin(t) * q, Math.cos(t) * q, z];
  const n = GONDOLAS * 2;
  s.place(0, 0, 0);
  for (const z of [-1.25, 1.25]) {
    for (let i = 0; i < n; i++) {
      const [t, u] = [(i / n) * 2 * Math.PI, ((i + 1) / n) * 2 * Math.PI];
      beam(s, at(t, r, z), at(u, r, z), 0.16, white, 0.5);
      beam(s, at(t, r - 1.5, z), at(u, r - 1.5, z), 0.1, white, 0.4);
      beam(s, at(t, r - 1.5, z), at(u, r, z), 0.07, white, 0.4);
      for (const k of [0, 0.5]) {
        const [x, y] = at(t + (k / n) * 2 * Math.PI, r + 0.12, z);
        s.drop(x, y, z * 1.06, 0.085, [1, 0.93, 0.78], BULB);
      }
      if (i % 2) continue;
      beam(s, at(t, 0.5, z), at(t, r - 1.5, z), 0.08, white, 0.4);
      for (let k = 1; k < 9; k++) {
        const [x, y] = at(t, 0.5 + ((r - 2) * k) / 9, z);
        s.drop(x, y, z * 1.08, 0.075, k % 3 ? WARM : [1, 0.42, 0.2], BULB);
      }
    }
  }
  for (let i = 0; i < GONDOLAS; i++) beam(s, at((i / GONDOLAS) * 2 * Math.PI, hangAt(r), -1.3), at((i / GONDOLAS) * 2 * Math.PI, hangAt(r), 1.3), 0.09, white, 0.4);
  // the star in the middle
  star(s, 0, 0, -2.5, r * 0.085, rgb(0xffd98a), 1.8);
  star(s, 0, 0, 2.5, r * 0.085, rgb(0xffd98a), 1.8);
}

/** One gondola: hangs from 0, 0, 0; open above the seats, a roof over it, a light inside. */
export function gondola(s: Shape): void {
  s.place(0, 0, 0);
  const red = rgb(0x9a2226);
  for (const k of [-1, 1]) s.box(0, -0.65, k * 0.72, 0.06, 1.3, 0.06, rgb(0xe9ecef), 0.35);
  s.turned(0, 0, [[0.98, -0.78], [0.5, -0.45], [0, -0.32]], 10, red, 0.45);
  s.turned(0, 0, [[0, -0.8], [0.98, -0.78]], 10, rgb(0xf0e2c4), 1.4);
  s.turned(0, 0, [[0, -2.3], [0.7, -2.26], [0.92, -1.95], [0.92, -1.55]], 10, (i) => (i === 2 ? rgb(0xf0e2c4) : red), 0.5);
  s.turned(0, 0, [[0.86, -1.55], [0.5, -1.95], [0, -1.95]], 10, rgb(0x6b3a20), 0.7);
  for (let k = 0; k < 4; k++) {
    const t = ((k + 0.5) / 4) * 2 * Math.PI;
    s.box(Math.sin(t) * 0.88, -1.16, Math.cos(t) * 0.88, 0.05, 0.8, 0.05, rgb(0xe9ecef), 0.5);
  }
}

/** An old gas lantern on a post of cast iron, as they stand in the old town: its height is that of the flame. */
export function lantern(s: Shape, l: Shape, bulb: Bulb): void {
  const iron = rgb(0x1d2a22);
  s.turned(0, 0, [[0.16, 0], [0.17, 0.3], [0.1, 0.42], [0.085, 0.95], [0.11, 1], [0.055, 1.08], [0.045, 2.9], [0.09, 2.95], [0.03, 3.05], [0.09, 3.14]], 10, iron, 0.04);
  s.box(0, 2.72, 0, 0.62, 0.03, 0.03, iron, 0.1);
  // six panes, wider above, under a small roof
  l.turned(0, 0, [[0.1, 3.14], [0.19, 3.55]], 6, WARM, 2.6);
  for (let k = 0; k < 6; k++) {
    const t = (k / 6) * 2 * Math.PI;
    const [x, z] = [Math.sin(t), Math.cos(t)];
    s.strip([x * 0.1, 3.14, z * 0.1], [x * 0.195, 3.55, z * 0.195], [x, 0, z], 0.022, iron, 0.2);
  }
  s.turned(0, 0, [[0.225, 3.54], [0.21, 3.6], [0.09, 3.74], [0.09, 3.8], [0.03, 3.86], [0, 3.95]], 12, iron, 0.08);
  bulb(0, 3.36, 0, true, WARM, 0.05);
}

/** Over the way in: two pillars wound with fir and lights, a bow between them and the name in light. Faces −z. */
export function arch(s: Shape, l: Shape, wide: number, bulb: Bulb): void {
  const wood = rgb(0x4a2f1a);
  for (const k of [-1, 1]) {
    const x = (k * wide) / 2;
    s.box(x, 1.7, 0, 0.26, 3.4, 0.26, wood, 0.15);
    s.box(x, 0.2, 0, 0.7, 0.5, 0.7, wood, 0.1, PICTURE.boards);
    for (let i = 0; i < 40; i++) {
      const [t, y] = [i * 0.9, 0.5 + i * 0.075];
      sprig(l, x + Math.sin(t) * 0.18, y, Math.cos(t) * 0.18, i);
      if (i % 2) bulb(x + Math.sin(t) * 0.2, y, Math.cos(t) * 0.2, i % 6 === 1);
    }
  }
  const at = (i: number): P3 => [-wide / 2 + (i / 24) * wide, 3.4 + Math.sin((i / 24) * Math.PI) * 0.75, 0];
  for (let i = 0; i < 24; i++) {
    const [p, q] = [at(i), at(i + 1)];
    for (const n of [-1, 1]) {
      s.strip(p, q, [0, 0, n], 0.16, wood, 0.3, 0.08);
      l.strip([p[0], p[1] + 0.1, 0], [q[0], q[1] + 0.1, 0], [0, 0, n], 0.045, WARM, BULB, 0.09);
    }
    for (const o of [0, 0.5]) sprig(l, p[0] + (q[0] - p[0]) * o, p[1] - 0.12, -0.1, i);
    if (i % 3 === 0) bulb(p[0], p[1] - 0.14, -0.16, true);
  }
  const [x, y0, y1] = [wide * 0.36, 3.3, 3.86];
  s.box(0, (y0 + y1) / 2, 0, 2 * x + 0.1, y1 - y0 + 0.08, 0.08, wood, 0.4);
  for (const k of [-1, 1]) l.quad([-k * x, y0, k * 0.05], [k * x, y0, k * 0.05], [k * x, y1, k * 0.05], [-k * x, y1, k * 0.05], [1, 1, 1], 2.6, PICTURE.named(ARCH));
}
