/**
 * Grass around the camera.
 *
 * The ground is cut into chunks of CHUNK metres; a chunk's tufts are laid out once, sorted by a
 * random rank. With distance only the first ranks are drawn, and each tuft sinks into the ground
 * shortly before its rank is dropped, so density falls off without anything popping.
 * Colour comes from the ground texture under the tuft, so blades vanish into the aerial photo.
 */
import * as THREE from 'three'
import { WINTER_GREEN, lawn } from '../season'
import { sunReachingLeaf, vegetationUniforms } from './foliage'
import { squaresOf, type Trodden } from './trodden'

export type Ground = 'none' | 'lawn' | 'meadow' | 'forest'
export interface GrassWorld {
  heightAt(x: number, z: number): number
  groundAt(x: number, z: number): Ground
  /** False where the ground is still being read and `groundAt` only guesses. */
  known?(x: number, z: number): boolean
  /** Ground colour texture in world space: uv = (x, z) * scale + offset. */
  color: THREE.Texture; colorScale: THREE.Vector2; colorOffset: THREE.Vector2
}

/** Metres. `edge`: width of the strip along paths over which the grass thins out. `layMs`: time per picture for laying out new chunks. */
export const GRASS = { chunk: 3, radius: 30, edge: 0.6, layMs: 1, near: 7, tuftsPerM2: 210, sowPerM2: { lawn: 1, meadow: 0.55, forest: 0.12 }, /** Share of the tufts that stand at all (quality setting). */ share: 1 }

/**
 * Worn spots in lawns, 0 (full turf) to 1 (bare earth). Waves whose lengths share no common
 * multiple, so no two spots are alike. The ground shader uses the same formula (WEAR_GLSL).
 */
export const wear = (x: number, z: number) => {
  const s = Math.sin(x * 0.31 + 1.7 * Math.sin(z * 0.23)) + Math.sin(z * 0.37 + 1.3 * Math.sin(x * 0.19 + 2)) + 0.6 * Math.sin(x * 0.83 + 2.3 * Math.sin(z * 0.47)) * Math.sin(z * 0.71 + 1.9 * Math.sin(x * 0.41)) + 0.22 * Math.sin(x * 4.1 + 2 * Math.sin(z * 2.7)) + 0.16 * Math.sin(z * 7.3 + 2 * Math.sin(x * 5.9))
  const t = Math.min(1, Math.max(0, (s - 1.85) / 0.6))
  return t * t * (3 - 2 * t)
}
export const WEAR_GLSL = /* glsl */ `
  float wear(vec2 p) {
    float s = sin(p.x * 0.31 + 1.7 * sin(p.y * 0.23)) + sin(p.y * 0.37 + 1.3 * sin(p.x * 0.19 + 2.0)) + 0.6 * sin(p.x * 0.83 + 2.3 * sin(p.y * 0.47)) * sin(p.y * 0.71 + 1.9 * sin(p.x * 0.41)) + 0.22 * sin(p.x * 4.1 + 2.0 * sin(p.y * 2.7)) + 0.16 * sin(p.y * 7.3 + 2.0 * sin(p.x * 5.9));
    return smoothstep(1.85, 2.45, s);
  }
  vec3 wearEarth(float grain) { return vec3(0.17, 0.125, 0.075) * (0.55 + 1.6 * grain); }
`

/** Share of tufts still standing at a distance: 1 near the feet, a thin veil at the edge. */
const density = (d: number) => {
  const t = Math.min(1, d / GRASS.radius)
  return Math.max(0, (1 / (1 + Math.pow(d / 7.5, 1.8))) * (1 - Math.pow(t, 4))) * GRASS.share
}

