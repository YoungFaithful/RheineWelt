// What years outside do to posts of signs, lamps and traffic lights: dull zinc in patches, runs of rain, a green film and
// splashed dirt at the foot, a darker band where hands and bicycles touch, on some the pale rest of a sticker. All worked out in
// the street kit's shader from the height on the post and its place; no picture. Points of a post carry a small number in the
// fourth colour channel (part 0 stays part 0), so that benches and bins keep their look.
import type * as THREE from 'three';

const MARK = 0.06;
/** Metres from the axis within which a point belongs to the shaft. */
const SHAFT = 0.1;

export const isPost = (mesh: string): boolean => /^(lamp-|sign-(?!street-blade)|traffic-light|stop-sign|hydrant-sign|guidepost).*\.opaque$/.test(mesh);

/** Marks the shaft of a post; plates, heads and arms stay as they are. */
export function markPost(g: THREE.BufferGeometry): void {
  const [at, colour] = [g.getAttribute('position'), g.getAttribute('color')];
  if (!colour || colour.itemSize < 4) return;
  for (let i = 0; i < at.count; i++) if (Math.hypot(at.getX(i), at.getZ(i)) < SHAFT && Math.floor(colour.getW(i) * 4 + 0.5) === 0) colour.setW(i, MARK);
  colour.needsUpdate = true;
}

/** Adds the wear to the shader of the kit, which knows `part` and the seed of the copy, `vSeed`. */
export function agePosts(s: { vertexShader: string; fragmentShader: string }): void {
  s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vPost;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvPost = position;');
  s.fragmentShader = s.fragmentShader
    .replace('#include <common>', /* glsl */ `#include <common>
      varying vec3 vPost;
      float postHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float postNoise(vec2 p) {
        vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
        return mix(mix(postHash(i), postHash(i + vec2(1., 0.)), f.x), mix(postHash(i + vec2(0., 1.)), postHash(i + 1.), f.x), f.y);
      }
      vec3 agedPost(vec3 c, vec3 p, float seed) {
        // round the shaft (no seam: sine and cosine), own to each post
        vec2 round = normalize(p.xz + 1e-5); float own = seed * 61.;
        float fine = smoothstep(.02, .004, fwidth(p.y));
        float patches = postNoise(vec2(round.x * 1.7 + own, p.y * 4.5 + round.y * 1.3)) - .5;
        float grain = (postNoise(vec2(round.x * 9. + round.y * 5. + own, p.y * 70.)) - .5) * fine;
        float runs = smoothstep(.55, .85, postNoise(vec2(round.x * 6. + own, p.y * .7 + round.y * 6.))) * smoothstep(.3, 1.6, p.y);
        c *= 1. + .20 * patches + .12 * grain;
        c = mix(c, c * vec3(.66, .64, .60), .45 * runs * (.4 + seed));
        float foot = 1. - smoothstep(.0, .28 + .35 * seed, p.y + .12 * patches);
        c = mix(c, vec3(.10, .088, .070), foot * .55);
        float film = (1. - smoothstep(.1, 1.1, p.y)) * smoothstep(-.2, .9, dot(round, vec2(.3, .95))) * smoothstep(.35, .75, postNoise(vec2(round.y * 3. + own, p.y * 9.)));
        c = mix(c, vec3(.060, .085, .040), film * .40 * step(.3, seed));
        float hands = smoothstep(.75, 1., p.y) * (1. - smoothstep(1.25, 1.55, p.y));
        c *= 1. - .16 * hands * (.6 + postNoise(vec2(round.x * 4. + own, p.y * 14.)));
        // the rest of one or two stickers: torn paper and grey glue
        for (int k = 0; k < 2; k++) {
          float a = postHash(vec2(own, float(k) + 3.)), b = postHash(vec2(own, float(k) + 7.));
          if (a > .30) continue;
          float turn = b * 6.2831853, y = 1.15 + .65 * fract(b * 7.3);
          vec2 at = vec2(acos(clamp(dot(round, vec2(cos(turn), sin(turn))), -1., 1.)) / .95, (p.y - y) / (.035 + .03 * fract(b * 3.7)));
          float torn = postNoise(vec2(at.x * 4. + own, p.y * 60.));
          float glue = (1. - smoothstep(.85, 1., max(abs(at.x), abs(at.y))));
          c = mix(c, vec3(.16, .155, .145), glue * .5);
          c = mix(c, vec3(.46, .45, .41) * (.8 + .3 * torn), glue * smoothstep(.45, .55, torn) * .85);
        }
        return c;
      }`)
    .replace('#include <color_fragment>', '#include <color_fragment>\nif (part < .5 && vColor.a > .03 && vColor.a < .12) diffuseColor.rgb = agedPost(diffuseColor.rgb, vPost, vSeed);');
}
