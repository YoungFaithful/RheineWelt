// Loads and draws the output of tools/bake/facade_gen.py. Self-contained: the game can copy
// this one file. How the game uses the files: docs/contracts/world.md, "Detailed houses".
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

type ChunkInfo = { box: [number[], number[]] | null; nearTris: number; instTris: number; farTris: number; parts: [string, number, number][] };
type Index = { tile: string; recordBytes: number; chunks: Record<string, ChunkInfo> };
type MatMeta = { size: [number, number]; normalSize: [number, number]; roughness: number; meanLinear: number[] };
export type Chunk = { id: string; box: THREE.Box3; near: THREE.Group; far: THREE.Group };

const UV = 256; // texture coordinates are stored in 1/256 m

const NOISE = /* glsl */ `
float bh(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float bn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(bh(i), bh(i+vec2(1,0)), f.x), mix(bh(i+vec2(0,1)), bh(i+vec2(1,1)), f.x), f.y); }`;

// ---------------------------------------------------------------- walls and roofs
export async function loadMaterials(base: string, maxAnisotropy: number) {
  const meta: Record<string, MatMeta> = await (await fetch(`${base}/materials.json`)).json();
  const tl = new THREE.TextureLoader();
  const out: Record<string, THREE.Material> = {};
  await Promise.all(Object.entries(meta).map(async ([name, m]) => {
    const [map, normalMap] = await Promise.all([tl.loadAsync(`${base}/${name}/albedo.webp`), tl.loadAsync(`${base}/${name}/normal.webp`)]);
    map.colorSpace = THREE.SRGBColorSpace;
    for (const [t, s] of [[map, m.size], [normalMap, m.normalSize]] as const) {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = maxAnisotropy;
      t.repeat.set(1 / (UV * s[0]), 1 / (UV * s[1]));
    }
    const mat = new THREE.MeshStandardMaterial({ map, normalMap, roughness: m.roughness, vertexColors: true });
    // dividing by the texture's mean makes the average colour exactly the building's own colour
    mat.color.setRGB(1 / m.meanLinear[0], 1 / m.meanLinear[1], 1 / m.meanLinear[2], THREE.LinearSRGBColorSpace);
    if (name === 'render') mat.normalScale.set(0.55, 0.55);
    weather(mat, ['tiles', 'slate', 'gravel', 'bitumen'].includes(name));
    out[name] = mat;
  }));
  const trim = new THREE.MeshStandardMaterial({ roughness: 0.7, vertexColors: true });
  weather(trim, true);
  out.trim = trim;
  out.far = farMaterial();
  return out;
}

/** Splash dirt at the foot of walls and slow stains, so large faces are not one flat colour. */
function weather(mat: THREE.MeshStandardMaterial, roof: boolean) {
  mat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying float vUp; varying vec3 vW;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n#ifdef USE_MAP\n vUp = uv.y / ${UV}.0;\n#else\n vUp = 9.;\n#endif\n vW = (modelMatrix * vec4(position, 1.)).xyz;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying float vUp; varying vec3 vW;\n${NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        { float slow = bn(vec2(vW.x + vW.z, vW.y * .45) * .55) * .6 + bn(vec2(vW.x - vW.z, vW.y * .3) * 2.3) * .4;
          ${roof ? 'diffuseColor.rgb *= .88 + .24 * slow;' : `diffuseColor.rgb *= .94 + .12 * slow;
          float foot = smoothstep(-.1, 1.1, vUp + (bn(vec2((vW.x + vW.z) * 2.2, vW.y * .8)) - .5) * .7);
          diffuseColor.rgb *= mix(vec3(.70, .68, .64), vec3(1.), foot);
          // rain streaks under the eaves: alpha = metres below them / 20
          float under = vColor.a * 20.;
          float run = bn(vec2((vW.x + vW.z * 1.3) * 5.5, vW.y * .25)) * bn(vec2((vW.x + vW.z * 1.3) * 1.3, 3.));
          diffuseColor.rgb *= 1. - .27 * smoothstep(.12, .55, run) * exp(-max(under, 0.) * .85) * step(under, 19.);`} }`)
      // plaster, brick and tiles are dusty: without this they glare white at flat angles
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.specularColor *= .3; material.specularColorBlended *= .3; material.specularF90 = .25;');
  };
  mat.customProgramCacheKey = () => `weather${roof}${!!mat.map}`;
}

/** Far level: a window grid computed from uv, so it needs no texture and does not shimmer. */
function farMaterial() {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.9, vertexColors: true });
  mat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 uv0; attribute vec4 _win; varying vec2 vCell; varying vec4 vWin;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvCell = uv0 / ${UV}.0; vWin = _win;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec2 vCell; varying vec4 vWin;
      float bandAA(float c, float centre, float hw, float w){ float d = abs(fract(c - centre + .5) - .5); return clamp((hw - d) / max(w, 1e-4) + .5, 0., 1.); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        if (vWin.x > 0.) {
          vec2 w = fwidth(vCell);
          float glass = bandAA(vCell.x, .5, vWin.x * .42, w.x) * bandAA(vCell.y, vWin.z, vWin.y * .43, w.y);
          float whole = bandAA(vCell.x, .5, vWin.x * .5, w.x) * bandAA(vCell.y, vWin.z, vWin.y * .5, w.y);
          // cells smaller than a pixel: use the average instead of a moire
          float tiny = clamp(max(w.x, w.y) * 1.6 - .5, 0., 1.);
          glass = mix(glass, vWin.x * vWin.y * .72, tiny); whole = mix(whole, vWin.x * vWin.y, tiny);
          vec3 pane = vWin.w > .25 ? vec3(.50) : vec3(.14, .16, .19);
          diffuseColor.rgb = mix(mix(diffuseColor.rgb, vec3(.55), whole), pane, glass);
        }`);
  };
  return mat;
}