/** Tuft of curved blades. rows = 1 gives 1 triangle per blade, 3 gives 5. */
function tuft(blades: number, rows: number, seed: number) {
  let s = seed
  const R = () => ((s = (s * 16807) % 2147483647) / 2147483647)
  const pos: number[] = [], side: number[] = [], idx: number[] = []
  for (let b = 0; b < blades; b++) {
    const a = R() * 6.283, r = Math.sqrt(R()) * 0.075, x = Math.cos(a) * r, z = Math.sin(a) * r
    const f = R() * 6.283, lean = 0.15 + R() * 0.65, h = 0.55 + R() * 0.55, ph = R(), base = pos.length / 3
    // position: root x, height share, root z;  aBlade: facing x/z * lean, half width sign, phase + blade height
    const v = (t: number, w: number) => { pos.push(x, t, z); side.push(Math.cos(f) * lean, Math.sin(f) * lean, w, Math.floor(ph * 100) + h * 0.5) }
    for (let i = 0; i < rows; i++) { const t = i / rows; v(t, -(1 - t * 0.45)); v(t, 1 - t * 0.45) }
    v(1, 0)
    for (let i = 0; i < rows - 1; i++) { const k = base + i * 2; idx.push(k, k + 1, k + 3, k, k + 3, k + 2) }
    const k = base + (rows - 1) * 2; idx.push(k, k + 1, k + 2)
  }
  const g = new THREE.InstancedBufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aBlade', new THREE.Float32BufferAttribute(side, 4))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3))
  g.setIndex(idx)
  return g
}

function grassMaterial(w: GrassWorld) {
  const m = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide })
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, vegetationUniforms, { uWinter: lawn, uGround: { value: w.color }, uGScale: { value: w.colorScale }, uGOff: { value: w.colorOffset } })
    s.vertexShader = s.vertexShader.replace('#include <common>', /* glsl */ `#include <common>
      attribute vec4 aBlade; attribute vec4 aPos;   // xyz root, w height in metres (0 = gone)
      attribute vec2 aRand;                         // turn, dryness
      uniform float uTime; uniform vec3 uWind; uniform vec2 uGScale; uniform vec2 uGOff;
      varying vec2 vG; varying float vT; varying float vDry; varying float vFar; varying float vAcross; varying float vWood; varying vec2 vSpot;`)
      .replace('#include <beginnormal_vertex>', /* glsl */ `
      float turn = aRand.x * 6.2831853, c0 = cos(turn), s0 = sin(turn);
      vec2 lean = vec2(c0 * aBlade.x - s0 * aBlade.y, s0 * aBlade.x + c0 * aBlade.y);
      // Mostly the ground's own normal, tipped a little by the blade: lit like the lawn it stands on.
      vec3 objectNormal = normalize(vec3(lean.x * 0.55, 1.0, lean.y * 0.55));`)
      .replace('#include <begin_vertex>', /* glsl */ `
      float t = position.y, bladeH = aPos.w * fract(aBlade.w) * 2.0;
      vec2 root = vec2(c0 * position.x - s0 * position.z, s0 * position.x + c0 * position.z) * (0.75 + aPos.w * 2.0);
      vec3 at = aPos.xyz + vec3(root.x, 0.0, root.y);
      vec3 view = at - cameraPosition; float dist = length(view);
      // Blades keep at least about a pixel of width, else they flicker.
      float wide = max(0.0015 + aPos.w * 0.0085, dist * 0.00062);
      vec2 across = normalize(vec2(-lean.y, lean.x) + 0.8 * normalize(vec2(view.z, -view.x)) * sign(dot(vec2(-lean.y, lean.x), vec2(view.z, -view.x)) + 1e-4));
      vec2 dirW = normalize(uWind.xz + 1e-4); float force = length(uWind);
      float wave = sin(dot(at.xz, dirW) * 0.9 - uTime * 2.1) * 0.5 + sin(dot(at.xz, vec2(0.8, -0.6)) * 2.3 - uTime * 3.4 + aBlade.w) * 0.3 + 0.35;
      float bend = t * t * bladeH;
      vec3 transformed = at + vec3(lean.x, 0.0, lean.y) * bend * 0.9 + vec3(dirW.x, 0.0, dirW.y) * bend * wave * force * 0.45;
      transformed.y += t * bladeH * (1.0 - 0.22 * dot(lean, lean));
      transformed.xz += across * aBlade.z * wide * step(0.0005, aPos.w);
      vG = at.xz * uGScale + uGOff; vT = t; vDry = fract(aRand.y + aBlade.w * 0.37); vSpot = at.xz; vWood = step(1.5, aRand.y); vAcross = aBlade.z / max(1.0 - t * 0.6, 0.2); vFar = smoothstep(4.0, 22.0, dist);`)
    s.fragmentShader = s.fragmentShader.replace('#include <common>', /* glsl */ `#include <common>
      uniform sampler2D uGround; uniform float uWinter; ${WINTER_GREEN} uniform vec3 uSunDir; uniform vec3 uSunColor; varying vec2 vG; varying float vT; varying float vDry; varying float vFar; varying float vAcross; varying float vWood; varying vec2 vSpot;`)
      .replace('#include <map_fragment>', /* glsl */ `
      vec3 g = mix(texture2D(uGround, vG).rgb, vec3(0.085, 0.125, 0.035), vWood);
      g = winterGreen(g, uWinter);
      // Root in the shade of its neighbours, tip lighter; together about as bright as the bare photo.
      // Far off the blades are too thin to tell apart, so they take on the plain ground colour.
      diffuseColor.rgb = g * mix(mix(0.3, 1.35, vT), mix(0.86, 1.06, vT), vFar) * mix(vec3(0.86, 0.95, 0.8), vec3(1.16, 1.06, 0.92), vDry);
      // Clover and moss: darker, cooler patches a stride or two across.
      float clover = sin(vSpot.x * 1.9 + 2.0 * sin(vSpot.y * 1.1)) * sin(vSpot.y * 1.6 + 1.7 * sin(vSpot.x * 0.8));
      diffuseColor.rgb *= mix(vec3(1.0), vec3(0.74, 0.92, 0.86), smoothstep(0.25, 0.7, clover));
      // Close up a blade has a pale midrib, fine lengthwise veins and one half turned from the light.
      float close = 1.0 - smoothstep(0.0, 0.35, vFar);
      diffuseColor.rgb *= 1.0 + close * (0.22 * smoothstep(0.25, 0.0, abs(vAcross)) + 0.07 * sin(vAcross * 19.0) - 0.16 * smoothstep(0.0, 0.5, vAcross));
      if (vDry > 0.93) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.36, 0.30, 0.15), 0.6 * vT);`)
      .replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;', 'float faceDirection = 1.0;'))
      .replace('#include <lights_fragment_begin>', () => sunReachingLeaf())
      .replace('#include <lights_fragment_end>', /* glsl */ `#include <lights_fragment_end>
      { vec3 L = normalize((viewMatrix * vec4(uSunDir, 0.0)).xyz);
        float through = pow(saturate(dot(-L, geometryViewDir) * 0.5 + 0.5), 4.0);
        float lit = sunReach / max(uSunColor.g, 0.001);
        reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1.2, 1.15, 0.4) * uSunColor * through * vT * lit * 0.15; }`)
  }
  return m
}

