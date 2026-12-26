// The trail as triangles: the track with its sides, exactly the mesh that is solid (course.ts), and what stands along it:
// legs of the wooden parts, marker tape, the board and the arch at the start, the arch at the finish.
import * as THREE from 'three';
import type { GroundAt } from '../../core/types';
import { rgb, Shape, type Rect, type Rgb } from '../../world/market/shape';
import { ACROSS, Course, extent, FLANK, STEP, type Station } from './course';
import { PICTURE, TILE } from './look';

const WHITE = rgb(0xffffff);
const WOOD = rgb(0x8a6a48);
const STAKE = rgb(0xb79a6d);
const LOG = rgb(0x8d7458);
const ROOT = rgb(0x6f5a44);
const LEAVES = [0x9a5c28, 0xb0803c, 0x7a4a22, 0xc29a55, 0x6d5a34].map(rgb);
type V = [number, number, number];

/** Solid posts, metres: what stands beside the track and is more than a thin stake. */
export interface Post { x: number; z: number; y0: number; y1: number; radius: number }

/** Where the arch and the board stand. */
export const START_BOARD = { along: 1, right: 4.6 };

const part = (r: Rect, u0: number, u1: number, v0: number, v1: number): Rect => [r[0] + (r[2] - r[0]) * u0, r[1] + (r[3] - r[1]) * v0, r[0] + (r[2] - r[0]) * u1, r[1] + (r[3] - r[1]) * v1];

