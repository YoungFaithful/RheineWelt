/**
 * Draws many trees: three mesh levels and a camera-facing far card, chosen per tree by its size
 * on screen. Neighbouring levels overlap in a dithered band, so nothing pops.
 */
import * as THREE from 'three'
import { depthMaterial, keepCanvasOpaque, vegetationUniforms, type Species, type Variant } from './foliage'

export interface TreePlacement { species: string; variant: number; x: number; y: number; z: number; rotation: number; scale: number; tint: [number, number, number]
  /** Crown width relative to the model at this height (0.8 .. 1.2). */ spread?: number
  /** Stretch along x, for hedge segments. */ along?: number }

/** Switch distances for a tree of 25 m; smaller trees switch proportionally earlier. */
export const LEVELS = { d0: 42, d1: 90, d2: 130, reference: 25, band: 0.14, shadow: 60 }

interface Batch { meshes: THREE.InstancedMesh[]; tree: THREE.InstancedBufferAttribute; n: number }
/** Same tree, lighter level, drawn only into the shadow map. */
interface Caster { meshes: THREE.InstancedMesh[]; n: number }

export class Forest extends THREE.Group {
  private batches = new Map<string, Batch[]>()
  private casters = new Map<string, Caster>()
  private last = new THREE.Vector3(1e9, 0, 0)
  private lastDir = new THREE.Vector3()
  private order: number[]
  private far: THREE.InstancedMesh
  private farData: THREE.InstancedBufferAttribute
  private farTint: THREE.InstancedBufferAttribute
  private matrices: THREE.Matrix4[]
  drawn = { near: 0, mid: 0, low: 0, far: 0, triangles: 0 }
  /** Set to 0..3 to force one level (for comparing them), or -1. */
  forceLevel = -1