/** The chunk of a layer whose ground is still being read: it is not laid out, and one point of it tells when to look again. */
export class Unread {
  private at: [number, number] | null = null

  constructor(private world: Pick<GrassWorld, 'known'>, private size: number, private edge = 0) {}

  /** Is the ground of this chunk still to come? Then it is noted. */
  has(cx: number, cz: number): boolean {
    const { known } = this.world, { size: S, edge: e } = this
    if (!known) return false
    for (const x of [cx * S - e, (cx + 1) * S + e]) for (const z of [cz * S - e, (cz + 1) * S + e]) if (!known(x, z)) { this.at = [x, z]; return true }
    return false
  }

  /** True once when the noted ground has come. */
  came(): boolean {
    if (!this.at || !this.world.known!(...this.at)) return false
    this.at = null
    return true
  }

  forget(): void { this.at = null }
}

/** Offsets of the chunks round the middle one, nearest first. */
const rings = (() => {
  let made: [number, number][] = [], size = -1
  return (r: number) => {
    if (r !== size) {
      size = r; made = []
      for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) made.push([i, j])
      made.sort((a, b) => Math.hypot(...a) - Math.hypot(...b))
    }
    return made
  }
})()

interface Chunk { data: Float32Array; rank: Float32Array; n: number }
/** So many chunks are kept; about 400 lie within the radius. */
const CHUNKS = 900

