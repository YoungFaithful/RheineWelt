/** Small plants and litter for scattering. All share one 1024 px atlas; see `bakeGroundcover` for its tiles. */
import { rng, add, mul, norm, cross } from './util.js'
import { Mesh } from './mesher.js'

/** Tiles as [x, y, w, h], fractions of the image with y down. */
export const TILES = {
  litter: [0, 0, 0.5, 0.5], ivy: [0.5, 0, 0.5, 0.5], fern: [0, 0.5, 0.25, 0.5], seedhead: [0.25, 0.5, 0.25, 0.5],
  daisy: [0.5, 0.5, 0.25, 0.25], buttercup: [0.75, 0.5, 0.25, 0.25], green: [0.76, 0.8, 0.02, 0.02],
}
const uv = (t, u, v) => { const [x, y, w, h] = TILES[t], e = 0.003; return [x + e + u * (w - 2 * e), y + e + (1 - v) * (h - 2 * e)] }

/** Slightly crumpled patch lying on the ground. */
function patch(m, R, tile, size, lift, n, wind) {
  const a = R() * 6.28, c = Math.cos(a), s = Math.sin(a), ids = [], tilt = [R.range(-0.05, 0.05), R.range(-0.05, 0.05)]
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
    const x = (i / n - 0.5) * size, z = (j / n - 0.5) * size, rim = Math.max(Math.abs(i / n - 0.5), Math.abs(j / n - 0.5)) * 2
    const y = lift * (1 - 0.75 * rim * rim) + R() * lift * 0.5 + x * tilt[0] + z * tilt[1]
    ids.push(m.vert([c * x - s * z, Math.max(0.006, y), s * x + c * z], norm([R.range(-0.25, 0.25), 1, R.range(-0.25, 0.25)]), ...uv(tile, i / n, 1 - j / n), [1, 1, 1], [0, wind * R(), R()]))
  }
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const k = j * (n + 1) + i; m.idx.push(k, k + n + 1, k + n + 2, k, k + n + 2, k + 1) }
}

function fern(R, fronds) {
  const m = new Mesh()
  for (let f = 0; f < fronds; f++) {
    const a = (f / fronds) * 6.283 * 2.4 + R() * 0.5, L = R.range(0.5, 0.85), W = L * 0.42, rise = R.range(0.75, 1.25), n = 5, out = [Math.cos(a), 0, Math.sin(a)], side = [-out[2], 0, out[0]]
    let p = mul(out, 0.03), prev = null
    for (let i = 0; i <= n; i++) {
      const t = i / n, ang = rise - t * t * 1.5 - t * 0.25, d = add(mul(out, Math.cos(ang)), [0, 1, 0], Math.sin(ang))
      if (i) p = add(p, d, L / n)
      const nn = norm(add(cross(side, d), [0, 1, 0], 0.6)), up = nn[1] < 0 ? mul(nn, -1) : nn, sh = 0.45 + 0.55 * t
      const row = [-1, 0, 1].map((x) => m.vert(add(add(p, side, (x * W) / 2), [0, 1, 0], x ? -0.12 * W : 0), norm(add(up, side, x * 0.35)), ...uv('fern', 0.5 + x / 2, t), [sh, sh, sh], [0, t * 0.8, f / fronds]))
      if (prev) for (const k of [0, 1]) m.idx.push(prev[k], prev[k + 1], row[k + 1], prev[k], row[k + 1], row[k])
      prev = row
    }
  }
  return m
}

function stalks(R) {
  const m = new Mesh()
  for (let c = 0; c < 3; c++) {
    const a = (c / 3) * 3.1416 + R() * 0.4, s = [Math.cos(a), 0, Math.sin(a)], h = R.range(0.62, 0.85), w = h * 0.5, o = [R.range(-0.06, 0.06), 0, R.range(-0.06, 0.06)], lean = [R.range(-0.1, 0.1), 0, R.range(-0.1, 0.1)], ids = []
    for (const y of [0, 0.5, 1]) for (const x of [-0.5, 0.5]) ids.push(m.vert(add(add(add(o, s, x * w), [0, h, 0], y), lean, y * y), norm([s[2] * 0.3, 1, -s[0] * 0.3]), ...uv('seedhead', x + 0.5, y), [1, 1, 1].map((v) => v * (0.55 + 0.45 * y)), [0, y * y * 1, R()]))
    m.idx.push(ids[0], ids[1], ids[3], ids[0], ids[3], ids[2], ids[2], ids[3], ids[5], ids[2], ids[5], ids[4])
  }
  return m
}

function flowers(R, tile, count, height, size, spread) {
  const m = new Mesh()
  for (let i = 0; i < count; i++) {
    const a = R() * 6.28, r = Math.sqrt(R()) * spread, h = height * R.range(0.7, 1.25), o = [Math.cos(a) * r, 0, Math.sin(a) * r], top = add(o, [R.range(-0.15, 0.15) * h, h, R.range(-0.15, 0.15) * h]), ph = R(), b = R() * 6.28
    const w = 0.0016, sd = [Math.cos(b) * w, 0, Math.sin(b) * w], g = uv('green', 0.5, 0.5)
    const st = [add(o, sd, -1), add(o, sd), top].map((p, k) => m.vert(p, [0, 1, 0], ...g, [0.8, 0.8, 0.8], [0, k === 2 ? 0.8 : 0, ph]))
    m.idx.push(...st)
    const n = norm([R.range(-0.45, 0.45), 1, R.range(-0.45, 0.45)]), u = norm(cross(n, [Math.cos(b), 0.01, Math.sin(b)])), v = cross(n, u), s = (size / 2) * R.range(0.8, 1.15)
    const q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => m.vert(add(add(add(top, u, x * s), v, y * s), n, 0.15 * s), n, ...uv(tile, 0.5 + x / 2, 0.5 + y / 2), [1, 1, 1], [0, 0.8, ph]))
    m.idx.push(q[0], q[1], q[2], q[0], q[2], q[3])
  }
  return m
}

export function groundcoverMeshes() {
  const R = rng(31), one = (f) => { const m = new Mesh(); f(m); return m }
  return {
    litter_a: one((m) => { patch(m, R, 'litter', 0.75, 0.022, 3, 0) }), litter_b: one((m) => { patch(m, R, 'litter', 0.6, 0.03, 3, 0); patch(m, R, 'litter', 0.45, 0.05, 2, 0) }),
    ivy_a: one((m) => { patch(m, R, 'ivy', 0.8, 0.05, 3, 0.1); patch(m, R, 'ivy', 0.62, 0.1, 3, 0.15); patch(m, R, 'ivy', 0.42, 0.14, 2, 0.15) }),
    fern_a: fern(R, 11), fern_b: fern(R, 8), seedhead_a: stalks(R), seedhead_b: stalks(R),
    daisy_a: flowers(R, 'daisy', 6, 0.085, 0.024, 0.16), buttercup_a: flowers(R, 'buttercup', 4, 0.3, 0.024, 0.14),
  }
}
