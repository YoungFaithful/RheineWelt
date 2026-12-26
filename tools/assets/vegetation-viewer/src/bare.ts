// Pictures of the bare trees for the far cards, drawn from the game's own winter models (src/world/vegetation/bare.ts).
// Same layout as the leafy ones (manifest.json, `impostors`): a row per variant, eight views, colour and normals in tree space.
import * as THREE from 'three'
// Twigs are blended here as in the game (switch `plantVariety`), so a card holds their true coverage.
import { DECIDUOUS, bareSpecies } from '../../../../src/world/vegetation/bare'
import { loadManifest, loadSpecies } from '../../../../src/world/vegetation/foliage'

const CELL = 256, VIEWS = 8, SS = 4
const renderer = new THREE.WebGLRenderer({ antialias: false })
const b64 = (u8: Uint8Array): string => { let s = ''; for (let i = 0; i < u8.length; i += 32768) s += String.fromCharCode(...u8.subarray(i, i + 32768)); return btoa(s) }

/** Drawn four times as large and averaged by coverage (the picture holds colour times coverage). */
function capture(scene: THREE.Scene, cam: THREE.Camera, empty: [number, number, number]): Uint8Array {
  const N = CELL * SS, rt = new THREE.WebGLRenderTarget(N, N), px = new Uint8Array(N * N * 4), out = new Uint8Array(CELL * CELL * 4)
  renderer.setRenderTarget(rt); renderer.setClearColor(0, 0); renderer.clear(); renderer.render(scene, cam)
  renderer.readRenderTargetPixels(rt, 0, 0, N, N, px)
  renderer.setRenderTarget(null); rt.dispose()
  for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) {
    const s = [0, 0, 0]; let a = 0
    for (let j = 0; j < SS; j++) for (let i = 0; i < SS; i++) {
      const k = 4 * ((y * SS + j) * N + x * SS + i)
      a += px[k + 3]! / 255; for (let c = 0; c < 3; c++) s[c]! += px[k + c]!
    }
    const o = 4 * ((CELL - 1 - y) * CELL + x), cover = a / (SS * SS)
    for (let c = 0; c < 3; c++) out[o + c] = a > 0.02 ? Math.min(255, s[c]! / a) : empty[c]!
    out[o + 3] = 255 * Math.min(1, cover)
  }
  return out
}

async function bake(): Promise<{ rows: { row: number; color: string; normal: string }[]; width: number; cell: number }> {
  const manifest = await loadManifest('/vegetation/'), rows = []
  for (const id of DECIDUOUS) {
    const sp = bareSpecies(await loadSpecies('/vegetation/', id, manifest))
    for (const v of sp.variants) {
      const { row, size } = v.impostor!
      if (rows.some((r) => r.row === row)) continue
      const scene = new THREE.Scene(), uMode = { value: 0 }
      for (const p of v.lods[0]!) {
        const m = new THREE.ShaderMaterial({
          side: THREE.DoubleSide, transparent: !!p.material.userData.foliage, depthWrite: !p.material.userData.foliage, forceSinglePass: true, blending: p.material.userData.foliage ? THREE.CustomBlending : THREE.NoBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor, uniforms: { map: { value: p.material.map }, uMode, uTwig: { value: p.material.userData.foliage ? 1 : 0 } },
          vertexShader: 'attribute vec3 color; varying vec2 vUv; varying vec3 vC; varying vec3 vN; void main(){vUv=uv;vC=color;vN=normal;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}',
          fragmentShader: `uniform sampler2D map; uniform float uMode,uTwig; varying vec2 vUv; varying vec3 vC; varying vec3 vN;
            void main(){ vec4 t=texture2D(map,vUv); float a=uTwig>.5?min(t.a,1.):1.; if(a<.004) discard; if(uMode>.5){gl_FragColor=vec4((normalize(vN)*.5+.5)*a,a);return;}
            gl_FragColor=vec4(pow(t.rgb*mix(vec3(1.),vC,uTwig),vec3(1./2.2))*a,a); }`,
        })
        const mesh = new THREE.Mesh(p.geometry, m); mesh.frustumCulled = false; scene.add(mesh)
      }
      const W = CELL * VIEWS, col = new Uint8Array(W * CELL * 4), nrm = new Uint8Array(W * CELL * 4)
      for (let i = 0; i < VIEWS; i++) {
        const a = (i / VIEWS) * Math.PI * 2, cam = new THREE.OrthographicCamera(-size / 2, size / 2, size, 0, 0, 200)
        cam.position.set(Math.sin(a) * 100, 0, Math.cos(a) * 100); cam.lookAt(0, 0, 0); cam.updateMatrixWorld()
        for (const [mode, to, empty] of [[0, col, [84, 70, 62]], [1, nrm, [128, 220, 128]]] as [number, Uint8Array, [number, number, number]][]) {
          uMode.value = mode
          const part = capture(scene, cam, empty)
          for (let y = 0; y < CELL; y++) to.set(part.subarray(y * CELL * 4, (y + 1) * CELL * 4), (y * W + i * CELL) * 4)
        }
      }
      rows.push({ row, color: b64(col), normal: b64(nrm) })
    }
  }
  return { rows, width: CELL * VIEWS, cell: CELL }
}
Object.assign(window, { bake, ready: true })
