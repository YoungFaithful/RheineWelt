// Things sit on the ground (switch `groundContact`): the ground gets darker close to whatever stands on it - posts, trunks,
// walls, house bases, bins, wheels, people - in sun, in shade and under clouds alike. It is worked out from the depth of the
// picture in the last step of the occlusion pass that runs anyway (look.ts), so it needs no shader program, no picture and no
// draw call more. Not in the step before, with the occlusion itself: that one is blurred over a dozen pixels, and seen from a
// car the dark at the foot of a tree is less high than that. The quality `low` has no such pass and no contact.
import type { N8AOPass } from 'n8ao';
import type * as THREE from 'three';
import { isOn } from '../core/switches';

/** Metres from the thing to where its dark ends. */
const REACH = 0.9;
/** Share of the light taken away right at the foot, and on upright blades of grass there. */
const DARK = 0.7;
const BLADES = 0.5;
/** Looks at so many places beside each piece of ground, closer together near it. */
const LOOKS = 18;
/** Metres from the eye over which it goes out: further off the reach is only a few pixels. */
const FAR = [45, 90] as const;

/**
 * Metres round the eye without any occlusion, 0 = none. For a room he sits in (a train's cab): all of it is nearer than the pass
 * looks, so that it would only be dark all over, with a fine weave on every flat face.
 */
export const clearRoom = { value: 0 };

/**
 * Occlusion and contact are two measures of one dark, not two darks: the deeper of the two counts (switch `darkOnce`).
 * Multiplied, the lawn under a bush kept a tenth of its light, a black smear. Read once, so that every pass has the same text.
 */
const TOGETHER = isOn('darkOnce') ? 'min(pow(texel.r, intensity), groundContact(depth))' : 'pow(texel.r, intensity) * groundContact(depth)';

const glsl = (x: number): string => x.toFixed(3);
const FUNCTION = /* glsl */ `
uniform mat4 projMat;
uniform mat4 viewMat;
uniform float clearRoom;
vec3 contactNormal = vec3(0.0);
float groundContact(float depth) {
  if (isBackgroundDepth(depth)) return 1.0;
  vec3 p = getWorldPos(depth, vUv);
  float seen = 1.0 - smoothstep(${glsl(FAR[0])}, ${glsl(FAR[1])}, -p.z);
  if (seen <= 0.0) return 1.0;
  vec3 up = viewMat[1].xyz;
  vec3 n = contactNormal == vec3(0.0) ? computeNormal(p, vUv) : contactNormal;
  // level ground; or blades of grass on it: a little lower the eye meets ground there, on a wall it meets more wall
  float ground = smoothstep(0.6, 0.85, dot(n, up));
  if (ground < 1.0) {
    vec4 under = projMat * vec4(p - up * 0.4, 1.0);
    vec2 foot = clamp(under.xy / under.w * 0.5 + 0.5, 0.0, 1.0);
    ground = max(ground, ${glsl(BLADES)} * smoothstep(-0.32, -0.2, dot(getWorldPos(textureLod(sceneDepth, foot, 0.0).x, foot) - p, up)));
    if (ground <= 0.0) return 1.0;
  }
  // side by side across the picture, so that a thin post is not missed; the steeper the eye looks down, the more all round
  vec3 east = normalize(cross(up, abs(up.z) > 0.95 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 0.0, 1.0)));
  vec3 north = cross(up, east) * min(1.0, 1.4 * abs(up.z));
  float turn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float dark = 0.0, last = 0.0;
  for (int i = 0; i < ${LOOKS}; i++) {
    float x = 2.0 * (float(i) + turn) / ${glsl(LOOKS)} - 1.0;
    float y = 2.0 * fract(float(i) * 0.618034 + turn) - 1.0;
    // a little above the ground, where only something that stands on it can be met
    vec3 s = p + ${glsl(REACH)} * (x * abs(x) * east + y * abs(y) * north) + up * (0.25 + 0.25 * fract(float(i) * 0.381966 + turn));
    vec4 at = projMat * vec4(s, 1.0);
    vec2 uv = at.xy / at.w * 0.5 + 0.5;
    if (at.w <= 0.0 || any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) { last = 0.0; continue; }
    vec3 d = getWorldPos(textureLod(sceneDepth, uv, 0.0).x, uv) - p;
    float h = dot(d, up);
    // grass, leaves and kerbs are too low to count, crowns and eaves too high, and nothing darkens itself
    float stands = smoothstep(0.14, 0.24, h) * (1.0 - smoothstep(0.9, 1.4, h)) * step(0.03, dot(d, n));
    float here = stands * max(0.0, 1.0 - length(d - h * up) / ${glsl(REACH)});
    // two looks side by side have to meet it: so a thin post or stalk has a small dark close by, and no wide one full of holes
    dark = max(dark, min(here, last));
    last = here;
  }
  return 1.0 - ${glsl(DARK)} * seen * ground * dark * (0.55 + 0.45 * dark);
}
`;

/** Where it goes into the pass's own shader. */
const PLACES: readonly (readonly [string, string])[] = [
  ['void main() {', `${FUNCTION}\nvoid main() {`],
  ['vec3 normal = computeNormal(getWorldPos(depth, vUv), vUv);', 'vec3 normal = computeNormal(getWorldPos(depth, vUv), vUv);\ncontactNormal = normal;'],
  ['float finalAo = pow(texel.r, intensity);', `float finalAo = ${TOGETHER}; if (clearRoom > 0.0) finalAo = mix(1.0, finalAo, smoothstep(clearRoom * 0.8, clearRoom, length(getWorldPos(depth, vUv))));`],
];

/** Puts the contact into the pass's last step, each time the pass writes it anew. */
export function addGroundContact(pass: N8AOPass, camera: THREE.Camera): void {
  const patch = (): void => {
    const m = pass.standardCompositerMaterial as THREE.ShaderMaterial;
    if (m.fragmentShader.includes('groundContact')) return;
    if (!PLACES.every(([from]) => m.fragmentShader.includes(from))) return console.warn('ground contact: the occlusion shader has changed, left as it is');
    for (const [from, to] of PLACES) m.fragmentShader = m.fragmentShader.replace(from, to);
    // the pass has the two names but fills them for its other steps only; the camera's own matrices stay up to date by themselves
    m.uniforms.projMat = { value: camera.projectionMatrix };
    m.uniforms.clearRoom = clearRoom;
    m.uniforms.viewMat = { value: camera.matrixWorldInverse };
  };
  const own = pass.configureEffectCompositer;
  pass.configureEffectCompositer = (...how) => {
    own.apply(pass, how);
    patch();
  };
  patch();
}
