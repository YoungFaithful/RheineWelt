// The shapes of fences, walls, guard rails, railings and gates, built in code. A panel starts at x = 0
// and runs to +x; the street lies on its +z side; heights are for a panel of `height` metres.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { geometryOf } from '../meshes';
import { painted, type RGB } from '../shapes';
import { SORTS } from './plan';

/** Paint in linear light; the shapes are white where the paint of the run shows. */
export const PAINT: Record<string, RGB> = {
  green: [0.03, 0.105, 0.05],
  dark: [0.035, 0.037, 0.04],
  zinc: [0.36, 0.37, 0.38],
  white: [0.66, 0.65, 0.61],
  brown: [0.085, 0.043, 0.022],
  wood: [0.235, 0.155, 0.09],
  sand: [0.55, 0.45, 0.31],
  grey: [0.4, 0.39, 0.37],
  /** Old stone that holds back a bank: damp, dark, a little green. */
  bank: [0.17, 0.158, 0.118],
  /** The blue-green of all ironwork at Schloss Benrath; the palace model paints its railings the same. */
  patina: [0.112, 0.323, 0.227],
};
/** Colour of a sort whose run names none. */
export const OWN: Record<string, RGB> = {
  brick: [0.25, 0.095, 0.062],
  render: PAINT.white!,
  concrete: [0.36, 0.355, 0.335],
  rubble: [0.13, 0.125, 0.105],
  stone: [0.38, 0.345, 0.28],
  pier: [0.25, 0.095, 0.062],
  stone_pier: [0.38, 0.345, 0.28],
  noise: [1, 1, 1],
  guard: [1, 1, 1],
  guard2: [1, 1, 1],
  hoop: [1, 1, 1],
  lift: [1, 1, 1],
  tube: PAINT.zinc!,
  rails2: PAINT.zinc!,
  rail: PAINT.dark!,
  weld: PAINT.green!,
  chain: PAINT.green!,
  palace: PAINT.patina!,
  pond: PAINT.patina!,
  gate_palace: PAINT.patina!,
};

const WHITE: RGB = [1, 1, 1];
const COPING: RGB = [1.25, 1.25, 1.25];
const ZINC: RGB = [0.42, 0.43, 0.44];
const RED: RGB = [0.5, 0.03, 0.02];
const PALE: RGB = [0.72, 0.72, 0.7];
const CONCRETE: RGB = [0.36, 0.355, 0.335];
const TIMBER: RGB = [0.2, 0.135, 0.085];
/** A colour of its own on a panel that is painted: what is left after the paint of the run is laid over it. */
export const under = (own: RGB, paint: RGB): RGB => [own[0] / paint[0], own[1] / paint[1], own[2] / paint[2]];

export class Build {
  readonly parts: THREE.BufferGeometry[] = [];

  add(g: THREE.BufferGeometry, colour: RGB): this {
    this.parts.push(painted(g, colour));
    return this;
  }

  /** Triangles from their corners, with flat faces. */
  flat(corners: number[], colour: RGB = WHITE): this {
    const g = geometryOf({ position: [corners, 3] });
    g.computeVertexNormals();
    return this.add(g, colour);
  }

  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, colour: RGB = WHITE): this {
    return this.add(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), colour);
  }

  /** Four-sided bar without ends, from one point to another. */
  bar(a: RGB, b: RGB, wide: number, deep: number, colour: RGB = WHITE): this {
    const [p, q] = [new THREE.Vector3(...a), new THREE.Vector3(...b)];
    const g = new THREE.CylinderGeometry(Math.SQRT1_2, Math.SQRT1_2, p.distanceTo(q), 4, 1, true, Math.PI / 4).toNonIndexed();
    g.computeVertexNormals();
    g.scale(wide, 1, deep);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), q.clone().sub(p).normalize()));
    return this.add(g.translate((p.x + q.x) / 2, (p.y + q.y) / 2, (p.z + q.z) / 2), colour);
  }

  /** Flat bent iron in the plane of the fence, seen from both sides: a strip along points [x, y]. */
  strip(points: readonly (readonly [number, number])[], wide: number, z = 0, thick = 0.012): this {
    const p: number[] = [];
    for (let i = 0; i + 1 < points.length; i++) {
      const [[x0, y0], [x1, y1]] = [points[i]!, points[i + 1]!];
      const long = Math.hypot(x1 - x0, y1 - y0) || 1;
      const [nx, ny] = [(-(y1 - y0) / long) * (wide / 2), ((x1 - x0) / long) * (wide / 2)];
      const c = [[x0 - nx, y0 - ny], [x1 - nx, y1 - ny], [x1 + nx, y1 + ny], [x0 + nx, y0 + ny]] as const;
      for (const k of [0, 1, 2, 0, 2, 3]) p.push(...c[k]!, z + thick / 2);
      for (const k of [0, 2, 1, 0, 3, 2]) p.push(...c[k]!, z - thick / 2);
    }
    return this.flat(p);
  }

  ring(x: number, y: number, r: number, wide = 0.016, n = 5): this {
    return this.strip(Array.from({ length: n + 1 }, (_, i) => [x + r * Math.sin((i / n) * 2 * Math.PI), y + r * Math.cos((i / n) * 2 * Math.PI)] as const), wide);
  }

  ball(x: number, y: number, r: number): this {
    return this.add(new THREE.OctahedronGeometry(r).translate(x, y, 0), WHITE);
  }

  done(): THREE.BufferGeometry {
    return mergeGeometries(this.parts);
  }
}

