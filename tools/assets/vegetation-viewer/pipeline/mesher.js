/** Turns a skeleton into bark tubes and foliage cards at three detail levels. */
import { rng, add, sub, mul, dot, len, norm, cross, clamp, smooth } from './util.js'

/** Foliage atlas: 2 x 2 tiles. 0,1 = twigs seen from near, 2,3 = whole boughs for the far levels. */
const TILE = [[0, 0], [0.5, 0], [0, 0.5], [0.5, 0.5]]
const PAD = 0.004

export class Mesh {
  constructor() { this.pos = []; this.nor = []; this.uv = []; this.col = []; this.wind = []; this.idx = [] }
  get count() { return this.pos.length / 3 }
  vert(p, n, u, v, c, w) {
    this.pos.push(...p); this.nor.push(...n); this.uv.push(u, v); this.col.push(...c); this.wind.push(...w)
    return this.count - 1
  }
}

/** Wind strength is a function of place only, so twigs and leaves move with the limb they sit on. */
export const swayAt = (spec, p) =>
  clamp(smooth(0.08, 1, p[1] / spec.height) * (0.25 + 0.75 * Math.min(1, Math.hypot(p[0], p[2]) / spec.crownRadius)))

/** Smoothed foliage density: its slope gives soft crown shading, its depth gives occlusion. */
export function densityField(spec, cards) {
  const h = Math.max(spec.crownRadius / 11, 0.05), m = 4 * h
  const lo = [-spec.crownRadius * 1.5 - m, -m, -spec.crownRadius * 1.5 - m]
  const n = [0, 1, 2].map((i) => Math.ceil(((i === 1 ? spec.height + m : -lo[i]) + m - lo[i]) / h))
  let g = new Float32Array(n[0] * n[1] * n[2])
  const at = (x, y, z) => (x < 0 || y < 0 || z < 0 || x >= n[0] || y >= n[1] || z >= n[2] ? 0 : g[x + n[0] * (y + n[1] * z)])
  for (const c of cards) {
    const q = c.mid.map((v, i) => Math.round((v - lo[i]) / h))
    if (q.every((v, i) => v >= 0 && v < n[i])) g[q[0] + n[0] * (q[1] + n[1] * q[2])] += (c.size * c.size) / (h * h)
  }
  for (let pass = 0; pass < 3; pass++)
    for (const ax of [[1, 0, 0], [0, 1, 0], [0, 0, 1]]) {
      const o = new Float32Array(g.length)
      for (let z = 0; z < n[2]; z++) for (let y = 0; y < n[1]; y++) for (let x = 0; x < n[0]; x++)
        o[x + n[0] * (y + n[1] * z)] = 0.25 * at(x - ax[0], y - ax[1], z - ax[2]) + 0.5 * at(x, y, z) + 0.25 * at(x + ax[0], y + ax[1], z + ax[2])
      g = o
    }
  const sample = (p) => {
    const q = p.map((v, i) => (v - lo[i]) / h), b = q.map(Math.floor), f = q.map((v, i) => v - b[i])
    let s = 0
    for (let k = 0; k < 8; k++) {
      const d = [k & 1, (k >> 1) & 1, k >> 2]
      s += at(b[0] + d[0], b[1] + d[1], b[2] + d[2]) * d.reduce((w, e, i) => w * (e ? f[i] : 1 - f[i]), 1)
    }
    return s
  }
  return {
    outward(p) {
      const e = h * 1.2
      const v = [0, 1, 2].map((i) => { const a = [...p], b = [...p]; a[i] -= e; b[i] += e; return sample(a) - sample(b) })
      return len(v) > 1e-4 ? norm(v) : norm([p[0], (p[1] - spec.height * 0.5) * 0.5, p[2]])
    },
    /** Light that still arrives at p: 1 outside the crown, falling towards its inside. */
    light(p, out) {
      const d = norm(add(mul(out, 0.7), [0, 1, 0], 0.6))
      let s = 0
      for (let i = 1; i <= 5; i++) s += sample(add(p, d, i * h * 1.1))
      return Math.exp(-s * 0.17)
    },
  }
}