// ---------------------------------------------------------------- the kit
const KIT_VARYINGS = 'varying vec3 vL; varying vec3 vCamL; varying vec3 vOwn; varying vec2 vWH; flat varying float vKind; flat varying float vSeed; flat varying vec3 vT; flat varying vec2 vPF;';
const KIT_PLACE = /* glsl */ `
vec3 transformed = position + _anchor.xyz * iSize.xyz;
transformed.y -= _anchor.w * iSize.w * iSize.y;`;
// A room behind each pane, found by intersecting the view ray with a box: no geometry needed.
const ROOM = /* glsl */ `
vec3 shopRoom(vec3 p, vec3 rd, float service) { // bright sales floor: shelves with goods along the back and sides
  vec3 t = vec3(((rd.x > 0. ? 3. : -3.) - p.x) / rd.x, ((rd.y > 0. ? 2.7 : 0.) - p.y) / rd.y, (-5. - p.z) / rd.z);
  float m = min(t.x, min(t.y, t.z)); vec3 h = p + rd * m;
  if (m == t.y) return rd.y > 0. ? mix(vec3(.42), vec3(1.3), step(.8, fract(h.z * .7)) * step(abs(h.x), 1.6)) : vec3(.20, .17, .14);
  vec2 s = m == t.z ? h.xy : vec2(h.z, h.y);
  if (service > .5) { // tables stand in front of a warm wall with pictures and a dark dado
    vec3 w = mix(vec3(.17, .10, .06), vec3(.52, .43, .32), step(1., s.y));
    vec2 pic = abs(vec2(fract(s.x / 1.4) - .5, (s.y - 1.65) / 1.4)); w = mix(w, vec3(.16, .18, .17), step(max(pic.x, pic.y), .22));
    float tz = (-2. - p.z) / rd.z; vec3 q = p + rd * tz; float cx = abs(fract(q.x / 1.7) - .5) * 1.7;
    if (tz < m && ((abs(q.y - .74) < .03 && cx < .42) || (cx < .04 && q.y < .74) || (abs(cx - .68) < .13 && q.y < .9 && q.y > .4))) w = vec3(.10, .065, .04);
    return w * .8; }
  float shelf = step(.10, fract(s.y / .42)) * step(s.y, 2.1);
  vec2 cell = vec2(floor(s.x / .17), floor(s.y / .42));
  vec3 goods = vec3(bh(cell), bh(cell + 7.), bh(cell + 19.)); goods = mix(vec3(goods.x), goods, .45) * vec3(.46, .40, .33) + .05;
  float gap = step(.16, fract(s.x / .17)) * step(fract(s.y / .42), .45 + .5 * bh(cell + 3.));
  return mix(vec3(.34, .32, .28), mix(vec3(.10, .08, .06), goods, gap), shelf) * .75;
}
vec3 room(vec3 p, vec3 rd, float seed, vec2 wh, out float lit) {
  float a = fract(seed * 7.31), b = fract(seed * 13.7), c = fract(seed * 29.3), e = fract(seed * 41.9);
  float hw = max(wh.x * .5 + .7, 1.5), y0 = -.9, y1 = max(wh.y, 1.3) + .3, zb = -3.2 - 1.6 * a;
  vec3 t = vec3(((rd.x > 0. ? hw : -hw) - p.x) / rd.x, ((rd.y > 0. ? y1 : y0) - p.y) / rd.y, (zb - p.z) / rd.z);
  float m = min(t.x, min(t.y, t.z));
  vec3 h = p + rd * m;
  vec3 wall = mix(vec3(.42, .38, .32), mix(vec3(.45, .44, .42), vec3(.32, .36, .34), b), c);
  vec3 col = m == t.y ? (rd.y > 0. ? vec3(.52) : vec3(.16, .11, .08)) : wall * (m == t.x ? .8 : 1.);
  if (m == t.z) { // furniture against the back wall, only as a dark shape
    float f = step(h.y, .2 + .7 * e) * step(abs(h.x - (b - .5) * 1.6), .55 + .4 * a);
    col = mix(col, vec3(.10, .07, .05) * (1. + c), f);
  }
  col *= .34 * exp(-.30 * max(-h.z, 0.));
  lit = step(.52, e);
  // net curtains and drapes hang just behind the glass
  vec3 q = p + rd * (.10 / max(-rd.z, .15));
  float fold = .88 + .12 * sin(q.x * 42. + 5. * bn(vec2(q.x * 3., seed * 90.)));
  float x = abs(q.x) / (wh.x * .5), y = q.y / wh.y, cover = 0.;
  vec3 cloth = vec3(.62, .61, .58);
  if (a < .30) cover = .72;                                                                                        // full net curtain
  else if (a < .55) { cover = step(.62, x) * .95; cloth = mix(vec3(.50, .47, .42), vec3(.45, .30, .24), c * c); } // side drapes
  else if (a < .68) cover = step(y, .5) * .8;                                                                      // half height
  else if (a < .76) { cover = step(.35, y) * .9; cloth = vec3(.55, .53, .48); fold = .85 + .15 * step(.3, fract(q.y * 22.)); } // venetian blind
  return mix(col, cloth * fold * .55, cover);
}`;

