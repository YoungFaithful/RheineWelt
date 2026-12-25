/** Test scene: a lawn, a gravel path with an avenue of limes, a hedge and a group of park trees. */
import * as THREE from 'three'
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js'
import { loadManifest, loadSpecies, vegetationUniforms, type Species } from './foliage'
import { Forest, type TreePlacement } from './forest'
import { Grass, WEAR_GLSL, type GrassWorld, type Ground } from './grass'
import { Scatter } from './scatter'
import { loadReal } from './real'

const BASE = '/veg/', q = new URLSearchParams(location.search)
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
renderer.setPixelRatio(+(q.get('dpr') ?? 1)); renderer.setSize(innerWidth, innerHeight)
renderer.shadowMap.enabled = q.get('shadows') !== '0'; renderer.shadowMap.type = THREE.PCFShadowMap
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = +(q.get('ex') ?? 1.0)
document.body.prepend(renderer.domElement)

const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.05, 1500)
const sunDir = new THREE.Vector3(-0.62, 0.72, 0.38).normalize(), sun = new THREE.DirectionalLight(0xfff0d8, 3.7)
sun.castShadow = true; sun.shadow.mapSize.set(4096, 4096); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.05; sun.shadow.radius = 2
scene.add(sun, sun.target, new THREE.HemisphereLight(0xd6e4f7, 0x8a8662, 2.5))
vegetationUniforms.uSunDir.value.copy(sunDir); vegetationUniforms.uSunColor.value.copy(sun.color).multiplyScalar(sun.intensity)

const sky = await new HDRLoader().loadAsync(`${BASE}source/download/sky.hdr`)
sky.mapping = THREE.EquirectangularReflectionMapping
scene.background = sky; scene.backgroundIntensity = 0.75
scene.fog = new THREE.Fog(0xb9c9d8, 120, 1300)

