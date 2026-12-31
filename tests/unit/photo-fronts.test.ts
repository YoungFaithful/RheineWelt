import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { PHOTO_FROM, cornersOf, photoFrontShader } from '../../src/world/photo-fronts';

/** As tools/bake/photo_fronts.py writes it. */
function file(meshes: [string, number[]][], cut = 0): ArrayBuffer {
  const head = new TextEncoder().encode(JSON.stringify({ size: [2048, 1032], meshes: meshes.map(([n, c]) => [n, c.length / 4]) }));
  const start = Math.ceil((4 + head.length) / 8) * 8;
  const out = new Uint8Array(start + meshes.reduce((n, [, c]) => n + c.length * 2, 0)).fill(32);
  new DataView(out.buffer).setUint32(0, start - 4, true);
  out.set(head, 4);
  let at = start;
  for (const [, c] of meshes) {
    out.set(new Uint8Array(Int16Array.from(c).buffer), at);
    at += c.length * 2;
  }
  return out.buffer.slice(0, out.length - cut);
}

describe('photo fronts', () => {
  it('reads the corners of each mesh in the order of far.glb', () => {
    const { size, meshes } = cornersOf(file([['00_far', [32, 40, 250, 2]], ['01_far', [0, 0, 0, 0, 8, -16, -500, 2]]]));
    expect(size).toEqual([2048, 1032]);
    expect([...meshes.get('00_far')!]).toEqual([32, 40, 250, 2]);
    expect([...meshes.get('01_far')!]).toEqual([0, 0, 0, 0, 8, -16, -500, 2]);
  });

  it('refuses a file that was cut off', () => {
    expect(() => cornersOf(file([['00_far', [1, 2, 3, 2]]], 2))).toThrow();
  });

  it('goes by the true distance to the camera, and shows no photo beside an upper floor', () => {
    const s = { uniforms: {} as Record<string, THREE.IUniform>, vertexShader: '#include <common>\n#include <begin_vertex>', fragmentShader: '#include <common>\n#include <emissivemap_fragment>' };
    photoFrontShader(s);
    expect(PHOTO_FROM[0]).toBeGreaterThanOrEqual(90);
    expect(s.fragmentShader).toContain('smoothstep( 90.0, 120.0, length( vViewPosition ) )');
    expect(s.fragmentShader.indexOf('photo.rgb')).toBeLessThan(s.fragmentShader.indexOf('#include <emissivemap_fragment>'));
    expect(s.uniforms.uFronts!.value).toBeInstanceOf(THREE.Texture);
  });
});
