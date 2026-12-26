// The calculated dark under a vehicle: both forms find their places in the shader of three.js, and a copy stays what it was.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CarShade, REACH, shadeOfCopies, shadeUnder } from '../../../src/vehicles/shade';

const built = (m: THREE.Material): { vertexShader: string; fragmentShader: string } => {
  const s = { uniforms: {}, vertexShader: THREE.ShaderLib.basic.vertexShader, fragmentShader: THREE.ShaderLib.basic.fragmentShader };
  m.onBeforeCompile(s as never, null as never);
  return s;
};

describe('car shade', () => {
  it('one vehicle and the parked cars each read their own numbers, also after a copy', () => {
    for (const m of [new CarShade(), new CarShade().clone()]) expect(built(m).vertexShader).toContain('vShadeAt = aShadeAt');
    for (const m of [shadeOfCopies(), shadeOfCopies().clone()]) {
      expect(built(m).vertexShader).toContain('attribute vec4 iShade');
      expect(built(m).fragmentShader).toContain('diffuseColor.a = carShade()');
      expect(m.customProgramCacheKey()).not.toBe(new CarShade().customProgramCacheKey());
    }
  });

  it('reaches beyond the body on every side', () => {
    const box = new THREE.Box3().setFromObject(shadeUnder({ half: [0.9, 2.2], middle: 0.1, clear: 0.19, tyres: [0.75, -1.3, 1.4] }));
    expect(box.max.x).toBeCloseTo(0.9 + REACH);
    expect(box.min.z).toBeCloseTo(0.1 - 2.2 - REACH);
    expect(box.max.z).toBeCloseTo(0.1 + 2.2 + REACH);
  });
});