export interface PanelShape {
  /** Height the shape is drawn for; panels are stretched from it. */
  height: number;
  solid: THREE.BufferGeometry | null;
  /** Wire mesh: one sheet with a see-through picture. */
  wire?: { geometry: THREE.BufferGeometry; picture: 'chain' | 'weld' };
  /** Which wall texture lies on it. */
  texture?: 'brick' | 'render' | 'concrete';
  /** Far away: bands [from, to] as shares of the height, over the whole length; walls are one full band. A third entry is a colour of its own: solid, not a rail. */
  far: [number, number, RGB?][];
  /** Upright strips as well, for fences that would vanish. */
  farBars?: { n: number; wide: number; y0: number; y1: number };
  /** Colour of the far bands where the run has none of its own. */
  farColour?: RGB;
}

const sheet = (length: number, y0: number, y1: number): THREE.BufferGeometry => {
  const g = new THREE.PlaneGeometry(length, y1 - y0).translate(length / 2, (y0 + y1) / 2, 0).toNonIndexed();
  g.setAttribute('color', new THREE.Float32BufferAttribute(new Array(g.getAttribute('position').count * 3).fill(1), 3));
  return g;
};

function wall(length: number, half: number, coping: number): THREE.BufferGeometry {
  // unit height: the shaft is stretched, the coping with it
  return new Build().box(0, length, 0, 1 - coping, -half, half).box(0, length, 1 - coping, 1, -half - 0.03, half + 0.03, COPING).done();
}

/**
 * The ironwork between `foot` and `top` from x = 0 to `long`, after the photos: upright frames under a ring,
 * stepped bars between them.
 */
function palaceIron(b: Build, long: number, n: number, foot: number, top: number): void {
  const step = long / n;
  const mid = (foot + top) / 2;
  for (const y of [foot, top]) b.bar([0, y, 0], [long, y, 0], 0.03, 0.03);
  for (let i = 0; i < n; i++) {
    const x = (i + 0.5) * step;
    const w = step * 0.24;
    const r = 0.05;
    const [lo, hi] = [foot + 2 * r + 0.01, top - 2 * r - 0.01];
    for (const s of [-1, 1]) b.bar([x + s * w, lo, 0], [x + s * w, hi, 0], 0.016, 0.016);
    b.strip([[x - w, lo], [x + w, lo]], 0.016).strip([[x - w, hi], [x + w, hi]], 0.016);
    b.ring(x, foot + r + 0.005, r).ring(x, top - r - 0.005, r);
    // the stepped bar stands in the gap to the next frame, half of it belongs to each side of the joint
    const e = Math.min((i + 1) * step, long - 0.045);
    b.strip([[e - 0.035, foot], [e - 0.035, mid], [e + 0.035, mid], [e + 0.035, top]], 0.018);
  }
}

