/** Runs in the browser: renders foliage atlases and far-view impostors on the graphics card. */
import * as THREE from 'three'
import { SPECIES } from './species.js'
import { rng, norm, cross, add, mul, clamp } from './util.js'
import { loadSpecies } from '../src/foliage.ts'

const renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true })
const image = (src) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error(src)); i.src = src })
const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 32768) s += String.fromCharCode.apply(null, u8.subarray(i, i + 32768)); return btoa(s) }

/** Leaf sheet + the gain that brings its mean colour to the wanted leaf colour. */
async function leafSheet(name, target) {
  const img = await image(`/veg/source/leaves/${name}.png`), c = document.createElement('canvas')
  c.width = img.width; c.height = img.height
  const g = c.getContext('2d'); g.drawImage(img, 0, 0)
  const d = g.getImageData(0, 0, c.width, c.height).data, s = [0, 0, 0]
  let n = 0
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200) { n++; for (let k = 0; k < 3; k++) s[k] += d[i + k] }
  const tex = new THREE.Texture(img)
  tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.anisotropy = 8; tex.needsUpdate = true
  return { tex, cells: img.width / 256, gain: target.map((t, k) => t / (s[k] / n)) }
}

/** Collects leaves, needles and twigs of one spray, in metres, base at (0,0), growing along +y. */
class Spray {
  constructor(R) { this.R = R; this.leaves = []; this.sticks = [] }
  leaf(p, dir, len, extra = {}) { this.leaves.push({ p, dir: norm(dir), len, cell: this.R(), tint: this.R(), roll: extra.roll ?? (this.R() - 0.5) * 1.5, wide: extra.wide ?? 1 }) }
  /** Shrinks the spray so that no leaf is cut off at the tile edge. */
  fit(size) {
    let x = 0, y = 0
    for (const l of this.leaves) { const e = add(l.p, l.dir, l.len), w = l.len * l.wide * 0.35; x = Math.max(x, Math.abs(e[0]) + w, Math.abs(l.p[0])); y = Math.max(y, e[1] + w, l.p[1]) }
    const kx = (size * 0.492) / x, ky = (size * 0.985) / y, k = Math.min(kx, ky)
    // A little more width than height is fine for a spray and fills the tile.
    const sx = Math.min(kx, k * 1.12), sy = Math.min(ky, k * 1.12), m = (p) => [p[0] * sx, p[1] * sy, p[2]]
    for (const l of this.leaves) { l.p = m(l.p); l.len *= k }
    this.sticks = this.sticks.map(([a, b, c, d]) => [m(a), m(b), c, d])
  }
  stick(a, b, ra, rb) { this.sticks.push([a, b, ra, rb]) }
  /** Walks a curved twig and calls `at` along it. */
  twig(p, ang, length, r0, bend, at, z = 0) {
    const n = Math.max(3, Math.ceil(length / 0.05))
    let q = [p[0], p[1], p[2]], a = ang
    for (let i = 0; i < n; i++) {
      a += bend / n + (this.R() - 0.5) * 0.12
      const o = add(q, [Math.sin(a), Math.cos(a), z / length], length / n)
      this.stick(q, o, r0 * (1 - (0.8 * i) / n), r0 * (1 - (0.8 * (i + 1)) / n))
      q = o
      at?.(q, a, (i + 1) / n, length / n)
    }
    return q
  }
}

function leafTwig(sp, spec, p, ang, length, r, z) {
  const R = sp.R, L = spec.leafLen, side = { v: R() < 0.5 ? 1 : -1 }
  let travelled = 0
  const gap = L * (spec.compound ? 0.5 : 0.33)
  const place = (q, a, s) => {
    const la = a + s * ((spec.leafAngle + (R() - 0.5) * 34) * Math.PI) / 180, k = L * R.range(0.68, 1.12)
    const lift = R.range(-0.45, 0.5), dir = [Math.sin(la), Math.cos(la), lift]
    if (!spec.compound) return sp.leaf(add(q, dir, k * 0.04), dir, k)
    // Horse chestnut: leaflets fan out from the end of a long stalk.
    const hub = add(q, dir, k * 0.42)
    sp.stick(q, hub, 0.0022, 0.0016)
    for (let i = 0; i < spec.compound; i++) {
      const f = (i / (spec.compound - 1)) * 2 - 1, b = la + f * 2.15
      sp.leaf(hub, [Math.sin(b), Math.cos(b), lift * 0.4 - 0.25 * Math.abs(f)], k * 0.72 * (1 - 0.45 * Math.abs(f)), { roll: (R() - 0.5) * 0.5, wide: 0.62 })
    }
  }
  const end = sp.twig(p, ang, length, r, (R() - 0.5) * 0.5, (q, a, t, step) => {
    travelled += step
    while (travelled > gap) { travelled -= gap; if (t > 0.12) { place(q, a, side.v); side.v *= -1 } }
  }, z)
  place(end, ang, 0)
}