export function placeCards(spec, sk, seed) {
  const R = rng(seed + 77), { nodes } = sk
  const thin = nodes.map((n, i) => i).filter((i) => nodes[i].tips <= (spec.whorls ? 1 : 3) && nodes[i].parent >= 0 && nodes[i].p[1] > spec.base * spec.height * 0.8)
  const weight = thin.map((i) => (nodes[i].kids.length ? 0.75 : 2.2))
  const sum = weight.reduce((a, b) => a + b, 0), cards = []
  thin.forEach((id, k) => {
    const n = nodes[id], q = (weight[k] / sum) * spec.cards[0], cnt = Math.floor(q) + (R() < q % 1 ? 1 : 0)
    for (let j = 0; j < cnt; j++) {
      const p = add(n.p, sub(nodes[n.parent].p, n.p), R())
      const outw = norm([p[0], 0.25 * (p[1] - spec.height * 0.55), p[2]])
      const side = R.unit()
      let d = norm(add(add(mul(n.dir, spec.whorls ? 0.8 : 0.55), side, 0.75), outw, 0.35))
      d = norm(add(d, [0, -1, 0], spec.droop * R.range(0.4, 1.3)))
      if (spec.box) { // shears: sprays near the outside lie along the cut face, and nothing sticks out
        const a = Math.abs(p[0]) > Math.abs(p[2]) ? 0 : 2
        if (Math.abs(p[a]) > spec.box * 0.6) d[a] *= 0.15
        if (p[1] > spec.height * 0.88) d[1] = Math.min(d[1], 0.1)
        d = norm(d)
        for (const i of [0, 2]) p[i] = clamp(p[i], -spec.box + 0.1 + Math.max(0, -d[i]) * 0.5, spec.box - 0.1 - Math.max(0, d[i]) * 0.5)
      }
      cards.push(makeCard(spec, p, d, spec.cardSize[0] * R.range(0.72, 1.25) * (spec.whorls ? 0.55 + 0.6 * (1 - p[1] / spec.height) : 1), R() < 0.5 ? 0 : 1, R))
    }
  })
  return cards
}

function makeCard(spec, p, d, size, tile, R) {
  const want = norm(add(mul([0, 1, 0], spec.flatness), R.unit(), 1 - spec.flatness * 0.75))
  let s = cross(d, want)
  s = len(s) < 0.05 ? norm(cross(d, [1, 0.1, 0.2])) : norm(s)
  return { p, d, s, n: cross(s, d), size, tile, mid: add(p, d, size * 0.5), phase: R(), hue: R(), fold: R.range(0.1, 0.34), sag: R.range(0.02, 0.22), flip: R() < 0.5 }
}

/** Fewer, larger cards that keep the crown shape: an even subset found by growing a spacing. */
export function thinCards(spec, cards, level, seed) {
  const R = rng(seed + 991 * level), want = spec.cards[level], size = spec.cardSize[level] / spec.cardSize[0]
  const order = cards.map((c) => [R(), c]).sort((a, b) => a[0] - b[0]).map((e) => e[1])
  const pick = (gap) => {
    const cell = new Map(), out = []
    for (const c of order) {
      const q = c.mid.map((v) => Math.floor(v / gap))
      let ok = true
      for (let i = -1; i <= 1 && ok; i++) for (let j = -1; j <= 1 && ok; j++) for (let k = -1; k <= 1 && ok; k++)
        for (const o of cell.get(`${q[0] + i},${q[1] + j},${q[2] + k}`) ?? []) if (len(sub(o.mid, c.mid)) < gap) { ok = false; break }
      if (!ok) continue
      const key = q.join()
      cell.has(key) ? cell.get(key).push(c) : cell.set(key, [c])
      out.push(c)
    }
    return out
  }
  let lo = 0.01, hi = spec.crownRadius, best = order
  for (let i = 0; i < 14; i++) { const m = (lo + hi) / 2, s = pick(m); if (s.length > want) lo = m; else { hi = m; best = s } }
  return best.map((c) => {
    const s = c.size * size
    // Larger cards are pulled inwards by most of what they gained, or the crown would swell.
    return { ...c, size: s, p: add(c.p, c.d, -(s - c.size) * 0.62), tile: 2 + (c.phase < 0.5 ? 0 : 1) }
  })
}

