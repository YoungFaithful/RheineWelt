// The long vehicles of the motorway: as large as their table says, wheels where it says, lamps, and cheap far away.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CURTAIN, DRAWBAR, HAULAGE, RIGID, TRACTOR, hangOn } from '../../src/traffic/haulage';
import { shapeOf } from '../../src/traffic/shapes';

function look(root: THREE.Object3D): { box: THREE.Box3; triangles: number; lamps: Set<string>; names: Set<string> } {
  const out = { box: new THREE.Box3(), triangles: 0, lamps: new Set<string>(), names: new Set<string>() };
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const m = mesh.material as THREE.Material;
    out.names.add(m.name);
    if (m.userData.night) out.lamps.add(m.userData.night as string);
    out.triangles += (mesh.geometry.index ?? mesh.geometry.getAttribute('position')).count / 3;
    if (m.name !== 'contact_shadow') out.box.expandByObject(mesh);
  });
  return out;
}

describe('long vehicles', () => {
  for (const unit of HAULAGE) {
    it(unit.id, () => {
      const { near, far } = shapeOf(unit.id)!;
      const [n, f] = [look(near), look(far)];
      console.log(unit.id, 'near', n.triangles, 'far', f.triangles);
      expect(n.triangles).toBeLessThan(40_000);
      expect(f.triangles).toBeLessThan(200);
      for (const at of [n, f]) {
        for (const lamp of ['tail', 'brake', 'ind_l', 'ind_r', ...(unit.pin === undefined ? ['head'] : [])]) expect(at.lamps.has(lamp), lamp).toBe(true);
        expect(at.names.has('paint')).toBe(true);
        expect(Math.abs(at.box.max.y - unit.height)).toBeLessThan(0.08);
        expect(Math.abs(at.box.max.z - at.box.min.z - unit.length)).toBeLessThan(0.15);
        expect(at.box.min.y).toBeGreaterThan(-0.05);
      }
      const wheels: number[] = [];
      near.traverse((o) => void (/^wheel_[fr]l\d?$/.test(o.name) && wheels.push(o.position.z)));
      expect(wheels.sort((a, b) => a - b)).toEqual([...unit.axles]);
    });
  }
  it('tractor and trailer hang together, 16.5 m long, and neither touches the other in a tight bend', () => {
    const at = hangOn({ x: 0, z: 0, heading: 0 }, TRACTOR, CURTAIN, 0);
    expect(at.z + CURTAIN.length / 2 + TRACTOR.length / 2).toBeCloseTo(16.5, 1);
    const corner = Math.hypot(CURTAIN.length / 2 + CURTAIN.pin!, CURTAIN.width / 2);
    expect(corner).toBeLessThan(TRACTOR.hitch! + 0.52); // the back of the cab
    const long = hangOn({ x: 0, z: 0, heading: 0 }, RIGID, DRAWBAR, 0);
    expect(long.z + DRAWBAR.length / 2 + RIGID.length / 2).toBeCloseTo(18.75, 2);
  });
});
