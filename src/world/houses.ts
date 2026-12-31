// Detailed houses: loads and draws the output of tools/bake/facade_gen.py (walls with real
// window openings, roofs with overhang, and thousands of instanced parts: windows, doors,
// gutters, balconies ...). Copied from tools/assets/buildings-viewer/src/buildings.ts.
// Formats: docs/contracts/world.md.
// Light and shadows come from look.ts by themselves; `userData.shadow` says who casts.
import { isOn } from '../core/switches';
import { covered, NONE } from './boulevard/covers';
import { behindArcade, hiddenByArcade } from './arcade-house/plan';
import { behindFront, covered as behindFrontHere } from './street-fronts/plan';
import { covered as behindShop } from './shop-rows/plan';
import { LAMP_NOW, dark } from './night/dark';
import { EVENING, FAR_GLOW, HOME_ROOM, WHERE, WHO, setEvening } from './night/evening';
import * as THREE from 'three';
import { finerDoorThings } from './finer/bins';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { SECTIONS } from './riverside/fronts/plan';
import { deepenFronts } from './house-depth';
import { kitDepth, shadeBelow, wallDepth } from './house-depth/look';
import { depthKit } from './house-depth/parts';
import { dressFronts, onTheList, type FrontData } from './fronts';
import { kitPictures, loadFronts, wallLayers } from './fronts/look';
import { calmFar, calmHouses, type Around } from './house-families';
import { LAYER_DETAIL } from './look';
import { farCaster, meshesOf, wallMaterial, type WallLook } from './meshes';
import type { Passages } from './passages';
import { lightBook } from './streets';
import { ROOF_PARS, WORLD_NORMAL, photoUniforms, remember, showPhoto, type RoofPhoto } from './photo-roofs';
import { loadRoofKit, type Kit as RoofKit } from './roof-kit';
import { LAST, coloursInSteps, fetchParts, partsInSteps, under, type Pane, type RoofPart } from './roof-parts';
import { surfaceClock } from './surfaces';
import { LEFT_BEHIND, follow, readModel, resting } from './give-up';
import { atMost, breathe as pause, paced, type Rest } from './tiles/pace';

type ChunkInfo = { box: [number[], number[]] | null; nearTris: number; instTris: number; farTris: number; parts: [string, number, number][] };
type Index = { tile: string; recordBytes: number; chunks: Record<string, ChunkInfo> };
export type MatMeta = WallLook & { size: [number, number]; normalSize: [number, number] };
export type Chunk = { id: string; box: THREE.Box3; near: THREE.Group; far: THREE.Group; swapped?: boolean; /** What stands on its roofs, seen from far (switch `roofParts`). */ parts?: THREE.Mesh };

const TILE = 500;
/** Milliseconds of a picture for the roof parts of one chunk. Several chunks can share a picture, within the slice all loaders share: the houses wait for them, so no less. */
const ROOF_SLICE = 2;
const UV = 256; // texture coordinates are stored in 1/256 m

const NOISE = /* glsl */ `
float bh(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float bn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(bh(i), bh(i+vec2(1,0)), f.x), mix(bh(i+vec2(0,1)), bh(i+vec2(1,1)), f.x), f.y); }`;

// ---------------------------------------------------------------- walls and roofs
export async function loadHouseMaterials(base: string, maxAnisotropy: number): Promise<Record<string, THREE.Material>> {
  const meta = (await (await fetch(`${base}/materials.json`)).json()) as Record<string, MatMeta>;
  if (isOn('houseFronts')) await loadFronts();
  const out: Record<string, THREE.Material> = {};
  await Promise.all(Object.entries(meta).map(async ([name, m]) => {
    out[name] = await houseMaterial(base, name, m, maxAnisotropy, ROOFS.has(name));
    if (ROOFS.has(name)) remember(out[name]);
  }));
  const trim = new THREE.MeshStandardMaterial({ roughness: 0.7, vertexColors: true });
  weather(trim, true);
  out.trim = trim;
  out.far = farMaterial();
  remember(out.far);
  return out;
}

/** One of them; `roof`: weathers like a roof, without splash dirt and rain streaks. */
export async function houseMaterial(base: string, name: string, m: MatMeta, maxAnisotropy: number, roof: boolean): Promise<THREE.Material> {
  const mat = await wallMaterial(base, name, m, maxAnisotropy);
  for (const [t, s] of [[mat.map!, m.size], [mat.normalMap!, m.normalSize]] as const) t.repeat.set(1 / (UV * s[0]), 1 / (UV * s[1]));
  if (name === 'render') mat.normalScale.set(0.55, 0.55);
  weather(mat, roof, name);
  return mat;
}

/** Materials that lie on roofs. */
const ROOFS = new Set(['tiles', 'slate', 'gravel', 'bitumen']);

