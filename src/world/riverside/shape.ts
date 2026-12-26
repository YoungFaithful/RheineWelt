// Collects triangles for the river wall: position, normal, place in one of the pictures of look.ts (they repeat, so the
// place is in repeats, not in parts of one), colour, own light.
import * as THREE from 'three';

export type V = readonly [number, number, number];
export type Rgb = readonly [number, number, number];
/** A picture with the metres one repeat covers, and a colour over it. */
export interface Paint {
  layer: number;
  size: number;
  colour: Rgb;
}

export const rgb = (hex: string): Rgb => {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
};

export class Shape {
  private p: number[] = [];
  private n: number[] = [];
  private uv: number[] = [];
  private c: number[] = [];
  private g: number[] = [];
  /** From the shape's own frame to the world less the origin. */
  warp: (v: V) => V = (v) => v;

  get triangles(): number {
    return this.p.length / 9;
  }

  tri(a: V, b: V, c: V, paint: Paint, glow: number | readonly number[] = 0, uv?: readonly number[], smooth?: readonly V[]): void {
    const [p, q, r] = [this.warp(a), this.warp(b), this.warp(c)];
    const [ux, uy, uz, wx, wy, wz] = [q[0] - p[0], q[1] - p[1], q[2] - p[2], r[0] - p[0], r[1] - p[1], r[2] - p[2]];
    let [nx, ny, nz] = [uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx];
    const l = Math.hypot(nx, ny, nz);
    if (l < 1e-9) return;
    [nx, ny, nz] = [nx / l, ny / l, nz / l];
    [a, b, c].forEach((o, i) => {
      const w = [p, q, r][i]!;
      this.p.push(w[0], w[1], w[2]);
      if (smooth) {
        const e = this.warp([o[0] + smooth[i]![0], o[1] + smooth[i]![1], o[2] + smooth[i]![2]]);
        const k = Math.hypot(e[0] - w[0], e[1] - w[1], e[2] - w[2]) || 1;
        this.n.push((e[0] - w[0]) / k, (e[1] - w[1]) / k, (e[2] - w[2]) / k);
      } else this.n.push(nx, ny, nz);
      // by default laid on from the side the face looks to most
      if (uv) this.uv.push(uv[i * 2]!, uv[i * 2 + 1]!);
      else {
        const [x, y, z] = [Math.abs(nx), Math.abs(ny), Math.abs(nz)];
        const flat = y > 0.7 ? [o[0], o[2]] : Math.abs((b[2] - a[2]) + (c[2] - a[2])) > Math.abs(b[0] - a[0]) + Math.abs(c[0] - a[0]) && x + z > 0 ? [o[2], o[1]] : [o[0], o[1]];
        this.uv.push(flat[0]! / paint.size, flat[1]! / paint.size);
      }
      this.uv.push(paint.layer);
      this.c.push(...paint.colour);
      this.g.push(typeof glow === 'number' ? glow : glow[i]!);
    });
  }

  /** Corners anticlockwise from the lower left; `rect` = part of the picture [u0, v0, u1, v1]. */
  quad(a: V, b: V, c: V, d: V, paint: Paint, glow: number | readonly number[] = 0, rect?: readonly number[]): void {
    const g = typeof glow === 'number' ? [glow, glow, glow, glow] : glow;
    const r = rect;
    this.tri(a, b, c, paint, [g[0]!, g[1]!, g[2]!], r && [r[0]!, r[1]!, r[2]!, r[1]!, r[2]!, r[3]!]);
    this.tri(a, c, d, paint, [g[0]!, g[2]!, g[3]!], r && [r[0]!, r[1]!, r[2]!, r[3]!, r[0]!, r[3]!]);
  }

