// What the house materials (../houses.ts) draw in addition when the fronts have depth. No material of its own and no
// picture: the wall material and the kit material get a branch each, so the number of shader programs stays what it was.
import type * as THREE from 'three';

type Shader = Parameters<THREE.Material['onBeforeCompile']>[0];
const on = (s: string, at: string, more: string): string => s.replace(`#include <${at}>`, `#include <${at}>\n${more}`);

/** Bricks, tiles and grain by maths. What is finer than a pixel turns into its average instead of shimmering. */
const MATTER = /* glsl */ `
float seen(float size, float fw) { return clamp(1.6 - fw * 2.4 / size, 0., 1.); }
/** 1 on a stone, 0 in the joint; fall = how the surface drops towards the joint. */
float stone(vec2 at, vec2 size, float shift, float joint, vec2 fw, out vec2 id, out vec2 fall) {
  vec2 q = at / size; id.y = floor(q.y); q.x += shift * mod(id.y, 2.); id.x = floor(q.x);
  vec2 f = (fract(q) - .5) * size, edge = size * .5 - abs(f);
  vec2 k = smoothstep(vec2(joint * .5) - fw * .5, vec2(joint * .5) + fw * .5 + .001, edge);
  fall = sign(f) * (1. - smoothstep(vec2(joint * .5), vec2(joint * 1.6), edge));
  return k.x * k.y;
}
vec2 grainFall(vec2 p) { float a = bn(p); return vec2(a - bn(p + vec2(.35, 0.)), a - bn(p + vec2(0., .35))); }`;

/** The slope of what the maths draws takes the place of the picture's relief. */
const RELIEF = '#include <normal_fragment_maps>\n#ifdef USE_NORMALMAP_TANGENTSPACE\n if (uMatter >= 0) normal = normalize( tbn * vec3( matterFall, 1. ) );\n#endif';
const BRICK = `vec2 id, fall; float in1 = stone(at, vec2(.25, .0813), .5, .011, fw2, id, fall), near = seen(.06, fw), mid = seen(.22, fw);
    float one = bh(id + floor(age * 97.)), two = bh(id * 1.7 + 4.);
    vec3 b = vColor.rgb * (1. + mid * ((one - .5) * .46 - step(.93, two) * .3)); b *= mix(vec3(1.), vec3(1.08, .98, .9), (two - .5) * mid);
    b *= 1. + near * .24 * (bn(at * 70.) - .5);
    vec3 mortar = mix(vec3(.34, .32, .29), vColor.rgb, .25);
    c = mix(mix(vColor.rgb, mortar, .15), mix(mortar, b, in1), near); fall1 = (fall * .55 + grainFall(at * 60.) * .5) * near;`;
/** By number: `uMatter` picks one, so all walls share one program and all roofs another, as before. */
const MATERIAL: Record<string, string> = {
  // 24 by 7.1 cm with joints of 1 cm: courses of a real wall, every brick in a tone of its own
  brick: BRICK,
  // plaster: felted smooth, scratched or combed, by house; some of it mended
  render: `float kind = fract(age * 7.3), near = seen(.02, fw), mid = seen(.12, fw);
    c = vColor.rgb * (1. + near * .18 * (bn(at * 60.) - .5) + mid * .12 * (bn(at * 13.) - .5));
    c *= mix(1., .94 + .1 * age, smoothstep(.70, .72, bn(at * vec2(.35, .5) + age * 31.)));
    fall1 = grainFall(at * (kind < .4 ? 95. : 55.)) * near * (kind < .4 ? .3 : .8) + (kind > .75 ? grainFall(at * vec2(34., 9.)) : grainFall(at * 21.)) * mid * .3;`,
  // slabs of a storey's height with open joints
  concrete: `vec2 id, fall; float in1 = stone(at, vec2(3., 1.4), 0., .02, fw2, id, fall), near = seen(.02, fw), mid = seen(.1, fw);
    c = vColor.rgb * (.95 + .1 * bh(id + floor(age * 97.))) * (1. + near * .14 * (bn(at * 55.) - .5) + mid * .12 * (bn(at * 5.) - .5));
    c *= mix(1. - .5 * mid, 1., in1); fall1 = fall * .5 * mid + grainFall(at * 60.) * .3 * near;`,
  // pantiles: rows of 34 cm that lie over each other, waves of 21 cm
  tiles: `float near = seen(.1, fw), mid = seen(.3, fw); vec2 q = vec2(at.x / .213, at.y / .34), id = floor(q), f = fract(q);
    float wave = -cos(f.x * 6.2832);
    c = vColor.rgb * (1. + mid * .34 * (bh(id + floor(age * 97.)) - .5)) * (1. + near * .14 * wave) * mix(1., .5 + .5 * smoothstep(0., .13, f.y), mid);
    fall1 = vec2(-sin(f.x * 6.2832) * .6 * near, (1. - smoothstep(.0, .12, f.y)) * -.5 * mid);`,
  slate: `vec2 id, fall; float in1 = stone(at, vec2(.25, .2), .5, .006, fw2, id, fall), mid = seen(.16, fw);
    c = vColor.rgb * (1. + mid * .4 * (bh(id + floor(age * 97.)) - .5)) * mix(1., .6 + .4 * in1, mid);
    fall1 = fall * vec2(.3, .5) * mid;`,
};

