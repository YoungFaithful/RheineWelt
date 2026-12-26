// Test (switch `photoFaces`): the detailed bodies of a few townspeople get another picture for the head, with the face
// of a generated front view laid into the pack's own picture (tools/assets/people/photo_faces.py). Shape, material and
// shader stay; only the picture is another one, and it keeps its 1024 pixels at every quality.
import * as THREE from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { isOn } from '../core/switches';

/** Figures with a picture `faces/<figure>.webp` in the people pack. */
export const PHOTO_FACES: readonly string[] = ['man_jacket', 'man_senior', 'woman_coat', 'woman_blazer'];

/** Puts the other face on a detailed body that was just read; gives the picture that must keep its size, or null. */
export async function photoFace(base: string, path: string, g: GLTF): Promise<THREE.Texture | null> {
  const figure = /(\w+)\.near\.glb$/.exec(path)?.[1];
  if (!figure || !isOn('photoFaces') || !PHOTO_FACES.includes(figure)) return null;
  let map: THREE.Texture | null = null;
  g.scene.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
    if (m?.name.endsWith('_head')) map = m.map;
  });
  const head = map as THREE.Texture | null;
  if (!head) return null;
  try {
    const r = await fetch(`${base}/faces/${figure}.webp`);
    if (!r.ok) throw new Error(String(r.status));
    // read like the loader reads the pack's pictures
    const picture = await createImageBitmap(await r.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    (head.image as ImageBitmap).close?.();
    head.image = picture;
    head.needsUpdate = true;
    return head;
  } catch (err) {
    console.warn(`people: no other face for ${figure}`, err);
    return null;
  }
}
