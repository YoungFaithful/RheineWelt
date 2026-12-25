// Draws the overview tier, and on request detailed base tiles inside it, to check data and seams.
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { heightAt, readTile } from './decode.js'

const q = new URLSearchParams(location.search)
const detailed = (q.get('detailed') ?? '').split(',').filter(Boolean) // tile ids drawn from the detailed tiles instead
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, logarithmicDepthBuffer: false })
renderer.setSize(innerWidth, innerHeight)
document.body.append(renderer.domElement)
const scene = new THREE.Scene()
scene.background = new THREE.Color(0xb9cddd)
scene.fog = new THREE.Fog(0xb9cddd, 3000, 11000)
scene.add(new THREE.HemisphereLight(0xdfeaf5, 0x8a8470, 2.0))
const sun = new THREE.DirectionalLight(0xfff2dd, 2.2)
sun.position.set(-0.5, 0.8, 0.45)
scene.add(sun)
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 2, 14000)
const get = (u) => fetch(u).then((r) => (r.ok ? r : Promise.reject(new Error(u))))
const mesh = (m, mat) => {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(m.position, 3))
  if (m.uv) g.setAttribute('uv', new THREE.BufferAttribute(m.uv, 2))
  if (m.color) g.setAttribute('color', new THREE.BufferAttribute(m.color, 3, true))
  if (m.normal) g.setAttribute('normal', new THREE.BufferAttribute(m.normal, 3, true))
  g.setIndex(new THREE.BufferAttribute(m.index, 1))
  if (!m.normal) g.computeVertexNormals()
  return new THREE.Mesh(g, mat)
}
const texture = async (u) => {
  const t = await new THREE.TextureLoader().loadAsync(u)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  return t
}

const blockMat = new THREE.MeshLambertMaterial({ vertexColors: true })
blockMat.onBeforeCompile = (s) => { // file colours are sRGB
  s.vertexShader = s.vertexShader.replace('#include <color_vertex>', '#include <color_vertex>\n vColor.rgb = pow(vColor.rgb, vec3(2.2));')
}
const crown = new THREE.IcosahedronGeometry(1, 1)
const treeMat = new THREE.MeshLambertMaterial({ flatShading: true })

async function addOverview(t) {
  const [bin, map] = await Promise.all([get(`/overview/${t.id}.bin`).then((r) => r.arrayBuffer()), texture(`/overview/${t.id}.webp`)])
  const d = readTile(bin, t.x0, t.z0)
  scene.add(mesh(d.ground, new THREE.MeshLambertMaterial({ map })))
  if (d.blocks.count) scene.add(mesh(d.blocks, blockMat))
  const inst = new THREE.InstancedMesh(crown, treeMat, d.trees.length)
  const m = new THREE.Matrix4()
  const c = new THREE.Color()
  d.trees.forEach((p, i) => {
    const y = heightAt(d.grid, t.x0, t.z0, p.x, p.z)
    m.makeScale(p.r * 1.15, p.h * 0.42, p.r * 1.15).setPosition(p.x, y + p.h * 0.6, p.z)
    inst.setMatrixAt(i, m)
    inst.setColorAt(i, c.setHSL(0.22 + p.green * 0.08, 0.3, 0.17 + (p.seed / 255) * 0.09))
  })
  scene.add(inst)
}

async function addDetailed(t, root) {
  const base = `/${root}/tiles/${t.id}`
  const [h, map] = await Promise.all([get(`${base}/height.bin`).then((r) => r.arrayBuffer()), texture(`${base}/ground.webp`)])
  const a = new Float32Array(h)
  const position = new Float32Array(251 * 251 * 3), uv = new Float32Array(251 * 251 * 2), index = []
  for (let j = 0; j < 251; j++) for (let i = 0; i < 251; i++) {
    const k = j * 251 + i
    position.set([t.x0 + i * 2, a[k], t.z0 + j * 2], k * 3)
    uv.set([i / 250, 1 - j / 250], k * 2)
    if (i < 250 && j < 250) index.push(k, k + 251, k + 1, k + 1, k + 251, k + 252)
  }
  scene.add(mesh({ position, uv, index: new Uint32Array(index) }, new THREE.MeshLambertMaterial({ map })))
  const g = await new GLTFLoader().loadAsync(`${base}/buildings.glb`).catch(() => null)
  g?.scene.traverse((o) => {
    if (o.isMesh) o.material = o.name.startsWith('roofs') ? new THREE.MeshLambertMaterial({ map, side: 2 }) : new THREE.MeshLambertMaterial({ vertexColors: true, side: 2 })
  })
  if (g) scene.add(g.scene)
}

const manifest = await get('/overview/manifest.json').then((r) => r.json())
await Promise.all(manifest.tiles.map((t) => (detailed.includes(t.id) ? addDetailed(t, q.get('root') ?? 'full') : addOverview(t))))
const water = await get('/overview/water.json').then((r) => r.json())
const wet = new THREE.MeshPhongMaterial({ color: 0x4c6a78, shininess: 90, side: 2 })
for (const w of water.water) {
  const [outer, ...holes] = w.rings.map((r) => Array.from({ length: r.length / 2 }, (_, k) => new THREE.Vector2(r[2 * k], r[2 * k + 1])))
  const s = new THREE.Shape(outer)
  s.holes = holes.map((h) => new THREE.Path(h))
  const g = new THREE.ShapeGeometry(s)
  g.rotateX(Math.PI / 2) // (x, y) -> (x, 0, z)
  const nrm = g.getAttribute('normal')
  for (let i = 0; i < nrm.count; i++) nrm.setXYZ(i, 0, 1, 0)
  const m = new THREE.Mesh(g, wet)
  m.position.y = w.y
  scene.add(m)
}
window.__shot = ({ from, to, fov }) => {
  camera.fov = fov ?? 50
  camera.aspect = innerWidth / innerHeight
  camera.updateProjectionMatrix()
  renderer.setSize(innerWidth, innerHeight)
  camera.position.set(...from)
  camera.lookAt(...to)
  renderer.render(scene, camera)
  return renderer.info.render
}
