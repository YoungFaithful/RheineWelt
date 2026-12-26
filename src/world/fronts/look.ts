// The pictures of the front layers and how the house materials (../houses.ts) draw them. No material of its own: the wall
// material and the kit material get a branch each, so the number of shader programs stays what it was.
import * as THREE from 'three';
import { dataUrl } from '../../core/base';

interface Layer {
  name: string;
  kind: 'wall' | 'band' | 'over' | 'window' | 'door' | 'cut';
  metres?: number;
  mean?: number[];
  aspect?: number;
  /** the opening a cut goes round: x0, y0, x1, y1 as shares of the picture, y down */
  hole?: [number, number, number, number];
}
/** Room in the shader for so many layers. */
const MOST = 64;
export const layers = new Map<string, Layer & { index: number }>();
const uniforms = {
  uFronts: { value: null as THREE.DataArrayTexture | null },
  /** mean colour (linear) and metres across; negative metres: joints stand out light and lie deep */
  uFrontInfo: { value: Array.from({ length: MOST }, () => new THREE.Vector4(1, 1, 1, 1)) },
};
/** Marks a corner of a wall that has layers: other meshes lack the attribute and read whatever is left there. */
export const DRESSED = 7;

let loading: Promise<void> | null = null;
export const loadFronts = (): Promise<void> => (loading ??= load());

async function load(): Promise<void> {
  const base = dataUrl('/textures/fronts');
  const [info, blob] = await Promise.all([
    fetch(`${base}/fronts.json`).then((r) => r.json() as Promise<{ size: number; layers: Layer[] }>),
    fetch(`${base}/fronts.webp`).then((r) => r.blob()),
  ]);
  const { size: n } = info;
  const bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const ctx = new OffscreenCanvas(n, n).getContext('2d', { willReadFrequently: true })!;
  const data = new Uint8Array(n * n * 4 * info.layers.length);
  info.layers.forEach((l, i) => {
    ctx.clearRect(0, 0, n, n);
    ctx.drawImage(bmp, (i % 2) * n, Math.floor(i / 2) * n, n, n, 0, 0, n, n);
    data.set(ctx.getImageData(0, 0, n, n).data, i * n * n * 4);
    layers.set(l.name, { ...l, index: i });
    const [r, g, b] = l.mean ?? [1, 1, 1];
    uniforms.uFrontInfo.value[i]!.set(r!, g!, b!, (l.metres ?? 1) * (['brick', 'clinker_dark'].includes(l.name) ? -1 : 1));
  });
  bmp.close();
  const t = new THREE.DataArrayTexture(data, n, n, info.layers.length);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.MirroredRepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  t.onUpdate = () => ((t.image as { data: unknown }).data = null);
  uniforms.uFronts.value = t;
}

type Shader = Parameters<THREE.Material['onBeforeCompile']>[0];
const on = (s: string, at: string, more: string): string => s.replace(`#include <${at}>`, `#include <${at}>\n${more}`);

