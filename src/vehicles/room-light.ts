// Under a roof the picture has only the sky's share of the light, and that without what the bright trim throws back and
// forth: cabins came out nearly black by day. Materials of an interior therefore take more of the light from all around. It is
// a share of the daylight, not a glow of its own, so a cabin at night stays as dark as the night.
import * as THREE from 'three';

const SHARE = 2.6;
/** One function for all of them: one shader program. */
function roomHook(s: { fragmentShader: string }): void {
  s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\nreflectedLight.indirectDiffuse *= ${SHARE.toFixed(1)};`);
}

export function roomLight<T extends THREE.MeshStandardMaterial>(m: T): T {
  m.onBeforeCompile = roomHook;
  return m;
}
