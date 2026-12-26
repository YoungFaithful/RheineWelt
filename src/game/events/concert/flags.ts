// Flags as fans swing them: cloth that follows its pole, turns round it at the end of each swing, sags and ripples; and
// banners between two poles. All in one mesh that is worked out again for each picture; light shines through the cloth.
import * as THREE from 'three';
import hall from '@region/content/concert/hall.json';
import { place } from './cloth-art';
import { lightAt } from './light';
import { random, type Guest } from './plan';

interface Flag {
  x: number;
  y: number;
  z: number;
  long: number;
  high: number;
  pole: number;
  /** Swings a second, and where in the swing it is. */
  pace: number;
  by: number;
  /** Between two poles: no swing. */
  held: boolean;
  nx: number;
  ny: number;
  light: readonly [number, number, number];
  first: number;
}

type V = [number, number, number];
/** Over the heads the white lamps reach the cloth too, so that its own colours can be told. */
const white = (l: V): V => {
  const mean = (l[0] + l[1] + l[2]) / 3;
  // cloth close to a lamp or a flare must not burn out: its letters have to stay readable
  const k = 0.62 / Math.max(1, mean / 0.3);
  return l.map((c) => k * (c + mean) + 0.03) as V;
};
const WOOD: V = [0.16, 0.12, 0.08];

export class Flags {
  readonly mesh: THREE.Mesh;
  private list: Flag[] = [];
  private at: Float32Array;
  private colour: Float32Array;
  private points: V[] = [];