/** A row of small iron lilies on the top rail. */
function lilies(b: Build, x0: number, x1: number, n: number, y: number, high: number): void {
  for (let i = 0; i < n; i++) {
    const x = x0 + ((i + 0.5) / n) * (x1 - x0);
    const p: number[] = [];
    // three flat leaves, each seen from both sides
    for (const [lean, up, half] of [[0, 1, 0.022], [-0.075, 0.62, 0.02], [0.075, 0.62, 0.02]] as const) {
      const [l, r, t] = [[x - half, y + high * 0.12], [x + half, y + high * 0.12], [x + lean, y + high * up]] as const;
      p.push(...l, 0.004, ...r, 0.004, ...t, 0.004, ...r, -0.004, ...l, -0.004, ...t, -0.004);
    }
    b.flat(p);
  }
}

export function panelShape(sort: string): PanelShape {
  const { length: L, half } = SORTS[sort]!;
  const b = new Build();
  switch (sort) {
    case 'brick':
    case 'render':
    case 'stone':
    case 'concrete':
      return { height: 1, solid: wall(L, half, 0.07), texture: sort === 'stone' ? 'concrete' : sort, far: [[0, 1]] };
    case 'pier':
    case 'stone_pier': {
      // shaft on a foot, and a cap in two steps with a flat top; blocks of stone show a joint every 34 cm
      const stone = sort === 'stone_pier';
      const n = stone ? 7 : 1;
      b.box(-0.03, L + 0.03, 0, 0.2, -half - 0.03, half + 0.03, stone ? WHITE : COPING);
      for (let i = 0; i < n; i++) {
        const [y0, y1] = [0.2 + (0.72 * i) / n, 0.2 + (0.72 * (i + 1)) / n];
        const tone = stone ? 0.9 + 0.22 * ((i * 0.618) % 1) : 1;
        b.box(0, L, y0, stone ? y1 - 0.005 : y1, -half, half, [tone, tone, tone]);
        if (stone) b.box(0.01, L - 0.01, y1 - 0.005, y1, -half + 0.01, half - 0.01, [0.4, 0.4, 0.4]);
      }
      b.box(-0.04, L + 0.04, 0.92, 0.95, -half - 0.04, half + 0.04, COPING).box(-0.08, L + 0.08, 0.95, 0.985, -half - 0.08, half + 0.08, COPING).box(-0.03, L + 0.03, 0.985, 1, -half - 0.03, half + 0.03, COPING);
      return { height: 1, solid: b.done(), texture: stone ? 'concrete' : 'brick', far: [[0, 1]] };
    }
    case 'rubble': {
      // rough blocks in uneven courses, some mossy, and flat stones on top; the joints are the dark core
      b.box(0, L, 0, 0.99, -half + 0.03, half - 0.03, [0.3, 0.3, 0.28]);
      const roll = (n: number): number => (Math.sin(n * 127.1) * 43758.5453) % 1;
      const [rows, joint] = [5, 0.012];
      for (let r = 0; r < rows; r++) {
        let x = 0;
        for (let i = 0; x < L; i++) {
          const v = Math.abs(roll(r * 17 + i * 3 + 1));
          const end = Math.min(L, x + 0.32 + 0.4 * v);
          const to = L - end < 0.2 ? L : end;
          const [t, out] = [0.62 + 0.6 * Math.abs(roll(r * 5 + i * 11 + 2)), 0.035 * Math.abs(roll(r * 7 + i * 13 + 3))];
          const green = r < 3 ? 1.12 : 1;
          b.box(x + joint, to - joint, r / (rows + 0.6) + 0.006, (r + 1) / (rows + 0.6), -half - out, half + out, [t, t * green, t * 0.94]);
          x = to;
        }
      }
      for (let i = 0; i < 3; i++) b.box((L * i) / 3 + 0.006, (L * (i + 1)) / 3 - 0.006, rows / (rows + 0.6) + 0.004, 1, -half - 0.05, half + 0.05, [1.3 + 0.12 * i, 1.3 + 0.12 * i, 1.25 + 0.1 * i]);
      return { height: 1, solid: b.done(), texture: 'concrete', far: [[0, 1]] };
    }
    case 'noise': {
      b.box(0, 0.18, 0, 3.3, -0.14, 0.14, ZINC).box(L - 0.02, L, 0, 3.3, -0.14, 0.14, ZINC).box(0.18, L, 0, 0.8, -0.08, 0.08, CONCRETE);
      for (let i = 0; i < 8; i++) b.box(0.18, L, 0.8 + i * 0.31, 0.8 + i * 0.31 + 0.285, -0.06, i % 2 ? 0.05 : 0.07, i % 2 ? TIMBER : [TIMBER[0] * 1.15, TIMBER[1] * 1.15, TIMBER[2] * 1.15]);
      return { height: 3.3, solid: b.done(), far: [[0, 1]], farColour: TIMBER };
    }
    case 'jaeger': {
      // crossed half-round laths, nailed on two rails
      const step = 0.2;
      for (let x = -0.8 + step / 2; x < L; x += step) {
        for (const [z, lean] of [[0.02, 1], [0.045, -1]] as const) {
          const [x0, x1] = lean > 0 ? [x, x + 0.8] : [x + 0.8, x];
          const cut = (t: number): RGB => [x0 + (x1 - x0) * t, 0.08 + 0.92 * t, z];
          const edge = (v: number): number => (v - x0) / (x1 - x0);
          const [t0, t1] = [Math.max(0, Math.min(edge(0), edge(L))), Math.min(1, Math.max(edge(0), edge(L)))];
          if (t1 - t0 > 0.05) b.bar(cut(t0), cut(t1), 0.042, 0.022);
        }
      }
      for (const y of [0.3, 0.78]) b.bar([0, y, -0.015], [L, y, -0.015], 0.05, 0.04);
      for (const x of [0, L]) b.box(x - 0.045, x + 0.045, 0, 1.02, -0.11, -0.03);
      return { height: 1, solid: b.done(), far: [[0.27, 0.36], [0.55, 0.62], [0.76, 0.86]] };
    }
    case 'picket': {
      const n = 13;
      for (let i = 0; i < n; i++) {
        const x = ((i + 0.5) / n) * L;
        b.box(x - 0.045, x + 0.045, 0.08, 1 - (i % 2) * 0.03, 0.02, 0.042);
      }
      for (const y of [0.28, 0.76]) b.box(0, L, y - 0.035, y + 0.035, -0.02, 0.02);
      for (const x of [0, L]) b.box(x - 0.045, x + 0.045, 0, 0.95, -0.11, -0.02);
      return { height: 1, solid: b.done(), far: [[0.12, 0.42], [0.55, 0.9]] };
    }
    case 'board':
      b.box(0, L, 0.05, 1, 0, 0.04).box(-0.045, 0.045, 0, 1, -0.045, 0.045);
      return { height: 1, solid: b.done(), far: [[0.05, 1]] };
    case 'crest':
      for (const y of [0.05, 0.75]) b.bar([0, y, 0], [L, y, 0], 0.03, 0.03);
      return { height: 1, solid: b.done(), far: [[0.03, 0.12], [0.7, 0.8]], farBars: { n: 5, wide: 0.05, y0: 0, y1: 1 } };
    case 'rail': {
      const n = 15;
      for (let i = 0; i < n; i++) b.bar([((i + 0.5) / n) * L, 0.1, 0], [((i + 0.5) / n) * L, 0.94, 0], 0.016, 0.016);
      for (const y of [0.12, 0.96]) b.bar([0, y, 0], [L, y, 0], 0.035, 0.035);
      for (const x of [0, L]) b.box(x - 0.03, x + 0.03, 0, 1.03, -0.03, 0.03);
      return { height: 1, solid: b.done(), far: [[0.09, 0.15], [0.93, 0.99]] };
    }
    case 'palace': {
      // drawn from 0.25 m below the ground: low stone wall, iron fence, lilies; 2 m above the ground
      const own = under(OWN.stone!, OWN.palace!);
      const cap = under([OWN.stone![0] * 1.15, OWN.stone![1] * 1.15, OWN.stone![2] * 1.15], OWN.palace!);
      b.box(0, L, 0, 0.52, -0.13, 0.13, own).box(0, L, 0.52, 0.6, -0.16, 0.16, cap);
      palaceIron(b, L, 4, 0.68, 2.0);
      lilies(b, 0, L, 8, 2.0, 0.25);
      for (const x of [0, L]) b.bar([x, 0.6, 0], [x, 2.03, 0], 0.045, 0.045);
      return { height: 2.25, solid: b.done(), far: [[0, 0.267, OWN.stone!], [0.29, 0.31], [0.875, 0.95]], farBars: { n: 5, wide: 0.07, y0: 0.3, y1: 0.89 } };
    }
    case 'pond':
      for (const y of [0.46, 0.84]) b.bar([0, y, 0], [L, y, 0], 0.022, 0.022);
      for (const x of [0, L]) {
        b.bar([x, 0, 0], [x, 0.95, 0], 0.04, 0.04).box(x - 0.045, x + 0.045, 0, 0.05, -0.045, 0.045).ball(x, 0.965, 0.045);
        for (const s of [-1, 1]) b.strip([[x, 0.3], [x + s * 0.07, 0.22], [x + s * 0.08, 0.09], [x + s * 0.045, 0.05]], 0.022);
      }
      return { height: 1, solid: b.done(), far: [[0.44, 0.48], [0.82, 0.86]], farBars: { n: 1, wide: 0.06, y0: 0, y1: 1 } };
    case 'low_rail':
      b.bar([0, 0.42, 0], [L, 0.42, 0], 0.05, 0.05);
      for (const x of [0, L]) b.bar([x, 0, 0], [x, 0.42, 0], 0.05, 0.05);
      return { height: 0.45, solid: b.done(), far: [[0.86, 1]] };
    case 'tube':
      for (const [y, d] of [[0.97, 0.05], [0.66, 0.032], [0.35, 0.032]] as const) b.bar([0, y, 0], [L, y, 0], d, d);
      for (const x of [0, L]) b.bar([x, 0, 0], [x, 0.97, 0], 0.05, 0.05);
      return { height: 1, solid: b.done(), far: [[0.63, 0.69], [0.94, 1]] };
    case 'rails2':
      for (const [y, d] of [[0.97, 0.05], [0.52, 0.04]] as const) b.bar([0, y, 0], [L, y, 0], d, d);
      for (const x of [0, L]) b.bar([x, 0, 0], [x, 0.97, 0], 0.05, 0.05);
      return { height: 1, solid: b.done(), far: [[0.49, 0.55], [0.94, 1]] };
    case 'weld':
    case 'chain':
      for (const x of [0, L]) b.bar([x, 0, -0.03], [x, 1.03, -0.03], 0.05, 0.05);
      if (sort === 'chain') b.bar([0, 1, 0], [L, 1, 0], 0.012, 0.012);
      return { height: 1, solid: b.done(), wire: { geometry: sheet(L, 0.03, 1), picture: sort }, far: [[0.95, 1]] };
    case 'guard':
    case 'guard2': {
      // the band has the outline of a flat W, its hollow towards the road
      const outline: [number, number][] = [[0.44, 0.09], [0.48, 0.15], [0.54, 0.15], [0.58, 0.085], [0.62, 0.085], [0.66, 0.15], [0.72, 0.15], [0.76, 0.09]];
      const p: number[] = [];
      for (const side of sort === 'guard2' ? [1, -1] : [1]) for (let i = 0; i + 1 < outline.length; i++) {
        const [[y0, z0], [y1, z1]] = [outline[i]!, outline[i + 1]!];
        const front = [0, y0, z0, L, y0, z0, L, y1, z1, 0, y0, z0, L, y1, z1, 0, y1, z1];
        const back = [0, y0, z0, L, y1, z1, L, y0, z0, 0, y0, z0, 0, y1, z1, L, y1, z1].map((v, k) => (k % 3 === 2 ? v - 0.004 : v));
        // turned about the middle of the panel for the other side
        const turn = (v: number, k: number): number => (side > 0 || k % 3 === 1 ? v : k % 3 === 0 ? L - v : -v - 0.12);
        p.push(...front.map(turn), ...back.map(turn));
      }
      b.flat(p, ZINC);
      for (const x of [0, L]) b.box(x - 0.03, x + 0.03, 0, 0.7, sort === 'guard2' ? -0.2 : -0.07, 0.08, ZINC);
      return { height: 0.76, solid: b.done(), far: [[0.58, 1]], farColour: ZINC };
    }
    default:
      throw new Error(`no shape for ${sort}`);
  }
}

