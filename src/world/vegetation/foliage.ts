/**
 * Loading and materials for the vegetation models.
 * Everything a game needs: `loadSpecies`, and `foliageMaterial` / `barkMaterial`, which patch the
 * Lambert material with wind, soft crown shading, light shining through leaves and dithered fading.
 */
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { DECIDUOUS, LEAF_YEAR, leaf, winter } from '../season'
import type { VariantInfo, VegetationManifest } from './pick-tree'
import { barkTone, VARY_BARK, VARY_FRAG_HEAD, VARY_HEAD, VARY_LEAF, VARY_VERTEX, varied } from './variety'

export interface Part { geometry: THREE.BufferGeometry; material: THREE.MeshLambertMaterial }
export interface Variant extends VariantInfo { lods: Part[][] }
export interface Species { id: string; variants: Variant[] }

/** Shared by all vegetation: advance `uTime`, set the wind and the direction towards the sun. */
export const vegetationUniforms = {
  uTime: { value: 0 },
  uWinter: winter,
  uYear: leaf,
  uWind: { value: new THREE.Vector3(0.8, 0, 0.6) }, // direction * strength (0 calm .. 2 strong)
  uSunDir: { value: new THREE.Vector3(0.4, 0.7, 0.3) },
  uSunColor: { value: new THREE.Color(3, 2.9, 2.6) },
  /** Light that seeps through the crown and keeps its shaded side green instead of black. */
  uLeafFill: { value: new THREE.Color(0.47, 0.52, 0.31) },
}

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)