function kitMaterial(night: { value: number }, signs: THREE.Texture) {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.55 });
  mat.onBeforeCompile = (s) => {
    s.uniforms.uNight = night;
    s.uniforms.uSigns = { value: signs };
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
        attribute vec4 _anchor; attribute float _kind; attribute vec3 aOwn; attribute vec4 iSize; attribute vec4 iTint1; attribute vec4 iTint2;
        ${KIT_VARYINGS}`)
      .replace('#include <begin_vertex>', `${KIT_PLACE}
        vL = transformed; vOwn = aOwn; vKind = _kind; vSeed = iTint1.w; vWH = iSize.xy; vPF = vec2(iSize.w, iTint2.w);
        vT = _kind < .5 || (_kind > 2.5 && _kind < 5.5) ? vec3(1.) : (_kind < 1.5 ? iTint1.rgb : iTint2.rgb);
        vCamL = transpose(mat3(instanceMatrix)) * (cameraPosition - instanceMatrix[3].xyz);`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nuniform float uNight; uniform sampler2D uSigns;\n${KIT_VARYINGS}\n${NOISE}\n${ROOM}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 kitGlow = vec3(0.);
        bool glass = vKind > 2.5 && vKind < 3.5;
        if (glass) {
          float lit; vec3 r = room(vL, normalize(vL - vCamL), vSeed + .003, vWH, lit);
          float tone = fract(vSeed * 57.7), power = .5 + fract(vSeed * 83.1);
          vec3 lamp = tone > .9 ? vec3(1.6, 2.4, 4.2) : mix(vec3(5.5, 3.1, 1.3), vec3(4.6, 3.6, 2.3), tone); // 1 in 10 is a television
          if (vPF.y > .5) { r = shopRoom(vL, normalize(vL - vCamL), step(1.5, vPF.y)); lit = .7; lamp = vec3(3.4, 3.1, 2.6); kitGlow = r * .35; }
          diffuseColor.rgb = r; kitGlow += r * lit * power * uNight * lamp;
        } else {
          diffuseColor.rgb = vOwn * vT;
          if (vKind > 5.5) { // shop sign: one word, 26 cm high, light on dark or dark on light
            float row = floor(vPF.x * 255. + .5);
            vec2 q = vec2(vL.x / (16. * .34) + .5, (vL.y - vWH.y + .41) / .34);
            float ink = row < 15.5 && q.x > 0. && q.x < 1. && q.y > 0. && q.y < 1. ? texture2D(uSigns, vec2(q.x, 1. - (row + 1. - q.y) / 16.)).r : 0.;
            vec3 letter = dot(diffuseColor.rgb, vec3(.33)) > .3 ? vec3(.04) : vec3(.85);
            diffuseColor.rgb = mix(diffuseColor.rgb, letter, ink);
            kitGlow = letter * ink * uNight * .8;
          }
          else if (vKind > 3.5) diffuseColor.rgb *= .78 + .22 * smoothstep(.0, .35, fract(vL.y / .045)); // roller blind slats
        }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nif (glass) roughnessFactor = .04;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += kitGlow;')
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
        if (glass) { material.specularColor = vec3(.13); material.specularColorBlended = vec3(.13); } // two panes, four faces`);
  };
  return mat;
}

