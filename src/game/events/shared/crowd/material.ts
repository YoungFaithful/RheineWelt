// The one shader of the crowd in costume: bodies and what they wear. It poses each person from the table of moments
// (moves.ts) and dyes the clothes of the pack's figures in patterns; the folds stay, because the picture's own light
// and dark is kept. The shadows get the same poses.
import * as THREE from 'three';
import { WIDE } from './moves';
import { ACROSS } from './people';

/** Shared by all: seconds since the crowd came. */
export const clock = { value: 0 };

const POSE = `
attribute vec4 aJoint; attribute float aWho; uniform sampler2D uMoves; uniform highp sampler2D uPeople; uniform float uClock;
// the person: place and heading, size and movement, colours (people.ts)
vec4 person(int k) { int i = int(aWho + .5); return texelFetch(uPeople, ivec2((i % ${ACROSS}) * 4 + k, i / ${ACROSS}), 0); }
// whoever stands where the player walks makes room for him (uAside: place, reach)
uniform vec4 uAside;
vec3 spotOf(vec3 p) {
  vec2 d = p.xz - uAside.xz;
  float l = length(d);
  if (l >= uAside.w || abs(p.y - uAside.y) > .8) return p;
  p.xz = uAside.xz + (l > .02 ? d / l : vec2(1., 0.)) * mix(uAside.w * .85, uAside.w, l / uAside.w);
  return p;
}
mat3 turned(float h) { float c = cos(h), s = sin(h); return mat3(c, 0., -s, 0., 1., 0., s, 0., c); }
mat4 placeAt(int joint, int row) {
  vec4 a = texelFetch(uMoves, ivec2(joint * 3, row), 0), b = texelFetch(uMoves, ivec2(joint * 3 + 1, row), 0), c = texelFetch(uMoves, ivec2(joint * 3 + 2, row), 0);
  return mat4(a.x, b.x, c.x, 0., a.y, b.y, c.y, 0., a.z, b.z, c.z, 0., a.w, b.w, c.w, 1.);
}
mat4 poseNow() {
  vec4 how = person(1);
  vec4 aMove = vec4(how.y, how.z, how.w, person(2).x);
  float at = mod(aMove.z + uClock * aMove.w, aMove.y);
  int row = int(aMove.x), n = int(aMove.y), i = int(at);
  int one = row + i % n, two = row + (i + 1) % n;
  float f = fract(at);
  mat4 m = placeAt(int(aJoint.x + .5), one) * (1. - f) + placeAt(int(aJoint.x + .5), two) * f;
  if (aJoint.z < .98) {
    mat4 o = placeAt(int(aJoint.y + .5), one) * (1. - f) + placeAt(int(aJoint.y + .5), two) * f;
    m = m * aJoint.z + o * (1. - aJoint.z);
  }
  return m;
}`;

/** Numbers of the patterns of top and trousers. */
export const PATTERN = { own: 0, plain: 1, stripes: 2, dots: 3, diamonds: 4, patches: 5, pinstripes: 6, tiger: 7, checks: 8, uniform: 9, halves: 10, belly: 11, bones: 12 } as const;
export type PatternName = keyof typeof PATTERN;

const PAINT = `
flat varying vec4 vTopA; flat varying vec3 vTopB; flat varying vec4 vLegsA; flat varying vec3 vLegsB; varying float vPart; varying vec3 vRest; varying vec3 vWear; uniform float uGlow;
float cloth(int kind, vec3 p, float arm) {
  float side = arm > .5 ? abs(p.x) : p.y;
  float round_ = atan(p.x, -p.z);
  if (kind == 2) return step(.5, fract(side / .11));
  if (kind == 3) { vec2 q = vec2(arm > .5 ? abs(p.x) : p.x, p.y + (arm > .5 ? p.z : 0.)) / .115; q.x += .5 * step(1., mod(q.y, 2.)); return 1. - smoothstep(.27, .3, length(fract(q) - .5)); }
  if (kind == 4) { vec2 q = vec2(arm > .5 ? p.z : p.x, side * .62) / .085; return mod(floor(q.x + q.y) + floor(q.x - q.y), 2.); }
  if (kind == 5) { vec3 q = p * 9.; return step(.32, sin(q.x + 1.3 * sin(q.y * .8)) * cos(q.y * .9 + sin(q.z)) + .35 * sin(q.z * 1.7 + q.x)); }
  if (kind == 6) return step(.5, fract((arm > .5 ? p.z : p.x) / .05));
  if (kind == 7) return step(.62, fract(side / .085 + .35 * sin(p.x * 22. + p.z * 9.)));
  if (kind == 8) { vec2 q = vec2(arm > .5 ? abs(p.x) : p.x, p.y) / .07; return .5 * (step(.5, fract(q.x)) + step(.5, fract(q.y))); }
  if (kind == 9) {
    if (arm > .5) return step(.47, abs(p.x)) ; // cuffs
    float belts = min(abs(p.x - (p.y - 1.17) * .62), abs(p.x + (p.y - 1.17) * .62));
    return max(1. - step(.026, belts), step(p.z, 0.) * (1. - step(.012, abs(abs(p.x) - .05))) * step(.4, fract(p.y / .055)));
  }
  if (kind == 10) return step(0., p.x);
  if (kind == 11) return step(p.z, -.02) * (1. - smoothstep(.13, .135, length(vec2(p.x, (p.y - 1.1) * .62)))) * (1. - arm);
  if (kind == 12) return arm > .5 ? 1. - step(.016, abs(p.y - 1.42 + (abs(p.x) - .2) * .97)) : max(1. - step(.02, abs(p.x)), step(p.z, 0.) * step(1.1, p.y) * step(abs(p.x), .13) * step(.55, fract(p.y / .062 - abs(p.x) * 2.)));
  return 0.;
}`;

