// Pictures of the street kit: ?scene=lineup&g=0 | lamps | street | shop | real, &night=1
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { loadKit } from './kit.js';
import { loadSignFont, stopPanelTexture, streetBlade } from './street-name.js';
import { stage, grounds, plane, house, hedge, tex } from './world.js';
import { kinds } from './placement.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { realSpot, plants, instances } from './real.js';
const q = new URLSearchParams(location.search), night = q.get('night') === '1', which = q.get('scene') ?? 'street';
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); renderer.setSize(innerWidth, innerHeight); renderer.toneMapping = THREE.AgXToneMapping; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; document.body.append(renderer.domElement);
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.05, 900);
const kit = await loadKit(); await loadSignFont(); kit.setNight(night, 2.6); const G = await grounds(); let stats = null;
const add = async (items, level) => { const g = await kit.place(items, level); scene.add(g); stats = { tris: (stats?.tris ?? 0) + g.userData.tris, calls: (stats?.calls ?? 0) + g.userData.calls, objects: (stats?.objects ?? 0) + items.length }; if (which === 'street' || which === 'shop') stats.count = kinds(items, 14, 0); return g; };
const look = (p, t, fov = 55) => { camera.position.set(...p); camera.fov = fov; camera.updateProjectionMatrix(); camera.lookAt(...t); };
async function person(file, x, z, r, y = 0, clip = 'idle') { const L = new GLTFLoader(), g = await L.loadAsync(`/people/${file}.near.glb`), c = await L.loadAsync(`/people/clips_${file.startsWith('wo') ? 'f' : 'm'}.glb`); g.scene.position.set(x, y, z); g.scene.rotation.y = r; g.scene.traverse((o) => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; o.frustumCulled = false; } }); const m = new THREE.AnimationMixer(g.scene), a = c.animations.find((k) => k.name === clip); if (a) { m.clipAction(a).play(); m.update(0.6); } scene.add(g.scene); }
function label(text, x, y, z, h = 0.16) { const c = document.createElement('canvas'), g = c.getContext('2d'); g.font = '600 44px "Barlow Semi Condensed"'; const w = g.measureText(text).width + 24; c.width = w; c.height = 58; g.font = '600 44px "Barlow Semi Condensed"'; g.fillStyle = 'rgba(20,22,26,.8)'; g.fillRect(0, 0, w, 58); g.fillStyle = '#fff'; g.fillText(text, 12, 44); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, toneMapped: false })); s.scale.set((w / 58) * h, h, 1); s.position.set(x, y, z); scene.add(s); }
/** light and halo for the lamps nearest to the camera */
function lampLights(items, max = 14) {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(255,205,130,.8)'); gr.addColorStop(0.12, 'rgba(255,178,92,.26)'); gr.addColorStop(1, 'rgba(255,160,80,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); const t = new THREE.CanvasTexture(c);
  items.map((i) => ({ i, m: kit.byId.get(i.model), d: Math.hypot(i.x - camera.position.x, i.z - camera.position.z) })).filter((o) => o.m.light).sort((a, b) => a.d - b.d).slice(0, max).forEach(({ i, m }) => {
    const [, y, z] = m.light.at, a = i.r ?? 0, p = new THREE.Vector3(i.x + Math.sin(a) * z, (i.y ?? 0) + y - 0.12, i.z + Math.cos(a) * z), gas = m.light.kelvin > 2700;
    const l = new THREE.PointLight(gas ? 0xffb765 : 0xffc890, gas ? 48 : 110, 30, 1.9); l.position.copy(p); scene.add(l);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, blending: THREE.AdditiveBlending, depthWrite: false })); s.scale.setScalar(gas ? 1.7 : 2.0); s.position.copy(p); scene.add(s); });
}
const E = Math.PI / 2;               // turn: front to -x = +E, to +x = -E, to +z = PI