function needleTwig(sp, spec, p, ang, length, r, z) {
  const R = sp.R, { len, width, tuft } = spec.needles
  sp.twig(p, ang, length, r, (R() - 0.5) * 0.4, (q, a, t, step) => {
    if (tuft && t < 0.3) return
    for (let i = 0; i < Math.ceil(step * (tuft ? 700 : 620)); i++) {
      const s = R() < 0.5 ? 1 : -1, b = a + s * (tuft ? R.range(0.15, 1.15) : R.range(0.5, 1.15))
      const k = len * R.range(0.7, 1.15), o = add(q, [Math.sin(a), Math.cos(a), 0], -R() * step), dz = R.range(-0.6, 0.6)
      sp.leaves.push({ p: o, dir: norm([Math.sin(b), Math.cos(b), dz]), len: k, cell: 0, tint: R(), roll: 0, wide: width / len })
    }
  }, z)
}

/** order 1: a twig with side twigs. order 2: a whole bough with branched side twigs. */
function buildSpray(spec, size, order, seed) {
  const R = rng(seed), sp = new Spray(R), end = spec.needles ? needleTwig : leafTwig
  const L = spec.needles ? spec.needles.len : spec.leafLen
  const grow = (p, a, length, r, ord, z) => {
    if (ord === 0) return end(sp, spec, p, a, length, r, z)
    let s = R() < 0.5 ? 1 : -1, last = 0
    const n = ord === 2 ? 13 : spec.needles ? 15 : Math.round(clamp(length / (L * 0.62), 6, 14))
    sp.twig(p, a, length * (spec.needles ? 0.95 : 0.8), r, (R() - 0.5) * 0.5, (q, b, t) => {
      while (t * n > last + 1) {
        last++; s *= -1
        // Side twigs are longest a third of the way up: a spray is leaf-shaped, never a square.
        const reach = length * 0.6 * Math.sin(Math.PI * clamp(0.16 + 0.8 * t)) * R.range(0.6, 1.1)
        if (reach > L * 0.4) grow(q, b + s * R.range(0.6, 1.1), reach, r * 0.55, ord - 1, R.range(-0.12, 0.12) * length)
      }
    }, z)
    const tip = sp.sticks.at(-1)[1]
    end(sp, spec, tip, a, length * 0.18, r * 0.4, 0)
  }
  grow([0, 0, 0], 0, size * 0.93, size * 0.006, order, 0)
  sp.fit(size)
  return sp
}

const VERT = `
attribute vec4 aLeaf; varying vec2 vUv; varying vec3 vN; varying float vTint; varying float vZ; uniform float uCells; uniform float uNeedle;
void main(){ vec3 p=position; float x=p.x*2.; 
  vUv=vec2((floor(aLeaf.x*uCells)+0.004+(p.x+0.5)*0.992)/uCells, p.y);
  if(uNeedle>.5) p.x*=1.0-0.6*p.y;
  p.z += 0.13*abs(x)*(1.-uNeedle) - 0.20*p.y*p.y*(1.-uNeedle);
  vec3 n=normalize(vec3(-0.45*sign(x)*step(.01,abs(x)),0.3*p.y,1.));
  vec4 w=instanceMatrix*vec4(p,1.); vN=normalize(mat3(instanceMatrix)*n); vTint=aLeaf.y; vZ=w.z; gl_Position=projectionMatrix*viewMatrix*w; }`
