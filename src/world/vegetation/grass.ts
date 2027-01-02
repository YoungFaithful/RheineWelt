/**
 * Grass around the camera.
 *
 * The ground is cut into chunks of CHUNK metres; a chunk's tufts are laid out once, sorted by a
 * random rank. With distance only the first ranks are drawn, and each tuft sinks into the ground
 * shortly before its rank is dropped, so density falls off without anything popping. What is left
 * grows wider meanwhile, so the lawn stays closed.
 * A blade has the colour the ground's own shader (surfaces.ts) gives to the spot under its root, and
 * the same light, so grass, bare lawn and distant photo read as one surface.
 * Nothing grows outside the grass: every root keeps a hand's breadth from the border, and towards it
 * tufts are fewer, shorter and more upright, so no tip reaches over a kerb.
 */
import * as THREE from 'three'
import type { Bounds } from '../../core/types'
import { isOn } from '../../core/switches'
import { WINTER_GREEN, lawn } from '../season'
import { SURFACE_LOOK, detailTexture } from '../surfaces'
import { sunReachingLeaf, vegetationUniforms } from './foliage'
import { squaresOf, type Trodden } from './trodden'

export type Ground = 'none' | 'lawn' | 'meadow' | 'forest'

/** Linear light: grass has at least this much red and at most this much blue for its green; the same shares as `vGreen` in ../ground-variety.ts. */
export const GRASS_HUE = { red: 0.55, blue: 0.5 }
/** GLSL (switch `warmGrass`): what lies in a blue shadow of the air photo is green all the same. */
export const warmGrass = (on: boolean): string => on ? `g = vec3(max(g.r, g.g * ${GRASS_HUE.red}), g.g, min(g.b, g.g * ${GRASS_HUE.blue}));` : ''
export interface GrassWorld {
  heightAt(x: number, z: number): number
  groundAt(x: number, z: number): Ground
  /** False where the ground is still being read and `groundAt` only guesses. */
  known?(x: number, z: number): boolean
  /** Which green the lawn has there: 0 = the ground's own, 1 = a verge of the street kit, 2, 3, 4 = the greens of gardens. */
  greenAt?(x: number, z: number): number
  /** Ground colour texture in world space: uv = (x, z) * scale + offset. */
  color: THREE.Texture; colorScale: THREE.Vector2; colorOffset: THREE.Vector2
}

/** Metres between two pictures that only a jump covers: a picture at 200 km/h would have to take over a second. */
const JUMP = 60

/**
 * Metres. `edge`: width of the strip along other ground over which the grass gets shorter and thinner. `layMs`: time per
 * picture for laying out new chunks. `near`, `middle`: up to where blades have three pieces and two. `knee`: where half of
 * the tufts are left, as a share of `radius`.
 */
export const GRASS = { chunk: 3, radius: 30, edge: 0.4, layMs: 1, near: 3.5, middle: 9, knee: 0.21, tuftsPerM2: 210, sowPerM2: { lawn: 1, meadow: 0.55, forest: 0.12 }, /** Share of the tufts that stand at all (quality setting). */ share: 1 }

/**
 * Worn spots in lawns, 0 (full turf) to 1 (bare earth). Waves whose lengths share no common
 * multiple, so no two spots are alike.
 */
export const wear = (x: number, z: number) => {
  const s = Math.sin(x * 0.31 + 1.7 * Math.sin(z * 0.23)) + Math.sin(z * 0.37 + 1.3 * Math.sin(x * 0.19 + 2)) + 0.6 * Math.sin(x * 0.83 + 2.3 * Math.sin(z * 0.47)) * Math.sin(z * 0.71 + 1.9 * Math.sin(x * 0.41)) + 0.22 * Math.sin(x * 4.1 + 2 * Math.sin(z * 2.7)) + 0.16 * Math.sin(z * 7.3 + 2 * Math.sin(x * 5.9))
  const t = Math.min(1, Math.max(0, (s - 1.85) / 0.6))
  return t * t * (3 - 2 * t)
}
/** Share of tufts still standing at a distance: 1 near the feet, a thin veil at the edge. The shader widens blades by the same curve. */
const density = (d: number) => {
  const t = d / GRASS.radius
  return t >= 1 ? 0 : (1 / (1 + Math.pow(t / GRASS.knee, 2.2))) * (1 - t * t * t * t) * GRASS.share
}

