// Wheels of the cars made in code: tyre with a rounded shoulder and a tread, rim with a turned lip and a deep well, arms
// with bevelled edges, a vented brake disc with its calliper. The axle lies along x, the origin is the hub.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { isOn } from '../core/switches';
import { CarMetal, whitePoints } from './paint';
import { even, type P2 } from './shell';
import { MAT, Sketch, type V3 } from './sketch';

export interface Alloy {
  r: number;
  rim: number;
  width: number;
  spokes: number;
  arm: number;
  /** Two thin arms each. */
  pairs?: boolean;
  mat?: THREE.Material;
  calliper?: THREE.Material;
  /** How far the arms fall back towards the hub, metres; racing wheels are deep. */
  dish?: number;
  /** One nut in the middle instead of five bolts. */
  nut?: THREE.Material;
  /** Profile of the tyre: `slick` has none. */
  tread?: 'road' | 'slick';
  /** For the many cars of the traffic: the same wheel with a quarter of the triangles. */
  plain?: boolean;
  side: number;
}

export const SILVER = new CarMetal({ color: 0xc4c8cb, roughness: 0.24, metalness: 0.88 });
const TREAD = new THREE.MeshStandardMaterial({ color: 0x0b0b0c, roughness: 1 });
const WALL = new THREE.MeshStandardMaterial({ color: 0x1b1b1d, roughness: 0.72 });
const WELL = new THREE.MeshStandardMaterial({ color: 0x3d4043, roughness: 0.5, metalness: 0.6, side: THREE.DoubleSide });
const DISC = new CarMetal({ color: 0x9a9da0, roughness: 0.28, metalness: 0.9 });
const IRON = new THREE.MeshStandardMaterial({ color: 0x5e6165, roughness: 0.5, metalness: 0.5 });
const HOLE = new THREE.MeshStandardMaterial({ color: 0x101113, roughness: 1 });

/** Turned shape: points [radius, x outwards]. */
type Turn = (m: THREE.Material, outline: readonly P2[], sides?: number) => void;
const turning = (s: Sketch, side: number, plain = false): Turn => (m, outline, sides = 40) => void s.add(m, new THREE.LatheGeometry(outline.map(([r, x]) => new THREE.Vector2(r, x)), plain ? Math.round(sides * 0.5) : sides).rotateZ(-Math.PI / 2), undefined, [0, side > 0 ? 0 : Math.PI, 0]);

export function tyreOf(s: Sketch, o: { r: number; rim: number; width: number; tread?: 'road' | 'slick'; plain?: boolean; side: number }): void {
  const [h, { r, rim }] = [o.width / 2, o];
  const lathe = turning(s, o.side, o.plain);
  const wall = r - rim;
  const shoulder = r - 0.007;
  // the wall bulges and has two fine rings pressed into it
  for (const x of [-1, 1]) {
    const line: P2[] = o.plain ? [[rim - 0.004, h * 0.84], [rim + wall * 0.32, h], [rim + wall * 0.72, h * 0.985], [shoulder, h * 0.85]] : [[rim - 0.004, h * 0.84], [rim + 0.006, h * 0.93], [rim + wall * 0.3, h * 0.995], [rim + wall * 0.34, h * 1.008], [rim + wall * 0.38, h], [rim + wall * 0.62, h * 0.995], [rim + wall * 0.66, h * 1.002], [rim + wall * 0.7, h * 0.985], [shoulder - 0.008, h * 0.92], [shoulder, h * 0.85]];
    const mirrored = line.map(([q, y]): P2 => [q, y * x]);
    lathe(WALL, x > 0 ? mirrored.reverse() : mirrored);
  }
  if (o.tread === 'slick') {
    lathe(WALL, [[shoulder, -h * 0.85], [r, -h * 0.7], [r, h * 0.7], [shoulder, h * 0.85]]);
    return;
  }
  if (o.plain) {
    lathe(MAT.rubber, [[shoulder, -h * 0.85], [r, -h * 0.72], [r, h * 0.72], [shoulder, h * 0.85]]);
    return;
  }
  // five ribs with four grooves; the shoulder ribs are cut across
  const ribs = [-0.85, -0.5, -0.43, -0.16, -0.09, 0.09, 0.16, 0.43, 0.5, 0.85];
  for (let i = 0; i < ribs.length; i += 2) lathe(MAT.rubber, [[r - 0.007, h * ribs[i]!], [i === 0 ? r - 0.001 : r, h * (ribs[i]! + (i === 0 ? 0.12 : 0.005))], [i === 8 ? r - 0.001 : r, h * (ribs[i + 1]! - (i === 8 ? 0.12 : 0.005))], [r - 0.007, h * ribs[i + 1]!]]);
  lathe(TREAD, [[r - 0.007, -h * 0.5], [r - 0.007, h * 0.5]]);
  const cuts = 44;
  for (let i = 0; i < cuts; i++) {
    const a = (i / cuts) * Math.PI * 2;
    for (const x of [-1, 1]) s.add(TREAD, new THREE.PlaneGeometry(h * 0.2, 0.005).rotateX(-Math.PI / 2).rotateY(x * 0.18).translate(x * h * 0.615, r + 0.0006, 0).rotateX(a + (x > 0 ? 0.07 : 0)));
  }
}

