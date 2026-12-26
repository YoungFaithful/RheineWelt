// Under a roof the picture has only the sky's share of the light, and that without what the bright trim throws back and
// forth: cabins came out nearly black by day. Materials of an interior therefore take more of the light from all around. It is
// a share of the daylight, not a glow of its own, so a cabin at night stays as dark as the night.
// With the switch `cabinLook` each stuff also has its grain, and the light goes only as far as it comes through the windows.
import type * as THREE from 'three';
import { isOn } from '../core/switches';
import { SHARE, dressed, type Stuff } from './cabin-look/surface';

/** One function for all of them: one shader program. */
function roomHook(s: { fragmentShader: string }): void {
  s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\nreflectedLight.indirectDiffuse *= ${SHARE.toFixed(1)};`);
}

export function roomLight<T extends THREE.MeshStandardMaterial>(m: T, stuff: Stuff = 'plastic'): T {
  if (isOn('cabinLook')) return dressed(m, stuff);
  m.onBeforeCompile = roomHook;
  return m;
}
