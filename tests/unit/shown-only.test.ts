// The walks that leave out what is hidden (src/world/shown-only.ts).
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { placeShown, shownWalk } from '../../src/world/shown-only';

const box = (x: number, parent: THREE.Object3D): THREE.Mesh => {
  const m = new THREE.Mesh();
  m.position.x = x;
  parent.add(m);
  return m;
};
const at = (o: THREE.Object3D): number => o.matrixWorld.elements[12]!;

describe('placing what shows', () => {
  it('is right in the picture in which a part comes back, although its parent moved meanwhile', () => {
    const scene = new THREE.Scene();
    const car = new THREE.Group();
    const door = new THREE.Group();
    scene.add(car.add(door));
    const handle = box(1, door);
    handle.matrixAutoUpdate = false;
    handle.updateMatrix();
    placeShown(scene);
    expect(at(handle)).toBe(1);
    door.visible = false;
    car.position.x = 10;
    placeShown(scene);
    expect(at(handle)).toBe(1); // left out
    door.visible = true;
    placeShown(scene);
    expect(at(handle)).toBe(11);
  });

  it('keeps every level of a part that chooses while it is drawn', () => {
    const scene = new THREE.Scene();
    const lod = new THREE.LOD();
    const [near, far] = [new THREE.Mesh(), new THREE.Mesh()];
    lod.addLevel(near, 0).addLevel(far, 50);
    far.visible = false;
    lod.position.x = 7;
    scene.add(lod);
    placeShown(scene);
    expect([at(near), at(far)]).toEqual([7, 7]);
  });

  it('gives the same places as three.js, bones and cameras too', () => {
    const scene = new THREE.Scene();
    const root = new THREE.Group();
    root.position.set(1, 2, 3);
    root.rotation.y = 0.4;
    scene.add(root);
    const bone = new THREE.Bone();
    bone.position.y = 2;
    const skin = new THREE.SkinnedMesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial());
    skin.add(bone);
    skin.bind(new THREE.Skeleton([bone]));
    const camera = new THREE.PerspectiveCamera();
    camera.position.z = 5;
    root.add(skin, camera);
    root.position.x = 4;
    placeShown(scene);
    const got = [bone.matrixWorld, skin.bindMatrixInverse, camera.matrixWorldInverse].map((m) => m.toArray());
    scene.updateMatrixWorld(true);
    expect(got).toEqual([bone.matrixWorld, skin.bindMatrixInverse, camera.matrixWorldInverse].map((m) => m.toArray()));
  });
});

describe('looking for new things', () => {
  it('sees all that shows in every picture, and the hidden parts in turn', () => {
    const scene = new THREE.Scene();
    const shown = box(0, scene);
    const parts = Array.from({ length: 12 }, () => {
      const g = new THREE.Group();
      g.visible = false;
      g.position.x = 3;
      scene.add(g);
      for (let i = 0; i < 99; i++) box(1, g);
      return g;
    });
    const walk = shownWalk();
    const met = new Set<THREE.Object3D>();
    const picture = (): number => {
      let n = 0;
      walk(scene, (o) => (n++, met.add(o)));
      return n;
    };
    expect(picture()).toBe(2 + 400);
    expect(met.has(shown)).toBe(true);
    picture();
    picture();
    for (const g of parts) for (const o of g.children) {
      expect(met.has(o)).toBe(true);
      expect(at(o)).toBe(4); // placed as well
    }
  });

  it('places what shows on the same walk, and looks once at each thing, also below a figure and a part that chooses late', () => {
    const scene = new THREE.Scene();
    const car = new THREE.Group();
    car.position.x = 5;
    const skin = new THREE.SkinnedMesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial());
    const hat = box(1, skin);
    const lod = new THREE.LOD();
    const far = box(2, lod);
    far.visible = false;
    scene.add(car.add(skin, lod));
    const door = box(3, car);
    const met: THREE.Object3D[] = [];
    const walk = shownWalk();
    walk(scene, (o) => met.push(o));
    expect(new Set(met)).toEqual(new Set([scene, car, skin, hat, lod, far, door]));
    expect(met).toHaveLength(7);
    expect([hat, far, door].map(at)).toEqual([6, 7, 8]);
  });
});
