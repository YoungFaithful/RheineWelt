// Where water stands: the hollows of the real terrain. The height grid is filled up like a basin
// under a tap — every point rises to the lowest rim over which its water could run off — and what
// the filling added is the depth of the puddle there.
//
// `fillHollows` is pure maths; `Hollows` keeps a window of it round the camera as a texture and
// works it out in small slices, a millisecond per picture.
import * as THREE from 'three';
import type { GroundAt } from '../../core/types';
import { HOLLOW_SIZE, wx } from './uniforms';

/** Water this deep counts as full, metres. */
export const FULL_DEPTH = 0.07;
const STEP = 55;

/** Depth of standing water per cell when every hollow is full; the border drains. Yields between slices. */
export function* fillHollows(h: Float32Array, n: number): Generator<void, Float32Array> {
  const level = new Float32Array(n * n).fill(Infinity);
  // binary heap of cells by water level
  const heap = new Int32Array(n * n);
  let size = 0;
  const push = (c: number): void => {
    let i = size++;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (level[heap[p]!]! <= level[c]!) break;
      heap[i] = heap[p]!;
      i = p;
    }
    heap[i] = c;
  };
  const pop = (): number => {
    const top = heap[0]!;
    const last = heap[--size]!;
    let i = 0;
    for (;;) {
      let k = i * 2 + 1;
      if (k >= size) break;
      if (k + 1 < size && level[heap[k + 1]!]! < level[heap[k]!]!) k++;
      if (level[heap[k]!]! >= level[last]!) break;
      heap[i] = heap[k]!;
      i = k;
    }
    heap[i] = last;
    return top;
  };
  for (let i = 0; i < n; i++) {
    for (const c of [i, (n - 1) * n + i, i * n, i * n + n - 1]) {
      if (level[c] !== Infinity) continue;
      level[c] = h[c]!;
      push(c);
    }
  }
  let done = 0;
  while (size > 0) {
    const c = pop();
    const x = c % n;
    const y = (c / n) | 0;
    for (let k = 0; k < 4; k++) {
      const nx = x + (k === 0 ? 1 : k === 1 ? -1 : 0);
      const ny = y + (k === 2 ? 1 : k === 3 ? -1 : 0);
      if (nx < 0 || ny < 0 || nx >= n || ny >= n) continue;
      const d = ny * n + nx;
      if (level[d] !== Infinity) continue;
      level[d] = Math.max(h[d]!, level[c]!);
      push(d);
    }
    if ((++done & 1023) === 0) yield;
  }
  for (let i = 0; i < level.length; i++) level[i]! -= h[i]!;
  return level;
}

/** Cells of the finer window for each metre: with the water of streets in it (street-water.ts) 4, else 1. */
const FINE = 4;
/** Fills a window with metres of water on streets: `n` cells of `cell` metres from the corner. */
export type Streets = (s: { out: Float32Array; n: number; cell: number; x0: number; z0: number }) => Generator<void, void>;

export class Hollows {
  private texture: THREE.DataTexture;
  private at = { x: 1e9, z: 1e9 };
  private work: { x0: number; z0: number; run: Generator<void, void> } | null = null;
  /** Milliseconds spent on the last window, all slices together, and the longest slice. */
  ms = 0;
  longest = 0;
  private spent = 0;
  private long = 0;
  private known: unknown = null;
  /** Cells along an edge, and numbers in a cell: depth of the hollow, and of water on the street. */
  private n: number;
  private wide: number;
  private next: Uint8Array;
  /** Metres of water on the street, kept from window to window: a new one each time would be 4 MB for the collector. */
  private street: Float32Array | null = null;

  /** `known`: gives something else when more of the streets is there. */
  constructor(private groundAt: GroundAt, private streets: { fill: Streets; known: () => unknown } | null = null) {
    this.n = HOLLOW_SIZE * (streets ? FINE : 1);
    this.wide = streets ? 2 : 1;
    this.next = new Uint8Array(this.n * this.n * this.wide);
    this.texture = new THREE.DataTexture(new Uint8Array(this.next.length), this.n, this.n, streets ? THREE.RGFormat : THREE.RedFormat);
    this.texture.magFilter = this.texture.minFilter = THREE.LinearFilter;
    this.texture.colorSpace = THREE.NoColorSpace;
    this.texture.unpackAlignment = 1;
    this.texture.needsUpdate = true;
    wx.wxHollow.value = this.texture;
  }

