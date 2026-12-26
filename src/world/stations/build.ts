// Builds the shapes of one platform. Its frame: x = metres to the right of the axis, z = against it, y above the sea less the
// height of its first end. Every piece of furniture faces −z at heading 0, its foot at y = 0.
import * as THREE from 'three';
import { rgb, Shape, type Rgb } from '../market/shape';
import { PICTURE, SLABS } from './look';
import { lengthOf, ramps, sides, surface, topAt, walls, type P3, type Platform } from './plan';

const CONCRETE = rgb(0x9a9890);
const KERB = rgb(0xc4c2ba);
const WHITE = rgb(0xf2f1ec);
const STEEL = rgb(0x5d6468);
const DARK = rgb(0x2b2f33);
const WOOD = rgb(0x8a5a33);
const GREY = rgb(0xb9bcbd);
const PLAIN: Rgb = [1, 1, 1];
const LIGHT: Rgb = [1, 0.95, 0.84];
const LAMP = 4.3;
/** Under a roof. */
const LOW = 3.3;
const CLOCK = { y: 3.05, r: 0.36 };

export interface Built {
  body: THREE.BufferGeometry;
  ground: THREE.BufferGeometry;
  /** Lamps that get a halo at night: x, y, z in turn. */
  halos: number[];
  /** Light on the paving: x, y, z, radius. */
  pools: [number, number, number, number][];
}

const local = (base: number) => ([t, y, u]: P3): P3 => [u, y - base, -t];

export function buildPlatform(p: Platform, name: string): Built {
  const base = p.y[0]!;
  const to = local(base);
  const s = new Shape(PICTURE.white);
  s.place(0, 0, 0);
  for (const [a, b, c] of [...walls(p), ...ramps(p).side]) s.tri(to(a), to(b), to(c), CONCRETE);
  for (const h of p.holes) stairs(s, p, h, to);
  for (const e of p.edges) edge(s, p, e, to);
  const halos: number[] = [];
  const pools: Built['pools'] = [];
  for (const [kind, t, u, turn] of p.items) {
    const y = topAt(p, t) - base;
    s.place(u, y, -t, (-turn * Math.PI) / 180);
    if (kind === 'board') board(s, name);
    else if (kind === 'clock') clock(s);
    else if (kind === 'case') timetable(s);
    else if (kind === 'shelter') shelter(s);
    else if (kind === 'bench') bench(s);
    else if (kind === 'bin') s.turned(0, 0, [[0.19, 0.12], [0.21, 0.9], [0, 0.95]], 8, STEEL);
    else {
      const h = kind === 'low' ? LOW : LAMP;
      lamp(s, h);
      halos.push(u, y + h - 0.1, -t);
      pools.push([u, y + 0.03, -t, 3.2]);
    }
  }
  return { body: s.geometry(), ground: paved(p, to), halos, pools };
}

/** The surface in slabs, laid along the axis. */
function paved(p: Platform, to: (q: P3) => P3): THREE.BufferGeometry {
  const flat = [...surface(p), ...ramps(p).top].flat();
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(flat.flatMap((q) => to(q)), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(Int8Array.from(flat.flatMap(() => [0, 127, 0])), 3, true));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(flat.flatMap(([t, , u]) => [u / SLABS, t / SLABS]), 2));
  g.setAttribute('color', new THREE.BufferAttribute(Uint16Array.from(flat.flatMap(() => [0.52, 0.51, 0.49].map((v) => v * 65535))), 3, true));
  g.setAttribute('aGlow', new THREE.BufferAttribute(new Uint16Array(flat.length), 1, true));
  g.computeBoundingSphere();
  return g;
}

/** Edge stone, white line and the ribbed strip behind it. */
function edge(s: Shape, p: Platform, { side, line }: Platform['edges'][number], to: (q: P3) => P3): void {
  const band = (from: number, wide: number, up: number, colour: Rgb, ribs = false): void => {
    for (let i = 0; i + 3 < line.length; i += 2) {
      const [t, u, t2, u2] = line.slice(i, i + 4) as [number, number, number, number];
      // the line is cut where the height bends, so that nothing sinks in
      const cut = Math.ceil((t + 1e-6) / p.step) * p.step;
      for (const [a, b] of cut < t2 - 1e-3 ? [[t, cut], [cut, t2]] as const : [[t, t2]] as const) {
        const at = (v: number, off: number): P3 => to([v, topAt(p, v) + up, u + ((u2 - u) * (v - t)) / (t2 - t) - side * off]);
        const [far, near] = side > 0 ? [from + wide, from] : [from, from + wide];
        s.quad(at(a, far), at(a, near), at(b, near), at(b, far), colour, 0, ribs ? PICTURE.ribs : undefined);
      }
    }
  };
  band(0, 0.42, 0.012, KERB);
  band(0.78, 0.1, 0.014, WHITE);
  if (p.tactile) band(1.0, 0.3, 0.014, WHITE, true);
}

