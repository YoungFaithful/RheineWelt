// Fences built as one builds them (switch `realFences`): panels in real metres, posts of their own at every joint,
// corner and end, wire mesh from single rods near the eye. Everything in code; the drawing is in layer.ts.
// A panel starts at x = 0 and runs to +x, the street on its +z side; white shows the paint of the run.
import * as THREE from 'three';
import type { RGB } from '../shapes';
import { SORTS } from './plan';
import { Build, OWN, PAINT, under } from './shapes';

export type Surface = 'plain' | 'metal' | 'brick' | 'render' | 'concrete';
export interface FenceShape {
  /** What runs from joint to joint; null where only wires do. */
  panel: THREE.BufferGeometry;
  post: THREE.BufferGeometry | null;
  /** The rods of wire mesh, drawn near the eye instead of the see-through picture. */
  rods?: THREE.BufferGeometry;
  /** Simple shapes for the shadow: in the nearest band, in the middle one. */
  shade: readonly [THREE.BufferGeometry, THREE.BufferGeometry];
  surface: Surface;
  /** Most a post leans, radians: timber works in the ground, steel in concrete does not. */
  lean: number;
}

/** Heights are built in steps; what is left is stretched. */
export const STEP = 0.2;
export const heightStep = (h: number): number => Math.max(0.4, Math.round(h / STEP) * STEP);

/** Same place, same number, 0 to 1. */
export function seed(x: number, z: number, salt = 0): number {
  const h = Math.sin(Math.round(x * 10) * 12.9898 + Math.round(z * 10) * 78.233 + salt * 37.719) * 43758.5453;
  return h - Math.floor(h);
}

const W: RGB = [1, 1, 1];
const STONE: RGB = [0.34, 0.335, 0.32];
const STEEL: RGB = [0.3, 0.31, 0.32];
const tone = (k: number): RGB => [k, k, k];

/** Green and dark towards the ground, where rain splashes up; on every corner below `y1`. */
function mossy(g: THREE.BufferGeometry, y1 = 0.22, much = 1): THREE.BufferGeometry {
  const [p, c] = [g.getAttribute('position'), g.getAttribute('color')];
  for (let i = 0; i < p.count; i++) {
    const k = much * Math.max(0, Math.min(1, 1 - p.getY(i) / y1));
    if (k > 0) c.setXYZ(i, c.getX(i) * (1 - 0.42 * k), c.getY(i) * (1 - 0.27 * k), c.getZ(i) * (1 - 0.5 * k));
  }
  return g;
}

/** Round bar with smooth sides, open ends. */
function round(b: Build, a: RGB, c: RGB, r: number, sides = 8, colour: RGB = W): Build {
  const [p, q] = [new THREE.Vector3(...a), new THREE.Vector3(...c)];
  const g = new THREE.CylinderGeometry(r, r, p.distanceTo(q), sides, 1, true);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), q.clone().sub(p).normalize()));
  return b.add(g.translate((p.x + q.x) / 2, (p.y + q.y) / 2, (p.z + q.z) / 2), colour);
}

/** Four-sided roof on a post. */
function hat(b: Build, half: number, y: number, high: number, colour: RGB = W): Build {
  const [h, t] = [half, y + high];
  const c = [[-h, y, h], [h, y, h], [h, y, -h], [-h, y, -h]] as const;
  return b.flat(c.flatMap((p, i) => [...p, ...c[(i + 1) % 4]!, 0, t, 0]), colour);
}

/** Collar of concrete a post stands in; its top is just above the ground. */
const foot = (b: Build, r = 0.11): Build => b.add(new THREE.CylinderGeometry(r, r * 1.1, 0.16, 8).translate(0, -0.05, 0), STONE);

/** An upright pale: front, back, sides and a top that is cut to a point or to a slant. */
function pale(b: Build, x: number, half: number, y0: number, y1: number, tip: number, z0: number, z1: number, colour: RGB): void {
  const out = [[x - half, y0], [x + half, y0], [x + half, y1 - tip], [x, y1], [x - half, y1 - tip]] as const;
  const p: number[] = [];
  for (const [i, j, k] of [[0, 1, 2], [0, 2, 4], [2, 3, 4]] as const) {
    p.push(...out[i]!, z1, ...out[j]!, z1, ...out[k]!, z1);
    p.push(...out[i]!, z0, ...out[k]!, z0, ...out[j]!, z0);
  }
  for (let i = 1; i < 5; i++) {
    const [q, r] = [out[i]!, out[(i + 1) % 5]!];
    p.push(...q, z1, ...q, z0, ...r, z0, ...q, z1, ...r, z0, ...r, z1);
  }
  b.flat(p, colour);
}

