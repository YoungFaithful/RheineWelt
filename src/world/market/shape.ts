// Collects the triangles of a whole market in one list: position, normal, place in the picture (look.ts), colour, and
// how strongly a point shines at night. One market is one mesh with one material.
import * as THREE from 'three';

export type Rgb = readonly [number, number, number];
/** A rectangle of the picture: u0, v0, u1, v1. */
export type Rect = readonly [number, number, number, number];

export const rgb = (hex: number): Rgb => {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
};
/** Strongest light a point can have. */
export const GLOW_MOST = 8;

type V = readonly [number, number, number];

export class Shape {
  private p: number[] = [];
  private n: number[] = [];
  private uv: number[] = [];
  private c: number[] = [];
  private g: number[] = [];
  /** Everything added from now on is placed by this. */
  readonly at = new THREE.Matrix4();
  /** Everything added from now on shines this much stronger. */
  gain = 1;
  /** Rounder bodies, for pictures only (photo.ts). */
  fine = false;
  private v = new THREE.Vector3();
  private a = new THREE.Vector3();
  private b = new THREE.Vector3();

  constructor(private white: Rect) {}

  get points(): number {
    return this.p.length / 3;
  }

  place(x: number, y: number, z: number, heading = 0): this {
    this.at.makeRotationY(heading).setPosition(x, y, z);
    return this;
  }