const FRAG = `
uniform sampler2D uMap; uniform vec3 uGain; uniform float uMode; uniform float uNeedle; uniform float uDepth; varying vec2 vUv; varying vec3 vN; varying float vTint; varying float vZ;
void main(){ vec4 t=uNeedle>.5?vec4(uGain,1.):texture2D(uMap,vUv); if(t.a<.5) discard; vec3 n=normalize(vN); if(n.z<0.) n=-n;
  if(uMode>.5){ gl_FragColor=vec4(n*.5+.5,1.); return; }
  vec3 c=uNeedle>.5?uGain:t.rgb*uGain;
  c*=mix(vec3(.80,.84,.78),vec3(1.16,1.12,1.0),vTint);
  c*=mix(.5,1.08,smoothstep(-uDepth,uDepth*.7,vZ));   // leaves behind lie in the shade of those in front
  gl_FragColor=vec4(c,1.); }`

function sprayGroup(sp, sheet, depth, needle) {
  const g = new THREE.Group()
  const leaf = needle ? new THREE.PlaneGeometry(1, 1, 1, 1) : new THREE.PlaneGeometry(1, 1, 4, 4)
  leaf.translate(0, 0.5, 0)
  const u = { uMap: { value: sheet?.tex ?? null }, uGain: { value: new THREE.Vector3(...(needle ? needle.map((c) => c / 255) : sheet.gain)) }, uCells: { value: sheet?.cells ?? 1 }, uMode: { value: 0 }, uNeedle: { value: needle ? 1 : 0 }, uDepth: { value: depth } }
  const mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: u, side: THREE.DoubleSide })
  const mesh = new THREE.InstancedMesh(leaf, mat, sp.leaves.length), data = new Float32Array(sp.leaves.length * 4)
  sp.leaves.forEach((l, i) => {
    let x = norm(cross(l.dir, [Math.sin(l.roll), 0, Math.cos(l.roll)]))
    const z = cross(x, l.dir)
    mesh.setMatrixAt(i, new THREE.Matrix4().makeBasis(new THREE.Vector3(...mul(x, l.len * l.wide)), new THREE.Vector3(...mul(l.dir, l.len)), new THREE.Vector3(...mul(z, l.len))).setPosition(...l.p))
    data.set([l.cell * 0.9999, l.tint, 0, 0], i * 4)
  })
  leaf.setAttribute('aLeaf', new THREE.InstancedBufferAttribute(data, 4))
  mesh.frustumCulled = false
  g.add(mesh)
  if (sp.sticks.length) {
    const pos = [], nor = []
    for (const [a, b, ra, rb] of sp.sticks) {
      const s = norm([b[1] - a[1], a[0] - b[0], 0]), v = [add(a, s, -ra), add(a, s, ra), add(b, s, rb), add(b, s, -rb)]
      for (const k of [0, 1, 2, 0, 2, 3]) { pos.push(...v[k]); nor.push(...norm(add(mul(s, k === 1 || k === 2 ? 0.8 : -0.8), [0, 0, 1]))) }
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
    const m = new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { uMode: u.uMode }, vertexShader: 'varying vec3 vN; void main(){vN=normal;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}', fragmentShader: 'varying vec3 vN; uniform float uMode; void main(){ vec3 n=normalize(vN); gl_FragColor=uMode>.5?vec4(n*.5+.5,1.):vec4(vec3(.33,.28,.20)*(.6+.4*n.x),1.); }' })
    const s = new THREE.Mesh(geo, m); s.frustumCulled = false; g.add(s)
  }
  g.userData.mode = u.uMode
  return g
}

/** Renders at 4x and averages by coverage, so edges carry leaf colour and clean alpha. */
function capture(scene, cam, w, h, ss = 4) {
  const rt = new THREE.WebGLRenderTarget(w * ss, h * ss, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter })
  renderer.setRenderTarget(rt); renderer.setClearColor(0, 0); renderer.clear(); renderer.render(scene, cam)
  const px = new Uint8Array(w * h * ss * ss * 4), out = new Uint8Array(w * h * 4)
  renderer.readRenderTargetPixels(rt, 0, 0, w * ss, h * ss, px)
  renderer.setRenderTarget(null); rt.dispose()
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let r = 0, g = 0, b = 0, a = 0
    for (let j = 0; j < ss; j++) for (let i = 0; i < ss; i++) {
      const k = 4 * ((y * ss + j) * w * ss + x * ss + i), q = px[k + 3]
      r += px[k] * q; g += px[k + 1] * q; b += px[k + 2] * q; a += q
    }
    const o = 4 * ((h - 1 - y) * w + x)
    if (a) { out[o] = r / a; out[o + 1] = g / a; out[o + 2] = b / a }
    out[o + 3] = a / (ss * ss)
  }
  return out
}