/** Light without the sun: brighter and warmer on the sun's side, blue on the other, and warm from the ground below. */
const air = (shade: string, low: string): string => /* glsl */ `#include <aomap_fragment>
  #if NUM_DIR_LIGHTS > 0
  { vec3 nW = inverseTransformDirection(normal, viewMatrix), sW = inverseTransformDirection(directionalLights[0].direction, viewMatrix);
    float to = dot(normalize(nW.xz + 1e-4), normalize(sW.xz + 1e-4)) * (1. - abs(nW.y));
    reflectedLight.indirectDiffuse *= ${shade} * (1. + .14 * to) * mix(vec3(.96, 1., 1.07), vec3(1.05, 1., .94), .5 + .5 * to) * (1. + vec3(.10, .08, .05) * ${low}); }
  #endif`;

/** Walls and roofs: their matter; on walls also shade and soot under the eaves and damp above the ground; every house in its own measure. */
export function wallDepth(s: Shader, name: string, roof: boolean, uvUnit: number): void {
  const kinds = roof ? ['tiles', 'slate'] : ['render', 'brick', 'concrete'];
  const matter = kinds.map((k, i) => `if (uMatter == ${i}) { ${MATERIAL[k]} }`).join(' else ');
  s.uniforms.uMatter = { value: kinds.indexOf(name === 'clinker' ? 'brick' : name) }; // -1: gravel and felt keep their picture
  s.vertexShader = on(on(s.vertexShader, 'common', 'varying float vAlong;'), 'begin_vertex', `vAlong = uv.x / ${uvUnit}.;`);
  // houses.ts has put its own noise and dirt in before: this comes between the picture and that dirt
  s.fragmentShader = s.fragmentShader.replace('void main() {', `varying float vAlong; uniform int uMatter;\n${MATTER}\nvoid main() {`)
    .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
    vec2 matterFall = vec2(0.); float matterShade = 1.;
    // the colour of the house is its number: one house, one measure of age
    float age = fract(sin(dot(floor(vColor.rgb * 255. + .5), vec3(12.99, 78.23, 37.72))) * 4375.85);
    {
      vec2 at = vec2(vAlong, vUp), fall1 = vec2(0.), fw2 = fwidth(at); float fw = max(fw2.x, fw2.y); vec3 c = diffuseColor.rgb;
      ${matter}
      float broad = bn(at * vec2(.16, .3) + age * 40.), cloud = bn(at * vec2(.9, .55) + age * 90.);
      c *= (.90 + .18 * broad) * (.94 + .12 * cloud);
      ${roof ? 'c = mix(c, c * vec3(.62, .72, .5), smoothstep(.5, .85, bn(at * .7 + age * 21.)) * (.15 + .4 * age)); // moss' : `float below = vColor.a * 20.;
      // rain runs down in narrow lines from the eaves
      float line = bn(vec2(at.x * 3.1 + age * 70., vUp * .12)) * .7 + .3 * bn(vec2(at.x * 11., vUp * .3));
      c *= 1. - (.06 + .16 * age) * smoothstep(.5, .8, line) * step(below, 19.) * exp(-max(below, 0.) * .3);
      // damp and green above the ground, soot of the street below the first floor
      c = mix(c, c * vec3(.62, .65, .55), smoothstep(.8 + .5 * age, .0, vUp + (cloud - .5) * .9) * (.3 + .4 * age));
      c *= 1. - .08 * smoothstep(4.5, 1., vUp + cloud);
      matterShade = (1. - .42 * exp(-max(below, 0.) * 2.4) * step(below, 19.)) * (1. - .36 * exp(-max(vUp, 0.) * 4.5));
      c *= mix(1., matterShade, .45);`}
      diffuseColor.rgb = max(c, vec3(.004)); matterFall = fall1;
    }`)
    .replace('#include <normal_fragment_maps>', RELIEF)
    .replace('#include <aomap_fragment>', air('matterShade', roof ? '0.' : 'exp(-max(vUp, 0.) * .5)'));
}

/** What stands opposite, as a pane sees it: road, fronts with windows, trees; alpha 0 = the sky. No picture and no pass of its own. */
const OPPOSITE = /* glsl */ `
vec4 opposite(vec3 p, vec3 r, vec3 n, vec3 lit, float ground) {
  vec3 ax = vec3(n.z, 0., -n.x); float k = 21. / max(dot(r, n), .03);
  vec3 q = p + r * k; float x = dot(q, ax), y = q.y - ground, fw = clamp(max(fwidth(x), fwidth(y)), .01, 6.);
  float fine = clamp(1.4 - fw * .8, 0., 1.);
  float lot = floor(x / 13.), h = 7.5 + 4.5 * bh(vec2(lot, 3.)), f = fract(x / 13.);
  float roof = h + 2.6 * (1. - abs(f - .58) * 2.);
  vec3 wall = mix(vec3(.62, .58, .5), vec3(.40, .26, .2), step(.7, bh(vec2(lot, 8.)))) * (.75 + .4 * bh(vec2(lot, 5.)));
  vec2 w = vec2(fract(x / 2.6), fract(y / 2.9));
  float pane = smoothstep(-fw * .3, .03 + fw * .3, .24 - abs(w.x - .5)) * smoothstep(-fw * .3, .03 + fw * .3, .25 - abs(w.y - .55)) * step(y, h - .4);
  vec3 c = y > h ? vec3(.17, .09, .07) : mix(wall, vec3(.05, .06, .075), pane * fine + .24 * (1. - fine));
  if (y < 0.) c = mix(vec3(.10), vec3(.24, .23, .22), smoothstep(-6., 0., y)); // road and pavement
  float a = y < 0. ? 1. : step(.12, f) * smoothstep(fw, -fw, y - roof);
  // trees along the kerb, nearer than the houses: a trunk, and a crown one can see through
  vec3 t = p + r * k * .5; float u = dot(t, ax), ty = t.y - ground, tx = u / 9. + .3, off = (fract(tx) - .5) * 9.;
  float leafy = bn(vec2(u, ty) * 1.7) * .5 + bn(vec2(u, ty) * 5.) * .5;
  float crown = smoothstep(.45, .7, leafy + .3 - .4 * length(vec2(off / 3.6, (ty - 7.) / 3.8))) * step(2.5, ty);
  float tree = max(crown, smoothstep(.24, .14, abs(off)) * step(0., ty) * step(ty, 6.)) * step(.35, bh(vec2(floor(tx), 1.)));
  return vec4(mix(c, vec3(.075, .068, .055), tree) * lit, max(a, tree));
}`;

/** Kit: doors of steel and wood that age, lamps beside doors, and the shade inside every opening. */
export function kitDepth(s: Shader): void {
  s.vertexShader = on(on(s.vertexShader, 'common', 'flat varying vec3 vAcross; flat varying float vFoot;'), 'begin_vertex', 'vFoot = instanceMatrix[3].y; vAcross = (viewMatrix * modelMatrix * vec4(instanceMatrix[0].xyz, 0.)).xyz;');
  s.fragmentShader = s.fragmentShader.replace('vec3 shopRoom(', `flat varying vec3 vAcross; flat varying float vFoot;
${OPPOSITE}
vec3 shopRoom(`)
    .replace('if (vKind > 5.5) {', /* glsl */ `if (vKind > 6.5) {
        float own = fract(vSeed * 37.7), hi = vWH.y - vL.y;
        if (vKind > 9.5) { // bricks set on edge over an opening
          float n = vL.x / .0813, w1 = fwidth(n) * .5, near = clamp(1.6 - fwidth(vL.x) * 40., 0., 1.);
          diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(.33, .31, .28), diffuseColor.rgb * (.8 + .4 * bh(vec2(floor(n), own))), smoothstep(.44 + w1, .44 - w1, abs(fract(n) - .5))), near);
        } else if (vKind > 7.5 && vKind < 8.5) { // lamp
          diffuseColor.rgb = vec3(.8, .78, .72);
          kitGlow = vec3(1., .66, .34) * 2.6 * lampNow(uNight, .15 + .5 * own);
        } else if (vKind > 8.5) { // wood: grain along the boards, bleached and cracked where rain gets
          float grain = bn(vec2(vL.x * 70. + own * 90., vL.y * 2.2)) * .6 + bn(vec2(vL.x * 190., vL.y * 5.)) * .4;
          diffuseColor.rgb *= .84 + .3 * grain;
          diffuseColor.rgb *= mix(vec3(.62, .60, .55), vec3(1.), smoothstep(-.02, .3 + .25 * own, vL.y + (grain - .5) * .2));
        } else { // painted steel: dull patches, dirt from the lintel, splashes and rust at the foot
          float patchy = bn(vec2(vL.x * 1.3 + own * 50., vL.y * 1.1));
          float run = bn(vec2(vL.x * 16. + own * 80., vL.y * .7)) * bn(vec2(vL.x * 5. + own * 20., 1.));
          diffuseColor.rgb *= .88 + .18 * patchy;
          diffuseColor.rgb *= 1. - .38 * smoothstep(.16, .5, run) * exp(-hi * 1.2);
          float foot = exp(-max(vL.y, 0.) * 5.) * (.45 + .7 * patchy);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.13, .115, .09), .5 * foot);
          float rust = smoothstep(.62, .8, bn(vec2(vL.x * 9. + own * 33., vL.y * 5.))) * exp(-max(vL.y - .04, 0.) * 9.) * step(.45, own);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.17, .065, .025), .75 * rust);
        }
      } else if (vKind > 5.5) {`)
    // painted and stone parts are never one flat tone
    .replace('diffuseColor.rgb = vOwn * vT;', `diffuseColor.rgb = vOwn * vT;
          if (vKind > .5 && vKind < 2.5) diffuseColor.rgb *= (.92 + .16 * bn(vL.xy * vec2(1.7, 2.3) + vSeed * 40. + vFoot * 3.)) * mix(1., .93 + .14 * bn(vL.xy * 60. + vL.z * 40.), clamp(1.6 - length(fwidth(vL)) * 90., 0., 1.));`)
    // glass: every sash hangs a little differently, and no pane is quite flat
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      if (glass) {
        float sash = floor(vL.x / vWH.x * 2. + 3.), a = fract(vSeed * 91.7 + sash * .37), b = fract(vSeed * 47.3 + sash * .61);
        vec2 bend = vec2(bn(vL.xy * 1.9 + a * 30.), bn(vL.yx * 1.7 + b * 30.)) - .5;
        normal = normalize(normal + normalize(vAcross) * ((a - .5) * .05 + bend.x * .022) + (viewMatrix * vec4(0., 1., 0., 0.)).xyz * ((b - .5) * .035 + bend.y * .016));
      }`)
    // two panes mirror a fifth head-on and nearly all at a flat angle: the sky, and before it the houses and trees across the street
    .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
      #if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular ) && NUM_DIR_LIGHTS > 0
      if (glass) {
        material.specularColor = material.specularColorBlended = vec3(vPF.y > .5 ? .12 : .2);
        vec3 pW = cameraPosition - vViewPosition * mat3(viewMatrix);
        vec3 lit = (directionalLights[0].color * max(0., dot(directionalLights[0].direction, -nonPerturbedNormal)) + irradiance) * RECIPROCAL_PI;
        vec4 street = opposite(pW, reflect(normalize(pW - cameraPosition), inverseTransformDirection(normal, viewMatrix)), inverseTransformDirection(nonPerturbedNormal, viewMatrix), lit, vFoot - 1.2);
        radiance = mix(radiance, street.rgb, street.a);
      }
      #endif`)    // the sun comes into an opening only as far as lintel and jamb let it: worked out for every pixel, sharp at any distance
    .replace('#include <lights_fragment_begin>', /* glsl */ `#include <lights_fragment_begin>
      if (vL.z < -.004 && vWH.y > .3) {
        vec3 ax = normalize(vAcross), up = (viewMatrix * vec4(0., 1., 0., 0.)).xyz, out3 = cross(ax, up);
        #if NUM_DIR_LIGHTS > 0
          vec3 sun = directionalLights[0].direction;
          vec3 l = vec3(dot(sun, ax), dot(sun, up), dot(sun, out3));
          vec2 hit = vL.xy - l.xy * (vL.z / max(l.z, .02));
          float soft = .006 + .02 * length(fwidth(vL.xy));
          float open = smoothstep(soft, -soft, abs(hit.x) - vWH.x * .5) * smoothstep(soft, -soft, hit.y - vWH.y);
          reflectedLight.directDiffuse *= open; reflectedLight.directSpecular *= open;
        #endif
        float deep = min(-vL.z, .3);
        vec2 e = vec2(vWH.x * .5 - abs(vL.x), vWH.y - vL.y);
        insideShade = (1. - .5 * exp(-max(e.y, 0.) / deep * 1.1)) * (1. - .28 * exp(-max(e.x, 0.) / deep * 1.4));
      }`)
    .replace('#include <aomap_fragment>', '#include <aomap_fragment>\nreflectedLight.indirectDiffuse *= insideShade;')
    .replace('vec3 kitGlow = vec3(0.);', 'vec3 kitGlow = vec3(0.); float insideShade = 1.;');
}
