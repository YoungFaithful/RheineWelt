// The houses far away show the city's photos of their fronts (switch `photoFronts`, docs/dev/photo-fronts.md). Near by, also in
// the air beside an upper floor, they are the built ones: the true distance from the camera to the wall decides, height included.
// Made by tools/bake/photo_fronts.py for the corners of a tile's far.glb.
import * as THREE from 'three';
import { dataUrl } from '../core/base';
import { isOn } from '../core/switches';
import { read } from './files';

/** Metres from the camera to the wall: no photo up to the first, all of it from the second. */
export const PHOTO_FROM = [90, 120] as const;
const EIGHTHS = 8; // places in the picture are stored in eighths of a pixel

/** Corners of far.glb by the name of the mesh: across, down (eighths of a pixel), centimetres above the piece's lower edge, 2 = has a photo. */
export function cornersOf(file: ArrayBuffer): { size: [number, number]; meshes: Map<string, Int16Array> } {
  const n = new DataView(file).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 4, n))) as { size: [number, number]; meshes: [string, number][] };
  const meshes = new Map<string, Int16Array>();
  let at = 4 + n;
  for (const [name, count] of head.meshes) {
    meshes.set(name, new Int16Array(file, at, count * 4));
    at += count * 8;
  }
  if (at !== file.byteLength) throw new Error('photo fronts: the file does not have the length it names');
  return { size: head.size, meshes };
}

const NOTHING = new THREE.DataTexture(new Uint8Array(4), 1, 1);
NOTHING.needsUpdate = true;
/** One picture for the one tile there is. For more: an array texture, its layer in the fourth number of the corners. */
const sheet = { uFronts: { value: NOTHING as THREE.Texture }, uFrontsSize: { value: new THREE.Vector2(1, 1) } };
let shown: string | null = null;
let known: Promise<string[]> | null = null;
/** Which tiles have photos. A copy of the game without the files goes on without them. */
const tiles = (): Promise<string[]> => (known ??= read(dataUrl('/photo-fronts/index.json')).then((r) => r.json() as Promise<string[]>).catch(() => []));

/** Gives the far meshes of a tile their places in its picture. Before anything changes the houses. */
export async function photoFronts(id: string, meshes: readonly THREE.Mesh[]): Promise<void> {
  if (!isOn('photoFronts') || !(await tiles()).includes(id)) return;
  const file = await (await read(dataUrl(`/photo-fronts/${id}.bin`))).arrayBuffer();
  const { size, meshes: corners } = cornersOf(file);
  const strange = meshes.find((m) => corners.get(m.name)?.length !== m.geometry.getAttribute('position').count * 4);
  if (strange) return console.error(`photo fronts ${id}: made for other houses (${strange.name}), left out`);
  for (const m of meshes) m.geometry.setAttribute('aFrontPhoto', new THREE.BufferAttribute(corners.get(m.name)!, 4));
  if (shown === id) return; // the light and the full tile share it
  const picture = await createImageBitmap(await (await read(dataUrl(`/photo-fronts/${id}.webp`))).blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const t = new THREE.Texture(picture);
  t.colorSpace = THREE.SRGBColorSpace;
  t.flipY = false;
  t.anisotropy = 4;
  t.needsUpdate = true;
  letGo();
  shown = id;
  sheet.uFronts.value = t;
  sheet.uFrontsSize.value.set(...size);
}

function letGo(): void {
  if (shown) sheet.uFronts.value.dispose();
  shown = null;
  sheet.uFronts.value = NOTHING;
}

/** The last houses of this tile are gone. */
export function forgetPhotoFronts(id: string): void {
  if (shown === id) letGo();
}

/** Puts the photos into the shader of the far level (houses.ts), after its drawn windows. Every far house has the same shader, with a photo or without. */
export function photoFrontShader(s: { uniforms: Record<string, THREE.IUniform>; vertexShader: string; fragmentShader: string }): void {
  Object.assign(s.uniforms, sheet);
  s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aFrontPhoto; uniform vec2 uFrontsSize; varying vec3 vFrontPhoto;')
    // a mesh without these numbers reads 0, 0, 0, 1 here
    .replace('#include <begin_vertex>', `#include <begin_vertex>\nvFrontPhoto = aFrontPhoto.w > 1.5 ? vec3( aFrontPhoto.xy / ( ${EIGHTHS}.0 * uFrontsSize ), aFrontPhoto.z ) : vec3( 0.0, 0.0, -1.0 );`);
  s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uFronts; varying vec3 vFrontPhoto;')
    .replace('#include <emissivemap_fragment>', `{ // by day; at dusk it gives way to the lit windows
        vec4 photo = texture2D( uFronts, vFrontPhoto.xy );
        // vViewPosition: from the wall to the camera, so this is the true distance, height included
        float k = step( 0.0, vFrontPhoto.z ) * smoothstep( 0.4, 0.6, photo.a ) * smoothstep( ${PHOTO_FROM[0]}.0, ${PHOTO_FROM[1]}.0, length( vViewPosition ) ) * ( 1.0 - uDark );
        // the picture holds the pattern of the front, 0.5 = its wall: laid on the colour the house wears here
        diffuseColor.rgb = mix( diffuseColor.rgb, min( vColor.rgb * photo.rgb * 2.0, vec3( 1.0 ) ), k );
        farGlass *= 1.0 - k;
      }
      #include <emissivemap_fragment>`);
}
