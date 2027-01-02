// The inside of cars and vans from files, for the one that is driven: the file's low dashboard, seats and doors make way for
// the cabin of the cars made in code (cabin.ts), measured to the file's own windows. Roof and pillars get a dark cloth. The
// traffic draws the plain inside of the file, many at once; so nothing here costs anything until somebody gets in.
import * as THREE from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { isOn } from '../core/switches';
import { LINING, TAN, WOOD, buildCabin, type Room, type Trim } from './cabin';
import { renewWheels } from './rims';
import { roomLight } from './room-light';
import { MAT, Sketch, type V3 } from './sketch';

interface Fit {
  /** Middle of the steering wheel, as the file has it. */
  wheel: V3;
  /** Foot of the windscreen and end of the room behind, z. */
  z: readonly [number, number];
  /** Upper face of the body at the foot of the windscreen: in the middle, at the side. */
  cowl: readonly [number, number];
  /** Lower edge of the side windows; inner face of the doors there, half; roof over the seats. */
  belt: number;
  half: number;
  roof: number;
  /** Bumpers, z; height of the sill. */
  ends: readonly [number, number];
  sill?: number;
  /** Backrest of the rear bench, z; none in a van. */
  rear: number | null;
  /** An estate: its load floor ends here. */
  load?: number;
  seat: number;
  trim?: Trim;
  hip?: number;
  /** How far the bonnet falls on its first 0.3 m, if it is a steep one. */
  fall?: number;
  /** Its headlining has a gap: the cloth goes straight under the metal. */
  seam?: true;
}

