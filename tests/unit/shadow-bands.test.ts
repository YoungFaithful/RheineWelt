import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BANDS, ShadowBands } from '../../src/world/shadow-bands';

const camera = () => new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 4000);
const make = () => {
  const scene = new THREE.Scene();
  return { scene, csm: ShadowBands.create({ camera: camera(), parent: scene, lightFar: 1100 }, BANDS.medium) };
};
type Shader = { uniforms: Record<string, THREE.IUniform> };

describe('shadow bands', () => {
  it('has as many bands at every quality: their number is compiled into every shader', () => {
    expect(new Set(Object.values(BANDS).map((b) => b.cascades.length)).size).toBe(1);
  });

  it('keeps shaders and lights through every change of quality, and only sets values', () => {
    const { scene, csm } = make();
    const m = new THREE.MeshStandardMaterial();
    csm.setupMaterial(m);
    const shader: Shader = { uniforms: {} };
    m.onBeforeCompile(shader as never, null as never);
    const was = { version: m.version, key: m.customProgramCacheKey(), hook: m.onBeforeCompile, defines: JSON.stringify(m.defines), lights: [...csm.lights], things: scene.children.length };
    for (const q of ['low', 'medium', 'high', 'low'] as const) {
      csm.fit(BANDS[q], camera());
      expect(m.version).toBe(was.version); // three builds a shader only for a new version, key, define or number of lights
      expect(m.customProgramCacheKey()).toBe(was.key);
      expect(m.onBeforeCompile).toBe(was.hook);
      expect(JSON.stringify(m.defines)).toBe(was.defines);
      expect(csm.lights).toEqual(was.lights);
      expect(csm.lights.every((l) => l.castShadow)).toBe(true);
      expect(scene.children.length).toBe(was.things);
      const [, , far] = BANDS[q].cascades;
      expect(shader.uniforms.shadowFar!.value).toBe(far);
      expect(shader.uniforms.CSM_cascades!.value.map((v: THREE.Vector2) => v.y * far).map(Math.round)).toEqual([...BANDS[q].cascades]);
      expect(csm.lights[0]!.shadow.mapSize.x).toBe(BANDS[q].shadowMapSize * BANDS[q].finer);
    }
  });

  it('reaches as far as the quality says', () => {
    const { csm } = make();
    const width = () => csm.lights[2]!.shadow.camera.right;
    const medium = width();
    csm.fit(BANDS.low, camera());
    expect(width()).toBeLessThan(medium);
    csm.fit(BANDS.medium, camera());
    expect(width()).toBeCloseTo(medium);
  });

  it('tells a shader the ends of the bands once, not at every change of the view, and one that is built later too', () => {
    const { csm } = make();
    const add = (): { shader: Shader; written: () => number } => {
      const m = new THREE.MeshStandardMaterial();
      csm.setupMaterial(m);
      const shader: Shader = { uniforms: {} };
      m.onBeforeCompile(shader as never, null as never);
      let [n, value] = [0, 0];
      Object.defineProperty(shader.uniforms.cameraNear!, 'value', { get: () => value, set: (v: number) => ((value = v), n++) });
      return { shader, written: () => n };
    };
    const widen = (fov: number): void => {
      (csm.camera as THREE.PerspectiveCamera).fov = fov;
      csm.updateFrustums();
    };
    const first = add();
    const before = csm.lights[2]!.shadow.camera.right;
    for (const fov of [61, 62, 63]) widen(fov);
    expect(first.written()).toBe(1);
    expect(csm.lights[2]!.shadow.camera.right).toBeGreaterThan(before); // the bands themselves follow the view
    const second = add();
    widen(64);
    expect([first.written(), second.written()]).toEqual([1, 1]);
    (csm.camera as THREE.PerspectiveCamera).near = 0.5;
    widen(65);
    expect([first, second].map((s) => s.shader.uniforms.cameraNear!.value)).toEqual([0.5, 0.5]);
  });
});