async function decoders() { return new GLTFLoader().setMeshoptDecoder(MeshoptDecoder); }
if (which === 'lineup') {
  const G_ = [['traffic-light-red', 'sign-', 'stop-sign', 'hydrant-sign', 'guidepost'], ['bench', 'bin', 'wheelie', 'picnic'], ['recycling', 'post-box', 'parcel', 'cabinet', 'grit', 'planter', 'pavement-board', 'parking-meter', 'ticket'], ['bollard', 'barrier', 'cycle-b', 'fence', 'rail', 'wall', 'gate', 'kerb'], ['shelter', 'litfass', 'clock', 'info', 'fountain', 'bike', 'bicycle', 'play'], ['weeds', 'grass', 'decal']], g = +(q.get('g') ?? 0), pick = G_[g];
  const m = kit.manifest.models.filter((k) => pick.some((p) => k.id.startsWith(p)) && !/free$|blade/.test(k.id)), W = [11, 9, 10, 13, 15, 9][g], fs = W / 75, items = [], rows = [[]]; let x = 0;
  for (const k of m) { const w = Math.max(k.size[0], k.id.length * fs * 0.52) + 0.3; if (x + w > W) { rows.push([]); x = 0; } rows.at(-1).push([k, x + w / 2]); x += w; } rows.reverse(); let z = 0; const pts = [new THREE.Vector3(-1.1, 0, 0.4), new THREE.Vector3(-1.1, 2, 0)];
  for (const row of rows) { const dep = Math.max(...row.map(([k]) => k.size[2])), tall = Math.max(...row.map(([k]) => k.size[1])); z -= dep / 2; for (const [k, cx] of row) { items.push({ model: k.id, x: cx + k.min[0] + k.size[0] / 2, z, r: Math.PI }); label(k.id, cx, 0.04, z + k.size[2] / 2 + fs * 1.3, fs); for (const s of [-1, 1]) pts.push(new THREE.Vector3(cx + s * (k.size[0] / 2 + 0.3), k.size[1], z), new THREE.Vector3(cx + s * (k.size[0] / 2 + 0.3), 0, z + k.size[2] / 2 + 0.6)); } z -= dep / 2 + (tall > 1.7 ? 1.5 + tall * 0.95 : 1.3 + tall * 0.7); }
  await stage(scene, renderer); scene.add(plane(90, 90, G.slabs(90, 90), 12, 0, 0)); await add(items); await person('man_denim', -0.7, 0, 0);
  const up = +(q.get('up') ?? (g === 5 ? 0.75 : 0.42)), c = new THREE.Box3().setFromPoints(pts).getCenter(new THREE.Vector3()); let dist = 5; const v = new THREE.Vector3();
  for (; dist < 60; dist += 0.25) { look([c.x, c.y + dist * up, c.z + dist * Math.sqrt(1 - up * up)], c.toArray(), 30); camera.updateMatrixWorld(true); camera.matrixWorldInverse.copy(camera.matrixWorld).invert(); if (pts.every((p) => { v.copy(p).project(camera); return Math.abs(v.x) < 0.95 && Math.abs(v.y) < 0.94; })) break; }
}
if (which === 'lamps') {
  const m = kit.manifest.models.filter((k) => k.id.startsWith('lamp-')); await stage(scene, renderer, { night }); scene.add(plane(80, 80, G.slabs(80, 80), 0, 0, 0)); const head = q.get('head');
  if (head) { const k = kit.byId.get(head), y = k.light.at[1], z = k.light.at[2]; const items = [{ model: head, x: 0, z: 0, r: 0.6 }]; await add(items); look([-1.0, y - 0.55, -1.75], [Math.sin(0.6) * z, y - 0.02, Math.cos(0.6) * z], 40); if (night) lampLights(items); }
  else { const items = m.map((k, i) => ({ model: k.id, x: i * 1.75, z: 0, r: E * 0.62 })); await add(items); items.forEach((i) => label(i.model.slice(5), i.x, 0.03, 0.75, 0.2)); await person('man_denim', -1.1, 0.2, 0); look([8.2, 1.9, 13.5], [8.2, 3.6, 0], 52); if (night) lampLights(items); }
}
async function road({ x0, x1, half = 3, pave = 2.5, cross }) {
  const L = x1 - x0, cx = (x0 + x1) / 2; scene.add(plane(L, half * 2, await G.asphalt(L, half * 2), cx, 0, 0)); const it = [];
  for (const s of [-1, 1]) { scene.add(plane(L, pave, G.slabs(L, pave), cx, 0.12, s * (half + 0.15 + pave / 2))); for (let x = x0; x < x1; x++) { const low = cross && Math.abs(x + 0.5 - cross) < 2; it.push({ model: low ? 'kerb-low' : 'kerb', x: s > 0 ? x : x + 1, z: s * half, r: s > 0 ? 0 : Math.PI, tint: 0.86 + 0.2 * ((x * 0.618 + 9) % 1) }); } }
  return it;
}
async function mark(file, x, z, w, d, ry = 0) { const t = await tex(`/street/markings/${file}.png`, 1, 1, 1); const m = plane(w, d, new THREE.MeshStandardMaterial({ map: t, transparent: true, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -1, depthWrite: false }), x, 0.004, z); m.rotation.z = ry; scene.add(m); }
const lineTo = (id, x, z, n, r, post = kit.byId.get(id).post, L = kit.byId.get(id).length) => { const o = []; for (let i = 0; i <= n; i++) { const px = x + Math.cos(r) * L * i, pz = z - Math.sin(r) * L * i; if (i < n) o.push({ model: id, x: px, z: pz, r, y: 0.12 }); if (post && post !== 'wall-pier-brick') o.push({ model: post, x: px, z: pz, r, y: 0.12 }); } if (post === 'wall-pier-brick') o.push({ model: post, x: x - Math.cos(r) * 0.2, z, y: 0.12 }, { model: post, x: x + Math.cos(r) * (L * n + 0.2), z, y: 0.12 }); return o; };

