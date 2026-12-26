// Broadleaf trees in winter, made from the models in leaf: the same trunk and boughs, a part of the same cards, and on the
// cards a picture of twigs instead of leaves. Same shaders, same lists, fewer triangles. The far cards have a picture of
// their own (textures/impostors_bare*.webp, baked with this very code by tools/assets/vegetation-viewer/bare.mjs).
import * as THREE from 'three';
import { DECIDUOUS } from '../season';
import { foliageMaterial, twigsMaterial, type Part, type Species } from './foliage';
import { TWIGS, twigStyle, varied, type TwigStyle } from './variety';

export { DECIDUOUS };
/** Share of the cards that is left per level, near to far. */
const CARDS = [0.45, 0.42, 0.5] as const;
/** The same for blended twigs: thinner ones, so a few more of them. */
const SOFT_CARDS = [0.36, 0.34, 0.42] as const;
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

/** One spray in the soft picture: a bough that tapers to nothing, side twigs left and right, twigs on those. */
function spray(g: CanvasRenderingContext2D, x0: number, y0: number, size: number, style: TwigStyle, seed: number): void {
  const R = random(seed);
  const grow = (x: number, y: number, a: number, length: number, w: number, left: number): void => {
    const steps = Math.max(4, Math.round(length / 11));
    let side = R() < 0.5 ? 1 : -1;
    for (let i = 0; i < steps; i++) {
      const t = i / steps;
      a += (R() - 0.5) * style.crooked - a * style.hang;
      const [nx, ny] = [x + (Math.sin(a) * length) / steps, y - (Math.cos(a) * length) / steps];
      const light = 0.82 + 0.4 * R();
      g.strokeStyle = `rgb(${style.colour.map((c) => Math.round(c * light)).join(',')})`;
      g.lineWidth = Math.max(1.1, w * (1 - 0.82 * t));
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(nx, ny);
      g.stroke();
      [x, y] = [nx, ny];
      if (left > 0 && t > 0.08 && i % style.every === 0) {
        side = -side;
        const reach = length * style.reach * Math.sin(Math.PI * Math.min(1, 0.22 + 0.74 * t)) * (0.6 + 0.5 * R());
        if (reach > 24) grow(x, y, a + side * (style.angle + 0.36 * R()), reach, Math.max(1.1, w * 0.5), left - 1);
      }
    }
  };
  g.save();
  g.beginPath();
  g.rect(x0 + 3, y0 + 1, size - 6, size - 1);
  g.clip();
  g.lineCap = 'round';
  grow(x0 + size / 2, y0 + size, 0, size * 0.86, style.thick, 2);
  g.restore();
}

/** Four sprays with their true coverage; smaller levels are plain averages, for these twigs are blended. */
export function softTwigTexture(style: TwigStyle, seed: number): THREE.DataTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const g = canvas.getContext('2d', { willReadFrequently: true })!;
  const T = SIZE / 2;
  for (let k = 0; k < 4; k++) spray(g, (k % 2) * T, k < 2 ? 0 : T, T, style, seed + k * 13);
  const px = new Uint8Array(g.getImageData(0, 0, SIZE, SIZE).data.buffer);
  for (let i = 0; i < px.length; i += 4) if (px[i + 3]! < 40) [px[i], px[i + 1], px[i + 2]] = style.colour; // no dark rim
  const t = new THREE.DataTexture(px, SIZE, SIZE);
  t.generateMipmaps = true;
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

/** Blended sprays are drawn larger than the leaves' cards they replace, so that they reach into each other. */
const WIDER = 1.35;
/** A spray farther from every bough than this stays without a branch, metres. */
const REACH = 3.2;
/** Birch twigs hang far below their boughs: branches that long would look like wires. */
const REACH_BIRCH = 1.3;
/** Pieces of a branch. */
const BENDS = 3;