const cache = new Map<string, FenceShape | null>();
/** The shape of a sort at a height in steps; null = drawn by shapes.ts as before. */
export function fenceShape(sort: string, h: number): FenceShape | null {
  const key = `${sort} ${h.toFixed(1)}`;
  let s = cache.get(key);
  if (s === undefined) cache.set(key, (s = make(sort, h)));
  return s;
}

function timberPost(h: number): THREE.BufferGeometry {
  const b = new Build().box(-0.045, 0.045, -0.35, h, -0.045, 0.045, tone(0.86));
  return mossy(hat(b, 0.052, h, 0.035, tone(0.7)).box(-0.052, 0.052, h - 0.008, h, -0.052, 0.052, tone(0.7)).done(), 0.3);
}

function make(sort: string, h: number): FenceShape | null {
  const L = SORTS[sort]!.length;
  const b = new Build();
  switch (sort) {
    case 'weld': {
      // double-rod mesh panel: uprights every 5 cm between pairs of cross rods every 20 cm, clamped to box posts
      const [y0, y1] = [0.05, h];
      const cross: number[] = [];
      for (let y = 0.1; y < h - 0.02; y += 0.2) cross.push(y);
      const rods = new Build();
      const n = Math.round(L / 0.05);
      for (let i = 0; i < n; i++) rods.bar([(i + 0.5) * 0.05, y0, 0], [(i + 0.5) * 0.05, y1 + 0.025, 0], 0.006, 0.006);
      for (const y of cross) for (const z of [-0.007, 0.007]) rods.bar([0, y, z], [L, y, z], 0.008, 0.008);
      for (const y of [cross[0]!, y1]) for (const z of [-0.008, 0.008]) b.bar([0, y, z], [L, y, z], 0.01, 0.01);
      const shade = (step: number): THREE.BufferGeometry => {
        const s = new Build();
        for (let x = step / 2; x < L; x += step) s.bar([x, y0, 0], [x, y1, 0], 0.006, 0.006);
        for (const y of step < 0.2 ? [...cross, y1] : [cross[0]!, y1]) s.bar([0, y, 0], [L, y, 0], 0.012, 0.012);
        return s.done();
      };
      const post = foot(new Build().box(-0.02, 0.02, -0.1, h + 0.05, -0.07, -0.01)).box(-0.023, 0.023, h + 0.05, h + 0.062, -0.073, -0.007, tone(0.6));
      for (let y = 0.2; y < h; y += Math.max(0.4, (h - 0.3) / Math.round((h - 0.3) / 0.6 || 1))) post.box(-0.032, 0.032, y - 0.02, y + 0.02, -0.012, 0.016, tone(0.75));
      return { panel: b.done(), post: mossy(post.done(), 0.1, 0.6), rods: rods.done(), shade: [shade(0.1), shade(0.25)], surface: 'metal', lean: 0.004 };
    }
    case 'chain': {
      // diamonds of 5 cm woven between tension wires, round steel posts with a cap
      const rods = new Build();
      const weave = (out: Build, step: number, thick: number): void => {
        for (const lean of [1, -1]) {
          for (let c = lean > 0 ? step * Math.ceil((0.04 - L) / step) : step; c < h + (lean > 0 ? 0 : L); c += step) {
            // y = c + lean·x, cut to the panel
            const [xa, xb] = [lean > 0 ? 0.04 - c : c - h, lean > 0 ? h - c : c - 0.04];
            const [x0, x1] = [Math.max(0, xa), Math.min(L, xb)];
            if (x1 - x0 > 0.02) out.bar([x0, c + lean * x0, 0.002 * lean], [x1, c + lean * x1, 0.002 * lean], thick, thick);
          }
        }
      };
      weave(rods, 0.05, 0.0032);
      for (const y of [0.05, h / 2, h]) b.bar([0, y, -0.004], [L, y, -0.004], 0.006, 0.006);
      const shade = (step: number): THREE.BufferGeometry => {
        const s = new Build();
        weave(s, step, 0.003);
        for (const y of [0.05, h]) s.bar([0, y, 0], [L, y, 0], 0.01, 0.01);
        return s.done();
      };
      const post = foot(round(new Build(), [0, -0.1, -0.03], [0, h + 0.06, -0.03], 0.024));
      post.add(new THREE.SphereGeometry(0.03, 8, 3, 0, 2 * Math.PI, 0, Math.PI / 2).translate(0, h + 0.055, -0.03), tone(0.7));
      for (const y of [0.05, h / 2, h]) post.box(-0.03, 0.03, y - 0.012, y + 0.012, -0.06, 0.002, tone(0.75));
      return { panel: b.done(), post: mossy(post.done(), 0.1, 0.6), rods: rods.done(), shade: [shade(0.15), shade(0.5)], surface: 'metal', lean: 0.02 };
    }
    case 'picket': {
      const n = 13;
      for (let i = 0; i < n; i++) pale(b, ((i + 0.5) / n) * L, 0.042, 0.06, h - seed(i, 3) * 0.012, 0.045, 0.02, 0.041, tone(0.84 + 0.26 * seed(i, 1)));
      for (const y of [0.24, h - 0.22]) b.box(0, L, y - 0.035, y + 0.035, -0.018, 0.02, tone(0.88));
      return timber(b, h - 0.03);
    }
    case 'board': {
      // boards side by side under a cover strip, every other one set back
      const n = 17;
      for (let i = 0; i < n; i++) {
        const [x, z] = [((i + 0.5) / n) * L, i % 2 ? 0.012 : 0.026];
        b.box(x - 0.062, x + 0.062, 0.05, h - 0.03, z, z + 0.02, tone(0.8 + 0.32 * seed(i, 2)));
      }
      for (const y of [0.25, h - 0.25]) b.box(0, L, y - 0.04, y + 0.04, -0.028, 0.012, tone(0.85));
      b.box(0, L, h - 0.03, h - 0.005, -0.045, 0.07, tone(0.95));
      return timber(b, h);
    }
    case 'jaeger': {
      // crossed half-round laths, nailed on two rails
      const lap = (h - 0.08) * 0.75;
      const step = 0.2;
      for (let i = Math.floor(-lap / step); i * step < L; i++) {
        for (const [z, lean] of [[0.028, 1], [0.05, -1]] as const) {
          const x = (i + 0.5) * step;
          const [x0, x1] = lean > 0 ? [x, x + lap] : [x + lap, x];
          const at = (v: number): number => (v - x0) / (x1 - x0);
          const [t0, t1] = [Math.max(0, Math.min(at(0), at(L))), Math.min(1, Math.max(at(0), at(L)))];
          const cut = (t: number): RGB => [x0 + (x1 - x0) * t, 0.07 + (h - 0.07) * t, z];
          if (t1 - t0 > 0.06) b.bar(cut(t0), cut(t1), 0.046, 0.024, tone(0.82 + 0.3 * seed(i, lean + 5)));
        }
      }
      for (const y of [0.26, h - 0.22]) b.bar([0, y, -0.004], [L, y, -0.004], 0.06, 0.045, tone(0.86));
      return timber(b, h);
    }
    case 'crest':
    case 'rail': {
      // wrought-iron bars through two flat rails; high ones end in points, low ones under a hand rail
      const low = sort === 'crest' ? 0.04 : 0.1;
      const pointed = h > 1.1 || sort === 'crest';
      const top = pointed ? h - 0.12 : h - 0.02;
      const n = Math.round(L / 0.125);
      for (let i = 0; i < n; i++) {
        const x = ((i + 0.5) / n) * L;
        round(b, [x, low, 0], [x, pointed ? h - 0.05 : top, 0], 0.008, 5);
        if (pointed) b.add(new THREE.ConeGeometry(0.017, 0.07, 4, 1, true).translate(x, h - 0.015, 0), W);
      }
      b.box(0, L, low - 0.006, low + 0.006, -0.02, 0.02);
      if (pointed) b.box(0, L, top - 0.006, top + 0.006, -0.02, 0.02);
      else round(b, [0, top, 0], [L, top, 0], 0.022, 8);
      const post = new Build().box(-0.025, 0.025, sort === 'crest' ? 0 : -0.1, h + 0.02, -0.025, 0.025).box(-0.032, 0.032, h + 0.02, h + 0.032, -0.032, 0.032);
      post.add(new THREE.SphereGeometry(0.034, 8, 6).translate(0, h + 0.06, 0), W);
      if (sort === 'rail') foot(post, 0.09);
      const shade = (every: number): THREE.BufferGeometry => {
        const s = new Build();
        for (let i = 0; i < n; i += every) s.bar([((i + 0.5) / n) * L, low, 0], [((i + 0.5) / n) * L, top, 0], 0.012, 0.012);
        for (const y of [low, top]) s.bar([0, y, 0], [L, y, 0], 0.035, 0.03);
        return s.done();
      };
      return { panel: b.done(), post: mossy(post.done(), 0.12, 0.7), shade: [shade(1), shade(2)], surface: 'metal', lean: 0.006 };
    }
    case 'tube': {
      for (const [y, r] of [[h - 0.03, 0.024], [h * 0.66, 0.016], [h * 0.34, 0.016]] as const) round(b, [0, y, 0], [L, y, 0], r);
      const post = round(new Build(), [0, -0.05, 0], [0, h - 0.03, 0], 0.024).add(new THREE.SphereGeometry(0.0245, 8, 6).translate(0, h - 0.03, 0), W);
      const panel = b.done();
      return { panel, post: mossy(foot(post).done(), 0.1, 0.6), shade: [panel, panel], surface: 'metal', lean: 0.006 };
    }
    case 'rails2': {
      for (const [y, r] of [[h - 0.03, 0.024], [h * 0.52, 0.02]] as const) round(b, [0, y, 0], [L, y, 0], r);
      const post = round(new Build(), [0, -0.05, 0], [0, h - 0.03, 0], 0.024).add(new THREE.SphereGeometry(0.0245, 8, 6).translate(0, h - 0.03, 0), W);
      const panel = b.done();
      return { panel, post: mossy(foot(post).done(), 0.1, 0.6), shade: [panel, panel], surface: 'metal', lean: 0.004 };
    }
    case 'low_rail': {
      round(b, [0, h - 0.03, 0], [L, h - 0.03, 0], 0.024);
      const post = round(new Build(), [0, -0.05, 0], [0, h - 0.03, 0], 0.024).add(new THREE.SphereGeometry(0.0245, 8, 6).translate(0, h - 0.03, 0), W);
      const panel = b.done();
      return { panel, post: mossy(foot(post, 0.09).done(), 0.1, 0.6), shade: [panel, panel], surface: 'metal', lean: 0.01 };
    }
  }
  return null;
}