function blit(dst, W, src, w, h, x0, y0) { for (let y = 0; y < h; y++) dst.set(src.subarray(y * w * 4, (y + 1) * w * 4), ((y0 + y) * W + x0) * 4) }

/** 1024 px foliage atlas of a species: two twigs, two boughs (y up in the texture). */
window.bakeAtlas = async (id) => {
  const spec = SPECIES[id], sheet = spec.leaves ? await leafSheet(spec.leaves, spec.leafColor) : null
  const col = new Uint8Array(1024 * 1024 * 4), nrm = new Uint8Array(1024 * 1024 * 4), T = 512
  for (let t = 0; t < 4; t++) {
    const far = t >= 2, size = far ? spec.cardSize[1] * 0.85 : spec.cardSize[0]
    const g = sprayGroup(buildSpray(spec, size, (far ? 2 : 1) + (spec.needles && !spec.needles.tuft && !far ? 1 : 0), 11 + t * 7 + id.length), sheet, size * 0.1, spec.needles && spec.leafColor)
    const scene = new THREE.Scene(); scene.add(g)
    const cam = new THREE.OrthographicCamera(-size / 2, size / 2, size, 0, -9, 9)
    const x0 = (t % 2) * T, y0 = far ? 0 : T // image rows run downwards
    blit(col, 1024, capture(scene, cam, T, T), T, T, x0, y0)
    g.userData.mode.value = 1
    blit(nrm, 1024, capture(scene, cam, T, T), T, T, x0, y0)
  }
  return { w: 1024, h: 1024, color: b64(col), normal: b64(nrm) }
}

/** Seamless 2 m tile of a clipped hedge face. */
window.bakeHedgeFace = async () => {
  const spec = SPECIES.hedge, sheet = await leafSheet(spec.leaves, spec.leafColor), R = rng(5), sp = new Spray(R)
  for (let i = 0; i < 9000; i++) {
    const x = R() * 2, y = R() * 2, a = R() * 6.28, z = R.range(-0.09, 0.05), l = spec.leafLen * R.range(0.7, 1.15), c = R(), roll = (R() - 0.5) * 2, t = R()
    const dir = norm([Math.sin(a), Math.cos(a), R.range(-0.1, 0.6)])
    for (const ox of [-2, 0, 2]) for (const oy of [-2, 0, 2]) if (x + ox > -0.1 && x + ox < 2.1 && y + oy > -0.1 && y + oy < 2.1) sp.leaves.push({ p: [x + ox, y + oy, z], dir, len: l, cell: c, tint: t, roll, wide: 1 })
  }
  const g = sprayGroup(sp, sheet, 0.07), scene = new THREE.Scene(); scene.add(g)
  const cam = new THREE.OrthographicCamera(0, 2, 2, 0, -9, 9), color = capture(scene, cam, 1024, 1024, 3)
  g.userData.mode.value = 1
  return { w: 1024, h: 1024, color: b64(color), normal: b64(capture(scene, cam, 1024, 1024, 3)) }
}