/** Rain streaks below window sills: transparent, so they darken whatever wall is behind. */
function dirtMaterial() {
  const mat = new THREE.MeshStandardMaterial({ color: 0x3a352c, roughness: 1, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  mat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 _anchor; attribute vec4 iSize; attribute vec4 iTint1; varying vec2 vS; varying vec2 vSz; flat varying vec2 vPS;')
      .replace('#include <begin_vertex>', 'vec3 transformed = position + _anchor.xyz * iSize.xyz;\nvS = vec2(transformed.x, -transformed.y); vSz = iSize.xy; vPS = vec2(iSize.w, iTint1.w);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vS; varying vec2 vSz; flat varying vec2 vPS;\n${NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float edge = smoothstep(.0, .5, 1. - abs(vS.x) / (vSz.x * .5 + .05)) * .4 + smoothstep(.12, .0, abs(abs(vS.x) - vSz.x * .5)) * .9; // strongest at the sill ends
        float run = bn(vec2(vS.x * 19. + vPS.y * 300., vS.y * 1.1)) * .7 + bn(vec2(vS.x * 55., vS.y * 2.)) * .3;
        diffuseColor.a = vPS.x * .5 * edge * smoothstep(.25, .8, run) * pow(1. - clamp(vS.y / vSz.y, 0., 1.), 1.5);`);
  };
  return mat;
}

function kitDepthMaterial() {
  const m = new THREE.MeshDepthMaterial();
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 _anchor; attribute vec4 iSize;').replace('#include <begin_vertex>', KIT_PLACE);
  };
  return m;
}

export class Buildings {
  chunks: Chunk[] = [];
  group = new THREE.Group();
  night = { value: 0 };
  private kit = new Map<string, THREE.BufferGeometry>();
  private kitMat!: THREE.Material;
  private dirtMat = dirtMaterial();
  private depthMat = kitDepthMaterial();
  private loader = new GLTFLoader();

  constructor(private base: string, private mats: Record<string, THREE.Material>) {}

  async loadKit() {
    const [gltf, signs] = await Promise.all([this.loader.loadAsync(`${this.base}/kit/kit.glb`), new THREE.TextureLoader().loadAsync(`${this.base}/kit/signs.webp`)]);
    signs.anisotropy = 8;
    this.kitMat = kitMaterial(this.night, signs);
    gltf.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.geometry.setAttribute('aOwn', m.geometry.getAttribute('color')); // own name: the standard shader would multiply `color` in
      m.geometry.deleteAttribute('color');
      this.kit.set(m.name, m.geometry);
    });
  }

  async loadTile(id: string) {
    const dir = `${this.base}/${id}`;
    const [index, near, far, bin] = await Promise.all([
      fetch(`${dir}/index.json`).then((r) => r.json()) as Promise<Index>,
      this.loader.loadAsync(`${dir}/near.glb`), this.loader.loadAsync(`${dir}/far.glb`),
      fetch(`${dir}/instances.bin`).then((r) => r.arrayBuffer()),
    ]);
    const map = new Map<string, Chunk>();
    for (const [c, info] of Object.entries(index.chunks)) {
      if (!info.box) continue;
      const [lo, hi] = info.box.map((v) => new THREE.Vector3(v[0], v[1], v[2]));
      const box = new THREE.Box3(lo, hi);
      const ch: Chunk = { id: `${id}/${c}`, box, near: new THREE.Group(), far: new THREE.Group() };
      for (const [part, start, count] of info.parts) ch.near.add(this.instances(part, new DataView(bin), start, count, index.recordBytes, box));
      map.set(c, ch);
      this.chunks.push(ch);
      this.group.add(ch.near, ch.far);
    }
    for (const [gltf, level] of [[near, 'near'], [far, 'far']] as const) {
      for (const o of [...gltf.scene.children] as THREE.Mesh[]) {
        const [c, mat] = o.name.split('_');
        o.material = this.mats[mat];
        if (level === 'far') { o.geometry.setAttribute('uv0', o.geometry.getAttribute('uv')); o.geometry.deleteAttribute('uv'); }
        o.castShadow = o.receiveShadow = true;
        map.get(c)![level].add(o);
      }
    }
  }

  private instances(part: string, v: DataView, start: number, count: number, bytes: number, box: THREE.Box3) {
    const g = new THREE.BufferGeometry();
    const src = this.kit.get(part)!;
    g.index = src.index;
    for (const k of Object.keys(src.attributes)) g.setAttribute(k, src.attributes[k]);
    const size = new Float32Array(count * 4), t1 = new Float32Array(count * 4), t2 = new Float32Array(count * 4);
    const mesh = new THREE.InstancedMesh(g, part === 'stain' ? this.dirtMat : this.kitMat, count);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(0, 0, 0, 'YXZ'), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), c = new THREE.Color();
    const tilted = part === 'roofwin' || part === 'solar';
    for (let i = 0; i < count; i++) {
      const o = (start + i) * bytes;
      p.set(v.getFloat32(o, true), v.getFloat32(o + 4, true), v.getFloat32(o + 8, true));
      const param = v.getUint8(o + 22) / 255;
      e.set(tilted ? (-param * Math.PI) / 2 : 0, v.getInt16(o + 12, true) / 10000, 0);
      mesh.setMatrixAt(i, m.compose(p, q.setFromEuler(e), one));
      size.set([v.getUint16(o + 16, true) / 1000, v.getUint16(o + 18, true) / 1000, v.getUint16(o + 20, true) / 1000, tilted ? 0 : param], i * 4);
      for (const [arr, at, extra] of [[t1, 24, v.getUint8(o + 15) / 255], [t2, 28, v.getUint8(o + 23)]] as const) {
        c.setRGB(v.getUint8(o + at) / 255, v.getUint8(o + at + 1) / 255, v.getUint8(o + at + 2) / 255, THREE.SRGBColorSpace);
        arr.set([c.r, c.g, c.b, extra], i * 4);
      }
    }
    g.setAttribute('iSize', new THREE.InstancedBufferAttribute(size, 4));
    g.setAttribute('iTint1', new THREE.InstancedBufferAttribute(t1, 4));
    g.setAttribute('iTint2', new THREE.InstancedBufferAttribute(t2, 4));
    mesh.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    mesh.boundingSphere.radius += 3;
    mesh.customDepthMaterial = this.depthMat;
    mesh.name = part;
    // small parts cost shadow time and show nothing
    mesh.castShadow = !['stain', 'doorplate', 'mailbox', 'surround', 'solar', 'roofwin'].includes(part);
    mesh.receiveShadow = true;
    return mesh;
  }

  /** Near level inside `near` metres, far level outside. */
  update(eye: THREE.Vector3, near = 220) {
    for (const c of this.chunks) {
      c.near.visible = c.box.distanceToPoint(eye) < near;
      c.far.visible = !c.near.visible;
    }
  }
}