  constructor(material: THREE.Material, people: readonly Guest[], seed: number) {
    const next = random(seed + 5);
    const index: number[] = [];
    const uv: number[] = [];
    let n = 0;
    const add = (f: Omit<Flag, 'light' | 'first'>, motif: string): void => {
      const [u0, v0, du, dv] = place(motif);
      const [bu, bv, bdu, bdv] = place('plain-black');
      const first = n;
      for (let j = 0; j <= f.ny; j++) for (let i = 0; i <= f.nx; i++) uv.push(u0 + (du * i) / f.nx, v0 + (dv * j) / f.ny), n++;
      for (let j = 0; j < f.ny; j++)
        for (let i = 0; i < f.nx; i++) {
          const a = first + j * (f.nx + 1) + i;
          index.push(a, a + f.nx + 1, a + 1, a + 1, a + f.nx + 1, a + f.nx + 2);
        }
      // poles: three-sided, one or two
      for (let p = 0; p < (f.held ? 2 : 1); p++) {
        for (let i = 0; i < 6; i++) uv.push(bu + bdu / 2, bv + bdv / 2);
        for (let i = 0; i < 3; i++) index.push(n + i, n + ((i + 1) % 3), n + 3 + i, n + ((i + 1) % 3), n + 3 + ((i + 1) % 3), n + 3 + i);
        n += 6;
      }
      this.list.push({ ...f, first, light: white(lightAt(f.x, f.y + f.pole * 0.7, f.z)) });
    };
    // where each big flag is in its swing at the second of the region's picture: at about 3 the letters can be read from the stands
    const swing = (pace: number, f: { swing: number }): { pace: number; by: number } => ({ pace, by: (f.swing - 2 * Math.PI * pace * hall.moment) / 20 });
    for (const f of hall.flags) add({ x: f.x, y: 1.05, z: f.z, long: f.long, high: f.high, pole: f.pole, ...swing(0.66 - 0.07 * f.long, f), held: false, nx: 16, ny: 9 }, f.motif);
    for (const f of hall.banners) add({ x: f.x, y: 1.1, z: f.z, long: f.long, high: f.high, pole: 2.7, pace: 0.2, by: next(), held: true, nx: 14, ny: 4 }, f.motif);
    // small ones, held with both hands before the chest, all over the hall
    const small = ['halves', 'stripes', 'band-2', 'band-1', 'halves', 'club'];
    for (let i = 0; i < 46 && people.length; i++) {
      const g = people[Math.floor(next() * people.length)]!;
      const long = 0.75 + next() * 0.5;
      add({ x: g.x, y: g.y + 1.22, z: g.z - 0.32, long, high: long * 0.66, pole: long * 1.5 + 0.6, pace: 0.7 + next() * 0.4, by: next(), held: false, nx: 6, ny: 3 }, small[i % small.length]!);
    }
    this.at = new Float32Array(n * 3);
    this.colour = new Float32Array(n * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.at, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.colour, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(index);
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.name = 'concert flags';
    this.mesh.frustumCulled = false;
    this.mesh.userData.shadow = 'none';
  }

  update(time: number, eye: THREE.Vector3): void {
    for (const f of this.list) this.shape(f, time, eye);
    const g = this.mesh.geometry;
    (g.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (g.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
  }

  private shape(f: Flag, time: number, eye: THREE.Vector3): void {
    const { nx, ny, first } = f;
    // right in front of the camera it would only cover the picture
    if (Math.hypot(f.x - eye.x, f.y + f.pole - eye.y, f.z - eye.z) < 1.5 + f.long * 1.6) {
      this.at.fill(0, first * 3, (first + (nx + 1) * (ny + 1) + (f.held ? 12 : 6)) * 3);
      return;
    }
    const w = 2 * Math.PI * f.pace;
    const angle = (t: number): number => 0.62 * Math.sin(w * t + f.by * 20);
    const tilt = (t: number): number => 0.2 * Math.sin(w * 2 * t + f.by * 40) - 0.08;
    /** A point of the pole, `h` metres from the hands. */
    const pole = (t: number, h: number): V => {
      const [a, b] = [angle(t), tilt(t)];
      return [f.x + Math.sin(a) * Math.cos(b) * h, f.y + Math.cos(a) * Math.cos(b) * h, f.z + Math.sin(b) * h];
    };
    const p = this.points;
    p.length = 0;
    for (let j = 0; j <= ny; j++) {
      const v = j / ny;
      for (let i = 0; i <= nx; i++) {
        const u = i / nx;
        if (f.held) {
          const sway = Math.sin(time * 1.3 + f.by * 9) * 0.12;
          const belly = Math.sin(Math.PI * u) * (0.12 * Math.sin(time * 1.7 + v * 2 + f.by * 7) + 0.1);
          p.push([f.x + (u - 0.5) * f.long + sway, f.y + f.pole - v * f.high - Math.sin(Math.PI * u) * 0.1, f.z + belly + 0.045 * Math.sin(u * 19 - time * 4 + v * 3) * Math.sin(Math.PI * u)]);
          continue;
        }
        // the free end does what the pole did a moment ago
        const t = time - u * 0.075 * f.long;
        const base = pole(t, f.pole - v * f.high);
        // it trails: against the way of the pole, and round it when that turns
        const speed = Math.cos(w * t + f.by * 20);
        const s = Math.tanh(speed * 2.2);
        const a = angle(t);
        const reach = u * f.long * 0.96;
        const sag = 0.16 + 0.5 * (1 - Math.abs(s)) + 0.22 * u;
        const [cs, sn] = [Math.cos(sag), Math.sin(sag)];
        const behind = Math.sqrt(1 - s * s);
        const ripple = f.long * 0.052 * u ** 0.7 * (Math.sin(u * 8.5 - time * 7.5 + v * 1.6 + f.by * 30) + 0.45 * Math.sin(u * 15 - time * 11 - v * 3.1));
        p.push([base[0] - s * Math.cos(a) * reach * cs + behind * ripple, base[1] + s * Math.sin(a) * reach * cs - reach * sn * 0.8, base[2] + behind * reach * cs * 0.8 + ripple * (0.35 + 0.65 * Math.abs(s))]);
      }
    }
    // light: from the stage, stronger where the cloth stands square to it; half as much comes through the wool
    for (let j = 0; j <= ny; j++)
      for (let i = 0; i <= nx; i++) {
        const k = j * (nx + 1) + i;
        const [a, b] = [p[j * (nx + 1) + Math.max(0, i - 1)]!, p[j * (nx + 1) + Math.min(nx, i + 1)]!];
        const [c, d] = [p[Math.max(0, j - 1) * (nx + 1) + i]!, p[Math.min(ny, j + 1) * (nx + 1) + i]!];
        const [e, g] = [[b[0] - a[0], b[1] - a[1], b[2] - a[2]], [d[0] - c[0], d[1] - c[1], d[2] - c[2]]] as [V, V];
        const m: V = [e[1] * g[2] - e[2] * g[1], e[2] * g[0] - e[0] * g[2], e[0] * g[1] - e[1] * g[0]];
        const l = Math.hypot(...m) || 1;
        // between the beams it is lit from one side, so folds show on both faces
        const [square, side] = [Math.abs(m[2]) / l, (m[0] * Math.sign(m[2] || 1)) / l];
        const shine = 0.16 + 0.95 * square ** 2 + 0.55 * side;
        const at = (first + k) * 3;
        this.at.set(p[k]!, at);
        for (let q = 0; q < 3; q++) this.colour[at + q] = f.light[q]! * Math.max(0.08, shine) * 1.5;
      }
    let n = first + p.length;
    const stick = (from: V, to: V, r: number): void => {
      for (const [q, thin] of [[from, r], [to, r * 0.6]] as const)
        for (let i = 0; i < 3; i++, n++) {
          this.at.set([q[0] + Math.cos(i * 2.1) * thin, q[1], q[2] + Math.sin(i * 2.1) * thin], n * 3);
          for (let c = 0; c < 3; c++) this.colour[n * 3 + c] = f.light[c]! * WOOD[c]! * 40;
        }
    };
    if (f.held) for (const side of [-0.5, 0.5]) stick([f.x + side * f.long, f.y - 0.3, f.z], [f.x + side * f.long + Math.sin(time * 1.3 + f.by * 9) * 0.12, f.y + f.pole + 0.05, f.z], 0.018);
    else stick(pole(time, -0.35 * Math.min(1, f.pole / 3)), pole(time, f.pole + 0.06), 0.008 + 0.0035 * f.pole);
  }
}