/** Tuft of curved blades. rows = 1 gives 1 triangle per blade, 3 gives 5. */
function tuft(blades: number, rows: number, seed: number) {
  let s = seed
  const R = () => ((s = (s * 16807) % 2147483647) / 2147483647)
  const pos: number[] = [], side: number[] = [], idx: number[] = []
  for (let b = 0; b < blades; b++) {
    const a = R() * 6.283, r = Math.sqrt(R()) * 0.09, x = Math.cos(a) * r, z = Math.sin(a) * r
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

const vec = (v: readonly number[]) => `vec3(${v.map((x) => x.toFixed(4)).join(', ')})`
/** x = GRASS.radius, y = metres to the knee: one value for all blades. */
const uReach = { value: new THREE.Vector2(30, 6) }

/** Standard, not Lambert: the sky lights the ground through the environment map, which only this kind takes in full. */
function grassMaterial(w: GrassWorld) {
  const m = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.95, metalness: 0 })
  // No depth: the shading of corners (look.ts) would take a lawn for a heap of corners and make it a fifth darker than the
  // ground beside it. Blades are therefore drawn from far to near.
  m.depthWrite = false
  m.name = 'grass'
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, vegetationUniforms, { uReach, uWinter: lawn, uDetail: { value: detailTexture() }, uGround: { value: w.color }, uGScale: { value: w.colorScale }, uGOff: { value: w.colorOffset } })
    s.vertexShader = s.vertexShader.replace('#include <common>', /* glsl */ `#include <common>
      attribute vec4 aBlade; attribute vec4 aPos;   // xyz root, w height in metres (0 = gone)
      attribute vec3 aRand;                         // turn; dryness + 2 x sort (0 lawn, 1 forest, 2 verge, 3 to 5 gardens); 0 at the border .. 1 inside
      uniform float uTime; uniform vec3 uWind; uniform vec2 uGScale; uniform vec2 uGOff; uniform vec2 uReach; uniform sampler2D uGround; uniform sampler2D uDetail; uniform float uWinter;
      varying vec3 vBase; varying float vT; varying float vDry; varying float vFar; varying float vAcross;
      ${WINTER_GREEN}
      float lumOf(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
      // What surfaces.ts (streets.ts on a verge, gardens/ground.ts in a garden) gives the ground at this spot. The picture of
      // ground tones holds the lawn near the camera (groundTone); farther off the ground turns into the plain photo.
      vec3 groundUnder(vec2 xz, float sort, float dist) {
        float broad = textureLod(uDetail, xz * 0.023, 0.0).r - 0.5;
        float patchy = (textureLod(uDetail, mat2(0.28, 0.96, -0.96, 0.28) * xz * 0.171, 1.0).a - 0.5) * 0.12 + broad * 0.05;
        const vec3 LAWN = ${vec(SURFACE_LOOK.lawn.colour)};
        vec3 g = textureLod(uGround, xz * uGScale + uGOff, 1.0).rgb;
        if (sort > 2.5) g = LAWN * (sort < 3.5 ? vec3(0.86, 0.94, 0.9) : sort < 4.5 ? vec3(1.0) : vec3(1.2, 1.08, 1.0)) * (1.0 + broad * 0.3);
        else if (sort > 0.5 && sort < 1.5) g = mix(g, lumOf(g) * vec3(0.8, 1.13, 0.35), 0.5); // forest floor: brown litter, and what grows on it is half green
        else {
          vec3 plain = LAWN * (lumOf(g) / lumOf(LAWN));
          float hue = sort > 1.5 ? 0.5 : mix(1.0, 1.0 / ${SURFACE_LOOK.lawn.hue.toFixed(2)}, smoothstep(26.0, 46.0, dist));
          g = max(mix(plain, g, hue), vec3(0.0));
        }
        ${warmGrass(isOn('warmGrass') && isOn('groundVariety'))}
        return winterGreen(g, uWinter) * (1.0 + patchy);
      }`)
      .replace('#include <beginnormal_vertex>', /* glsl */ `
      float turn = aRand.x * 6.2831853, c0 = cos(turn), s0 = sin(turn);
      vec2 lean = vec2(c0 * aBlade.x - s0 * aBlade.y, s0 * aBlade.x + c0 * aBlade.y);
      // Mostly the ground's own normal, tipped a little by the blade: lit like the lawn it stands on.
      vec3 objectNormal = normalize(vec3(lean.x * 0.35 * position.y, 1.0, lean.y * 0.35 * position.y));`)
      .replace('#include <begin_vertex>', /* glsl */ `
      float t = position.y, inside = aRand.z;
      vec2 root = vec2(c0 * position.x - s0 * position.z, s0 * position.x + c0 * position.z) * (0.75 + aPos.w * 2.0) * mix(0.4, 1.0, inside);
      vec3 at = aPos.xyz + vec3(root.x, 0.0, root.y);
      vec3 view = at - cameraPosition; float dist = length(view);
      float gone = pow(dist / uReach.y, 2.2), bladeH = aPos.w * fract(aBlade.w) * 2.0 * (1.0 - 0.8 * smoothstep(0.7, 1.0, dist / uReach.x));
      // Fewer blades are wider ones, and none is thinner than about a pixel, else they flicker.
      float wide = max((0.0026 + aPos.w * 0.013) * min(sqrt(1.0 + gone), 3.0), dist * 0.00062) * mix(0.6, 1.0, inside);
      vec2 across = normalize(vec2(-lean.y, lean.x) + 0.8 * normalize(vec2(view.z, -view.x)) * sign(dot(vec2(-lean.y, lean.x), vec2(view.z, -view.x)) + 1e-4));
      lean *= mix(0.2, 1.0, inside);
      vec2 dirW = normalize(uWind.xz + 1e-4); float force = length(uWind) * inside;
      float wave = sin(dot(at.xz, dirW) * 0.9 - uTime * 2.1) * 0.5 + sin(dot(at.xz, vec2(0.8, -0.6)) * 2.3 - uTime * 3.4 + aBlade.w) * 0.3 + 0.35;
      float bend = t * t * bladeH;
      vec3 transformed = at + vec3(lean.x, 0.0, lean.y) * bend * 0.9 + vec3(dirW.x, 0.0, dirW.y) * bend * wave * force * 0.45;
      transformed.y += t * bladeH * (1.0 - 0.22 * dot(lean, lean));
      transformed.xz += across * aBlade.z * wide * step(0.0005, aPos.w);
      vT = t; vDry = fract(aRand.y * 0.5 + aBlade.w * 0.37); vAcross = aBlade.z / max(1.0 - t * 0.6, 0.2); vFar = smoothstep(0.35, 1.8, dist / uReach.y);
      vBase = groundUnder(aPos.xz, floor(aRand.y * 0.5), dist);`)
    s.fragmentShader = s.fragmentShader.replace('#include <common>', /* glsl */ `#include <common>
      uniform vec3 uSunDir; uniform vec3 uSunColor; varying vec3 vBase; varying float vT; varying float vDry; varying float vFar; varying float vAcross;`)
      .replace('#include <map_fragment>', /* glsl */ `
      // The root has the ground's colour, the tip is a little lighter; no two blades are quite alike. Far off all that is gone.
      diffuseColor.rgb = vBase * mix(1.0, mix(1.22, 1.05, vFar), vT) * mix(vec3(1.0), mix(vec3(0.76, 0.82, 0.74), vec3(1.2, 1.16, 1.1), vDry), vT * (1.0 - 0.75 * vFar));
      // Close up a blade has a pale midrib and one half turned from the light.
      diffuseColor.rgb *= 1.0 + (1.0 - smoothstep(0.0, 0.2, vFar)) * vT * (0.14 * smoothstep(0.25, 0.0, abs(vAcross)) - 0.1 * smoothstep(0.0, 0.5, vAcross));`)
      .replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;', 'float faceDirection = 1.0;'))
      .replace('#include <lights_fragment_begin>', () => sunReachingLeaf())
      .replace('#include <lights_fragment_end>', /* glsl */ `#include <lights_fragment_end>
      { vec3 L = normalize((viewMatrix * vec4(uSunDir, 0.0)).xyz);
        float through = pow(saturate(dot(-L, geometryViewDir) * 0.5 + 0.5), 4.0);
        float lit = sunReach / max(uSunColor.g, 0.001);
        reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1.1, 1.1, 0.7) * uSunColor * through * vT * lit * 0.08 * (1.0 - vFar);
        reflectedLight.directSpecular *= 0.2; reflectedLight.indirectSpecular *= 0.2; } // as matt as the ground`)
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

