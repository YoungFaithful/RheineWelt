// Street kit and parked cars that come and go with their tile: lists, solids and what has fallen.
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import type { ObjectCollision } from '../../src/core/types';
import { Knocks } from '../../src/player/knock';
import { Physics, RAPIER, initPhysics } from '../../src/player/physics';
import { InstanceLayer, type LayerItem, type LayerModel } from '../../src/world/dressing/layer';
import { Surface, SurfaceMap } from '../../src/world/dressing/surface-map';

const item = (id: string, x: number, model = 'post'): LayerItem => ({ id, model, matrix: new THREE.Matrix4().makeTranslation(x, 0, -10), data: [x] });
const models = (): Map<string, LayerModel> => {
  const part = { geometry: new THREE.BoxGeometry(), material: new THREE.MeshBasicMaterial() };
  const model: LayerModel = { levels: [{ parts: [part], to: 100, shadow: 'both' }], caster: part.geometry, radius: 1 };
  return new Map([['post', model], ['sign', model]]);
};
const camera = (): THREE.PerspectiveCamera => {
  const c = new THREE.PerspectiveCamera(60, 1, 0.1, 500);
  c.updateMatrixWorld();
  c.updateProjectionMatrix();
  return c;
};
const drawn = (l: InstanceLayer): number[] => {
  const mesh = l.group.children.find((o) => o.name === 'post:0') as THREE.InstancedMesh;
  return Array.from({ length: mesh.count }, (_, i) => mesh.instanceMatrix.array[i * 16 + 12]!).sort((a, b) => a - b);
};

describe('copies tile by tile', () => {
  it('are seen from reveal on, grow without losing any, and go with their tile', () => {
    const l = new InstanceLayer('test', models(), { name: 'iData', size: 1 });
    const c = camera();
    l.add('a', [item('a0', 0), item('a1', 1)]);
    l.update(c);
    expect(l.stats.drawn).toBe(0);
    l.reveal('a');
    l.update(c);
    expect(drawn(l)).toEqual([0, 1]);
    l.add('b', [item('b0', 2), item('b1', 3), item('b2', 4)]); // more than there was room for
    l.reveal('b');
    l.update(c);
    expect(drawn(l)).toEqual([0, 1, 2, 3, 4]);
    expect(l.stats).toMatchObject({ copies: 5, meshes: 2 });
    l.remove('a');
    l.update(c);
    expect(drawn(l)).toEqual([2, 3, 4]);
    expect(l.has('a0')).toBe(false);
    for (let k = 0; k < 5; k++) {
      l.add('a', [item('a0', 0), item('a1', 1)]);
      l.reveal('a');
      l.remove('a');
    }
    expect(l.stats).toMatchObject({ copies: 3, meshes: 2 });
    l.remove('b');
    l.update(c);
    expect(l.stats.drawn).toBe(0);
  });
});

describe('solids tile by tile', () => {
  beforeAll(initPhysics);
  const bin: ObjectCollision = { id: 'bin', x: 0, y: 0, z: 0, rotation: 0, shape: { kind: 'box', half: [0.25, 0.5, 0.25], centre: [0, 0.5, 0] }, knock: 'loose', mass: 14, light: true };
  it('come with addThings, go with detachTile; a fallen one goes too and stands again', () => {
    const p = new Physics();
    const knocks = new Knocks(p, () => undefined);
    p.onStep = knocks;
    const car = p.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0, 0.6, 1.2).setGravityScale(0));
    p.world.createCollider(RAPIER.ColliderDesc.cuboid(0.8, 0.5, 0.9).setMass(1200).setCollisionGroups(((0x0008 << 16) | 0xffff) >>> 0), car);
    const before = p.world.colliders.len();
    for (let k = 0; k < 2; k++) {
      p.openTile('t');
      p.addThings('t', [bin]);
      expect(p.object('bin')).toBe(bin);
      p.refreshQueries();
      expect(knocks.state().fallen).toEqual([]);
      car.setTranslation({ x: 0, y: 0.6, z: 1.4 }, true);
      car.setLinvel({ x: 0, y: 0, z: -10 }, true);
      for (let i = 0; i < 5; i++) p.step();
      expect(knocks.state().fallen).toEqual(['bin']);
      p.discard(p.detachTile('t'));
      expect(knocks.state().fallen).toEqual([]);
      expect(p.object('bin')).toBeNull();
      expect(p.world.colliders.len()).toBe(before);
    }
    p.addThings('gone', [bin]);
    expect(p.object('bin'), 'no tile, no thing').toBeNull();
    p.free();
  });
});

describe('the map of what the ground is made of', () => {
  it('keeps neighbouring cells apart', () => {
    const m = new SurfaceMap({ x0: 0, x1: 300, z0: 0, z1: 300 }) as unknown as { set(i: number, j: number, s: Surface): void; at(x: number, z: number): Surface };
    m.set(511, 3, Surface.lane);
    m.set(512, 3, Surface.track);
    m.set(510, 3, Surface.kerb);
    m.set(511, 3, Surface.path);
    expect([510, 511, 512, 513].map((i) => m.at((i + 0.5) / 4, 3.5 / 4))).toEqual([Surface.kerb, Surface.path, Surface.track, Surface.none]);
  });
});