const cloth = (color: number): THREE.MeshStandardMaterial => roomLight(new THREE.MeshStandardMaterial({ color, roughness: 0.9 }), 'weave');
const SCUTTLE = new THREE.MeshStandardMaterial({ color: 0x0b0c0d, roughness: 1 });
const raised = (f: Fit, y: number, more: Partial<Fit>): Fit => ({ ...f, wheel: [f.wheel[0], f.wheel[1] + y, f.wheel[2]], cowl: [f.cowl[0] + y, f.cowl[1] + y], belt: f.belt + y, roof: f.roof + y, ...more });
const ESTATE: Fit = { wheel: [-0.41, 0.92, -0.39], z: [-1.12, 2.08], cowl: [0.985, 0.945], belt: 0.965, half: 0.765, roof: 1.46, ends: [-2.2, 2.24], sill: 0.2, rear: 1.1, load: 2.02, seat: 0x55585e };
const SPORT: Fit = { wheel: [-0.325, 0.95, -0.25], z: [-0.88, 1.86], cowl: [0.935, 0.9], belt: 0.915, half: 0.765, roof: 1.39, ends: [-2.16, 2.38], rear: null, seat: 0x4a4c51, hip: 0.434, trim: { wheel: 'sport', board: 'sport' } };
const LONG: Fit = { wheel: [-0.36, 0.97, -0.66], z: [-1.07, 2.22], cowl: [1.0, 0.965], belt: 0.96, half: 0.78, roof: 1.49, ends: [-2.32, 2.45], rear: 1.05, load: 2.16, seat: 0x44474c, trim: { accent: WOOD } };
const FITS: Record<string, Fit> = {
  car_player: ESTATE,
  car_estate_a: raised(ESTATE, -0.02, { seat: 0x4c5563, trim: { wheel: 'thin' } }),
  car_estate_box: raised(ESTATE, -0.02, { seat: 0x6a5d4c, trim: { wheel: 'thin', lower: TAN } }),
  car_estate_b: LONG,
  car_taxi: { ...LONG, seat: 0x2f3136, trim: { automatic: true } },
  car_sport: SPORT,
  car_saloon_a: raised(SPORT, 0.035, { hip: undefined, rear: 1.05, seat: 0x5b5e64, trim: {} }),
  car_hatch_a: { wheel: [-0.367, 0.972, -0.517], z: [-1.2, 1.62], cowl: [1.02, 0.985], belt: 1.02, half: 0.71, roof: 1.51, ends: [-2.12, 1.91], rear: 0.95, seat: 0x3f4a5e, trim: { board: 'small', wheel: 'sport' } },
  car_hatch_b: { seam: true, wheel: [-0.338, 0.97, -0.3], z: [-1.18, 1.82], cowl: [1.0, 0.98], belt: 1.0, half: 0.72, roof: 1.49, ends: [-2.18, 2.09], rear: 1.1, seat: 0x585a5e, trim: { board: 'small', wheel: 'thin' } },
  car_small_a: { wheel: [-0.32, 0.9, -0.45], z: [-1.21, 1.5], cowl: [0.97, 0.94], belt: 0.975, half: 0.62, roof: 1.48, ends: [-1.91, 1.75], rear: 0.85, fall: 0.19, seat: 0x3c5a72, trim: { board: 'small', wheel: 'thin' } },
  car_small_b: { wheel: [-0.322, 0.827, -0.323], z: [-0.95, 1.45], cowl: [0.945, 0.9], belt: 0.86, half: 0.67, roof: 1.4, ends: [-1.9, 1.76], rear: 0.9, seat: 0x6a3a3a, trim: { board: 'small', wheel: 'thin' } },
  car_suv_a: { wheel: [-0.357, 1.14, -0.3], z: [-1.23, 1.9], cowl: [1.19, 1.17], belt: 1.19, half: 0.76, roof: 1.74, ends: [-2.27, 2.18], sill: 0.36, rear: 1.05, seat: 0x55524c, trim: {} },
  car_suv_b: { wheel: [-0.376, 1.19, -0.3], z: [-1.04, 2.24], cowl: [1.24, 1.21], belt: 1.17, half: 0.74, roof: 1.75, ends: [-2.27, 2.4], sill: 0.38, rear: 1.05, load: 2.18, seat: 0x7b6a52, trim: { lower: TAN, automatic: true } },
  car_van_a: { wheel: [-0.385, 1.17, -1], z: [-1.6, 2.3], cowl: [1.24, 1.21], belt: 1.26, half: 0.8, roof: 1.93, ends: [-2.39, 2.53], sill: 0.4, rear: 0.6, load: 2.24, fall: 0.16, seat: 0x474b52, trim: { board: 'van', wheel: 'thin' } },
  van_delivery: { wheel: [-0.385, 1.26, -1], z: [-1.65, 0.05], cowl: [1.32, 1.28], belt: 1.32, half: 0.81, roof: 2.06, ends: [-2.47, 2.61], sill: 0.42, rear: null, fall: 0.16, seat: 0x474b52, trim: { board: 'van', wheel: 'thin' } },
};

/** The measures as the builder of the cabins wants them. */
const roomOf = (f: Fit): Room => ({
  steering: f.wheel, hip: f.hip, seats: { mat: cloth(f.seat), rear: f.rear, high: f.trim?.wheel === 'sport' ? 0.6 : 0.64 }, trim: f.trim, load: f.load,
  body: { front: f.ends[0], rear: f.ends[1], belt: [[f.z[0], f.belt - 0.012], [0, f.belt], [f.z[1], f.belt + 0.018]], sill: [[f.ends[0], f.sill ?? 0.18], [f.ends[1], (f.sill ?? 0.18) + 0.02]], half: [[f.ends[0], f.half + 0.035], [f.ends[1], f.half + 0.035]] },
  cabin: { low: [[f.z[0], f.half - 0.08], [f.z[0] + 0.42, f.half - 0.01], [0, f.half], [f.z[1] - 0.5, f.half + 0.005], [f.z[1], f.half - 0.04]], roof: [[-0.2, f.roof - 0.04], [0.3, f.roof], [1.6, f.roof - 0.01]], bow: [0.26, 0.12] },
});