/** `upTo`: tufts of a higher rank have not been laid out yet. `bare`: nothing grows here at all. */
interface Chunk { data: Float32Array; rank: Float32Array; n: number; upTo: number }
/** So many chunks are kept; about 1300 lie within the widest radius. */
const CHUNKS = 2600
/** Numbers per tuft: x, y, z, height, turn, dryness and sort, inside. */
const PER = 7
/** A chunk far away is laid out only up to the first of these ranks that is enough. */
const STEPS = [0.06, 0.25, 1]

/** Points at which the ground is asked for its kind: every CELL metres, PAD of them beyond the chunk. */
const CELL = 0.25, PAD = 4, SPAN = Math.round(GRASS.chunk / CELL), SIDE = SPAN + 1 + PAD * 2
const NAMES: Ground[] = ['none', 'lawn', 'meadow', 'forest']
/** How far the points are from the nearest one where nothing grows, in metres, at most PAD cells. One chunk at a time. */
class Border {
  readonly kinds = new Uint8Array(SIDE * SIDE)
  private far = new Float32Array((SPAN + 1) ** 2)
  /** Is there any grass? */
  any = false
  private whole = false

  read(world: GrassWorld, x0: number, z0: number): void {
    let n = 0
    for (let j = 0; j < SIDE; j++) for (let i = 0; i < SIDE; i++) if ((this.kinds[j * SIDE + i] = NAMES.indexOf(world.groundAt(x0 + (i - PAD) * CELL, z0 + (j - PAD) * CELL)))) n++
    this.any = n > 0; this.whole = n === SIDE * SIDE
    if (!this.any || this.whole) return
    for (let j = 0; j <= SPAN; j++) for (let i = 0; i <= SPAN; i++) {
      let least = PAD * PAD
      for (let b = -PAD; b <= PAD; b++) for (let a = -PAD; a <= PAD; a++) if (a * a + b * b < least && !this.kinds[(j + PAD + b) * SIDE + i + PAD + a]) least = a * a + b * b
      this.far[j * (SPAN + 1) + i] = Math.sqrt(least) * CELL
    }
  }

