// Glowing lamps as round points of light, for whoever has lamps of its own (the same settings as the far
// lamps of the traffic, so that both share one shader).
import * as THREE from 'three';
import { LAMP_NOW, dark } from './dark';

/** A round soft patch, white in the middle. */
export function roundGlow(): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,255,255,1)');
  r.addColorStop(0.18, 'rgba(255,255,255,0.5)');
  r.addColorStop(0.4, 'rgba(255,255,255,0.13)');
  r.addColorStop(0.7, 'rgba(255,255,255,0.03)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

/** Metres across: a little more than the lamp itself. */
export const LAMP_GLOW = 0.42;

export interface LampPoints {
  readonly root: THREE.Points;
  begin(): void;
  add(at: THREE.Vector3, r: number, g: number, b: number): void;
  end(): void;
}

export function lampPoints(most: number, size = LAMP_GLOW): LampPoints {
  const geometry = new THREE.BufferGeometry();
  const at = new THREE.BufferAttribute(new Float32Array(most * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const colour = new THREE.BufferAttribute(new Float32Array(most * 3), 3).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('position', at);
  geometry.setAttribute('color', colour);
  const root = new THREE.Points(geometry, glowing(size));
  root.frustumCulled = false;
  root.visible = false;
  // drawn once, empty, by day: its shader is there before the evening
  let ready = false;
  root.onAfterRender = () => void (ready = true);
  let n = 0;
  return {
    root,
    begin: () => void (n = 0),
    add(p, r, g, b) {
      if (n >= most) return;
      at.setXYZ(n, p.x, p.y, p.z);
      colour.setXYZ(n++, r, g, b);
    },
    end() {
      geometry.setDrawRange(0, n);
      root.visible = n > 0 || !ready;
      at.needsUpdate = colour.needsUpdate = n > 0;
    },
  };
}

/** The heads of street lamps, seen from afar as a chain of lights; `at` = x, y, z of each, `seeds` = the moment each goes on. */
export function lampHeads(at: readonly number[], on: readonly boolean[], seeds?: readonly number[]): THREE.Points {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(on.flatMap((lit) => (lit ? [1.5, 1.12, 0.66] : [0, 0, 0])), 3));
  g.setAttribute('aSeed', new THREE.Uint8BufferAttribute(on.map((_, i) => (seeds?.[i] ?? 0.5) * 255), 1, true));
  g.computeBoundingSphere();
  if (!heads) onlyWhenDark((heads = glowing(1.15)));
  const p = new THREE.Points(g, heads);
  p.matrixAutoUpdate = false;
  return p;
}
let heads: THREE.PointsMaterial | null = null;

const glowing = (size: number): THREE.PointsMaterial =>
  new THREE.PointsMaterial({ size, map: roundGlow(), vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });

/** Points of light that come on one by one (`aSeed`). A clone needs it again. */
export function onlyWhenDark(m: THREE.PointsMaterial): void {
  m.onBeforeCompile = (s) => {
    s.uniforms.uDark = darkNow;
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nuniform float uDark; attribute float aSeed;\n${LAMP_NOW}`).replace('#include <color_vertex>', '#include <color_vertex>\nvColor.rgb *= lampNow(uDark, aSeed);');
  };
  m.customProgramCacheKey = () => 'lamp-heads';
}
const darkNow = {
  get value(): number {
    return dark.value;
  },
};
