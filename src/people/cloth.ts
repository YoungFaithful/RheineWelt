// Skin and cloth in the game's light. The pack was made for a neutral picture; the game's film look
// takes colour out of bright surfaces, so figures get a little of it back here. Townspeople get
// other colours for their clothes from the same pictures: the hue is turned, skin and hair stay.
import * as THREE from 'three';

/** Richer colour and a little less brightness than the file's pictures. */
export const FIGURE_LOOK = { saturation: 1.0, gain: 1.0 };

/** Turns of the clothes' hue (radians), and how light they are, per variant; 0 = as in the file. */
const VARIANTS: readonly (readonly [number, number])[] = [[0, 1], [2.2, 0.8], [-1.5, 1.05], [0.9, 0.65]];
export const VARIANT_COUNT = VARIANTS.length;

export function dressMaterial(m: THREE.MeshStandardMaterial, variant: number): THREE.MeshStandardMaterial {
  if (m.alphaTest > 0) m.alphaToCoverage = true; // soft hair edges
  if (m.map) m.map.anisotropy = 8;
  const clothes = !/head|opacity|gear/.test(m.name);
  const [hue, light] = (clothes && VARIANTS[variant % VARIANTS.length]) || VARIANTS[0]!;
  m.userData.cloth = { value: new THREE.Vector4(FIGURE_LOOK.saturation, FIGURE_LOOK.gain, hue, light) };
  m.onBeforeCompile = clothHook;
  return m;
}

/** A copy of a figure's material, for other pictures on it. `clone` alone leaves the shader above behind: it would be built anew, without the richer colour. */
export const copyCloth = (m: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial => {
  const was = (m.userData.cloth as { value: THREE.Vector4 } | undefined)?.value;
  const copy = dressMaterial(m.clone(), 0);
  if (was) (copy.userData.cloth as { value: THREE.Vector4 }).value.copy(was);
  return copy;
};

/** The same clothes soaked: darker and with a little shine, hair and skin less so. No shader of its own. */
export function soakedCloth(m: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  const wet = copyCloth(m);
  const v = (wet.userData.cloth as { value: THREE.Vector4 }).value;
  // 'far' is one material for the whole of a simple body
  v.y *= /head|opacity/.test(m.name) ? 0.82 : 0.5;
  wet.roughness = m.roughness * 0.7;
  return wet;
}

/** One function for all, so that all figures share one shader program. */
function clothHook(this: THREE.Material, shader: THREE.WebGLProgramParametersWithUniforms): void {
  shader.uniforms.cloth = this.userData.cloth as THREE.IUniform;
  shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec4 cloth;').replace(
    '#include <map_fragment>',
    `#include <map_fragment>
    {
      vec3 c = diffuseColor.rgb;
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      if (cloth.z != 0.0) {
        // skin and leather: red over green over blue, neither grey nor bright red
        float s = (c.r - c.b) / max(c.r, 1e-3);
        float g = (c.g - c.b) / max(c.r - c.b, 1e-3);
        float skin = smoothstep(0.25, 0.4, s) * (1.0 - smoothstep(0.9, 0.97, s)) * smoothstep(0.1, 0.22, g) * (1.0 - smoothstep(0.62, 0.8, g)) * step(c.b, c.r);
        vec3 k = vec3(0.57735);
        vec3 t = c * cos(cloth.z) + cross(k, c) * sin(cloth.z) + k * dot(k, c) * (1.0 - cos(cloth.z));
        t = max(t, 0.0);
        t *= l / max(dot(t, vec3(0.2126, 0.7152, 0.0722)), 1e-3);
        // turned colours quieter: nobody wants purple shoes
        t = mix(vec3(l), t, 0.5);
        c = mix(t * cloth.w, c, skin);
        l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      }
      diffuseColor.rgb = max(mix(vec3(l), c, cloth.x), 0.0) * cloth.y;
    }`,
  );
}