/** 1024 px atlas for litter, ivy, fern frond, seed heads and flowers (tiles: groundcover.js). */
window.bakeGroundcover = async () => {
  const col = new Uint8Array(1024 * 1024 * 4), nrm = new Uint8Array(1024 * 1024 * 4)
  const tile = (groups, w, h, x, y, W, H, cx = 0) => {
    const scene = new THREE.Scene(); scene.add(...groups)
    const cam = new THREE.OrthographicCamera(cx - w / 2, cx + w / 2, h, 0, -9, 9)
    groups.forEach((g) => (g.userData.mode.value = 0)); blit(col, 1024, capture(scene, cam, W, H), W, H, x, y)
    groups.forEach((g) => (g.userData.mode.value = 1)); blit(nrm, 1024, capture(scene, cam, W, H), W, H, x, y)
  }
  const heap = (R, n, len, spread, lift) => { // leaves lying about, thinning towards a ragged rim
    const sp = new Spray(R)
    for (let i = 0; i < n; i++) {
      const a = R() * 6.28, r = Math.pow(R(), 0.62) * spread * (0.8 + 0.2 * Math.sin(a * 5 + 1)), b = R() * 6.28, l = len * R.range(0.7, 1.15)
      const d = [Math.sin(b), Math.cos(b), R.range(-0.15, 0.3)]
      sp.leaf(add([Math.cos(a) * r, 0.35 + Math.sin(a) * r, R() * lift], norm(d), -l / 2), d, l, { roll: (R() - 0.5) * 0.9 })
    }
    return sp
  }
  const oak = await leafSheet('litter_oak', [96, 74, 52]), beech = await leafSheet('litter', [80, 60, 46]), ivy = await leafSheet('ivy', [46, 66, 32])
  tile([sprayGroup(heap(rng(1), 90, 0.09, 0.3, 0.03), oak, 0.04), sprayGroup(heap(rng(2), 130, 0.075, 0.3, 0.03), beech, 0.04)], 0.7, 0.7, 0, 0, 512, 512)
  tile([sprayGroup(heap(rng(3), 150, 0.062, 0.31, 0.05), ivy, 0.05)], 0.7, 0.7, 512, 0, 512, 512)
  { // fern frond: leaflets on side ribs, widest a third of the way up
    const R = rng(7), sp = new Spray(R), H = 0.7
    sp.stick([0, 0, 0], [0, H * 0.97, 0], 0.0035, 0.0008)
    for (let i = 0; i < 30; i++) for (const s of [-1, 1]) {
      const t = 0.1 + 0.88 * (i / 29), L = (0.17 * Math.pow(Math.sin(Math.PI * Math.min(1, 0.12 + 0.88 * Math.pow(t, 0.72))), 0.75) + 0.006) * R.range(0.88, 1.06), a = s * (1.35 - 0.45 * t + R.range(-0.07, 0.07)), dir = [Math.sin(a), Math.cos(a), 0], p = [0, t * H, 0]
      sp.stick(p, add(p, dir, L), 0.001, 0.0004)
      const n = Math.max(2, Math.round(L / 0.0085))
      for (let k = 0; k < n; k++) for (const q of [-1, 1]) { const f = (k + 0.5) / n, b = a + q * 1.05; sp.leaves.push({ p: add(p, dir, f * L), dir: norm([Math.sin(b), Math.cos(b), 0.15]), len: 0.021 * (1.05 - 0.75 * f), cell: 0.5, tint: 0.3 + 0.4 * R(), roll: 0, wide: 0.75 }) }
    }
    tile([sprayGroup(sp, await leafSheet('birch', [68, 90, 42]), 0.05)], 0.35, 0.7, 0, 512, 256, 512)
  }
  { // grass stalks with seed heads
    const R = rng(9), sp = new Spray(R)
    for (let i = 0; i < 7; i++) { const x = (i / 6 - 0.5) * 0.2, a = (x * 1.2 + R.range(-0.08, 0.08)), h = R.range(0.42, 0.62), top = [x + Math.sin(a) * h, h, 0]; sp.stick([x * 0.6, 0, 0], top, 0.0012, 0.0008); sp.leaf(add(top, [Math.sin(a), 1, 0], -0.11), [Math.sin(a), Math.cos(a), 0], R.range(0.16, 0.24), { roll: 0 }) }
    tile([sprayGroup(sp, await leafSheet('seedhead', [150, 128, 88]), 1)], 0.4, 0.8, 256, 512, 256, 512)
  }
  const daisy = new Spray(rng(3)); daisy.leaves.push({ p: [0, 0.01, 0], dir: [0, 1, 0], len: 0.98, cell: 0.1, tint: 0.5, roll: 0, wide: 1 })
  tile([sprayGroup(daisy, await leafSheet('daisy', [205, 200, 176]), 1)], 1, 1, 512, 512, 256, 256)
  { // buttercup, painted: five glossy petals
    const c = document.createElement('canvas'); c.width = c.height = 256
    const g = c.getContext('2d', { willReadFrequently: true }); g.translate(128, 128)
    for (let i = 0; i < 5; i++) { g.save(); g.rotate((i * Math.PI * 2) / 5); const f = g.createRadialGradient(0, 0, 10, 0, -60, 90); f.addColorStop(0, '#c89a10'); f.addColorStop(0.6, '#f0cc22'); f.addColorStop(1, '#f7dc3c'); g.fillStyle = f; g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(-78, -40, -56, -122, 0, -116); g.bezierCurveTo(56, -122, 78, -40, 0, 0); g.fill(); g.restore() }
    g.fillStyle = '#b8a01c'; for (let i = 0; i < 40; i++) { g.beginPath(); g.arc(Math.cos(i * 2.4) * Math.sqrt(i) * 4.4, Math.sin(i * 2.4) * Math.sqrt(i) * 4.4, 4, 0, 7); g.fill() }
    g.setTransform(1, 0, 0, 1, 0, 0)
    const d = g.getImageData(0, 0, 256, 256).data; blit(col, 1024, d, 256, 256, 768, 512)
    const n = new Uint8Array(d.length); for (let i = 0; i < d.length; i += 4) n.set([128, 128, 255, d[i + 3]], i); blit(nrm, 1024, n, 256, 256, 768, 512)
  }
  for (let y = 800; y < 860; y++) for (let x = 772; x < 830; x++) { const o = 4 * (y * 1024 + x); col.set([84, 108, 48, 255], o); nrm.set([128, 128, 255, 255], o) }
  return { w: 1024, h: 1024, color: b64(col), normal: b64(nrm) }
}