export class Grass extends THREE.Group {
  private chunks = new Map<string, Chunk>()
  private tiers: { geo: THREE.InstancedBufferGeometry; pos: THREE.InstancedBufferAttribute; rand: THREE.InstancedBufferAttribute; n: number; tris: number }[] = []
  private last = new THREE.Vector3(1e9, 0, 0)
  private lastDir = new THREE.Vector3()

  /** Fill the lists anew with the next picture (a setting changed). */
  refresh(): void { this.lastDir.set(0, 0, 0) }
  /** What grows there has changed (trodden.ts): laid out anew. */
  forgetAt(circles: readonly Trodden[]): void { for (const k of squaresOf(circles, GRASS.chunk)) this.chunks.delete(k); this.refresh() }
  private waiting = false
  private unread: Unread
  /** One chunk is laid out here before it is stored. */
  private room: { data: Float32Array; rank: Float32Array } | null = null
  drawn = { instances: 0, triangles: 0, updateMs: 0 }

  constructor(private world: GrassWorld, private max = 90000) {
    super()
    this.unread = new Unread(world, GRASS.chunk, GRASS.edge)
    const mat = grassMaterial(world)
    for (const [blades, rows, seed] of [[9, 3, 11], [8, 1, 23]]) {
      const geo = tuft(blades, rows, seed)
      const pos = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage)
      const rand = new THREE.InstancedBufferAttribute(new Float32Array(max * 2), 2).setUsage(THREE.DynamicDrawUsage)
      geo.setAttribute('aPos', pos); geo.setAttribute('aRand', rand)
      const mesh = new THREE.Mesh(geo, mat)
      mesh.frustumCulled = false; mesh.userData.shadow = 'receive'; mesh.renderOrder = 5
      this.add(mesh)
      this.tiers.push({ geo, pos, rand, n: 0, tris: geo.index!.count / 3 })
    }
  }

  private chunk(cx: number, cz: number): Chunk {
    const key = `${cx},${cz}`, hit = this.chunks.get(key)
    if (hit) return hit
    let a = (Math.imul(cx, 73856093) ^ Math.imul(cz, 19349663)) | 0
    const R = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
    const S = GRASS.chunk, total = Math.round(S * S * GRASS.tuftsPerM2)
    const { data, rank } = (this.room ??= { data: new Float32Array(total * 6), rank: new Float32Array(total) })
    let n = 0
    for (let i = 0; i < total; i++) {
      const x = (cx + R()) * S, z = (cz + R()) * S, g = this.world.groundAt(x, z), dice = R(), h = R(), turn = R(), dry = R()
      // looking sideways by a random step makes the edge ragged and thin instead of a stair of map pixels
      const ea = R() * 6.283, er = R() * GRASS.edge
      if (g === 'none' || this.world.groundAt(x + Math.cos(ea) * er, z + Math.sin(ea) * er) === 'none' || dice > GRASS.sowPerM2[g] * (g === 'lawn' ? 1 - 0.93 * wear(x, z) : 1)) continue
      const lump = 0.5 + 0.5 * Math.sin(x * 1.7 + Math.sin(z * 1.3) * 2) * Math.sin(z * 1.9 + Math.sin(x * 0.7))
      const height = g === 'lawn' ? 0.05 + 0.04 * h + 0.02 * lump : g === 'meadow' ? 0.18 + 0.3 * h * (0.5 + lump) : 0.1 + 0.14 * h
      // Under trees the ground is brown, so those blades bring their own green (marked by +2).
      data.set([x, this.world.heightAt(x, z) - 0.004, z, height, turn, g === 'forest' ? dry + 2 : dry], n * 6)
      rank[n++] = i / total
    }
    // only what grows here: most chunks of a city are asphalt
    const c = { data: data.slice(0, n * 6), rank: rank.slice(0, n), n }
    this.chunks.set(key, c)
    if (this.chunks.size > CHUNKS) this.chunks.delete(this.chunks.keys().next().value!)
    return c
  }

  /** Call every frame; true if it did work. It only rebuilds after the camera moved or turned noticeably. */
  update(camera: THREE.PerspectiveCamera): boolean {
    const p = camera.position, dir = camera.getWorldDirection(new THREE.Vector3())
    const still = p.distanceTo(this.last) < 0.5 && dir.dot(this.lastDir) > 0.995
    if (this.unread.came()) this.waiting = true
    if (!this.waiting && still) return false
    this.unread.forget()
    const t0 = performance.now(); let laid = 0; this.waiting = false
    // after a jump (start, teleport) everything at once: one long picture instead of bare ground for seconds
    const budget = p.distanceTo(this.last) > 12 ? Infinity : GRASS.layMs
    this.last.copy(p); this.lastDir.copy(dir)
    const S = GRASS.chunk, r = Math.ceil(GRASS.radius / S), cx = Math.floor(p.x / S), cz = Math.floor(p.z / S)
    const flat = new THREE.Vector2(dir.x, dir.z), steep = Math.abs(dir.y) > 0.75
    if (flat.lengthSq() > 0) flat.normalize()
    const half = Math.atan(Math.tan((camera.fov * Math.PI) / 360) * camera.aspect) + 0.22, cosHalf = Math.cos(Math.min(half, 3))
    if (still) {
      // only ground left over from the last picture: lay it out first, fill the lists once it is complete
      const t = performance.now()
      for (const [i, j] of rings(r)) {
        if (Math.hypot((cx + i + 0.5) * S - p.x, (cz + j + 0.5) * S - p.z) > GRASS.radius + S) continue
        if (performance.now() - t > GRASS.layMs) { this.waiting = true; return true }
        if (!this.chunks.has(`${cx + i},${cz + j}`) && this.unread.has(cx + i, cz + j)) continue
        this.chunk(cx + i, cz + j)
      }
    }
    for (const l of this.tiers) l.n = 0
    const up = Math.max(0, p.y - this.world.heightAt(p.x, p.z) - 1.8)
    for (const [i, j] of rings(r)) {
      const mx = (cx + i + 0.5) * S - p.x, mz = (cz + j + 0.5) * S - p.z, dm = Math.hypot(mx, mz)
      if (dm > GRASS.radius + S) continue
      if (!steep && dm > S * 1.5 && (mx * flat.x + mz * flat.y) / dm < cosHalf) continue
      if (!this.chunks.has(`${cx + i},${cz + j}`)) {
        if (this.unread.has(cx + i, cz + j)) continue
        // laying out all new ground at once would stall the picture: the rest comes with the next ones
        if (laid > budget) { this.waiting = true; continue }
        const a = performance.now(); this.chunk(cx + i, cz + j); laid += performance.now() - a
      }
      const c = this.chunk(cx + i, cz + j), most = density(Math.max(0, Math.hypot(dm, up) - S * 0.75))
      const L = this.tiers[Math.hypot(dm, up) < GRASS.near ? 0 : 1], P = L.pos.array as Float32Array, Q = L.rand.array as Float32Array
      for (let k = 0; k < c.n && c.rank[k] < most; k++) {
        const o = k * 6, d = Math.hypot(c.data[o] - p.x, c.data[o + 2] - p.z, up), show = (density(d) - c.rank[k]) / (0.12 * density(d) + 0.004)
        if (show <= 0 || L.n >= this.max) continue
        const q = L.n++, f = Math.min(1, show)
        P[q * 4] = c.data[o]; P[q * 4 + 1] = c.data[o + 1]; P[q * 4 + 2] = c.data[o + 2]; P[q * 4 + 3] = c.data[o + 3] * f
        Q[q * 2] = c.data[o + 4]; Q[q * 2 + 1] = c.data[o + 5]
      }
    }
    this.drawn = { instances: 0, triangles: 0, updateMs: performance.now() - t0 }
    for (const l of this.tiers) {
      l.geo.instanceCount = l.n
      for (const [a, k] of [[l.pos, 4], [l.rand, 2]] as const) { a.clearUpdateRanges(); a.addUpdateRange(0, l.n * k); a.needsUpdate = true }
      this.drawn.instances += l.n; this.drawn.triangles += l.n * l.tris
    }
    return true
  }
}
