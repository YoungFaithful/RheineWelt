/** Loads the baked square kilometre around the palace park: ground, buildings, trees, hedges, ground classes. */
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { makeWallMaterial } from '../../../../src/world/buildings'
import type { TreePlacement } from './forest'
import type { Ground, GrassWorld } from './grass'
import { WEAR_GLSL } from './grass'
import { pickTree, type Setting } from './pick-tree'

const TILES = ['0_-2', '1_-2', '0_-1', '1_-1'], X0 = 0, Z0 = -1000, N = 251
const inside = (x: number, z: number, ring: number[]) => { let c = false; for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) { const zi = ring[i + 1]!, zj = ring[j + 1]!; if (zi > z !== zj > z && x < ((ring[j]! - ring[i]!) * (z - zi)) / (zj - zi) + ring[i]!) c = !c } return c }

/**
 * The photo shows April haze, blue shadows and, under trees, bare crowns. Each ground class is pulled
 * towards its own early-summer colour; only the photo's light and dark patches stay, with shadows lifted.
 */
function neutralise(g: CanvasRenderingContext2D, cls: Uint8Array) {
  const want: Record<number, [number, number, number]> = { 4: [90, 108, 50], 5: [102, 110, 56], 6: [104, 92, 66], 3: [132, 122, 104], 7: [120, 104, 82], 1: [96, 96, 97], 2: [128, 122, 114], 8: [40, 48, 40] }
  for (let y = 0; y < 4096; y += 512) {
    const im = g.getImageData(0, y, 4096, 512), d = im.data
    for (let j = 0; j < 512; j++) for (let i = 0; i < 4096; i++) {
      const o = (j * 4096 + i) * 4, r = d[o]!, gr = d[o + 1]!, b = d[o + 2]!, l = 0.3 * r + 0.59 * gr + 0.11 * b, w = want[cls[((y + j) >> 1) * 2048 + (i >> 1)]!]
      if (w) { const q = Math.min(1.3, Math.max(0.72, Math.pow(l / 105, 0.4))); for (let k = 0; k < 3; k++) d[o + k] = 0.82 * w[k]! * q + 0.18 * (d[o + k]! - l + (w[0] + w[1] + w[2]) / 3) * q }
      else { const m = 128 * Math.pow(l / 128, 0.55), s = 0.35 + 0.65 * Math.min(1, l / 110); d[o] = (m + (r - l) * s) * 1.01; d[o + 1] = m + (gr - l) * s; d[o + 2] = (m + (b - l) * s) * (0.94 + 0.03 * s) }
    }
    g.putImageData(im, 0, y)
  }
}