  constructor(private trees: TreePlacement[], private species: Map<string, Species>, atlas: { color: THREE.Texture; normal: THREE.Texture; views: number; rows: number }) {
    super()
    this.order = trees.map((_, i) => i)
    const q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0)
    this.matrices = trees.map((t) => new THREE.Matrix4().compose(new THREE.Vector3(t.x, t.y, t.z), q.setFromAxisAngle(up, t.rotation), new THREE.Vector3(t.along ?? t.scale * (t.spread ?? 1), t.scale, t.scale * (t.spread ?? 1))))
    const count = new Map<string, number>()
    for (const t of trees) count.set(`${t.species}/${t.variant}`, (count.get(`${t.species}/${t.variant}`) ?? 0) + 1)
    for (const [key, n] of count) {
      const [id, vi] = key.split('/'), v = species.get(id)!.variants[+vi]
      this.batches.set(key, v.lods.map((parts, level) => {
        const tree = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage)
        const meshes = parts.map((p) => {
          const g = p.geometry.clone(); g.setAttribute('aTree', tree)
          const m = new THREE.InstancedMesh(g, p.material, n)
          m.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
          m.receiveShadow = true; m.frustumCulled = false; m.renderOrder = level + 1
          this.add(m)
          return m
        })
        return { meshes, tree, n: 0 }
      }))
      const none = new THREE.InstancedBufferAttribute(new Float32Array(n * 4).fill(1), 4)
      this.casters.set(key, { n: 0, meshes: v.lods[1].map((p) => {
        const g = p.geometry.clone(); g.setAttribute('aTree', none)
        const m = new THREE.InstancedMesh(g, p.material, n), c = { n: 0 }
        m.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
        m.castShadow = true; m.frustumCulled = false; m.userData = c
        m.customDepthMaterial = depthMaterial(p.material.userData.foliage ? p.material.map : null)
        // Present for the shadow pass, empty for the picture itself.
        m.onBeforeShadow = () => { m.count = c.n }
        m.onBeforeRender = () => { m.count = 0 }
        this.add(m)
        return m
      }) })
    }
    const quad = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0)
    this.farData = new THREE.InstancedBufferAttribute(new Float32Array(trees.length * 4), 4)
    this.farTint = new THREE.InstancedBufferAttribute(new Float32Array(trees.length * 4), 4)
    quad.setAttribute('aFar', this.farData); quad.setAttribute('aTint', this.farTint)
    this.far = new THREE.InstancedMesh(quad, farMaterial(atlas), trees.length)
    this.far.frustumCulled = false; this.far.renderOrder = 4; this.far.receiveShadow = false
    this.add(this.far)
  }

  /** Call every frame; the lists are only sorted anew after the camera moved or turned noticeably. */
  update(camera: THREE.PerspectiveCamera) {
    const dir = camera.getWorldDirection(new THREE.Vector3())
    if (camera.position.distanceTo(this.last) < 0.5 && dir.dot(this.lastDir) > 0.997) return
    this.last.copy(camera.position); this.lastDir.copy(dir)
    for (const c of this.casters.values()) c.n = 0
    // Cone around the view, a little wider than the picture to cover turns until the next sorting.
    const halfV = (camera.fov * Math.PI) / 360, cone = Math.atan(Math.tan(halfV) * Math.hypot(1, camera.aspect)) + 0.1, cosCone = Math.cos(cone), sinCone = Math.sin(cone)
    for (const bs of this.batches.values()) for (const b of bs) b.n = 0
    const d = { near: 0, mid: 0, low: 0, far: 0, triangles: 0 }, cam = camera.position
    // A longer lens shows more detail, so distances follow the field of view.
    const zoom = Math.tan((camera.fov * Math.PI) / 360) / Math.tan(Math.PI / 6)
    let nf = 0
    // Nearest first: what stands in front hides the rest before it is shaded.
    const away = this.trees.map((t) => (t.x - cam.x) ** 2 + (t.z - cam.z) ** 2)
    this.order.sort((a, b) => away[a]! - away[b]!)
    this.order.forEach((i) => {
      const t = this.trees[i]!
      const v = this.species.get(t.species)!.variants[t.variant] as Variant
      const top = v.height * t.scale, dx = t.x - cam.x, dy = t.y + top / 2 - cam.y, dz = t.z - cam.z, flat = Math.hypot(dx, dz), rad = Math.max(top / 2, v.crownRadius * t.scale * 1.3) + 1
      if (flat < LEVELS.shadow) { const c = this.casters.get(`${t.species}/${t.variant}`)!; for (const m of c.meshes) m.setMatrixAt(c.n, this.matrices[i]); c.n++ }
      const along = dx * dir.x + dy * dir.y + dz * dir.z, off = Math.sqrt(Math.max(0, dx * dx + dy * dy + dz * dz - along * along))
      if (off * cosCone - along * sinCone > rad) return // outside the picture
      const k = (LEVELS.reference / (v.height * t.scale)) * zoom
      const dist = Math.hypot(t.x - cam.x, t.y + v.height * t.scale * 0.4 - cam.y, t.z - cam.z) * Math.min(k, 2.2)
      const edges = [LEVELS.d0, LEVELS.d1, LEVELS.d2]
      const put = (level: number, fade: number) => {
        if (level === 3) {
          const im = v.impostor
          if (!im) return
          this.farData.setXYZW(nf, im.row, im.size * t.scale, t.rotation, fade)
          this.farTint.setXYZW(nf, ...t.tint, t.spread ?? 1)
          this.far.setMatrixAt(nf++, new THREE.Matrix4().makeTranslation(t.x, t.y, t.z))
          d.far++; d.triangles += 2
          return
        }
        const b = this.batches.get(`${t.species}/${t.variant}`)![level]
        for (const m of b.meshes) m.setMatrixAt(b.n, this.matrices[i])
        b.tree.setXYZW(b.n, ...t.tint, fade); b.n++
        if (level === 0) d.near++; else if (level === 1) d.mid++; else d.low++
        d.triangles += v.triangles[level]
      }
      if (!v.impostor && dist > LEVELS.d1) { // shrubs and hedges have no far card: the last mesh dissolves instead
        const f = 1 - (dist / Math.min(k, 2.2) - 110) / 50
        if (f > 0) put(2, Math.min(1, f))
        return
      }
      if (this.forceLevel >= 0) return put(this.forceLevel, 1)
      for (let l = 0; l < 3; l++) {
        const a = edges[l] * (1 - LEVELS.band), b = edges[l]
        if (dist < a) return put(l, 1)
        if (dist < b) { const f = (dist - a) / (b - a); put(l, Math.max(1 - f, 0.002)); put(l + 1, -Math.max(1 - f, 0.002)); return }
      }
      put(3, 1)
    })
    for (const bs of this.batches.values()) for (const b of bs) {
      b.tree.needsUpdate = true
      for (const m of b.meshes) { m.count = b.n; m.visible = b.n > 0; m.instanceMatrix.needsUpdate = true }
    }
    for (const c of this.casters.values()) for (const m of c.meshes) { m.userData.n = c.n; m.visible = c.n > 0; m.count = c.n; m.instanceMatrix.needsUpdate = true }
    this.far.count = nf; this.far.visible = nf > 0
    this.far.instanceMatrix.needsUpdate = true; this.farData.needsUpdate = true; this.farTint.needsUpdate = true
    this.drawn = d
  }
}

