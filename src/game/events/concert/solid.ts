// Collects simple bodies with a colour at every corner into one mesh. The light is in the colours (light.ts).
import * as THREE from 'three';
import { lightAt, type Rgb } from './light';

type P = readonly [number, number, number];
const sub = (a: P, b: P): [number, number, number] => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: P, b: P): [number, number, number] => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: P): [number, number, number] => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

export class Solid {
  private at: number[] = [];
  private colour: number[] = [];
  /** Off = colours are taken as given (lamps, signs). */
  lit = true;

  constructor(private light: (x: number, y: number, z: number, n: P) => Rgb = lightAt) {}

  tri(a: P, b: P, c: P, colour: Rgb, n: P = unit(cross(sub(b, a), sub(c, a)))): void {
    for (const p of [a, b, c]) {
      this.at.push(p[0], p[1], p[2]);
      const l = this.lit ? this.light(p[0], p[1], p[2], n) : [1, 1, 1];
      this.colour.push(colour[0] * l[0]!, colour[1] * l[1]!, colour[2] * l[2]!);
    }
  }

  /** Corners against the clock, seen from the front. `split`: into so many parts along a–b and b–c, for the light. */
  quad(a: P, b: P, c: P, d: P, colour: Rgb, split: [number, number] = [1, 1]): void {
    const at = (u: number, v: number): [number, number, number] => [0, 1, 2].map((i) => (a[i]! * (1 - u) + b[i]! * u) * (1 - v) + (d[i]! * (1 - u) + c[i]! * u) * v) as [number, number, number];
    const [n, m] = split;
    for (let i = 0; i < n; i++)
      for (let j = 0; j < m; j++) {
        const [p, q, r, s] = [at(i / n, j / m), at((i + 1) / n, j / m), at((i + 1) / n, (j + 1) / m), at(i / n, (j + 1) / m)];
        this.tri(p, q, r, colour);
        this.tri(p, r, s, colour);
      }
  }

  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, colour: Rgb, split = 1): void {
    const s: [number, number] = [split, split];
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], colour, s);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], colour, s);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], colour, s);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], colour, s);
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], colour, s);
    this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], colour, s);
  }

  /** A round or square bar; `r1` makes it a cone. */
  bar(a: P, b: P, r: number, colour: Rgb, sides = 4, r1 = r, caps = false): void {
    const d = unit(sub(b, a));
    const u = unit(cross(d, Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]));
    const v = cross(d, u);
    const rim = (p: P, k: number, q: number): [number, number, number] => {
      const t = ((k + 0.5) / sides) * 2 * Math.PI;
      const [c, s] = [Math.cos(t) * q, Math.sin(t) * q];
      return [p[0] + u[0] * c + v[0] * s, p[1] + u[1] * c + v[1] * s, p[2] + u[2] * c + v[2] * s];
    };
    for (let k = 0; k < sides; k++) {
      this.quad(rim(a, k, r), rim(a, k + 1, r), rim(b, k + 1, r1), rim(b, k, r1), colour);
      if (!caps) continue;
      this.tri(a, rim(a, k + 1, r), rim(a, k, r), colour);
      this.tri(b, rim(b, k, r1), rim(b, k + 1, r1), colour);
    }
  }

  /** A square lattice girder with zigzag bars, `w` wide. */
  truss(a: P, b: P, w: number, colour: Rgb, r = 0.05): void {
    const d = unit(sub(b, a));
    const u = unit(cross(d, Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]));
    const v = cross(d, u);
    const length = Math.hypot(...sub(b, a));
    const steps = Math.max(1, Math.round(length / (w * 1.3)));
    const at = (t: number, i: number, j: number): [number, number, number] => [0, 1, 2].map((k) => a[k]! + d[k]! * t * length + (u[k]! * i + v[k]! * j) * (w / 2)) as [number, number, number];
    const edges = [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const;
    edges.forEach(([i, j], e) => {
      this.bar(at(0, i, j), at(1, i, j), r, colour, 3);
      const [p, q] = edges[(e + 1) % 4]!;
      for (let k = 0; k < steps; k++) this.bar(at(k / steps, ...((k % 2 ? [p, q] : [i, j]) as [number, number])), at((k + 1) / steps, ...((k % 2 ? [i, j] : [p, q]) as [number, number])), r * 0.6, colour, 3);
    });
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.at, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.colour, 3));
    return g;
  }
}