function timber(b: Build, post: number): FenceShape {
  const panel = mossy(b.done(), 0.5, 0.8);
  return { panel, post: timberPost(post), shade: [panel, panel], surface: 'plain', lean: 0.03 };
}

/** What a garden gate is made of follows its paint: painted steel, or pales like the fence beside it. */
export function gateShape(paint: string | undefined, width: number, h: number): THREE.BufferGeometry {
  const b = new Build();
  const wood = paint === 'wood' || paint === 'brown' || paint === 'white';
  const two = width > 1.6;
  const half = width / 2;
  for (const x of [-half, half]) {
    const p = wood ? timberPost(h + 0.06) : foot(new Build().box(-0.035, 0.035, -0.1, h + 0.06, -0.035, 0.035)).box(-0.04, 0.04, h + 0.06, h + 0.075, -0.04, 0.04, tone(0.6)).done();
    b.parts.push(p.clone().translate(x, 0, 0));
  }
  const size = (two ? half : width) - 0.06;
  const leaf = new Build();
  // drawn along x from the hinge
  if (wood) {
    const n = Math.max(3, Math.round(size / 0.15));
    for (let i = 0; i < n; i++) pale(leaf, 0.05 + ((i + 0.5) / n) * (size - 0.08), 0.042, 0.08, h - 0.01, 0.045, 0.02, 0.041, tone(0.84 + 0.26 * seed(i, 9)));
    for (const y of [0.25, h - 0.22]) leaf.box(0.03, size, y - 0.035, y + 0.035, -0.018, 0.02, tone(0.88));
    leaf.bar([0.06, 0.25, 0], [size - 0.05, h - 0.22, 0], 0.06, 0.03, tone(0.85));
  } else {
    for (const y of [0.1, h - 0.02]) leaf.bar([0.03, y, 0], [size, y, 0], 0.035, 0.035);
    for (const x of [0.045, size - 0.015]) leaf.bar([x, 0.085, 0], [x, h - 0.005, 0], 0.035, 0.035);
    const n = Math.round(size / 0.12);
    for (let i = 1; i < n; i++) round(leaf, [0.03 + (i / n) * (size - 0.03), 0.1, 0], [0.03 + (i / n) * (size - 0.03), h - 0.02, 0], 0.008, 5);
  }
  for (const y of [0.22, h - 0.2]) round(leaf, [0.015, y - 0.04, 0], [0.015, y + 0.04, 0], 0.013, 6, STEEL).box(0.01, wood ? 0.3 : 0.06, y - 0.015, y + 0.015, 0.041, 0.047, STEEL);
  leaf.box(size - 0.075, size - 0.015, h - 0.36, h - 0.18, -0.025, 0.05, STEEL).bar([size - 0.15, h - 0.24, 0.07], [size - 0.03, h - 0.24, 0.07], 0.016, 0.016, STEEL);
  const one = leaf.done();
  // stands open into the garden (−z), a little more than square
  for (const s of two ? [-1, 1] : [-1]) {
    const g = one.clone();
    if (s > 0) g.rotateY(Math.PI);
    b.parts.push(g.translate(-s * 0, 0, 0).rotateY(s < 0 ? 1.45 : -1.45).translate(s * (half - 0.04), 0, 0));
  }
  return b.done();
}

/** Own colour of a sort of this file that runs without paint. */
export const paintOf = (sort: string, colour: string | null): RGB => (colour && PAINT[colour]) || OWN[sort] || PAINT.wood!;
export { under };