/** Walls: ground floor, socle, cornice and dirt over the wall layer, by metres above the ground and below the eaves. */
export function wallLayers(s: Shader, uvUnit: number): void {
  Object.assign(s.uniforms, uniforms);
  s.vertexShader = on(on(s.vertexShader, 'common', 'attribute vec4 aFront; attribute vec4 aFrontTo; flat varying vec4 vFront; flat varying vec4 vFrontTo; varying float vAlong;'),
    'begin_vertex', `vFront = aFront; vFrontTo = aFrontTo; vAlong = uv.x / ${uvUnit}.0;`);
  s.fragmentShader = on(s.fragmentShader, 'common', /* glsl */ `
    uniform highp sampler2DArray uFronts; uniform vec4 uFrontInfo[${MOST}];
    flat varying vec4 vFront; flat varying vec4 vFrontTo; varying float vAlong;
    // wall, ground floor (-1 = none), socle and dirt layers' own size come with the layer
    float frontHeight; vec2 frontSlope; float frontGloss;
    vec3 frontTile(float layer, vec2 at, vec2 dx, vec2 dy) {
      float m = uFrontInfo[int(layer)].w;
      vec2 q = vec2(at.x, -at.y) / abs(m); dx = vec2(dx.x, -dx.y) / abs(m); dy = vec2(dy.x, -dy.y) / abs(m);
      vec3 c = textureGrad(uFronts, vec3(q, layer), dx, dy).rgb;
      vec3 l = vec3(.3, .5, .2);
      float h = dot(c, l);
      frontSlope = (vec2(dot(textureGrad(uFronts, vec3(q + dx, layer), dx, dy).rgb, l), dot(textureGrad(uFronts, vec3(q + dy, layer), dx, dy).rgb, l)) - h) * sign(m);
      return c * 4.;
    }
    vec3 frontBand(float layer, float along, float up, float dx, float dy, float sx, float sy) {
      float m = abs(uFrontInfo[int(layer)].w);
      return textureGrad(uFronts, vec3(along / m, 1. - clamp(up, .006, .994), layer), vec2(dx / m, -sx), vec2(dy / m, -sy)).rgb;
    }`);
  s.fragmentShader = on(s.fragmentShader, 'color_fragment', /* glsl */ `
    bool fronted = abs(vFront.w - ${DRESSED}.) < .01;
    if (fronted) {
      vec2 at = vec2(vAlong + vFrontTo.w * 17., vUp), dx = dFdx(at), dy = dFdy(at);
      float slowF = bn(vec2(vW.x + vW.z, vW.y * .5) * .35 + vFrontTo.w * 50.), fineF = bn(vec2((vW.x + vW.z) * 1.9, vW.y * .7));
      vec3 c = frontTile(vFront.x, at, dx, dy) * vColor.rgb;
      frontGloss = step(vFront.x, 5.5);
      if (vFront.y > -.5) { // the ground floor, and a stone course on top of it
        float d = at.y - vFrontTo.y;
        if (d < 0.) { c = frontTile(vFront.y, at, dx, dy) * uFrontInfo[int(vFront.y)].rgb; frontGloss = step(vFront.y, 5.5); }
        else if (d < .14) { c = vec3(.56, .54, .49) * (.9 + .1 * smoothstep(.14, .11, d)); frontSlope = vec2(0.); frontGloss = 0.; }
        c *= 1. - .35 * smoothstep(-.16, 0., d) * step(d, 0.);
      }
      c *= .90 + .16 * slowF + .05 * fineF;
      float under = vColor.a * 20.;
      float high = .46;
      if (vFrontTo.z > .999 && under < high + .12) {
        if (under < high) { c = frontBand(${'${CORNICE}'}., at.x, 1. - under / high, dx.x, dy.x, dFdx(under) / -high, dFdy(under) / -high); frontSlope = vec2(0.); frontGloss = 0.; }
        else c *= .62 + .38 * smoothstep(high, high + .12, under);
      }
      float dirt = fract(vFrontTo.z);
      float so = clamp(under / 1.5, .0, 1.);
      c *= mix(vec3(1.), textureGrad(uFronts, vec3(at.x / 3., clamp(so, .006, .994), ${'${SOOT}'}.), vec2(dx.x / 3., 0.), vec2(dy.x / 3., 0.)).rgb, dirt * .8 * step(under, 1.5));
      if (at.y < vFrontTo.x) {
        c = frontBand(vFront.z, at.x, at.y / vFrontTo.x, dx.x, dy.x, dx.y / vFrontTo.x, dy.y / vFrontTo.x) * (.9 + .2 * fineF);
        frontSlope = vec2(0.); frontGloss = .4;
        c *= mix(1., 1.35, smoothstep(vFrontTo.x - .035, vFrontTo.x - .02, at.y));
      } else c *= 1. - .3 * smoothstep(.05, 0., at.y - vFrontTo.x);
      float foot = clamp((at.y + (slowF - .5) * .25) / .95, 0., 1.);
      c *= mix(vec3(1.), textureGrad(uFronts, vec3(at.x / 2.6, 1. - clamp(foot, .05, .994), ${'${SPLASH}'}.), vec2(dx.x / 2.6, 0.), vec2(dy.x / 2.6, 0.)).rgb, dirt * .75 * smoothstep(1., .7, foot));
      diffuseColor.rgb = clamp(c, .015, .85);
    }`)
    .replaceAll('${CORNICE}', String(layers.get('cornice')!.index)).replaceAll('${SOOT}', String(layers.get('soot')!.index)).replaceAll('${SPLASH}', String(layers.get('splash')!.index));
  s.fragmentShader = on(s.fragmentShader, 'roughnessmap_fragment', 'if (fronted) roughnessFactor = mix(.95, .72, frontGloss);');
  s.fragmentShader = on(s.fragmentShader, 'normal_fragment_maps', /* glsl */ `
    if (fronted) { // relief from the picture itself: joints lie deeper than stones
      vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition), n0 = nonPerturbedNormal;
      vec3 r1 = cross(py, n0), r2 = cross(n0, px); float det = dot(px, r1) * faceDirection;
      vec3 grad = sign(det) * (frontSlope.x * r1 + frontSlope.y * r2) * .035;
      normal = normalize(abs(det) * n0 - grad);
    }`);
}