export async function loadReal(manifest: any, detail: Record<'lawn' | 'gravel' | 'litter', THREE.Texture>, sky: THREE.Texture) {
  const group = new THREE.Group(), heights = new Map<string, Float32Array>(), W = 1024
  const cls = new Uint8Array(4 * W * W), photo = document.createElement('canvas'); photo.width = photo.height = 4096
  const pg = photo.getContext('2d', { willReadFrequently: true })!, trees: TreePlacement[] = [], json = (u: string) => fetch(u).then((r) => r.json())
  const img = async (u: string) => createImageBitmap(await (await fetch(u)).blob(), { colorSpaceConversion: 'none' })

  const data = await Promise.all(TILES.map(async (id) => ({
    id, ix: +id.split('_')[0]!, iz: +id.split('_')[1]!,
    h: new Float32Array(await (await fetch(`/world/tiles/${id}/height.bin`)).arrayBuffer()), ground: await img(`/world/tiles/${id}/ground.webp`),
    surface: await img(`/layers/${id}/surface.png`), trees: await json(`/layers/${id}/trees.json`), osm: await json(`/layers/${id}/osm.json`),
  })))
  for (const t of data) {
    heights.set(t.id, t.h)
    pg.drawImage(t.ground, t.ix * 2048, (t.iz + 2) * 2048)
    const c = document.createElement('canvas'); c.width = c.height = W
    const g = c.getContext('2d', { willReadFrequently: true })!; g.drawImage(t.surface, 0, 0)
    const d = g.getImageData(0, 0, W, W).data
    for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) cls[((t.iz + 2) * W + j) * 2 * W + t.ix * W + i] = d[(j * W + i) * 4]!
  }
  /** Height on the visible triangles; diagonal as in docs/contracts/world.md. */
  const heightAt = (x: number, z: number) => {
    const ix = Math.min(1, Math.max(0, Math.floor(x / 500))), iz = Math.min(-1, Math.max(-2, Math.floor(z / 500))), h = heights.get(`${ix}_${iz}`)!
    const u = Math.min(249.999, Math.max(0, (x - ix * 500) / 2)), v = Math.min(249.999, Math.max(0, (z - iz * 500) / 2)), i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j
    const p = h[j * N + i]!, q = h[j * N + i + 1]!, r = h[(j + 1) * N + i]!, s = h[(j + 1) * N + i + 1]!
    return a + b < 1 ? p + (q - p) * a + (r - p) * b : s + (r - s) * (1 - a) + (q - s) * (1 - b)
  }
  const classAt = (x: number, z: number) => (x < X0 || x >= 1000 || z < Z0 || z >= 0 ? 0 : cls[Math.floor(((z - Z0) / 1000) * 2 * W) * 2 * W + Math.floor(((x - X0) / 1000) * 2 * W)]!)
  const groundAt = (x: number, z: number): Ground => (['none', 'none', 'none', 'none', 'lawn', 'meadow', 'forest'] as const)[classAt(x, z)] ?? 'none'

  neutralise(pg, cls)
  const color = new THREE.CanvasTexture(photo)
  color.colorSpace = THREE.SRGBColorSpace; color.flipY = false; color.anisotropy = 8
  const classes = new THREE.DataTexture(cls, 2 * W, 2 * W, THREE.RedFormat); classes.needsUpdate = true
  const world: GrassWorld = { heightAt, groundAt, color, colorScale: new THREE.Vector2(0.001, 0.001), colorOffset: new THREE.Vector2(0, 1) }

  const mat = new THREE.MeshLambertMaterial()
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uPhoto: { value: color }, uClass: { value: classes }, uLawn: { value: detail.lawn }, uGravel: { value: detail.gravel }, uLitter: { value: detail.litter }, uSky: { value: sky } })
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW=position.xz;')
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vW; uniform sampler2D uPhoto,uClass,uLawn,uGravel,uLitter,uSky; float water;' + WEAR_GLSL)
      .replace('#include <map_fragment>', /* glsl */ `
      vec2 uvp = vec2(vW.x, vW.y + 1000.0) * 0.001;
      vec3 ph = texture2D(uPhoto, uvp).rgb;
      vec3 gr = texture2D(uGravel, vW * 0.6).rgb, la = texture2D(uLawn, vW * 0.55).rgb, li = texture2D(uLitter, vW * 0.35).rgb;
      // The class picture has 0.5 m steps; a little noise frays them.
      vec2 jit = (vec2(texture2D(uGravel, vW * 0.37).g, texture2D(uGravel, vW * 0.41 + 0.5).g) - 0.45) * 1.1;
      float k = floor(texture2D(uClass, uvp + jit * 0.001).r * 255.0 + 0.5);
      float near = smoothstep(9.0, 2.0, distance(vW, cameraPosition.xz));
      float fine = 1.0 - smoothstep(30.0, 90.0, distance(vW, cameraPosition.xz));
      vec3 c = ph * 0.92;
      if (k == 4.0 || k == 5.0) c = ph * mix(1.0, clamp(dot(la, vec3(0.333)) / 0.107, 0.35, 1.9), 0.55 * fine) * 0.85 * mix(1.0, 0.6, near);
      if (k == 4.0) c = mix(c, wearEarth(texture2D(uGravel, vW * 0.8).g), wear(vW) * 0.9);
      if (k == 6.0) c = mix(ph * 0.7, li * vec3(0.62, 0.50, 0.35) * (0.6 + 2.2 * dot(ph, vec3(0.333))), 0.75 * fine + 0.1);
      else if (k == 3.0 || k == 7.0) c = ph * mix(1.0, clamp(dot(gr, vec3(0.333)) / 0.204, 0.4, 1.8), 0.8 * fine);
      else c = ph * 0.92 * mix(1.0, clamp(dot(gr, vec3(0.333)) / 0.204, 0.5, 1.5), 0.25 * fine);
      if (k == 8.0) c = ph * 0.7;
      water = k == 8.0 ? 1.0 : 0.0;
      diffuseColor.rgb = c;`)
      .replace('#include <opaque_fragment>', /* glsl */ `
      if (water > 0.5) { // still water: a rippled mirror of the sky, darker when looked at steeply
        vec3 v = normalize(vec3(vW.x, 0.0, vW.y) - vec3(cameraPosition.x, 1.7, cameraPosition.z));
        vec3 r = normalize(vec3(v.x + 0.006 * sin(vW.y * 3.0 + vW.x), abs(v.y) + 0.03, v.z + 0.006 * sin(vW.x * 4.0)));
        vec3 sk = textureGrad(uSky, vec2(atan(r.z, r.x) / 6.2831853 + 0.5, asin(r.y) / 3.14159265 + 0.5), vec2(0.004), vec2(0.004)).rgb * 0.6;
        sk = mix(sk, vec3(0.035, 0.055, 0.03), 0.45); // stands in for the trees that a real mirror would show
        outgoingLight = mix(outgoingLight * 0.7, sk, 0.08 + 0.72 * pow(1.0 - abs(v.y), 4.0));
      }
      #include <opaque_fragment>`)
  }
  const wall = makeWallMaterial(), roof = new THREE.MeshLambertMaterial({ map: color, side: THREE.DoubleSide })
  for (const t of data) {
    const pos = new Float32Array(N * N * 3), idx = new Uint32Array(250 * 250 * 6)
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) pos.set([t.ix * 500 + i * 2, t.h[j * N + i]!, t.iz * 500 + j * 2], (j * N + i) * 3)
    let o = 0
    for (let j = 0; j < 250; j++) for (let i = 0; i < 250; i++) { const a = j * N + i, b = a + 1, c = a + N, d = c + 1; idx.set([a, c, b, b, c, d], o); o += 6 }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(new THREE.BufferAttribute(idx, 1)); g.computeVertexNormals()
    const m = new THREE.Mesh(g, mat); m.receiveShadow = true; group.add(m)

    const glb = await new GLTFLoader().loadAsync(`/world/tiles/${t.id}/buildings.glb`)
    glb.scene.traverse((q: any) => {
      if (!q.isMesh) return
      const isRoof = q.name === 'roofs' || q.parent?.name === 'roofs', a = q.geometry.attributes
      if (isRoof) { const uv = a.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, (t.ix + uv.getX(i)) / 2, (t.iz + 2 + 1 - uv.getY(i)) / 2) }
      else for (let i = 0, c = a.color.array; i < c.length; i++) c[i] = Math.pow(c[i], 2.2)
      const b = new THREE.Mesh(q.geometry, isRoof ? roof : wall); b.castShadow = b.receiveShadow = true; group.add(b)
    })
  }

  // --- vegetation ---
  const roads: number[][] = [], parks: number[][] = [], woods: number[][] = []
  for (const { osm } of data) {
    for (const r of osm.roads) if (/^(residential|tertiary|secondary|unclassified)/.test(r.class)) roads.push(r.line)
    for (const a of osm.areas) if (/^(park|garden)$/.test(a.kind)) parks.push(a.rings[0]); else if (a.kind === 'forest') woods.push(a.rings[0])
  }
  const nearRoad = (x: number, z: number) => roads.some((l) => { for (let i = 0; i < l.length - 2; i += 2) { const dx = l[i + 2]! - l[i]!, dz = l[i + 3]! - l[i + 1]!, k = Math.min(1, Math.max(0, ((x - l[i]!) * dx + (z - l[i + 1]!) * dz) / (dx * dx + dz * dz || 1))); if (Math.hypot(l[i]! + dx * k - x, l[i + 1]! + dz * k - z) < 7) return true } return false })
  const count: Record<string, number> = {}, rows = new Map<string, number[]>()
  for (const { osm } of data) for (const l of osm.lines) if (l.kind === 'tree_row') rows.set(l.id, l.line)
  for (const { trees: T, osm } of data) {
    for (const t of T.trees) {
      const setting: Setting = t.row ? (t.h < 14 && !nearRoad(t.x, t.z) ? 'clipped' : 'avenue') : classAt(t.x, t.z) === 6 || woods.some((w) => inside(t.x, t.z, w)) ? 'forest' : parks.some((p) => inside(t.x, t.z, p)) ? 'park' : nearRoad(t.x, t.z) ? 'street' : 'garden'
      const p = pickTree(manifest, t, setting)
      const row = setting === 'clipped' && rows.get(t.row)
      if (row) p.rotation = Math.atan2(-(row.at(-1)! - row[1]!), row.at(-2)! - row[0]!) // clipped faces run along the row
      p.y = heightAt(t.x, t.z); trees.push(p); count[p.species] = (count[p.species] ?? 0) + 1
    }
    let k = 0
    for (const s of T.shrubs) {
      const r = (Math.imul(++k, 2654435761) >>> 0) / 4294967296, id = r < 0.5 ? 'shrub_dogwood' : 'shrub_laurel', v = manifest.species[id].variants[0], h = Math.max(0.7, Math.min(s.h, 3.4))
      trees.push({ species: id, variant: 0, x: s.x + (r - 0.5) * 0.5, y: heightAt(s.x, s.z), z: s.z + (r * 7 % 1 - 0.5) * 0.5, rotation: r * 6.283, scale: h / v.height, spread: Math.min(1.6, Math.max(0.6, 1.05 / (v.crownRadius * (h / v.height)))), tint: [0.9 + 0.2 * r, 0.95 + 0.1 * r, 0.9] })
    }
    const lines: [number[], number][] = [...osm.lines.filter((l: any) => l.kind === 'hedge').map((l: any) => [l.line, l.height ?? 1.5]), ...osm.areas.filter((a: any) => a.kind === 'hedge_area').map((a: any) => [[...a.rings[0], a.rings[0][0], a.rings[0][1]], a.height ?? 1.2])]
    for (const [l, h] of lines) for (let i = 0; i < l.length - 2; i += 2) {
      const dx = l[i + 2]! - l[i]!, dz = l[i + 3]! - l[i + 1]!, L = Math.hypot(dx, dz), n = Math.max(1, Math.round(L / 2))
      for (let q = 0; q < n; q++) { const x = l[i]! + (dx * q) / n, z = l[i + 1]! + (dz * q) / n; trees.push({ species: 'hedge', variant: 0, x, y: heightAt(x, z), z, rotation: Math.atan2(-dz, dx), scale: h / 1.5, along: L / n / 2, tint: [1, 1, 1] }) }
    }
  }
  return { group, world, trees, count }
}