/** The way down is not built: its walls stand, and steps are painted that lead into the dark. */
function stairs(s: Shape, p: Platform, ring: readonly number[], to: (q: P3) => P3): void {
  const [t, u] = [ring.filter((_, i) => i % 2 === 0), ring.filter((_, i) => i % 2 === 1)];
  const [t0, t1, u0, u1] = [Math.min(...t), Math.max(...t), Math.min(...u), Math.max(...u)];
  const y = (v: number): number => topAt(p, v) + 0.05;
  s.quad(to([t0, y(t0), u0]), to([t0, y(t0), u1]), to([t1, y(t1), u1]), to([t1, y(t1), u0]), PLAIN, 0, PICTURE.stairs);
  // hand rail on the wall
  for (const [a, b, c, d] of sides(p, ring, true)) {
    const n = Math.hypot(c - a, d - b);
    if (n < 0.3) continue;
    const m = to([(a + c) / 2, (topAt(p, a) + topAt(p, c)) / 2 + 1.08, (b + d) / 2]);
    s.place(m[0], m[1], m[2], Math.atan2(-(d - b), c - a));
    s.box(0, 0, 0, 0.14, 0.06, n + 0.14, GREY);
  }
  s.place(0, 0, 0);
}

function board(s: Shape, name: string): void {
  for (const x of [-1.35, 1.35]) s.box(x, 1.16, 0, 0.09, 2.32, 0.09, STEEL);
  s.box(0, 2.62, 0, 3.3, 0.6, 0.07, GREY);
  const r = PICTURE.name(name);
  for (const k of [1, -1]) s.quad([1.6 * k, 2.36, -0.045 * k], [-1.6 * k, 2.36, -0.045 * k], [-1.6 * k, 2.88, -0.045 * k], [1.6 * k, 2.88, -0.045 * k], PLAIN, 0.12, r);
}

function clock(s: Shape): void {
  s.box(0, 1.35, 0, 0.12, 2.7, 0.12, STEEL);
  s.box(0, CLOCK.y, 0, 0.82, 0.82, 0.2, DARK);
  for (const k of [1, -1]) s.quad([CLOCK.r * k, CLOCK.y - CLOCK.r, -0.105 * k], [-CLOCK.r * k, CLOCK.y - CLOCK.r, -0.105 * k], [-CLOCK.r * k, CLOCK.y + CLOCK.r, -0.105 * k], [CLOCK.r * k, CLOCK.y + CLOCK.r, -0.105 * k], PLAIN, 0.7, PICTURE.clock);
}

/** The hands of every clock of a platform at this minute of the day. */
export function hands(p: Platform, minute: number): THREE.BufferGeometry {
  const s = new Shape(PICTURE.white);
  for (const [kind, t, u, turn] of p.items) {
    if (kind !== 'clock') continue;
    for (const back of [0, Math.PI]) {
      s.place(u, topAt(p, t) - p.y[0]!, -t, (-turn * Math.PI) / 180 + back);
      for (const [angle, long, wide] of [[(minute / 720) * 2 * Math.PI, 0.2, 0.05], [((minute % 60) / 60) * 2 * Math.PI, 0.31, 0.035]] as const) {
        // seen from −z the right side is at −x: clockwise there
        const at = (along: number, side: number): P3 => [-(Math.sin(angle) * along + Math.cos(angle) * side), CLOCK.y + Math.cos(angle) * along - Math.sin(angle) * side, -0.112];
        s.quad(at(-0.05, -wide / 2), at(-0.05, wide / 2), at(long, wide / 2), at(long, -wide / 2), DARK);
      }
    }
  }
  return s.geometry();
}

function timetable(s: Shape): void {
  for (const x of [-0.9, 0.9]) s.box(x, 1.05, 0, 0.07, 2.1, 0.07, STEEL);
  s.box(0, 1.42, 0, 1.75, 1.25, 0.1, STEEL);
  for (const k of [1, -1]) [PICTURE.departures, PICTURE.arrivals].forEach((r, i) => {
    const x = (i ? -0.43 : 0.43) * k;
    s.quad([x + 0.39 * k, 0.87, -0.055 * k], [x - 0.39 * k, 0.87, -0.055 * k], [x - 0.39 * k, 1.97, -0.055 * k], [x + 0.39 * k, 1.97, -0.055 * k], PLAIN, 0.1, r);
  });
}

/** Back wall, roof, posts and a bench; open to the track. */
function shelter(s: Shape): void {
  for (const x of [-2.05, 0, 2.05]) for (const z of [-0.62, 0.72]) s.box(x, 1.18, z, 0.07, 2.36, 0.07, STEEL);
  s.box(0, 2.42, 0.02, 4.5, 0.1, 1.75, STEEL);
  s.box(0, 0.5, 0.72, 4.1, 0.8, 0.03, GREY);
  s.box(0, 1.6, 0.72, 4.1, 0.05, 0.05, STEEL);
  s.box(0, 0.45, 0.42, 3.2, 0.05, 0.38, WOOD);
  for (const x of [-1.3, 1.3]) s.box(x, 0.22, 0.42, 0.06, 0.44, 0.3, STEEL);
}

function bench(s: Shape): void {
  for (const x of [-0.7, 0.7]) s.box(x, 0.21, 0, 0.07, 0.42, 0.4, STEEL);
  // back to back, one seat for each track
  for (const k of [-1, 1]) for (const z of [0.1, 0.22]) s.box(0, 0.45, z * k, 1.8, 0.04, 0.1, WOOD);
  s.box(0, 0.75, 0, 1.8, 0.22, 0.05, WOOD);
  for (const x of [-0.7, 0.7]) s.box(x, 0.62, 0, 0.05, 0.4, 0.05, STEEL);
}

function lamp(s: Shape, h: number): void {
  s.box(0, h / 2, 0, 0.11, h, 0.11, STEEL);
  s.box(0, h, 0, 0.24, 0.08, 1.5, STEEL);
  for (const z of [-0.45, 0.45]) s.box(0, h - 0.06, z, 0.18, 0.05, 0.55, LIGHT, 4);
}

export const reach = (p: Platform): number => lengthOf(p) / 2;
