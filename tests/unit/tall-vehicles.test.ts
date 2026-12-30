import * as THREE from 'three';
import { beforeEach, expect, it, vi } from 'vitest';

const on = vi.hoisted(() => ({ tall: true }));
vi.mock('../../src/core/switches', async (original) => {
  const real = await original<typeof import('../../src/core/switches')>();
  return { ...real, isOn: (name: Parameters<typeof real.isOn>[0]) => (name === 'tallBySize' ? on.tall : real.isOn(name)) };
});

const box = (): THREE.Object3D => new THREE.Mesh(new THREE.BoxGeometry(2, 3, 7), new THREE.MeshStandardMaterial({ name: 'paint' }));

/** Is a vehicle in full at each of these distances, one picture after the other? */
async function fullAt(id: string, metres: readonly number[]): Promise<boolean[]> {
  const { TrafficView } = await import('../../src/traffic/view');
  const { KINDS, LORRIES } = await import('../../src/traffic/kinds');
  const { carsInFull, nearCars } = await import('../../src/world/near-cars');
  const kind = [...KINDS, ...LORRIES].find((k) => k.id === id)!;
  const view = new TrafficView(new THREE.Scene(), 10);
  (view as unknown as { add(k: unknown, n: THREE.Object3D, f: THREE.Object3D): void }).add(kind, box(), box());
  const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.1, 1000); // looks north
  nearCars.metres = carsInFull(camera.projectionMatrix.elements[5]!, 1080, 40);
  const v = { id: 1, kind, x: 0, y: 0, z: 0, pitch: 0, heading: 0, rolled: 0, steer: 0, braking: false, turning: 0, hidden: false, colour: '#ffffff' };
  return metres.map((z) => {
    v.z = -z;
    view.update([v] as never, camera, 0.02);
    return view.stats.near === 1;
  });
}

beforeEach(() => vi.resetModules());

it('a lorry keeps its full shape until it is as small in the picture as a car is then', async () => {
  on.tall = true;
  expect(await fullAt('lorry', [90, 70, 40])).toEqual([false, true, true]);
  expect(await fullAt('car_hatch_a', [40, 30])).toEqual([false, true]);
});

it('a little to and fro at the border changes nothing', async () => {
  on.tall = true;
  expect(await fullAt('lorry', [78, 76, 78, 76, 78, 82, 78])).toEqual([false, true, true, true, true, false, false]);
});

it('without the switch every vehicle goes by the distance of a car', async () => {
  on.tall = false;
  expect(await fullAt('lorry', [70, 40, 30])).toEqual([false, false, true]);
});