  /** A triangle, seen from the side its corners run round anticlockwise. */
  tri(a: V, b: V, c: V, colour: Rgb | readonly Rgb[], glow: number | readonly number[] = 0, uv?: readonly number[]): void {
    this.a.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    this.b.set(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
    const n = this.a.cross(this.b).normalize().transformDirection(this.at);
    const own = Array.isArray(colour[0]);
    [a, b, c].forEach((q, i) => {
      this.v.set(q[0], q[1], q[2]).applyMatrix4(this.at);
      this.p.push(this.v.x, this.v.y, this.v.z);
      this.n.push(n.x, n.y, n.z);
      const w = this.white;
      if (uv) this.uv.push(uv[i * 2]!, uv[i * 2 + 1]!);
      else this.uv.push((w[0] + w[2]) / 2, (w[1] + w[3]) / 2);
      const k = (own ? colour[i] : colour) as Rgb;
      this.c.push(k[0], k[1], k[2]);
      this.g.push((typeof glow === 'number' ? glow : glow[i]!) * this.gain);
    });
  }

  /** Four corners, anticlockwise from the lower left one; `rect` = its part of the picture. */
  quad(a: V, b: V, c: V, d: V, colour: Rgb, glow: number | readonly number[] = 0, rect: Rect = this.white): void {
    const g = typeof glow === 'number' ? [glow, glow, glow, glow] : glow;
    const plain = rect === this.white;
    const [u0, v0, u1, v1] = rect;
    this.tri(a, b, c, colour, [g[0]!, g[1]!, g[2]!], plain ? undefined : [u0, v0, u1, v0, u1, v1]);
    this.tri(a, c, d, colour, [g[0]!, g[2]!, g[3]!], plain ? undefined : [u0, v0, u1, v1, u0, v1]);
  }

  /** A box from its middle and full sizes. */
  box(x: number, y: number, z: number, w: number, h: number, d: number, colour: Rgb, glow = 0, rect?: Rect): void {
    const [x0, x1, y0, y1, z0, z1] = [x - w / 2, x + w / 2, y - h / 2, y + h / 2, z - d / 2, z + d / 2];
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], colour, glow, rect);
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], colour, glow, rect);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], colour, glow, rect);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], colour, glow, rect);
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], colour, glow);
    this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], colour, glow);
  }

  /** A board of this width from `p` to `q`, lying on a wall that looks along `n`, a little in front of it. */
  strip(p: V, q: V, n: V, width: number, colour: Rgb, glow = 0, off = 0.014): void {
    this.a.set(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
    this.b.set(n[0], n[1], n[2]).cross(this.a).setLength(width / 2);
    const [x, y, z] = [this.b.x, this.b.y, this.b.z];
    const at = (o: V, k: number): V => [o[0] + n[0] * off + x * k, o[1] + n[1] * off + y * k, o[2] + n[2] * off + z * k];
    this.quad(at(p, -1), at(q, -1), at(q, 1), at(p, 1), colour, glow);
  }

  /** A flat outline seen from both sides, corners in the plane z = const, round a middle. */
  flat(x: number, y: number, z: number, corners: readonly (readonly [number, number])[], thick: number, colour: Rgb, glow = 0): void {
    corners.forEach((c, i) => {
      const d = corners[(i + 1) % corners.length]!;
      this.tri([x, y, z + thick], [x + c[0], y + c[1], z], [x + d[0], y + d[1], z], colour, glow);
      this.tri([x, y, z - thick], [x + d[0], y + d[1], z], [x + c[0], y + c[1], z], colour, glow);
    });
  }

  /** A round body: radii at heights, from below to above. `colour` per section if a list. */
  turned(x: number, z: number, rings: readonly (readonly [number, number])[], corners: number, colour: Rgb | ((section: number, side: number) => Rgb), glow = 0): void {
    const sides = this.fine ? Math.max(corners, Math.min(28, corners * 2)) : corners;
    const at = (i: number, k: number): V => {
      const t = (k / sides) * 2 * Math.PI;
      const [r, y] = rings[i]!;
      return [x + Math.sin(t) * r, y, z + Math.cos(t) * r];
    };
    for (let i = 0; i + 1 < rings.length; i++) {
      for (let k = 0; k < sides; k++) {
        const col = typeof colour === 'function' ? colour(i, k) : colour;
        if (rings[i]![0] > 0) this.tri(at(i, k), at(i, k + 1), at(i + 1, k + 1), col, glow);
        if (rings[i + 1]![0] > 0) this.tri(at(i, k), at(i + 1, k + 1), at(i + 1, k), col, glow);
      }
    }
  }

  /** A bulb; the larger ones are seen from close by and rounder. */
  drop(x: number, y: number, z: number, r: number, colour: Rgb, glow: number): void {
    if (this.fine) return this.ball(x, y, z, r, colour, glow);
    this.turned(x, z, r < 0.04 ? [[0, y - r], [r, y], [0, y + r]] : [[0, y - r], [r * 0.9, y - r * 0.4], [r * 0.9, y + r * 0.4], [0, y + r]], r < 0.04 ? 4 : 8, colour, glow);
  }

  /** A round ball. */
  ball(x: number, y: number, z: number, r: number, colour: Rgb, glow: number): void {
    if (this.fine) {
      const half = [0, 0.38, 0.71, 0.92, 1, 0.92, 0.71, 0.38, 0];
      return this.turned(x, z, half.map((k, i) => [r * k, y - r * Math.cos((i / 8) * Math.PI)] as const), 7, colour, glow);
    }
    this.turned(x, z, [[0, y - r], [r * 0.75, y - r * 0.66], [r, y], [r * 0.75, y + r * 0.66], [0, y + r]], 8, colour, glow);
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    // plain loops: `from` with a function takes several times as long, and a large shape is made while the game runs
    const normal = new Int8Array(this.n.length);
    for (let i = 0; i < normal.length; i++) normal[i] = Math.round(this.n[i]! * 127);
    const uv = new Uint16Array(this.uv.length);
    for (let i = 0; i < uv.length; i++) uv[i] = Math.round(Math.min(1, Math.max(0, this.uv[i]!)) * 65535);
    const colour = new Uint16Array(this.c.length);
    for (let i = 0; i < colour.length; i++) colour[i] = Math.round(Math.min(1, this.c[i]!) * 65535);
    const glow = new Uint16Array(this.g.length);
    for (let i = 0; i < glow.length; i++) glow[i] = Math.round((Math.min(GLOW_MOST, this.g[i]!) / GLOW_MOST) * 65535);
    g.setAttribute('normal', new THREE.BufferAttribute(normal, 3, true));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2, true));
    g.setAttribute('color', new THREE.BufferAttribute(colour, 3, true));
    g.setAttribute('aGlow', new THREE.BufferAttribute(glow, 1, true));
    g.computeBoundingSphere();
    return g;
  }
}
