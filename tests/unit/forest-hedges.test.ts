// Plants that come and go with their tile stand in the lists of the forest without disturbing the rest.
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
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

describe('a snapped tree', () => {
  it('tips over the way it was hit, stays down, leaves its neighbour alone and stands again with its tile', () => {
    const kinds = new Map([['fruit', { id: 'fruit', variants: [{ height: 6, crownRadius: 1, lods: [lod, lod, lod], triangles: [1, 1, 1], impostor: { row: 0, size: 6 }, camera: { trunkRadius: 0.4, crownFrom: 2, crownTo: 6, crownRadius: 1 } }] }]]) as unknown as Map<string, Species>;
    const tree = (x: number): TreePlacement => ({ species: 'fruit', variant: 0, x, y: 0, z: -12, rotation: 0.4, scale: 1, tint: [1, 1, 1] });
    const f = new Forest([], kinds, { color: null, normal: null, views: 1, rows: 1 } as unknown as Atlas, () => 0);
    const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 500);
    camera.updateMatrixWorld();
    f.addGroup('a', [tree(-2), tree(2)]);
    /** Where the tops of the trees are, from left to right. */
    const tops = (): THREE.Vector3[] => {
      f.refresh();
      f.update(camera);
      const mesh = f.children.find((m) => m.visible && (m as THREE.InstancedMesh).count === 2 && m.name !== 'far cards') as THREE.InstancedMesh;
      return [0, 1].map((i) => new THREE.Vector3(0, 6, 0).applyMatrix4(new THREE.Matrix4().fromArray(mesh.instanceMatrix.array, i * 16))).sort((a, b) => a.x - b.x);
    };
    for (const t of tops()) expect(t.y).toBeCloseTo(6);
    expect(f.fell(-2.5, -12, 1, 0), 'nobody stands there').toBe(false);
    expect(f.fell(-2, -12, -3, 0)).toBe(true);
    let now = performance.now();
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => (now += 5));
    for (let i = 0; i < 400; i++) (f.refresh(), f.update(camera));
    clock.mockRestore();
    const [left, right] = tops();
    expect(left!.y).toBeLessThan(1.5);
    expect(left!.x).toBeLessThan(-7);
    expect([right!.x, right!.y]).toEqual([expect.closeTo(2), expect.closeTo(6)]);
    f.removeGroup('a');
    f.addGroup('a', [tree(-2), tree(2)]);
    for (const t of tops()) expect(t.y).toBeCloseTo(6);
  });
});
