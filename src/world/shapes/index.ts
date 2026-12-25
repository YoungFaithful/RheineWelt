// Street furniture built in code: what a prop id looks like until a model file is named for it
// in public/models/manifest.json. Sizes are the usual ones of the real objects, in metres.
// Every shape faces −z and is one mesh with vertex colours, so a cell of lamps is one draw call.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface ShapeLevel {
  parts: { geometry: THREE.BufferGeometry; material: THREE.Material | THREE.Material[]; matrix?: THREE.Matrix4 }[];
  /** Shown up to this distance from the camera, metres. */
  to: number;
  /** Whether it throws a sun shadow. */
  shadow: boolean;
}

/** Detail levels, nearest first. */
export type Shape = ShapeLevel[];

export type RGB = [number, number, number];

/** A part of a shape in one colour, ready to be merged with others. */
export function painted(g: THREE.BufferGeometry, colour: RGB): THREE.BufferGeometry {
  const p = g.index ? g.toNonIndexed() : g;
  p.deleteAttribute('uv');
  const n = p.getAttribute('position').count;
  return p.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: n }, () => colour).flat(), 3));
}

// matt surface colours in linear light
const IRON: RGB = [0.035, 0.05, 0.04];
const STEEL: RGB = [0.3, 0.31, 0.32];
const DARK: RGB = [0.06, 0.065, 0.07];
const WOOD: RGB = [0.26, 0.15, 0.07];
const GLASS: RGB = [0.62, 0.66, 0.66];
const CONCRETE: RGB = [0.4, 0.39, 0.36];
const WHITE: RGB = [0.7, 0.7, 0.68];
const YELLOW: RGB = [0.75, 0.45, 0.01];
const GREEN: RGB = [0.04, 0.13, 0.06];
const RED: RGB = [0.45, 0.03, 0.02];

class Kit {
  private parts: THREE.BufferGeometry[] = [];

  add(g: THREE.BufferGeometry, colour: RGB, x = 0, y = 0, z = 0): this {
    this.parts.push(painted(g, colour).translate(x, y, z));
    return this;
  }

  /** Upright (tapered) tube standing at height y. */
  tube(r0: number, r1: number, h: number, colour: RGB, x = 0, y = 0, z = 0, sides = 8): this {
    return this.add(new THREE.CylinderGeometry(r1, r0, h, sides), colour, x, y + h / 2, z);
  }

  /** Box standing at height y. */
  box(w: number, h: number, d: number, colour: RGB, x = 0, y = 0, z = 0, tiltX = 0): this {
    const g = new THREE.BoxGeometry(w, h, d);
    if (tiltX) g.rotateX(tiltX);
    return this.add(g, colour, x, y + h / 2, z);
  }

  /** Bent pipe through points. */
  pipe(points: RGB[], r: number, colour: RGB, segments = 10, sides = 6): this {
    return this.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), false, 'catmullrom', 0.1), segments, r, sides), colour);
  }

  done(): THREE.BufferGeometry {
    return mergeGeometries(this.parts);
  }
}

let shared: THREE.MeshStandardMaterial | null = null;
const material = (): THREE.MeshStandardMaterial => (shared ??= new THREE.MeshStandardMaterial({ name: 'furniture', vertexColors: true, roughness: 0.62, metalness: 0, side: THREE.DoubleSide }));

const levels = (near: Kit, to: number, far?: Kit, farTo = 0): Shape => {
  const level = (k: Kit, end: number, shadow: boolean): ShapeLevel => ({ parts: [{ geometry: k.done(), material: material() }], to: end, shadow });
  return far ? [level(near, to, true), level(far, farTo, false)] : [level(near, to, true)];
};

/** Six-sided glass lantern with a hipped roof, its lower edge at height y. */
const lantern = (k: Kit, x: number, y: number, z: number): Kit =>
  k
    .tube(0.05, 0.1, 0.08, IRON, x, y - 0.08, z)
    .tube(0.1, 0.17, 0.34, GLASS, x, y, z, 6)
    .tube(0.2, 0.2, 0.03, IRON, x, y + 0.34, z, 6)
    .tube(0.19, 0.05, 0.15, IRON, x, y + 0.37, z, 6)
    .tube(0.03, 0.01, 0.1, IRON, x, y + 0.52, z, 5);

/** Düsseldorf gas lamp post: footed cast-iron column, slim shaft, small ladder rest. */
const gasPost = (h: number): Kit =>
  new Kit()
    .tube(0.15, 0.13, 0.12, IRON)
    .tube(0.1, 0.085, 0.75, IRON, 0, 0.12)
    .tube(0.1, 0.1, 0.05, IRON, 0, 0.87)
    .tube(0.055, 0.036, h - 0.92, IRON, 0, 0.92)
    .tube(0.012, 0.012, 0.42, IRON, 0, 0, 0, 4);

