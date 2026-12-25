import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { Buildings, loadMaterials } from '../../buildings-viewer/src/buildings';
import { loadLooks, loadRoadTile } from '@roads';
import { loadLandmark } from '../../landmark-viewer/src/landmark';
import { bridgeLooks, carveMaterial, dropTriangles, loadBridgeTile, settleRoads, type Carve, type TerrainEdit } from './bridges';

const tiles = ['0_-2', '1_-2', '0_-1', '1_-1'];

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.9;
renderer.info.autoReset = false;
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(58, 1, 0.1, 3000);
const sunDir = new THREE.Vector3();

// ---------------------------------------------------------------- sky, light
const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, uniforms: { sun: { value: sunDir }, skyline: { value: 0 }, night: { value: 0 } },
  vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
  fragmentShader: `varying vec3 d; uniform vec3 sun; uniform float skyline; uniform float night;
    float h(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
    float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
    void main(){ vec3 v = normalize(d); float y = max(v.y, 0.);
      vec3 c = mix(vec3(.62,.74,.86), vec3(.12,.27,.58), pow(y, .52));
      vec2 p = v.xz / (y + .16) * 1.3; float f = n(p)*.5 + n(p*2.1+3.)*.25 + n(p*4.3+7.)*.13 + n(p*9.)*.07;
      c = mix(c, vec3(.95), smoothstep(.50, .78, f) * smoothstep(.02, .25, y) * .75);
      float s = max(dot(v, sun), 0.); c += vec3(1.,.85,.6) * (pow(s, 12.) * .12 + pow(s, 900.) * 6.);
      if (v.y < 0.) c = vec3(.16,.16,.14);
      // what windows mirror near the horizon is the other side of the street, not bright sky
      if (skyline > .5) { c = mix(vec3(dot(c, vec3(.3, .5, .2))), c, .62); float r = .13 + .10 * n(vec2(atan(v.z, v.x) * 7., 1.));
        c = mix(vec3(.17,.17,.14) * (.7 + .6 * n(vec2(atan(v.z, v.x) * 22., v.y * 25.))), c, smoothstep(r - .02, r + .02, v.y)); }
      c = mix(c, vec3(.010, .014, .028) + vec3(.035, .024, .014) * exp(-y * 7.), night);
      gl_FragColor = vec4(c, 1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
});
const sky = new THREE.Mesh(new THREE.SphereGeometry(2000, 48, 24), skyMat);
sky.frustumCulled = false;
scene.add(sky);
scene.fog = new THREE.FogExp2(0xb4c6d8, 0.0009);
const sun = new THREE.DirectionalLight(0xffecd0, 3.9);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
sun.shadow.bias = -0.0003;
sun.shadow.normalBias = 0.03;
scene.add(sun, sun.target);
const pmrem = new THREE.PMREMGenerator(renderer);
function setSun(compass: number, height: number) {
  const a = (compass * Math.PI) / 180, h = (height * Math.PI) / 180;
  sunDir.set(Math.sin(a) * Math.cos(h), Math.sin(h), -Math.cos(a) * Math.cos(h));
  const mat = skyMat.clone();
  mat.uniforms = { sun: { value: sunDir }, skyline: { value: 1 }, night: { value: 0 } };
  mat.toneMapped = false;
  const s = new THREE.Scene();
  s.add(new THREE.Mesh(sky.geometry, mat));
  scene.environment = pmrem.fromScene(s, 0, 1, 3000).texture;
}
scene.environmentIntensity = 1.0;
setSun(205, 40);

const plain = { value: 0 };
// ---------------------------------------------------------------- ground
const heights = new Map<string, Float32Array>();
function groundAt(x: number, z: number) {
  const ix = Math.floor(x / 500), iz = Math.floor(z / 500), h = heights.get(`${ix}_${iz}`);
  if (!h) return 40;
  const fx = (x - ix * 500) / 2, fz = (z - iz * 500) / 2, i = Math.min(249, Math.floor(fx)), j = Math.min(249, Math.floor(fz));
  const u = fx - i, v = fz - j, a = h[j * 251 + i], b = h[j * 251 + i + 1], c = h[(j + 1) * 251 + i], d = h[(j + 1) * 251 + i + 1];
  return u + v <= 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
}
/** surface.png with the street corrections of surface_patch.png on top (0 = keep) */
async function patchedClasses(id: string) {
  const px = async (u: string) => {
    const b = await createImageBitmap(await (await fetch(u)).blob(), { colorSpaceConversion: 'none' });
    const c = new OffscreenCanvas(1024, 1024).getContext('2d')!;
    c.drawImage(b, 0, 0);
    return c.getImageData(0, 0, 1024, 1024).data;
  };
  const [a, p] = await Promise.all([px(`/layers/${id}/surface.png`), px(`/roads/${id}/surface_patch.png`)]);
  const out = new Uint8Array(1024 * 1024);
  for (let j = 0; j < 1024; j++) for (let i = 0; i < 1024; i++) { const k = (j * 1024 + i) * 4; out[(1023 - j) * 1024 + i] = p[k] || a[k]!; }
  const t = new THREE.DataTexture(out, 1024, 1024, THREE.RedFormat);
  t.needsUpdate = true;
  return t;
}
const editCache = new Map<string, Promise<TerrainEdit>>();
const edits = (id: string) => { if (!editCache.has(id)) editCache.set(id, fetch(`/bridges/${id}/terrain_edit.json`).then((r) => r.json())); return editCache.get(id)!; };
const bare = new THREE.Group();
scene.add(bare);
async function loadGround(id: string) {
  const [ix, iz] = id.split('_').map(Number);
  const h = new Float32Array(await (await fetch(`/world/tiles/${id}/height.bin`)).arrayBuffer());
  for (const [x, z, y] of (await edits(id)).points) h[Math.round((z - iz! * 500) / 2) * 251 + Math.round((x - ix! * 500) / 2)] = y;
  heights.set(id, h);
  const off = new Uint8Array(await (await fetch(`/roads/${id}/terrain_hide.bin`)).arrayBuffer());
  const hidden = (i: number, j: number, k: number) => { const b = (j * 250 + i) * 2 + k; return (off[b >> 3]! >> (b & 7)) & 1; };
  // where the bridges bake changed the ground, hidden triangles come back: the street above them may be gone
  const changed = new Set((await edits(id)).points.map(([x, z]) => Math.round((z - iz! * 500) / 2) * 251 + Math.round((x - ix! * 500) / 2)));
  const n = 251, pos = new Float32Array(n * n * 3), uv = new Float32Array(n * n * 2), idx: number[] = [], under: number[] = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = j * n + i;
    pos.set([ix * 500 + 2 * i, h[k], iz * 500 + 2 * j], k * 3);
    uv.set([i / 250, 1 - j / 250], k * 2);
    if (i < 250 && j < 250) { // terrain wholly under a street is left out
      (hidden(i, j, 0) && ![k, k + n, k + 1].some((q) => changed.has(q)) ? under : idx).push(k, k + n, k + 1);
      (hidden(i, j, 1) && ![k + 1, k + n, k + n + 1].some((q) => changed.has(q)) ? under : idx).push(k + 1, k + n, k + n + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex([...idx, ...under]);
  g.computeVertexNormals();
  g.setIndex(idx);
  const map = await new THREE.TextureLoader().loadAsync(`/world/tiles/${id}/ground.webp`);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 16;
  // Close up the photo is a blur of parked cars and old shadows. Where the map layers know the
  // ground (asphalt, paving, lawn ...) that colour leads and the photo only shades it.
  const cls = await patchedClasses(id);
  const mat = new THREE.MeshStandardMaterial({ map, roughness: 1 });
  mat.onBeforeCompile = (s) => {
    s.uniforms.cls = { value: cls };
    s.uniforms.uPlain = plain;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vG;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvG = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vG; uniform sampler2D cls; uniform float uPlain;
      float gh(vec2 p){ return fract(sin(dot(p, vec2(12.98, 78.23))) * 43758.5); }
      float gn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(gh(i), gh(i+vec2(1,0)), f.x), mix(gh(i+vec2(0,1)), gh(i+vec2(1,1)), f.x), f.y); }
      vec3 ground(float k, vec2 p, float near){
        float fine = mix(.5, gn(p * 45.), near), mid = gn(p * 3.), wide = gn(p * .35);
        if (k < 1.5) return vec3(.115, .115, .12) * (.75 + .3 * fine + .25 * wide);
        if (k < 2.5) { vec2 q = p * vec2(5., 10.); q.x += .5 * mod(floor(q.y), 2.); vec2 f = abs(fract(q) - .5); float joint = 1. - near * .45 * step(.44, max(f.x, f.y)); return vec3(.26, .25, .235) * (.8 + .25 * gh(floor(q)) * near + .2 * wide) * joint; }
        if (k < 3.5) return vec3(.34, .30, .24) * (.7 + .5 * fine);
        if (k < 6.5) return mix(vec3(.075, .115, .030), vec3(.13, .15, .05), wide * .7 + mid * .3) * (.55 + .9 * fine);
        if (k < 7.5) return vec3(.16, .12, .08) * (.7 + .5 * fine);
        return vec3(.2) * (.8 + .4 * fine); }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        ${cls ? `float d = length(vG - cameraPosition), near = 1. - smoothstep(8., 45., d);
        vec3 photo = mix(vec3(dot(diffuseColor.rgb, vec3(.35, .5, .15))), diffuseColor.rgb, .6) * vec3(1.06, 1., .9);
        vec3 sum = vec3(0.); // four taps, nudged: turns the 0.5 m steps into a loose edge
        for (int i = 0; i < 4; i++) { vec2 o = (vec2(i & 1, i >> 1) - .5) * .36 + (vec2(gn(vG.xz * 7.), gn(vG.zx * 7. + 9.)) - .5) * .25;
          sum += ground(floor(texture2D(cls, vMapUv + vec2(o.x, -o.y) / 500.).r * 255. + .5), vG.xz, near); }
        float l = dot(photo, vec3(.33));
        if (uPlain > .5) diffuseColor.rgb = photo * 1.25; else diffuseColor.rgb = mix(photo * 1.25, sum * .25 * clamp(.75 + l * 1.4, .7, 1.25), mix(.55, .92, 1. - smoothstep(60., 300., d)));` : ''}`);
  };
  const m = new THREE.Mesh(g, mat);
  m.receiveShadow = true;
  scene.add(m);
  // the left-out part, only for pictures of the bare photo
  const u = g.clone();
  u.setIndex(under);
  bare.add(new THREE.Mesh(u, mat));
}

