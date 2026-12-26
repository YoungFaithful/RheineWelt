// A figure of the people pack, frozen in a pose, as a plain mesh with its clothes' colours at the corners.
// Used for the guests close to the camera (hundreds of copies in one draw call) and for the picture on the screens.
import * as THREE from 'three';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { FigureLibrary } from '../../../people/library';

export interface Baked {
  position: Float32Array;
  normal: Float32Array;
  /** Linear, as in the figure's picture. */
  colour: Float32Array;
  index: Uint32Array;
}

function pixels(map: THREE.Texture | null): ImageData | null {
  const image = map?.image as (CanvasImageSource & { width: number; height: number }) | undefined;
  if (!image?.width) return null;
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [256, 256];
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(image, 0, 0, 256, 256);
  return ctx.getImageData(0, 0, 256, 256);
}

export async function bake(library: FigureLibrary, id: string, level: 'near' | 'far', clip: string, at: number, pose: (root: THREE.Object3D) => void): Promise<Baked | null> {
  const info = library.list().find((f) => f.id === id);
  if (!info) return null;
  const [file, clips] = await Promise.all([library.file(info.lod[level].file), library.clips(info)]);
  if (!file) return null;
  const root = new THREE.Group();
  root.add(clone(file.scene));
  const move = clips.get(clip);
  if (move) {
    const mixer = new THREE.AnimationMixer(root.children[0]!);
    mixer.clipAction(level === 'near' ? move.near : move.far).play();
    mixer.setTime(at);
  }
  root.updateMatrixWorld(true);
  pose(root);
  root.updateMatrixWorld(true);

  const [position, normal, colour, index]: [number[], number[], number[], number[]] = [[], [], [], []];
  const [v, c] = [new THREE.Vector3(), new THREE.Color()];
  root.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (!m.isSkinnedMesh) return;
    m.skeleton.update();
    const material = m.material as THREE.MeshStandardMaterial;
    const picture = pixels(material.map);
    const first = position.length / 3;
    const [p, uv] = [m.geometry.getAttribute('position'), m.geometry.getAttribute('uv')];
    for (let i = 0; i < p.count; i++) {
      m.getVertexPosition(i, v).applyMatrix4(m.matrixWorld);
      position.push(v.x, v.y, v.z);
      c.copy(material.color);
      if (picture && uv) {
        const wrap = (x: number): number => Math.min(255, Math.floor((x - Math.floor(x)) * 256));
        const k = (wrap(uv.getY(i)) * 256 + wrap(uv.getX(i))) * 4;
        c.setRGB(picture.data[k]! / 255, picture.data[k + 1]! / 255, picture.data[k + 2]! / 255, THREE.SRGBColorSpace);
      }
      colour.push(c.r, c.g, c.b);
    }
    const ix = m.geometry.index;
    if (ix) for (let i = 0; i < ix.count; i++) index.push(first + ix.getX(i));
    m.skeleton.dispose();
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  normal.push(...(g.getAttribute('normal').array as Float32Array));
  return { position: Float32Array.from(position), normal: Float32Array.from(normal), colour: Float32Array.from(colour), index: Uint32Array.from(index) };
}
