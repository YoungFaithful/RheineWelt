// Grass keeps inside its lawn, follows the streets as they are drawn, and thins out without a hard end; cars keep their full model while they are large.
import * as THREE from 'three';
import { expect, it } from 'vitest';
import { carsInFull } from '../../src/world/near-cars';
import { Cover, StreetCover } from '../../src/world/street-cover';
import { GRASS, Grass, type GrassWorld } from '../../src/world/vegetation/grass';

const plate = (x0: number, z0: number, x1: number, z1: number, y = (_x: number) => 0): THREE.BufferGeometry => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([x0, y(x0), z0, x1, y(x1), z0, x1, y(x1), z1, x0, y(x0), z1], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
};

it('street cover: hard wins over green, heights of a verge run evenly, a tile goes as a whole', () => {
  const c = new StreetCover();
  c.paint('a', plate(-3, -3, 3, 3, (x) => 40 + x * 0.1), [0, 3], Cover.green);
  c.paint('a', plate(1, -3, 5, 3), [0, 3], Cover.hard);
  expect([c.at(-1, 0), c.at(0.9, 0), c.at(1.1, 0), c.at(4.9, 0), c.at(5.1, 0)]).toEqual([Cover.green, Cover.green, Cover.hard, Cover.hard, Cover.none]);
  for (const x of [-2.2, -0.13, 0.4]) expect(c.greenHeight(x, 0.3)).toBeCloseTo(40 + x * 0.1, 1);
  c.forget('a');
  expect(c.at(-1, 0)).toBe(Cover.none);
  expect(c.greenHeight(0, 0)).toBeNull();
});

it('no blade stands outside the lawn, and near the border they are low', () => {
  const lawn = (x: number, z: number): boolean => Math.hypot(x, z) < 6;
  const world: GrassWorld = { heightAt: () => 0, groundAt: (x, z) => (lawn(x, z) ? 'lawn' : 'none'), color: new THREE.Texture(), colorScale: new THREE.Vector2(1, 1), colorOffset: new THREE.Vector2() };
  const camera = new THREE.PerspectiveCamera(60, 1.6, 0.1, 500);
  camera.position.set(0, 1.7, 0);
  camera.rotation.x = -1.2;
  camera.updateMatrixWorld();
  const grass = new Grass(world);
  grass.update(camera);
  expect(grass.drawn.instances).toBeGreaterThan(3000);
  let [near, low] = [0, 0];
  for (const mesh of grass.children as THREE.Mesh<THREE.InstancedBufferGeometry>[]) {
    const at = mesh.geometry.getAttribute('aPos').array;
    for (let i = 0; i < mesh.geometry.instanceCount; i++) {
      const r = Math.hypot(at[i * 4]!, at[i * 4 + 2]!);
      expect(r).toBeLessThan(6.1);
      if (r < 5.8) continue;
      near++;
      if (at[i * 4 + 3]! < 0.09) low++;
    }
  }
  expect(low).toBe(near);
  expect(GRASS.edge).toBeLessThan(1);
});

it('cars: full model up to 40 drawn pixels, never farther than the quality allows', () => {
  const zoom = 1 / Math.tan((62 * Math.PI) / 360);
  expect(carsInFull(zoom, 1080, 60)).toBeCloseTo(32.6, 0);
  expect(carsInFull(zoom, 2160, 40)).toBe(40);
});
