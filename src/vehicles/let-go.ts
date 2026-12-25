// Vehicles come and go all the time while one drives: cyclists, cars that were pushed. What is made for one of them
// alone has to be signed off when it goes. The renderer and the shadows (src/world/look.ts) keep notes on every
// material they have seen, until it is disposed of.
import * as THREE from 'three';

/** Made for this one vehicle; copies of it are too. */
export function own<M extends THREE.Material>(m: M): M {
  m.userData['own'] = true;
  return m;
}

/** One material of each sort stays, unused: a sort that goes altogether takes its shader with it, and the next one waits for a new one. */
const keepers = new Map<string, THREE.Material>();
function sortOf(m: THREE.Material): string {
  const s = m as THREE.MeshPhysicalMaterial;
  return [m.type, m.customProgramCacheKey(), !!s.map, !!s.normalMap, !!s.emissiveMap, !!s.roughnessMap, !!s.metalnessMap, s.clearcoat > 0, m.transparent, m.side, m.vertexColors, m.alphaTest > 0].join();
}

/** Signs off the materials marked with `own` below `root`; `shapes`: its shapes too, if they are nobody else's. */
export function letGo(root: THREE.Object3D, shapes = false): void {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (shapes) mesh.geometry.dispose();
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      if (!m.userData['own']) continue;
      const sort = sortOf(m);
      const keeper = keepers.get(sort);
      if (!keeper) keepers.set(sort, m);
      else if (keeper !== m) m.dispose();
    }
  });
}