/** Points on trunk and boughs that a branch can start from: place, and how far the bough gives way there. */
export function boughPoints(src: THREE.BufferGeometry, most = 2600): Float32Array {
  const at = src.getAttribute('position');
  const step = Math.max(1, Math.ceil(at.count / most));
  const wind = src.getAttribute('_wind');
  const out = new Float32Array(Math.ceil(at.count / step) * 4);
  for (let i = 0, k = 0; i < at.count; i += step) (out[k++] = at.getX(i)), (out[k++] = at.getY(i)), (out[k++] = at.getZ(i)), (out[k++] = wind?.getX(i) ?? 0);
  return out;
}

/** A share of the cards, each hung on the nearest bough by a thin branch: a strip out of the same picture, blended like the twigs. */
export function sprays(src: THREE.BufferGeometry, share: number, boughs: Float32Array, reach = REACH): THREE.BufferGeometry {
  const kept = [...pieces(src)].filter(([card]) => ((Math.imul(card + 1, 2654435761) >>> 8) % 1000) / 1000 < share).map(([, t]) => t);
  const names = Object.keys(src.attributes);
  const lists = new Map<string, number[]>(names.map((n) => [n, []]));
  const index: number[] = [];
  const [at, uv] = [src.getAttribute('position'), src.getAttribute('uv')];
  let count = 0;
  const vertex = (i: number, change: { position?: number[]; uv?: number[]; _wind?: number[] } = {}): number => {
    for (const n of names) {
      const a = src.getAttribute(n);
      const own = change[n as 'position' | 'uv' | '_wind'];
      for (let k = 0; k < a.itemSize; k++) lists.get(n)!.push(own ? own[k]! : a.getComponent(i, k));
    }
    return count++;
  };
  const [base, tip, from, side] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const hung: number[] = [];
  for (const t of kept) {
    const corners = [...new Set(t)];
    const vs = corners.map((i) => uv.getY(i));
    const [low, high] = [Math.max(...vs), Math.min(...vs)]; // sprays grow from the lower edge of a tile: the larger v
    const mean = (to: THREE.Vector3, v: number): void => {
      const those = corners.filter((_, k) => Math.abs(vs[k]! - v) < 1e-3);
      to.set(0, 0, 0);
      for (const i of those) (to.x += at.getX(i)), (to.y += at.getY(i)), (to.z += at.getZ(i));
      to.divideScalar(those.length);
    };
    mean(base, low);
    mean(tip, high);
    const old = new Map(corners.map((i) => [i, vertex(i, { position: [base.x + (at.getX(i) - base.x) * WIDER, base.y + (at.getY(i) - base.y) * WIDER, base.z + (at.getZ(i) - base.z) * WIDER] })]));
    for (const i of t) index.push(old.get(i)!);
    // sprays that grow from one spot share a branch
    let shared = false;
    for (let k = 0; k < hung.length && !shared; k += 3) shared = Math.hypot(base.x - hung[k]!, base.y - hung[k + 1]!, base.z - hung[k + 2]!) < 0.4;
    if (shared) continue;
    hung.push(base.x, base.y, base.z);
    // the nearest place on a bough, rather behind and below the spray than beside it
    tip.sub(base).normalize();
    let [best, near] = [-1, Infinity];
    for (let k = 0; k < boughs.length; k += 4) {
      const [dx, dy, dz] = [base.x - boughs[k]!, base.y - boughs[k + 1]!, base.z - boughs[k + 2]!];
      const d = Math.hypot(dx, dy, dz);
      const cost = d * (1.6 - 0.6 * ((dx * tip.x + dy * tip.y + dz * tip.z) / (d + 1e-3))) + 0.4 * Math.max(0, -dy);
      if (cost < near) [near, best] = [cost, k];
    }
    from.set(boughs[best]!, boughs[best + 1]!, boughs[best + 2]!);
    // it moves with the bough at its foot and with the spray at its tip, and does not tremble
    const wind = src.getAttribute('_wind');
    const feet = corners.filter((_, k) => Math.abs(vs[k]! - low) < 1e-3);
    const sway = wind ? [boughs[best + 3]!, feet.reduce((sum, i) => sum + wind.getX(i), 0) / feet.length] as const : null;
    const long = from.distanceTo(base);
    if (long > reach || long < 0.12) continue;
    // the strip shows the foot of the spray: the stem below its first side twigs
    side.subVectors(base, from).cross(tip.set(from.z, 0.3, -from.x)).normalize().multiplyScalar(0.045 + long * 0.012);
    const mid = Math.floor(uv.getX(corners[0]!) * 2 + 1e-4) / 2 + 0.25;
    const foot = Math.ceil(low * 2 - 1e-2) / 2 - 0.004;
    // it rises steeply and arches over, a little to one side: nothing in a crown is straight
    const bend = long * 0.16;
    const aside = bend * (((Math.imul(t[0]! + 1, 2654435761) >>> 8) % 1000) / 500 - 1);
    for (let k = 0; k <= BENDS; k++) {
      const f = k / BENDS;
      const arch = 4 * f * (1 - f);
      const [x, y, z] = [from.x + (base.x - from.x) * f, from.y + (base.y - from.y) * f + arch * bend, from.z + (base.z - from.z) * f];
      const [ox, oz] = [(-(base.z - from.z) / long) * arch * aside, ((base.x - from.x) / long) * arch * aside];
      const w = sway && { _wind: [sway[0] + (sway[1] - sway[0]) * f, 0, 0] };
      const n = vertex(corners[0]!, { ...w, position: [x + ox - side.x, y - side.y, z + oz - side.z], uv: [mid - 0.014, foot - 0.04 * f] });
      vertex(corners[0]!, { ...w, position: [x + ox + side.x, y + side.y, z + oz + side.z], uv: [mid + 0.014, foot - 0.04 * f] });
      if (k) index.push(n - 2, n - 1, n + 1, n - 2, n + 1, n);
    }
  }
  const g = new THREE.BufferGeometry();
  for (const n of names) g.setAttribute(n, new THREE.Float32BufferAttribute(lists.get(n)!, src.getAttribute(n).itemSize));
  g.setIndex(index);
  return g;
}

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

