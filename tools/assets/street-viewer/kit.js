// Loads the street kit with ONE shared set of materials, draws models as instances.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
const loader = new GLTFLoader();
// thin wire fades away in the smaller texture levels: raise the alpha with the level, so chain-link and spokes stay visible
const keepThin = (m) => { m.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
  { vec2 tx = vMapUv * vec2(textureSize(map, 0)); float lv = max(0., .5 * log2(max(dot(dFdx(tx), dFdx(tx)), dot(dFdy(tx), dFdy(tx))))); diffuseColor.a *= 1. + lv * .4; }`); }; return m; };
export async function loadKit(base = '/street/', aniso = 8) {
  const manifest = await (await fetch(base + 'manifest.json')).json();
  const byId = new Map(manifest.models.map((m) => [m.id, m]));
  const TL = new THREE.TextureLoader();
  const tex = async (f, srgb) => { const t = await TL.loadAsync(base + 'textures/' + f); t.flipY = false; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
  const [color, orm, normal, signs, prints, cutout, decals] = await Promise.all([tex('kit_color.jpg', 1), tex('kit_orm.jpg'), tex('kit_normal.jpg'), tex('signs.jpg', 1), tex('prints.jpg', 1), tex('cutout.png', 1), tex('decals.png', 1)]);
  const S = (o) => new THREE.MeshStandardMaterial({ vertexColors: true, ...o });
  const materials = {
    'street-kit': S({ map: color, roughnessMap: orm, metalnessMap: orm, normalMap: normal, normalScale: new THREE.Vector2(0.8, 0.8), aoMap: orm, metalness: 1, roughness: 1 }),
    'street-signs': S({ map: signs, roughness: 0.42 }), 'street-prints': S({ map: prints, roughness: 0.55 }),
    'street-cutout': keepThin(S({ map: cutout, alphaTest: 0.35, roughness: 0.6 })),
    'street-decal': S({ map: decals, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, roughness: 0.85 }),
    'street-glass': new THREE.MeshPhysicalMaterial({ color: 0xcfe0db, transparent: true, opacity: 0.2, roughness: 0.06, side: THREE.DoubleSide, depthWrite: false }),
    // one material for every light source: grey glass by day, unlit and bright at night
    'street-glow': new THREE.MeshBasicMaterial({ vertexColors: true }),
  };
  const cache = new Map();
  async function parts(id, level = 'near') {
    const m = byId.get(id); if (!m) throw new Error('no model ' + id);
    const f = m.files[level] ?? m.files.near;
    if (!cache.has(f)) cache.set(f, loader.loadAsync(base + f).then((g) => { const out = []; g.scene.traverse((o) => { if (o.isMesh) out.push({ geometry: o.geometry, material: materials[o.material.name] }); }); return out; }));
    return cache.get(f);
  }
  /** items: [{ model, x, y?, z, r?, s?, sx?, tint? }] -> group with one InstancedMesh per part */
  async function place(items, level = 'near') {
    const by = new Map(); for (const i of items) { if (!by.has(i.model)) by.set(i.model, []); by.get(i.model).push(i); }
    const g = new THREE.Group(), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0); let tris = 0, calls = 0;
    for (const [id, list] of by) for (const p of await parts(id, level)) {
      const im = new THREE.InstancedMesh(p.geometry, p.material, list.length);
      list.forEach((i, k) => { const s = i.s ?? 1; im.setMatrixAt(k, M.compose(new THREE.Vector3(i.x, i.y ?? 0, i.z), Q.setFromAxisAngle(Y, i.r ?? 0), new THREE.Vector3((i.sx ?? 1) * s, s, s))); if (p.material === materials['street-kit']) { const v = i.tint ?? 0.9 + 0.16 * (((i.x * 7.31 + i.z * 3.17) % 1 + 1) % 1); im.setColorAt(k, new THREE.Color(v, v, v * 0.985)); } });
      const flat = p.material.name === 'x' || p.material === materials['street-decal'], see = p.material === materials['street-glass'] || p.material === materials['street-glow'];
      im.castShadow = !flat && !see; im.receiveShadow = !see; im.frustumCulled = false; if (flat) im.renderOrder = 1; g.add(im); tris += (p.geometry.index.count / 3) * list.length; calls++;
    }
    g.userData = { tris, calls }; return g;
  }
  const setNight = (on, k = 5) => { materials['street-glow'].color.setScalar(on ? k : 0.75); materials['street-glass'].opacity = on ? 0.07 : 0.2; };
  setNight(false);
  return { manifest, byId, materials, parts, place, setNight };
}
