// What stands on a pitch, made here from plain shapes: the ring of stones, a log to sit on, the tent, a folding chair, a crate,
// the hanging grill with its sausages. Metres, y up; the front of each looks towards −z. No marks of any maker.
import * as THREE from 'three';
import { MAT, Sketch, type V3 } from '../../../vehicles/sketch';

const std = (color: number, roughness = 0.95, more: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color, roughness, ...more });
const M = {
  stone: std(0x6f6a62),
  stoneDark: std(0x47433e),
  ash: std(0x2b2826),
  char: std(0x15110e),
  bark: std(0x33281f, 1),
  cut: std(0x9a7a50),
  sheet: std(0x23282c),
  inside: std(0x1a1917, 1, { side: THREE.DoubleSide }),
  zip: std(0xd9d5c6, 0.7),
  rope: std(0xc8c2a8),
  canvas: std(0x27406b, 0.9, { side: THREE.DoubleSide }),
  crate: std(0x8c2f22, 0.6),
  bottle: std(0x3a2008, 0.15),
  cap: std(0xc9b24a, 0.4, { metalness: 0.5 }),
  grate: std(0x3b3d40, 0.5, { metalness: 0.7 }),
};
/** Main cloth and second cloth; every new pitch takes the next pair. */
export const CLOTHS: readonly (readonly [number, number])[] = [[0x2f7d6a, 0xd9c27a], [0xb8471f, 0xcfcabb], [0x35568f, 0xb9c3c9]];

const rng = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

export function fireRing(): THREE.Group {
  const r = rng(77);
  const s = new Sketch();
  s.add(M.ash, new THREE.CylinderGeometry(0.5, 0.56, 0.05, 18), [0, 0.015, 0]);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const d = 0.56 + r() * 0.05;
    s.ball(i % 3 ? M.stone : M.stoneDark, [0.14 + r() * 0.04, 0.1 + r() * 0.04, 0.11 + r() * 0.03], [Math.cos(a) * d, 0.06, Math.sin(a) * d], [0, -a + 1.57 + r() * 0.5, r() * 0.4], 14);
  }
  // logs leaning on each other
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.3;
    s.tube(M.char, [Math.cos(a) * 0.4, 0.05, Math.sin(a) * 0.4], [Math.cos(a + 2.7) * 0.07, 0.36 + r() * 0.06, Math.sin(a + 2.7) * 0.07], 0.045, 7, 0.036);
  }
  s.tube(M.char, [-0.34, 0.07, 0.12], [0.3, 0.07, -0.16], 0.05, 7);
  return s.build('camp fire ring');
}

export function log(): THREE.Group {
  const s = new Sketch().tube(M.bark, [0, 0.15, -0.8], [0, 0.15, 0.8], 0.16, 14, 0.145);
  for (const d of [-1, 1]) s.add(M.cut, new THREE.CylinderGeometry(0.135, 0.135, 0.012, 14).rotateX(Math.PI / 2), [0, 0.15, d * 0.803]);
  s.tube(M.bark, [0.07, 0.24, 0.3], [0.2, 0.4, 0.38], 0.026, 6);
  return s.build('camp log');
}

/** Half width on the ground, height: a dome over two crossed poles, for two friends who like each other. */
export const TENT = { half: 1.2, high: 1.32 };

/** A point of the dome: `a` round it (0 = front), `e` from the ground (0) to the top (1). */
function dome(a: number, e: number, out = 0): V3 {
  const [s, c] = [Math.sin(a), Math.cos(a)];
  const k = (Math.abs(s) ** 3.2 + Math.abs(c) ** 3.2) ** (-1 / 3.2); // a square with round corners
  const w = Math.cos((e * Math.PI) / 2) ** 0.72;
  const h = Math.sin((e * Math.PI) / 2) ** 0.95;
  // the cloth hangs in a little between the poles
  const sag = 1 - 0.07 * Math.cos(2 * a) ** 2 * Math.sin(e * Math.PI);
  const r = TENT.half * k * w * sag + out;
  return [s * r, h * (TENT.high + out), -c * r];
}

function panel(a0: number, a1: number, e0: number, e1: number, out = 0, nx = 10, ny = 12): THREE.BufferGeometry {
  const p: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= nx; i++) for (let j = 0; j <= ny; j++) p.push(...dome(a0 + ((a1 - a0) * i) / nx, e0 + ((e1 - e0) * j) / ny, out));
  // shared points, so that the cloth is shaded round and not in facets
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) for (const [u, v] of [[0, 0], [0, 1], [1, 1], [0, 0], [1, 1], [1, 0]] as const) index.push((i + u) * (ny + 1) + j + v);
  const g = new THREE.BufferGeometry();
  g.setIndex(index);
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.computeVertexNormals();
  return g;
}

