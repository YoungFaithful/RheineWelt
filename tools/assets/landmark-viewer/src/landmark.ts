// Draws a landmark made by tools/bake/landmarks/build.py. The game can copy this one file.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export type Manifest = {
  name: string; anchor: [number, number, number]; replaces: string[]; farDistance: number;
  files: Record<string, { triangles: number }>; materials: Record<string, { textures: string | null }>;
  lights: { kind: string; position: number[]; target: number[]; strength: number }[];
  /** Street kit models standing on the site; heading = compass direction of the model's front (-z). */
  /** Water outlines of the map that the model brings itself. */
  mapWaterModelled?: string[];
  placements?: { model: string; position: [number, number, number]; heading: number }[];
};

/** Window panes: uv runs 0..1 (x 4096) across one window, vertex colour = its light at night. */
function glassMaterial(night: { value: number }) {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.05, vertexColors: true });
  mat.onBeforeCompile = (s) => {
    s.uniforms.uNight = night;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 pane; varying vec2 vPane;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvPane = pane / 4096.;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uNight; varying vec2 vPane;\nvec3 lamp;')
      .replace('#include <color_fragment>', `
        lamp = vColor.rgb;
        float side = abs(vPane.x - .5) * 2., drape = smoothstep(.50, .62, side) * (.82 + .18 * sin(vPane.x * 95.));
        vec3 room = mix(vec3(.030, .027, .024), vec3(.055, .045, .036), smoothstep(.75, .1, vPane.y));
        diffuseColor.rgb = mix(room, vec3(.17, .155, .135), drape);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += lamp * uNight * 1.5 * mix(.55 + .7 * smoothstep(.1, .8, vPane.y), .55, drape);`)
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.specularColor = vec3(.10); material.specularColorBlended = vec3(.10);');
  };
  return mat;
}

/** Pool water: ripples, seen through; `lit` = underwater lights on. Summer water is clearer than the green winter water. */
export const poolLit = { value: 0 };
function waterMaterial(summer: boolean) {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, opacity: summer ? 0.5 : 0.93, roughness: 0.06, depthWrite: false });
  mat.onBeforeCompile = (s) => {
    s.uniforms.uLit = poolLit;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = (modelMatrix * vec4(position, 1.)).xyz;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vW; uniform float uLit;
        float wh(vec2 p){ return fract(sin(dot(p, vec2(12.98, 78.23))) * 43758.5); }
        float wn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(wh(i), wh(i+vec2(1,0)), f.x), mix(wh(i+vec2(0,1)), wh(i+vec2(1,1)), f.x), f.y); }
        float wave(vec2 p){ return wn(p * 1.3) * .6 + wn(p * 3.1 + 7.) * .3 + wn(p * 7. + 3.) * .1; }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        vec2 g = vec2(wave(vW.xz + vec2(.05, 0.)) - wave(vW.xz - vec2(.05, 0.)), wave(vW.xz + vec2(0., .05)) - wave(vW.xz - vec2(0., .05)));
        normal = normalize(normal + (viewMatrix * vec4(-g.x, 0., -g.y, 0.)).xyz * ${summer ? '.55' : '.12'});`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += vec3(.02, .30, .36) * uLit * (.55 + .7 * wave(vW.xz * .8));`);
  };
  return mat;
}

/** `mats`: the house materials (render, concrete, slate, tiles, clinker, brick, trim) as loaded for the generated houses. */
export async function loadLandmark(base: string, mats: Record<string, THREE.Material>, night: { value: number }) {
  const info: Manifest = await (await fetch(`${base}/manifest.json`)).json();
  const loader = new GLTFLoader(), glass = glassMaterial(night), water = [waterMaterial(false), waterMaterial(true)];
  const level = async (files: string[]) => {
    const g = new THREE.Group();
    for (const f of files) {
      const gltf = await loader.loadAsync(`${base}/${f}`);
      for (const o of [...gltf.scene.children] as THREE.Mesh[]) {
        const name = (o.material as THREE.Material).name;
        if (name === 'glass') { o.geometry.setAttribute('pane', o.geometry.getAttribute('uv')); o.material = glass; }
        else if (name === 'water') { o.material = water[+o.name.startsWith('summer')]; o.userData.water = true; }
        else o.material = mats[info.materials[name]?.textures ?? 'trim'];
        o.castShadow = !o.userData.water;
        o.receiveShadow = true;
        g.add(o);
      }
    }
    g.position.set(...info.anchor);
    return g;
  };
  const all = Object.keys(info.files);
  return { info, near: await level(all.filter((f) => f.endsWith('.glb') && !f.endsWith('far.glb'))), far: await level(all.filter((f) => f.endsWith('far.glb'))) };
}

/** Street kit models at the manifest's placements, one instanced mesh per model part. */
export async function loadPlacements(kit: string, list: NonNullable<Manifest['placements']>, anchor: number[]) {
  const group = new THREE.Group(), loader = new GLTFLoader();
  group.position.set(-anchor[0], -anchor[1], -anchor[2]); // positions are world metres, the parent stands at the anchor
  for (const id of new Set(list.map((p) => p.model))) {
    const at = list.filter((p) => p.model === id), gltf = await loader.loadAsync(`${kit}/models/${id}.glb`);
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const im = new THREE.InstancedMesh(m.geometry, m.material, at.length);
      at.forEach((p, i) => im.setMatrixAt(i, new THREE.Matrix4().makeRotationY((-p.heading * Math.PI) / 180).setPosition(...p.position).multiply(m.matrixWorld)));
      im.castShadow = im.receiveShadow = true;
      im.frustumCulled = false;
      group.add(im);
    });
  }
  return group;
}
