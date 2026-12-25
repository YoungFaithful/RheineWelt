// The camera behind the helicopter: back and wide when fast, a look down only when it comes down slowly and low.
import { beforeAll, expect, it } from 'vitest';
import { initPhysics } from '../../../src/player/physics';
import { AirCamera, VIEW } from '../../../src/vehicles/air/camera';
import type { Helicopter } from '../../../src/vehicles/helicopter';
import { Ground } from '../vehicles/ground';

beforeAll(initPhysics);

it('opens with the speed, looks down before the landing and level again on the ground', () => {
  const g = new Ground();
  const c = g.make<Helicopter>('helicopter', 0, 4000);
  c.agile = true;
  const cam = new AirCamera();
  let most = 0;
  const see = (): void => {
    cam.update(c, 1 / 60);
    most = Math.max(most, cam.down);
  };
  g.run(c, 10, { rise: 1 }, see);
  expect(most, 'taking off').toBe(0);
  g.run(c, 15, { throttle: 1 }, see);
  expect(cam.back).toBeGreaterThan(VIEW.back * 0.9);
  expect(cam.wide).toBeGreaterThan(VIEW.wide * 0.9);
  g.run(c, 12, {}, see);
  expect(cam.back).toBeLessThan(0.1);
  expect(most, 'high up').toBe(0);
  g.run(c, 40, { rise: -1 }, () => (see(), c.landed()));
  expect(most).toBeGreaterThan(VIEW.down * 0.7);
  g.run(c, 3, null, see);
  expect(cam.down).toBeLessThan(0.01);
});