export function buildTrail(course: Course, groundAt: GroundAt, origin: { x: number; y: number; z: number }): { track: THREE.BufferGeometry; things: THREE.BufferGeometry; posts: Post[] } {
  const shape = new Shape(PICTURE.white);
  shape.place(-origin.x, -origin.y, -origin.z);
  const posts: Post[] = [];
  const ground = (x: number, z: number): number => groundAt(x, z) ?? origin.y;
  const { stations, half } = course;
  let seed = 23;
  const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;

  const stick = (x: number, z: number, y0: number, y1: number, thick: number, colour = STAKE): void => shape.box(x, (y0 + y1) / 2, z, thick, y1 - y0, thick, colour);
  const beside = (t: Station, out: number): { x: number; z: number } => ({ x: t.x - t.dz * out, z: t.z + t.dx * out });

  // ---- legs outside the wooden sides, every two metres
  for (let s = 0; s < course.length; s += 2) {
    const t = course.at(s);
    if (!t.wood) continue;
    for (const side of [-1, 1] as const) {
      const at = beside(t, side * (half + 0.14));
      const top = course.point(t, side)[1] + 0.04;
      if (top - ground(at.x, at.z) > 0.35) stick(at.x, at.z, ground(at.x, at.z) - 0.2, top, 0.13, WOOD);
    }
  }

  // ---- tape on thin stakes: outside the bends, and on both sides of the first metres
  const tape = (from: number, to: number, side: -1 | 1): void => {
    let last: V | null = null;
    for (let s = from; s <= to; s += 3) {
      const t = course.at(s);
      const { x, z } = beside(t, side * (half + 1.7));
      const y = ground(x, z);
      stick(x, z, y - 0.2, y + 1.05, 0.05);
      const now: V = [x, y + 0.95, z];
      if (last) {
        const [p, q] = [last, now];
        const band = part(PICTURE.tape, 0, 0.75, 0, 1);
        const [pd, qd]: [V, V] = [[p[0], p[1] - 0.075, p[2]], [q[0], q[1] - 0.075, q[2]]];
        shape.quad(pd, qd, q, p, WHITE, 0, band);
        shape.quad(qd, pd, p, q, WHITE, 0, band);
      }
      last = now;
    }
  };
  for (const side of [-1, 1] as const) tape(18, 48, side);
  for (let i = 0; i < stations.length; i++) {
    const t = stations[i]!;
    if (Math.abs(t.bend) < 1 / 45 || t.s < 50) continue;
    let k = i;
    while (k + 1 < stations.length && stations[k + 1]!.outer === t.outer && Math.abs(stations[k + 1]!.bend) > 1 / 45) k++;
    if (stations[k]!.s - t.s > 6) tape(t.s, stations[k]!.s, t.outer);
    i = k;
  }

  // ---- a cloth over the way, between two posts
  const arch = (s: number, picture: Rect, foot = 0): void => {
    const t = course.at(s);
    const [l, r] = [beside(t, -(half + 0.45)), beside(t, half + 0.45)];
    const top = Math.max(course.point(t, 0)[1], ground(t.x, t.z) + foot) + 3.3;
    for (const p of [l, r]) {
      stick(p.x, p.z, ground(p.x, p.z) - 0.3, top, 0.14, WOOD);
      posts.push({ x: p.x, z: p.z, y0: ground(p.x, p.z) - 0.3, y1: top, radius: 0.08 });
    }
    const [low, high] = [top - 0.85, top - 0.05];
    // read by who comes down the trail, and from behind
    shape.quad([l.x, low, l.z], [r.x, low, r.z], [r.x, high, r.z], [l.x, high, l.z], WHITE, 0, picture);
    shape.quad([r.x, low, r.z], [l.x, low, l.z], [l.x, high, l.z], [r.x, high, r.z], WHITE, 0, picture);
  };
  arch(6, PICTURE.start);
  arch(course.length - 6, PICTURE.finish);

  // ---- the painted board, turned to who comes from the field
  const t = course.at(START_BOARD.along);
  const c = beside(t, START_BOARD.right);
  const [ux, uz] = [-t.dz, t.dx];
  const y = ground(c.x, c.z);
  const corner = (u: number, h: number, back = 0): V => [c.x + ux * u - t.dx * back, y + h, c.z + uz * u - t.dz * back];
  shape.quad(corner(-1.3, 0.75), corner(1.3, 0.75), corner(1.3, 2.05), corner(-1.3, 2.05), WHITE, 0, PICTURE.board);
  shape.quad(corner(1.3, 0.75, -0.05), corner(-1.3, 0.75, -0.05), corner(-1.3, 2.05, -0.05), corner(1.3, 2.05, -0.05), WOOD, 0, PICTURE.boards);
  for (const u of [-1.1, 1.1]) {
    const [x, , z] = corner(u, 0, -0.09);
    stick(x, z, y - 0.3, y + 2.2, 0.1, WOOD);
    posts.push({ x, z, y0: y - 0.3, y1: y + 2.2, radius: 0.06 });
  }

  // ---- logs: one sunk into every lip of earth, a stack of them where it ends upright
  const tube = (points: readonly V[], r: readonly number[], sides: number, colour: Rgb): void => {
    const ring = (i: number): V[] => {
      const [p, q] = [points[Math.max(0, i - 1)]!, points[Math.min(points.length - 1, i + 1)]!];
      const way = new THREE.Vector3(q[0] - p[0], q[1] - p[1], q[2] - p[2]).normalize();
      const side = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), way).normalize();
      const up = new THREE.Vector3().crossVectors(way, side);
      return Array.from({ length: sides }, (_, k) => {
        const t = (k / sides) * 2 * Math.PI;
        const [c, s] = [Math.cos(t) * r[i]!, Math.sin(t) * r[i]!];
        return [points[i]![0] + side.x * c + up.x * s, points[i]![1] + side.y * c + up.y * s, points[i]![2] + side.z * c + up.z * s];
      });
    };
    for (let i = 0; i + 1 < points.length; i++) {
      const [a, b] = [ring(i), ring(i + 1)];
      for (let k = 0; k < sides; k++) shape.quad(a[k]!, a[(k + 1) % sides]!, b[(k + 1) % sides]!, b[k]!, colour, 0, part(PICTURE.bark, 0, 1, k / sides, (k + 1) / sides));
    }
    for (const [i, flip] of [[0, true], [points.length - 1, false]] as const) {
      const c = ring(i);
      for (let k = 0; k < sides; k++) shape.tri(points[i]!, flip ? c[(k + 1) % sides]! : c[k]!, flip ? c[k]! : c[(k + 1) % sides]!, STAKE);
    }
  };
  for (const f of course.spec.features) {
    if (f.kind !== 'table' && f.kind !== 'double') continue;
    const lip = course.at(f.at);
    const [yl, yr] = [course.point(lip, -1)[1], course.point(lip, 1)[1]];
    const n = f.kind === 'double' ? Math.floor(f.h / 0.19) : 1;
    for (let k = 0; k < n; k++) {
      const [ahead, down] = [f.kind === 'double' ? 0.02 : 0, 0.085 + k * 0.19];
      const out = half + 0.2 + k * 0.17 + rnd() * 0.12; // the lower ones reach further, as the heap does
      const [l, r] = [beside(lip, -out), beside(lip, out)];
      tube([[l.x + lip.dx * ahead, yl - down, l.z + lip.dz * ahead], [r.x + lip.dx * ahead, yr - down, r.z + lip.dz * ahead]], [0.1, 0.092 + rnd() * 0.012], 9, LOG);
    }
  }

  // ---- roots across the way, away from the jumps; stones at its edges; leaves on it
  const busy = (s: number): boolean => course.at(s).wood || course.spec.features.some((f) => { const [a, b] = extent(f); return s > a - 2 && s < b + 3; });
  const on = (s: number, u: number, up: number): V => {
    // between two stations, so that what lies on the way is not drawn in steps
    const b = course.at(s);
    const k = Math.min(1, Math.max(0, (b.s - s) / STEP));
    const [p, q] = [course.point(b, u), course.point(course.at(b.s - STEP), u)];
    return [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k + up, p[2] + (q[2] - p[2]) * k];
  };
  for (let s = 48; s < course.length - 8; s += 5 + rnd() * 9) {
    if (busy(s)) continue;
    for (let k = 0; k < 2 + rnd() * 2; k++) {
      const [at, slant, thick] = [s + rnd() * 1.6, (rnd() - 0.5) * 1.6, 0.045 + rnd() * 0.045];
      const reach = rnd() < 0.5 ? [-1, 0.2 + rnd() * 0.8] : [-0.2 - rnd() * 0.8, 1];
      const points = Array.from({ length: 18 }, (_, i): V => {
        const u = reach[0]! + ((reach[1]! - reach[0]!) * i) / 17;
        return on(at + slant * u + Math.sin(i * 0.55 + k * 2) * 0.14 + Math.sin(i * 1.25 + s) * 0.04, u, Math.sin(i * 0.8 + s) * 0.015 - thick * 0.45);
      });
      tube(points, points.map((_, i) => thick * (1 - (reach[0] === -1 ? i : 17 - i) * 0.045)), 6, ROOT);
    }
  }
  for (let s = 18; s < course.length - 4; s += 0.7 + rnd() * 1.6) {
    const t = course.at(s);
    if (t.wood) continue;
    const [x, y, z] = on(s, (rnd() < 0.5 ? -1 : 1) * (0.93 + rnd() * 0.15), 0);
    const r = 0.04 + rnd() * 0.09;
    const c = 0.09 + rnd() * 0.11;
    shape.turned(x, z, [[0, y - r * 0.5], [r, y - r * 0.05], [r * 0.7, y + r * 0.45], [0, y + r * 0.62]], 6, [c, c * 0.95, c * 0.86]);
  }
  for (let i = 0; i < 1500; i++) {
    const s = 17 + rnd() * (course.length - 20);
    const edge = rnd() < 0.7 ? (rnd() < 0.5 ? -1 : 1) * (0.62 + rnd() * 0.38) : rnd() * 2 - 1;
    const [a, r] = [rnd() * 6.3, 0.035 + rnd() * 0.04];
    const [x, y, z] = on(s, edge, 0.015 + rnd() * 0.015);
    const tip = (k: number, far: number): V => [x + Math.cos(a + k) * r * far, y + (rnd() - 0.3) * 0.025, z - Math.sin(a + k) * r * far];
    shape.quad(tip(0, 1.4), tip(1.57, 0.6), tip(3.14, 1.4), tip(4.71, 0.6), LEAVES[Math.floor(rnd() * LEAVES.length)]!, 0, PICTURE.leaf);
  }
  return { track: track(course, groundAt, origin), things: shape.geometry(), posts };
}