/** Splash dirt at the foot of walls and slow stains, so large faces are not one flat colour. */
function weather(mat: THREE.MeshStandardMaterial, roof: boolean, name = ''): void {
  const air = roof && !!mat.map && isOn('photoRoofs');
  mat.onBeforeCompile = function (this: THREE.Material, s) {
    if (air) Object.assign(s.uniforms, photoUniforms(this));
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying float vUp; varying vec3 vW;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n#ifdef USE_MAP\n vUp = uv.y / ${UV}.0;\n#else\n vUp = 9.;\n#endif\n vW = (modelMatrix * vec4(position, 1.)).xyz;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying float vUp; varying vec3 vW;\n${NOISE}${air ? ROOF_PARS : ''}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        ${air ? 'vec3 laid = diffuseColor.rgb;' : ''}
        { float slow = bn(vec2(vW.x + vW.z, vW.y * .45) * .55) * .6 + bn(vec2(vW.x - vW.z, vW.y * .3) * 2.3) * .4;
          ${roof ? 'diffuseColor.rgb *= .88 + .24 * slow;' : `diffuseColor.rgb *= .94 + .12 * slow;
          float foot = smoothstep(-.1, 1.1, vUp + (bn(vec2((vW.x + vW.z) * 2.2, vW.y * .8)) - .5) * .7);
          diffuseColor.rgb *= mix(vec3(.70, .68, .64), vec3(1.), foot);
          // rain streaks under the eaves: alpha = metres below them / 20
          float under = vColor.a * 20.;
          float run = bn(vec2((vW.x + vW.z * 1.3) * 5.5, vW.y * .25)) * bn(vec2((vW.x + vW.z * 1.3) * 1.3, 3.));
          diffuseColor.rgb *= 1. - .27 * smoothstep(.12, .55, run) * exp(-max(under, 0.) * .85) * step(under, 19.);`} }
        ${air ? `vec4 fromAir = roofFromAir(laid, vColor.rgb, vW, ${WORLD_NORMAL}); diffuseColor.rgb = mix(diffuseColor.rgb, fromAir.rgb, fromAir.a);` : ''}`)
      // plaster, brick and tiles are dusty: without this they glare white at flat angles
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.specularColor *= .3; material.specularColorBlended *= .3; material.specularF90 = .25;');
    const deep = !!mat.map && isOn('deepFronts');
    if (deep) wallDepth(s, name, roof, UV);
    if (!roof && isOn('houseFronts')) wallLayers(s, UV, deep); // where a front has layers they win
  };
  mat.customProgramCacheKey = () => `weather${roof}${!!mat.map}`;
}

/** Lamps behind the windows of the far level, as in the far view (overview/materials.ts): a third is lit, most of them warm, a few change in the course of minutes. */
const FAR_LIT = /* glsl */ `
if ( vWin.x > 0. && vWin.w <= .25 && uDark > 0. ) {
  vec2 cell = floor(vCell);
  float own = farDice(cell + vWall), other = farDice(cell * 1.7 + vWall + 5.3);
  float home = farDice(vec2(floor(cell.x / 3.), cell.y) + vWall * 2.3); // rooms of one flat go together
  float lit = step(mix(own, home, .55), .4);
  if (other > .93) lit = step(.5, fract(uClock / 240. + own * 7.));
  float shine = mix(lit * (.45 + .9 * other), .33, farTiny) * lampNow(uDark, mix(own, .4, farTiny));
  vec3 tint = other < .12 ? vec3(.62, .8, 1.) : mix(vec3(1., .5, .17), vec3(1., .76, .45), own);
  totalEmissiveRadiance += mix(tint, vec3(1., .66, .34), farTiny) * shine * farGlass * .85;
}`;
const farDark = { get value() { return dark.value; } };

/** Far level: a window grid computed from uv, so it needs no texture and does not shimmer; at night some windows are lit. */
function farMaterial(): THREE.Material {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.9, vertexColors: true });
  const evening = isOn('eveningWindows');
  const air = isOn('photoRoofs');
  mat.onBeforeCompile = function (this: THREE.Material, s) {
    if (air) Object.assign(s.uniforms, photoUniforms(this));
    s.uniforms.uDark = farDark;
    s.uniforms.uClock = surfaceClock;
    // vWall: a number of its own for every wall
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 uv0; attribute vec4 _win; varying vec2 vCell; varying vec4 vWin; flat varying float vWall;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvCell = uv0 / ${UV}.0; vWin = _win; vWall = floor(dot(position.xz, normal.xz)) * .37 + floor(dot(_win.xyz, vec3(61., 37., 19.))) * .73;${air ? '\nvW = (modelMatrix * vec4(position, 1.)).xyz;' : ''}`);
    if (air) s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec2 vCell; varying vec4 vWin; flat varying float vWall; uniform float uDark; uniform float uClock;${air ? `\nvarying vec3 vW;${ROOF_PARS}` : ''}
      ${LAMP_NOW}
      float farDice(vec2 p) { vec3 q = fract(p.xyx * vec3(.1031, .103, .0973)); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
      float bandAA(float c, float centre, float hw, float w){ float d = abs(fract(c - centre + .5) - .5); return clamp((hw - d) / max(w, 1e-4) + .5, 0., 1.); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float farGlass = 0., farTiny = 0.;
        if (vWin.x > 0.) {
          vec2 w = fwidth(vCell);
          float glass = bandAA(vCell.x, .5, vWin.x * .42, w.x) * bandAA(vCell.y, vWin.z, vWin.y * .43, w.y);
          float whole = bandAA(vCell.x, .5, vWin.x * .5, w.x) * bandAA(vCell.y, vWin.z, vWin.y * .5, w.y);
          // cells smaller than a pixel: use the average instead of a moire
          float tiny = clamp(max(w.x, w.y) * 1.6 - .5, 0., 1.);
          glass = mix(glass, vWin.x * vWin.y * .72, tiny); whole = mix(whole, vWin.x * vWin.y, tiny);
          vec3 pane = vWin.w > .25 ? vec3(.50) : vec3(.14, .16, .19);
          diffuseColor.rgb = mix(mix(diffuseColor.rgb, vec3(.55), whole), pane, glass);
          farGlass = glass; farTiny = tiny;
        }${air ? ` else {
          vec4 fromAir = roofFromAir(diffuseColor.rgb, vColor.rgb, vW, ${WORLD_NORMAL});
          diffuseColor.rgb = mix(diffuseColor.rgb, fromAir.rgb, fromAir.a);
        }` : ''}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${evening ? FAR_GLOW : FAR_LIT}`);
    if (!evening) return;
    s.uniforms.uEvening = EVENING;
    s.fragmentShader = s.fragmentShader.replace('float farDice(', `${WHO}\nfloat farDice(`);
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

/** The light behind a pane; the switch `eveningWindows` puts another in its place. */
const ROOM_LIGHT = /* glsl */ `float lit; vec3 r = room(vL, normalize(vL - vCamL), vSeed + .003, vWH, lit);
          float tone = fract(vSeed * 57.7), power = .5 + fract(vSeed * 83.1);
          vec3 lamp = tone > .9 ? vec3(1.6, 2.4, 4.2) : mix(vec3(5.5, 3.1, 1.3), vec3(4.6, 3.6, 2.3), tone); // 1 in 10 is a television
          if (vPF.y > .5) { r = shopRoom(vL, normalize(vL - vCamL), step(1.5, vPF.y)); lit = .7; lamp = vec3(3.4, 3.1, 2.6); kitGlow = r * .35; }
          diffuseColor.rgb = r; kitGlow += r * lit * power * lampNow(uNight, fract(vSeed * 71.3)) * lamp;`;

/** Every window and shop sign has its own moment in the dusk. */
function kitMaterial(night: { value: number }, signs: THREE.Texture): THREE.Material {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.55 });
  const evening = isOn('eveningWindows');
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
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nuniform float uNight; uniform sampler2D uSigns;\n${LAMP_NOW}\n${KIT_VARYINGS}\n${NOISE}\n${ROOM}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 kitGlow = vec3(0.);
        bool glass = vKind > 2.5 && vKind < 3.5;
        if (glass) {
          ${ROOM_LIGHT}
        } else {
          diffuseColor.rgb = vOwn * vT;
          if (vKind > 5.5) { // shop sign: one word, 26 cm high, light on dark or dark on light
            float row = floor(vPF.x * 255. + .5);
            vec2 q = vec2(vL.x / (16. * .34) + .5, (vL.y - vWH.y + .41) / .34);
            float ink = row < 15.5 && q.x > 0. && q.x < 1. && q.y > 0. && q.y < 1. ? texture2D(uSigns, vec2(q.x, 1. - (row + 1. - q.y) / 16.)).r : 0.;
            vec3 letter = dot(diffuseColor.rgb, vec3(.33)) > .3 ? vec3(.04) : vec3(.85);
            diffuseColor.rgb = mix(diffuseColor.rgb, letter, ink);
            kitGlow = letter * ink * lampNow(uNight, fract(vSeed * 71.3)) * .8;
          }
          else if (vKind > 3.5) diffuseColor.rgb *= .78 + .22 * smoothstep(.0, .35, fract(vL.y / .045)); // roller blind slats
        }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nif (glass) roughnessFactor = .04;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += kitGlow;')
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
        if (glass) { material.specularColor = vec3(.13); material.specularColorBlended = vec3(.13); } // two panes, four faces`);
    const deep = isOn('deepFronts');
    if (evening) {
      s.uniforms.uEvening = EVENING;
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nflat varying vec4 vHome;\n${NOISE}`).replace(KIT_PLACE, `${KIT_PLACE}\n${WHERE}`);
      s.fragmentShader = s.fragmentShader.replace(ROOM, `${ROOM}\nflat varying vec4 vHome;\n${WHO}\n${HOME_ROOM}`)
      .replace(ROOM_LIGHT, `vec3 look = normalize(vL - vCamL); float up = lampNow(uNight, fract(vHome.y * 71.3));
          if (vPF.y > .5) { // a shop or a café
            bool service = vPF.y > 1.5; float open = tradeLit(vHome, service);
            vec3 r = shopRoom(vL, look, service ? 1. : 0.);
${deep ? '            r = display(r, vL, look, service ? 1. : 0., vSeed, vWH);\n' : ''}            vec3 lamp = vHome.z > .8 ? vec3(1.9, 2.2, 2.5) : vec3(2.6, 2.1, 1.4);
            diffuseColor.rgb = r; kitGlow = r * open * ${deep ? '.16' : '.35'} * (1. - up) + open * up * (service ? cafeGlow(vL, look, r) : r * lamp);
          } else {
            vec3 r, g; homeRoom(vL, look, vSeed + .003, vHome, vWH, step(.2 + .4 * vHome.x, uNight), r, g);
            diffuseColor.rgb = r; kitGlow = g * homeLit(vHome.xy) * up;
          }`);
      // no pane stands quite straight: each mirrors its own piece of the sky, slightly bent; the fronts with depth do that themselves
      if (!deep) s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nif (glass) normal = normalize(normal + vec3((vHome.y - .5) * .035 + vL.x / vWH.x * .02, (vHome.w - .5) * .035 + (vL.y / vWH.y - .5) * .02, 0.));');
    }
    if (deep) kitDepth(s);
    if (isOn('houseFronts')) kitPictures(s, evening);
  };
  return mat;
}

/** Rain streaks below window sills: transparent, so they darken whatever wall is behind. */
function dirtMaterial(): THREE.Material {
  const mat = new THREE.MeshStandardMaterial({ color: 0x3a352c, roughness: 1, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  mat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 _anchor; attribute vec4 iSize; attribute vec4 iTint1; varying vec2 vS; varying vec2 vSz; flat varying vec2 vPS;')
      .replace('#include <begin_vertex>', 'vec3 transformed = position + _anchor.xyz * iSize.xyz;\nvS = vec2(transformed.x, -transformed.y); vSz = iSize.xy; vPS = vec2(iSize.w, iTint1.w);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vS; varying vec2 vSz; flat varying vec2 vPS;\n${NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float edge = smoothstep(.0, .5, 1. - abs(vS.x) / (vSz.x * .5 + .05)) * .4 + smoothstep(.12, .0, abs(abs(vS.x) - vSz.x * .5)) * .9; // strongest at the sill ends
        float run = bn(vec2(vS.x * 19. + vPS.y * 300., vS.y * 1.1)) * .7 + bn(vec2(vS.x * 55., vS.y * 2.)) * .3;
        diffuseColor.a = vPS.x * .5 * edge * smoothstep(.25, .8, run) * pow(1. - clamp(vS.y / vSz.y, 0., 1.), 1.5);`);
    if (isOn('deepFronts')) shadeBelow(s);
  };
  return mat;
}

function kitDepthMaterial(): THREE.Material {
  const m = new THREE.MeshDepthMaterial();
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 _anchor; attribute vec4 iSize;').replace('#include <begin_vertex>', KIT_PLACE);
  };
  return m;
}