// ---------------------------------------------------------------- 1.80 m figure for scale
const figure = new THREE.Group();
for (const [r, len, x, y, col] of [[0.075, 0.7, -0.1, 0.43, 0x2b3040], [0.075, 0.7, 0.1, 0.43, 0x2b3040], [0.17, 0.36, 0, 1.17, 0x8a3b2e],
  [0.05, 0.5, -0.25, 1.15, 0x8a3b2e], [0.05, 0.5, 0.25, 1.15, 0x8a3b2e], [0.1, 0.05, 0, 1.675, 0xc69a7c]]) {
  const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 6, 14), new THREE.MeshStandardMaterial({ color: col, roughness: 0.85 }));
  m.position.set(x, y, 0);
  m.castShadow = true;
  figure.add(m);
}
for (const x of [-0.1, 0.1]) { // flat shoes, so that he visibly stands on the ground
  const m = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.07, 0.27), new THREE.MeshStandardMaterial({ color: 0x1b1a19, roughness: 0.8 }));
  m.position.set(x, 0.035, 0.05);
  m.castShadow = true;
  figure.add(m);
}
scene.add(figure);

// ---------------------------------------------------------------- content
const aniso = renderer.capabilities.getMaxAnisotropy();
const files = { 'tex-lawn/@': 'tex-lawn/sparse_grass', 'tex-compacted-path/@': 'tex-compacted-path/park_sand' };
const looks = await loadLooks('/cand', '/street/markings', files, aniso);
const roads = new THREE.Group();
const houses = new THREE.Group();
let b: Buildings | null = null;
let carveLater = () => {};
const spans = await bridgeLooks('/materials', aniso), bridges = new THREE.Group();
const carves = (await Promise.all(tiles.map(async (t) => (await (await fetch(`/bridges/${t}/carve.json`)).json()).boxes as Carve[]))).flat();
try {
  const mats = await loadMaterials('/materials', aniso);
  b = new Buildings('/buildings', mats);
  await b.loadKit();
  houses.add(b.group);
  const st = await loadLandmark('/landmarks/bahnhof', mats, { value: 0 });
  houses.add(st.near);
  const all = new Set(Object.values(mats)); // kit and dirt materials are private to Buildings: found on the meshes below
  carveLater = () => { b!.group.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.Material | undefined; if (m) all.add(m); }); all.forEach((m) => carveMaterial(m, carves)); };
} catch (e) { console.warn('no detailed houses', e); }
const cars = new THREE.Group(), lines = new THREE.Group();
async function loadCars(t: string) {
  const { parking } = await (await fetch(`/roads/${t}/edges.json`)).json() as { parking: { line: number[]; length: number }[] };
  const body = new THREE.BoxGeometry(1.78, 0.75, 4.4).translate(0, 0.62, 0), top = new THREE.BoxGeometry(1.55, 0.5, 2.3).translate(0, 1.22, 0.2);
  for (const p of parking) {
    for (let d = 2.8, i = 0; i + 3 < p.line.length; i += 2) {
      const [x0, z0, x1, z1] = p.line.slice(i, i + 4) as [number, number, number, number], l = Math.hypot(x1 - x0, z1 - z0);
      for (; d < l; d += 5.7) {
        const x = x0 + ((x1 - x0) * d) / l, z = z0 + ((z1 - z0) * d) / l, r = Math.abs(Math.sin(x * 12.9 + z * 78.2) * 4375.5) % 1;
        if (r > 0.6) continue;
        const m = new THREE.MeshStandardMaterial({ color: new THREE.Color().setHSL(r * 1.6, 0.25, 0.12 + (r * 7 % 1) * 0.5), roughness: 0.4 });
        for (const g of [body, top]) { const c = new THREE.Mesh(g, m); c.position.set(x, groundAt(x, z), z); c.rotation.y = Math.atan2(-(x1 - x0), -(z1 - z0)); c.castShadow = c.receiveShadow = true; cars.add(c); }
      }
      d -= l;
    }
  }
}
await Promise.all(tiles.map(async (t) => {
  await loadGround(t);
  const r = await loadRoadTile(`/roads/${t}`, looks), cut = (await edits(t)).hideRoadTriangles.polygons;
  if (cut.length) for (const m of r.children as THREE.Mesh[]) dropTriangles(m, cut);
  for (const m of r.children as THREE.Mesh[]) if ((m as THREE.Mesh).isMesh) settleRoads(m, await edits(t));
  roads.add(r);
  bridges.add(await loadBridgeTile(`/bridges/${t}`, spans, looks));
  await b?.loadTile(t);
  await loadCars(t);
}));
carveLater();
scene.add(roads, bridges, houses, cars, lines);
// the collision mesh, for checking
const solid = new THREE.Group();
for (const t of tiles) {
  const buf = await (await fetch(`/bridges/${t}/collision.bin`)).arrayBuffer(), [nv, nt] = new Uint32Array(buf, 0, 2) as unknown as [number, number];
  if (!nt) continue;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(buf, 8, nv * 3), 3));
  g.setIndex(new THREE.BufferAttribute(new Uint32Array(buf, 8 + nv * 12, nt * 3), 1));
  g.computeVertexNormals();
  solid.add(new THREE.Mesh(g, new THREE.MeshNormalMaterial({ side: THREE.FrontSide, flatShading: true })));
}
solid.visible = false;
scene.add(solid);

