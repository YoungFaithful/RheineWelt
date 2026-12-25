// The size three.js keeps per mesh decides whether it is drawn at all: a mesh whose stored
// sphere lies outside the picture is skipped. The glTF loader takes that size from numbers in
// the file; for packed (quantised) positions some files carry numbers it reads as zero, and the
// mesh then vanishes whenever its middle point leaves the picture. So: measure the real points.
import * as THREE from 'three';

/** Measures every mesh below `root` anew. Call once after loading a model file. */
export function measureBounds(root: THREE.Object3D): void {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh && !(o as THREE.Points).isPoints && !(o as THREE.Line).isLine) return;
    const g = m.geometry;
    if (!g?.getAttribute('position')) return;
    g.boundingBox = null;
    g.boundingSphere = null;
    g.computeBoundingBox();
    g.computeBoundingSphere();
    const skinned = o as THREE.SkinnedMesh;
    if (skinned.isSkinnedMesh) {
      skinned.computeBoundingBox();
      skinned.computeBoundingSphere();
    }
  });
}