  private *window(x0: number, z0: number): Generator<void, void> {
    const n = HOLLOW_SIZE;
    const h = new Float32Array(n * n);
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) h[j * n + i] = this.groundAt(x0 + i + 0.5, z0 + j + 0.5) ?? -100;
      if ((j & 3) === 3) yield;
    }
    const deep = yield* fillHollows(h, n);
    const out = this.next;
    const byte = (metres: number): number => Math.min(255, (metres / FULL_DEPTH) * 255);
    if (!this.streets) {
      for (let i = 0; i < out.length; i++) out[i] = byte(deep[i]!);
      return;
    }
    const m = this.n;
    const street = (this.street ??= new Float32Array(m * m)).fill(0);
    yield;
    yield* this.streets.fill({ out: street, n: m, cell: 1 / FINE, x0, z0 });
    // the hollows between the middles of their cells, as the graphics card read them before
    for (let j = 0; j < m; j++) {
      const v = Math.min(n - 1.001, Math.max(0, (j + 0.5) / FINE - 0.5));
      const [r, b] = [Math.floor(v) * n, v - Math.floor(v)];
      for (let i = 0; i < m; i++) {
        const u = Math.min(n - 1.001, Math.max(0, (i + 0.5) / FINE - 0.5));
        const [q, a] = [r + Math.floor(u), u - Math.floor(u)];
        const k = (j * m + i) * 2;
        out[k] = byte((deep[q]! * (1 - a) + deep[q + 1]! * a) * (1 - b) + (deep[q + n]! * (1 - a) + deep[q + n + 1]! * a) * b);
        out[k + 1] = byte(street[j * m + i]!);
      }
      if ((j & 3) === 3) yield;
    }
  }

  update(x: number, z: number, budgetMs = 1): void {
    if (!this.work) {
      const known = this.streets?.known() ?? null;
      if (Math.hypot(x - this.at.x, z - this.at.z) < STEP && known === this.known) return;
      this.known = known;
      const x0 = Math.round(x - HOLLOW_SIZE / 2);
      const z0 = Math.round(z - HOLLOW_SIZE / 2);
      this.at = { x, z };
      this.work = { x0, z0, run: this.window(x0, z0) };
      this.spent = this.long = 0;
    }
    const t0 = performance.now();
    for (;;) {
      const before = performance.now();
      const r = this.work.run.next();
      const now = performance.now();
      this.long = Math.max(this.long, now - before);
      const t = now - t0;
      if (r.done) {
        (this.texture.image.data as Uint8Array).set(this.next);
        this.texture.needsUpdate = true;
        wx.wxHollowAt.value.set(this.work.x0, this.work.z0, 1 / HOLLOW_SIZE);
        this.work = null;
        this.ms = this.spent + t;
        this.longest = this.long;
        return;
      }
      if (t > budgetMs) {
        this.spent += t;
        return;
      }
    }
  }

  /** What the shader reads there: 0 = no hollow, 1 = `FULL_DEPTH`; with `street` the water on the street. */
  depthAt(x: number, z: number, street = false): number {
    const { x: x0, y: z0 } = wx.wxHollowAt.value;
    const { n, wide } = this;
    const c = street ? 1 : 0;
    if (c >= wide) return 0;
    const [u, v] = [((x - x0) * n) / HOLLOW_SIZE - 0.5, ((z - z0) * n) / HOLLOW_SIZE - 0.5];
    const [i, j] = [Math.floor(u), Math.floor(v)];
    if (i < 0 || j < 0 || i + 1 >= n || j + 1 >= n) return 0;
    const d = this.texture.image.data as Uint8Array;
    const at = (p: number, q: number): number => d[(q * n + p) * wide + c]!;
    const [a, b] = [u - i, v - j];
    return ((at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b) / 255;
  }

  dispose(): void {
    this.texture.dispose();
  }
}