/** Is a fitting of a house behind a front of ours (switches `streetFronts`, `arcadeHouse`, `shopRows`)? */
const behindStreetFront = (x: number, z: number, y: number): boolean => (isOn('streetFronts') && behindFrontHere(x, z, y)) || (isOn('arcadeHouse') && hiddenByArcade(x, z, y)) || (isOn('shopRows') && behindShop(x, z, y));
const newFronts = (): boolean => isOn('streetFronts') || isOn('arcadeHouse') || isOn('shopRows');

/** Takes out the fittings behind such a front. */
function hideBehindStreetFronts(chunks: readonly Chunk[]): void {
  const m = new THREE.Matrix4();
  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  for (const c of chunks) for (const o of c.near.children as THREE.InstancedMesh[]) {
    if (!o.isInstancedMesh) continue;
    for (let i = 0; i < o.count; i++) {
      o.getMatrixAt(i, m);
      const [x, y, z] = [m.elements[12]!, m.elements[13]!, m.elements[14]!];
      // a zeroed one has no place left
      if ((x || z) && behindStreetFront(x, z, y)) o.setMatrixAt(i, zero.setPosition(x, y, z));
    }
    o.instanceMatrix.needsUpdate = true;
  }
}

const atRiver = new Set(Object.values(SECTIONS).flatMap((walls) => walls.map((w) => w.house)));
/** Houses whose fronts are built by hand (at the river, on the boulevard): the fronts with depth leave them alone. */
function handMade({ id, ring }: { id: string; ring: number[] }): boolean {
  if (isOn('riverside') && atRiver.has(id)) return true;
  if (isOn('streetFronts') && behindFront(ring)) return true;
  if (isOn('arcadeHouse') && behindArcade(ring)) return true;
  if (!isOn('boulevard')) return false;
  return ring.some((x, i) => i % 2 === 0 && covered((x + ring[(i + 2) % ring.length]!) / 2, -Infinity, (ring[i + 1]! + ring[(i + 3) % ring.length]!) / 2));
}

