// Buildings of one tile from `buildings.glb` (contract: docs/contracts/world.md).
// Roofs show the tile's aerial photo; walls show their baked colour with a simple
// window pattern drawn from the wall coordinates (metres along, metres up).
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { meshesOf, trianglesOf } from './meshes';
import { makePhotoMaterial } from './surfaces';
import type { Passages } from './passages';

const loader = new GLTFLoader();

export interface TileBuildings {
  group: THREE.Group;
  triangles: number;
}

export async function loadBuildings(buf: ArrayBuffer, groundPhoto: THREE.Texture, wallMaterial: THREE.Material, passages: Passages | null = null): Promise<TileBuildings> {
  const gltf = await loader.parseAsync(buf, '');
  const group = new THREE.Group();
  group.name = 'buildings';
  let triangles = 0;
  for (const src of meshesOf(gltf.scene)) {
    const g = src.geometry;
    triangles += trianglesOf(g);
    let material: THREE.Material;
    if (src.name === 'roofs' || src.parent?.name === 'roofs') {
      material = makePhotoMaterial(groundPhoto, { detail: false, doubleSide: true });
    } else {
      // baked colours are linear light since bake version 3 (docs/contracts/world.md)
      material = wallMaterial;
    }
    const mesh = new THREE.Mesh(g, material);
    mesh.name = src.name || src.parent?.name || 'building';
    mesh.matrixAutoUpdate = false;
    if (material === wallMaterial && passages) {
      g.computeBoundingBox();
      passages.fit(mesh, g.boundingBox!);
    }
    group.add(mesh);
  }
  return { group, triangles };
}