export function foliageMesh(spec, cards, field, noise, level) {
  const m = new Mesh()
  for (const c of cards) {
    const w = c.size * 0.5, [tu, tv] = TILE[c.tile]
    const base = field.outward(c.mid)
    const face = dot(c.n, base) < 0 ? mul(c.n, -1) : c.n
    const l = field.light(c.mid, base)
    // Broad light and dark, warm and cool areas over the crown, plus a little per spray.
    const f = 2.2 / spec.crownRadius, g = noise(c.mid[0] * f + 20, c.mid[1] * f, c.mid[2] * f + 20)
    // Large cards must not differ from each other, or each one shows as a shield.
    const own = level ? 0.5 + (c.hue - 0.5) * 0.3 : c.hue
    const warm = clamp(0.45 * g + 0.3 * own + 0.35 * l)
    const v = (0.4 + 0.6 * l) * (0.8 + 0.2 * own)
    const col = [v * (0.76 + 0.24 * warm), v * (0.86 + 0.14 * warm), v * (0.82 - 0.14 * warm)]
    const rows = [0, 1], ids = []
    const cols = level === 0 ? [-1, 0, 1] : [-1, 1]
    for (const y of rows) for (const x of cols) {
      let p = add(add(c.p, c.d, y * c.size), c.s, x * w)
      if (x) p = add(p, c.n, -c.fold * w)
      p = add(p, [0, -1, 0], c.sag * c.size * y * y)
      const round = norm(sub(p, add(c.mid, base, -c.size * 0.9)))
      const n = norm(add(add(mul(base, level ? 1 : 0.8), round, 0.5), face, level ? 0.06 : 0.3))
      const u = c.flip ? 0.5 - x * 0.5 : 0.5 + x * 0.5
      const fl = y * 0.8 + (x ? 0.2 : 0)
      ids.push(m.vert(p, n, tu + PAD + u * (0.5 - 2 * PAD), 1 - (tv + PAD + y * (0.5 - 2 * PAD)), col, [swayAt(spec, p), fl, c.phase]))
    }
    const k = cols.length
    for (let x = 0; x < k - 1; x++) m.idx.push(ids[x], ids[x + 1], ids[x + k + 1], ids[x], ids[x + k + 1], ids[x + k])
  }
  return m
}