// --- ground -----------------------------------------------------------------------------------
const SIZE = 400, tex = async (f: string, srgb: boolean) => {
  const t = await new THREE.TextureLoader().loadAsync(`${BASE}source/ground/${f}`)
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8
  if (srgb) t.colorSpace = THREE.SRGBColorSpace
  return t
}
const mode = q.get('scene') ?? 'park'
const PATH = mode === 'park' ? 2.2 : -9 // half width of the gravel path along z at x = 0; negative = no path
const edge = (z: number) => PATH + 0.09 * Math.sin(z * 1.3) + 0.06 * Math.sin(z * 3.1 + 1)
const groundAt = (x: number, z: number): Ground => {
  if (Math.abs(x) < edge(z) - 0.04 * Math.random()) return 'none'
  if (q.get('ground')) return q.get('ground') as Ground
  if (x > 34 && x < 115 && z < 10) return 'forest'
  return x > 14 && x < 34 && z < -14 ? 'meadow' : 'lawn'
}
/** Stand-in for the aerial photo: 10 cm per pixel, soft patches, worn and lush spots. */
function photo() {
  const N = 1024, W = 102.4, c = document.createElement('canvas'); c.width = c.height = N
  const g = c.getContext('2d')!, d = g.createImageData(N, N)
  const h = (x: number, y: number) => { const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return n - Math.floor(n) }
  const noise = (x: number, y: number) => { const a = Math.floor(x), b = Math.floor(y), u = x - a, v = y - b, s = (t: number) => t * t * (3 - 2 * t); return (h(a, b) * (1 - s(u)) + h(a + 1, b) * s(u)) * (1 - s(v)) + (h(a, b + 1) * (1 - s(u)) + h(a + 1, b + 1) * s(u)) * s(v) }
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = (i / N) * W, z = (j / N) * W, a = noise(x * 0.16, z * 0.16), b = noise(x * 0.7 + 7, z * 0.7), f = noise(x * 3, z * 3 + 5)
    const dry = Math.max(0, a * 0.6 + b * 0.5 + f * 0.25 - 0.62), k = 0.86 + 0.2 * f + 0.12 * b, o = 4 * (j * N + i)
    d.data[o] = (86 + dry * 88) * k; d.data[o + 1] = (107 + dry * 38) * k; d.data[o + 2] = (52 + dry * 40) * k; d.data[o + 3] = 255
  }
  g.putImageData(d, 0, 0)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.MirroredRepeatWrapping; t.anisotropy = 8; t.flipY = false
  return { t, scale: new THREE.Vector2(1 / W, 1 / W), offset: new THREE.Vector2(0.5, 0.5) }
}
const aerial = photo(), real = mode === 'real'
const [lawn, lawnN, gravel, gravelN, litter] = await Promise.all([tex('lawn.jpg', true), tex('lawn_n.jpg', false), tex('gravel.jpg', true), tex('gravel_n.jpg', false), tex('litter.jpg', true)])
{
  const m = new THREE.MeshLambertMaterial({ map: lawn, normalMap: lawnN })
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uPhoto: { value: aerial.t }, uGravel: { value: gravel }, uGravelN: { value: gravelN }, uLitter: { value: litter } })
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW=(modelMatrix*vec4(position,1.)).xz;')
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vW; uniform sampler2D uPhoto,uGravel,uGravelN,uLitter; ${WEAR_GLSL}
      float pathMask(){ float e=${PATH.toFixed(2)}+.09*sin(vW.y*1.3)+.06*sin(vW.y*3.1+1.); float r=texture2D(uGravel,vW*.9).g; return smoothstep(e+.10,e-.10,abs(vW.x)+(r-.5)*.35); }`)
      .replace('#include <map_fragment>', `
        vec3 det=texture2D(map,vW*.55).rgb, det2=texture2D(map,vW*.173+.31).rgb; float dl=dot(det+det2,vec3(.333))/.24;
        vec3 ph=texture2D(uPhoto,vW*${aerial.scale.x}+.5).rgb; float nearGrass=smoothstep(9.,2.,distance(vW,cameraPosition.xz))*step(abs(cameraPosition.y),4.); vec3 lw=ph*mix(1.,clamp(dl,.35,1.9),.55)*.9*mix(1.,.55,nearGrass);
        float wood=smoothstep(32.,37.,vW.x+2.*sin(vW.y*.7))*smoothstep(12.,6.,vW.y)*step(vW.x,115.)*${mode === 'park' ? '1.' : '0.'}; vec3 li=texture2D(uLitter,vW*.35).rgb*vec3(.50,.39,.27); lw=mix(lw,wearEarth(texture2D(uGravel,vW*.8).g),wear(vW)*.9*(1.-wood)); lw=mix(lw,li,wood);
        vec3 gr=mix(texture2D(uGravel,vW*.6).rgb,texture2D(uGravel,vW*.23+.4).rgb,.35); gr=mix(vec3(dot(gr,vec3(.333))),gr,.6)*vec3(1.5,1.4,1.22)*(.86+.28*texture2D(uPhoto,vW*.021).g*3.);
        float pm=pathMask(); diffuseColor.rgb=mix(lw,gr,pm);`)
      .replace('#include <normal_fragment_maps>', `vec3 mapN=mix(texture2D(normalMap,vW*.55).xyz,texture2D(uGravelN,vW*.6).xyz,pathMask())*2.-1.; normal=normalize((viewMatrix*vec4(normalize(vec3(mapN.x*.8,1.,-mapN.y*.8)),0.)).xyz);`)
  }
  if (!real) {
  const g = new THREE.Mesh(new THREE.PlaneGeometry(SIZE * 5, SIZE * 5).rotateX(-Math.PI / 2), m)
  g.receiveShadow = true; scene.add(g)
  }
}

// --- trees ------------------------------------------------------------------------------------
const manifest = await loadManifest(BASE), ids = Object.keys(manifest.species)
const species = new Map<string, Species>(await Promise.all(ids.map(async (id) => [id, await loadSpecies(BASE, id)] as const)))
const atlasTex = async (f: string, srgb: boolean) => { const t = await new THREE.TextureLoader().loadAsync(BASE + f); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t }
const atlas = { color: await atlasTex(manifest.impostors.color, true), normal: await atlasTex(manifest.impostors.normal, false), views: manifest.impostors.views, rows: manifest.impostors.rows }

let seed = 12345
const R = () => (seed = (seed * 16807) % 2147483647) / 2147483647, rr = (a: number, b: number) => a + (b - a) * R()
const trees: TreePlacement[] = []
const plant = (id: string, x: number, z: number, height: number, variant?: number, rotation?: number) => {
  const s = species.get(id)!, v = variant ?? Math.floor(R() * s.variants.length), k = rr(0.88, 1.12), w = rr(-0.07, 0.07)
  trees.push({ species: id, variant: v, x, y: 0, z, rotation: rotation ?? R() * 6.283, scale: height / s.variants[v].height, tint: [k * (1 + w), k, k * (1 - w)] })
}
if (mode === 'park') {
  for (let z = -150; z <= 30; z += 9) for (const s of [-1, 1]) plant('lime', s * (5.6 + rr(-0.25, 0.25)), z + rr(-0.6, 0.6), rr(20, 25))
  const mix: [string, number, number, number][] = [['beech', -30, -22, 27], ['oak', -46, -8, 23], ['chestnut', -27, -46, 20], ['birch', -20, -9, 17], ['birch', -23.5, -11.5, 15], ['pine', -58, -34, 23], ['pine', -54, -39, 20], ['spruce', -66, -22, 22], ['plane', 27, 14, 22], ['beech', -46, -60, 29], ['fruit', 14, 3, 5.5], ['fruit', 19, -2, 6.2], ['fruit', 16, 9, 5], ['beech', -22, 24, 24], ['oak', 26, 38, 21]]
  if (q.has('box')) { trees.length = 0; for (let z = -120; z <= 40; z += 4.4) for (const s of [-1, 1]) for (const r of [0, 1]) plant('lime_box', s * (5 + r * 9), z, rr(10.4, 11.2), 0, 0) } // clipped double rows as in the palace park
  for (const [id, x, z, h] of mix) plant(id, x, z, h)
  for (let i = 0; i < 90; i++) plant(['beech', 'beech', 'oak', 'lime', 'chestnut', 'birch'][Math.floor(R() * 6)], rr(38, 110), rr(-130, 2), rr(13, 29))
  for (let i = 0; i < 26; i++) plant(R() < 0.5 ? 'shrub_dogwood' : 'shrub_laurel', rr(33, 37), rr(-90, 4), rr(1.4, 2.6))
  plant('shrub_dogwood', -12, -4, 2.3); plant('shrub_laurel', -13.8, -6, 1.8); plant('shrub_laurel', -12.2, -7.6, 1.6); plant('shrub_dogwood', -14.5, -3, 2.0)
  for (let i = 0; i < 1100; i++) { const a = R() * 6.283, d = 210 + 420 * Math.sqrt(R()); plant(['beech', 'oak', 'lime', 'plane', 'chestnut', 'birch', 'pine', 'spruce'][Math.floor(R() * 8)], Math.cos(a) * d, Math.sin(a) * d, rr(14, 30)) }
  // A clipped hedge along the path, set behind the trees on one side.
  for (let z = 18; z < 44; z += 2) trees.push({ species: 'hedge', variant: 0, x: -3.3, y: 0, z, rotation: Math.PI / 2, scale: 1, tint: [1, 1, 1] })
} else if (mode === 'single') {
  const id = q.get('tree') ?? 'lime', v = +(q.get('v') ?? 0), s = species.get(id)!
  if (id === 'hedge') for (let i = -3; i < 3; i++) trees.push({ species: id, variant: 0, x: i * 2, y: 0, z: 0, rotation: 0, scale: 1, tint: [1, 1, 1] })
  else plant(id, 0, 0, s.variants[v].height, v, +(q.get('rot') ?? 0))
} else if (mode === 'lineup') {
  let x = 0
  for (const id of (q.get('ids') ?? 'lime,beech,plane,oak,chestnut,birch,pine,spruce,fruit').split(',')) { const v = species.get(id)!.variants[0]; x += v.crownRadius + 1; plant(id, x, 0, v.height, 0, 0); x += v.crownRadius + 1 }
  for (const t of trees) t.x -= x / 2
}
let world: GrassWorld = { heightAt: () => 0, groundAt, color: aerial.t, colorScale: aerial.scale, colorOffset: aerial.offset }
if (real) {
  const w = await loadReal(manifest, { lawn, gravel, litter }, sky)
  scene.add(w.group); trees.push(...w.trees); world = w.world; (window as any).result = w.count
}
const forest = new Forest(trees, species, atlas)
if (q.has('lod')) forest.forceLevel = +q.get('lod')!
scene.add(forest)

// 1.8 m post, banded every 20 cm.
{
  const c = document.createElement('canvas'); c.width = 4; c.height = 9
  const g = c.getContext('2d')!; for (let i = 0; i < 9; i++) { g.fillStyle = i % 2 ? '#d8d4cc' : '#a32a20'; g.fillRect(0, i, 4, 1) }
  const t = new THREE.CanvasTexture(c); t.magFilter = THREE.NearestFilter; t.colorSpace = THREE.SRGBColorSpace
  const [px, pz] = (q.get('post') ?? (mode === 'park' ? '1.5,8' : '3,0')).split(',').map(Number)
  const p = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.8, 12), new THREE.MeshStandardMaterial({ map: t, roughness: 0.6 }))
  p.position.set(px, 0.9 + world.heightAt(px, pz), pz); p.castShadow = p.receiveShadow = true; scene.add(p)
}

const grass = new Grass(world), scatter = await Scatter.load(BASE, world)
if (q.get('grass') !== '0') scene.add(grass, scatter)

// --- camera and loop --------------------------------------------------------------------------
const num = (k: string, d: string) => (q.get(k) ?? d).split(',').map(Number)
const eye = new THREE.Vector3(...(num('eye', '0,1.7,24') as [number, number, number])), look = new THREE.Vector3(...(num('look', '0,4,-20') as [number, number, number]))
if (real) { eye.y += world.heightAt(eye.x, eye.z); look.y += world.heightAt(look.x, look.z) }
camera.fov = +(q.get('fov') ?? 50); camera.position.copy(eye); camera.lookAt(look); camera.updateProjectionMatrix()
const range = +(q.get('shadow') ?? 60)
const cam = sun.shadow.camera; cam.left = -range; cam.right = range; cam.top = range; cam.bottom = -range; cam.near = 1; cam.far = 400; cam.updateProjectionMatrix()

const keys = new Set<string>(); let yaw = new THREE.Euler().setFromQuaternion(camera.quaternion, 'YXZ').y, pitch = new THREE.Euler().setFromQuaternion(camera.quaternion, 'YXZ').x
addEventListener('keydown', (e) => keys.add(e.code)); addEventListener('keyup', (e) => keys.delete(e.code))
addEventListener('pointermove', (e) => { if (e.buttons) { yaw -= e.movementX * 0.003; pitch -= e.movementY * 0.003; camera.rotation.set(pitch, yaw, 0, 'YXZ') } })

const hud = document.getElementById('hud')!, frozen = q.has('t')
let last = performance.now(), frames: number[] = [], time = +(q.get('t') ?? 0)
const shadowAim = new THREE.Vector3(1e9, 0, 0); let shadowAge = 0
renderer.shadowMap.autoUpdate = false
function step(dt: number) {
  if (keys.size) {
    const f = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0), s = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0), v = keys.has('ShiftLeft') ? 9 : 3
    camera.position.x += (-Math.sin(yaw) * f + Math.cos(yaw) * s) * v * dt; camera.position.z += (-Math.cos(yaw) * f - Math.sin(yaw) * s) * v * dt
  }
  if (q.has('walk')) camera.position.z -= 1.5 * dt
  const f = camera.getWorldDirection(new THREE.Vector3()).setY(0).normalize().multiplyScalar(range * 0.7)
  // The shadow map is redrawn when the view has moved on or turned, else a few times a second for the swaying.
  const aim = new THREE.Vector3(camera.position.x + f.x, 0, camera.position.z + f.z)
  if (aim.distanceTo(shadowAim) > 4 || ++shadowAge >= 8) { shadowAge = 0; shadowAim.copy(aim); renderer.shadowMap.needsUpdate = true
  sun.target.position.set(camera.position.x + f.x, world.heightAt(camera.position.x, camera.position.z), camera.position.z + f.z); sun.position.copy(sun.target.position).addScaledVector(sunDir, 180); sun.target.updateMatrixWorld() }
  if (!frozen) time += dt
  vegetationUniforms.uTime.value = time
  forest.update(camera); if (grass.parent) { grass.update(camera); scatter.update(camera) }
  renderer.render(scene, camera)
}
function loop(now: number) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now
  frames.push(dt * 1000); if (frames.length > 240) frames.shift()
  step(dt)
  const s = [...frames].sort((a, b) => a - b)
  if (q.get('hud') !== '0') hud.textContent = `median ${s[s.length >> 1].toFixed(1)} ms  95% ${s[Math.floor(s.length * 0.95)].toFixed(1)} ms\ntriangles ${(renderer.info.render.triangles / 1e6).toFixed(2)} M  calls ${renderer.info.render.calls}\ngrass ${grass.drawn.instances} tufts, ${(grass.drawn.triangles / 1e6).toFixed(2)} M tris; cover ${scatter.drawn.instances}\ntrees ${JSON.stringify(forest.drawn)}`
  ;(window as any).stats = { frames: s, grass: grass.drawn, cover: scatter.drawn, trees: forest.drawn, triangles: renderer.info.render.triangles, calls: renderer.info.render.calls }
  requestAnimationFrame(loop)
}
if (q.has('shot')) { renderer.info.autoReset = true; step(0); step(0); (window as any).done = true }
else requestAnimationFrame(loop)
;(window as any).bench = async (n: number) => { // GPU-inclusive frame time without the display's rhythm
  const gl = renderer.getContext(), px = new Uint8Array(4), t: number[] = []
  for (let i = 0; i < n; i++) { const a = performance.now(); camera.position.x += (i % 40 < 20 ? 1 : -1) * 0.025; // walking pace
    step(0.016); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); t.push(performance.now() - a) }
  t.sort((a, b) => a - b); return { median: t[n >> 1], p95: t[Math.floor(n * 0.95)], gpu: gl.getParameter(gl.RENDERER), stats: { mTris: +(renderer.info.render.triangles / 1e6).toFixed(2), calls: renderer.info.render.calls, grass: grass.drawn, cover: scatter.drawn, trees: forest.drawn } }
}
;(window as any).drawOnly = () => renderer.render(scene, camera)
;(window as any).switchAhead = (m: number) => { // levels as chosen m metres further on, seen from here
  camera.position.z -= m; camera.updateMatrixWorld(); forest.update(camera); if (grass.parent) { grass.update(camera); scatter.update(camera) }
  camera.position.z += m; camera.updateMatrixWorld(); renderer.render(scene, camera)
}
;(window as any).moveOnly = (m: number) => { camera.position.z -= m; renderer.render(scene, camera) }