/** Single objects, drawn for a width of 1 m (x from −0.5 to 0.5) unless noted. */
export function pieceShape(kind: string): { geometry: THREE.BufferGeometry; stretch: 'width' | 'none' } {
  const b = new Build();
  const leaf = (hinge: number, size: number): void => {
    // stands open, a little more than square, into the garden (−z)
    const end = hinge + Math.sign(hinge) * size * 0.15;
    const at = (t: number, y: number): RGB => [hinge + (end - hinge) * t, y, -size * t];
    for (const y of [0.12, 0.92]) b.bar(at(0, y), at(1, y), 0.03, 0.03);
    const n = Math.round(size * 8);
    for (let i = 0; i <= n; i++) b.bar(at(i / n, 0.12), at(i / n, 0.92), 0.018, 0.018);
  };
  if (kind === 'gate' || kind === 'gate_wide') {
    for (const x of [-0.5, 0.5]) b.box(x - 0.04, x + 0.04, 0, 1.08, -0.04, 0.04);
    if (kind === 'gate') leaf(-0.5, 0.9);
    else for (const x of [-0.5, 0.5]) leaf(x, 0.45);
    return { geometry: b.done(), stretch: 'width' };
  }
  if (kind === 'gate_palace') {
    // drawn for a height of 1: posts with a ball, two leaves standing open into the garden, a crown of scrolls on each
    for (const x of [-0.5, 0.5]) b.box(x - 0.012, x + 0.012, 0, 1.02, -0.03, 0.03).ball(x, 1.04, 0.022);
    const iron = new Build();
    palaceIron(iron, 1.1, 3, 0.14, 1.72);
    lilies(iron, 0, 1.1, 5, 1.72, 0.2);
    for (const x of [0, 1.1]) iron.bar([x, 0.08, 0], [x, 1.8, 0], 0.035, 0.035);
    for (const s of [-1, 1]) iron.strip([[0.55 + s * 0.5, 1.74], [0.55 + s * 0.42, 1.95], [0.55 + s * 0.26, 1.92], [0.55 + s * 0.3, 2.06], [0.55 + s * 0.1, 2.12], [0.55, 2.3]], 0.03);
    const one = iron.done().scale(1, 0.5, 1);
    for (const s of [-1, 1]) b.parts.push(one.clone().rotateY(Math.PI / 2 - s * 0.05).translate(s * 0.5, 0, 0));
    return { geometry: b.done(), stretch: 'width' };
  }
  if (kind === 'hoop') {
    for (const x of [-0.5, 0.5]) for (let i = 0; i < 4; i++) b.bar([x, i * 0.25, 0], [x, (i + 1) * 0.25, 0], 0.05, 0.05, i % 2 ? RED : PALE);
    for (const y of [0.55, 0.98]) for (let i = 0; i < 4; i++) b.bar([-0.5 + i * 0.25, y, 0], [-0.25 + i * 0.25, y, 0], 0.05, 0.05, i % 2 ? RED : PALE);
    return { geometry: b.done(), stretch: 'width' };
  }
  // lift gate: housing and the raised arm, 3 m
  b.box(-0.16, 0.16, 0, 1.05, -0.16, 0.16, PALE);
  const lean = Math.cos((80 * Math.PI) / 180);
  for (let i = 0; i < 6; i++) b.bar([i * 0.5 * lean, 0.95 + i * 0.49, 0.2], [(i + 1) * 0.5 * lean, 0.95 + (i + 1) * 0.49, 0.2], 0.08, 0.05, i % 2 ? RED : PALE);
  return { geometry: b.done(), stretch: 'none' };
}

/** See-through picture of wire mesh, made in code. One picture = `size` metres. */
export function wirePicture(kind: 'chain' | 'weld'): { data: Uint8Array; width: number; height: number; size: [number, number] } {
  const n = 128;
  const data = new Uint8Array(n * n * 4).fill(255);
  // chain-link: 5 cm diamonds, 4 across; welded mesh: uprights every 5 cm, double cross wires every 20 cm
  const size: [number, number] = [0.2, 0.2];
  const near = (v: number, period: number): number => Math.abs(v - Math.round(v / period) * period);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const [x, y] = [((i + 0.5) / n) * 0.2, ((j + 0.5) / n) * 0.2];
      const px = 0.2 / n;
      let d: number;
      let wire: number;
      if (kind === 'chain') {
        d = Math.min(near(x + y, 0.05), near(x - y, 0.05)) * Math.SQRT1_2;
        wire = 0.0019;
      } else {
        d = Math.min(near(x, 0.05), Math.abs(y - 0.1) - 0.003);
        wire = 0.0032;
      }
      data[(j * n + i) * 4 + 3] = Math.round(255 * Math.min(1, Math.max(0, (wire - d) / px + 0.5)));
    }
  }
  return { data, width: n, height: n, size };
}
