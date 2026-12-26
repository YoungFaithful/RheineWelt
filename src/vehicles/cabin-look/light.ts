// How much daylight gets to each point of a cabin (switch `cabinLook`). The car round it is put into a grid of small boxes; from
// the air between them rays go out all round, and those that leave the car through a window count. Each point of the inside
// then takes what its side of the air sees. Worked out once per shape, a little in every picture, when somebody first sits there.
import * as THREE from 'three';
import { stuffOf } from './surface';

/** Metres: edge of a box; how far off its surface a point looks at the air. */
const CELL = 0.05;
const OFF = 0.045;
/** Of the light from the sky, what comes up from the road. */
const ROAD = 0.35;

/** All round, evenly. */
export const RAYS: readonly (readonly [number, number, number])[] = Array.from({ length: 42 }, (_, i) => {
  const y = 1 - (2 * i + 1) / 42;
  const a = i * Math.PI * (3 - Math.sqrt(5));
  const r = Math.sqrt(1 - y * y);
  return [Math.cos(a) * r, y, Math.sin(a) * r] as const;
});
/** What a face that looks +x, −x, +y, −y, +z, −z would get from an open sky. */
const FULL = [0, 1, 2, 3, 4, 5].map((k) => RAYS.reduce((s, d) => s + Math.max(0, d[k >> 1]! * (k & 1 ? -1 : 1)), 0));

/** How bright a point is against the plain light (0 = the same), from the share of the sky it sees; and how much it mirrors. */
export const lightOf = (open: number): number => 1.5 * open - 0.55;
/** The pale lining gets back what the seats and the dashboard throw up; its wide faces would show hard edges else. */
export const liningOf = (open: number): number => 0.8 * open - 0.36;
/** How far from the face the air is asked: near alone falls into the wall beside it. */
const DEPTHS = [1, 2.5, 4.5];
export const mirrorOf = (open: number): number => Math.min(0, -0.92 + 1.25 * open);

export class AirGrid {
  private n: [number, number, number];
  private solid: Uint8Array;
  private state: Uint8Array;
  private light: Float32Array;

  constructor(private low: THREE.Vector3, high: THREE.Vector3) {
    this.n = [high.x - low.x, high.y - low.y, high.z - low.z].map((v) => Math.max(1, Math.ceil(v / CELL))) as [number, number, number];
    const all = this.n[0] * this.n[1] * this.n[2];
    this.solid = new Uint8Array(all);
    this.state = new Uint8Array(all);
    this.light = new Float32Array(all * 6);
  }

  private at(x: number, y: number, z: number): number {
    const [a, b, c] = this.n;
    return x < 0 || y < 0 || z < 0 || x >= a || y >= b || z >= c ? -1 : (z * b + y) * a + x;
  }

  /** Fills the boxes a triangle goes through; nine numbers. */
  wall(t: ArrayLike<number>): void {
    const { low } = this;
    const long = (i: number, j: number): number => Math.hypot(t[i]! - t[j]!, t[i + 1]! - t[j + 1]!, t[i + 2]! - t[j + 2]!);
    const steps = Math.min(200, Math.ceil(Math.max(long(0, 3), long(3, 6), long(6, 0)) / (CELL * 0.6)));
    for (let i = 0; i <= steps; i++) for (let j = 0; j <= steps - i; j++) {
      const [u, v] = steps ? [i / steps, j / steps] : [0, 0];
      const p = (k: number): number => t[k]! + (t[k + 3]! - t[k]!) * u + (t[k + 6]! - t[k]!) * v;
      const c = this.at(Math.floor((p(0) - low.x) / CELL), Math.floor((p(1) - low.y) / CELL), Math.floor((p(2) - low.z) / CELL));
      if (c >= 0) this.solid[c] = 1;
      if (!steps) return;
    }
  }

  private look(c: number, x: number, y: number, z: number): void {
    this.state[c] = 1;
    for (const d of RAYS) {
      let [px, py, pz] = [x + 0.5, y + 0.5, z + 0.5];
      let out = false;
      for (;;) {
        px += d[0];
        py += d[1];
        pz += d[2];
        const q = this.at(Math.floor(px), Math.floor(py), Math.floor(pz));
        if (q < 0) {
          out = true;
          break;
        }
        if (this.solid[q]) break;
      }
      if (!out) continue;
      const bright = d[1] > -0.05 ? 1 : ROAD;
      for (let k = 0; k < 3; k++) this.light[c * 6 + k * 2 + (d[k]! < 0 ? 1 : 0)]! += Math.abs(d[k]!) * bright;
    }
    for (let k = 0; k < 6; k++) this.light[c * 6 + k]! /= FULL[k]!;
  }

