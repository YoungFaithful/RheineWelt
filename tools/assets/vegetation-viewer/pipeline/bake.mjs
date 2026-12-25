/** Builds everything in $GAME_DATA/assets/vegetation. Usage: node pipeline/bake.mjs [species ...] */
import { writeKeepout } from './keepout.mjs'
import { GAME_DATA } from '../../../paths.mjs'
import { createServer } from 'vite'
import { chromium } from 'playwright'
import sharp from 'sharp'
import { Document, NodeIO } from '@gltf-transform/core'
import { EXTMeshoptCompression, EXTTextureWebP } from '@gltf-transform/extensions'
import { MeshoptEncoder } from 'meshoptimizer'
import { mkdirSync, readFileSync, writeFileSync, statSync, existsSync } from 'node:fs'
import { SPECIES } from './species.js'
import { TREE_RULES } from './rules.js'
import { growSkeleton } from './skeleton.js'
import { groundcoverMeshes } from './groundcover.js'
import { barkMesh, densityField, foliageMesh, hedgeMeshes, placeCards, thinCards } from './mesher.js'

const OUT = `${GAME_DATA}/assets/vegetation`, SRC = `${OUT}/source`
for (const d of ['models', 'textures']) mkdirSync(`${OUT}/${d}`, { recursive: true })
const only = process.argv.slice(2), ids = Object.keys(SPECIES).filter((k) => !only.length || only.includes(k))
const SEEDS = { lime: [3, 8, 15], beech: [2, 9, 21], plane: [13, 22], oak: [17, 24], birch: [5, 12], fruit: [7, 19] }

/** Spreads leaf colour under the transparent area, so no dark or white rim appears when the image is shrunk. */
export function bleed(px, w, h) {
  const known = new Uint8Array(w * h)
  let front = []
  for (let i = 0; i < w * h; i++) if (px[i * 4 + 3] > 96) { known[i] = 1; front.push(i) }
  while (front.length) {
    const next = []
    for (const i of front) {
      const x = i % w, y = (i / w) | 0
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const X = x + dx, Y = y + dy, j = Y * w + X
        if (X < 0 || Y < 0 || X >= w || Y >= h || known[j]) continue
        known[j] = 1; px[j * 4] = px[i * 4]; px[j * 4 + 1] = px[i * 4 + 1]; px[j * 4 + 2] = px[i * 4 + 2]; next.push(j)
      }
    }
    front = next
  }
  return px
}
const raw = (s) => new Uint8Array(Buffer.from(s, 'base64'))
const rgba = (px, w, h) => sharp(Buffer.from(px), { raw: { width: w, height: h, channels: 4 } })
const colorWebp = (px, w, h, q = 88) => rgba(px, w, h).webp({ quality: q, alphaQuality: 100, exact: true, effort: 5 }).toBuffer()
const normalWebp = (px, w, h, q = 88) => rgba(px, w, h).removeAlpha().webp({ quality: q, effort: 5, smartSubsample: true }).toBuffer()

/** Returns a function that adds one named mesh made of [Mesh, material] parts. */
function nodeWriter(doc, buf, id, leaf) {
  const scene = doc.createScene(id)
  return (name, parts) => {
    const mesh = doc.createMesh(name)
    for (const [m, mat] of parts) {
      if (!m.idx.length) continue
      const n = m.count, i8 = (a, k) => { const o = new Int8Array(n * k); a.forEach((v, i) => (o[i] = Math.round(Math.max(-1, Math.min(1, v)) * 127))); return o }
      const u8 = (a, k) => { const o = new Uint8Array(n * k); a.forEach((v, i) => (o[i] = Math.round(Math.max(0, Math.min(1, v)) * 255))); return o }
      const acc = (arr, type, nz = false) => doc.createAccessor().setArray(arr).setType(type).setNormalized(nz).setBuffer(buf)
      const isLeaf = mat === leaf
      mesh.addPrimitive(doc.createPrimitive().setMaterial(mat).setIndices(acc(n > 65535 ? new Uint32Array(m.idx) : new Uint16Array(m.idx), 'SCALAR'))
        .setAttribute('POSITION', acc(new Float32Array(m.pos), 'VEC3')).setAttribute('NORMAL', acc(i8(m.nor, 3), 'VEC3', true))
        .setAttribute('TEXCOORD_0', acc(isLeaf ? new Uint16Array(m.uv.map((v) => Math.round(v * 65535))) : new Float32Array(m.uv), 'VEC2', isLeaf))
        .setAttribute('COLOR_0', acc(u8(m.col, 3), 'VEC3', true)).setAttribute('_WIND', acc(u8(m.wind, 3), 'VEC3', true)))
    }
    scene.addChild(doc.createNode(name).setMesh(mesh))
    return parts.reduce((s, [m]) => s + m.idx.length / 3, 0)
  }
}