export function barkMesh(spec, sk, field, level) {
  const { nodes, noise } = sk, cut = spec.branchCut[level], m = new Mesh()
  const roots = nodes.map((n, i) => i).filter((i) => nodes[i].parent < 0)
  const stack = roots.map((i) => ({ from: -1, start: i }))
  const segs = (r) => {
    const k = r / spec.trunkRadius
    if (level === 0) return k > 0.45 ? 14 : k > 0.2 ? 8 : k > 0.09 ? 5 : 3
    if (level === 1) return k > 0.45 ? 8 : k > 0.2 ? 5 : 3
    return k > 0.5 ? 5 : 3
  }
  while (stack.length) {
    const { from, start } = stack.pop()
    const chain = []
    if (from >= 0) chain.push({ p: nodes[from].p, r: nodes[start].r })
    let id = start
    for (;;) {
      const n = nodes[id]
      chain.push({ p: n.p, r: n.r })
      const kids = n.kids.filter((k) => nodes[k].r >= cut).sort((a, b) => nodes[b].r - nodes[a].r)
      if (!kids.length) {
        if (n.kids.length) chain.push({ p: nodes[n.kids[0]].p, r: n.r * 0.35 })
        else chain.at(-1).r *= 0.4
        break
      }
      for (const k of kids.slice(1)) stack.push({ from: id, start: k })
      id = kids[0]
    }
    if (chain.length < 2) continue
    if (from < 0 && spec.flare) {
      // Extra rings at the foot so that the root flare is round.
      const a = chain[0], b = chain[1], extra = level === 0 ? [0.12, 0.3, 0.55, 0.9] : level === 1 ? [0.35] : []
      const hgt = len(sub(b.p, a.p))
      chain.splice(1, 0, ...extra.filter((y) => y * spec.trunkRadius * 2.4 < hgt * 0.95).map((y) => {
        const t = (y * spec.trunkRadius * 2.4) / hgt
        return { p: add(a.p, sub(b.p, a.p), t), r: a.r + (b.r - a.r) * t }
      }))
    }
    tube(simplify(chain, level), segs(chain[Math.min(1, chain.length - 1)].r), from < 0)
  }
  return m

  function simplify(c, level) {
    const tol = [0.12, 0.45, 1.2][level]
    const keep = new Set([0, c.length - 1])
    const walk = (a, b) => {
      let worst = 0, at = -1
      const ab = sub(c[b].p, c[a].p), L = len(ab) || 1
      for (let i = a + 1; i < b; i++) {
        const t = clamp(dot(sub(c[i].p, c[a].p), ab) / (L * L))
        const off = len(sub(c[i].p, add(c[a].p, ab, t))) + 1.5 * Math.abs(c[i].r - (c[a].r + (c[b].r - c[a].r) * t))
        const e = off / Math.max(c[i].r, 0.03 * spec.crownRadius * 0.4)
        if (e > worst) { worst = e; at = i }
      }
      if (worst > tol) { keep.add(at); walk(a, at); walk(at, b) }
    }
    walk(0, c.length - 1)
    return c.filter((_, i) => keep.has(i) )
  }

  function tube(c, n, foot) {
    const rep = Math.max(1, Math.round((2 * Math.PI * c[0].r) / (spec.barkTile * 0.75)))
    let v = noise(c[0].p[0] * 3, c[0].p[1] * 3, c[0].p[2] * 3) * 5, ref = null, prev = null
    for (let i = 0; i < c.length; i++) {
      const t = norm(sub(c[Math.min(i + 1, c.length - 1)].p, c[Math.max(i - 1, 0)].p))
      ref = ref ? norm(sub(ref, mul(t, dot(ref, t)))) : norm(cross(t, Math.abs(t[1]) > 0.8 ? [1, 0, 0] : [0, 1, 0]))
      const bi = cross(t, ref), { p, r } = c[i]
      if (i) v += len(sub(p, c[i - 1].p)) / spec.barkTile
      const out = field.outward(p), l = 0.58 + 0.42 * field.light(p, out)
      const twig = smooth(spec.trunkRadius * 0.4, spec.trunkRadius * 0.07, r)
      const hgt = p[1] / spec.height
      const ring = []
      for (let k = 0; k <= n; k++) {
        const a = (k / n) * Math.PI * 2, dir = add(mul(ref, Math.cos(a)), bi, Math.sin(a))
        let rr = r
        if (foot && spec.flare) {
          const y = p[1] / (spec.trunkRadius * 2.4), fall = Math.exp(-y * 2.6)
          rr *= 1 + spec.flare * fall * (0.55 + 0.9 * noise(Math.cos(a) * 2 + 5, y * 0.4, Math.sin(a) * 2 + 5)) + 0.07 * (noise(Math.cos(a) * 1.6, p[1] * 0.35, Math.sin(a) * 1.6) - 0.5)
        }
        const q = add(p, dir, rr)
        if (foot && i === 0) q[1] = -0.12 // a little below ground, so it never floats on a slope
        const soil = foot ? 0.68 + 0.32 * smooth(-0.1, 1.1, q[1]) : 1
        let tint = [1, 1, 1]
        if (spec.barkTop) { const s = smooth(0.34, 0.58, hgt); tint = tint.map((_, j) => spec.barkLow[j] + (spec.barkTop[j] - spec.barkLow[j]) * s) }
        const col = tint.map((x, j) => clamp(x * l * soil * (1 + (spec.twigTint[j] - 1) * twig)))
        ring.push(m.vert(q, dir, (k / n) * rep, v, col, [swayAt(spec, p), 0, 0]))
      }
      if (prev) for (let k = 0; k < n; k++) m.idx.push(prev[k], prev[k + 1], ring[k + 1], prev[k], ring[k + 1], ring[k])
      prev = ring
    }
  }
}

