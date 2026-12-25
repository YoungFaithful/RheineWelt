// Plumbing shared by whoever puts meshes into the world.
import * as THREE from 'three';
import { LAYER_SHADOW_FAR } from './look';

/** All meshes below an object, in the order of its tree. */
export function meshesOf(root: THREE.Object3D): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) out.push(o as THREE.Mesh);
  });
  return out;
}

export const trianglesOf = (g: THREE.BufferGeometry): number => (g.index ?? g.getAttribute('position')).count / 3;

/** A geometry from plain lists: by the name of the attribute its numbers and how many of them a corner has. */
export function geometryOf(lists: Record<string, readonly [numbers: readonly number[], size: number]>, index: number[] | null = null): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  for (const [name, [numbers, size]] of Object.entries(lists)) g.setAttribute(name, new THREE.Float32BufferAttribute(numbers, size));
  return g.setIndex(index);
}

/** Names a mesh that never moves, and says what it does with shadows (look.ts). */
export function still<T extends THREE.Object3D>(o: T, name: string, shadow: 'both' | 'receive' | 'none'): T {
  o.name = name;
  o.userData.shadow = shadow;
  o.matrixAutoUpdate = false;
  return o;
}

/** A stand-in that is drawn only into the far shadow bands. */
export function farCaster(geometry: THREE.BufferGeometry, material: THREE.Material, matrix: THREE.Matrix4): THREE.Mesh {
  const caster = new THREE.Mesh(geometry, material);
  caster.matrixAutoUpdate = false;
  caster.matrix.copy(matrix);
  caster.layers.set(LAYER_SHADOW_FAR);
  caster.castShadow = true;
  return caster;
}

/** Picture and relief of a wall, laid out again and again. */
export async function wallTextures(base: string, name: string, anisotropy: number): Promise<[map: THREE.Texture, normalMap: THREE.Texture]> {
  const load = (file: string): Promise<THREE.Texture> => new THREE.TextureLoader().loadAsync(`${base}/${name}/${file}.webp`);
  const pair = await Promise.all([load('albedo'), load('normal')]);
  pair[0].colorSpace = THREE.SRGBColorSpace;
  for (const t of pair) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = anisotropy;
  }
  return pair;
}

export interface WallLook {
  roughness: number;
  meanLinear: number[];
}

/** A wall painted by the colours of its corners: divided by the mean of the picture, the average is exactly that colour. */
export async function wallMaterial(base: string, name: string, look: WallLook, anisotropy: number): Promise<THREE.MeshStandardMaterial> {
  const [map, normalMap] = await wallTextures(base, name, anisotropy);
  const mat = new THREE.MeshStandardMaterial({ map, normalMap, roughness: look.roughness, vertexColors: true });
  const [r, g, b] = look.meanLinear as [number, number, number];
  mat.color.setRGB(1 / r, 1 / g, 1 / b, THREE.LinearSRGBColorSpace);
  return mat;
}