export function tent(cloths: readonly [number, number]): THREE.Group {
  const [one, two] = cloths.map((c) => std(c, 0.85, { side: THREE.DoubleSide }));
  const s = new Sketch();
  const q = Math.PI / 4;
  s.add(M.sheet, new THREE.BoxGeometry(TENT.half * 2.02, 0.05, TENT.half * 2.02), [0, 0.02, 0]);
  s.add(one!, panel(q, 3 * q, 0, 1)).add(two!, panel(3 * q, 5 * q, 0, 1)).add(one!, panel(5 * q, 7 * q, 0, 1));
  // the front: cloth beside and over the door, the door open to one side
  s.add(two!, panel(-q, -0.42, 0, 1, 0, 5)).add(two!, panel(0.42, q, 0, 1, 0, 5)).add(two!, panel(-0.42, 0.42, 0.62, 1, 0, 8, 6));
  s.add(M.inside, panel(-0.42, 0.42, 0, 0.62, -0.12, 8, 6));
  s.add(one!, panel(0.18, 0.46, 0.02, 0.6, 0.035, 4, 8)); // the flap, tied back
  const edge = (a: number): void => void s.pipe(M.zip, Array.from({ length: 6 }, (_, i) => dome(a, (i / 5) * 0.62, 0.012)), 0.012, 5);
  edge(-0.42);
  edge(0.42);
  s.pipe(M.zip, Array.from({ length: 6 }, (_, i) => dome(-0.42 + (i / 5) * 0.84, 0.62, 0.012)), 0.012, 5);
  // the two poles over the corners, and the strings
  for (const a of [q, 3 * q]) {
    const way: V3[] = [];
    for (let i = 0; i <= 8; i++) way.push(dome(a, i / 8, 0.015));
    for (let i = 7; i >= 0; i--) way.push(dome(a + Math.PI, i / 8, 0.015));
    s.pipe(MAT.dullSteel, way, 0.011, 6);
  }
  for (const a of [q, 3 * q, 5 * q, 7 * q]) {
    const [x, , z] = dome(a, 0);
    const k = 1.42;
    s.tube(M.rope, dome(a, 0.55, 0.01), [x * k, 0.03, z * k], 0.005, 4).tube(MAT.dullSteel, [x * k, 0.12, z * k], [x * k * 0.985, -0.05, z * k * 0.985], 0.009, 5);
  }
  return s.build('camp tent');
}

export function chair(): THREE.Group {
  const s = new Sketch();
  for (const x of [-0.27, 0.27]) {
    s.tube(MAT.dullSteel, [x, 0, -0.24], [x, 0.44, 0.22], 0.012, 6).tube(MAT.dullSteel, [x, 0, 0.26], [x, 0.44, -0.22], 0.012, 6).tube(MAT.dullSteel, [x, 0.4, 0.18], [x, 0.92, 0.36], 0.012, 6);
    s.tube(MAT.dullSteel, [x, 0.44, -0.22], [x, 0.62, -0.2], 0.01, 6).box(M.canvas, [0.07, 0.015, 0.46], [x, 0.63, 0.02]);
  }
  s.add(M.canvas, new THREE.BoxGeometry(0.54, 0.015, 0.46), [0, 0.41, 0], [0.07, 0, 0]).add(M.canvas, new THREE.BoxGeometry(0.54, 0.5, 0.015), [0, 0.68, 0.275], [0.33, 0, 0]);
  return s.build('camp chair');
}

export function crate(): THREE.Group {
  const s = new Sketch();
  const [w, h, d] = [0.4, 0.27, 0.3];
  s.box(M.crate, [w, 0.02, d], [0, 0.02, 0]);
  for (const z of [-1, 1]) s.box(M.crate, [w, 0.09, 0.018], [0, 0.07, (z * d) / 2]).box(M.crate, [w, 0.07, 0.018], [0, h - 0.035, (z * d) / 2]);
  for (const x of [-1, 1]) s.box(M.crate, [0.018, 0.09, d], [(x * w) / 2, 0.07, 0]).box(M.crate, [0.018, 0.05, d], [(x * w) / 2, h - 0.025, 0]);
  for (const x of [-1, 1]) for (const z of [-1, 1]) s.box(M.crate, [0.03, h, 0.03], [(x * (w - 0.02)) / 2, h / 2, (z * (d - 0.02)) / 2]);
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 3; j++) {
      if ((i * 3 + j) % 5 === 1) continue; // some are gone already
      const [x, z] = [-0.14 + i * 0.093, -0.09 + j * 0.09];
      s.tube(M.bottle, [x, 0.03, z], [x, 0.2, z], 0.033, 9).tube(M.bottle, [x, 0.2, z], [x, 0.3, z], 0.03, 9, 0.013).tube(M.cap, [x, 0.3, z], [x, 0.31, z], 0.015, 8);
    }
  }
  return s.build('camp crate');
}

/** Three legs over the fire, the round grate on its chains, three sausages. */
export function grill(): { root: THREE.Group; swing: THREE.Group; sausages: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>[] } {
  const top: V3 = [0, 1.75, 0];
  const s = new Sketch();
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 - Math.PI / 6; // nobody sits behind a leg
    s.tube(M.grate, [Math.cos(a) * 0.95, 0, -Math.sin(a) * 0.95], top, 0.016, 7);
  }
  const root = s.build('camp grill');
  const swing = new THREE.Group();
  swing.position.set(...top);
  const g = new Sketch();
  const y = -1.13;
  g.add(M.grate, new THREE.TorusGeometry(0.36, 0.009, 6, 32).rotateX(Math.PI / 2), [0, y, 0]);
  for (let i = -5; i <= 5; i++) {
    const x = i * 0.06;
    const l = Math.sqrt(0.36 ** 2 - x * x);
    g.tube(M.grate, [x, y, -l], [x, y, l], 0.004, 5);
  }
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.2;
    g.tube(M.grate, [Math.cos(a) * 0.36, y, Math.sin(a) * 0.36], [0, -0.25, 0], 0.004, 4);
  }
  g.tube(M.grate, [0, -0.25, 0], [0, 0, 0], 0.005, 4);
  swing.add(g.build());
  const shape = new THREE.CapsuleGeometry(0.021, 0.17, 5, 10).rotateZ(Math.PI / 2);
  const sausages = [-1, 0, 1].map((i) => {
    const m = new THREE.Mesh(shape, std(0xc98a6a, 0.45, { emissiveIntensity: 1 }));
    m.position.set(i * 0.02, y + 0.026, i * 0.1);
    m.rotation.y = i * 0.08;
    swing.add(m);
    return m;
  });
  root.add(swing);
  return { root, swing, sausages };
}

export function disposeAll(root: THREE.Object3D): void {
  root.removeFromParent();
  root.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
}