export class Houses {
  chunks: Chunk[] = [];
  group = new THREE.Group();
  /** Where a tile's meshes go while it is being loaded piece by piece; null = straight into `group`. */
  into: THREE.Group | null = null;
  /** Simple copies of every house, drawn only into the far shadow bands (always "visible"). */
  private casters = new THREE.Group();
  private casterMat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  /** 0 = day, 1 = night: windows light up */
  night = { value: 0 };
  triangles = 0;
  /** The parts all houses share; their buffers outlive every tile. */
  readonly kit = new Map<string, THREE.BufferGeometry>();
  /** Letter boxes and bell plates are real shapes (../finer/bins.ts) and throw a shadow on the wall. */
  private boxShadows = false;
  private kitMat!: THREE.Material;
  private dirtMat = dirtMaterial();
  private depthMat = kitDepthMaterial();
  private loader = new GLTFLoader();

  constructor(private base: string, readonly mats: Record<string, THREE.Material>, private passages: Passages | null = null) {
    this.casters.name = 'house shadows';
    this.group.add(this.casters);
  }

  private roofKit?: RoofKit;
  async loadKit(): Promise<void> {
    if (isOn('roofParts') && isOn('roofKit')) this.roofKit = await loadRoofKit().catch((e: unknown) => (console.warn('houses: simple dormers', e), undefined));
    const [gltf, signs, finer] = await Promise.all([this.loader.loadAsync(`${this.base}/kit/kit.glb`), new THREE.TextureLoader().loadAsync(`${this.base}/kit/signs.webp`), finerDoorThings()]);
    signs.anisotropy = 8;
    this.kitMat = kitMaterial(this.night, signs);
    for (const m of meshesOf(gltf.scene)) {
      m.geometry.setAttribute('aOwn', m.geometry.getAttribute('color')); // own name: the standard shader would multiply `color` in
      m.geometry.deleteAttribute('color');
      this.kit.set(m.name, m.geometry);
    }
    if (isOn('deepFronts')) for (const [name, g] of depthKit()) this.kit.set(name, g);
    for (const [name, g] of finer) this.kit.set(name, g);
    this.boxShadows = finer.size > 0;
  }

