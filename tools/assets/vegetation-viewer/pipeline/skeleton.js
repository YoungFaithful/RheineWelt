/**
 * Grows the woody skeleton of one tree.
 * The crown is filled by space colonisation (Runions et al. 2007): points are scattered in the
 * crown outline of the species, branches grow towards the nearest points, reached points vanish.
 */
import { rng, noise3, add, sub, mul, dot, len, norm, clamp } from './util.js'

export function growSkeleton(spec, seed) {
  const R = rng(seed), noise = noise3(seed)
  const H = spec.height, yb = spec.base * H, ch = H - yb
  const nodes = [] // { p, parent, kids, dir, r, tips }
  const push = (p, parent) => {
    const n = { p, parent, kids: [], dir: parent >= 0 ? norm(sub(p, nodes[parent].p)) : [0, 1, 0] }
    nodes.push(n)
    if (parent >= 0) nodes[parent].kids.push(nodes.length - 1)
    return nodes.length - 1
  }
  const prof = (t) => {
    const x = clamp(t) * (spec.profile.length - 1), i = Math.min(spec.profile.length - 2, Math.floor(x))
    return spec.profile[i] + (spec.profile[i + 1] - spec.profile[i]) * (x - i)
  }
  /** Crown radius at a height, pushed in and out by lobes. */
  const outline = (y, phi) => {
    const t = (y - yb) / ch
    if (t < 0 || t > 1) return 0
    if (spec.box) return spec.box / Math.max(Math.abs(Math.cos(phi)), Math.abs(Math.sin(phi)))
    const f = spec.lobeFreq, a = noise(Math.cos(phi) * f + 9, t * f * 2.2, Math.sin(phi) * f + 9)
    return spec.crownRadius * prof(t) * (1 + spec.lobeAmp * (a - 0.62) * 2)
  }

  const step = spec.whorls ? 0.5 : Math.cbrt(spec.crownRadius ** 2 * ch) * 0.048
  const canGrow = []
  const trunk = (x0, z0, top, lean) => {
    let id = push([x0, 0, z0], -1)
    const n = Math.max(4, Math.round(top / step)), ph = R() * 9, ph2 = R() * 9
    const ids = [id]
    for (let i = 1; i <= n; i++) {
      const y = (top * i) / n, w = spec.wander * H * Math.min(1, y / (0.25 * H))
      const x = x0 + lean[0] * y + w * (Math.sin((y / H) * 7 + ph) - Math.sin(ph)), z = z0 + lean[1] * y + w * (Math.sin((y / H) * 5.6 + ph2) - Math.sin(ph2))
      id = push([x, y, z], id)
      ids.push(id)
    }
    return ids
  }

  if (spec.stems) {
    for (let i = 0; i < spec.stems; i++) {
      const a = (i / spec.stems) * 6.283 + R() * 0.7, l = R.range(0.25, 0.75)
      const ids = trunk(Math.cos(a) * 0.08, Math.sin(a) * 0.08, spec.trunkTop * H * R.range(0.7, 1.2), [Math.cos(a) * l, Math.sin(a) * l])
      canGrow.push(ids.at(-1), ids.at(-2))
    }
  } else {
    const ids = trunk(0, 0, spec.trunkTop * H * 0.995, [R.range(-0.012, 0.012), R.range(-0.012, 0.012)])
    canGrow.push(ids.at(-1))
    if (spec.whorls) return finish(whorls(ids))
    let az = R() * 6.28
    for (let s = 0; s < spec.scaffolds; s++) {
      const f = (s + R.range(0, 0.7)) / spec.scaffolds
      const y0 = yb * 0.92 + (spec.trunkTop * H - yb * 0.92) * f
      const root = ids[clamp(Math.round((y0 / (spec.trunkTop * H)) * (ids.length - 1)), 1, ids.length - 1)]
      az += 2.399 + R.range(-0.35, 0.35)
      // Lower limbs reach out flatter than upper ones.
      const ang = ((spec.scaffoldAngle + (0.5 - f) * 26 + R.range(-8, 8)) * Math.PI) / 180
      let d = [Math.cos(az) * Math.sin(ang), Math.cos(ang), Math.sin(az) * Math.sin(ang)]
      const reach = outline(clamp(nodes[root].p[1] + 0.12 * ch, yb, H * 0.96), az) * spec.scaffoldReach * R.range(0.75, 1.15)
      let id = root, l = 0
      while (l < reach) {
        d = norm(add(add(d, R.unit(), 0.13), [0, 1, 0], 0.05))
        id = push(add(nodes[id].p, d, step), id)
        l += step
        if (l > reach * 0.3) canGrow.push(id)
      }
      canGrow.push(id)
    }
  }

  // Points to be reached: denser near the outside, with gaps so that the sky shows through.
  const kill = step * 2.1
  const vol = 0.62 * Math.PI * spec.crownRadius ** 2 * ch
  const want = Math.round(clamp((vol / kill ** 3) * 1.5, 250, 2600))
  const pts = []
  for (let guard = 0; pts.length < want && guard < want * 90; guard++) {
    const y = yb + R() * ch, phi = R() * 6.2832, rho = Math.sqrt(R()) * spec.crownRadius * 1.4
    const lim = outline(y, phi)
    if (rho > lim || R() > (rho / lim) ** spec.shell + 0.12) continue
    const f = 3.1 / spec.crownRadius
    if (noise(Math.cos(phi) * rho * f + 50, y * f * 1.25, Math.sin(phi) * rho * f + 50) < spec.voidThr) continue
    pts.push({ p: [Math.cos(phi) * rho, y, Math.sin(phi) * rho], n: -1, d: Infinity })
  }
  const relate = (id) => {
    const q = nodes[id].p
    for (const a of pts) {
      const d = Math.hypot(a.p[0] - q[0], a.p[1] - q[1], a.p[2] - q[2])
      if (d < a.d) { a.d = d; a.n = id }
    }
  }
  canGrow.forEach(relate)
  for (let it = 0; it < 400 && pts.length; it++) {
    const pull = new Map()
    for (const a of pts) {
      const v = mul(sub(a.p, nodes[a.n].p), 1 / a.d)
      pull.set(a.n, add(pull.get(a.n) ?? [0, 0, 0], v))
    }
    const born = []
    for (const [id, v] of pull) {
      const n = nodes[id]
      if (n.kids.length > 3) continue
      const d = norm(add(add(add(norm(v), n.dir, spec.inertia), [0, 1, 0], spec.tropism), R.unit(), 0.16))
      // A node that keeps growing in a direction it already took would only stack twigs.
      if (n.kids.some((k) => dot(nodes[k].dir, d) > 0.9)) continue
      born.push(push(add(n.p, d, step), id))
    }
    if (!born.length) break
    born.forEach(relate)
    for (let i = pts.length - 1; i >= 0; i--) if (pts[i].d < kill) pts.splice(i, 1)
  }
  return finish()

  /** Spruce: tiers of branches with a hanging, upturned sweep. */
  function whorls(ids) {
    const s = 0.34
    for (let y = yb; y < H * 0.985; y += R.range(0.42, 0.6) * (y > H * 0.8 ? 0.75 : 1)) {
      const t = (y - yb) / ch, n = 6 + Math.floor(R() * 2), a0 = R() * 6.28
      for (let i = 0; i < n; i++) {
        const az = a0 + ((i + R.range(-0.25, 0.25)) / n) * 6.283
        const reach = Math.max(0.25, spec.crownRadius * prof(t) * R.range(0.72, 1.14))
        let id = ids[clamp(Math.round((y / H) * (ids.length - 1)), 1, ids.length - 1)]
        const k = Math.max(2, Math.round(reach / s))
        for (let j = 1; j <= k; j++) {
          const f = j / k, sink = -0.5 * (1 - t) + 0.45 * t + f * 0.42
          const d = norm([Math.cos(az + R.range(-0.12, 0.12)), sink, Math.sin(az + R.range(-0.12, 0.12))])
          id = push(add(nodes[id].p, d, reach / k), id)
        }
      }
    }
  }

  function finish() {
    for (let i = nodes.length - 1; i >= 0; i--) {
      const n = nodes[i]
      n.tips = n.kids.length ? n.kids.reduce((s, k) => s + nodes[k].tips, 0) : 1
    }
    // Pipe model: cross-sections add up; the exponent is chosen so the foot has the wanted girth.
    const stems = nodes.filter((n) => n.parent < 0)
    for (const s of stems) s.stem = true
    const total = Math.max(...stems.map((s) => s.tips), 3)
    const ex = Math.log(total) / Math.log(spec.trunkRadius / spec.tipRadius)
    for (const n of nodes) {
      n.r = spec.tipRadius * n.tips ** (1 / ex)
      // Even without side limbs a trunk tapers.
      if (!spec.stems) n.r *= 1 + 0.12 * (1 - clamp(n.p[1] / (0.5 * H)))
    }
    // Take the kinks out of the limbs.
    for (let k = 0; k < 2; k++)
      for (const n of nodes) {
        if (n.parent < 0 || !n.kids.length) continue
        const big = nodes[n.kids.reduce((a, b) => (nodes[b].r > nodes[a].r ? b : a))]
        const m = mul(add(nodes[n.parent].p, big.p), 0.5)
        n.p = add(mul(n.p, 0.55), m, 0.45)
      }
    for (const n of nodes) if (n.parent >= 0) n.dir = norm(sub(n.p, nodes[n.parent].p))
    return { nodes, noise, step }
  }
}
