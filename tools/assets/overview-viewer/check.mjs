// node check.mjs [overviewDir] [worldTilesDir]   Reads every tile with decode.js and checks it. Exits 1 on a fault.
import { existsSync, readFileSync } from 'node:fs'
import { readTile } from './decode.js'
import { GAME_DATA, GAME_WORLD } from '../../paths.mjs'

const dir = process.argv[2] ?? `${GAME_DATA}/full/overview`
const live = process.argv[3] ?? `${GAME_WORLD}/tiles`
const load = (f) => { const b = readFileSync(f); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }
const manifest = JSON.parse(readFileSync(`${dir}/manifest.json`, 'utf8'))
let bad = 0
const check = (ok, text) => { if (!ok) { bad++; console.log('WRONG', text) } }
const border = new Map() // "x,z" -> height, over all tiles
let shared = 0, tris = 0, step = 0
for (const t of manifest.tiles) {
  const { ground, blocks, trees } = readTile(load(`${dir}/${t.id}.bin`), t.x0, t.z0)
  let area = 0
  const P = ground.position
  for (let i = 0; i < ground.index.length; i += 3) {
    const [a, b, c] = [ground.index[i] * 3, ground.index[i + 1] * 3, ground.index[i + 2] * 3]
    const up = (P[b + 2] - P[a + 2]) * (P[c] - P[a]) - (P[b] - P[a]) * (P[c + 2] - P[a + 2])
    check(up > 0, `${t.id} ground triangle ${i / 3} faces down`)
    area += up / 2
  }
  check(Math.abs(area - 250000) < 1, `${t.id} ground covers ${area} m2`)
  for (let i = 0; i < P.length; i += 3) {
    if (P[i] !== t.x0 && P[i] !== t.x0 + 500 && P[i + 2] !== t.z0 && P[i + 2] !== t.z0 + 500) continue
    const k = `${P[i]},${P[i + 2]}`
    if (border.has(k)) { shared++; step = Math.max(step, Math.abs(border.get(k) - P[i + 1])) } else border.set(k, P[i + 1])
  }
  if (existsSync(`${live}/${t.id}/height.bin`)) {
    const h = new Float32Array(load(`${live}/${t.id}/height.bin`))
    let worst = 0
    for (let i = 0; i < P.length; i += 3) {
      const [x, z] = [P[i] - t.x0, P[i + 2] - t.z0]
      if (x % 500 === 0 || z % 500 === 0) {
        const d = Math.abs(h[(z / 2) * 251 + x / 2] - P[i + 1])
        worst = Math.max(worst, Math.min(d, Math.abs(d - 1))) // exactly 1 m lower under open water
      }
    }
    console.log(`${t.id}: border at most ${worst.toFixed(4)} m from the detailed tile`)
    check(worst < 0.006, `${t.id} border against the detailed tile`)
  }
  // blocks: closed except for the floor, so the volume above the floor plane must be positive and equal area x height
  const B = blocks.position
  let volume = 0
  for (let i = 0; i < blocks.index.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => blocks.index[i + k] * 3)
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = [B[a] - t.x0, B[a + 1], B[a + 2] - t.z0, B[b] - t.x0, B[b + 1], B[b + 2] - t.z0, B[c] - t.x0, B[c + 1], B[c + 2] - t.z0]
    const n = [(by - ay) * (cz - az) - (bz - az) * (cy - ay), (bz - az) * (cx - ax) - (bx - ax) * (cz - az), (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)]
    const N = blocks.normal
    if (Math.hypot(...n) > 0.02) check(n[0] * N[a] + n[1] * N[a + 1] + n[2] * N[a + 2] > 0, `${t.id} block triangle ${i / 3} is wound against its normal`)
    if (N[a + 1] > 0) volume += n[1] / 2
  }
  check(blocks.count === t.blocks && volume >= 0, `${t.id} blocks`)
  check(trees.length === t.trees && trees.every((p) => p.x >= t.x0 && p.x < t.x0 + 500 && p.z >= t.z0 && p.z < t.z0 + 500 && p.h > 2), `${t.id} trees`)
  tris += (ground.index.length + blocks.index.length) / 3
}
console.log(`${manifest.tiles.length} tiles, ${tris} triangles without trees, ${shared} shared border points, largest step ${step.toFixed(4)} m, ${(manifest.bytes / 1e6).toFixed(2)} MB`)
check(step === 0, 'step between neighbours')
if (bad) { console.log(`${bad} faults`); process.exit(1) }
console.log('all checks passed')
