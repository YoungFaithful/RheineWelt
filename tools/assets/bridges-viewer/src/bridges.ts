// Loads the output of tools/bake/bridges.py. Self-contained: the game can copy this file. The files: docs/contracts/world.md, "Bridges, flyover, underpasses and passages"
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export type Carve = { structure: string; buildings: string[]; centre: [number, number]; along: [number, number]; half: [number, number]; y: [number, number] };
export type TerrainEdit = { points: [number, number, number, number][]; replaces: { id: string }[]; hideRoadTriangles: { polygons: [number, number][][] }; settleRoads: { minDrop: number; radius: number; keep: [number, number][] } };

/** [colour, roughness, metalness, texture folder or null, streaks 0..1] */
const PARTS: Record<string, [number, number, number, 'concrete' | 'brick' | null, number]> = {
  concrete: [0x9c978c, 0.95, 0, 'concrete', 1], concrete_light: [0xbdb8ac, 0.95, 0, 'concrete', 1], soffit: [0x857a6d, 0.95, 0, 'concrete', 0.5],
  noise_wall: [0x625c52, 0.9, 0, 'concrete', 0.7], fascia_blue: [0x7c8fa3, 0.55, 0, null, 0.8], brick: [0x664a42, 0.95, 0, 'brick', 0.5], render_wall: [0xb9b2a4, 0.95, 0, 'concrete', 0.3],
  bearing: [0x24221f, 0.7, 0, null, 0], joint: [0x2a2a2b, 0.7, 0.3, null, 0], drain: [0x1d1d1e, 0.7, 0.4, null, 0],
  steel_red: [0x632c26, 0.7, 0, null, 1], steel_dark: [0x4a2b25, 0.8, 0, null, 0.6], steel_rail: [0x4b5254, 0.6, 0.2, null, 0], galvanised: [0x9aa0a2, 0.45, 0.6, null, 0.4],
  rail_white: [0xdedcd4, 0.6, 0, null, 0.3], wood: [0x6d5a44, 0.95, 0, null, 0.4], path_wood: [0x7b6a54, 0.95, 0, null, 0.4], path_metal: [0x74797a, 0.6, 0.5, null, 0.3], gravel_dark: [0x5b544a, 1, 0, 'concrete', 0],
};

const NOISE = /* glsl */ `
float qh(vec2 p){ return fract(sin(dot(p, vec2(12.98, 78.23))) * 43758.5); }
float qn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(qh(i), qh(i+vec2(1,0)), f.x), mix(qh(i+vec2(0,1)), qh(i+vec2(1,1)), f.x), f.y); }`;

/** uv0 is metres (walls: x up, y along). uv1.x = dirt, drawn as rain streaks on upright faces and as stains on flat ones. */
function weather(m: THREE.MeshStandardMaterial, streaks: number, mean: THREE.Vector3 | null, scale: number) {
  m.onBeforeCompile = (s) => {
    s.uniforms.uMean = { value: mean ?? new THREE.Vector3(1, 1, 1) };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 uv1; varying vec2 vMask; varying vec3 vP; varying vec3 vQ; varying vec2 vM;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvMask = uv1; vP = position; vQ = normal; vM = uv;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vMask; varying vec3 vP; varying vec3 vQ; varying vec2 vM; uniform vec3 uMean;\n${NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        ${mean ? 'diffuseColor.rgb /= uMean; diffuseColor.rgb = clamp(diffuseColor.rgb, 0., 1.);' : ''}
        { float up = abs(normalize(vQ).y), along = vP.x * .8 + vP.z * .6;
          float slow = qn(vP.xz * .4 + vP.y) * .6 + qn(vec2(along, vP.y) * 1.9) * .4;
          diffuseColor.rgb *= .84 + .32 * slow;
          float run = qn(vec2(along * 5., vP.y * .25)) * .6 + qn(vec2(along * 17., vP.y * .6)) * .4;
          float d = vMask.x * mix(smoothstep(.32, .75, run), qn(vP.xz * 2.3) * .8, smoothstep(.5, .8, up));
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(.34, .32, .28), clamp(d * ${streaks.toFixed(2)}, 0., 1.) * .75); }`)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>\n${m.metalness ? '' : 'material.specularColor *= .4; material.specularColorBlended *= .4; material.specularF90 = .35;'}`);
  };
  m.customProgramCacheKey = () => `bridge${streaks}${!!mean}${m.metalness > 0}${scale}`;
}

