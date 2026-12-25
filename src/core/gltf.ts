import type { Texture } from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';

/** The loader hangs the whole file on its result; nobody reads it again. */
export function withoutFile(g: GLTF): GLTF {
  (g as { parser: unknown }).parser = null;
  return g;
}

/** Pictures already in memory, by their bytes in the file. */
const known = new Map<string, unknown>();

/** Two sums over the bytes and their number; equal for equal pictures only, as far as a game's own files go. */
function sum(bytes: Uint8Array): string {
  let [a, b] = [0x811c9dc5, 5381];
  for (const v of bytes) {
    a = Math.imul(a ^ v, 0x01000193);
    b = (Math.imul(b, 33) + v) | 0;
  }
  return `${bytes.length} ${a} ${b}`;
}

/**
 * The vehicle files each carry the same number plates, dirt and tyres. A picture that came with an
 * earlier file is used again instead of taking its room on the graphics chip once per file. Call
 * before `withoutFile`. Each texture keeps its own offset and settings; only the picture is shared.
 */
export async function sharePictures(g: GLTF): Promise<GLTF> {
  const { json, associations } = g.parser;
  const spare = new Set<ImageBitmap>();
  for (const [t, at] of associations) {
    const texture = json.textures?.[(at as { textures?: number }).textures ?? -1];
    if (!(t as Texture).isTexture || !texture) continue;
    const image = json.images[texture.extensions?.EXT_texture_webp?.source ?? texture.source];
    if (image?.bufferView === undefined) continue;
    const key = sum(new Uint8Array((await g.parser.getDependency('bufferView', image.bufferView)) as ArrayBuffer));
    const own = (t as Texture).source;
    const have = known.get(key);
    if (!have) known.set(key, own);
    else if (have !== own) {
      spare.add(own.data as ImageBitmap);
      (t as { source: unknown }).source = have;
    }
  }
  for (const s of spare) s?.close?.();
  return g;
}