/** The grainy picture still casts the shadows: averaged coverage would cast all or nothing. */
let cutTwigs: THREE.DataTexture | null = null;
const softTwigs = new Map<string, THREE.MeshLambertMaterial>();
/** Switch `plantVariety`: a picture of twigs for each habit, blended; one program for all of them. */
function softTwigMaterial(species: string, like: THREE.MeshLambertMaterial): THREE.MeshLambertMaterial {
  const habit = twigStyle(species);
  let m = softTwigs.get(habit);
  if (!m) {
    const flat = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1);
    flat.needsUpdate = true;
    m = twigsMaterial({ name: `twigs_${habit}`, map: softTwigTexture(TWIGS[habit], 31 + habit.length * 7), normalMap: flat, normalScale: like.normalScale, userData: { translucency: 0, shadowCut: 0.45, shadowMap: (cutTwigs ??= twigTexture()) } } as unknown as THREE.MeshStandardMaterial);
    softTwigs.set(habit, m);
  }
  return m;
}

/** A species without its leaves; evergreens come back as they are. */
export function bareSpecies(s: Species): Species {
  if (!DECIDUOUS.has(s.id)) return s;
  const soft = varied();
  return {
    id: s.id,
    variants: s.variants.map((v) => {
      const points = soft ? boughPoints(v.lods[0]!.find((p) => !p.material.userData.foliage)!.geometry) : null;
      const twig = (p: Part, level: number): Part =>
        points ? { geometry: sprays(p.geometry, SOFT_CARDS[level]!, points, s.id === 'birch' ? REACH_BIRCH : REACH), material: softTwigMaterial(s.id, p.material) } : { geometry: fewerCards(p.geometry, CARDS[level]!), material: twigMaterial(p.material) };
      return {
        ...v,
        // the boughs are what one sees now: each level borrows them from the one before it
        lods: v.lods.map((parts, level) => parts.map((p, k) => (p.material.userData.foliage ? twig(p, level) : level === 0 ? p : level === 1 ? { ...p, geometry: longestBoughs(v.lods[0]![k]!.geometry, BOUGHS) } : v.lods[1]![k]!))),
      };
    }),
  };
}