  /** `light`: the simple houses only (src/world/tiles/level.ts); their chunks go by `lightBook`.
   *  `buildings`: the outlines of the tile's houses; without them the fronts stay as they were baked. `roads`: for the fronts that go by the street.
   *  `round`: buildings of the tiles beside and the streets here and there, for the colours of the rows; without it the houses keep the baked ones.
   *  `photo`: the tile seen from the air, for its roofs. */
  private files = new Map<string, { files: ReturnType<Houses['read']>; stop: AbortController }>();

  /** Asks for the files of a tile ahead of `loadTile`, which then finds them on their way. */
  ahead(id: string, light = false): void {
    const book = light ? lightBook(id) : id;
    if (this.files.has(book)) return;
    const stop = new AbortController();
    const files = this.read(id, light, stop.signal);
    files.catch(() => this.files.get(book)?.stop === stop && this.files.delete(book)); // told to `loadTile`, which asks again
    this.files.set(book, { files, stop });
  }

  /** Lets go of what was asked for ahead and is not wanted any more; what is still being read is not unpacked. */
  keepAhead(wanted: ReadonlySet<string>): void {
    for (const [book, { stop }] of this.files) if (!wanted.has(book.split(' ')[0]!) && this.files.delete(book)) stop.abort(LEFT_BEHIND);
  }

  private read(id: string, light: boolean, signal: AbortSignal) {
    const dir = `${this.base}/${id}`;
    return Promise.all([
      fetch(`${dir}/index.json`, { signal }).then((r) => r.json() as Promise<Index>),
      light ? null : readModel(this.loader, `${dir}/near.glb`, signal), readModel(this.loader, `${dir}/far.glb`, signal),
      light ? null : fetch(`${dir}/instances.bin`, { signal }).then((r) => r.arrayBuffer()),
      isOn('roofParts') ? fetchParts(id, TILE, signal).catch((e: unknown) => (signal.aborted || console.warn(`houses ${id}: plain roofs`, e), null)) : null,
    ]);
  }

  async loadTile(id: string, buildings?: readonly { id: string; fn: string; h: number; ring: number[] }[], roads: FrontData['roads'] = [], round?: Omit<Around, 'own'>, light = false, signal?: AbortSignal, photo?: RoofPhoto): Promise<void> {
    const breathe = resting(pause, signal);
    this.ahead(id, light);
    const book = light ? lightBook(id) : id;
    const { files, stop } = this.files.get(book)!;
    follow(signal, stop);
    this.files.delete(book); // the geometry goes into the scene: it is read once
    const [index, near, far, bin, onRoofs] = await files;
    const map = new Map<string, Chunk>();
    for (const [c, info] of Object.entries(index.chunks)) {
      if (!info.box) continue;
      const [lo, hi] = info.box.map((v) => new THREE.Vector3(v[0], v[1], v[2]));
      const box = new THREE.Box3(lo, hi);
      if (bin) this.triangles += info.nearTris + info.instTris;
      const ch: Chunk = { id: `${book}/${c}`, box, near: new THREE.Group(), far: new THREE.Group() };
      if (bin) for (const [part, start, count] of info.parts) {
        await breathe();
        ch.near.add(this.instances(part, new DataView(bin), start, count, index.recordBytes, box));
      }
      map.set(c, ch);
      this.chunks.push(ch);
      (this.into ?? this.group).add(ch.near, ch.far);
    }
    for (const [gltf, level] of [[near, 'near'], [far, 'far']] as const) {
      for (const o of [...(gltf?.scene.children ?? [])] as THREE.Mesh[]) {
        const [c, mat] = o.name.split('_') as [string, string];
        const material = this.mats[mat];
        const chunk = map.get(c);
        if (!material || !chunk) throw new Error(`houses ${id}: unknown mesh ${o.name}`);
        o.material = material;
        if (level === 'far') { o.geometry.setAttribute('uv0', o.geometry.getAttribute('uv')); o.geometry.deleteAttribute('uv'); }
        o.matrixAutoUpdate = false;
        o.updateMatrix();
        this.passages?.fit(o, chunk.box);
        chunk[level].add(o);
        if (level === 'near') {
          // full detail throws shadows in the nearest band only
          o.userData.shadow = 'both';
          o.layers.set(LAYER_DETAIL);
        } else {
          // the simple level never needs to cast itself: its stand-in below does, near or far
          o.userData.shadow = 'receive';
          const caster = farCaster(o.geometry, this.casterMat, o.matrix);
          caster.name = `shadow ${o.name}`;
          (this.into ?? this.casters).add(caster);
        }
      }
    }
    if (light) {
      if (isOn('houseFamilies')) await calmFar([...map.values()].flatMap((c) => c.far.children as THREE.Mesh[]), breathe);
      await this.crown(map, onRoofs, true, breathe);
      this.fromAir([...map.values()], photo);
      return;
    }
    // first: what follows reads the colours of the walls
    if (buildings && round && isOn('houseFamilies')) await calmHouses([...map.values()], { own: buildings, ...round }, breathe);
    const data = buildings && { buildings, roads };
    const layered = data && isOn('houseFronts') ? onTheList(data) : null;
    if (buildings && isOn('deepFronts')) await deepenFronts([...map.values()], buildings, { parts: this.kit, material: this.kitMat, dirt: this.dirtMat, depth: this.depthMat }, (b) => handMade(b) || !!layered?.has(b.id), isOn('houseFamilies'), breathe);
    if (data && layered?.size) await dressFronts(data, [...map.values()], this.kitMat, breathe);
    signal?.throwIfAborted();
    // the passes above add windows, balconies and ledges of their own, also to walls that are not drawn
    if (newFronts()) hideBehindStreetFronts([...map.values()]);
    await this.crown(map, onRoofs, false, breathe);
    this.fromAir([...map.values()], photo);
  }

