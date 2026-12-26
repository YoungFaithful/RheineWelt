// Painted things that stand in lamp light. No lamp is added: how much light of the bulbs and lanterns falls on each corner is worked
// out once when the thing is built (`aShine`), and the material adds it as far as it is dark. One material for all of the Japan day.
import * as THREE from 'three';
import { dark } from '../../../world/night/dark';
import type { Lettering } from '../shared/paint';

const uShine = { value: 0 };
/** Once per picture. `day`: what is left of it in daylight, so that lanterns look lit from within a little. */
export const shineNow = (): void => void (uShine.value = 0.12 + 0.88 * Math.min(1, dark.value * 1.6));

export function shiningPaint(letters: Lettering): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ map: letters.texture, vertexColors: true, roughness: 0.75, side: THREE.DoubleSide });
  m.name = 'japan day paint';
  m.onBeforeCompile = (s) => {
    s.uniforms.uShine = uShine;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aShine; varying float vShine;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvShine = aShine;');
    // paper that shines by itself is over 1, a surface in lamp light below; lamps are warm
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vShine; uniform float uShine;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vShine * uShine * mix( vec3( 1.0, 0.72, 0.42 ), vec3( 1.0 ), step( 1.5, vShine ) );');
  };
  m.customProgramCacheKey = () => 'japan-day-paint';
  return m;
}

export interface Bulb { at: readonly [number, number, number]; power: number }

/** Light of `bulbs` (in the frame of the geometry) on every corner. */
export function lightUp(g: THREE.BufferGeometry, bulbs: readonly Bulb[]): THREE.BufferGeometry {
  const [p, n] = [g.getAttribute('position'), g.getAttribute('normal')];
  const out = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) {
    let sum = 0;
    for (const { at: [x, y, z], power } of bulbs) {
      const [dx, dy, dz] = [x - p.getX(i), y - p.getY(i), z - p.getZ(i)];
      const far2 = dx * dx + dy * dy + dz * dz;
      if (far2 > 64 * power) continue;
      // cloth and boards are thin: from behind they still glow a little
      const face = (dx * n.getX(i) + dy * n.getY(i) + dz * n.getZ(i)) / Math.sqrt(far2 + 1e-4);
      sum += (power * (face > 0 ? 0.25 + 0.75 * face : 0.22)) / (0.6 + far2);
    }
    out[i] = Math.min(1.3, sum);
  }
  g.setAttribute('aShine', new THREE.BufferAttribute(out, 1));
  return g;
}
export const evenly = (g: THREE.BufferGeometry, shine: number): THREE.BufferGeometry => g.setAttribute('aShine', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count).fill(shine), 1));
