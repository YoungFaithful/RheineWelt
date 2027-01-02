/** Ferns, ivy, litter and flowers around the camera, chunked like the grass; plants shrink away at the rim. */
import * as THREE from 'three'
import type { Bounds } from '../../core/types'
import { loadParts, type Part } from './foliage'
import { Unread, forgetIn, type GrassWorld, type Ground } from './grass'
import { winter } from '../season'
import type { BoxCollision } from '../../core/types'
import { CLEAR, FIRST_GONE, FLOOR_REACH, FLOOR_SOW, SOLID, STOUT, shareOf, solidsOf, today, woodOf, type Trunk, type Wood } from './floor/rules'
import { isOn } from '../../core/switches'
import { growsHere, lookOf } from './undergrowth'
import { squaresOf, type Trodden } from './trodden'

/** Plants per square metre, and how strongly they gather in patches (0 even .. 1 only in patches). */
const SOW: Record<Exclude<Ground, 'none'>, [string, number, number][]> = {
  lawn: [['daisy_a', 1.1, 1]],
  meadow: [['seedhead_a', 1.3, 0.5], ['seedhead_b', 1.3, 0.5], ['daisy_a', 0.5, 1], ['buttercup_a', 1.4, 0.9]],
  forest: [['litter_a', 1.5, 0], ['litter_b', 1.2, 0], ['ivy_a', 2.4, 1], ['fern_a', 0.3, 0.9], ['fern_b', 0.35, 0.9]],
}
const S = 5, REACH: Record<string, number> = { daisy_a: 22, buttercup_a: 28, seedhead_a: 34, seedhead_b: 34, litter_a: 26, litter_b: 26, ivy_a: 40, fern_a: 45, fern_b: 45 }

/** These are not there in winter. */
const FLOWERS = new Set(['daisy_a', 'buttercup_a'])

/** The litter model is fresh; on the ground it is darker. */
const tone = (e: { kind: string; t: number }): [number, number, number, number] => (e.kind.startsWith('litter') ? [e.t * 0.6, e.t * 0.62, e.t * 0.7, 2] : [e.t, e.t, e.t, 1])

/** What the forest floor (floor/) asks: the trees round a spot, whether water is near, and how often trees came or went. */
export interface Woods {
  trunksNear(x: number, z: number, r: number): readonly Trunk[]
  wetAt(x: number, z: number): boolean
  readonly changes: number
  /** Takes the logs and stumps round the eye, whenever they became others. */
  solid?(boxes: readonly BoxCollision[]): void
}
interface Sown { kind: string; x: number; z: number; m: THREE.Matrix4; t: number; /** Forest floor: its place in the row, for the season. */ rank?: number; /** Its own reach there, metres. */ reach?: number; solids?: readonly BoxCollision[] }

/** Metres a plant reaches from its middle, for what it must not grow through. */
const widthOf = (kind: string): number => (/^(fern|sapling|spruceling|log)/.test(kind) ? 1 : 0.5)

export class Scatter extends THREE.Group {
  private kinds = new Map<string, { mesh: THREE.InstancedMesh; tree: THREE.InstancedBufferAttribute; n: number }>()
  private chunks = new Map<string, Sown[]>()
  /** Squares of forest laid out before any tree stood there; and the count of trees at that time. */
  private guessed = new Set<string>()
  private seen = 0
  private last = new THREE.Vector3(1e9, 0, 0)
  private waiting = false
  private solidNames = ''
  private shaped = isOn('undergrowth')
  private unread: Unread
  /** Lay out anew with the next picture. */
  refresh(): void { this.last.set(1e9, 0, 0) }
  forgetAll(): void { this.chunks.clear(); this.refresh() }
  forgetAt(circles: readonly Trodden[]): void { for (const k of squaresOf(circles, S)) this.chunks.delete(k); this.refresh() }
  forgetIn(b: Bounds): void { forgetIn(this.chunks, S, b); this.refresh() }
  drawn = { instances: 0, triangles: 0 }
  /** A plant's shape and the material all of them share, for more plants of the same look. */
  shape(kind: string): { geometry: THREE.BufferGeometry; material: THREE.Material } { const { geometry, material } = this.kinds.get(kind)!.mesh; return { geometry, material: material as THREE.Material } }

  static async load(base: string, world: GrassWorld, floor?: { woods: Woods; parts(): Map<string, Part[]> }) { const parts = await loadParts(`${base}models/groundcover.glb`); return { parts, scatter: new Scatter(floor ? new Map([...parts, ...floor.parts()]) : parts, world, undefined, floor?.woods) } }

