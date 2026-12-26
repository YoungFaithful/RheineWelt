// Lamps in use: the light inside a bus, and which headlight a crash puts out.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Dents } from '../../../src/crash/dents';
import { kindOf } from '../../../src/vehicles/kinds';
import { lampSide } from '../../../src/world/night/lamp-spots';

const meshes = (o: THREE.Object3D): THREE.Mesh[] => {
  const out: THREE.Mesh[] = [];
  o.traverse((m) => m instanceof THREE.Mesh && out.push(m));
  return out;
};

describe('lamps in use', () => {
  it.each(['bus', 'bus_12m'])('%s: lit inside with its lights on, each bus for itself', (id) => {
    const [a, b] = [kindOf(id).view(null as never), kindOf(id).view(null as never)];
    const bright = (v: typeof a): number => meshes(v.root).reduce((s, { material: m }) => s + (m instanceof THREE.MeshStandardMaterial && m.emissive.getHex() ? m.emissiveIntensity : 0), 0);
    b.setLamp('tail', 0);
    a.setLamp('tail', 0);
    const dark = bright(b);
    a.setLamp('tail', 1);
    expect(bright(a)).toBeGreaterThan(dark + 4);
    expect(bright(b)).toBeCloseTo(dark);
  });

  it.each(['mini_retro', 'suv_turbo', 'saloon_80s', 'motorbike'])('%s: the indicators of one side blink, on that side alone', (id) => {
    const { root, setLamp } = kindOf(id).view(null as never);
    root.updateMatrixWorld(true);
    const lit = (): number[] =>
      meshes(root).flatMap((mesh) => {
        const m = mesh.material as THREE.MeshStandardMaterial;
        if (m.emissive?.getHex() !== 0xff8a10 || !m.emissiveIntensity) return [];
        const p = mesh.geometry.getAttribute('position');
        return [...mesh.geometry.index!.array].map((i) => new THREE.Vector3().fromBufferAttribute(p, i).applyMatrix4(mesh.matrixWorld).x);
      });
    expect(lit()).toEqual([]);
    setLamp('ind_l', 1);
    expect(lit().length).toBeGreaterThan(0);
    expect(Math.max(...lit())).toBeLessThan(0);
    setLamp('ind_l', 0);
    setLamp('ind_r', 1);
    expect(Math.min(...lit())).toBeGreaterThan(0);
  });

  it('a car made in code loses the headlight on the worse side, the other stays', () => {
    const { body } = kindOf('mini_retro').view(null as never);
    const reach = (): number[] => {
      const xs = meshes(body).filter((m) => !Array.isArray(m.material) && lampSide(m.material as THREE.Material) === 'front').flatMap((m) => {
        const p = m.geometry.getAttribute('position');
        return Array.from({ length: p.count }, (_, i) => i).filter((i) => p.getZ(i) < -1.5).map((i) => p.getX(i));
      });
      return [xs.filter((x) => x < 0).length, xs.filter((x) => x > 0).length];
    };
    expect(Math.min(...reach())).toBeGreaterThan(0);
    new Dents().show(body, { front: 90, rear: 0, left: 30, right: 0 });
    const [left, right] = reach();
    expect(left).toBe(0);
    expect(right).toBeGreaterThan(0);
  });
});
