// The stand is down on a parked two-wheeler and folded while somebody rides it.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics } from '../../../src/player/physics';
import { kindOf } from '../../../src/vehicles/kinds';
import { standOutOf } from '../../../src/vehicles/models/kickstand';
import { Ground } from './ground';

beforeAll(initPhysics);

const lowest = (o: THREE.Object3D): number => {
  o.updateWorldMatrix(true, true);
  // only points that belong to a triangle: a part cut out of a file keeps the others in its list
  let low = Infinity;
  o.traverse((m) => {
    if (!(m instanceof THREE.Mesh)) return;
    const { index } = m.geometry as THREE.BufferGeometry;
    const at = (m.geometry as THREE.BufferGeometry).getAttribute('position');
    for (let i = 0; i < (index?.count ?? at.count); i++) low = Math.min(low, new THREE.Vector3().fromBufferAttribute(at, index ? index.getX(i) : i).applyMatrix4(m.matrixWorld).y);
  });
  return low;
};

describe('the kickstand', () => {
  it.each(['moped', 'motorbike'])('%s: down when parked, up when ridden, down again', (id) => {
    const g = new Ground();
    const c = g.make(id);
    const view = kindOf(id).view({} as never);
    const stand = view.root.getObjectByName('kickstand')!;
    const show = (seconds: number, ridden: boolean): number => {
      for (let t = 0; t < seconds; t += 1 / 60) {
        g.run(c, 1 / 60, ridden ? { throttle: 0 } : null);
        view.body.rotation.set(0, 0, 0); // as before every picture (src/vehicles/draw.ts)
        view.animate!(c, 1 / 60, 1);
      }
      return lowest(stand);
    };
    const down = show(1, false);
    expect(show(1, true) - down).toBeGreaterThan(0.15);
    expect(show(1, false) - down).toBeCloseTo(0, 2);
    c.dispose();
  });

  it('is found in a file by being the piece that reaches lowest', () => {
    const leg = new THREE.BoxGeometry(0.02, 0.3, 0.02).translate(-0.1, 0.16, 0.3);
    const rack = new THREE.BoxGeometry(0.1, 0.02, 0.3).translate(0, 0.77, 0.5);
    const mesh = new THREE.Mesh(mergeGeometries([rack, leg]));
    const parent = new THREE.Group().add(mesh);
    const stand = standOutOf(mesh)!;
    expect(lowest(mesh)).toBeCloseTo(0.76, 3);
    expect(lowest(stand.root)).toBeCloseTo(0.01, 3);
    stand.step(true, 2);
    expect(lowest(parent)).toBeGreaterThan(0.2);
  });
});