  /** A block along x whose lower and upper edges may slope; `skip` leaves out faces: l r (x), f b (z), t u. */
  block(x0: number, x1: number, z0: number, z1: number, low: readonly [number, number], high: readonly [number, number], paint: Paint, skip = 'u', glow = 0, topPaint = paint): void {
    const [a, b] = low;
    const [c, d] = high;
    if (!skip.includes('f')) this.quad([x0, a, z1], [x1, b, z1], [x1, d, z1], [x0, c, z1], paint, glow);
    if (!skip.includes('b')) this.quad([x1, b, z0], [x0, a, z0], [x0, c, z0], [x1, d, z0], paint, glow);
    if (!skip.includes('l')) this.quad([x0, a, z0], [x0, a, z1], [x0, c, z1], [x0, c, z0], paint, glow);
    if (!skip.includes('r')) this.quad([x1, b, z1], [x1, b, z0], [x1, d, z0], [x1, d, z1], paint, glow);
    if (!skip.includes('t')) this.quad([x0, c, z1], [x1, d, z1], [x1, d, z0], [x0, c, z0], topPaint, glow);
    if (!skip.includes('u')) this.quad([x0, a, z0], [x1, b, z0], [x1, b, z1], [x0, a, z1], paint, glow);
  }
  /** A box by its middle at the foot. */
  box(x: number, y: number, z: number, w: number, h: number, d: number, paint: Paint, skip = 'u', glow = 0): void {
    this.block(x - w / 2, x + w / 2, z - d / 2, z + d / 2, [y, y], [y + h, y + h], paint, skip, glow);
  }

  /** A round body: [radius, height] from below to above. */
  turned(x: number, z: number, rings: readonly (readonly [number, number])[], sides: number, paint: Paint | ((ring: number, side: number) => Paint), glow = 0, sharp = false): void {
    const at = (i: number, k: number): V => {
      const t = (k / sides) * 2 * Math.PI;
      return [x + Math.sin(t) * rings[i]![0], rings[i]![1], z + Math.cos(t) * rings[i]![0]];
    };
    for (let i = 0; i + 1 < rings.length; i++) {
      const [dr, dy] = [rings[i + 1]![0] - rings[i]![0], rings[i + 1]![1] - rings[i]![1]];
      const l = Math.hypot(dr, dy) || 1;
      const out = (k: number): V => {
        const t = (k / sides) * 2 * Math.PI;
        return [(Math.sin(t) * dy) / l * 0.1, (-dr / l) * 0.1, (Math.cos(t) * dy) / l * 0.1];
      };
      for (let k = 0; k < sides; k++) {
        const c = typeof paint === 'function' ? paint(i, k) : paint;
        const n = sharp ? undefined : [out(k), out(k + 1), out(k + 1), out(k)];
        if (rings[i]![0] > 0) this.tri(at(i, k), at(i, k + 1), at(i + 1, k + 1), c, glow, undefined, n && [n[0]!, n[1]!, n[2]!]);
        if (rings[i + 1]![0] > 0) this.tri(at(i, k), at(i + 1, k + 1), at(i + 1, k), c, glow, undefined, n && [n[0]!, n[2]!, n[3]!]);
      }
    }
  }

  /** A thin round rod between two points. */
  rod(a: V, b: V, r: number, paint: Paint, sides = 5, glow = 0): void {
    const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
    const u = new THREE.Vector3(Math.abs(d.y) > 0.9 ? 1 : 0, Math.abs(d.y) > 0.9 ? 0 : 1, 0).cross(d).normalize();
    const w = d.clone().cross(u);
    const at = (o: V, k: number, m = r): V => {
      const t = (k / sides) * 2 * Math.PI;
      return [o[0] + (u.x * Math.cos(t) + w.x * Math.sin(t)) * m, o[1] + (u.y * Math.cos(t) + w.y * Math.sin(t)) * m, o[2] + (u.z * Math.cos(t) + w.z * Math.sin(t)) * m];
    };
    const O: V = [0, 0, 0];
    for (let k = 0; k < sides; k++) {
      const [n, m] = [at(O, k, 0.1), at(O, k + 1, 0.1)];
      this.tri(at(a, k), at(a, k + 1), at(b, k + 1), paint, glow, undefined, [n, m, m]);
      this.tri(at(a, k), at(b, k + 1), at(b, k), paint, glow, undefined, [n, m, n]);
    }
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(Int8Array.from(this.n, (v) => Math.round(v * 127)), 3, true));
    g.setAttribute('aAt', new THREE.Float32BufferAttribute(this.uv, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('aGlow', new THREE.Float32BufferAttribute(this.g, 1));
    g.computeBoundingSphere();
    return g;
  }
}
