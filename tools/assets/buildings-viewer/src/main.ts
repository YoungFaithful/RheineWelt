import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { Buildings, loadMaterials } from './buildings';

// ?tile=1_-1 loads one tile (default: all four of the square kilometre, so streets do not end)
const q = new URLSearchParams(location.search);
const tiles = q.get('tile') ? [q.get('tile')!] : ['0_-2', '1_-2', '0_-1', '1_-1'];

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

// ---------------------------------------------------------------- ground
const heights = new Map<string, Float32Array>();
function groundAt(x: number, z: number) {
  const ix = Math.floor(x / 500), iz = Math.floor(z / 500), h = heights.get(`${ix}_${iz}`);
  if (!h) return 40;
  const fx = (x - ix * 500) / 2, fz = (z - iz * 500) / 2, i = Math.min(249, Math.floor(fx)), j = Math.min(249, Math.floor(fz));
  const u = fx - i, v = fz - j, a = h[j * 251 + i], b = h[j * 251 + i + 1], c = h[(j + 1) * 251 + i], d = h[(j + 1) * 251 + i + 1];
  return u + v <= 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
}
async function loadGround(id: string) {
  const [ix, iz] = id.split('_').map(Number);
  const h = new Float32Array(await (await fetch(`/world/tiles/${id}/height.bin`)).arrayBuffer());
  heights.set(id, h);
  const n = 251, pos = new Float32Array(n * n * 3), uv = new Float32Array(n * n * 2), idx: number[] = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = j * n + i;
    pos.set([ix * 500 + 2 * i, h[k], iz * 500 + 2 * j], k * 3);
    uv.set([i / 250, 1 - j / 250], k * 2);
    if (i < 250 && j < 250) idx.push(k, k + n, k + 1, k + 1, k + n, k + n + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  const map = await new THREE.TextureLoader().loadAsync(`/world/tiles/${id}/ground.webp`);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 16;
  // Close up the photo is a blur of parked cars and old shadows. Where the map layers know the
  // ground (asphalt, paving, lawn ...) that colour leads and the photo only shades it.
  const cls = await new THREE.TextureLoader().loadAsync(`/layers/${id}/surface.png`).catch(() => null);
  if (cls) { cls.magFilter = cls.minFilter = THREE.NearestFilter; cls.generateMipmaps = false; cls.needsUpdate = true; }
  const mat = new THREE.MeshStandardMaterial({ map, roughness: 1 });
  mat.onBeforeCompile = (s) => {
    s.uniforms.cls = { value: cls };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vG;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvG = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vG; uniform sampler2D cls;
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
        diffuseColor.rgb = mix(photo * 1.25, sum * .25 * clamp(.75 + l * 1.4, .7, 1.25), mix(.55, .92, 1. - smoothstep(60., 300., d)));` : ''}`);
  };
  const m = new THREE.Mesh(g, mat);
  m.receiveShadow = true;
  scene.add(m);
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
scene.add(figure);

// ---------------------------------------------------------------- content
const mats = await loadMaterials('/materials', renderer.capabilities.getMaxAnisotropy());
const b = new Buildings('/buildings', mats);
await b.loadKit();
const bare = new THREE.Group();
/** The game's look before this work, reduced: true shapes, flat coloured walls, photo on the roof. */
async function loadBare(t: string) {
  const g = await new GLTFLoader().loadAsync(`/world/tiles/${t}/buildings.glb`);
  const photo = await new THREE.TextureLoader().loadAsync(`/world/tiles/${t}/ground.webp`);
  photo.colorSpace = THREE.SRGBColorSpace;
  for (const o of [...g.scene.children] as THREE.Mesh[]) {
    const roof = o.name.startsWith('roof');
    o.material = roof ? new THREE.MeshStandardMaterial({ map: photo, side: 2 }) : new THREE.MeshStandardMaterial({ vertexColors: true, side: 2 });
    o.castShadow = o.receiveShadow = true;
    bare.add(o);
  }
}
await Promise.all(tiles.flatMap((t) => [loadGround(t), b.loadTile(t), loadBare(t)]));
scene.add(b.group, bare);

type View = { x: number; z: number; compass: number; pitch?: number; eye?: number; fov?: number; mode?: 'gen' | 'bare' | 'far'; near?: number; figure?: [number, number] | null; sun?: [number, number]; night?: number };
let view: View = { x: 640, z: -300, compass: 0 };
function resize() { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
addEventListener('resize', resize);
resize();

function draw() {
  const v = view, c = (v.compass * Math.PI) / 180, p = ((v.pitch ?? 2) * Math.PI) / 180;
  camera.fov = v.fov ?? 58;
  camera.updateProjectionMatrix();
  camera.position.set(v.x, groundAt(v.x, v.z) + (v.eye ?? 1.7), v.z);
  const dir = new THREE.Vector3(Math.sin(c) * Math.cos(p), Math.sin(p), -Math.cos(c) * Math.cos(p));
  camera.lookAt(camera.position.clone().add(dir));
  sky.position.copy(camera.position);
  bare.visible = v.mode === 'bare';
  b.group.visible = v.mode !== 'bare';
  b.update(camera.position, v.mode === 'far' ? -1 : v.near ?? 220);
  const night = b.night.value = v.night ?? 0; // night view: moonlight only, street lamps are the game's
  skyMat.uniforms.night.value = night;
  scene.environmentIntensity = night ? 0.05 : 1;
  sun.intensity = night ? 0.10 : 3.9;
  sun.color.set(night ? 0xa8c0ff : 0xffecd0);
  (scene.fog as THREE.FogExp2).color.set(night ? 0x0c1018 : 0xb4c6d8);
  figure.visible = !!v.figure;
  if (v.figure) { figure.position.set(v.figure[0], groundAt(...v.figure), v.figure[1]); figure.rotation.y = -c; }
  const span = (v.eye ?? 1.7) > 20 ? 260 : 75;
  const at = camera.position.clone().addScaledVector(new THREE.Vector3(dir.x, 0, dir.z).normalize(), span * 0.8);
  at.y = groundAt(at.x, at.z);
  sun.target.position.copy(at);
  sun.position.copy(at).addScaledVector(sunDir, 300);
  const sc = sun.shadow.camera;
  sc.left = sc.bottom = -span; sc.right = sc.top = span; sc.near = 1; sc.far = 700;
  sc.updateProjectionMatrix();
  renderer.info.reset();
  renderer.render(scene, camera);
  document.querySelector('#i')!.textContent = `x ${v.x.toFixed(0)} z ${v.z.toFixed(0)} · ${v.compass.toFixed(0)}° · ${(renderer.info.render.triangles / 1e3).toFixed(0)}k triangles, ${renderer.info.render.calls} calls (with shadows) · WASD, drag, B bare, F far`;
}

const keys = new Set<string>();
addEventListener('keydown', (e) => {
  keys.add(e.code);
  if (e.code === 'KeyB') view.mode = view.mode === 'bare' ? 'gen' : 'bare';
  if (e.code === 'KeyF') view.mode = view.mode === 'far' ? 'gen' : 'far';
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('pointermove', (e) => { if (e.buttons) { view.compass += e.movementX * 0.2; view.pitch = Math.max(-60, Math.min(60, (view.pitch ?? 2) - e.movementY * 0.2)); } });
let auto = true;
function loop() {
  if (auto) {
    const s = keys.has('ShiftLeft') ? 0.4 : 0.1, c = (view.compass * Math.PI) / 180;
    const f = +keys.has('KeyW') - +keys.has('KeyS'), r = +keys.has('KeyD') - +keys.has('KeyA');
    view.x += (Math.sin(c) * f + Math.cos(c) * r) * s;
    view.z += (-Math.cos(c) * f + Math.sin(c) * r) * s;
    draw();
  }
  requestAnimationFrame(loop);
}
Object.assign(window, {
  __viewer: {
    set(v: View) { auto = false; view = { ...v }; if (v.sun) setSun(...v.sun); draw(); return { triangles: renderer.info.render.triangles, calls: renderer.info.render.calls }; },
    time(n = 30) { const gl = renderer.getContext(), px = new Uint8Array(4), t = performance.now(); for (let i = 0; i < n; i++) { draw(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); } return (performance.now() - t) / n; },
  },
});
loop();
