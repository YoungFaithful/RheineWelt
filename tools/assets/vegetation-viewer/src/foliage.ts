/**
 * Loading and materials for the vegetation models.
 * Everything a game needs: `loadSpecies`, and `foliageMaterial` / `barkMaterial`, which patch the
 * Lambert material with wind, soft crown shading, light shining through leaves and dithered fading.
 */
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'

export interface Part { geometry: THREE.BufferGeometry; material: THREE.MeshLambertMaterial }
export interface Variant { id: string; height: number; crownRadius: number; triangles: number[]; lods: Part[][]; impostor?: { row: number; size: number } }
export interface Species { id: string; variants: Variant[]; scale: [number, number] }

/** Shared by all vegetation: advance `uTime`, set the wind and the direction towards the sun. */
export const vegetationUniforms = {
  uTime: { value: 0 },
  uWind: { value: new THREE.Vector3(0.8, 0, 0.6) }, // direction * strength (0 calm .. 2 strong)
  uSunDir: { value: new THREE.Vector3(0.4, 0.7, 0.3) },
  uSunColor: { value: new THREE.Color(3, 2.9, 2.6) },
  /** Light that seeps through the crown and keeps its shaded side green instead of black. */
  uLeafFill: { value: new THREE.Color(0.47, 0.52, 0.31) },
}

let manifest: Promise<any> | undefined
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)

export async function loadManifest(base: string) {
  return (manifest ??= fetch(`${base}manifest.json`).then((r) => r.json()))
}

const prepare = (cache: Map<THREE.Material, THREE.MeshLambertMaterial>, src: THREE.MeshStandardMaterial) => {
  let out = cache.get(src)
  if (!out) cache.set(src, (out = src.userData.foliage ? foliageMaterial(src) : barkMaterial(src)))
  return out
}

/** Every named mesh of a file with its finished material. */
export async function loadParts(url: string): Promise<Map<string, Part[]>> {
  const gltf = await loader.loadAsync(url), cache = new Map(), out = new Map<string, Part[]>()
  for (const node of gltf.scene.children) {
    const parts: Part[] = []
    node.traverse((o: any) => { if (o.isMesh) parts.push({ geometry: o.geometry, material: prepare(cache, o.material) }) })
    out.set(node.name, parts)
  }
  return out
}

export async function loadSpecies(base: string, id: string): Promise<Species> {
  const m = (await loadManifest(base)).species[id]
  const parts = await loadParts(base + m.file)
  return {
    id, scale: m.scale,
    variants: m.variants.map((v: any) => ({
      ...v,
      lods: v.nodes.map((name: string) => parts.get(name)!),
    })),
  }
}

const VERT_HEAD = /* glsl */ `
attribute vec3 _wind;        // x sway of the limb, y flutter of the leaf, z phase
uniform float uTime; uniform vec3 uWind;
#ifdef USE_INSTANCING
attribute vec4 aTree;        // xyz colour factor, w fade (0 gone .. 1 solid, negative = the other half of the dither)
varying vec4 vTree;
#endif
`
/** Moves `transformed` in tree space; the phase comes from the place in the world so neighbours differ. */
const WIND = /* glsl */ `
#ifdef USE_INSTANCING
  vec3 origin = instanceMatrix[3].xyz; mat3 toWorld = mat3(instanceMatrix); vTree = aTree;
#else
  vec3 origin = vec3(0.0); mat3 toWorld = mat3(1.0);
#endif
{
  float s2 = dot(toWorld[0], toWorld[0]);
  vec3 w = (uWind * toWorld) / s2;                        // wind in tree space
  float force = length(uWind);
  float gust = 0.6 + 0.4 * sin(uTime * 0.45 - dot(origin.xz, normalize(uWind.xz + 1e-4)) * 0.045);
  float ph = dot(origin.xz, vec2(0.37, 0.53));
  float slow = sin(uTime * 1.1 + ph) * 0.55 + sin(uTime * 1.73 + ph * 1.7 + position.y * 0.25) * 0.3 + 0.55;
  transformed += w * (_wind.x * _wind.x * slow * gust * 0.55);
  float f = uTime * (3.2 + 2.6 * _wind.z) + _wind.z * 40.0 + ph;
  transformed += vec3(sin(f), cos(f * 1.23) * 0.7, sin(f * 0.83 + 2.0)) * (_wind.y * force * gust * 0.045);
}
`
const FADE = /* glsl */ `
#ifdef USE_INSTANCING
  if (abs(vTree.w) < 0.999) {   // interleaved gradient noise: one level fades out exactly where the next fades in
    float dn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    if (vTree.w >= 0.0 ? dn >= vTree.w : dn < 1.0 + vTree.w) discard;
  }
#endif
`
const FRAG_HEAD = /* glsl */ `
#ifdef USE_INSTANCING
varying vec4 vTree;
#endif
`

