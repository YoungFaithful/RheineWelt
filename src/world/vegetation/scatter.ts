/** Ferns, ivy, litter and flowers around the camera, chunked like the grass; plants shrink away at the rim. */
import * as THREE from 'three'
import type { Bounds } from '../../core/types'
import { loadParts, type Part } from './foliage'
import { Unread, forgetIn, type GrassWorld, type Ground } from './grass'
import { winter } from '../season'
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

export class Scatter extends THREE.Group {
  private kinds = new Map<string, { mesh: THREE.InstancedMesh; tree: THREE.InstancedBufferAttribute; n: number }>()
  private chunks = new Map<string, { kind: string; x: number; z: number; m: THREE.Matrix4; t: number }[]>()
  private last = new THREE.Vector3(1e9, 0, 0)
  private waiting = false
  private unread: Unread
  /** Lay out anew with the next picture. */
  refresh(): void { this.last.set(1e9, 0, 0) }
  forgetAt(circles: readonly Trodden[]): void { for (const k of squaresOf(circles, S)) this.chunks.delete(k); this.refresh() }
  forgetIn(b: Bounds): void { forgetIn(this.chunks, S, b); this.refresh() }
  drawn = { instances: 0, triangles: 0 }

  static async load(base: string, world: GrassWorld) { return new Scatter(await loadParts(`${base}models/groundcover.glb`), world) }

  constructor(parts: Map<string, Part[]>, private world: GrassWorld, private max = 4000) {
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
    const list: { kind: string; x: number; z: number; m: THREE.Matrix4; t: number }[] = [], q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0)
    for (const [ground, sow] of Object.entries(SOW)) sow.forEach(([kind, per, patchy], k) => {
      for (let i = Math.floor(per * S * S + R()); i > 0; i--) {
        const x = (cx + R()) * S, z = (cz + R()) * S, dice = R(), s = 0.75 + R() * 0.6, turn = R() * 6.283
        const lump = 0.5 + 0.5 * Math.sin(x * 0.8 + k * 2 + Math.sin(z * 0.6 + k)) * Math.sin(z * 0.7 + k * 3 + Math.sin(x * 0.5))
        if (patchy && dice > 1 - patchy + patchy * Math.max(0, lump * 2.2 - 1)) continue
        if (this.world.groundAt(x, z) !== ground) continue
        // no leaf over a kerb: grass all round, as wide as the plant is
        const wide = kind.startsWith('fern') ? 0.5 : 0.2
        if ([[wide, 0], [-wide, 0], [0, wide], [0, -wide]].some(([a, b]) => this.world.groundAt(x + a!, z + b!) === 'none')) continue
        list.push({ kind, x, z, t: 0.82 + R() * 0.3, m: new THREE.Matrix4().compose(new THREE.Vector3(x, this.world.heightAt(x, z), z), q.setFromAxisAngle(up, turn), new THREE.Vector3(s, s, s)) })
      }
    })
    this.chunks.set(key, list)
    if (this.chunks.size > 1500) this.chunks.delete(this.chunks.keys().next().value!)
    return list
  }

  update(camera: THREE.PerspectiveCamera): boolean {
    const p = camera.position
    if (this.unread.came()) this.waiting = true
    if (!this.waiting && p.distanceTo(this.last) < 0.8) return false
    const t0 = performance.now(); this.waiting = false
    this.unread.forget()
    this.last.copy(p)
    for (const k of this.kinds.values()) k.n = 0
    const up = Math.max(0, p.y - this.world.heightAt(p.x, p.z) - 2), r = 9, cx = Math.floor(p.x / S), cz = Math.floor(p.z / S), m = new THREE.Matrix4(), v = new THREE.Vector3()
    for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) {
     if (!this.chunks.has(`${cx + i},${cz + j}`)) {
      if (this.unread.has(cx + i, cz + j)) continue
      if (performance.now() - t0 > 1) { this.waiting = true; continue }
     }
     for (const e of this.chunk(cx + i, cz + j)) {
      const reach = REACH[e.kind], d = Math.hypot(e.x - p.x, e.z - p.z, up), f = Math.min(1, (reach - d) / (reach * 0.2))
      const k = this.kinds.get(e.kind)!
      if (f <= 0 || k.n >= this.max || (winter.value > 0 && FLOWERS.has(e.kind))) continue
      k.mesh.setMatrixAt(k.n, m.copy(e.m).scale(v.setScalar(f))); k.tree.setXYZW(k.n++, ...tone(e))
     }
    }
    this.drawn = { instances: 0, triangles: 0 }
    for (const k of this.kinds.values()) {
      k.mesh.count = k.n; k.mesh.visible = k.n > 0; k.mesh.instanceMatrix.needsUpdate = true; k.tree.needsUpdate = true
      this.drawn.instances += k.n; this.drawn.triangles += (k.n * k.mesh.geometry.index!.count) / 3
    }
    return true
  }
}
