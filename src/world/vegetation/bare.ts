// Broadleaf trees in winter, made from the models in leaf: the same trunk and boughs, a part of the same cards, and on the
// cards a picture of twigs instead of leaves. Same shaders, same lists, fewer triangles. The far cards have a picture of
// their own (textures/impostors_bare*.webp, baked with this very code by tools/assets/vegetation-viewer/bare.mjs).
import * as THREE from 'three';
import { foliageMaterial, type Part, type Species } from './foliage';

/** Species that lose their leaves. (Conifers, hedges and the evergreen undergrowth keep them.) */
export const DECIDUOUS: ReadonlySet<string> = new Set(['lime', 'lime_box', 'beech', 'plane', 'oak', 'chestnut', 'birch', 'fruit']);
/** Share of the cards that is left per level, near to far. */
const CARDS = [0.45, 0.42, 0.5] as const;
/** Triangles for trunk and boughs of the middle level. */
const BOUGHS = 1900;
const SIZE = 1024;
/** Same cut as the leaves' (foliageMaterial). */
const CUT = 0.4;

const random = (seed: number) => (): number => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** One bough with its twigs, growing up from the middle of the lower edge of a tile. */
function bough(g: CanvasRenderingContext2D, x0: number, y0: number, size: number, order: number, thick: number, seed: number): void {
  const R = random(seed);
  const grow = (x: number, y: number, a: number, length: number, w: number, left: number): void => {
    const steps = Math.max(3, Math.round(length / 14));
    const each = left > 1 ? 2 : 3; // side twigs come every so many steps
    let side = R() < 0.5 ? 1 : -1;
    for (let i = 0; i < steps; i++) {
      const t = i / steps;
      a += (R() - 0.5) * 0.22 - a * 0.012;
      const [nx, ny] = [x + (Math.sin(a) * length) / steps, y - (Math.cos(a) * length) / steps];
      const light = 0.8 + 0.5 * R();
      g.strokeStyle = `rgb(${Math.round(86 * light)},${Math.round(77 * light)},${Math.round(76 * light)})`;
      g.lineWidth = Math.max(2, w * (1 - 0.7 * t));
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(nx, ny);
      g.stroke();
      [x, y] = [nx, ny];
      if (left > 0 && t > 0.1 && i % each === 0) {
        side = -side;
        const reach = length * 0.66 * Math.sin(Math.PI * Math.min(1, 0.18 + 0.78 * t)) * (0.65 + 0.45 * R());
        if (reach > 26) grow(x, y, a + side * (0.38 + 0.38 * R()), reach, w * 0.55, left - 1);
      }
    }
  };
  g.save();
  g.beginPath();
  g.rect(x0 + 2, y0, size - 4, size);
  g.clip();
  g.lineCap = 'round';
  grow(x0 + size / 2, y0 + size, 0, size * 0.8, thick, order);
  g.restore();
}

/** Four sprays in the places of the leaves' (below: twigs for near, above: whole boughs), with small levels almost as dense as
 *  the first: a grain of twigs, picked by chance as thin things are, not the clumps that averaging leaves. */
export function twigTexture(): THREE.DataTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const g = canvas.getContext('2d', { willReadFrequently: true })!;
  const T = SIZE / 2;
  for (const k of [0, 1]) {
    bough(g, k * T, T, T, 2, 8, 31 + k * 7);
    bough(g, k * T, 0, T, 2, 8, 77 + k * 5);
  }
  let level = new Float32Array(g.getImageData(0, 0, SIZE, SIZE).data);
  for (let i = 0; i < level.length; i += 4) if (level[i + 3]! < 8) level.set([85, 76, 75], i); // no dark rim
  const dense = (a: Float32Array, gain: number): number => {
    let n = 0;
    for (let i = 3; i < a.length; i += 4) if (a[i]! * gain > CUT * 255) n++;
    return n / (a.length / 4);
  };
  let whole = dense(level, 1);
  const R = random(5);
  const mipmaps: { data: Uint8Array; width: number; height: number }[] = [];
  for (let n = SIZE; ; n /= 2) {
    let [low, high] = [0.5, 40];
    const grain = n < SIZE ? level.map((v, i) => (i % 4 === 3 ? v * (0.45 + 1.1 * R()) : v)) : level;
    if (n < SIZE) for (let i = 0; i < 14; i++) dense(grain, (low + high) / 2) < whole ? (low = (low + high) / 2) : (high = (low + high) / 2);
    const gain = n < SIZE ? high : 1;
    if (n < SIZE) whole *= 0.92;
    mipmaps.push({ data: Uint8Array.from(grain, (v, i) => Math.min(255, i % 4 === 3 ? v * gain : v)), width: n, height: n });
    if (n === 1) break;
    const half = new Float32Array((n / 2) * (n / 2) * 4);
    for (let y = 0; y < n / 2; y++)
      for (let x = 0; x < n / 2; x++)
        for (let k = 0; k < 4; k++) {
          const o = (y * 2 * n + x * 2) * 4 + k;
          half[(y * (n / 2) + x) * 4 + k] = (level[o]! + level[o + 4]! + level[o + n * 4]! + level[o + n * 4 + 4]!) / 4;
        }
    level = half;
  }
  const t = new THREE.DataTexture(mipmaps[0]!.data, SIZE, SIZE);
  t.mipmaps = mipmaps as unknown as typeof t.mipmaps;
  t.generateMipmaps = false;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

