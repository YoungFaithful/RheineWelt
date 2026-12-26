// Loads roads.glb and markings.glb of a tile and gives every surface kind its material.
// Self-contained: the game can copy this file. What the files are for: docs/contracts/world.md, "Real streets"
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

type Look = { tex: string; metres: number; colour: [number, number, number]; hue: number; bump?: number; order: number; grip: number; joint?: number };
const poly = (dir: string, name: string) => `${dir}/${name}`;
const ASPHALT_OLD = poly('tex-asphalt-worn', 'worn_asphalt');
const ASPHALT = poly('tex-asphalt-patched', 'road_damaged_clean');
const ASPHALT_NEW = poly('tex-asphalt-new', 'clean_asphalt');
const BLOCKS = poly('tex-paving-interlocking', 'interlocking_concrete_pavers');
const SLABS = poly('tex-paving-slabs', 'square_concrete_pavers');
const SETT = poly('tex-cobble-sett', 'cobblestone_floor_08');
const HERRING = poly('tex-paving-herringbone', 'herringbone_pavement');
const LAWN = 'tex-lawn/@';
const GRAVEL = 'tex-compacted-path/@';
const BALLAST = poly('tex-railway-ballast', 'gravel_stones');

/**
 * `colour`: mean colour of the surface in linear light; the texture only gives the structure and `hue` of its tint.
 * `order`: larger is drawn nearer (polygonOffset -order), for surfaces that overlap by 2 cm. `grip`: 1 = dry asphalt.
 */
export const LOOKS: Record<string, Look> = {
  road_asphalt: { tex: ASPHALT, metres: 2.2, colour: [0.088, 0.088, 0.090], hue: 0.15, order: 1, grip: 1 },
  road_asphalt_quiet: { tex: ASPHALT_OLD, metres: 2, colour: [0.115, 0.113, 0.110], hue: 0.2, order: 1, grip: 1 },
  road_paving: { tex: BLOCKS, metres: 1.8, colour: [0.24, 0.225, 0.205], hue: 0.3, order: 1, grip: 0.95 },
  road_concrete: { tex: ASPHALT_NEW, metres: 2.1, colour: [0.27, 0.26, 0.24], hue: 0.2, order: 1, grip: 0.95 },
  road_sett: { tex: SETT, metres: 2, colour: [0.17, 0.165, 0.155], hue: 0.3, order: 1, grip: 0.85 },
  road_gravel: { tex: GRAVEL, metres: 2, colour: [0.33, 0.29, 0.225], hue: 0.5, order: 1, grip: 0.7 },
  road_earth: { tex: GRAVEL, metres: 2, colour: [0.20, 0.155, 0.105], hue: 0.5, order: 1, grip: 0.65 },
  gutter_sett: { tex: SETT, metres: 1.3, colour: [0.15, 0.147, 0.14], hue: 0.25, order: 2, grip: 0.85 },
  gutter_concrete: { tex: ASPHALT_NEW, metres: 2.1, colour: [0.25, 0.243, 0.225], hue: 0.2, order: 2, grip: 0.95, joint: 0.5 },
  kerb: { tex: ASPHALT_NEW, metres: 2.1, colour: [0.31, 0.305, 0.29], hue: 0.15, order: 3, grip: 0.95, joint: 1 },
  pave_blocks: { tex: SLABS, metres: 1.35, colour: [0.225, 0.215, 0.20], hue: 0.25, order: 1, grip: 0.95 },
  pave_slabs: { tex: SLABS, metres: 1.8, colour: [0.265, 0.255, 0.235], hue: 0.25, order: 1, grip: 0.95 },
  verge_grass: { tex: LAWN, metres: 2, colour: [0.105, 0.112, 0.052], hue: 0.5, order: 1, grip: 0.6 },
  bank_grass: { tex: LAWN, metres: 2, colour: [0.1, 0.112, 0.05], hue: 0.5, order: 1, grip: 0.6 },
  bank_paved: { tex: SLABS, metres: 1.35, colour: [0.235, 0.225, 0.208], hue: 0.25, order: 1, grip: 0.95 },
  drive_asphalt: { tex: ASPHALT_NEW, metres: 2.1, colour: [0.10, 0.10, 0.10], hue: 0.2, order: 1, grip: 1 },
  drive_concrete: { tex: ASPHALT_NEW, metres: 2.1, colour: [0.27, 0.26, 0.24], hue: 0.2, order: 1, grip: 0.95 },
  drive_paving: { tex: HERRING, metres: 2, colour: [0.22, 0.20, 0.18], hue: 0.3, order: 1, grip: 0.95 },
  drive_sett: { tex: SETT, metres: 2, colour: [0.17, 0.165, 0.155], hue: 0.3, order: 1, grip: 0.85 },
  drive_gravel: { tex: GRAVEL, metres: 2, colour: [0.33, 0.29, 0.225], hue: 0.5, order: 1, grip: 0.7 },
  path_paving: { tex: HERRING, metres: 2, colour: [0.22, 0.205, 0.185], hue: 0.3, order: 1, grip: 0.95 },
  path_asphalt: { tex: ASPHALT_NEW, metres: 2.1, colour: [0.105, 0.104, 0.10], hue: 0.2, order: 1, grip: 1 },
  path_concrete: { tex: ASPHALT_NEW, metres: 2.1, colour: [0.27, 0.26, 0.24], hue: 0.2, order: 1, grip: 0.95 },
  path_sett: { tex: SETT, metres: 2, colour: [0.17, 0.165, 0.155], hue: 0.3, order: 1, grip: 0.85 },
  path_gravel: { tex: GRAVEL, metres: 2, colour: [0.33, 0.29, 0.225], hue: 0.5, order: 1, grip: 0.7 },
  path_earth: { tex: GRAVEL, metres: 2, colour: [0.20, 0.155, 0.105], hue: 0.5, order: 1, grip: 0.65 },
  tram_bed: { tex: SETT, metres: 1.6, colour: [0.15, 0.147, 0.14], hue: 0.25, order: 1, grip: 0.9 },
  ballast: { tex: BALLAST, metres: 1.6, colour: [0.13, 0.115, 0.10], hue: 0.4, order: 1, grip: 0.5 },
};