/** Eight views around one tree: colour with crown shading, and normals in tree space. */
window.bakeImpostor = async (id, variant, cell, views) => {
  const sp = await loadSpecies('/veg/', id), v = sp.variants[variant], lod = v.lods[0]
  const scene = new THREE.Scene(), box = new THREE.Box3()
  const uMode = { value: 0 }
  for (const part of lod) {
    part.geometry.computeBoundingBox(); box.union(part.geometry.boundingBox)
    const src = part.material
    const m = new THREE.ShaderMaterial({
      side: THREE.DoubleSide, uniforms: { map: { value: src.map }, uMode, uLeaf: { value: src.userData.foliage ? 1 : 0 } },
      vertexShader: 'attribute vec3 color; varying vec2 vUv; varying vec3 vC; varying vec3 vN; void main(){vUv=uv;vC=color;vN=normal;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}',
      fragmentShader: `uniform sampler2D map; uniform float uMode,uLeaf; varying vec2 vUv; varying vec3 vC; varying vec3 vN;
        void main(){ vec4 t=texture2D(map,vUv); if(uLeaf>.5&&t.a<.4) discard; if(uMode>.5){gl_FragColor=vec4(normalize(vN)*.5+.5,1.);return;}
        vec3 c=t.rgb*vC*(uLeaf>.5?1.:.55); /* limbs stand in the shade of the crown */ gl_FragColor=vec4(pow(c,vec3(1./2.2)),1.);}`,
    })
    const mesh = new THREE.Mesh(part.geometry, m); mesh.frustumCulled = false; scene.add(mesh)
  }
  const half = Math.max(box.max.y / 2, -box.min.x, box.max.x, -box.min.z, box.max.z) * 1.02, size = half * 2
  const W = cell * views, col = new Uint8Array(W * cell * 4), nrm = new Uint8Array(W * cell * 4)
  for (let i = 0; i < views; i++) {
    const a = (i / views) * Math.PI * 2, cam = new THREE.OrthographicCamera(-half, half, size, 0, 0, 200)
    cam.position.set(Math.sin(a) * 100, 0, Math.cos(a) * 100); cam.lookAt(0, 0, 0); cam.updateMatrixWorld()
    uMode.value = 0; blit(col, W, capture(scene, cam, cell, cell), cell, cell, i * cell, 0)
    uMode.value = 1; blit(nrm, W, capture(scene, cam, cell, cell), cell, cell, i * cell, 0)
  }
  return { w: W, h: cell, size, color: b64(col), normal: b64(nrm) }
}
window.ready = true
