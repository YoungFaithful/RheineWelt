/** Packs what grow.py made into one compressed GLB per species and writes the manifest.
 *  node tools/assets/trees/pack.mjs <work folder> [species,...]   (once before: pnpm install --ignore-workspace in ../vegetation-viewer) */
import { createRequire } from 'node:module'
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
const need = createRequire(new URL('../vegetation-viewer/package.json', import.meta.url))
const { Document, NodeIO } = need('@gltf-transform/core'), { EXTMeshoptCompression } = need('@gltf-transform/extensions'), { MeshoptEncoder } = need('meshoptimizer')
const WORK = process.argv[2], OUT = new URL('../../../public/vegetation/trees/', import.meta.url).pathname
mkdirSync(`${OUT}models`, { recursive: true })
await MeshoptEncoder.ready
const file = `${OUT}manifest.json`, manifest = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { species: {} }
const only = process.argv[3]?.split(',')
for (const id of readdirSync(WORK).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).filter((k) => !only || only.includes(k))) {
  const info = JSON.parse(readFileSync(`${WORK}/${id}.json`, 'utf8')), bin = readFileSync(`${WORK}/${id}.bin`), all = bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.length)
  const part = (name) => Object.fromEntries(['pos', 'nor', 'uv', 'col', 'wind', 'idx'].map((k) => { const [at, n] = info.index[`${name}/${k}`]; return [k, new (k === 'idx' ? Uint32Array : Float32Array)(all, at, n)] }))
  const doc = new Document(), buf = doc.createBuffer(), scene = doc.createScene(id)
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE })
  const wood = doc.createMaterial(`wood_${id}`), cards = doc.createMaterial(`cards_${id}`).setDoubleSided(true)
  const acc = (a, type, nz = false) => doc.createAccessor().setArray(a).setType(type).setNormalized(nz).setBuffer(buf)
  const i8 = (a) => Int8Array.from(a, (v) => Math.round(Math.max(-1, Math.min(1, v)) * 127)), u8 = (a) => Uint8Array.from(a, (v) => Math.round(Math.max(0, Math.min(1, v)) * 255))
  for (const v of info.variants) for (const l of [0, 1, 2]) {
    const mesh = doc.createMesh(`${v.id}_${l}`)
    for (const [k, mat] of [['wood', wood], ['cards', cards]]) {
      const m = part(`${v.id}/${l}/${k}`), n = m.pos.length / 3
      mesh.addPrimitive(doc.createPrimitive().setMaterial(mat).setIndices(acc(n > 65535 ? m.idx : Uint16Array.from(m.idx), 'SCALAR'))
        // two millimetres are enough for a tree, and round numbers pack well
        .setAttribute('POSITION', acc(Float32Array.from(m.pos, (x) => Math.round(x * 512) / 512), 'VEC3')).setAttribute('NORMAL', acc(i8(m.nor), 'VEC3', true))
        .setAttribute('TEXCOORD_0', acc(Float32Array.from(m.uv, (x) => Math.round(x * 2048) / 2048), 'VEC2')).setAttribute('COLOR_0', acc(u8(m.col), 'VEC3', true)).setAttribute('_WIND', acc(u8(m.wind), 'VEC3', true)))
    }
    scene.addChild(doc.createNode(`${v.id}_${l}`).setMesh(mesh))
  }
  const io = new NodeIO().registerExtensions([EXTMeshoptCompression]).registerDependencies({ 'meshopt.encoder': MeshoptEncoder })
  await io.write(`${OUT}models/${id}.glb`, doc)
  const bytes = statSync(`${OUT}models/${id}.glb`).size
  manifest.species[id] = {
    latin: info.latin, kind: 'broadleaf', file: `trees/models/${id}.glb`, bytes, twigs: info.twigs, scale: [0.6, 1.4], naturalHeight: info.height,
    variants: info.variants.map((v) => ({
      id: v.id, size: v.size, height: v.height, crownRadius: v.crownRadius, triangles: v.triangles, nodes: [0, 1, 2].map((l) => `${v.id}_${l}`), impostor: { row: -1, size: v.far ?? v.height },
      // plant.ts takes 0.25 m off to get the trunk itself
      camera: { shape: 'cylinder', trunkRadius: +(v.trunk + 0.25).toFixed(2), crownFrom: v.crownFrom, crownTo: v.height, crownRadius: v.crownRadius, leafFrom: v.leafFrom },
    })),
  }
  console.log(id, (bytes / 1e6).toFixed(2), 'MB')
}
writeFileSync(file, JSON.stringify(manifest, null, 1))
