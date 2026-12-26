// The one shader of the people at the markets: bodies, and what they wear and hold. It poses each person from the table of
// moments (moves.ts), dyes jacket and trousers, and lets the stall they stand at shine on them: there is no lamp for that
// (only look.ts makes lamps), so the warm side of a person is worked out here from the direction of the counter.
import * as THREE from 'three';

/** Seconds since the crowd came; how dark it is comes from the world. */
export const clock = { value: 0 };

const POSE = `
attribute vec4 aJoint; attribute vec4 aMove; uniform sampler2D uMoves; uniform float uClock;
mat4 placeAt(int joint, int row) {
  vec4 a = texelFetch(uMoves, ivec2(joint * 3, row), 0), b = texelFetch(uMoves, ivec2(joint * 3 + 1, row), 0), c = texelFetch(uMoves, ivec2(joint * 3 + 2, row), 0);
  return mat4(a.x, b.x, c.x, 0., a.y, b.y, c.y, 0., a.z, b.z, c.z, 0., a.w, b.w, c.w, 1.);
}
mat4 poseNow() {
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

/** `aJoint.w` of what is worn: its own colour, or the person's jacket or scarf colour times it. */
export const WEAR = { own: 9, top: 10, scarf: 11 } as const;

export class PeopleMaterials {
  private blank = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  private made = new Map<THREE.Texture | null, THREE.MeshStandardMaterial>();
  readonly depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  private uniforms: Record<string, THREE.IUniform>;

  constructor(table: THREE.DataTexture, night: { value: number }) {
    this.uniforms = { uMoves: { value: table }, uClock: clock, uNight: night };
    this.blank.needsUpdate = true;
    this.depth.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.uniforms);
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${POSE}`).replace('#include <begin_vertex>', 'vec3 transformed = (poseNow() * vec4(position, 1.)).xyz;');
    };
    this.depth.name = 'market people shadow';
    this.depth.customProgramCacheKey = () => 'market-people-depth';
  }

  /** For a body with this picture; null = for hats, scarves, mugs. */
  of(map: THREE.Texture | null): THREE.MeshStandardMaterial {
    let m = this.made.get(map);
    if (m) return m;
    m = new THREE.MeshStandardMaterial({ map: map ?? this.blank, roughness: 0.9, side: THREE.DoubleSide });
    m.name = 'market people';
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.uniforms);
      s.vertexShader = s.vertexShader
        .replace('#include <common>', `#include <common>\n${POSE}
attribute vec3 aWear; attribute vec4 aTop; attribute vec4 aLegs; attribute vec4 aScarf; attribute vec4 aWarm;
flat varying float vOver; flat varying vec4 vTop; flat varying vec4 vLegs; varying vec4 vPart; varying vec3 vWear; varying float vWarm;
vec3 lin(vec3 c) { return pow(c, vec3(2.2)); }`)
        .replace('#include <beginnormal_vertex>', `mat4 pose = poseNow();
vec3 objectNormal = mat3(pose) * normal;
// metres above the waist, metres inside the cloth, the open collar, something worn
vPart = aJoint.w > 8.5 ? vec4(0., 0., 0., 1.) : aJoint.w < .5 ? vec4(.1, -.1, 0., 0.) : vec4(aWear.xy, aJoint.w == 3., 0.);
vOver = step(1.5, floor(aScarf.w * 3. + .5));
vTop = vec4(lin(aTop.rgb), aTop.w); vLegs = vec4(lin(aLegs.rgb), aLegs.w);
vWear = aWear * (aJoint.w < 9.5 ? vec3(1.) : aJoint.w < 10.5 ? lin(aTop.rgb) : lin(aScarf.rgb));
// the light of the stall comes from the side it stands on, some of it from all round
vWarm = aWarm.w * (.1 + .9 * max(0., dot(normalize(mat3(instanceMatrix) * objectNormal), normalize(aWarm.xyz))));`)
        .replace('#include <begin_vertex>', `vec3 own = position;
float under = floor(aScarf.w * 3. + .5); // 1 = a cap presses the hair in, 2 = a long coat what is under it
if (aJoint.w < .5) own += aWear * mod(under, 2.);
else if (aJoint.w < 1.5 && under > 1.5) own.xz *= 1. - .2 * smoothstep(.16, .06, aWear.x) * smoothstep(-.5, -.3, aWear.x);
vec3 transformed = (pose * vec4(own, 1.)).xyz;
// a stride does not come through the coat: as high as its hem the legs stay inside
if (under > 1.5 && aJoint.w > .5 && aJoint.w < 1.5 && aWear.x < -.02) { float room = mix(.6, .13, smoothstep(.26, .46, transformed.y)); transformed.z = clamp(transformed.z, -room, room); }
vWarm *= .3 + .7 * smoothstep(.1, 1.1, transformed.y); // the counter keeps the light from the feet`);
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nflat varying float vOver; flat varying vec4 vTop; flat varying vec4 vLegs; varying vec4 vPart; varying vec3 vWear; varying float vWarm; uniform float uNight;')
        .replace('#include <map_fragment>', `#include <map_fragment>
#ifdef USE_MAP
if (vPart.w > .5) diffuseColor.rgb = vWear;
else if (vPart.y > -.01) {
  vec3 c = diffuseColor.rgb, w = vec3(.2126, .7152, .0722);
  float edge = smoothstep(-.004, .004, vPart.y), low = 1. - smoothstep(-.004, .004, vPart.x);
  vec4 dye = mix(vTop, vLegs, low);
  float dyed = dye.w * edge;
  if (vPart.z > .3) {
    // in the open collar skin stays skin
    float s = (c.r - c.b) / max(c.r, 1e-3), g = (c.g - c.b) / max(c.r - c.b, 1e-3);
    dyed *= 1. - smoothstep(.25, .4, s) * (1. - smoothstep(.9, .97, s)) * smoothstep(.1, .22, g) * (1. - smoothstep(.62, .8, g)) * smoothstep(.12, .2, c.r);
  }
  // the folds stay: the picture's own light and dark is kept
  float fold = clamp((dot(c, w) + .015) / (dot(textureLod(map, vMapUv, 4.5).rgb, w) + .015), .45, 1.5);
  // under a coat or a parka no pattern of a jumper shows: plain cloth
  if (vOver > .5 && low < .5) { fold = mix(1., fold, .12); dyed = max(dyed, edge * step(vPart.z, .3)); }
  diffuseColor.rgb = mix(c, dye.rgb * fold, dyed);
}
else if (vPart.x < -.3) diffuseColor.rgb = vec3(.03, .022, .017) * (.6 + 1.6 * dot(diffuseColor.rgb, vec3(.2126, .7152, .0722))); // below the trousers: dark winter boots
else if (vPart.x > .09 && vPart.x < .11) diffuseColor.rgb = max(diffuseColor.rgb, textureLod(map, vMapUv, 4.).rgb * .14); // softer eyes: no black rims, but the eyes stay
#endif`)
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vec3(1., .64, .36) * 1.4 * vWarm * (.04 + .96 * uNight);');
    };
    m.customProgramCacheKey = () => 'market-people';
    this.made.set(map, m);
    return m;
  }
}