  /** Sets dormers and plant on the roofs (roof-parts.ts). They live and go with the chunk of their house. */
  private async crown(map: ReadonlyMap<string, Chunk>, all: RoofPart[] | null, light: boolean, breathe: Rest): Promise<void> {
    for (const [name, chunk] of all ? map : []) {
      const parts = all!.filter((p) => p.chunk === name && !(isOn('boulevard') && covered(p.x, p.y, p.z)) && !(newFronts() && behindStreetFront(p.x, p.z, p.y)));
      if (!parts.length) continue;
      await breathe();
      const rest = atMost(ROOF_SLICE, breathe);
      await paced(coloursInSteps(parts, (light ? chunk.far : chunk.near).children.filter((o) => light || ROOFS.has(o.name.split('_')[1]!)) as THREE.Mesh[]), rest);
      const { near, far } = await paced(partsInSteps(parts, this.mats, (part, panes) => this.panes(part, panes, chunk.box), light, this.roofKit), rest);
      if (far) chunk.far.add((chunk.parts = far));
      // roof windows and solar panels were placed by rule: none under a dormer
      for (const o of chunk.near.children as THREE.InstancedMesh[]) if (o.name === 'roofwin' || o.name === 'solar') {
        const [m, none] = [new THREE.Matrix4(), new THREE.Matrix4().makeScale(0, 0, 0)];
        for (let i = 0; i < o.count; i++) {
          o.getMatrixAt(i, m);
          if (under(parts, m.elements[12]!, m.elements[14]!)) o.setMatrixAt(i, none);
        }
        o.instanceMatrix.needsUpdate = true;
      }
      for (const o of near) chunk.near.add(o);
    }
  }

