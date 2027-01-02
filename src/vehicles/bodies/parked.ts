// Parked cars are all drawn with one material (src/world/dressing/materials.ts): a model is one shape of points that carry
// colour, kind and shine. This makes such a shape from a finer body, near or far.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { dataUrl } from '../../core/base';
import { bodyFile, bodyUrl, isBody } from '.';
import { ownFile, ownLevel } from '../own-bodies';

/** In the fourth number of a point's colour, as tools/assets/street/publish.mjs writes them. */
const PART = { plain: 0, paint: 1, plate: 2, light: 3 };
const GLASS = /^(glass|lamp_glass)$/;

/** Where white lies in the common picture of the parked cars, and the first number plate. */
export interface Spots {
  white: readonly [number, number];
  /** Left, top, right, bottom. */
  plate: readonly [number, number, number, number];
}

/** Read from the shapes of the pack, which know them. */
export function spotsIn(opaque: THREE.BufferGeometry, glass: THREE.BufferGeometry): Spots {
  const [uv, colour] = [opaque.getAttribute('uv'), opaque.getAttribute('color')];
  const plate: [number, number, number, number] = [1, 1, 0, 0];
  for (let i = 0; i < uv.count; i++) {
    if (Math.floor(colour.getW(i) * 4 + 0.5) !== PART.plate) continue;
    const [u, v] = [uv.getX(i), uv.getY(i)];
    plate[0] = Math.min(plate[0], u);
    plate[1] = Math.min(plate[1], v);
    plate[2] = Math.max(plate[2], u);
    plate[3] = Math.max(plate[3], v);
  }
  const clear = glass.getAttribute('uv');
  return { white: [clear.getX(0), clear.getY(0)], plate };
}

/** All meshes of a car's file as two shapes. Their materials must be those of the file. */
export function parkedShapes(car: THREE.Object3D, spots: Spots): { opaque: THREE.BufferGeometry; glass: THREE.BufferGeometry | null } {
  car.updateMatrixWorld(true);
  const lists: Record<'opaque' | 'glass', THREE.Mesh[]> = { opaque: [], glass: [] };
  car.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const { name } = mesh.material as THREE.Material;
    if (name !== 'contact_shadow') lists[GLASS.test(name) ? 'glass' : 'opaque'].push(mesh);
  });
  const make = (meshes: THREE.Mesh[]): THREE.BufferGeometry => {
    const count = meshes.reduce((n, m) => n + m.geometry.getAttribute('position').count, 0);
    const [at, normal, uv] = [new Float32Array(count * 3), new Int8Array(count * 3), new Float32Array(count * 2)];
    const [colour, surf] = [new Uint8Array(count * 4), new Uint8Array(count * 2)];
    const index = new Uint32Array(meshes.reduce((n, m) => n + m.geometry.index!.count, 0));
    const [v, turn] = [new THREE.Vector3(), new THREE.Matrix3()];
    let [k, filled] = [0, 0];
    for (const mesh of meshes) {
      const g = mesh.geometry;
      const m = mesh.material as THREE.MeshStandardMaterial;
      const [p, n, c, t] = [g.getAttribute('position'), g.getAttribute('normal'), g.getAttribute('color'), g.getAttribute('uv')];
      const part = m.name === 'paint' ? PART.paint : m.name === 'plate' ? PART.plate : m.name.startsWith('light_') ? PART.light : PART.plain;
      const base = m.name === 'paint' ? [1, 1, 1] : m.color.toArray();
      const shine = m.name === 'paint' ? [0.38, 0.3] : [m.roughness, m.metalness];
      turn.getNormalMatrix(mesh.matrixWorld);
      // the picture has a plate for each car: the one of this file fills the first
      const [from, to] = [[1, 1], [0, 0]];
      if (part === PART.plate && t) for (let i = 0; i < t.count; i++) for (const q of [0, 1]) [from[q], to[q]] = [Math.min(from[q]!, t.getComponent(i, q)), Math.max(to[q]!, t.getComponent(i, q))];
      for (let i = 0; i < g.index!.count; i++) index[filled++] = k + g.index!.getX(i);
      for (let i = 0; i < p.count; i++, k++) {
        v.fromBufferAttribute(p, i).applyMatrix4(mesh.matrixWorld).toArray(at, k * 3);
        v.fromBufferAttribute(n, i).applyMatrix3(turn).normalize();
        for (let q = 0; q < 3; q++) {
          normal[k * 3 + q] = Math.round(v.getComponent(q) * 127);
          colour[k * 4 + q] = Math.round((c ? c.getComponent(i, q) : 1) * base[q]! * 255);
        }
        // glass: a quarter of its opacity
        colour[k * 4 + 3] = Math.round((m.transparent ? m.opacity / 4 : part / 4) * 255);
        for (const q of [0, 1]) {
          surf[k * 2 + q] = Math.round(shine[q]! * 255);
          uv[k * 2 + q] = part === PART.plate && t ? spots.plate[q]! + (spots.plate[q + 2]! - spots.plate[q]!) * ((t.getComponent(i, q) - from[q]!) / Math.max(1e-6, to[q]! - from[q]!)) : spots.white[q]!;
        }
      }
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(at, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(normal, 3, true));
    out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    out.setAttribute('color', new THREE.BufferAttribute(colour, 4, true));
    out.setAttribute('_surf', new THREE.BufferAttribute(surf, 2, true));
    out.setIndex(new THREE.BufferAttribute(count > 65535 ? index : Uint16Array.from(index), 1));
    out.computeBoundingSphere();
    out.computeBoundingBox();
    return out;
  };
  return { opaque: make(lists.opaque), glass: lists.glass.length ? make(lists.glass) : null };
}

/** A car without shapes in the pack starts with those of a like one: its hull for the distance, and all of it should its own files fail. */
export function borrow(meshes: Map<string, THREE.BufferGeometry>, from: string, to: string): void {
  for (const [name, g] of [...meshes]) if (name.startsWith(`${from}.`)) meshes.set(`${to}${name.slice(from.length)}`, g.clone());
}

/** Puts the finer bodies among the shapes of the parked cars (`<id>.near.opaque` …); a file that fails leaves the old one. */
export async function finerParked(meshes: Map<string, THREE.BufferGeometry>, ids: readonly string[]): Promise<void> {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  await Promise.all(ids.flatMap((id) => (['near', 'far'] as const).map(async (level) => {
    const finer = bodyFile(`vehicles/${id}.near.glb`, level);
    const own = ownLevel(finer, level);
    const url = isBody(finer) ? bodyUrl(finer) : own && dataUrl(`/models/${ownFile(own)}`);
    const [opaque, glass] = [meshes.get(`${id}.near.opaque`), meshes.get(`${id}.near.glass`)];
    if (!url || !opaque || !glass) return;
    try {
      const spots = spotsIn(opaque, glass);
      const shapes = parkedShapes((await loader.loadAsync(url)).scene, spots);
      meshes.set(`${id}.${level}.opaque`, shapes.opaque);
      if (shapes.glass) meshes.set(`${id}.${level}.glass`, shapes.glass);
      else meshes.delete(`${id}.${level}.glass`);
    } catch (err) {
      console.warn(`parked cars: no finer body for ${id}`, err);
    }
  })));
}