  /** Share of the sky a face at p sees that looks along the unit vector n; null = shut in on all sides. */
  open(p: THREE.Vector3, n: THREE.Vector3): number | null {
    const seen = DEPTHS.map((d) => this.openAt(p, n, OFF * d)).filter((v) => v !== null);
    return seen.length ? seen.reduce((s, v) => s + v, 0) / seen.length : null;
  }

  private openAt(p: THREE.Vector3, n: THREE.Vector3, off: number): number | null {
    const [x, y, z] = [(p.x + n.x * off - this.low.x) / CELL - 0.5, (p.y + n.y * off - this.low.y) / CELL - 0.5, (p.z + n.z * off - this.low.z) / CELL - 0.5];
    const [i, j, k] = [Math.floor(x), Math.floor(y), Math.floor(z)];
    const [a, b, c] = [n.x < 0 ? 1 : 0, n.y < 0 ? 3 : 2, n.z < 0 ? 5 : 4];
    let [sum, all] = [0, 0];
    for (let e = 0; e < 8; e++) {
      const [dx, dy, dz] = [e & 1, (e >> 1) & 1, e >> 2];
      const q = this.at(i + dx, j + dy, k + dz);
      if (q < 0 || this.solid[q]) continue;
      const w = Math.abs(1 - dx - (x - i)) * Math.abs(1 - dy - (y - j)) * Math.abs(1 - dz - (z - k)) + 1e-5;
      if (!this.state[q]) this.look(q, i + dx, j + dy, k + dz);
      const l = this.light;
      sum += w * (n.x * n.x * l[q * 6 + a]! + n.y * n.y * l[q * 6 + b]! + n.z * n.z * l[q * 6 + c]!);
      all += w;
    }
    return all > 0 ? sum / all : null;
  }
}

const isSolid = (m: THREE.Mesh): boolean => !Array.isArray(m.material) && !m.material.transparent && !/dirt|shadow/.test(m.material.name) && m.parent?.name !== 'plain';
/** By the points of a shape: a stand-in that shares them (src/player/inside/cabin.ts) takes the same light. */
const known = new WeakMap<THREE.BufferAttribute | THREE.InterleavedBufferAttribute | THREE.GLBufferAttribute, THREE.BufferAttribute>();

/** Works through one car; `yield` where it may rest. Only shapes that are new get anything. */
export function* bakeLight(body: THREE.Object3D, from: number, to: number): Generator<void, number> {
  body.updateWorldMatrix(true, true);
  const back = body.matrixWorld.clone().invert();
  const into = new THREE.Matrix4();
  const all: THREE.Mesh[] = [];
  body.traverse((o) => void ((o as THREE.Mesh).isMesh && all.push(o as THREE.Mesh)));
  const inside = all.filter((m) => !Array.isArray(m.material) && stuffOf(m.material));
  const fresh = inside.filter((m) => !known.has(m.geometry.getAttribute('position')));
  if (fresh.length) {
    const grid = new AirGrid(new THREE.Vector3(-1.3, 0.05, from), new THREE.Vector3(1.3, 3.2, to));
    const p = new THREE.Vector3();
    const n = new THREE.Vector3();
    const t = new Float32Array(9);
    for (const m of all) {
      // a stand-in and what it stands in for are the same wall
      if (!isSolid(m) || (m.userData['cockpit'] && !m.visible)) continue;
      into.multiplyMatrices(back, m.matrixWorld);
      const at = m.geometry.getAttribute('position');
      const { index } = m.geometry;
      const count = index?.count ?? at.count;
      for (let i = 0; i + 2 < count; i += 3) {
        for (let k = 0; k < 3; k++) p.fromBufferAttribute(at, index ? index.getX(i + k) : i + k).applyMatrix4(into).toArray(t, k * 3);
        if (Math.max(t[2]!, t[5]!, t[8]!) > from && Math.min(t[2]!, t[5]!, t[8]!) < to) grid.wall(t);
        if (i % 600 === 0) yield;
      }
    }
    for (const m of fresh) {
      const at = m.geometry.getAttribute('position');
      if (known.has(at)) continue;
      const up = m.geometry.getAttribute('normal');
      into.multiplyMatrices(back, m.matrixWorld);
      const room = new Float32Array(at.count * 2);
      const light = stuffOf(m.material as THREE.Material) === 'knit' ? liningOf : lightOf;
      for (let i = 0; i < at.count; i++) {
        p.fromBufferAttribute(at, i).applyMatrix4(into);
        n.fromBufferAttribute(up, i).transformDirection(into);
        const open = grid.open(p, n) ?? 0;
        room[i * 2] = light(open);
        room[i * 2 + 1] = mirrorOf(open);
        if (i % 40 === 0) yield;
      }
      known.set(at, new THREE.BufferAttribute(room, 2));
    }
  }
  for (const m of inside) {
    const room = known.get(m.geometry.getAttribute('position'));
    if (room && !m.geometry.getAttribute('room')) m.geometry.setAttribute('room', room);
  }
  return fresh.length;
}
