/** Measures, per model, the space a game camera must stay out of and writes it to the manifest. Run by bake.mjs; also works alone. */
import { readFileSync, writeFileSync } from 'node:fs'
import { NodeIO } from '@gltf-transform/core'
import { EXTMeshoptCompression, EXTTextureWebP } from '@gltf-transform/extensions'
import { MeshoptDecoder } from 'meshoptimizer'
import { GAME_DATA } from '../../../paths.mjs'

export async function writeKeepout(out) {
  await MeshoptDecoder.ready
  const io = new NodeIO().registerExtensions([EXTMeshoptCompression, EXTTextureWebP]).registerDependencies({ 'meshopt.decoder': MeshoptDecoder })
  const file = `${out}/manifest.json`, manifest = JSON.parse(readFileSync(file, 'utf8')), r2 = (v) => +v.toFixed(2)
  for (const [id, s] of Object.entries(manifest.species)) {
    const doc = await io.read(`${out}/${s.file}`)
    for (const v of s.variants) {
      const leaf = [], wood = []
      for (const p of doc.getRoot().listNodes().find((n) => n.getName() === v.nodes[0]).getMesh().listPrimitives()) {
        const a = p.getAttribute('POSITION'), e = [0, 0, 0]
        for (let i = 0; i < a.getCount(); i++) { a.getElement(i, e); (p.getMaterial().getName().endsWith('_leaf') ? leaf : wood).push([...e]) }
      }
      const q = (list, f) => { const l = [...list].sort((a, b) => a - b); return l[Math.min(l.length - 1, Math.floor(l.length * f))] ?? 0 }
      if (id === 'hedge') { v.camera = { shape: 'box', halfLength: 1, halfDepth: r2(q(leaf.map((p) => Math.abs(p[2])), 1)), top: v.height }; continue }
      const from = q(leaf.map((p) => p[1]), 0.01), low = Math.max(0, from)
      v.camera = {
        shape: 'cylinder', trunkRadius: r2(q(wood.filter((p) => p[1] < Math.min(2, from * 0.6) && Math.hypot(p[0], p[2]) < 1.2).map((p) => Math.hypot(p[0], p[2])), 0.95) + (from > 0.3 ? 0.25 : 0)),
        crownFrom: r2(low), leafFrom: r2(Math.max(0, q(leaf.map((p) => p[1]), 0))), crownTo: v.height, crownRadius: r2(q(leaf.map((p) => Math.hypot(p[0], p[2])), 0.95)),
      }
    }
  }
  manifest.cameraKeepOut = 'variants[].camera, metres in model space, multiply by the instance scale. cylinder: stay trunkRadius away from the axis below crownFrom, and crownRadius away between crownFrom and crownTo. Under tall crowns the camera is free. box: hedge segment, x along the hedge. If the player stands inside a crown radius anyway, fade that tree instead of pushing the camera.'
  writeFileSync(file, JSON.stringify(manifest, null, 1))
  return manifest
}
if (import.meta.filename === process.argv[1]) {
  const m = await writeKeepout(`${GAME_DATA}/assets/vegetation`)
  for (const s of Object.values(m.species)) for (const v of s.variants) console.log(v.id, JSON.stringify(v.camera))
}