type View = { x: number; z: number; compass: number; pitch?: number; eye?: number; fov?: number; figure?: [number, number] | null; sun?: [number, number]; top?: number; roads?: boolean; houses?: boolean; cars?: boolean; wire?: boolean; y?: number; look?: [number, number, number]; bridges?: boolean; solid?: boolean; deck?: boolean; size?: number[]; tint?: boolean };
let view: View = { x: 640, z: -300, compass: 0 };
const flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 1000);
function resize() { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
addEventListener('resize', resize);
resize();

const ray = new THREE.Raycaster();
function hitSolid(x: number, z: number, from: number) {
  solid.updateMatrixWorld();
  ray.set(new THREE.Vector3(x, from, z), new THREE.Vector3(0, -1, 0));
  return ray.intersectObjects(solid.children, false)[0]?.point.y ?? -1e9;
}
function draw() {
  resize();
  const v = view, c = (v.compass * Math.PI) / 180, p = ((v.pitch ?? -4) * Math.PI) / 180;
  camera.fov = v.fov ?? 62;
  camera.updateProjectionMatrix();
  // standing: on the highest solid surface below `from` (default: any height), else on the ground
  const foot = (x: number, z: number, from = 100) => Math.max(groundAt(x, z), hitSolid(x, z, from));
  camera.position.set(v.x, v.y ?? (v.deck ? foot(v.x, v.z) : foot(v.x, v.z, groundAt(v.x, v.z) + 1.2)) + (v.eye ?? 1.65), v.z);
  const dir = new THREE.Vector3(Math.sin(c) * Math.cos(p), Math.sin(p), -Math.cos(c) * Math.cos(p));
  if (v.look) dir.set(...v.look).sub(camera.position).normalize();
  camera.lookAt(camera.position.clone().add(dir));
  sky.position.copy(camera.position);
  sky.visible = !v.top;
  plain.value = v.top ? 1 : 0;
  roads.visible = v.roads !== false;
  bare.visible = !roads.visible;
  bridges.visible = v.bridges !== false && !v.solid;
  solid.visible = !!v.solid;
  for (const [k, m] of [...spans, ...looks]) { const c = (m as THREE.MeshStandardMaterial); if (c.emissive) { c.emissive.set(v.tint ? 0xff5a1f : 0); c.emissiveIntensity = v.tint ? 0.75 : 0; } void k; }
  houses.visible = v.houses ?? !v.top;
  cars.visible = !!v.cars;
  for (const m of looks.values()) (m as THREE.MeshStandardMaterial).wireframe = !!v.wire;
  b?.update(camera.position, 220);
  figure.visible = !!v.figure;
  if (v.figure) {
    const near = groundAt(...v.figure) + 1.2;
    figure.position.set(v.figure[0], foot(...v.figure, v.deck ? 100 : near), v.figure[1]);
    figure.rotation.y = -Math.atan2(dir.x, -dir.z);
  }
  const span = v.top ? 500 : 75;
  const at = camera.position.clone().addScaledVector(new THREE.Vector3(dir.x, 0, dir.z).normalize(), v.top ? 0 : span * 0.8);
  at.y = groundAt(at.x, at.z);
  sun.target.position.copy(at);
  sun.position.copy(at).addScaledVector(sunDir, 300);
  sun.castShadow = !v.top;
  const sc = sun.shadow.camera;
  sc.left = sc.bottom = -span; sc.right = sc.top = span; sc.near = 1; sc.far = 700;
  sc.updateProjectionMatrix();
  let cam: THREE.Camera = camera;
  if (v.top) { // straight down, v.top metres high, north up
    flat.left = (-v.top * innerWidth) / innerHeight / 2; flat.right = -flat.left; flat.top = v.top / 2; flat.bottom = -v.top / 2;
    flat.position.set(v.x, 500, v.z);
    flat.up.set(0, 0, -1);
    flat.lookAt(v.x, 0, v.z);
    flat.updateProjectionMatrix();
    cam = flat;
  }
  (scene.fog as THREE.FogExp2).density = v.top ? 0 : 0.0009;
  renderer.info.reset();
  renderer.render(scene, cam);
}
Object.assign(window, { __viewer: {
  at(x: number, z: number) { // what lies at a place, from the top down
    return new THREE.Raycaster(new THREE.Vector3(x, 100, z), new THREE.Vector3(0, -1, 0)).intersectObject(roads, true).map((h) => `${h.object.name} ${(h.point.y - groundAt(x, z)).toFixed(3)}`);
  }, set(v: View) { view = { ...v }; if (v.sun) setSun(...v.sun); draw(); return { triangles: renderer.info.render.triangles, calls: renderer.info.render.calls }; } } });
addEventListener('keydown', (e) => { // walk: WASD, turn: arrows
  const c = (view.compass * Math.PI) / 180, f = { KeyW: 1, KeyS: -1 }[e.code] ?? 0, r = { KeyD: 1, KeyA: -1 }[e.code] ?? 0;
  view.x += Math.sin(c) * f + Math.cos(c) * r; view.z += -Math.cos(c) * f + Math.sin(c) * r;
  view.compass += { ArrowLeft: -5, ArrowRight: 5 }[e.code] ?? 0; draw();
});
draw();