/** The track itself: every point of `Course.row`, with soft normals, so that heaps look round. */
function track(course: Course, groundAt: GroundAt, origin: { x: number; y: number; z: number }): THREE.BufferGeometry {
  const { stations } = course;
  const rows = stations.map((t) => course.row(t, groundAt));
  const wide = rows[0]!.length;
  const [p, n, uv, c, index]: [number[], number[], number[], number[], number[]] = [[], [], [], [], []];
  const [along, over, up] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const cliff = (i: number): boolean => i < 0 || i + 1 >= rows.length || Math.abs(rows[i + 1]![FLANK.length + 3]![1] - rows[i]![FLANK.length + 3]![1]) > 2 * (stations[i + 1]!.s - stations[i]!.s);
  const normal = (i: number, k: number): void => {
    // never across an upright face: its edge stays an edge
    const [a, b] = [cliff(i - 1) ? i : i - 1, cliff(i) ? i : i + 1];
    const [q, r] = [rows[a]![k]!, rows[b]![k]!];
    if (a === b) along.set(stations[i]!.dx, 0, stations[i]!.dz);
    else along.set(r[0] - q[0], r[1] - q[1], r[2] - q[2]);
    const [e, f] = [rows[i]![Math.max(0, k - 1)]!, rows[i]![Math.min(wide - 1, k + 1)]!];
    over.set(f[0] - e[0], f[1] - e[1], f[2] - e[2]);
    up.crossVectors(over, along).normalize();
  };
  for (let i = 0; i + 1 < rows.length; i++) {
    const [a, b] = [stations[i]!, stations[i + 1]!];
    const upright = cliff(i);
    const wood = (a.wood && b.wood) || (upright && (a.wood || b.wood));
    const rise = Math.abs(rows[i + 1]![FLANK.length]![1] - rows[i]![FLANK.length]![1]);
    const v0 = upright ? 0 : (a.s % TILE) / TILE;
    const v1 = Math.min(1, v0 + (upright ? rise : b.s - a.s) / TILE);
    // three strips: left side, what is ridden on, right side
    const last = FLANK.length + ACROSS.length - 1;
    for (const [from, to] of [[0, FLANK.length], [FLANK.length, last], [last, wide - 1]] as const) {
      const ridden = from === FLANK.length;
      const picture = wood ? PICTURE.boards : ridden ? PICTURE.earth : PICTURE.litter;
      const base = p.length / 3;
      for (const [row, v] of [[i, v0], [i + 1, v1]] as const) {
        for (let k = from; k <= to; k++) {
          const at = rows[row]![k]!;
          p.push(at[0] - origin.x, at[1] - origin.y, at[2] - origin.z);
          if (upright) up.set(stations[row]!.dx, 0, stations[row]!.dz).multiplyScalar(rows[i + 1]![k]![1] < rows[i]![k]![1] ? 1 : -1);
          else normal(row, k);
          n.push(up.x, up.y, up.z);
          const share = ridden ? (1 + ACROSS[k - from]!) / 2 : (k - from) / (to - from);
          uv.push(picture[0] + (picture[2] - picture[0]) * share, picture[1] + (picture[3] - picture[1]) * v);
          const s = stations[row]!.s;
          const dirt = 0.9 + 0.1 * Math.sin(s * 0.37 + k) * Math.sin(s * 0.11 + 2);
          const tone = wood ? (ridden ? 1 : 0.42) : ridden ? dirt : dirt * 0.95;
          c.push(tone, tone, tone);
        }
      }
      const w = to - from + 1;
      for (let k = 0; k < w - 1; k++) index.push(base + k, base + k + 1, base + w + k, base + k + 1, base + w + k + 1, base + w + k);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  g.setAttribute('aGlow', new THREE.Float32BufferAttribute(new Array<number>(p.length / 3).fill(0), 1));
  g.setIndex(index);
  g.computeBoundingSphere();
  return g;
}
