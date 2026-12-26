// What the house materials (../houses.ts) draw in addition when the fronts have depth. No material of its own and no
// picture: the wall material and the kit material get a branch each, so the number of shader programs stays what it was.
import type * as THREE from 'three';

type Shader = Parameters<THREE.Material['onBeforeCompile']>[0];
const on = (s: string, at: string, more: string): string => s.replace(`#include <${at}>`, `#include <${at}>\n${more}`);

/** Walls: shade and soot under the eaves, damp above the ground, patches where plaster was mended; every house in its own measure. */
export function wallDepth(s: Shader): void {
  s.fragmentShader = on(s.fragmentShader, 'color_fragment', /* glsl */ `
    { // the colour of the house is its number: one house, one measure of age
      vec3 k = floor(vColor.rgb * 255. + .5);
      float age = fract(sin(dot(k, vec3(12.99, 78.23, 37.72))) * 4375.85), below = vColor.a * 20.;
      vec2 at = vec2(vW.x * 1.1 + vW.z, vW.y);
      float broad = bn(at * vec2(.16, .3) + age * 40.), cloud = bn(at * vec2(.9, .55) + age * 90.), grain = bn(at * 7.);
      float fine = clamp(1. - length(fwidth(at)) * 5., 0., 1.);
      diffuseColor.rgb *= (.90 + .17 * broad) * (.95 + .10 * cloud) * mix(1., .95 + .10 * grain, fine);
      // the sky does not reach the strip under the eaves
      if (below < 19.) diffuseColor.rgb *= 1. - .34 * exp(-max(below, 0.) * 2.6);
      // rain runs down in narrow lines from the eaves, green and grey above the ground
      float line = bn(vec2(at.x * 3.1 + age * 70., vW.y * .12));
      diffuseColor.rgb *= 1. - (.06 + .16 * age) * smoothstep(.55, .85, line) * step(below, 19.) * exp(-max(below, 0.) * .3);
      float damp = smoothstep(.9 + .5 * age, .0, vUp + (cloud - .5) * .9);
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(.66, .68, .58), damp * (.25 + .45 * age));
    }`);
}

/** Kit: doors of steel and wood that age, lamps beside doors, and the shade inside every opening. */
export function kitDepth(s: Shader): void {
  s.vertexShader = on(on(s.vertexShader, 'common', 'flat varying vec3 vAcross;'), 'begin_vertex', 'vAcross = (viewMatrix * modelMatrix * vec4(instanceMatrix[0].xyz, 0.)).xyz;');
  s.fragmentShader = on(s.fragmentShader, 'common', 'flat varying vec3 vAcross;')
    .replace('if (vKind > 5.5) {', /* glsl */ `if (vKind > 6.5) {
        float own = fract(vSeed * 37.7), hi = vWH.y - vL.y;
        if (vKind > 7.5 && vKind < 8.5) { // lamp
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
    // the sun comes into an opening only as far as lintel and jamb let it: worked out for every pixel, sharp at any distance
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
