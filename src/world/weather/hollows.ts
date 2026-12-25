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

export class Hollows {
  private texture = new THREE.DataTexture(new Uint8Array(HOLLOW_SIZE * HOLLOW_SIZE), HOLLOW_SIZE, HOLLOW_SIZE, THREE.RedFormat);
  private at = { x: 1e9, z: 1e9 };
  private work: { x0: number; z0: number; run: Generator<void, Float32Array> } | null = null;
  /** Milliseconds spent on the last window, all slices together. */
  ms = 0;
  private spent = 0;

  constructor(private groundAt: GroundAt) {
    this.texture.magFilter = this.texture.minFilter = THREE.LinearFilter;
    this.texture.colorSpace = THREE.NoColorSpace;
    this.texture.unpackAlignment = 1;
    this.texture.needsUpdate = true;
    wx.wxHollow.value = this.texture;
  }

  private *window(x0: number, z0: number): Generator<void, Float32Array> {
    const n = HOLLOW_SIZE;
    const h = new Float32Array(n * n);
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) h[j * n + i] = this.groundAt(x0 + i + 0.5, z0 + j + 0.5) ?? -100;
      if ((j & 3) === 3) yield;
    }
    return yield* fillHollows(h, n);
  }

  update(x: number, z: number, budgetMs = 1): void {
    if (!this.work) {
      if (Math.hypot(x - this.at.x, z - this.at.z) < STEP) return;
      const x0 = Math.round(x - HOLLOW_SIZE / 2);
      const z0 = Math.round(z - HOLLOW_SIZE / 2);
      this.at = { x, z };
      this.work = { x0, z0, run: this.window(x0, z0) };
      this.spent = 0;
    }
    const t0 = performance.now();
    for (;;) {
      const r = this.work.run.next();
      const t = performance.now() - t0;
      if (r.done) {
        const out = this.texture.image.data as Uint8Array;
        for (let i = 0; i < out.length; i++) out[i] = Math.min(255, (r.value[i]! / FULL_DEPTH) * 255);
        this.texture.needsUpdate = true;
        wx.wxHollowAt.value.set(this.work.x0, this.work.z0, 1 / HOLLOW_SIZE);
        this.work = null;
        this.ms = this.spent + t;
        return;
      }
      if (t > budgetMs) {
        this.spent += t;
        return;
      }
    }
  }

  dispose(): void {
    this.texture.dispose();
  }
}
