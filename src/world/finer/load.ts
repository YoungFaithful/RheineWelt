// Reads the models made with Blender (tools/assets/finer/). They carry points, normals and colours only and are
// drawn with materials the game already has, so that no new shader program comes with them.
import * as THREE from 'three';
import { dataUrl } from '../../core/base';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const BASE = dataUrl('/models/finer');
export type Shapes = Map<string, THREE.BufferGeometry>;

/** Meshes of a file by the name in the file. `keep` = attributes the material reads; the rest would change its program. */
export async function shapes(file: string, keep: readonly string[], channels: 3 | 4): Promise<Shapes> {
  const gltf = await new GLTFLoader().loadAsync(`${BASE}/${file}`);
  // the loader drops dots from node names; the file has them
  const names = (gltf.parser.json as { meshes: { name: string }[] }).meshes.map((m) => m.name);
  const out: Shapes = new Map();
  for (const [i, name] of names.entries()) {
    const g = ((await gltf.parser.getDependency('mesh', i)) as THREE.Mesh).geometry;
    for (const a of Object.keys(g.attributes)) if (!keep.includes(a)) g.deleteAttribute(a);
    const c = g.getAttribute('color');
    if (c) {
      const colour = new Uint8Array(c.count * 4);
      for (let k = 0; k < c.count; k++) for (let n = 0; n < channels; n++) colour[k * 4 + n] = Math.round(c.getComponent(k, n) * 255);
      g.setAttribute('color', channels === 4 ? new THREE.BufferAttribute(colour, 4, true) : new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(colour, 4), 3, 0, true));
    }
    g.computeBoundingSphere();
    g.computeBoundingBox();
    out.set(name, g);
  }
  return out;
}