/** Lambert: leaves and bark hardly shine, and per pixel it costs a fraction of the standard material. */
const matte = (src: THREE.MeshStandardMaterial) => {
  const m = new THREE.MeshLambertMaterial({ name: src.name, map: src.map, normalMap: src.normalMap, normalScale: src.normalScale, vertexColors: true })
  m.userData = { ...src.userData }
  return m
}

function patch(m: THREE.MeshLambertMaterial, foliage: boolean) {
  const uThin = { value: m.userData.translucency ?? 1 } // 1 = leaves of a crown, near 0 = litter on the ground
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, vegetationUniforms, { uThin })
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${VERT_HEAD}`).replace('#include <begin_vertex>', `#include <begin_vertex>\n${WIND}`)
    let f = s.fragmentShader.replace('#include <common>', `#include <common>\n${FRAG_HEAD}uniform vec3 uSunDir; uniform vec3 uSunColor; uniform vec3 uLeafFill; uniform float uThin;`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n#ifdef USE_INSTANCING\n diffuseColor.rgb *= vTree.rgb;\n#endif`)
    if (foliage) {
      f = f.replace('#include <map_fragment>', /* glsl */ `#include <map_fragment>
  {
    // Small mip levels average the gaps away; raise alpha so far crowns stay as dense as near ones.
    vec2 texel = vMapUv * vec2(textureSize(map, 0));
    float lod = max(0.0, 0.5 * log2(max(dot(dFdx(texel), dFdx(texel)), dot(dFdy(texel), dFdy(texel)))));
    diffuseColor.a *= 1.0 + 0.1 * lod;
    // A card seen edge-on would show as a line: let it dissolve.
    vec3 face = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
    diffuseColor.a *= smoothstep(0.06, 0.32, abs(dot(face, normalize(vViewPosition))));
  }`)
        // The normals describe the crown, not the card: a card's back side must not turn them round.
        .replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;', 'float faceDirection = 1.0;'))
        .replace('#include <lights_fragment_end>', /* glsl */ `#include <lights_fragment_end>
  {
    // Sunlight through the leaves, strongest when looking towards the sun; own shadow applies.
    vec3 L = normalize((viewMatrix * vec4(uSunDir, 0.0)).xyz);
    float through = pow(saturate(dot(-L, geometryViewDir) * 0.5 + 0.5), 3.0) * 0.55 + 0.16 * saturate(0.5 - 0.5 * dot(normal, L));
    // three.js has just multiplied the sun's colour by its shadow; reuse that instead of looking it up again.
    float lit = directLight.color.g / max(uSunColor.g, 0.001);
    vec3 leafLight = diffuseColor.rgb * vec3(1.25, 1.2, 0.45);
    reflectedLight.directDiffuse += leafLight * uSunColor * through * lit * 0.42 * uThin;
    // The sky lights the outside; inside the crown the light is green and dim (vertex colour = depth).
    float depthInCrown = saturate(vColor.g * 1.15);
    reflectedLight.indirectDiffuse *= mix(vec3(0.75, 0.9, 0.5), vec3(1.15), depthInCrown);
    reflectedLight.indirectDiffuse += diffuseColor.rgb * uLeafFill * BRDF_Lambert(vec3(1.0)) * 3.0 * uThin;
  }`)
    }
    s.fragmentShader = f.replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\n${FADE}`)
  }
  m.customProgramCacheKey = () => `vegetation-${foliage}`
  return m
}

/**
 * alphaToCoverage writes the leaf's alpha into the canvas, and the page behind would shine through as
 * pale specks. This blending keeps the alpha that is already there and replaces only the colour.
 */
export function keepCanvasOpaque(m: THREE.Material) {
  m.blending = THREE.CustomBlending
  m.blendSrc = THREE.OneFactor; m.blendDst = THREE.ZeroFactor
  m.blendSrcAlpha = THREE.ZeroFactor; m.blendDstAlpha = THREE.OneFactor
}

export function foliageMaterial(src: THREE.MeshStandardMaterial) {
  const m = matte(src)
  m.alphaTest = 0.4; m.side = THREE.DoubleSide; m.transparent = false
  m.alphaToCoverage = true // smooth leaf edges with the browser's own antialiasing; needs antialias: true
  keepCanvasOpaque(m)
  if (m.map) m.map.anisotropy = 4
  m.userData.foliage = true
  return patch(m, true)
}

export function barkMaterial(src: THREE.MeshStandardMaterial) {
  const m = matte(src)
  if (m.map) m.map.anisotropy = 8
  return patch(m, false)
}

/** Shadow pass: same wind, same cut-out leaves. */
export function depthMaterial(map: THREE.Texture | null) {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map, alphaTest: map ? 0.45 : 0, side: THREE.DoubleSide })
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, vegetationUniforms)
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${VERT_HEAD}`).replace('#include <begin_vertex>', `#include <begin_vertex>\n${WIND}`)
  }
  m.customProgramCacheKey = () => `vegetation-depth-${!!map}`
  return m
}