function renewCabin(scene: THREE.Object3D, f: Fit): void {
  scene.updateMatrixWorld(true);
  const old: THREE.Mesh[] = [];
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && !Array.isArray(m.material) && m.material.name === 'interior') old.push(m);
  });
  const home = old.find((m) => m.name !== 'steering_wheel')?.parent;
  if (!home) return; // another file than the one this was measured on
  const p = new THREE.Vector3();
  for (const m of old) {
    const { index } = m.geometry;
    const at = m.geometry.getAttribute('position');
    const [over, mirror]: [number[], number[]] = [[], []];
    if (index && m.name !== 'steering_wheel') for (let i = 0; i < index.count; i += 3) {
      const t = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
      const all = (is: () => boolean): boolean => t.every((k) => (p.fromBufferAttribute(at, k).applyMatrix4(m.matrixWorld), is()));
      if (all(() => p.y > f.belt + 0.13 && p.y < f.roof - 0.06 && Math.abs(p.x) < 0.17 && p.z < f.wheel[2] + 0.12)) mirror.push(...t);
      else if (all(() => p.y > f.roof - 0.2)) over.push(...t);
    }
    if (mirror.length) {
      const own = m.clone(false);
      own.geometry = m.geometry.clone().setIndex(mirror);
      own.material = MAT.darkGlass;
      m.parent!.add(own);
    }
    if (over.length) {
      m.geometry = m.geometry.clone().setIndex(over);
      m.material = LINING;
    } else m.removeFromParent();
  }
  const [front, rear] = f.ends;
  const [z0, z1] = f.z;
  // headrests, dial housing and a second wheel that some files have in the material of the window strips
  cut(scene, 'trim', (c) => c.every((v) => Math.abs(v.x) < f.half - 0.1 && v.y > 0.5 && v.y < f.roof - 0.2 && v.z > f.wheel[2] - 0.3 && v.z < z1 - 0.3));
  // the shelf under the windscreen, where a file has one: it lay over the new board
  cut(scene, 'trim', (c) => c.every((v) => Math.abs(v.x) < f.half - 0.03 && v.y > 0.6 && v.y < f.cowl[0] + 0.045 && v.z > z0 + 0.02 && v.z < f.wheel[2] + 0.1));
  if (f.seam) cut(scene, 'trim', (c) => c.every((v) => v.y > f.roof - 0.125));
  const s = new Sketch();
  // a plain box of the glasshouse: only the belts ask for the height of the roof
  const box = (a: number, b: number, c: number): [number, number, number] => [a * (f.half - 0.005 - 0.23 * b), f.belt + (f.roof - f.belt) * b, z0 + (z1 - z0) * c];
  glaze(scene, f); // first: what is a mirror gets no cloth
  line(scene, f);
  // under the edge of the bonnet: else one looks past the dashboard at the back of the headlamps
  const scuttle = new THREE.PlaneGeometry(2, 1, 12, 1).rotateX(-Math.PI / 2);
  const at = scuttle.getAttribute('position');
  for (let i = 0; i < at.count; i++) {
    const [a, ahead] = [at.getX(i), at.getZ(i) < 0];
    at.setXYZ(i, a * (f.half - 0.05), f.cowl[0] + (f.cowl[1] - f.cowl[0]) * a * a - 0.014 - (ahead ? f.fall ?? 0.05 : 0), z0 + (ahead ? -0.32 : 0.3 * a * a + 0.02));
  }
  s.add(SCUTTLE, scuttle);
  const moving = buildCabin(s, roomOf(f), z0, z1, box, (a, _b, c) => [a, f.cowl[0] + (f.cowl[1] - f.cowl[0]) * a * a, front + (rear - front) * c]);
  const made = s.build('cabin');
  made.add(moving);
  made.applyMatrix4(home.matrixWorld.clone().invert());
  home.add(made);
}

/** The lining: what the file's dark trim turns to the cabin above the windows' lower edge, and where the paint is bare from
 *  inside, the same metal once more, a finger's width further in. */
