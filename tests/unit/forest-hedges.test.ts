// Plants that come and go with their tile stand in the lists of the forest without disturbing the rest.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Forest, type Atlas, type TreePlacement } from '../../src/world/vegetation/forest';
import type { Species } from '../../src/world/vegetation/foliage';

const lod = [{ geometry: new THREE.BoxGeometry(), material: new THREE.MeshLambertMaterial() }];
const species = new Map([['hedge', { id: 'hedge', variants: [{ height: 1.5, lods: [lod, lod, lod], triangles: [1, 1, 1], camera: { halfDepth: 0.4, top: 1.5 } }] }]]) as unknown as Map<string, Species>;
const piece = (x: number): TreePlacement => ({ species: 'hedge', variant: 0, x, y: 0, z: -10, rotation: 0, scale: 1, spread: 1, along: 1, tint: [1, 1, 1] });

describe('plants by tile', () => {
  it('are drawn while they are there, and their room is used again', () => {
    const f = new Forest([piece(0)], species, { color: null, normal: null, views: 1, rows: 1 } as unknown as Atlas, () => 0);
    const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 500);
    camera.updateMatrixWorld();
    const seen = (): number => {
      f.refresh();
      f.update(camera);
      return f.drawn.near;
    };
    expect(seen()).toBe(1);
    for (let k = 0; k < 4; k++) {
      f.addGroup('a', [piece(1), piece(2)]);
      expect(seen()).toBe(3);
      f.addGroup('b', [piece(3), piece(4)]);
      expect(seen()).toBe(5);
      f.removeGroup('a');
      expect(seen()).toBe(3);
      f.removeGroup('b');
      expect(seen()).toBe(1);
    }
  });

  it('take long lists only as long as they stand there', () => {
    const f = new Forest([], species, { color: null, normal: null, views: 1, rows: 1 } as unknown as Atlas, () => 0);
    const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 500);
    camera.updateMatrixWorld();
    const many = Array.from({ length: 700 }, (_, i) => piece((i % 9) - 4));
    const numbers = (): number => (f as unknown as { poses: Float32Array }).poses.length / 5;
    f.addGroup('a', many);
    f.update(camera);
    expect(f.drawn.near).toBe(700);
    const [mesh] = f.children.filter((o) => o.name === 'hedge/0:0') as THREE.InstancedMesh[];
    expect(mesh!.count).toBe(700);
    expect(mesh!.instanceMatrix.count).toBeGreaterThanOrEqual(700);
    const most = numbers();
    for (let k = 0; k < 5; k++) {
      f.removeGroup('a');
      f.addGroup('b', many);
      f.removeGroup('b');
      f.addGroup('a', many);
    }
    expect(numbers()).toBe(most);
  });

  it('keep lists for what is in the picture, and stand as they were placed', () => {
    const f = new Forest([], species, { color: null, normal: null, views: 1, rows: 1 } as unknown as Atlas, () => 0);
    const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 500);
    camera.updateMatrixWorld();
    const away = Array.from({ length: 2000 }, (_, i) => ({ ...piece(0), x: 3000 + (i % 50), z: 3000 }));
    const here = { ...piece(0), rotation: 0.7, spread: 1.3 };
    f.addGroup('far away', away);
    f.addGroup('here', [here]);
    f.update(camera);
    expect(f.drawn.near).toBe(1);
    const [mesh] = f.children.filter((o) => o.name === 'hedge/0:0') as THREE.InstancedMesh[];
    expect(mesh!.instanceMatrix.count).toBeLessThan(1000);
    const [is, should] = [new THREE.Matrix4(), new THREE.Matrix4()];
    mesh!.getMatrixAt(0, is);
    should.compose(new THREE.Vector3(here.x, here.y, here.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.7), new THREE.Vector3(here.along ?? here.scale * 1.3, here.scale, here.scale * 1.3));
    is.elements.forEach((v, i) => expect(v).toBeCloseTo(should.elements[i]!, 4));
  });
});
