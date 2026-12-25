// Stage for the pictures: ground materials, plain house fronts, sky, sun, dusk.
import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { greyAsphalt, plants, instances } from './real.js';
const TL = new THREE.TextureLoader();
export async function tex(url, rx, ry, srgb) { const t = await TL.loadAsync(url); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry); t.anisotropy = 16; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; }
const rnd = (s) => { let a = s; return () => ((a = (a * 16807) % 2147483647) / 2147483647); };
function canvas(w, h, f, rx = 1, ry = 1, srgb = true) { const c = document.createElement('canvas'); c.width = w; c.height = h; f(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry); t.anisotropy = 16; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; }
function grain(g, w, h, n, seed, a = 0.09) { const r = rnd(seed); for (let i = 0; i < n; i++) { const v = r() < 0.5 ? 0 : 255; g.fillStyle = `rgba(${v},${v},${v},${a * r()})`; const s = 1 + r() * 2.5; g.fillRect(r() * w, r() * h, s, s); } }
/** grey concrete slabs 30 x 30 cm, 2.4 m tile */
export const slabs = (rx, ry) => canvas(1024, 1024, (g, w, h) => { const r = rnd(11), n = 8, s = w / n; g.fillStyle = '#5b584f'; g.fillRect(0, 0, w, h); for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const v = 142 + r() * 22; g.fillStyle = `rgb(${v},${v - 1},${v - 7})`; g.fillRect(i * s + 1.5, j * s + 1.5, s - 3, s - 3); } for (let i = 0; i < 26; i++) { const x = r() * w, y = r() * h, q = 30 + r() * 110, gr = g.createRadialGradient(x, y, 0, x, y, q); gr.addColorStop(0, 'rgba(60,54,44,.16)'); gr.addColorStop(1, 'rgba(60,54,44,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); } grain(g, w, h, 42000, 3); }, rx, ry);
export async function stage(scene, renderer, { night = false } = {}) {
  const env = await new HDRLoader().loadAsync(night ? '/cand/sky-golden-hour/belfast_sunset_puresky_1k.hdr' : '/cand/sky-partly-cloudy/kloofendal_48d_partly_cloudy_puresky_2k.hdr');
  env.mapping = THREE.EquirectangularReflectionMapping; scene.environment = env; scene.background = env; scene.environmentIntensity = night ? 0.045 : 0.5; scene.backgroundIntensity = night ? 0.10 : 0.75; if (night) scene.backgroundRotation.y = scene.environmentRotation.y = 2.4;
  const sun = new THREE.DirectionalLight(night ? 0x8fa6d8 : 0xfff0d8, night ? 0.10 : 4.4); sun.position.set(-26, 38, -24); sun.castShadow = !night; sun.shadow.mapSize.set(4096, 4096); Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 130 }); sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.025; scene.add(sun, sun.target);
  renderer.toneMappingExposure = night ? 1.25 : 0.9; return sun;
}
export function plane(w, d, mat, x, y, z) { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat); m.rotation.x = -Math.PI / 2; m.position.set(x, y, z); m.receiveShadow = true; return m; }
export async function grounds() {
  const std = (o) => new THREE.MeshStandardMaterial(o);
  return {
    asphalt: async (w, d) => std({ map: ((t) => (t.repeat.set(w / 2.6, d / 2.6), t))(greyAsphalt()), normalMap: await tex('/cand/tex-asphalt-worn/worn_asphalt_nor_gl_1k.jpg', w / 2.6, d / 2.6), roughness: 0.93 }),
    slabs: (w, d) => std({ map: slabs(w / 2.4, d / 2.4), roughness: 0.9 }),
    lawn: async (w, d) => std({ map: await tex('/cand/tex-lawn/sparse_grass_diff_1k.jpg', w / 2, d / 2, 1), color: 0xc4d49a, roughness: 1 }),
  };
}
/** a plain two-storey street front, 12 m wide, only as a backdrop */
export function house(col, seed, lit) {
  const g = new THREE.Group(), r = rnd(seed * 97 + 5), W = 12, H = 7.2;
  const wins = []; for (const y of [1.2, 4.1]) for (let i = 0; i < 4; i++) wins.push([1 + i * 2.9, y, y < 2 && i === 2]);
  const face = canvas(1024, 614, (c, w, h) => { const k = w / W; c.fillStyle = col; c.fillRect(0, 0, w, h); for (let i = 0; i < 40; i++) { c.fillStyle = `rgba(40,34,26,${0.03 * r()})`; c.fillRect(r() * w, 0, 3 + r() * 26, h * r()); } c.fillStyle = 'rgba(70,66,60,.75)'; c.fillRect(0, h - 0.55 * k, w, 0.55 * k);
    for (const [x, y, door] of wins) { const ww = 1.25 * k, hh = (door ? 2.2 : 1.5) * k, px = x * k, py = h - (door ? 0.12 : y) * k - hh; c.fillStyle = '#e9e6de'; c.fillRect(px - 8, py - 8, ww + 16, hh + 16); if (door) { c.fillStyle = '#4a3a2c'; c.fillRect(px, py, ww, hh); c.fillStyle = '#8f9ea3'; c.fillRect(px + ww * 0.3, py + 14, ww * 0.4, hh * 0.35); } else { const gr = c.createLinearGradient(0, py, 0, py + hh); gr.addColorStop(0, '#5b6b74'); gr.addColorStop(1, '#2b3337'); c.fillStyle = gr; c.fillRect(px, py, ww, hh); c.fillStyle = 'rgba(235,232,222,.55)'; c.fillRect(px, py, ww * 0.2, hh); c.fillRect(px + ww * 0.8, py, ww * 0.2, hh); c.fillStyle = '#e9e6de'; c.fillRect(px + ww / 2 - 3, py, 6, hh); c.fillStyle = 'rgba(0,0,0,.3)'; c.fillRect(px - 10, py + hh + 8, ww + 20, 4); } } grain(c, w, h, 20000, seed, 0.05); });
  const glow = lit && canvas(1024, 614, (c, w, h) => { const k = w / W; c.fillStyle = '#000'; c.fillRect(0, 0, w, h); for (const [x, y, door] of wins) if (!door && r() < 0.42) { const hh = 1.5 * k; const gr = c.createLinearGradient(0, h - y * k - hh, 0, h - y * k); gr.addColorStop(0, '#ffcf8a'); gr.addColorStop(1, '#b06a2c'); c.fillStyle = gr; c.fillRect(x * k, h - y * k - hh, 1.25 * k, hh); } });
  const m = new THREE.Mesh(new THREE.BoxGeometry(W, H, 9), new THREE.MeshStandardMaterial({ map: face, roughness: 0.95, ...(glow ? { emissiveMap: glow, emissive: 0xffffff, emissiveIntensity: 0.55 } : {}) })); m.position.set(0, H / 2, -4.5); m.castShadow = m.receiveShadow = true; g.add(m);
  const roof = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 5.6, 3.4, 4, 1), new THREE.MeshStandardMaterial({ color: 0x5b3b31, roughness: 0.9 })); roof.rotation.y = Math.PI / 4; roof.scale.set(1.52, 1, 1.18); roof.position.set(0, H + 1.7, -4.5); roof.castShadow = true; g.add(roof); return g;
}
/** clipped hedge from the vegetation kit, pieces of 2 m */
export async function hedge(scene, x, z, L, k = 1, y = 0.1) { const n = Math.round(L / (2 * k)); instances(await plants('hedge'), 'hedge_a_LOD0', Array.from({ length: n }, (_, i) => ({ x: x - L / 2 + (i + 0.5) * 2 * k, y, z, r: i % 2 ? Math.PI : 0, s: k })), scene); }