/** The pieces of a mesh that hang together (a card, a bough): each a list of triangles, named by one of its corners. */
function pieces(src: THREE.BufferGeometry): Map<number, number[]> {
  const index = src.index!.array;
  const root = Uint32Array.from({ length: src.getAttribute('position').count }, (_, i) => i);
  const find = (i: number): number => {
    while (root[i] !== i) i = root[i] = root[root[i]!]!;
    return i;
  };
  for (let i = 0; i < index.length; i += 3) for (const k of [1, 2]) root[find(index[i + k]!)] = find(index[i]!);
  const out = new Map<number, number[]>();
  for (let i = 0; i < index.length; i += 3) {
    const r = find(index[i]!);
    if (!out.has(r)) out.set(r, []);
    out.get(r)!.push(index[i]!, index[i + 1]!, index[i + 2]!);
  }
  return out;
}

/** The same vertices, other triangles. */
function only(src: THREE.BufferGeometry, index: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(src.attributes)) g.setAttribute(name, a);
  g.setIndex(index);
  return g;
}

/** Only a share of the cards. */
export const fewerCards = (src: THREE.BufferGeometry, share: number): THREE.BufferGeometry =>
  only(src, [...pieces(src)].flatMap(([card, t]) => (((Math.imul(card + 1, 2654435761) >>> 8) % 1000) / 1000 < share ? t : [])));

/** The trunk and the longest boughs, up to so many triangles. */
export function longestBoughs(src: THREE.BufferGeometry, triangles: number): THREE.BufferGeometry {
  const at = src.getAttribute('position');
  const long = (t: number[]): number => new THREE.Box3().setFromPoints(t.map((i) => new THREE.Vector3().fromBufferAttribute(at, i))).getSize(new THREE.Vector3()).length();
  const kept: number[] = [];
  for (const { t } of [...pieces(src).values()].map((t) => ({ t, l: long(t) })).sort((a, b) => b.l - a.l)) if (kept.length === 0 || (kept.length + t.length) / 3 <= triangles) kept.push(...t);
  return only(src, kept);
}

let twigs: THREE.MeshLambertMaterial | null = null;
/** One material for all of them; it compiles to the leaves' own program. */
function twigMaterial(like: THREE.MeshLambertMaterial): THREE.MeshLambertMaterial {
  if (twigs) return twigs;
  const flat = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1);
  flat.needsUpdate = true;
  return (twigs = foliageMaterial({ name: 'twigs', map: twigTexture(), normalMap: flat, normalScale: like.normalScale, userData: { foliage: true, translucency: 0, shadowCut: 0.04 } } as unknown as THREE.MeshStandardMaterial));
}

/** A species without its leaves; evergreens come back as they are. */
export function bareSpecies(s: Species): Species {
  if (!DECIDUOUS.has(s.id)) return s;
  const twig = (p: Part, level: number): Part => ({ geometry: fewerCards(p.geometry, CARDS[level]!), material: twigMaterial(p.material) });
  return {
    id: s.id,
    variants: s.variants.map((v) => ({
      ...v,
      // the boughs are what one sees now: each level borrows them from the one before it
      lods: v.lods.map((parts, level) => parts.map((p, k) => (p.material.userData.foliage ? twig(p, level) : level === 0 ? p : level === 1 ? { ...p, geometry: longestBoughs(v.lods[0]![k]!.geometry, BOUGHS) } : v.lods[1]![k]!))),
    })),
  };
}