  /** Metres to the border at a point of the chunk (0 .. 1 along both sides); it runs halfway between two points of the grid. */
  at(u: number, v: number): number {
    if (this.whole) return PAD * CELL
    const x = Math.min(u * SPAN, SPAN - 1e-3), y = Math.min(v * SPAN, SPAN - 1e-3), i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j, k = j * (SPAN + 1) + i, f = this.far
    return (f[k]! * (1 - a) + f[k + 1]! * a) * (1 - b) + (f[k + SPAN + 1]! * (1 - a) + f[k + SPAN + 2]! * a) * b - CELL / 2
  }
}

/** Drops the squares ("cx,cz") that touch an area. */
export function forgetIn(chunks: Map<string, unknown>, size: number, b: Bounds): void {
  for (const k of chunks.keys()) {
    const [i, j] = k.split(',').map(Number) as [number, number]
    if ((i + 2) * size > b.x0 && (i - 1) * size < b.x1 && (j + 2) * size > b.z0 && (j - 1) * size < b.z1) chunks.delete(k)
  }
}

export class Grass extends THREE.Group {
  private chunks = new Map<string, Chunk>()
  private tiers: { geo: THREE.InstancedBufferGeometry; pos: THREE.InstancedBufferAttribute; rand: THREE.InstancedBufferAttribute; n: number; tris: number }[] = []
  private last = new THREE.Vector3(1e9, 0, 0)
  private lastDir = new THREE.Vector3()

  /** Fill the lists anew with the next picture (a setting changed). */
  refresh(): void { this.lastDir.set(0, 0, 0) }
  /** The ground is another one now, everywhere: laid out anew. */
  forgetAll(): void { this.chunks.clear(); this.refresh() }
  /** What grows there has changed (trodden.ts): laid out anew. */
  forgetAt(circles: readonly Trodden[]): void { for (const k of squaresOf(circles, GRASS.chunk)) this.chunks.delete(k); this.refresh() }
  /** The ground of a whole tile has changed. */
  forgetIn(b: Bounds): void { forgetIn(this.chunks, GRASS.chunk, b); this.refresh() }
  private waiting = false
  private unread: Unread
  /** One chunk is laid out here before it is stored. */
  private room: { data: Float32Array; rank: Float32Array } | null = null
  private border = new Border()
  drawn = { instances: 0, triangles: 0, updateMs: 0 }

