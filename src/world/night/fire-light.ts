// The light of one fire: warm, without shadows, on the ground, the tent, the car and whoever stands there.
//
// As with the headlights (headlight.ts) this is no lamp of three.js: the number of those is compiled into every lit shader,
// so one more would build them all anew when a fire is lit. A few lines in every lit material read two shared values instead.
import * as THREE from 'three';

const fire = {
  /** In the camera's frame. */
  flAt: { value: new THREE.Vector3() },
  /** Black = off. */
  flLight: { value: new THREE.Color(0, 0, 0) },
};
/** Metres at which nothing of it is left. */
const REACH = 16;
const at = new THREE.Vector3();

const PARS = 'uniform vec3 flAt; uniform vec3 flLight;\n';
const LIGHT = /* glsl */ `
#ifdef RE_Direct
if ( flLight.r > 0.0 ) {
  vec3 flTo = flAt - geometryPosition;
  float flFar = dot( flTo, flTo );
  if ( flFar < ${(REACH * REACH).toFixed(1)} ) {
    float flRim = 1.0 - flFar / ${(REACH * REACH).toFixed(1)};
    directLight.direction = normalize( flTo );
    directLight.color = flLight * ( flRim * flRim / ( 1.0 + flFar * 0.22 ) );
    directLight.visible = true;
    RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
  }
}
#endif
#include <lights_fragment_maps>`;

/** Adds it to a lit material's shader. The same for all, so it is not part of the program's name. */
export function fireShader(shader: THREE.WebGLProgramParametersWithUniforms): void {
  Object.assign(shader.uniforms, fire);
  shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\n${PARS}`).replace('#include <lights_fragment_maps>', LIGHT);
}

export const fireLight = {
  /** `strength` 0 = out. Colour in the units of look.ts (full sun = 3). */
  set(x: number, y: number, z: number, strength: number): void {
    at.set(x, y, z);
    fire.flLight.value.setRGB(10 * strength, 4.4 * strength, 1.35 * strength);
  },
  /** In the frame of the camera that draws now. */
  aim(camera: THREE.Camera): void {
    if (fire.flLight.value.r > 0) fire.flAt.value.copy(at).applyMatrix4(camera.matrixWorldInverse);
  },
};