const server = await createServer({ root: new URL('..', import.meta.url).pathname, logLevel: 'error' })
await server.listen()
const browser = await chromium.launch({ channel: 'chromium', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] })
const page = await browser.newPage()
page.on('console', (m) => m.type() === 'error' && console.log('[page]', m.text())); page.on('pageerror', (e) => console.log('[page]', e.message))
await page.goto(`${server.resolvedUrls.local[0]}bake.html`)
await page.waitForFunction(() => window.ready)

const manifestFile = `${OUT}/manifest.json`
const manifest = existsSync(manifestFile) ? JSON.parse(readFileSync(manifestFile, 'utf8')) : { species: {} }

for (const id of ids) {
  const spec = SPECIES[id], doc = new Document(), buf = doc.createBuffer()
  doc.createExtension(EXTTextureWebP).setRequired(true)
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE })
  const texture = (name, image) => doc.createTexture(name).setMimeType('image/webp').setImage(new Uint8Array(image))

  const at = await page.evaluate((i) => window.bakeAtlas(i), id)
  const leafC = await colorWebp(bleed(raw(at.color), at.w, at.h), at.w, at.h), leafN = await normalWebp(bleed(raw(at.normal), at.w, at.h), at.w, at.h)
  writeFileSync(`${OUT}/textures/${id}_leaf.webp`, leafC); writeFileSync(`${OUT}/textures/${id}_leaf_n.webp`, leafN)
  const barkName = spec.bark ?? id
  const barkC = await sharp(`${SRC}/bark/${barkName}.png`).webp({ quality: 86 }).toBuffer(), barkN = await sharp(`${SRC}/bark/${barkName}_n.png`).webp({ quality: 86 }).toBuffer()

  const leaf = doc.createMaterial(`${id}_leaf`).setBaseColorTexture(texture('leaf', leafC)).setNormalTexture(texture('leaf_n', leafN)).setNormalScale(0.6)
    .setAlphaMode('MASK').setAlphaCutoff(0.4).setDoubleSided(true).setRoughnessFactor(0.62).setMetallicFactor(0).setExtras({ foliage: true })
  let bark
  if (spec.hedge) {
    const f = await page.evaluate(() => window.bakeHedgeFace())
    bark = doc.createMaterial('hedge_face').setBaseColorTexture(texture('face', await rgba(raw(f.color), f.w, f.h).flatten({ background: '#1a2412' }).webp({ quality: 86 }).toBuffer())).setNormalTexture(texture('face_n', await normalWebp(raw(f.normal), f.w, f.h)))
  } else bark = doc.createMaterial(`${id}_bark`).setBaseColorTexture(texture('bark', barkC)).setNormalTexture(texture('bark_n', barkN))
  bark.setRoughnessFactor(0.92).setMetallicFactor(0)

  const addNode = nodeWriter(doc, buf, id, leaf)

  const variants = []
  if (spec.hedge) {
    const h = hedgeMeshes(spec, 3)
    const tris = [addNode('hedge_a_LOD0', [[h.core, bark], [h.levels[0], leaf]]), addNode('hedge_a_LOD1', [[h.core, bark], [h.levels[1], leaf]]), addNode('hedge_a_LOD2', [[h.far, bark]])]
    variants.push({ id: 'hedge_a', height: spec.height, crownRadius: spec.hedge.depth / 2, triangles: tris, nodes: [0, 1, 2].map((l) => `hedge_a_LOD${l}`) })
  } else for (let v = 0; v < spec.variants; v++) {
    const seed = (SEEDS[id] ?? [3])[v], sk = growSkeleton(spec, seed), cards = placeCards(spec, sk, seed), field = densityField(spec, cards)
    const name = `${id}_${'abc'[v]}`
    const lods = [0, 1, 2].map((l) => [[barkMesh(spec, sk, field, l), bark], [foliageMesh(spec, l ? thinCards(spec, cards, l, seed) : cards, field, sk.noise, l), leaf]])
    // Bring the finished model to exactly the stated height; crown radius is then measured.
    const top = Math.max(...lods[0][1][0].pos.filter((_, i) => i % 3 === 1)), k = spec.height / top
    for (const [b, f] of lods) for (const m of [b[0], f[0]]) m.pos = m.pos.map((x) => x * k)
    const rad = [], p = lods[0][1][0].pos
    for (let i = 0; i < p.length; i += 3) rad.push(Math.hypot(p[i], p[i + 2]))
    rad.sort((a, b) => a - b)
    const tris = lods.map((l, i) => addNode(`${name}_LOD${i}`, l))
    variants.push({ id: name, height: spec.height, crownRadius: +rad[Math.floor(rad.length * 0.97)].toFixed(2), triangles: tris, nodes: tris.map((_, i) => `${name}_LOD${i}`) })
  }
  await MeshoptEncoder.ready
  const io = new NodeIO().registerExtensions([EXTMeshoptCompression, EXTTextureWebP]).registerDependencies({ 'meshopt.encoder': MeshoptEncoder })
  await io.write(`${OUT}/models/${id}.glb`, doc)
  const bytes = statSync(`${OUT}/models/${id}.glb`).size
  manifest.species[id] = { latin: spec.latin, kind: spec.kind, file: `models/${id}.glb`, bytes, scale: spec.scale, naturalHeight: spec.height, variants }
  console.log(id, (bytes / 1e6).toFixed(2) + ' MB', variants.map((v) => v.id + ' ' + v.triangles.join('/') + ' r' + v.crownRadius).join('  '))
}

