// The fine picture all surfaces of a cabin share (switch `cabinLook`), drawn here once while loading: R = the pebbles of moulded
// plastic, G = threads over and under each other, B = the cells and creases of leather, A = broad soft patches. It repeats.
import * as THREE from 'three';

export const SIZE = 256;
const hash = (x: number, y: number, n: number): number => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(n, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const soft = (t: number): number => t * t * (3 - 2 * t);

/** Smooth noise with `cells` patches from edge to edge. */
function noise(x: number, y: number, cells: number, n: number): number {
  const [u, v] = [(x / SIZE) * cells, (y / SIZE) * cells];
  const [i, j] = [Math.floor(u), Math.floor(v)];
  const [a, b] = [soft(u - i), soft(v - j)];
  const at = (p: number, q: number): number => hash((i + p) % cells, (j + q) % cells, n);
  return (at(0, 0) * (1 - a) + at(1, 0) * a) * (1 - b) + (at(0, 1) * (1 - a) + at(1, 1) * a) * b;
}

/** How far a point is from the crease between two cells, 0 … 1. */
function cell(x: number, y: number, cells: number): number {
  const [u, v] = [(x / SIZE) * cells, (y / SIZE) * cells];
  const [i, j] = [Math.floor(u), Math.floor(v)];
  let [one, two] = [9, 9];
  for (let p = -1; p <= 1; p++) for (let q = -1; q <= 1; q++) {
    const [ci, cj] = [(i + p + cells) % cells, (j + q + cells) % cells];
    const d = Math.hypot(i + p + 0.15 + 0.7 * hash(ci, cj, 11) - u, j + q + 0.15 + 0.7 * hash(ci, cj, 12) - v);
    if (d < one) [one, two] = [d, one];
    else if (d < two) two = d;
  }
  return Math.min(1, (two - one) * 2.4);
}

export function grainBytes(): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const over = (Math.floor(x / 4) + Math.floor(y / 4)) % 2 === 1;
    const thread = Math.sin((((over ? x : y) % 4) + 0.5) * (Math.PI / 4));
    const c = cell(x, y, 44);
    out.set([
      0.65 * noise(x, y, 64, 1) + 0.35 * noise(x, y, 128, 2),
      0.78 * thread + 0.22 * noise(x, y, 64, 3),
      0.8 * Math.sqrt(c) + 0.2 * noise(x, y, 64, 4),
      0.5 * noise(x, y, 4, 5) + 0.3 * noise(x, y, 9, 6) + 0.2 * noise(x, y, 24, 7),
    ].map((v) => Math.round(255 * v)), (y * SIZE + x) * 4);
  }
  return out;
}

let made: THREE.DataTexture | null = null;
export function grain(): THREE.DataTexture {
  if (made) return made;
  made = new THREE.DataTexture(grainBytes(), SIZE, SIZE);
  made.name = 'cabin grain';
  made.wrapS = made.wrapT = THREE.RepeatWrapping;
  made.minFilter = THREE.LinearMipmapLinearFilter;
  made.magFilter = THREE.LinearFilter;
  made.generateMipmaps = true;
  made.anisotropy = 4;
  made.needsUpdate = true;
  return made;
}
