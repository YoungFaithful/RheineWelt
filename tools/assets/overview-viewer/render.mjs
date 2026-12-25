// node render.mjs <texDir> <out.ppm> '<{from,to,fov,w,h}>' [detailed ids]   Software picture of the overview tier, no browser.
// texDir holds {tile}.rgb: 512x512 raw sRGB, made by render.py, which also calls this.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { heightAt, readTile } from './decode.js'
import { GAME_DATA } from '../../paths.mjs'

const [texDir, out, viewText] = process.argv.slice(2)
const dir = `${GAME_DATA}/full/overview`
const { from, to, fov = 50, w = 1920, h = 1000 } = JSON.parse(viewText)
const load = (f) => { const b = readFileSync(f); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }
const sub = (a, b) => a.map((v, i) => v - b[i])
const unit = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l) }
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const f = unit(sub(to, from)), r = unit(cross(f, [0, 1, 0])), u = cross(r, f)
const k = h / 2 / Math.tan((fov * Math.PI) / 360)
const rgb = new Uint8ClampedArray(w * h * 3), depth = new Float32Array(w * h)
for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) rgb.set([176 + y / h * 40, 200 + y / h * 25, 226], (y * w + x) * 3)
const sun = unit([-0.5, 0.75, 0.45])
const fog = [205, 216, 226]
const view = (x, y, z) => { const d = [x - from[0], y - from[1], z - from[2]]; return [d[0] * r[0] + d[1] * r[1] + d[2] * r[2], d[0] * u[0] + d[1] * u[1] + d[2] * u[2], d[0] * f[0] + d[1] * f[1] + d[2] * f[2]] }
function tri(A, B, C, colour, uv, tex) { // A..C world; colour rgb or null with uv+tex
  const v = [view(...A), view(...B), view(...C)]
  if (v.some((p) => p[2] < 2)) return
  const p = v.map((q) => [w / 2 + (q[0] / q[2]) * k, h / 2 - (q[1] / q[2]) * k, 1 / q[2]])
  const x0 = Math.max(0, Math.floor(Math.min(p[0][0], p[1][0], p[2][0]))), x1 = Math.min(w - 1, Math.ceil(Math.max(p[0][0], p[1][0], p[2][0])))
  const y0 = Math.max(0, Math.floor(Math.min(p[0][1], p[1][1], p[2][1]))), y1 = Math.min(h - 1, Math.ceil(Math.max(p[0][1], p[1][1], p[2][1])))
  const den = (p[1][1] - p[2][1]) * (p[0][0] - p[2][0]) + (p[2][0] - p[1][0]) * (p[0][1] - p[2][1])
  if (x0 > x1 || y0 > y1 || Math.abs(den) < 1e-9) return
  const n = unit(cross(sub(B, A), sub(C, A)))
  const light = 0.62 + 0.55 * Math.max(0, n[0] * sun[0] + n[1] * sun[1] + n[2] * sun[2])
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const a = ((p[1][1] - p[2][1]) * (x + 0.5 - p[2][0]) + (p[2][0] - p[1][0]) * (y + 0.5 - p[2][1])) / den
    const b = ((p[2][1] - p[0][1]) * (x + 0.5 - p[2][0]) + (p[0][0] - p[2][0]) * (y + 0.5 - p[2][1])) / den
    const c = 1 - a - b
    if (a < 0 || b < 0 || c < 0) continue
    const iz = a * p[0][2] + b * p[1][2] + c * p[2][2], o = y * w + x
    if (iz <= depth[o]) continue
    depth[o] = iz
    let col = colour
    if (tex) {
      const s = (a * uv[0] * p[0][2] + b * uv[2] * p[1][2] + c * uv[4] * p[2][2]) / iz, t = (a * uv[1] * p[0][2] + b * uv[3] * p[1][2] + c * uv[5] * p[2][2]) / iz
      const q = (Math.min(511, Math.max(0, Math.floor((1 - t) * 512))) * 512 + Math.min(511, Math.max(0, Math.floor(s * 512)))) * 3
      col = [tex[q], tex[q + 1], tex[q + 2]]
    }
    const m = Math.min(0.75, Math.max(0, (1 / iz - 1500) / 9000))
    for (let i = 0; i < 3; i++) rgb[o * 3 + i] = col[i] * light * (1 - m) + fog[i] * m
  }
}
const manifest = JSON.parse(readFileSync(`${dir}/manifest.json`, 'utf8'))
for (const t of manifest.tiles) {
  const d = readTile(load(`${dir}/${t.id}.bin`), t.x0, t.z0)
  const tex = existsSync(`${texDir}/${t.id}.rgb`) ? new Uint8Array(load(`${texDir}/${t.id}.rgb`)) : null
  const at = (m, i) => [m.position[i * 3], m.position[i * 3 + 1], m.position[i * 3 + 2]]
  const g = d.ground
  for (let i = 0; i < g.index.length; i += 3) {
    const [a, b, c] = [g.index[i], g.index[i + 1], g.index[i + 2]]
    tri(at(g, a), at(g, b), at(g, c), [255, 0, 255], [g.uv[a * 2], g.uv[a * 2 + 1], g.uv[b * 2], g.uv[b * 2 + 1], g.uv[c * 2], g.uv[c * 2 + 1]], tex)
  }
  const b = d.blocks
  for (let i = 0; i < b.index.length; i += 3) {
    const [p, q, s] = [b.index[i], b.index[i + 1], b.index[i + 2]]
    const view3 = sub(at(b, p), from) // backs are skipped: shows at once if a wall is turned inside out
    if (view3[0] * b.normal[p * 3] + view3[1] * b.normal[p * 3 + 1] + view3[2] * b.normal[p * 3 + 2] < 0) tri(at(b, p), at(b, q), at(b, s), b.color.subarray(p * 3, p * 3 + 3))
  }
  for (const p of d.trees) {
    const y = heightAt(d.grid, t.x0, t.z0, p.x, p.z), c = [58 + p.seed / 9 + (1 - p.green) * 26, 74 + p.seed / 9 + (1 - p.green) * 10, 44 + p.seed / 14]
    const ring = [0, 1, 2, 3, 4, 5].map((i) => [p.x + Math.cos(i * 1.047 + p.seed) * p.r * 1.1, y + p.h * 0.5, p.z + Math.sin(i * 1.047 + p.seed) * p.r * 1.1])
    ring.forEach((a, i) => { const e = ring[(i + 1) % 6]; tri(a, [p.x, y + p.h, p.z], e, c); tri(a, e, [p.x, y + p.h * 0.12, p.z], c) })
  }
}
for (const wt of JSON.parse(readFileSync(`${texDir}/water-tris.json`, 'utf8'))) tri(wt.slice(0, 3), wt.slice(3, 6), wt.slice(6, 9), [92, 122, 138])
writeFileSync(out, Buffer.concat([Buffer.from(`P6\n${w} ${h}\n255\n`), Buffer.from(rgb.buffer)]))