  /** Windows of the kit at places that are not in the files of the tile. */
  private panes(part: string, panes: readonly Pane[], box: THREE.Box3): THREE.InstancedMesh {
    const mesh = this.placed(part, panes.length, box);
    const m = new THREE.Matrix4(), one = new THREE.Vector3(1, 1, 1), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), at = new THREE.Vector3();
    const { iSize, iTint1, iTint2 } = mesh.geometry.attributes as Record<string, THREE.BufferAttribute>;
    panes.forEach((p, i) => {
      mesh.setMatrixAt(i, m.compose(at.set(...p.at), q.setFromAxisAngle(up, p.yaw), one));
      iSize!.setXYZW(i, p.w, p.h, 0, 0);
      iTint1!.setXYZW(i, ...p.wall, p.own);
      iTint2!.setXYZW(i, ...p.frame, 0);
    });
    return mesh;
  }

  /** Gives the roofs of a tile the photo it has for its ground: one copy of each roof material for the whole tile. */
  private fromAir(chunks: readonly Chunk[], photo?: RoofPhoto): void {
    if (!photo || !isOn('photoRoofs')) return;
    for (const c of chunks) for (const o of [...c.near.children, ...c.far.children] as THREE.Mesh[]) showPhoto(o, photo);
  }

  /** Lets go of a tile's books; whoever set `into` frees its meshes. */
  forget(id: string): void {
    this.chunks = this.chunks.filter((c) => !c.id.startsWith(`${id}/`));
  }

  private instances(part: string, v: DataView, start: number, count: number, bytes: number, box: THREE.Box3): THREE.InstancedMesh {
    const mesh = this.placed(part, count, box);
    const [size, t1, t2] = ['iSize', 'iTint1', 'iTint2'].map((k) => mesh.geometry.getAttribute(k).array as Float32Array) as [Float32Array, Float32Array, Float32Array];
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(0, 0, 0, 'YXZ'), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), c = new THREE.Color();
    const [skinned, streetSkinned] = [isOn('boulevard'), newFronts()];
    const tilted = part === 'roofwin' || part === 'solar';
    for (let i = 0; i < count; i++) {
      const o = (start + i) * bytes;
      p.set(v.getFloat32(o, true), v.getFloat32(o + 4, true), v.getFloat32(o + 8, true));
      const param = v.getUint8(o + 22) / 255;
      e.set(tilted ? (-param * Math.PI) / 2 : 0, v.getInt16(o + 12, true) / 10000, 0);
      // fittings under a front of the boulevard are not drawn
      mesh.setMatrixAt(i, m.compose(p, q.setFromEuler(e), (skinned && covered(p.x, p.y, p.z)) || (streetSkinned && behindStreetFront(p.x, p.z, p.y)) ? NONE : one));
      size.set([v.getUint16(o + 16, true) / 1000, v.getUint16(o + 18, true) / 1000, v.getUint16(o + 20, true) / 1000, tilted ? 0 : param], i * 4);
      for (const [arr, at, extra] of [[t1, 24, v.getUint8(o + 15) / 255], [t2, 28, v.getUint8(o + 23)]] as const) {
        c.setRGB(v.getUint8(o + at) / 255, v.getUint8(o + at + 1) / 255, v.getUint8(o + at + 2) / 255, THREE.SRGBColorSpace);
        arr.set([c.r, c.g, c.b, extra], i * 4);
      }
    }
    return mesh;
  }

  /** So many instances of a part of the kit, all still without place, size and tint. */
  private placed(part: string, count: number, box: THREE.Box3): THREE.InstancedMesh {
    const g = new THREE.BufferGeometry();
    const src = this.kit.get(part);
    if (!src) throw new Error(`houses: the kit has no part "${part}"`);
    g.index = src.index;
    for (const k of Object.keys(src.attributes)) g.setAttribute(k, src.attributes[k]!);
    for (const k of ['iSize', 'iTint1', 'iTint2']) g.setAttribute(k, new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4));
    const mesh = new THREE.InstancedMesh(g, part === 'stain' ? this.dirtMat : this.kitMat, count);
    mesh.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    mesh.boundingSphere.radius += 3;
    mesh.customDepthMaterial = this.depthMat;
    mesh.name = part;
    // small parts cost shadow time and show nothing
    mesh.userData.shadow = ['stain', 'surround', 'solar', 'roofwin', ...(this.boxShadows ? [] : ['doorplate', 'mailbox'])].includes(part) ? 'receive' : 'both';
    mesh.layers.set(LAYER_DETAIL);
    return mesh;
  }

  /** Takes the buildings on these outlines out (bus shelters that have a model of their own); `tile`: only in this one. */
  async cut(rings: readonly number[][], keep: (vertices: Float32Array, indices: ArrayLike<number>) => Uint32Array, inside: (x: number, z: number) => boolean, tile?: string, breathe: Rest = pause): Promise<void> {
    const near = this.chunks.filter((c) => (tile === undefined || c.id.startsWith(`${tile}/`)) && rings.some((r) => r.some((x, i) => i % 2 === 0 && x > c.box.min.x - 2 && x < c.box.max.x + 2 && r[i + 1]! > c.box.min.z - 2 && r[i + 1]! < c.box.max.z + 2)));
    const v = new THREE.Vector3();
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    const m = new THREE.Matrix4();
    for (const c of near) {
      for (const o of [...c.near.children, ...c.far.children] as THREE.Mesh[]) {
        await breathe();
        const parts = o as THREE.InstancedMesh;
        if (parts.isInstancedMesh) {
          for (let i = 0; i < parts.count; i++) {
            parts.getMatrixAt(i, m);
            if (inside(m.elements[12]!, m.elements[14]!)) parts.setMatrixAt(i, zero);
          }
          continue;
        }
        const P = o.geometry.getAttribute('position');
        const world = new Float32Array(P.count * 3);
        for (let i = 0; i < P.count; i++) {
          v.fromBufferAttribute(P, i).applyMatrix4(o.matrix).toArray(world, i * 3);
          if (i % 4096 === 4095) await breathe();
        }
        const all = o.geometry.index!.array;
        const kept: Uint32Array[] = [];
        for (let i = 0; i < all.length; i += 6000) {
          kept.push(keep(world, all.slice(i, i + 6000)));
          await breathe();
        }
        const left = new Uint32Array(kept.reduce((n, k) => n + k.length, 0));
        kept.reduce((n, k) => (left.set(k, n), n + k.length), 0);
        // in place: the shadow copies share this geometry
        if (left.length < o.geometry.index!.count) o.geometry.setIndex(new THREE.BufferAttribute(left, 1));
      }
    }
  }

  /** The far level everywhere for a moment (the picture in a mirror), and back. */
  simple(on: boolean): void {
    for (const c of this.chunks) {
      if (c.near.children.length && on === c.near.visible) c.swapped = on;
      if (!c.swapped) continue;
      c.near.visible = !on;
      c.far.visible = on;
      if (!on) c.swapped = false;
    }
  }

  /**
   * Takes the plain roofs on posts on these outlines out, and nothing else: a house may stand against them. The generator
   * (tools/bake/facade_gen.py, build_canopy) makes such a roof from its top, the same points 20 cm lower, and posts.
   * `others` = outlines of the roofs that stay; their posts stay too.
   */
  async cutCanopies(rings: readonly number[][], others: readonly number[][], inside: (x: number, z: number, ring: readonly number[]) => boolean, tile?: string, breathe: Rest = pause): Promise<void> {
    /** Metres from an outline, 0 inside. */
    const away = (x: number, z: number, ring: readonly number[]): number => {
      if (inside(x, z, ring)) return 0;
      let least = Infinity;
      for (let i = 0, n = ring.length; i < n; i += 2) {
        const [ax, az, dx, dz] = [ring[i]!, ring[i + 1]!, ring[(i + 2) % n]! - ring[i]!, ring[(i + 3) % n]! - ring[i + 1]!];
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
        least = Math.min(least, Math.hypot(x - ax - dx * t, z - az - dz * t));
      }
      return least;
    };
    const within = (x: number, z: number, ring: readonly number[]): boolean => away(x, z, ring) < 0.12;
    const v = new THREE.Vector3();
    const m = new THREE.Matrix4();
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (const c of this.chunks) {
      if (tile !== undefined && !c.id.startsWith(`${tile}/`)) continue;
      const here = rings.filter((r) => r[0]! > c.box.min.x - 15 && r[0]! < c.box.max.x + 15 && r[1]! > c.box.min.z - 15 && r[1]! < c.box.max.z + 15);
      if (!here.length) continue;
      const read = async (o: THREE.Mesh): Promise<Float32Array> => {
        const P = o.geometry.getAttribute('position');
        const world = new Float32Array(P.count * 3);
        for (let i = 0; i < P.count; i++) {
          v.fromBufferAttribute(P, i).applyMatrix4(o.matrix).toArray(world, i * 3);
          if (i % 4096 === 4095) await breathe();
        }
        return world;
      };
      const meshes = ([...c.near.children, ...c.far.children] as THREE.Mesh[]).filter((o) => !(o as THREE.InstancedMesh).isInstancedMesh);
      /** Heights of the roofs' corners by place, 5 cm wide. */
      const tops = new Map<string, number[]>();
      const key = (x: number, z: number): string => `${Math.round(x * 20)}_${Math.round(z * 20)}`;
      const worlds = new Map<THREE.Mesh, Float32Array>();
      for (const o of meshes) if (/_(bitumen|trim|far)$/.test(o.name)) worlds.set(o, await read(o));
      const wholly = (p: Float32Array, t: readonly number[]): boolean => here.some((r) => t.every((i) => within(p[i * 3]!, p[i * 3 + 2]!, r)));
      for (const [o, p] of worlds) {
        if (!o.name.endsWith('_bitumen')) continue;
        const all = o.geometry.index!.array;
        for (let i = 0; i < all.length; i += 3) {
          const t = [all[i]!, all[i + 1]!, all[i + 2]!];
          if (wholly(p, t)) for (const k of t) tops.set(key(p[k * 3]!, p[k * 3 + 2]!), [...(tops.get(key(p[k * 3]!, p[k * 3 + 2]!)) ?? []), p[k * 3 + 1]!]);
        }
        await breathe();
      }
      const ofRoof = (x: number, y: number, z: number): boolean => {
        for (const i of [0, -1, 1]) for (const j of [0, -1, 1]) for (const top of tops.get(`${Math.round(x * 20) + i}_${Math.round(z * 20) + j}`) ?? []) if (Math.abs(y - top) < 0.04 || Math.abs(y - top + 0.2) < 0.04) return true;
        return false;
      };
      for (const [o, p] of worlds) {
        const all = o.geometry.index!.array;
        const left: number[] = [];
        for (let i = 0; i < all.length; i += 3) {
          const t = [all[i]!, all[i + 1]!, all[i + 2]!];
          if (!(t.every((k) => ofRoof(p[k * 3]!, p[k * 3 + 1]!, p[k * 3 + 2]!)) && wholly(p, t))) left.push(...t);
          if (i % 6000 === 5997) await breathe();
        }
        // in place: the shadow copies share this geometry
        if (left.length < all.length) o.geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(left), 1));
      }
      for (const o of c.near.children as THREE.InstancedMesh[]) {
        if (!o.isInstancedMesh || o.name !== 'post') continue;
        for (let i = 0; i < o.count; i++) {
          o.getMatrixAt(i, m);
          // posts stand at the corners of the rectangle round each piece of roof, which may lie well outside a slanting
          // outline: each belongs to the nearest roof
          const [x, z] = [m.elements[12]!, m.elements[14]!];
          const mine = Math.min(...here.map((r) => away(x, z, r)));
          if (mine < 2.5 && others.every((r) => away(x, z, r) > mine)) o.setMatrixAt(i, zero);
        }
        o.instanceMatrix.needsUpdate = true;
      }
    }
  }

  /** Near level inside `near` metres, far level outside. */
  update(eye: THREE.Vector3, near = 220): void {
    setEvening(this.night.value);
    for (const c of this.chunks) {
      c.near.visible = c.near.children.length > 0 && c.box.distanceToPoint(eye) < near; // a light tile has the simple ones only
      c.far.visible = !c.near.visible;
      if (c.parts) c.parts.visible = c.box.distanceToPoint(eye) < LAST;
    }
  }
}