function line(scene: THREE.Object3D, f: Fit): void {
  scene.updateMatrixWorld(true);
  const [a, b, c, n, mid] = [0, 0, 0, 0, 0].map(() => new THREE.Vector3()) as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
  const heart = new THREE.Vector3(0, f.belt, (f.z[0] + f.z[1]) / 2);
  const out: Record<'paint' | 'trim', number[]> = { paint: [], trim: [] };
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || Array.isArray(m.material) || !['paint', 'trim'].includes(m.material.name)) return;
    const paint = m.material.name === 'paint';
    const at = m.geometry.getAttribute('position');
    const { index } = m.geometry;
    const count = index?.count ?? at.count;
    for (let i = 0; i < count; i += 3) {
      [a, b, c].forEach((v, k) => v.fromBufferAttribute(at, index ? index.getX(i + k) : i + k).applyMatrix4(m.matrixWorld));
      const low = Math.min(a.y, b.y, c.y);
      mid.copy(a).add(b).add(c).divideScalar(3);
      n.crossVectors(c.clone().sub(b), a.clone().sub(b)).normalize();
      // the foot of a post reaches below the belt: a steep face there counts by its middle
      const foot = paint && mid.z < f.wheel[2] && Math.abs(n.y) < 0.5;
      if ((foot ? mid.y : low) < f.belt - (paint ? 0.06 : -0.03)) continue;
      if (mid.z < f.z[0] || mid.z > f.z[1] || Math.abs(mid.x) > f.half + 0.02 || (low < f.belt + 0.03 && mid.z < f.z[0] + 0.1)) continue;
      if (mid.y < f.roof - 0.14 && Math.abs(mid.x) < 0.2 && mid.z < f.wheel[2] + 0.12) continue; // the mirror
      const inwards = n.dot(heart.clone().sub(mid)) > 0;
      if (!paint && !inwards) continue;
      // some paint shows its outer side to the cabin: at the foot of a post
      const under = paint && !inwards;
      for (const v of under ? [a, c, b] : [a, b, c]) out[under ? 'paint' : 'trim'].push(v.x, v.y, v.z);
    }
  });
  for (const [from, by] of [['paint', 0.01], ['trim', 0.002]] as const) {
    if (!out[from].length) continue;
    // shared points move together, so no slits open between the faces
    const g = mergeVertices(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(out[from], 3)), 1e-3);
    g.computeVertexNormals();
    const [at, up] = [g.getAttribute('position'), g.getAttribute('normal')];
    for (let i = 0; i < at.count; i++) at.setXYZ(i, at.getX(i) + up.getX(i) * by, at.getY(i) + up.getY(i) * by, at.getZ(i) + up.getZ(i) * by);
    // a sliver turns when its points are joined and moved. One that no longer looks into the cabin shows its pale back: away with it, the cloth beside it closes the edge
    const { index } = g;
    const keep: number[] = [];
    for (let i = 0; i < index!.count; i += 3) {
      [a, b, c].forEach((v, k) => v.fromBufferAttribute(at, index!.getX(i + k)));
      mid.copy(a).add(b).add(c).divideScalar(3);
      if (n.crossVectors(c.sub(b), a.sub(b)).dot(mid.negate().add(heart)) > 0) keep.push(index!.getX(i), index!.getX(i + 1), index!.getX(i + 2));
    }
    g.setIndex(keep);
    // cloth in a cabin gets no light from the sky above: a post that leans inwards came out paler than the roof
    for (let i = 0; i < up.count; i++) {
      const y = Math.min(up.getY(i), -0.85);
      const k = Math.sqrt((1 - y * y) / Math.max(1e-6, 1 - up.getY(i) ** 2));
      up.setXYZ(i, up.getX(i) * k, y, up.getZ(i) * k);
    }
    scene.add(new THREE.Mesh(g, LINING));
  }
}