export async function loadManifest(base: string): Promise<VegetationManifest> {
  const r = await fetch(`${base}manifest.json`)
  if (!r.ok || !(r.headers.get('content-type') ?? '').includes('json')) throw new Error(`${base}manifest.json: not found`)
  return r.json() as Promise<VegetationManifest>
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

export async function loadSpecies(base: string, id: string, manifest: VegetationManifest): Promise<Species> {
  const m = manifest.species[id]!
  const parts = await loadParts(base + m.file)
  // read when the program is built, which is later
  for (const list of parts.values()) for (const p of list) p.material.userData.turns = DECIDUOUS.has(id)
  return { id, variants: m.variants.map((v) => ({ ...v, lods: v.nodes.map((name) => parts.get(name)!) })) }
}

/**
 * How a plant gives way to the wind, metres at its top; also for the far cards, so that nothing jumps where they take over.
 * Gusts run over the land with the wind; each plant has its own moment, pace and stiffness, large ones are slower.
 * `size` 1 = as modelled (about 20 m). Bare crowns catch little wind.
 */
export const SWAY = /* glsl */ `
uniform float uTime; uniform vec3 uWind; uniform float uWinter;
float plantGust(vec3 at) {
  float run = dot(at.xz, vec2(0.8, 0.6)) - uTime * 7.0; // the wind keeps its direction (weather/index.ts)
  float side = dot(at.xz, vec2(-0.6, 0.8));
  return 0.62 + 0.25 * sin(run * 0.062 + sin(side * 0.031) * 1.4) + 0.13 * sin(run * 0.151 + side * 0.043);
}
vec3 plantSway(vec3 at, float size, float limb) {
  vec3 own = fract(sin(vec3(dot(at.xz, vec2(12.9898, 78.233)), dot(at.xz, vec2(39.346, 11.135)), dot(at.xz, vec2(73.156, 52.235)))) * 43758.5453);
  float force = length(uWind), pace = 1.35 / sqrt(clamp(size, 0.2, 1.6)) * (0.85 + 0.3 * own.x), t = uTime * pace + own.y * 6.2832;
  float most = 0.2 * pow(force, 1.35) * clamp(size, 0.15, 1.3) * (0.7 + 0.6 * own.z) * mix(1.0, 0.45, uWinter);
  float along = 0.45 + 0.4 * sin(t - limb) + 0.2 * sin(t * 1.61 - limb * 1.7 + 1.0);
  float across = 0.22 * sin(t * 0.83 - limb * 1.3 + 2.0);
  return (vec3(0.8, 0.0, 0.6) * along + vec3(-0.6, 0.0, 0.8) * across) * (most * plantGust(at));
}
`

const VERT_HEAD = /* glsl */ `
attribute vec3 _wind;        // x sway of the limb, y flutter of the leaf, z phase
${SWAY}
varying vec3 vPlant;         // its colour factor: its own number for the year's colours
#ifdef USE_INSTANCING
attribute vec4 aTree;        // xyz colour factor, w fade (0 gone .. 1 solid, negative = the other half of the dither, 2 = solid and withered: greyer than the picture)
varying vec4 vTree;
attribute vec3 aStem;        // a street tree pruned up: lowest leaf, where it goes, top (model space); top 0 = as modelled
#endif
`
/** Moves `transformed` in tree space; the phase comes from the place in the world so neighbours differ. */
const WIND = /* glsl */ `
  vPlant = vec3(1.0);
#ifdef USE_INSTANCING
  vPlant = aTree.rgb;
  vec3 origin = instanceMatrix[3].xyz; mat3 toWorld = mat3(instanceMatrix); vTree = aTree;
  if (aStem.z > 0.0) transformed.y = position.y < aStem.x ? position.y * aStem.y / max(aStem.x, 0.01) : aStem.y + (position.y - aStem.x) * (aStem.z - aStem.y) / (aStem.z - aStem.x);
#else
  vec3 origin = vec3(0.0); mat3 toWorld = mat3(1.0);
#endif
{
  float s2 = dot(toWorld[0], toWorld[0]);
  float bend = _wind.x * _wind.x;
  // limbs answer one after the other, not the whole crown at once; what grows together stays together
  float limb = (dot(position, vec3(0.31, 0.06, 0.23)) + _wind.x) * smoothstep(0.0, 0.5, _wind.x);
  transformed += (plantSway(origin, sqrt(s2), limb) * toWorld) / s2 * bend;
  float f = uTime * (2.0 + 1.6 * _wind.z) + _wind.z * 40.0 + dot(origin.xz, vec2(0.37, 0.53));
  transformed += vec3(sin(f), cos(f * 1.23) * 0.7, sin(f * 0.83 + 2.0)) * (_wind.y * length(uWind) * plantGust(origin) * mix(0.035, 0.012, uWinter));
}
`
const FADE = /* glsl */ `
#ifdef USE_INSTANCING
  // a branch right in front of the lens dissolves
  if (interleaved(gl_FragCoord.xy) >= smoothstep(0.6, 2.4, vViewPosition.z)) discard;
  if (abs(vTree.w) < 0.999) {   // interleaved gradient noise: one level fades out exactly where the next fades in
    float dn = interleaved(gl_FragCoord.xy);
    float keep = min(1.0, 2.0 * abs(vTree.w)); // the finer level stays whole until the coarser one is, so no sky shows through the pattern
    if (vTree.w >= 0.0 ? dn >= keep : dn < 1.0 - keep) discard;
  }
#endif
`
/**
 * Leaves fade clump by clump: a share of the leaf picture drops out, chosen per spot of the picture
 * and not per screen pixel. A screen pattern shows as a grid of dots at the outline of a crown
 * (partial coverage does too: the graphics card spreads it in a fixed grid).
 */
export const thinOut = (uv: string, seed: string, keep: string) => /* glsl */ `
  {
    float keep = ${keep};
    if (keep < 0.999) {
      vec3 q = fract(vec3(floor(${uv}), dot(${seed}, vec3(17.3, 31.7, 11.9))).xyx * 0.1031);
      q += dot(q, q.yzx + 33.33 + dot(${seed}, vec3(3.1, 5.7, 7.3)));
      if (fract((q.x + q.y) * q.z) >= keep) discard;
    }
  }
`
/** Leaves right in front of the lens thin out the same way. */
const LEAF_FADE = `
#ifdef USE_INSTANCING
${thinOut('vMapUv * 40.0', 'vTree.rgb', 'min(min(2.0 * abs(vTree.w), 1.0), mix(0.06, 1.0, smoothstep(1.0, 4.4, vViewPosition.z)))')}
#endif
`
/** Thin twigs are blended, not cut: they fade by getting paler, one level as much as the other gets darker. */
const SOFT_FADE = `
#ifdef USE_INSTANCING
  diffuseColor.a *= min(min(abs(vTree.w), 1.0), mix(0.06, 1.0, smoothstep(1.0, 4.4, vViewPosition.z)));
#endif
  diffuseColor.a = min(diffuseColor.a, 1.0);
  if (diffuseColor.a < 0.012) discard;
`
/** Few leaves in April and in November. */
const FEWER = thinOut('vMapUv * 40.0', 'vPlant', 'uTurns > 0.5 ? uYear.z : 1.0')
const FRAG_HEAD = /* glsl */ `
#ifdef USE_INSTANCING
varying vec4 vTree;
#endif
float interleaved(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
`

/**
 * The light loop with `sunReach` = the sun's green after its shadow. With cascaded shadows
 * (three.js CSM, set up by look.ts) the loop runs once per cascade and only one of them carries the
 * shadow at this spot, so the value has to be picked up inside the loop.
 */
export function sunReachingLeaf(): string {
  const mark = 'directLight.color = mix( prevColor, directLight.color, shouldFadeLastCascade ? ratio : 1.0 );'
  const chunk = THREE.ShaderChunk.lights_fragment_begin
  return `float sunReach = uSunColor.g;\n${chunk.includes(mark) ? chunk.replace(mark, `${mark}\n sunReach = directLight.color.g;`) : `${chunk}\n#if NUM_DIR_LIGHTS > 0\n sunReach = directLight.color.g;\n#endif`}`
}

/** Lambert: leaves and bark hardly shine, and per pixel it costs a fraction of the standard material. */
const matte = (src: THREE.MeshStandardMaterial) => {
  const m = new THREE.MeshLambertMaterial({ name: src.name, map: src.map, normalMap: src.normalMap, normalScale: src.normalScale, vertexColors: true })
  m.userData = { ...src.userData }
  return m
}

function patch(m: THREE.MeshLambertMaterial, foliage: boolean) {
  const leafyFace = m.name === 'hedge_face' // the closed picture of leaves behind the loose ones
  const uThin = { value: m.userData.translucency ?? (leafyFace ? 0.45 : 1) } // 1 = leaves of a crown, near 0 = litter on the ground
  const vary = varied(), soft = !!m.userData.soft
  const uTone = { value: new THREE.Vector3(...barkTone(m.name)) }, uHedge = { value: m.name.startsWith('hedge') ? 1 : 0 }
  m.onBeforeCompile = (s) => {
    const uTurns = { value: m.userData.turns ? 1 : 0 } // its leaves follow the year (season.ts)
    Object.assign(s.uniforms, vegetationUniforms, { uThin, uTurns }, vary && { uTone, uHedge })
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${VERT_HEAD}${vary ? VARY_HEAD : ''}`).replace('#include <begin_vertex>', `#include <begin_vertex>\n${WIND}${vary ? VARY_VERTEX : ''}`)
    let f = s.fragmentShader.replace('#include <common>', `#include <common>\n${FRAG_HEAD}uniform vec3 uSunDir; uniform vec3 uSunColor; uniform vec3 uLeafFill; uniform float uThin;`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n#ifdef USE_INSTANCING\n diffuseColor.rgb *= ${soft ? 'vec3(dot(vTree.rgb, vec3(0.3)))' : 'vTree.rgb'};\n if (vTree.w > 1.5) diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1))), diffuseColor.rgb, 0.45);\n#endif`)
    if (vary) {
      f = f.replace('#include <common>', `#include <common>\nuniform float uWinter;${foliage ? '' : ' uniform float uTurns;'} ${VARY_FRAG_HEAD}`)
      // behind what the plant's own number does to it
      if (!soft) f = f.replace('#include <normal_fragment_begin>', `${foliage || leafyFace ? VARY_LEAF : VARY_BARK}\n#include <normal_fragment_begin>`)
    }
    if (foliage) {
      f = f.replace('#include <common>', `#include <common>\nvarying vec3 vPlant; uniform vec3 uYear; uniform float uTurns; ${LEAF_YEAR}`)
        .replace('#include <color_fragment>', `#include <color_fragment>\n if (uTurns > 0.5) diffuseColor.rgb = leafYear(diffuseColor.rgb, fract(dot(vPlant, vec3(17.3, 31.7, 11.9))), uYear);`)
      f = f.replace('#include <map_fragment>', /* glsl */ `#include <map_fragment>
  {
    // Small mip levels average the gaps away; raise alpha so far crowns stay as dense as near ones.
    vec2 texel = vMapUv * vec2(textureSize(map, 0));
    float lod = max(0.0, 0.5 * log2(max(dot(dFdx(texel), dFdx(texel)), dot(dFdy(texel), dFdy(texel)))));
    diffuseColor.a *= 1.0 + ${soft ? '0.0' : '0.1'} * lod;
    // A card seen edge-on would show as a line: let it dissolve.
    vec3 face = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
    diffuseColor.a *= smoothstep(${soft ? '0.0, 0.18' : '0.06, 0.32'}, abs(dot(face, normalize(vViewPosition))));
  }`)
        // The normals describe the crown, not the card: a card's back side must not turn them round.
        .replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;', 'float faceDirection = 1.0;'))
    }
    if (foliage || leafyFace) {
      f = f.replace('#include <lights_fragment_begin>', () => sunReachingLeaf())
        .replace('#include <lights_fragment_end>', /* glsl */ `#include <lights_fragment_end>
  {
    // Sunlight through the leaves, strongest when looking towards the sun; own shadow applies.
    vec3 L = normalize((viewMatrix * vec4(uSunDir, 0.0)).xyz);
    float through = pow(saturate(dot(-L, geometryViewDir) * 0.5 + 0.5), 3.0) * 0.55 + 0.16 * saturate(0.5 - 0.5 * dot(normal, L));
    float lit = sunReach / max(uSunColor.g, 0.001);
    vec3 leafLight = diffuseColor.rgb * vec3(1.25, 1.2, 0.45);
    reflectedLight.directDiffuse += leafLight * uSunColor * through * lit * 0.42 * uThin;
    // The sky lights the outside; inside the crown the light is green and dim (vertex colour = depth).
    float depthInCrown = saturate(vColor.g * 1.15);
    reflectedLight.indirectDiffuse *= mix(vec3(0.75, 0.9, 0.5), vec3(1.15), depthInCrown);
    reflectedLight.indirectDiffuse += diffuseColor.rgb * uLeafFill * BRDF_Lambert(vec3(1.0)) * 3.0 * uThin;
  }`)
    }
    s.fragmentShader = foliage
      ? f.replace('#include <alphatest_fragment>', soft ? SOFT_FADE : `#include <alphatest_fragment>\n${FEWER}${LEAF_FADE}`)
      : f.replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\n${FADE}`)
  }
  m.customProgramCacheKey = () => `vegetation-${foliage}-${leafyFace}${vary ? '-varied' : ''}${soft ? '-soft' : ''}`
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

/** Twigs, thinner than a pixel from a few metres on: blended with what is behind them. Cut out, they would be a grain of dots. */
export function twigsMaterial(src: THREE.MeshStandardMaterial) {
  const m = matte(src)
  m.side = THREE.DoubleSide; m.transparent = true; m.depthWrite = false; m.forceSinglePass = true
  m.alphaTest = 0.012 // above 0 also for the shadow pass, which takes over this number (forest.ts, onBeforeShadow)
  m.blending = THREE.CustomBlending
  m.blendSrc = THREE.SrcAlphaFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor
  m.blendSrcAlpha = THREE.ZeroFactor; m.blendDstAlpha = THREE.OneFactor
  if (m.map) m.map.anisotropy = 4
  Object.assign(m.userData, { foliage: true, soft: true })
  return patch(m, true)
}

export function barkMaterial(src: THREE.MeshStandardMaterial) {
  const m = matte(src)
  if (m.map) m.map.anisotropy = 8
  return patch(m, false)
}

/** How much of a leaf's picture casts a shadow. */
export const LEAF_CUT = 0.45
/** Shadow pass: same wind, same cut-out leaves. */
export function depthMaterial(map: THREE.Texture | null, cut = LEAF_CUT) {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map, alphaTest: map ? cut : 0, side: THREE.DoubleSide })
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, vegetationUniforms)
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${VERT_HEAD}`).replace('#include <begin_vertex>', `#include <begin_vertex>\n${WIND}`)
  }
  m.customProgramCacheKey = () => `vegetation-depth-${!!map}`
  return m
}