  constructor(private world: GrassWorld, private max = 70000) {
    super()
    this.unread = new Unread(world, GRASS.chunk, PAD * CELL)
    const mat = grassMaterial(world)
    // the same blades three times, only with fewer pieces: a chunk that changes its level does not change its look
    for (const rows of [3, 2, 1]) {
      const geo = tuft(14, rows, 11)
      const pos = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage)
      const rand = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage)
      geo.setAttribute('aPos', pos); geo.setAttribute('aRand', rand)
      const mesh = new THREE.Mesh(geo, mat)
      mesh.frustumCulled = false; mesh.userData.shadow = 'receive'; mesh.renderOrder = 5 + rows * 0.1 // far blades first
      this.add(mesh)
      this.tiers.push({ geo, pos, rand, n: 0, tris: geo.index!.count / 3 })
    }
  }

  /** The chunk with all tufts up to a rank. */
  private chunk(cx: number, cz: number, most = 1): Chunk {
    const key = `${cx},${cz}`, hit = this.chunks.get(key)
    if (hit && hit.upTo >= most) return hit
    const upTo = STEPS.find((v) => v >= most) ?? 1
    let a = (Math.imul(cx, 73856093) ^ Math.imul(cz, 19349663)) | 0
    const R = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
    const S = GRASS.chunk, total = Math.round(S * S * GRASS.tuftsPerM2), { border } = this
    const { data, rank } = (this.room ??= { data: new Float32Array(total * PER), rank: new Float32Array(total) })
    border.read(this.world, cx * S, cz * S)
    let n = 0
    for (let i = 0; border.any && i < total * upTo; i++) {
      const u = R(), v = R(), dice = R(), h = R(), turn = R(), dry = R(), x = (cx + u) * S, z = (cz + v) * S
      const off = border.at(u, v), inside = Math.min(1, off / GRASS.edge)
      if (off <= 0.08) continue
      const kind = border.kinds[(Math.floor(v * SPAN + dry) + PAD) * SIDE + Math.floor(u * SPAN + h) + PAD]!, g = NAMES[kind]!
      if (g === 'none' || dice > GRASS.sowPerM2[g] * (0.45 + 0.55 * inside) * (g === 'lawn' ? 1 - 0.3 * wear(x, z) : 1)) continue
      const lump = 0.5 + 0.5 * Math.sin(x * 1.7 + Math.sin(z * 1.3) * 2) * Math.sin(z * 1.9 + Math.sin(x * 0.7))
      const height = g === 'lawn' ? 0.05 + 0.04 * h + 0.02 * lump : g === 'meadow' ? 0.18 + 0.3 * h * (0.5 + lump) : 0.1 + 0.14 * h
      const green = g === 'lawn' ? (this.world.greenAt?.(x, z) ?? 0) : 0
      // sorts as the shader counts them
      const sort = g === 'forest' ? 1 : green ? green + 1 : 0
      // no higher than it is far from the border, so that nothing hangs over it
      data.set([x, this.world.heightAt(x, z) - 0.004, z, Math.min(height * (0.5 + 0.5 * inside), 0.03 + off * 0.9), turn, dry * 0.999 + sort * 2, inside], n * PER)
      rank[n++] = i / total
    }
    // only what grows here: most chunks of a city are asphalt
    const c = { data: data.slice(0, n * PER), rank: rank.slice(0, n), n, upTo: border.any ? upTo : 1 }
    this.chunks.delete(key); this.chunks.set(key, c)
    if (this.chunks.size > CHUNKS) this.chunks.delete(this.chunks.keys().next().value!)
    return c
  }

  /** Highest rank to be seen in a chunk whose middle is so far away. */
  private most(d: number): number { return density(Math.max(0, d - GRASS.chunk * 0.75)) }
  /** Is everything there that is to be seen of a chunk? */
  private has(cx: number, cz: number, most: number): boolean { const c = this.chunks.get(`${cx},${cz}`); return !!c && c.upTo >= Math.min(1, most) }

  /** Call every frame; true if it did work. It only rebuilds after the camera moved or turned noticeably. */
  update(camera: THREE.PerspectiveCamera): boolean {
    const p = camera.position, dir = camera.getWorldDirection(new THREE.Vector3())
    const still = p.distanceTo(this.last) < 0.5 && dir.dot(this.lastDir) > 0.995
    if (this.unread.came()) this.waiting = true
    if (!this.waiting && still) return false
    this.unread.forget()
    const t0 = performance.now(); let laid = 0; this.waiting = false
    // after a jump (start, teleport) everything at once: one long picture instead of bare ground for seconds. A fast car
    // is no jump: at 200 km/h a slow picture moves the eye further than 12 m, and laying everything then made the
    // next picture slower still
    const budget = p.distanceTo(this.last) > JUMP ? Infinity : GRASS.layMs
    this.last.copy(p); this.lastDir.copy(dir)
    uReach.value.set(GRASS.radius, GRASS.radius * GRASS.knee)
    const S = GRASS.chunk, r = Math.ceil(GRASS.radius / S), cx = Math.floor(p.x / S), cz = Math.floor(p.z / S)
    const flat = new THREE.Vector2(dir.x, dir.z), steep = Math.abs(dir.y) > 0.75
    if (flat.lengthSq() > 0) flat.normalize()
    const half = Math.atan(Math.tan((camera.fov * Math.PI) / 360) * camera.aspect) + 0.22, cosHalf = Math.cos(Math.min(half, 3))
    if (still) {
      // only ground left over from the last picture: lay it out first, fill the lists once it is complete
      const t = performance.now()
      for (const [i, j] of rings(r)) {
        const dm = Math.hypot((cx + i + 0.5) * S - p.x, (cz + j + 0.5) * S - p.z), most = this.most(dm)
        if (dm > GRASS.radius + S || this.has(cx + i, cz + j, most)) continue
        if (performance.now() - t > GRASS.layMs) { this.waiting = true; return true }
        if (this.unread.has(cx + i, cz + j)) continue
        this.chunk(cx + i, cz + j, most)
      }
    }
    for (const l of this.tiers) l.n = 0
    const seen: [Chunk, number, number][] = []
    const up = Math.max(0, p.y - this.world.heightAt(p.x, p.z) - 1.8)
    for (const [i, j] of rings(r)) {
      const mx = (cx + i + 0.5) * S - p.x, mz = (cz + j + 0.5) * S - p.z, dm = Math.hypot(mx, mz)
      if (dm > GRASS.radius + S) continue
      if (!steep && dm > S * 1.5 && (mx * flat.x + mz * flat.y) / dm < cosHalf) continue
      const away = Math.hypot(dm, up), most = this.most(away)
      if (most <= 0) continue
      let c = this.chunks.get(`${cx + i},${cz + j}`)
      if (!c || c.upTo < Math.min(1, most)) {
        if (this.unread.has(cx + i, cz + j)) continue
        // laying out all new ground at once would stall the picture: the rest comes with the next ones
        if (laid > budget) this.waiting = true
        else { const a = performance.now(); c = this.chunk(cx + i, cz + j, most); laid += performance.now() - a }
        if (!c) continue
      }
      seen.push([c, most, away])
    }
    for (let s = seen.length - 1; s >= 0; s--) {
      const [c, most, away] = seen[s]!
      const L = this.tiers[away < GRASS.near ? 0 : away < GRASS.middle ? 1 : 2]!, P = L.pos.array as Float32Array, Q = L.rand.array as Float32Array
      const { data, rank } = c
      for (let k = 0; k < c.n && rank[k]! < most; k++) {
        const o = k * PER, dx = data[o]! - p.x, dz = data[o + 2]! - p.z, here = density(Math.sqrt(dx * dx + dz * dz + up * up)), show = (here - rank[k]!) / (0.12 * here + 0.004)
        if (show <= 0 || L.n >= this.max) continue
        const q = L.n++, f = Math.min(1, show)
        P[q * 4] = data[o]!; P[q * 4 + 1] = data[o + 1]!; P[q * 4 + 2] = data[o + 2]!; P[q * 4 + 3] = data[o + 3]! * f
        Q[q * 3] = data[o + 4]!; Q[q * 3 + 1] = data[o + 5]!; Q[q * 3 + 2] = data[o + 6]!
      }
    }
    this.drawn = { instances: 0, triangles: 0, updateMs: performance.now() - t0 }
    for (const l of this.tiers) {
      l.geo.instanceCount = l.n
      for (const [a, k] of [[l.pos, 4], [l.rand, 3]] as const) { a.clearUpdateRanges(); a.addUpdateRange(0, l.n * k); a.needsUpdate = true }
      this.drawn.instances += l.n; this.drawn.triangles += l.n * l.tris
    }
    return true
  }
}