if (which === 'street') {                                       // residential street, both levels of the quality bar
  await stage(scene, renderer, { night }); const it = await road({ x0: -14, x1: 62, cross: 30 }); const P = (model, x, z, r = 0, o = {}) => it.push({ model, x, z, r, y: Math.abs(z) > 3.15 ? 0.12 : 0, ...o });
  scene.add(plane(80, 5, await G.lawn(80, 5), 24, 0.10, 8.2), plane(80, 5, await G.lawn(80, 5), 24, 0.10, -8.2), plane(400, 400, await G.lawn(400, 400), 24, -0.02, 0));
  const cols = ['#d9d2c0', '#e6dfcf', '#b9674f', '#dcd6cc', '#cfc3a4', '#e2e0da']; for (let i = 0; i < 6; i++) { const a = house(cols[i], i + 1, night), b = house(cols[(i + 3) % 6], i + 11, night); a.position.set(-7 + i * 12.6, 0.1, 9.4); a.rotation.y = Math.PI; b.position.set(-7 + i * 12.6, 0.1, -9.4); scene.add(a, b); }
  // lamps on alternate sides, 30 m apart on each side
  P('lamp-gas-ansatz', 7, 3.65); P('lamp-gas-ansatz', 22, -3.65, Math.PI); P('lamp-gas-ansatz', 37, 3.65); P('lamp-gas-ansatz', 52, -3.65, Math.PI);
  // stop with shelter
  P('shelter', 13.2, 5.02); P('stop-sign', 10.3, 3.75, E * 2 * 0 + E); P('bin-green-pole', 15.9, 3.75); for (let i = 0; i < 4; i++) P('barrier-hoop', 17.6 + i * 1.5, 3.62);
  // signs
  P('sign-zone-30', 3.2, 3.75, E); P('sign-give-way', 27, 3.7, E); P('sign-no-parking', 33.5, -3.7, -E); P('sign-crossing', 26.6, -3.7, -E); P('sign-crossing', 31.8, 3.7, E); P('sign-street-post', 1.0, -3.8, 0); P('hydrant-sign', 19.4, -5.5, Math.PI); P('decal-hydrant', 18.8, -4.6);
  // bicycles
  for (let i = 0; i < 3; i++) P('bike-stand', 23.2 + i * 1.0, 4.9); P('bicycle-city', 23.42, 4.9, 0); P('bicycle-basket', 24.02, 4.92, Math.PI); P('bicycle-sport', 25.42, 4.86, 0.04); P('bicycle-city', -1.2, -5.2, E, { tint: 0.7 });
  // seats, boxes, bins
  P('bench-classic', 19.8, 5.25, 0); P('bin-green-single', 21.3, 5.35, 0); P('cabinet-power', 8.6, 5.4); P('cabinet-small', 9.6, -5.45, Math.PI); P('cabinet-telecom', 29, -5.4, Math.PI); P('post-box', 35.5, 5.3); P('bollard-steel', 27.7, 3.6); P('bollard-steel', 32.3, 3.6); P('bollard-steel', 27.7, -3.6); P('bollard-steel', 32.3, -3.6);
  [['wheelie-rest', 0], ['wheelie-paper', 0.62], ['wheelie-bio', 1.2], ['wheelie-yellow', 1.85]].forEach(([m, d], i) => { P(m, 5.2 + d, -5.25, Math.PI + 0.12 * (i - 1.5)); P(m, 40 + d, 5.2, 0.1 * (1 - i)); });
  // garden edges, one style per plot
  it.push(...lineTo('wall-brick', -13, 5.75, 4, 0), ...lineTo('fence-railing', 1.0, 5.75, 3, 0), ...lineTo('fence-picket', 18.0, 5.75, 4, 0), ...lineTo('wall-render', 28, 5.75, 4, 0), ...lineTo('fence-chainlink', 40.5, 5.75, 8, 0));
  it.push(...lineTo('fence-railing', 12, -5.75, 6, Math.PI), ...lineTo('wall-render', 23.6, -5.75, 4, Math.PI), ...lineTo('fence-picket', 40, -5.75, 7, Math.PI), ...lineTo('fence-panel', 61, -5.75, 8, Math.PI)); P('gate-garden', 0.4, 5.75);
  for (const [x, z, L, H] of [[-6, 6.3, 11, 1.3], [13.2, 6.3, 9, 1.7], [34, 6.4, 11, 1.2], [6, -6.3, 11, 1.2], [18, -6.4, 10, 1.4], [34, -6.3, 11, 1.1], [51, 6.4, 18, 1.5]]) await hedge(scene, x, z + Math.sign(z) * 0.25, L, H / 1.5);
  // wear
  P('decal-manhole', 6, -0.8, 1); P('decal-manhole', 34, 0.6, 2); for (const x of [2.4, 25, 47]) { P('decal-drain', x, 2.72); P('decal-drain', x + 4, -2.72); } P('decal-patch', 4.2, 1.3, 0.05); P('decal-patch', 20, -1.4, -0.03, { s: 1.3 }); P('decal-crack-long', 8.6, 0.2, 0.1); P('decal-crack-cross', 12.5, 1.1, 0.2); P('decal-crack-long', 26, -0.8, 3); P('decal-stain', 11.6, 1.8, 1, { s: 1.4 }); P('decal-litter', 15.2, 4.1, 1); P('decal-litter', 3, 3.8, 2); P('decal-gum', 12, 4.0); P('decal-leaves', 5.5, 2.6, 0.5); P('decal-leaves', 1.5, 4.8, 2); P('decal-leaves', 17, 2.5, 4); P('decal-valve', 6.4, 4.2); P('decal-moss', 0.9, 5.5); P('decal-moss', 5.4, 5.6);
  for (let i = 0; i < 44; i++) { const s = i % 2 ? 1 : -1; P(i % 3 ? 'grass-tuft' : 'weeds', -4 + i * 1.27 + ((i * 7) % 5) * 0.1, s * (i % 5 ? 5.62 : 3.22), i, { s: 0.45 + ((i * 13) % 10) / 14 }); }
  for (let x = -11; x < 60; x += 9) if (Math.abs(x + 1.5 - 30) > 4) await mark('line', x + 1.5, 0, 0.12, 3, E); for (let i = 0; i < 6; i++) await mark('area', 30, -2.5 + i, 4, 0.5);
  await add(it); const b1 = await streetBlade(kit, 'Marbacher Straße'), b2 = await streetBlade(kit, 'Weststraße'); b1.position.set(1, 2.97, -3.8); b2.position.set(1, 2.67, -3.8); b2.rotation.y = E; scene.add(b1, b2);
  const st = stopPanelTexture('Marbacher Str.', [['779', 'Benrath Bahnhof'], ['778', 'Urdenbach']]); for (const a of [0, Math.PI]) { const m = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.938), new THREE.MeshStandardMaterial({ map: st, roughness: 0.6 })); m.position.set(10.3 - (a ? 1 : -1) * 0.0245, 2.82, 3.75 - 0.345); m.rotation.y = a ? -E : E; scene.add(m); }
  await person('man_denim', 5.0, 4.6, -E * 0.9); await person('woman_coat', 13.6, 4.2, Math.PI, 0.12); await person('man_senior', 26, -4.6, E, 0.12, 'walk'); scene.children.filter((o) => o.type === 'Group' && Math.abs(o.position.x - 5) < 0.01).forEach((o) => (o.position.y = 0.12));
  const dec = await decoders(); for (const [f, x, z, r] of [['car_hatch_a', 14.6, -2.05, E], ['car_estate_b', 20.6, -2.05, E], ['car_small_a', 41, 2.05, -E], ['car_suv_a', 47.5, 2.05, -E]]) { const c = (await dec.loadAsync(`/cars/${f}.near.glb`)).scene; c.position.set(x, 0.005, z); c.rotation.y = r; c.traverse((o) => { if (o.isMesh) o.castShadow = o.receiveShadow = true; }); scene.add(c); }
  const T = await plants('lime'); T.traverse((o) => { if (o.isMesh) Object.assign(o.material, { roughness: 1, metalness: 0, envMapIntensity: 0.35, normalMap: null }); }); instances(T, 'lime_a_LOD1', [[-9, 3.9, 0.36], [36, -3.9, 0.36], [45, 3.9, 0.4], [58, -3.9, 0.36]].map(([x, z, k], i) => ({ x, y: 0.1, z, r: i * 2, s: k })), scene);
  const v = q.get('view') ?? 'a'; if (v === 'a') look([-1.5, 1.77, 4.3], [14, 1.55, 1.9], 62); if (v === 'b') look([7.4, 1.67, -2.2], [15, 1.5, 5.4], 60); if (v === 'c') look([17.6, 1.75, -4.4], [28, 1.4, 3.6], 60); if (v === 'd') look([-3.4, 1.75, -4.6], [6, 1.75, -4.4], 60);
  if (night) lampLights(it);
}
if (which === 'shop') {                                         // pedestrian shopping street, 15+ kinds
  await stage(scene, renderer, { night }); scene.add(plane(90, 13, G.slabs(90, 13), 25, 0, 0)); const it = [], P = (model, x, z, r = 0, o = {}) => it.push({ model, x, z, r, ...o });
  const cols = ['#e3d9b8', '#a9adb0', '#a8483a', '#d8d4ca', '#dcc474', '#c9d6cc']; for (let i = 0; i < 7; i++) { const a = house(cols[i % 6], i + 21, night), b = house(cols[(i + 2) % 6], i + 31, night); a.position.set(-8 + i * 12, 0, 6.5); a.rotation.y = Math.PI; b.position.set(-8 + i * 12, 0, -6.5); scene.add(a, b); }
  P('lamp-gas-alt', 4, -3.2); P('lamp-gas-alt', 18, -3.2); P('lamp-gas-alt', 32, -3.2); P('lamp-box', 11, 3.4, 0); P('lamp-box', 26, 3.4, 0);
  P('bin-city', 4.8, -3.3); P('bin-city', 20, 3.3); P('bench-modern', 7.4, -3.2, Math.PI); P('bench-modern', 9.8, -3.2, Math.PI); P('bench-street', 22, 3.3); P('planter-round', 6.0, -3.2); P('planter-round', 11.4, -3.2, 1); P('planter-round', 24, 3.3, 2); P('planter-box', 15.2, 4.9); P('planter-box', 17.4, 4.9); P('pavement-board', 6.2, 4.4, E * 0.9); P('pavement-board', 14, -4.9, -E); P('pavement-board', 28, 4.6, E);
  for (let i = 0; i < 5; i++) P('bike-stand', 12.8 + i, -3.1); [['bicycle-city', 0.2, 0], ['bicycle-sport', 0.8, 1], ['bicycle-basket', 1.2, 0], ['bicycle-city', 2.2, 1], ['bicycle-sport', 3.2, 0], ['bicycle-basket', 3.8, 1], ['bicycle-city', 4.2, 0]].forEach(([m, d, f], i) => P(m, 12.8 + d, -3.1, f ? Math.PI + 0.05 : 0.03 * (i % 3), { tint: 0.75 + 0.09 * i }));
  P('litfass', 21.5, -2.8, 0.5); P('clock', 0.6, 3.0, 0.4 + E * 0); P('post-box', 9.2, 5.9); P('cabinet-power', 25, 6.2); P('sign-cycleway', 1.8, -3.3, E); P('info-board', 27, -3.4, Math.PI); P('guidepost', 29.5, -3.3, 0.3); P('ticket-machine', 33, 5.9); P('parcel-locker', 38, 6); P('fountain', 38, 0); for (let i = 0; i < 5; i++) P('bollard-steel', -1.5, -3 + i * 1.5); P('sign-street-post', -1, 4.2);
  P('decal-manhole', 6.4, 0.8, 1); P('decal-manhole', 19, -0.4, 1); P('decal-drain', 9, 0, 0); P('decal-drain', 21, 0, 0); for (let i = 0; i < 6; i++) P('decal-gum', 2 + i * 5, ((i * 7) % 5) - 2, i); P('decal-litter', 5.2, -2.6, 1); P('decal-litter', 19.4, 2.7, 2); P('decal-stain', 12, 1.6); P('decal-stain', 8.4, -2.2, 2); P('decal-leaves', 14, 2.4); P('decal-valve', 8, 2.2); P('decal-moss', 11, 6.35); for (let i = 0; i < 14; i++) P(i % 2 ? 'weeds' : 'grass-tuft', i * 2.7 - 1, 6.42, i, { s: 0.6 });
  await add(it); const b1 = await streetBlade(kit, 'Hauptstraße'); b1.position.set(-1, 2.85, 4.2); scene.add(b1);
  await person('woman_dress', 8.4, 1.2, -E, 0, 'walk'); await person('man_jacket', 12, -0.6, E, 0, 'walk'); await person('woman_senior', 17, 1.8, -E, 0, 'walk'); await person('man_denim', 3.2, -1.7, 2.4); look(q.get('view') === 'b' ? [15.5, 1.65, 1.6] : [-3.6, 1.65, 0.6], q.get('view') === 'b' ? [27, 1.3, -2.2] : [12, 1.45, -0.7], 62); if (night) lampLights(it);
}
if (which === 'close') {                                        // any models close up: &ids=a,b,c&level=far
  await stage(scene, renderer, { night }); scene.add(plane(60, 60, G.slabs(60, 60), 0, 0, 0)); const ids = q.get('ids').split(','), turn = +(q.get('turn') ?? 2.5); let x = 0; const it = ids.map((id, i) => { const k = kit.byId.get(id), w = Math.max(k.size[0], k.size[2]) + 0.35; x += w; return { model: id, x: x - w / 2, z: 0, r: turn }; }); await add(it, q.get('level') ?? 'near'); const h = Math.max(...ids.map((i) => kit.byId.get(i).size[1])); if (q.get('man')) await person('man_denim', -0.6, 0, 0); const d = Math.max(x * 0.95, h * 1.75) * +(q.get('zoom') ?? 1); look([x / 2, 1.5, d], [x / 2, h * 0.48, 0], 40);
}
if (which === 'real') { const r = await realSpot({ scene, renderer, kit, camera, look, add, person, q, night, lampLights, hedge }); stats = { ...stats, ...r }; }
renderer.render(scene, camera); await new Promise((r) => setTimeout(r, 200)); renderer.render(scene, camera);
window.__done = { ...stats, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