const NOISE = /* glsl */ `
float rh(vec2 p){ return fract(sin(dot(p, vec2(12.98, 78.23))) * 43758.5); }
float rn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(rh(i), rh(i+vec2(1,0)), f.x), mix(rh(i+vec2(0,1)), rh(i+vec2(1,1)), f.x), f.y); }`;

/** Dirt mask (uv1.x), soft edges (uv1.y), slow tone changes against tiling, joints between kerb stones. */
function dress(m: THREE.MeshStandardMaterial, joint = 0, look?: { l: Look; mean: THREE.Vector3 }) {
  m.onBeforeCompile = (s) => {
    if (look) Object.assign(s.uniforms, { uMean: { value: look.mean }, uCol: { value: new THREE.Vector3(...look.l.colour) }, uHue: { value: look.l.hue } });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 uv1; varying vec2 vMask; varying vec3 vW; varying vec2 vM;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMask = uv1; vW = position; vM = uv;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vMask; varying vec3 vW; varying vec2 vM;\n${look ? 'uniform vec3 uMean; uniform vec3 uCol; uniform float uHue;' : ''}\n${NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        ${look ? `{ vec3 t = diffuseColor.rgb / uMean; diffuseColor.rgb = uCol * mix(vec3(dot(t, vec3(.33))), t, uHue); }` : ''}
        { float slow = rn(vW.xz * .33) * .6 + rn(vW.xz * 1.7) * .4;
          diffuseColor.rgb *= .82 + .36 * slow;
          float dirt = vMask.x * (.55 + .9 * rn(vW.xz * vec2(5., 5.)) * rn(vW.xz * 1.3 + 7.));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.055, .048, .036), clamp(dirt, 0., 1.) * .62);
          ${joint ? `float j = abs(fract(vM.y / ${joint.toFixed(2)}) - .5) * ${joint.toFixed(2)}; j = ${(joint / 2).toFixed(3)} - j; float w = fwidth(vM.y);
          diffuseColor.rgb *= mix(1., .45, (1. - smoothstep(.004, .004 + max(w, .004), j)) * clamp(.02 / max(w, .001), 0., 1.));
          diffuseColor.rgb *= .88 + .24 * rh(vec2(floor(vM.y / ${joint.toFixed(2)} + .5), 3.));` : ''}
          ${m.transparent ? 'diffuseColor.a *= smoothstep(.15, .85, vMask.y + (rn(vW.xz * 9.) - .5) * .7);' : ''} }`)
      // dry stone and asphalt: no wet shine at flat angles
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.specularColor *= .35; material.specularColorBlended *= .35; material.specularF90 = .3;');
  };
  m.customProgramCacheKey = () => `road${joint}${m.transparent}${!!look}`;
}

/** Mean colour of a texture in linear light. */
function meanOf(t: THREE.Texture) {
  const c = new OffscreenCanvas(64, 64).getContext('2d')!;
  c.drawImage(t.image as HTMLImageElement, 0, 0, 64, 64);
  const d = c.getImageData(0, 0, 64, 64).data, v = new THREE.Vector3(), q = new THREE.Color();
  for (let i = 0; i < d.length; i += 4) { q.setRGB(d[i]! / 255, d[i + 1]! / 255, d[i + 2]! / 255, THREE.SRGBColorSpace); v.x += q.r; v.y += q.g; v.z += q.b; }
  return v.divideScalar(d.length / 4);
}

export async function loadLooks(cand: string, marks: string, files: Record<string, string>, anisotropy: number) {
  const tl = new THREE.TextureLoader();
  const cache = new Map<string, Promise<THREE.Texture>>();
  const tex = (url: string, srgb: boolean, metres = 1) => {
    const k = url + metres;
    if (!cache.has(k)) cache.set(k, tl.loadAsync(url).then((t) => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = anisotropy;
      t.repeat.set(1 / metres, 1 / metres);
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      return t;
    }));
    return cache.get(k)!;
  };
  const out = new Map<string, THREE.Material>();
  const make = async (kind: string, l: Look, fade: boolean) => {
    const stem = files[l.tex] ?? l.tex;
    const [map, normalMap] = await Promise.all([tex(`${cand}/${stem}_diff_1k.jpg`, true, l.metres), tex(`${cand}/${stem}_nor_gl_1k.jpg`, false, l.metres)]);
    const m = new THREE.MeshStandardMaterial({ map, normalMap, roughness: 0.95, transparent: fade, depthWrite: !fade });
    m.normalScale.setScalar(l.bump ?? 0.8);
    m.polygonOffset = true;
    m.polygonOffsetFactor = m.polygonOffsetUnits = -l.order;
    m.name = kind;
    dress(m, l.joint, { l, mean: meanOf(map) });
    out.set(kind, m);
  };
  await Promise.all(Object.entries(LOOKS).flatMap(([k, l]) => (k.startsWith('path_') ? [make(k, l, false), make(`${k}_edge`, l, true)] : [make(k, l, false)])));
  out.set('rail', new THREE.MeshStandardMaterial({ color: 0x6b645c, metalness: 0.6, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
  // grooved rail set flush into the road: uv0.x runs across it in metres
  const groove = new THREE.MeshStandardMaterial({ color: 0x6f6a64, metalness: 0.5, roughness: 0.55, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  groove.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying float vX;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvX = uv.x;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vX;').replace('#include <color_fragment>', '#include <color_fragment>\nif (vX > .085 && vX < .115) diffuseColor.rgb *= .06;');
  };
  out.set('tram_rail', groove);
  out.set('sleeper', new THREE.MeshStandardMaterial({ color: 0x8d8a83, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  for (const n of ['line', 'area', 'bicycle', 'thirty', 'arrow_left', 'arrow_right', 'arrow_straight', 'arrow_straightright']) {
    const map = await tex(`${marks}/${n}.png`, true);
    if (n === 'line') map.repeat.set(1, 0.25);
    if (n === 'area') map.repeat.set(0.5, 0.5);
    const m = new THREE.MeshStandardMaterial({ map, transparent: true, depthWrite: false, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    dress(m);
    out.set(`mark_${n}`, m);
  }
  return out;
}

export async function loadRoadTile(base: string, looks: Map<string, THREE.Material>) {
  const g = new THREE.Group();
  for (const f of ['roads.glb', 'markings.glb']) {
    const s = await new GLTFLoader().loadAsync(`${base}/${f}`);
    for (const o of [...s.scene.children] as THREE.Mesh[]) {
      const kind = o.userData.kind as string;
      const m = looks.get(kind);
      if (!m) { console.warn('no material for', kind); continue; }
      o.material = m;
      o.receiveShadow = true;
      o.renderOrder = f === 'markings.glb' ? 3 : (m as THREE.MeshStandardMaterial).transparent ? 2 : 1;
      g.add(o);
    }
  }
  return g;
}