  constructor(parts: Map<string, Part[]>, private world: GrassWorld, private max = 4000, private woods?: Woods) {
    super()
    this.unread = new Unread(world, S, 0.5) // a plant asks for the ground half a metre round it
    for (const [name, [p]] of parts) {
      const tree = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4), g = p.geometry
      g.setAttribute('aTree', tree)
      const mesh = new THREE.InstancedMesh(g, p.material, max)
      mesh.userData.shadow = 'receive'; mesh.frustumCulled = false
      this.add(mesh); this.kinds.set(name, { mesh, tree, n: 0 })
    }
  }

  private chunk(cx: number, cz: number) {
    const key = `${cx},${cz}`, hit = this.chunks.get(key)
    if (hit) return hit
    let a = (Math.imul(cx, 40503) ^ Math.imul(cz, 9176741)) | 0
    const R = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
    const list: Sown[] = [], q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0)
    if (this.woods) this.layFloor(cx, cz, R, list)
    for (const [ground, sow] of Object.entries(SOW)) if (!this.woods || ground !== 'forest') sow.forEach(([kind, per, patchy], k) => {
      for (let i = Math.floor(per * S * S + R()); i > 0; i--) {
        const x = (cx + R()) * S, z = (cz + R()) * S, dice = R(), s = 0.75 + R() * 0.6, turn = R() * 6.283
        const lump = 0.5 + 0.5 * Math.sin(x * 0.8 + k * 2 + Math.sin(z * 0.6 + k)) * Math.sin(z * 0.7 + k * 3 + Math.sin(x * 0.5))
        if (patchy && dice > 1 - patchy + patchy * Math.max(0, lump * 2.2 - 1)) continue
        if (this.world.groundAt(x, z) !== ground) continue
        if (this.shaped && !growsHere(kind, x, z, dice, (a, b) => this.world.groundAt(a, b))) continue
        // no leaf over a kerb: grass all round, as wide as the plant is
        const wide = kind.startsWith('fern') ? 0.5 : 0.2
        if ([[wide, 0], [-wide, 0], [0, wide], [0, -wide]].some(([a, b]) => this.world.groundAt(x + a!, z + b!) === 'none')) continue
        if (this.world.walled?.(x, z, widthOf(kind))) continue
        list.push({ kind, x, z, t: 0.82 + R() * 0.3, m: new THREE.Matrix4().compose(new THREE.Vector3(x, this.world.heightAt(x, z), z), q.setFromAxisAngle(up, turn), new THREE.Vector3(s, s, s)) })
      }
    })
    this.chunks.set(key, list)
    if (this.chunks.size > 1500) this.chunks.delete(this.chunks.keys().next().value!)
    return list
  }

  /** The floor of a wood, by the trees that stand there (floor/rules.ts). */
  private layFloor(cx: number, cz: number, R: () => number, list: Sown[]): void {
    const { world, woods } = this, [mx, mz] = [(cx + 0.5) * S, (cz + 0.5) * S]
    // the middle and the corners decide whether it is worth asking for trees
    if (![[0, 0], [-0.45, -0.45], [0.45, -0.45], [-0.45, 0.45], [0.45, 0.45]].some(([a, b]) => world.groundAt(mx + a! * S, mz + b! * S) === 'forest')) return
    const trees = woods!.trunksNear(mx, mz, 13), own = woodOf(trees, woods!.wetAt(mx, mz)), wood: Wood = own ?? 'beech'
    if (!own) this.guessed.add(`${cx},${cz}`)
    const q = new THREE.Quaternion(), tilt = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), n = new THREE.Vector3()
    const lay = (kind: string, x: number, z: number, s: number): void => {
      const [turn, rank, t] = [R() * 6.283, R(), 0.82 + R() * 0.3]
      if (world.groundAt(x, z) !== 'forest' || world.walled?.(x, z, widthOf(kind)) || trees.some((o) => Math.hypot(o.x - x, o.z - z) < (CLEAR[kind] ?? 0))) return
      // long and flat things lie in the slope
      const y = world.heightAt(x, z), e = kind === 'log' ? 1.2 : 0.4
      n.set(world.heightAt(x - e, z) - world.heightAt(x + e, z), 2 * e, world.heightAt(x, z - e) - world.heightAt(x, z + e)).normalize()
      if (!Number.isFinite(y + n.x + n.y + n.z) || (kind === 'log' && n.y < 0.9)) return
      q.setFromAxisAngle(up, turn)
      if (kind !== 'sapling' && kind !== 'spruceling') q.premultiply(tilt.setFromUnitVectors(up, n))
      const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(s, s, s)), solids = solidsOf(kind, m.elements)
      list.push({ kind, x, z, t, rank, m, reach: FLOOR_REACH[kind]! * (FIRST_GONE + (1 - FIRST_GONE) * R()), ...(solids.length && { solids }) })
    }
    FLOOR_SOW.forEach((sow, k) => {
      const [kind, per, patchy] = sow
      for (let i = Math.floor(per * shareOf(sow, wood) * S * S + R()); i > 0; i--) {
        const x = (cx + R()) * S, z = (cz + R()) * S, dice = R(), s = kind in STOUT ? 0.95 + R() * 0.35 : 0.7 + R() * 0.65
        const lump = 0.5 + 0.5 * Math.sin(x * 0.5 + k * 2 + Math.sin(z * 0.4 + k)) * Math.sin(z * 0.45 + k * 3 + Math.sin(x * 0.35))
        if (patchy && dice > 1 - patchy + patchy * Math.max(0, lump * 2.2 - 1)) continue
        lay(kind, x, z, s)
      }
    })
    // moss at the foot of trunks, and mushrooms beside some
    for (const o of trees) {
      if (Math.floor(o.x / S) !== cx || Math.floor(o.z / S) !== cz) continue
      const near = (kind: string, d: number, s: number): void => { const a = R() * 6.283; lay(kind, o.x + Math.cos(a) * d, o.z + Math.sin(a) * d, s) }
      if (R() < 0.6) near('moss', 0.45, 0.8 + 0.5 * R())
      if (R() < 0.35) near('moss', 0.55, 0.6 + 0.4 * R())
      if (R() < 0.14) near(wood === 'conifer' ? 'agarics' : 'mushrooms', 0.75, 0.8 + 0.5 * R())
    }
  }

  update(camera: THREE.PerspectiveCamera): boolean {
    const p = camera.position
    if (this.unread.came()) this.waiting = true
    if (this.woods && this.guessed.size && this.woods.changes !== this.seen) {
      for (const k of this.guessed) this.chunks.delete(k)
      this.guessed.clear(); this.waiting = true
    }
    this.seen = this.woods?.changes ?? 0
    if (!this.waiting && p.distanceTo(this.last) < 0.8) return false
    const t0 = performance.now(); this.waiting = false
    this.unread.forget()
    this.last.copy(p)
    for (const k of this.kinds.values()) k.n = 0
    const solid: BoxCollision[] = []
    const up = Math.max(0, p.y - this.world.heightAt(p.x, p.z) - 2), r = this.woods ? 12 : 9, cx = Math.floor(p.x / S), cz = Math.floor(p.z / S), m = new THREE.Matrix4(), v = new THREE.Vector3()
    // new squares first, nearest first and at least one: filling the lists below takes its own time and must not keep them waiting for good
    const missing: [number, number][] = []
    for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) if (!this.chunks.has(`${cx + i},${cz + j}`) && !this.unread.has(cx + i, cz + j)) missing.push([i, j])
    missing.sort((a, b) => Math.hypot(...a) - Math.hypot(...b))
    for (const [n, [i, j]] of missing.entries()) {
      if (n && performance.now() - t0 > 1) { this.waiting = true; break }
      this.chunk(cx + i, cz + j)
    }
    for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) {
     if (!this.chunks.has(`${cx + i},${cz + j}`)) continue
     for (const e of this.chunk(cx + i, cz + j)) {
      const reach = e.reach ?? REACH[e.kind]!, d = Math.hypot(e.x - p.x, e.z - p.z, up), f = Math.min(1, (reach - d) / (reach * 0.2))
      const k = this.kinds.get(e.kind)!
      if (e.solids && d < SOLID) solid.push(...e.solids)
      if (f <= 0 || k.n >= this.max || (winter.value > 0 && FLOWERS.has(e.kind))) continue
      // switch `undergrowth`: the plants that were sown get its colours and heights; those of the forest floor keep their seasons
      if (this.shaped && e.rank === undefined) {
        const look = lookOf(e.kind, e.t, (((e.x * 7.31 + e.z * 3.77) % 1) + 1) % 1, winter.value)
        if (!look) continue
        k.mesh.setMatrixAt(k.n, m.copy(e.m).scale(v.set(f, f * look.tall, f))); k.tree.setXYZW(k.n++, ...look.tint)
        continue
      }
      const season = e.rank === undefined ? null : today(e.kind, e.rank, e.t * 3.3 - 2.7)
      if (e.rank !== undefined && !season) continue
      const [red, green, blue, w] = tone(e)
      // `w` 2 greys a picture: the litter is meant, not what has its own colours
      k.mesh.setMatrixAt(k.n, m.copy(e.m).scale(v.setScalar(f)))
      if (season) k.tree.setXYZW(k.n++, red * season[0], green * season[1], blue * season[2], w)
      else k.tree.setXYZW(k.n++, red, green, blue, w)
     }
    }
    // only when others came near: each change makes the physics build them anew
    const names = solid.map((b) => `${b.x} ${b.z}`).join()
    if (names !== this.solidNames) { this.solidNames = names; this.woods?.solid?.(solid) }
    this.drawn = { instances: 0, triangles: 0 }
    for (const k of this.kinds.values()) {
      k.mesh.count = k.n; k.mesh.visible = k.n > 0; k.mesh.instanceMatrix.needsUpdate = true; k.tree.needsUpdate = true
      this.drawn.instances += k.n; this.drawn.triangles += (k.n * k.mesh.geometry.index!.count) / 3
    }
    return true
  }
}