const makers: Record<string, () => Shape> = {
  'lamp-gas': () => {
    const k = gasPost(3.45).box(0.5, 0.025, 0.025, IRON, 0, 3.0);
    return levels(lantern(k, 0, 3.55, 0), 60, new Kit().tube(0.06, 0.04, 3.5, IRON, 0, 0, 0, 4).tube(0.12, 0.19, 0.5, GLASS, 0, 3.5, 0, 4), 260);
  },
  // the bent mast carries the lantern on an arm towards the road
  'lamp-gas-bent': () => {
    const arm: RGB[] = [[0, 3.6, 0], [0, 4.05, -0.05], [0, 4.4, -0.4], [0, 4.4, -0.85], [0, 4.22, -1.0]];
    const k = gasPost(3.62).pipe(arm, 0.03, IRON).tube(0.21, 0.05, 0.16, IRON, 0, 4.0, -1.0, 10).tube(0.13, 0.17, 0.16, GLASS, 0, 3.86, -1.0, 10);
    return levels(k, 60, new Kit().tube(0.06, 0.04, 3.7, IRON, 0, 0, 0, 4).pipe(arm, 0.035, IRON, 4, 3).tube(0.13, 0.17, 0.26, GLASS, 0, 3.86, -1.0, 5), 260);
  },
  'lamp-gas-twin': () => {
    const k = gasPost(3.62);
    for (const s of [-1, 1]) k.pipe([[0, 3.6, 0], [s * 0.2, 4.1, 0], [s * 0.6, 4.35, 0], [s * 0.85, 4.2, 0]], 0.03, IRON).tube(0.21, 0.05, 0.16, IRON, s * 0.85, 4.0, 0, 10).tube(0.13, 0.17, 0.16, GLASS, s * 0.85, 3.86, 0, 10);
    return levels(k, 220);
  },
  'lamp-modern': () => {
    const k = new Kit().tube(0.085, 0.045, 5.6, STEEL).box(0.06, 0.05, 0.5, STEEL, 0, 5.55, -0.25).box(0.26, 0.08, 0.62, STEEL, 0, 5.56, -0.7).box(0.2, 0.015, 0.46, GLASS, 0, 5.545, -0.72).box(0.1, 0.32, 0.09, DARK, 0, 0.6, 0.03);
    return levels(k, 60, new Kit().tube(0.07, 0.05, 5.6, STEEL, 0, 0, 0, 4).box(0.26, 0.09, 0.95, STEEL, 0, 5.55, -0.5), 260);
  },
  bench: () => {
    const k = new Kit();
    for (const x of [-0.72, 0.72]) k.box(0.05, 0.43, 0.42, IRON, x, 0, 0).box(0.05, 0.46, 0.045, IRON, x, 0.42, 0.24, 0.2);
    for (let i = 0; i < 4; i++) k.box(1.8, 0.035, 0.095, WOOD, 0, 0.43, -0.17 + i * 0.112);
    for (let i = 0; i < 3; i++) k.box(1.8, 0.09, 0.03, WOOD, 0, 0.53 + i * 0.12, 0.225 + i * 0.026, 0.2);
    return levels(k, 50, new Kit().box(1.8, 0.04, 0.44, WOOD, 0, 0.43, 0).box(1.8, 0.34, 0.03, WOOD, 0, 0.52, 0.25, 0.2).box(1.5, 0.43, 0.05, IRON), 150);
  },
  bin: () => levels(new Kit().tube(0.03, 0.03, 1.0, DARK, 0, 0, 0.2, 6).tube(0.19, 0.21, 0.55, GREEN, 0, 0.32, 0, 12).tube(0.225, 0.225, 0.04, DARK, 0, 0.86, 0, 12), 110),
  bollard: () => levels(new Kit().tube(0.055, 0.055, 0.88, DARK, 0, 0, 0, 8).add(new THREE.SphereGeometry(0.056, 8, 4), DARK, 0, 0.88).tube(0.058, 0.058, 0.07, WHITE, 0, 0.7, 0, 8), 110),
  // one hoop; a stand for n bicycles is n / 2 of them side by side, 0.9 m apart
  'bicycle-stand': () => levels(new Kit().pipe([[0, 0, -0.38], [0, 0.62, -0.38], [0, 0.8, -0.24], [0, 0.8, 0.24], [0, 0.62, 0.38], [0, 0, 0.38]], 0.024, STEEL, 18), 90),
  shelter: () => {
    const k = new Kit().box(3.8, 0.08, 1.6, DARK, 0, 2.42, 0).box(3.6, 0.42, 0.34, WOOD, 0, 0.04, 0.5);
    for (const x of [-1.8, 1.8]) for (const z of [-0.6, 0.72]) k.box(0.07, 2.42, 0.07, DARK, x, 0, z);
    for (const x of [-0.6, 0.6]) k.box(0.05, 2.42, 0.05, DARK, x, 0, 0.72);
    for (const x of [-1.2, 0, 1.2]) k.box(1.12, 1.9, 0.015, GLASS, x, 0.35, 0.72);
    for (const x of [-1.8, 1.8]) k.box(0.015, 1.9, 1.2, GLASS, x, 0.35, 0.06);
    return levels(k, 300);
  },
  'post-box': () => levels(new Kit().box(0.09, 1.0, 0.09, DARK, 0, 0, 0.05).box(0.42, 0.62, 0.34, YELLOW, 0, 0.85).box(0.3, 0.025, 0.01, DARK, 0, 1.32, -0.175), 130),
  'advertising-column': () => levels(new Kit().tube(0.68, 0.68, 0.35, CONCRETE, 0, 0, 0, 20).tube(0.62, 0.62, 2.35, WHITE, 0, 0.35, 0, 20).tube(0.76, 0.7, 0.12, GREEN, 0, 2.7, 0, 20).tube(0.68, 0.08, 0.4, GREEN, 0, 2.82, 0, 20), 300),
  'info-board': () => levels(new Kit().box(0.07, 2.0, 0.07, WOOD, -0.6).box(0.07, 2.0, 0.07, WOOD, 0.6).box(1.13, 0.85, 0.05, WHITE, 0, 0.95).box(1.4, 0.05, 0.3, WOOD, 0, 2.0), 130),
  'picnic-table': () => {
    const k = new Kit().box(1.8, 0.05, 0.75, WOOD, 0, 0.7);
    for (const z of [-0.68, 0.68]) k.box(1.8, 0.05, 0.28, WOOD, 0, 0.42, z);
    for (const x of [-0.65, 0.65]) k.box(0.09, 0.7, 0.09, WOOD, x, 0, -0.2).box(0.09, 0.7, 0.09, WOOD, x, 0, 0.2).box(0.07, 0.09, 1.55, WOOD, x, 0.33);
    return levels(k, 130);
  },
  'traffic-signal': () => {
    const k = new Kit().tube(0.06, 0.055, 3.4, STEEL).box(0.3, 0.9, 0.2, DARK, 0, 2.35, -0.15);
    for (const [i, c] of ([[0.12, 0.35, 0.1], YELLOW, RED] as RGB[]).entries()) k.add(new THREE.CylinderGeometry(0.1, 0.1, 0.02, 12).rotateX(Math.PI / 2), i === 2 ? c : (c.map((v) => v * 0.35) as RGB), 0, 2.51 + i * 0.29, -0.26);
    return levels(k, 220);
  },
  'bus-stop': () => levels(new Kit().tube(0.03, 0.03, 2.7, STEEL).add(new THREE.CylinderGeometry(0.21, 0.21, 0.03, 16).rotateX(Math.PI / 2), YELLOW, 0, 2.62, -0.04).add(new THREE.CylinderGeometry(0.17, 0.17, 0.034, 16).rotateX(Math.PI / 2), GREEN, 0, 2.62, -0.04).box(0.42, 0.55, 0.03, WHITE, 0, 1.2, -0.04), 160),
  boulder: () => {
    const g = new THREE.IcosahedronGeometry(0.5, 1);
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const k = 0.85 + 0.2 * Math.sin(p.getX(i) * 7 + 1) * Math.cos(p.getZ(i) * 6) + 0.08 * Math.sin(p.getY(i) * 9);
      p.setXYZ(i, p.getX(i) * k * 1.15, p.getY(i) * k * 0.8, p.getZ(i) * k);
    }
    g.computeVertexNormals();
    return levels(new Kit().add(g, CONCRETE, 0, 0.25), 150);
  },
  'recycling-container': () => levels(new Kit().box(1.5, 1.35, 1.15, GREEN, 0, 0.08).tube(0.62, 0.35, 0.35, GREEN, 0, 1.43, 0, 12).box(0.03, 0.25, 0.25, DARK, 0.76, 1.05), 200),
  'street-cabinet': () => levels(new Kit().box(0.8, 1.15, 0.35, [0.36, 0.38, 0.34], 0, 0).box(0.84, 0.04, 0.39, [0.32, 0.34, 0.3], 0, 1.15), 130),
};

const made = new Map<string, Shape>();

/** The shape built in code for an id, or null when there is none. */
export function codedShape(id: string): Shape | null {
  let s = made.get(id);
  const make = makers[id];
  if (!s && make) made.set(id, (s = make()));
  return s ?? null;
}

/** Shown for a model id that has neither a file nor a shape: a plain post, easy to spot. */
export function unknownShape(): Shape {
  return levels(new Kit().tube(0.12, 0.12, 1, STEEL), 250);
}