/** Materials of the structures. `base`: folder of the house materials; `meta`: its materials.json */
export async function bridgeLooks(base: string, anisotropy: number) {
  const meta = await (await fetch(`${base}/materials.json`)).json() as Record<string, { size: number[]; normalSize: number[]; meanLinear: number[] }>;
  const tl = new THREE.TextureLoader(), out = new Map<string, THREE.Material>();
  const maps = new Map<string, [THREE.Texture, THREE.Texture]>();
  for (const n of ['concrete', 'brick']) {
    const pair = await Promise.all([tl.loadAsync(`${base}/${n}/albedo.webp`), tl.loadAsync(`${base}/${n}/normal.webp`)]) as [THREE.Texture, THREE.Texture];
    pair[0].colorSpace = THREE.SRGBColorSpace;
    pair.forEach((t, i) => { const z = (i ? meta[n]!.normalSize : meta[n]!.size); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = anisotropy; t.repeat.set(1 / z[1]!, 1 / z[0]!); t.rotation = Math.PI / 2; });
    maps.set(n, pair);
  }
  for (const [k, [c, r, me, tex, streaks]] of Object.entries(PARTS)) {
    const p = tex ? maps.get(tex)! : null;
    const m = new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: me, ...(p ? { map: p[0], normalMap: p[1] } : {}) });
    if (k === 'joint' || k === 'drain') { m.polygonOffset = true; m.polygonOffsetFactor = m.polygonOffsetUnits = -4; }
    weather(m, streaks, p ? new THREE.Vector3(...meta[tex!]!.meanLinear as [number, number, number]) : null, 1);
    m.name = k;
    out.set(k, m);
  }
  return out;
}

/** `roadLooks`: materials of the roads bake, used for asphalt, kerbs, paving, ballast, rails and lines. */
export async function loadBridgeTile(base: string, looks: Map<string, THREE.Material>, roadLooks: Map<string, THREE.Material>) {
  const g = new THREE.Group();
  const gltf = await new GLTFLoader().loadAsync(`${base}/bridges.glb`);
  for (const o of [...gltf.scene.children] as THREE.Mesh[]) {
    const kind = o.userData.kind as string;
    const m = looks.get(kind) ?? roadLooks.get(kind);
    if (!m) { console.warn('no material for', kind); continue; }
    o.material = m;
    o.receiveShadow = true;
    o.castShadow = !kind.startsWith('mark_') && kind !== 'joint' && kind !== 'drain';
    o.renderOrder = kind.startsWith('mark_') ? 3 : 1;
    g.add(o);
  }
  return g;
}

/** Drops the triangles of a roads mesh that touch one of the polygons (box test of the triangle, then sampled points). */
export function dropTriangles(mesh: THREE.Mesh, polygons: [number, number][][]) {
  const pos = mesh.geometry.getAttribute('position'), idx = mesh.geometry.index!, keep: number[] = [];
  mesh.updateMatrix();
  const v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const inside = (x: number, z: number, p: [number, number][]) => { let r = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const a = p[i]!, b = p[j]!; if ((a[1] > z) !== (b[1] > z) && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) r = !r; } return r; };
  const boxes = polygons.map((p) => [Math.min(...p.map((q) => q[0])), Math.max(...p.map((q) => q[0])), Math.min(...p.map((q) => q[1])), Math.max(...p.map((q) => q[1]))] as const);
  for (let i = 0; i < idx.count; i += 3) {
    v.forEach((q, k) => q.fromBufferAttribute(pos, idx.getX(i + k)).applyMatrix4(mesh.matrix));
    const hit = polygons.some((p, n) => {
      const b = boxes[n]!;
      if (Math.max(v[0]!.x, v[1]!.x, v[2]!.x) < b[0] || Math.min(v[0]!.x, v[1]!.x, v[2]!.x) > b[1] || Math.max(v[0]!.z, v[1]!.z, v[2]!.z) < b[2] || Math.min(v[0]!.z, v[1]!.z, v[2]!.z) > b[3]) return false;
      for (let a = 0; a <= 6; a++) for (let c = 0; c <= 6 - a; c++) { const w = [a / 6, c / 6, 1 - (a + c) / 6]; if (inside(v.reduce((s, q, k) => s + q.x * w[k]!, 0), v.reduce((s, q, k) => s + q.z * w[k]!, 0), p)) return true; }
      return false;
    });
    if (!hit) keep.push(idx.getX(i), idx.getX(i + 1), idx.getX(i + 2));
  }
  mesh.geometry.setIndex(keep);
}