/** Dark glass for the mirrors: the flat faces to the rear of the outer ones are grey, or painted like the car; the inner one goes dark as a whole. */
function glaze(scene: THREE.Object3D, f: Fit): void {
  const [a, b, c] = [0, 0, 0].map(() => new THREE.Vector3()) as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
  scene.updateMatrixWorld(true);
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || Array.isArray(m.material) || !['paint', 'trim', 'plastic', 'chrome', 'glass_dark'].includes(m.material.name) || !m.geometry.index) return;
    const { index } = m.geometry;
    const at = m.geometry.getAttribute('position');
    const [glass, kept]: [number[], number[]] = [[], []];
    for (let i = 0; i < index.count; i += 3) {
      const t = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
      [a, b, c].forEach((v, k) => v.fromBufferAttribute(at, t[k]!).applyMatrix4(m.matrixWorld));
      const there = [a, b, c].every((v) => Math.abs(v.x) > f.half - 0.02 && Math.abs(v.y - f.belt) < 0.24 && Math.abs(v.z - f.wheel[2] + 0.1) < 0.45);
      const inner = m.material.name === 'trim' && [a, b, c].every((v) => Math.abs(v.x) < 0.3 && v.y > f.belt + 0.1 && v.y < f.roof - 0.04 && v.z < f.wheel[2] + 0.2);
      (inner || (there && Math.abs(a.x + b.x + c.x) / 3 > f.half + 0.03 && c.sub(b).cross(a.sub(b)).normalize().z > 0.8) ? glass : kept).push(...t);
    }
    if (!glass.length) return;
    const pane = m.clone(false);
    pane.geometry = m.geometry.clone().setIndex(glass);
    pane.material = MAT.darkGlass;
    m.geometry = m.geometry.clone().setIndex(kept);
    m.parent!.add(pane);
  });
}

/** Takes triangles out of the meshes with this material; `out` sees their three corners in the car's coordinates. */
function cut(scene: THREE.Object3D, material: string, out: (corners: readonly THREE.Vector3[]) => boolean): void {
  scene.updateMatrixWorld(true);
  const p = [0, 1, 2].map(() => new THREE.Vector3());
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    const index = m.isMesh && !Array.isArray(m.material) && m.material.name === material && m.geometry.index;
    if (!index) return;
    const at = m.geometry.getAttribute('position');
    const kept: number[] = [];
    for (let i = 0; i < index.count; i += 3) {
      const t = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
      p.forEach((v, k) => v.fromBufferAttribute(at, t[k]!).applyMatrix4(m.matrixWorld));
      if (!out(p)) kept.push(...t);
    }
    if (kept.length < index.count) m.geometry = m.geometry.clone().setIndex(kept);
  });
}

/** Two files have a thin post in the paint, between the halves of a grille that our own grille now covers: it stuck out as a
 *  spike. Height of its foot; it is 0.19 m high. */
const POST: Record<string, number> = { car_saloon_a: 0.55, car_sport: 0.515 };
/** In some files the strip below the windows is closed to a lid from door to door, over dashboard, hands and seats. */
const isLid = (p: readonly THREE.Vector3[]): boolean => {
  const [x, y] = [p.map((v) => Math.abs(v.x)), p.map((v) => v.y)];
  return Math.min(...x) < 0.02 && Math.max(...x) > 0.3 && Math.min(...y) > 0.85 && Math.max(...y) < 1.42 && Math.max(...y) - Math.min(...y) < 0.08 && Math.max(...p.map((v) => v.z)) > -0.75;
};

const nameOf = (path: string): string => /^vehicles\/(\w+)\.(?:near|fine)\.glb/.exec(path)?.[1] ?? '';

/** For the loader: wheels of a vehicle's file, and what stuck out of it. */
export function refit(path: string, file: GLTF): GLTF {
  renewWheels(path, file);
  const name = nameOf(path);
  const foot = POST[name];
  if (foot !== undefined) cut(file.scene, 'paint', (p) => p.every((v) => Math.abs(v.x + 0.012) < 0.024 && v.z < -2.05 && v.y > foot && v.y < foot + 0.19));
  if (name in FITS) cut(file.scene, 'trim', isLid);
  return file;
}

const furnished = new Map<string, THREE.Object3D>();
/** The scene of a vehicle's file with its cabin, for one that can be driven; made once per file, to be cloned. */
export function withCabin(path: string, scene: THREE.Object3D): THREE.Object3D {
  const fit = isOn('carInteriors') && FITS[nameOf(path)];
  if (!fit) return scene;
  let own = furnished.get(path);
  if (!own) {
    own = scene.clone(true);
    renewCabin(own, fit);
    furnished.set(path, own);
  }
  return own;
}