/** A clipped hedge, 2 m long, that joins to itself along x. */
export function hedgeMeshes(spec, seed) {
  const { length: L, height: H, depth: D } = spec.hedge, R = rng(seed)
  const faces = [ // origin, u axis, v axis, outward
    [[0, 0, D / 2], [L, 0, 0], [0, H, 0], [0, 0, 1]], [[0, 0, -D / 2], [L, 0, 0], [0, H, 0], [0, 0, -1]],
    [[0, H, -D / 2], [L, 0, 0], [0, 0, D], [0, 1, 0]],
  ]
  const levels = [0, 1].map((level) => {
    const m = new Mesh(), n = spec.cards[level]
    for (const [o, U, V, N] of faces) {
      const cnt = Math.round((n * len(U) * len(V)) / (L * (2 * H + D)))
      for (let i = 0; i < cnt; i++) {
        const u = (i + R()) / cnt, v = (i * 0.61803 + R() * 0.05) % 1, s = spec.cardSize[level] * R.range(0.75, 1.2)
        const c0 = add(add(add(o, U, u), V, v), N, -0.07 - 0.05 * R())
        const d = norm(add(add(R.unit(), [0, 1, 0], 0.7), N, R.range(0.0, 0.5)))
        const c = makeCard({ flatness: 0 }, [0, 0, 0], d, s, level ? 2 + (R() < 0.5 ? 0 : 1) : R() < 0.5 ? 0 : 1, R)
        // Lie roughly along the clipped face.
        c.s = norm(cross(d, norm(add(N, R.unit(), 0.55)))); c.n = cross(c.s, d); c.p = add(c0, d, -s * 0.5); c.mid = c0
        const low = 0.35 + 0.65 * smooth(0, H * 0.7, c0[1]), g = (0.72 + 0.28 * c.hue) * low
        const col = [g * (0.8 + 0.2 * R()), g, g * 0.8]
        const w = s / 2, [tu, tv] = TILE[c.tile], ids = []
        for (const y of [0, 1]) for (const x of [-1, 1]) {
          const p = add(add(c.p, d, y * s), c.s, x * w)
          p[1] = clamp(p[1], -0.02, H + 0.06)
          const nn = norm(add(add(N, R.unit(), 0.25), [0, 1, 0], 0.25 * smooth(0.5 * H, H, c0[1])))
          ids.push(m.vert(p, nn, tu + PAD + (0.5 + x / 2) * (0.5 - 2 * PAD), 1 - (tv + PAD + y * (0.5 - 2 * PAD)), col, [0.02 * smooth(0, H, p[1]), 0.35 * y, c.phase]))
        }
        m.idx.push(ids[0], ids[1], ids[3], ids[0], ids[3], ids[2])
      }
    }
    return m
  })
  return { levels, core: hedgeBox(spec, 0.09, 0.42), far: hedgeBox(spec, 0, 1) }
}

/** Box with the clipped-foliage texture; `inset` turns it into the dark inside of the hedge. */
function hedgeBox(spec, inset, shade) {
  const { length: L, height: H, depth: D } = spec.hedge, m = new Mesh(), h = H - inset, d = D / 2 - inset
  const quad = (pts, n, vs) => {
    const c = pts.map((p, i) => m.vert(p, n, p[0] / 2, vs[i], [1, 1, 1].map(() => shade * (0.45 + 0.55 * smooth(0, H * 0.7, p[1]))), [0, 0, 0]))
    m.idx.push(c[0], c[1], c[2], c[0], c[2], c[3])
  }
  quad([[0, 0, d], [L, 0, d], [L, h, d], [0, h, d]], norm([0, 0.15, 1]), [0, 0, h / 2, h / 2])
  quad([[L, 0, -d], [0, 0, -d], [0, h, -d], [L, h, -d]], norm([0, 0.15, -1]), [0, 0, h / 2, h / 2])
  quad([[0, h, d], [L, h, d], [L, h, -d], [0, h, -d]], [0, 1, 0], [0.1, 0.1, 0.1 + d, 0.1 + d])
  // End caps, seen only where a hedge stops.
  quad([[L, 0, d], [L, 0, -d], [L, h, -d], [L, h, d]], [1, 0, 0], [0, 0, h / 2, h / 2])
  quad([[0, 0, -d], [0, 0, d], [0, h, d], [0, h, -d]], [-1, 0, 0], [0, 0, h / 2, h / 2])
  for (const k of [12, 13, 14, 15, 16, 17, 18, 19]) m.uv[k * 2] = (m.pos[k * 3 + 2] + d) / 2
  return m
}