/** Lowers a roads or markings mesh where the ground under it was lowered (it was draped on the old slope). Needs float positions; call after dropTriangles. */
export function settleRoads(mesh: THREE.Mesh, edit: TerrainEdit) {
  const low = new Map(edit.points.map(([x, z, now, old]) => [`${x},${z}`, old - now])), d = (i: number, j: number) => low.get(`${i * 2},${j * 2}`) ?? 0;
  const old = mesh.geometry.getAttribute('position'), n = old.count, pos = new Float32Array(n * 3), v = new THREE.Vector3(), { minDrop, radius, keep } = edit.settleRoads;
  mesh.updateMatrix();
  const back = mesh.matrix.clone().invert();
  for (let k = 0; k < n; k++) {
    v.fromBufferAttribute(old, k).applyMatrix4(mesh.matrix);
    const i = Math.floor(v.x / 2), j = Math.floor(v.z / 2), a = v.x / 2 - i, b = v.z / 2 - j; // same cell diagonal as the ground
    const drop = a + b <= 1 ? d(i, j) * (1 - a - b) + d(i + 1, j) * a + d(i, j + 1) * b : d(i + 1, j + 1) * (a + b - 1) + d(i + 1, j) * (1 - b) + d(i, j + 1) * (1 - a);
    if (drop > minDrop && !keep.some((q) => Math.hypot(q[0] - v.x, q[1] - v.z) < radius)) v.y -= drop;
    v.applyMatrix4(back).toArray(pos, k * 3);
  }
  mesh.geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
}

/** Cuts passages out of house materials: pixels inside one of the boxes are not drawn. Wraps an existing onBeforeCompile. */
export function carveMaterial(m: THREE.Material, boxes: Carve[]) {
  if (!boxes.length) return;
  const a = boxes.map((b) => new THREE.Vector4(b.centre[0], b.centre[1], b.along[0], b.along[1])), c = boxes.map((b) => new THREE.Vector4(b.half[0], b.half[1], b.y[0], b.y[1]));
  const before = m.onBeforeCompile, key = m.customProgramCacheKey.bind(m);
  m.onBeforeCompile = (s, r) => {
    before.call(m, s, r);
    s.uniforms.cutA = { value: a }; s.uniforms.cutB = { value: c };
    s.vertexShader = s.vertexShader.replace('void main() {', 'varying vec3 vCut;\nvoid main() {')
      .replace('#include <project_vertex>', '#include <project_vertex>\n{ vec4 cw = vec4(transformed, 1.);\n#ifdef USE_INSTANCING\n cw = instanceMatrix * cw;\n#endif\n vCut = (modelMatrix * cw).xyz; }');
    s.fragmentShader = s.fragmentShader.replace('void main() {', `varying vec3 vCut; uniform vec4 cutA[${boxes.length}]; uniform vec4 cutB[${boxes.length}];
      void main() { for (int i = 0; i < ${boxes.length}; i++) { vec2 d = vCut.xz - cutA[i].xy; vec2 q = abs(vec2(dot(d, cutA[i].zw), dot(d, vec2(-cutA[i].w, cutA[i].z)))); if (q.x < cutB[i].x && q.y < cutB[i].y && vCut.y > cutB[i].z && vCut.y < cutB[i].w) discard; }`);
  };
  m.customProgramCacheKey = () => `${key()}cut${boxes.length}`;
  m.needsUpdate = true;
}
