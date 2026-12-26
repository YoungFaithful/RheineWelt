// Changing the colours of a figure's cloth: a copy of its picture, one per name.
import * as THREE from 'three';

const recoloured = new Map<string, THREE.CanvasTexture>();
/** A copy of a picture with every pixel changed (`u`, `v`: where it is, 0 to 1 from the top left); one copy per name. */
export function recolour(name: string, map: THREE.Texture, change: (r: number, g: number, b: number, u: number, v: number) => [number, number, number]): THREE.CanvasTexture {
  const have = recoloured.get(name);
  if (have) return have;
  const image = map.image as CanvasImageSource & { width: number; height: number };
  const c = document.createElement('canvas');
  c.width = image.width;
  c.height = image.height;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(image, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height);
  for (let i = 0; i < d.data.length; i += 4) [d.data[i], d.data[i + 1], d.data[i + 2]] = change(d.data[i]!, d.data[i + 1]!, d.data[i + 2]!, ((i / 4) % c.width) / c.width, Math.floor(i / 4 / c.width) / c.height);
  g.putImageData(d, 0, 0);
  const out = new THREE.CanvasTexture(c);
  out.colorSpace = map.colorSpace;
  out.flipY = map.flipY;
  out.wrapS = map.wrapS;
  out.wrapT = map.wrapT;
  out.anisotropy = map.anisotropy;
  recoloured.set(name, out);
  return out;
}

export function bodyMaterials(root: THREE.Object3D, set: (mesh: THREE.Mesh, material: THREE.MeshStandardMaterial) => void): void {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && !Array.isArray(m.material) && /_body$/.test(m.material.name)) set(m, m.material as THREE.MeshStandardMaterial);
  });
}