/** One arm along +y, its face to +x: a ridge with bevelled flanks, wider at both ends, falling back towards the hub. */
function arm(from: number, to: number, wide: number, face: number, dish: number, deep: number, steps = 7): THREE.BufferGeometry {
  const rings = even(0, 1, steps).map((t) => {
    const y = from + (to - from) * t;
    const w = wide * 0.5 * (0.86 + 0.42 * (1 - t) ** 3 + 0.3 * t ** 6);
    const x = face - dish * (1 - t) ** 1.7;
    return ([[-0.8, -deep], [-1, -0.013], [-0.8, -0.004], [-0.5, 0], [0.5, 0], [0.8, -0.004], [1, -0.013], [0.8, -deep]] as const).map(([z, d]) => new THREE.Vector3(x + d, y, z * w));
  });
  const at: number[] = [];
  const n: number[] = [];
  const [u, v, f] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (let q = 0; q + 1 < rings[0]!.length; q++) {
    // smooth along the arm, sharp from facet to facet: the bevels catch the light
    const across = rings.map((ring, k) => {
      u.subVectors(rings[Math.min(k + 1, rings.length - 1)]![q]!, rings[Math.max(k - 1, 0)]![q]!);
      v.subVectors(ring[q + 1]!, ring[q]!);
      return f.crossVectors(u, v).normalize().clone();
    });
    for (let k = 0; k + 1 < rings.length; k++) {
      const c = [[k, q], [k + 1, q], [k + 1, q + 1], [k, q + 1]] as const;
      for (const i of [0, 1, 2, 0, 2, 3]) {
        const [a, b] = c[i]!;
        rings[a]![b]!.toArray(at, at.length);
        across[a]!.toArray(n, n.length);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
  return g;
}

export function deepWheel(o: Alloy): THREE.Group {
  const s = new Sketch();
  const mat = o.mat ?? SILVER;
  const lathe = turning(s, o.side, o.plain);
  const turn: V3 = [0, o.side > 0 ? 0 : Math.PI, 0];
  const [h, { rim }] = [o.width / 2, o];
  tyreOf(s, o);
  const [face, dish] = [h * 0.78, o.dish ?? 0.03];
  // rolled edge, step, and the turned lip the arms run into
  lathe(mat, [[rim * 0.9, h * 0.3], [rim * 0.925, h * 0.62], [rim * 0.935, h * 0.76], [rim * 0.965, h * 0.8], [rim * 0.972, h * 0.885], [rim * 0.99, h * 0.925], [rim + 0.005, h * 0.915], [rim + 0.007, h * 0.85]], 48);
  lathe(WELL, [[rim * 0.86, -h * 0.85], [rim * 0.88, h * 0.1], [rim * 0.9, h * 0.32]], 32);
  const ends = o.pairs ? [-0.62, 0.62] : [0];
  for (let i = 0; i < o.spokes; i++) {
    const t = (i / o.spokes) * Math.PI * 2;
    for (const d of ends) s.add(mat, arm(0.028, rim * 0.95, o.arm, face, dish, 0.042, o.plain ? 3 : 7).rotateX(t + (d * o.arm * 2.4) / rim), undefined, turn);
  }
  const hub = face - dish;
  lathe(mat, [[0.07, hub - 0.05], [0.069, hub - 0.008], [0.062, hub + 0.001], [0.036, hub + 0.003], [0.033, hub - 0.004]], 32);
  if (o.nut) {
    lathe(mat, [[0.036, hub], [0.034, hub + 0.03]], 24);
    s.drum(o.nut, 0.03, 0.036, [o.side * (hub + 0.022), 0, 0], 6).drum(o.nut, 0.017, 0.05, [o.side * (hub + 0.024), 0, 0], 16);
  } else {
    lathe(IRON, [[0.033, hub - 0.004], [0.03, hub + 0.003], [0.02, hub + 0.0055], [0.001, hub + 0.006]], 24);
    if (!o.plain) for (let i = 0; i < 5; i++) {
      const [y, z] = [Math.cos(((i + 0.5) / 5) * Math.PI * 2) * 0.05, Math.sin(((i + 0.5) / 5) * Math.PI * 2) * 0.05];
      s.drum(HOLE, 0.0105, 0.003, [o.side * (hub + 0.0005), y, z], 12).drum(IRON, 0.0068, 0.006, [o.side * (hub + 0.001), y, z], 6);
    }
  }
  // the disc: two plates with an air gap, a ring of holes, its bell; the calliper grips it from behind
  const [d, x] = [rim * 0.79, h * 0.18];
  lathe(DISC, [[d, x - 0.004], [d, x], [rim * 0.44, x]], 40);
  lathe(HOLE, [[d - 0.002, x - 0.018], [d - 0.002, x - 0.004]], 32);
  lathe(DISC, [[rim * 0.44, x - 0.022], [d, x - 0.022], [d, x - 0.018]], 32);
  lathe(IRON, [[rim * 0.44, x], [rim * 0.42, x + 0.03], [rim * 0.38, x + 0.038], [0.001, x + 0.04]], 28);
  if (!o.plain) for (let i = 0; i < 24; i++) {
    const [a, q] = [(i / 24) * Math.PI * 2, rim * (0.52 + 0.09 * (i % 3))];
    s.add(HOLE, new THREE.CircleGeometry(0.0038, 6).rotateY((o.side * Math.PI) / 2).translate(o.side * (x + 0.0006), Math.cos(a) * q, Math.sin(a) * q));
  }
  const grip = o.calliper ?? IRON;
  for (const [a, long] of o.plain ? [[0, 0.42]] as const : [[-0.24, 0.13], [0, 0.17], [0.24, 0.13]] as const) {
    const g = new THREE.BoxGeometry(0.062, rim * 0.27, rim * long * 1.75);
    s.add(grip, g.translate(o.side * (x + 0.004), rim * 0.69, 0).rotateX(Math.PI / 2 + a));
  }
  return s.build('wheel');
}

/** A turned steel wheel with a hub cap: a painted middle, a bright bead and a ring of slots. */
export function deepCap(o: { r: number; rim: number; width: number; plate: THREE.Material; ring: THREE.Material; bright: THREE.Material; holes: number; side: number }): THREE.Group {
  const s = new Sketch();
  tyreOf(s, o);
  const [h, { rim }] = [o.width / 2, o];
  const lathe = turning(s, o.side);
  lathe(o.ring, [[rim * 0.8, h * 0.6], [rim * 0.9, h * 0.58], [rim * 0.95, h * 0.66], [rim * 0.965, h * 0.84], [rim * 0.99, h * 0.9], [rim + 0.005, h * 0.89], [rim + 0.006, h * 0.84]], 44);
  lathe(o.plate, [[rim * 0.8, h * 0.6], [rim * 0.77, h * 0.72], [rim * 0.7, h * 0.79], [rim * 0.45, h * 0.88], [rim * 0.24, h * 0.92]], 40);
  lathe(o.bright, [[rim * 0.715, h * 0.77], [rim * 0.7, h * 0.812], [rim * 0.67, h * 0.808], [rim * 0.66, h * 0.79]], 40);
  lathe(o.bright, [[rim * 0.25, h * 0.9], [rim * 0.24, h * 0.96], [rim * 0.18, h * 1.0], [0.001, h * 1.02]], 28);
  for (let i = 0; i < o.holes; i++) {
    const a = ((i + 0.5) / o.holes) * Math.PI * 2;
    s.add(HOLE, new THREE.CircleGeometry(1, 10).scale(rim * 0.09, rim * 0.035, 1).rotateY((o.side * Math.PI) / 2).translate(o.side * h * 0.605, rim * 0.86, 0).rotateX(a));
  }
  lathe(WELL, [[rim * 0.98, -h * 0.85], [rim * 0.9, h * 0.5]], 28);
  return s.build('wheel');
}

/** Looks of the wheels of the files, [arms, width of an arm, pairs]. */
const LOOKS = [[5, 0.075, false], [6, 0.056, false], [7, 0.044, false], [5, 0.036, true], [8, 0.036, false], [10, 0.028, false]] as const;

/** The file's material without its picture, which was drawn for the old shape. */
const bare = new WeakMap<THREE.Material, THREE.Material>();
function plainOf(was: THREE.MeshStandardMaterial, color: number): THREE.Material {
  let m = bare.get(was) as THREE.MeshStandardMaterial | undefined;
  if (!m) {
    bare.set(was, (m = was.clone()));
    m.setValues({ map: null, normalMap: null, roughnessMap: null, metalnessMap: null, aoMap: null });
    m.color.set(color);
  }
  return m;
}

/**
 * The wheels of a model from a file made anew at its own size, in the file's three materials (tyre, rim, dark), so that nothing
 * is drawn more often than before. `plain`: a car of the traffic.
 */
export function wheelsOfFile(scene: THREE.Object3D, look: number, plain: boolean): void {
  scene.updateMatrixWorld(true);
  const [spokes, wide, pairs] = LOOKS[look % LOOKS.length]!;
  for (const name of ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr']) {
    const wheel = scene.getObjectByName(name);
    const old = new Map<string, THREE.Mesh>();
    wheel?.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && !Array.isArray(m.material)) old.set(m.material.name, m);
    });
    const [tyre, rim, dark] = ['tyre', 'rim', 'rim_dark'].map((n) => old.get(n));
    if (!wheel || !tyre || !rim || !dark) continue;
    const home = wheel.matrixWorld.clone().invert();
    const size = (m: THREE.Mesh): THREE.Box3 => new THREE.Box3().setFromBufferAttribute(m.geometry.getAttribute('position') as THREE.BufferAttribute).applyMatrix4(home.clone().multiply(m.matrixWorld));
    const [t, q] = [size(tyre), size(rim)];
    const r = (t.max.y - t.min.y) / 2;
    const made = deepWheel({ r, rim: Math.min(r * 0.74, Math.max(r * 0.62, (q.max.y - q.min.y) / 2)), width: t.max.x - t.min.x, spokes, arm: wide, pairs, plain, side: name.endsWith('l') ? -1 : 1 });
    const middle = (t.max.x + t.min.x) / 2;
    const parts = new Map<THREE.Mesh, THREE.BufferGeometry[]>([[tyre, []], [rim, []], [dark, []]]);
    for (const m of made.children as THREE.Mesh[]) {
      const mat = m.material as THREE.Material;
      const to = mat === MAT.rubber || mat === WALL || mat === TREAD ? tyre : mat === SILVER || mat === DISC ? rim : dark;
      parts.get(to)!.push(m.geometry);
    }
    for (const [mesh, list] of parts) {
      const g = mergeGeometries(list.map((l) => (l.deleteAttribute('color'), l)))!.translate(middle, 0, 0);
      g.applyMatrix4(home.clone().multiply(mesh.matrixWorld).invert());
      const n = g.getAttribute('position').count;
      // the same attributes as the file had, for cars drawn together must agree in them
      for (const key of ['uv', 'uv1']) if (mesh.geometry.getAttribute(key)) g.setAttribute(key, new THREE.BufferAttribute(new Float32Array(n * 2), 2));
      if (mesh.geometry.getAttribute('color')) whitePoints(g);
      mesh.geometry = g;
      mesh.material = plainOf(mesh.material as THREE.MeshStandardMaterial, mesh === tyre ? 0x1a1a1c : mesh === rim ? 0xc4c8cb : 0x3a3d40);
    }
  }
}

/** For the loader: near models of cars and vans get these wheels, each file always the same ones; the player's estate and the fine shapes in full detail. */
export function renewWheels(path: string, file: GLTF): GLTF {
  const name = /^vehicles\/((?:car|van)_\w+)\.(?:near|fine)\.glb/.exec(path)?.[1];
  if (!name || !isOn('carRims')) return file;
  const seed = [...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
  wheelsOfFile(file.scene, name === 'car_player' ? 0 : seed, name !== 'car_player' && !path.includes('.fine.'));
  return file;
}