/** Card turned to the camera about the upright axis; blends the two nearest of the baked views. */
function farMaterial(atlas: { color: THREE.Texture; normal: THREE.Texture; views: number; rows: number }) {
  const m = new THREE.MeshLambertMaterial({ map: atlas.color, alphaTest: 0.38, alphaToCoverage: true, side: THREE.DoubleSide })
  keepCanvasOpaque(m)
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, vegetationUniforms, { uNormals: { value: atlas.normal }, uGrid: { value: new THREE.Vector2(atlas.views, atlas.rows) } })
    s.vertexShader = s.vertexShader.replace('#include <common>', /* glsl */ `#include <common>
      attribute vec4 aFar; attribute vec4 aTint; uniform vec2 uGrid;
      varying vec4 vUv2; varying float vBlend; varying float vFade; varying vec3 vTint; varying float vRot;`)
      .replace('#include <begin_vertex>', /* glsl */ `
      vec3 origin = instanceMatrix[3].xyz, to = cameraPosition - origin; to.y = 0.0; to = normalize(to);
      vec3 side = vec3(to.z, 0.0, -to.x);
      vec3 transformed = side * position.x * aFar.y * aTint.w + vec3(0.0, position.y * aFar.y, 0.0) + to * aFar.y * 0.12;
      float turn = (atan(to.x, to.z) - aFar.z) / 6.2831853 * uGrid.x;
      float i0 = floor(turn); vBlend = turn - i0;
      vec2 cell = vec2(clamp(uv.x, 0.004, 0.996), (1.0 - uv.y) * 0.992 + 0.004);
      float v = 1.0 - (aFar.x + cell.y) / uGrid.y;
      vUv2 = vec4((mod(i0, uGrid.x) + cell.x) / uGrid.x, v, (mod(i0 + 1.0, uGrid.x) + cell.x) / uGrid.x, v);
      vFade = aFar.w; vTint = aTint.rgb; vRot = aFar.z;`)
    s.fragmentShader = s.fragmentShader.replace('#include <common>', /* glsl */ `#include <common>
      uniform sampler2D uNormals; uniform vec3 uSunDir; uniform vec3 uSunColor; uniform vec3 uLeafFill; varying vec4 vUv2; varying float vBlend; varying float vFade; varying vec3 vTint; varying float vRot;`)
      .replace('#include <clipping_planes_fragment>', /* glsl */ `
      float dn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
      if (vFade < 0.0 && dn < 1.0 + vFade) discard;`)
      .replace('#include <map_fragment>', /* glsl */ `
      float bl = smoothstep(0.3, 0.7, vBlend);
      vec4 texA = texture2D(map, vUv2.xy), texB = texture2D(map, vUv2.zw);
      vec4 tx = mix(texA, texB, bl); tx.rgb = mix(texA.rgb * texA.a, texB.rgb * texB.a, bl) / max(tx.a, 0.01);
      vec2 tl = vUv2.xy * vec2(textureSize(map, 0)); float lod = max(0.0, 0.5 * log2(max(dot(dFdx(tl), dFdx(tl)), dot(dFdy(tl), dFdy(tl)))));
      tx.a *= 1.0 + 0.08 * lod;
      diffuseColor *= vec4(tx.rgb * vTint, tx.a);`)
      .replace('#include <normal_fragment_begin>', /* glsl */ `
      vec3 nt = mix(texture2D(uNormals, vUv2.xy).xyz, texture2D(uNormals, vUv2.zw).xyz, bl) * 2.0 - 1.0;
      float cr = cos(vRot), sr = sin(vRot);
      vec3 normal = normalize((viewMatrix * vec4(cr * nt.x + sr * nt.z, nt.y, -sr * nt.x + cr * nt.z, 0.0)).xyz), nonPerturbedNormal = normal;`)
      .replace('#include <lights_fragment_end>', /* glsl */ `#include <lights_fragment_end>
      { vec3 L = normalize((viewMatrix * vec4(uSunDir, 0.0)).xyz);
        float through = pow(saturate(dot(-L, geometryViewDir) * 0.5 + 0.5), 3.0) * 0.3 + 0.16 * saturate(0.5 - 0.5 * dot(normal, L));
        reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1.25, 1.2, 0.45) * uSunColor * through * 0.35; reflectedLight.indirectDiffuse += diffuseColor.rgb * uLeafFill * BRDF_Lambert(vec3(1.0)) * 3.0; }`)
  }
  return m
}