{
  const doc = new Document(), buf = doc.createBuffer(), at = await page.evaluate(() => window.bakeGroundcover())
  doc.createExtension(EXTTextureWebP).setRequired(true)
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE })
  const c = await colorWebp(bleed(raw(at.color), at.w, at.h), at.w, at.h), n = await normalWebp(bleed(raw(at.normal), at.w, at.h), at.w, at.h)
  writeFileSync(`${OUT}/textures/groundcover.webp`, c)
  const tex = (name, i) => doc.createTexture(name).setMimeType('image/webp').setImage(new Uint8Array(i))
  const mat = doc.createMaterial('groundcover').setBaseColorTexture(tex('cover', c)).setNormalTexture(tex('cover_n', n)).setNormalScale(0.7).setAlphaMode('MASK').setAlphaCutoff(0.4).setDoubleSided(true).setRoughnessFactor(0.9).setMetallicFactor(0).setExtras({ foliage: true, translucency: 0.35 })
  const add = nodeWriter(doc, buf, 'groundcover', mat), triangles = {}
  for (const [name, m] of Object.entries(groundcoverMeshes())) triangles[name] = add(name, [[m, mat]])
  await MeshoptEncoder.ready
  await new NodeIO().registerExtensions([EXTMeshoptCompression, EXTTextureWebP]).registerDependencies({ 'meshopt.encoder': MeshoptEncoder }).write(`${OUT}/models/groundcover.glb`, doc)
  manifest.groundcover = { file: 'models/groundcover.glb', bytes: statSync(`${OUT}/models/groundcover.glb`).size, triangles }
  console.log('groundcover', JSON.stringify(manifest.groundcover))
}
writeFileSync(manifestFile, JSON.stringify(manifest, null, 1))

// One shared atlas for all far trees: a row per tree, eight views side by side.
const CELL = 256, VIEWS = 8, rows = Object.entries(manifest.species).filter(([k]) => SPECIES[k].impostor).flatMap(([k, s]) => s.variants.map((v, i) => [k, i, v])).filter(([, , v]) => v.id !== 'fruit_b')
const W = CELL * VIEWS, HH = 4096, col = new Uint8Array(W * HH * 4), nrm = new Uint8Array(W * HH * 4)
if (rows.length * CELL > HH) throw new Error('impostor atlas is full')
for (const [row, [id, i, v]] of rows.entries()) {
  const im = await page.evaluate(([a, b, c, d]) => window.bakeImpostor(a, b, c, d), [id, i, CELL, VIEWS])
  // Bleed per cell, or colours would leak between neighbours.
  for (const [src, dst] of [[raw(im.color), col], [raw(im.normal), nrm]]) dst.set(bleed(src, im.w, im.h), row * CELL * W * 4)
  v.impostor = { row, size: +im.size.toFixed(3) }
}
// A second garden tree of 6 m is a speck where impostors start; it borrows the row of the first.
const fruit = manifest.species.fruit.variants
fruit[1].impostor = { ...fruit[0].impostor }
writeFileSync(`${OUT}/textures/impostors.webp`, await colorWebp(col, W, HH, 86))
writeFileSync(`${OUT}/textures/impostors_n.webp`, await rgba(nrm, W, HH).removeAlpha().resize(W / 2, HH / 2).webp({ quality: 84 }).toBuffer())
manifest.treeRules = TREE_RULES
manifest.impostors = {
  color: 'textures/impostors.webp', normal: 'textures/impostors_n.webp', views: VIEWS, rows: HH / CELL, cell: CELL,
  layout: 'row = variants[].impostor.row counted from the top of the image; column i is seen from azimuth i*45 deg, camera at (sin a, 0, cos a) in tree space. The cell is a square of impostor.size metres, bottom edge on the ground, centred on the trunk. Normals are in tree space, 0.5 = zero.',
}
writeFileSync(manifestFile, JSON.stringify(manifest, null, 1))
await writeKeepout(OUT)
console.log('impostor rows', rows.length)
await browser.close(); await server.close()