const DYE = `
{
  if (vPart > 8.5) diffuseColor.rgb = vWear;
  else {
    #ifdef USE_MAP
    bool legs = vPart > 1.5;
    vec4 one = legs ? vLegsA : vTopA;
    int kind = int(one.w * 255. + .5);
    vec3 c = diffuseColor.rgb;
    float dyed = vPart > .5 && vPart < 2.5 && kind > 0 ? 1. : 0.;
    if (vPart < .9) {
      // the open collar: skin stays skin
      float s = (c.r - c.b) / max(c.r, 1e-3), g = (c.g - c.b) / max(c.r - c.b, 1e-3);
      dyed *= 1. - smoothstep(.25, .4, s) * (1. - smoothstep(.9, .97, s)) * smoothstep(.1, .22, g) * (1. - smoothstep(.62, .8, g)) * smoothstep(.12, .2, c.r);
    }
    if (dyed > 0.) {
      vec3 w = vec3(.2126, .7152, .0722);
      float fold = clamp((dot(c, w) + .015) / (dot(textureLod(map, vMapUv, 4.5).rgb, w) + .015), .45, 1.5);
      float arm = step(.215, abs(vRest.x)) * step(vPart, 1.5);
      vec3 paint = mix(one.rgb, legs ? vLegsB : vTopB, cloth(kind, vRest, arm));
      diffuseColor.rgb = mix(c, paint * fold, dyed);
    }
    #endif
  }
}`;

/** Which colour of the person a piece of clothing has: `aJoint.w` from here on. */
export const WEAR = { fixed: 9, topA: 10, topB: 11, legsA: 12, legsB: 13, glow: 14 } as const;

export class CrowdMaterials {
  private blank: THREE.DataTexture;
  private made = new Map<THREE.Texture | null, THREE.MeshStandardMaterial>();
  /** How strongly pieces with the paint `glow …` shine: 0 by day. */
  readonly glow = { value: 0 };
  /** Place and reach of whoever people step aside for; reach 0 = nobody. */
  readonly aside = { value: new THREE.Vector4() };
  readonly depth: THREE.MeshDepthMaterial;
  private uniforms: { uMoves: THREE.IUniform; uPeople: THREE.IUniform; uClock: THREE.IUniform; uGlow: THREE.IUniform; uAside: THREE.IUniform };

  constructor(table: THREE.DataTexture, people: THREE.DataTexture) {
    if ((table.image as { width: number }).width !== WIDE) throw new Error('crowd: another table');
    this.uniforms = { uMoves: { value: table }, uPeople: { value: people }, uClock: clock, uGlow: this.glow, uAside: this.aside };
    this.blank = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    this.blank.needsUpdate = true;
    this.depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    this.depth.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.uniforms);
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${POSE}`).replace('#include <begin_vertex>', 'vec4 where_ = person(0);\nvec3 transformed = turned(where_.w) * ((poseNow() * vec4(position, 1.)).xyz * person(1).x) + spotOf(where_.xyz);');
    };
    this.depth.customProgramCacheKey = () => 'costume-crowd-depth';
  }

  /** For a body with this picture; null = for hats, capes and the like. */
  of(map: THREE.Texture | null): THREE.MeshStandardMaterial {
    let m = this.made.get(map);
    if (m) return m;
    m = new THREE.MeshStandardMaterial({ map: map ?? this.blank, roughness: 0.85, side: THREE.DoubleSide });
    m.name = 'costume crowd';
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.uniforms);
      s.vertexShader = s.vertexShader
        .replace('#include <common>', `#include <common>\n${POSE}
attribute vec3 aWear;
flat varying vec4 vTopA; flat varying vec3 vTopB; flat varying vec4 vLegsA; flat varying vec3 vLegsB; varying float vPart; varying vec3 vRest; varying vec3 vWear;
vec3 lin(float c) { return pow(vec3(floor(c / 65536.), mod(floor(c / 256.), 256.), mod(c, 256.)) / 255., vec3(2.2)); }`)
        .replace('#include <beginnormal_vertex>', `mat4 pose = poseNow();
vec4 where_ = person(0), one_ = person(2), two_ = person(3);
vec3 objectNormal = turned(where_.w) * (mat3(pose) * normal);
vPart = aJoint.w; vRest = position;
vTopA = vec4(lin(one_.y), one_.z / 255.); vTopB = lin(one_.w);
vLegsA = vec4(lin(two_.x), two_.y / 255.); vLegsB = lin(two_.z);
vWear = aJoint.w < 9.5 || aJoint.w > 13.5 ? aWear : (aJoint.w < 10.5 ? lin(one_.y) : aJoint.w < 11.5 ? lin(one_.w) : aJoint.w < 12.5 ? lin(two_.x) : lin(two_.z)) * aWear;`)
        .replace('#include <begin_vertex>', 'vec3 transformed = turned(where_.w) * ((pose * vec4(position, 1.)).xyz * person(1).x) + spotOf(where_.xyz);');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${PAINT}`).replace('#include <map_fragment>', `#include <map_fragment>\n${DYE}`)
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\nif (vPart > 13.5) totalEmissiveRadiance += vWear * uGlow;');
    };
    m.customProgramCacheKey = () => 'costume-crowd';
    this.made.set(map, m);
    return m;
  }
}