/** How a picture of the kit is meant: iTint2.w. */
export const MODE = { pane: 0, paneTurned: 1, cut: 2, leftHalf: 3, rightHalf: 4 } as const;
/** iTint2.w of a kit window or door whose frame and glass a picture replaces: only the reveal (and the sill) stay. */
export const EMPTY = { window: 9, door: 10 };
const PICTURE = 7;

/** Kit: hides what a picture replaces, and draws the pictures (kind 7): iSize.w = layer. */
export function kitPictures(s: Shader): void {
  Object.assign(s.uniforms, uniforms);
  s.vertexShader = on(s.vertexShader, 'begin_vertex', `
    if (iTint2.w > 8.5 && iTint2.w < 10.5 && _kind < 6.5 && abs(_kind - 1.) > .5 && (iTint2.w > 9.5 || _kind > .5)) transformed = vec3(0.);`);
  s.fragmentShader = on(s.fragmentShader, 'common', 'uniform highp sampler2DArray uFronts;')
    .replace('bool glass = vKind > 2.5 && vKind < 3.5;', `bool glass = vKind > 2.5 && vKind < 3.5;
      float paneF = 0.;
      if (vKind > 6.5) {
        vec2 q = vec2(vL.x / vWH.x + .5, 1. - vL.y / vWH.y);
        if (vPF.y > .5 && vPF.y < 1.5) q.x = 1. - q.x;
        if (vPF.y > 2.5) q.x = q.x * .5 + (vPF.y > 3.5 ? .5 : 0.);
        vec4 pic = texture(uFronts, vec3(clamp(q, .002, .998), vPF.x));
        diffuseColor.rgb = pic.rgb * vT;
        if (vPF.y > 1.5) { if (pic.a < .6) discard; }
        else {
          paneF = 1. - smoothstep(.72, .92, pic.a);
          float clearF = 1. - smoothstep(.24, .56, pic.a), lit;
          if (paneF > 0.) {
            vec3 r = room(vec3(vL.xy, 0.), normalize(vL - vCamL), vSeed + .003, vWH, lit);
            float tone = fract(vSeed * 57.7), power = .5 + fract(vSeed * 83.1);
            vec3 lamp = mix(vec3(5.5, 3.1, 1.3), vec3(4.6, 3.6, 2.3), tone);
            vec3 seen = mix(pic.rgb * .75, r, clearF);
            diffuseColor.rgb = mix(diffuseColor.rgb, seen, paneF);
            kitGlow = paneF * lit * power * lampNow(uNight, fract(vSeed * 71.3)) * lamp * mix(pic.rgb * .22, r, clearF);
          }
          // the lintel and the reveal shade the top and the sides
          vec2 e = vec2(min(q.x, 1. - q.x) * vWH.x, q.y * vWH.y);
          diffuseColor.rgb *= (.62 + .38 * smoothstep(0., .16, e.y)) * (.84 + .16 * smoothstep(0., .07, e.x));
        }
      } else`)
    .replace('#include <roughnessmap_fragment>\nif (glass) roughnessFactor = .04;', '#include <roughnessmap_fragment>\nif (glass) roughnessFactor = .04; roughnessFactor = mix(roughnessFactor, .05, paneF);')
    .replace('if (glass) { material.specularColor', 'if (glass || paneF > .5) { material.specularColor');
}

/** One upright picture: origin in the middle of its lower edge. */
export function pictureGeometry(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const four = (v: number[]): number[] => [...v, ...v, ...v, ...v];
  g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(12), 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(four([0, 0, 1]), 3));
  g.setAttribute('aOwn', new THREE.Float32BufferAttribute(four([1, 1, 1]), 3));
  g.setAttribute('_kind', new THREE.Float32BufferAttribute(four([PICTURE]), 1));
  g.setAttribute('_anchor', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0, 0.5, 0, 0, 0, 0.5, 1, 0, 0, -0.5, 1, 0, 0], 4));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}
