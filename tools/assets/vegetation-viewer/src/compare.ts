/** Candidates next to each other at eye height: ez-tree, a downloaded model, and our own. */
import * as THREE from 'three'
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
// @ts-ignore no types for the presets
import { Tree } from '@dgreenheck/ez-tree'
import { loadSpecies, vegetationUniforms } from './foliage'

const q = new URLSearchParams(location.search), H = 24
const r = new THREE.WebGLRenderer({ antialias: true }); r.setSize(innerWidth, innerHeight); r.shadowMap.enabled = true
r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 0.95; document.body.append(r.domElement)
const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(58, innerWidth / innerHeight, 0.1, 900)
cam.position.set(0, 1.7, 44); cam.lookAt(0, 12.5, 0)
const sky = await new HDRLoader().loadAsync('/veg/source/download/sky.hdr'); sky.mapping = THREE.EquirectangularReflectionMapping
scene.background = sky; scene.add(new THREE.HemisphereLight(0xd6e4f7, 0x8a8662, 2.5)); scene.backgroundIntensity = 0.75
const sun = new THREE.DirectionalLight(0xfff0d8, 4.2); sun.position.set(-62, 72, 58); sun.castShadow = true; sun.shadow.mapSize.set(4096, 4096)
Object.assign(sun.shadow.camera, { left: -50, right: 50, top: 50, bottom: -50, far: 250 }); sun.shadow.normalBias = 0.05; scene.add(sun)
vegetationUniforms.uSunDir.value.copy(sun.position).normalize(); vegetationUniforms.uSunColor.value.copy(sun.color).multiplyScalar(4.2)
const ground = new THREE.Mesh(new THREE.PlaneGeometry(900, 900).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x59663a, roughness: 1 })); ground.receiveShadow = true; scene.add(ground)
const put = (o: THREE.Object3D, x: number) => {
  const b = new THREE.Box3().setFromObject(o), k = H / (b.max.y - b.min.y), g = new THREE.Group()
  g.add(o); g.scale.setScalar(k); g.position.set(x - ((b.min.x + b.max.x) / 2) * k, -b.min.y * k, 0)
  let t = 0
  o.traverse((m: any) => { if (m.isMesh) { m.castShadow = m.receiveShadow = true; t += (m.geometry.index?.count ?? m.geometry.attributes.position.count) / 3 } })
  scene.add(g); return Math.round(t)
}
const out: Record<string, number> = {}
const ez = new Tree(); ez.loadPreset(q.get('ez') ?? 'Oak Medium'); ez.generate(); out.ezTree = put(ez, -23)
await new Promise((ok) => setTimeout(ok, 1500)) // its textures arrive on their own
const g = await new GLTFLoader().loadAsync(`/cand/${q.get('cand') ?? 'tree-oak'}/model.glb`); out.downloaded = put(g.scene, 0)
const s = await loadSpecies('/veg/', q.get('own') ?? 'oak'), own = new THREE.Group()
for (const p of s.variants[0].lods[0]) own.add(new THREE.Mesh(p.geometry, p.material))
out.own = put(own, 23)
r.render(scene, cam); r.render(scene, cam); (window as any).result = out; (window as any).done = true
