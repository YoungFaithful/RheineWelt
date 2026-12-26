// Rain and snow at the player's tyres, on a flat plate: what the sky takes from the grip reaches both axles, the
// steering help and the brakes; the tail does not come round; a dry road drives as before.
import { beforeAll, describe, expect, it } from 'vitest';
import { CAR, EASY, type Car, type CarControls } from '../../src/player/car';
import { FIXED_DT, G_ALL, Physics, RAPIER, groups, initPhysics } from '../../src/player/physics';
import { KINDS } from '../../src/vehicles/kinds';
import { WeatherSim } from '../../src/world/weather/sim';
import { gripFactor, type WeatherState } from '../../src/world/weather/states';

beforeAll(initPhysics);

/** Written before the code: the share of the dry grip the sky leaves at a spot, and how much of the loss arrives (0 … 1). */
type Wet = Car & { weatherAt?: (x: number, z: number) => number };
const strength = (CAR as { weatherGrip?: number }).weatherGrip;

const share = (state: WeatherState): number => {
  const sky = new WeatherSim(() => 0.5);
  sky.set(state, true);
  return gripFactor('asphalt', sky.now);
};

/** From 70 km/h; degrees turned and of slide, the front wheels' largest angle before a slide, metres, grip of the wheels (front, rear). */
function drive(kind: string, sky: number, keys: CarControls, seconds: number) {
  EASY.on = true;
  const physics = new Physics();
  physics.world.createCollider(RAPIER.ColliderDesc.cuboid(5000, 1, 5000).setTranslation(0, -1, 0).setCollisionGroups(groups(0x0001, G_ALL)));
  physics.step();
  const car: Wet = KINDS.get(kind)!.make({ physics, groundAt: () => 0, water: () => null as never, bounds: () => ({ x0: -5000, x1: 5000, z0: -5000, z1: 5000 }) }, 0, 0, 0);
  car.weatherAt = () => sky;
  const step = (c: CarControls | null): void => {
    car.fixedUpdate(c, FIXED_DT);
    physics.step();
    car.afterStep(FIXED_DT);
  };
  for (let i = 0; i < 60; i++) step(null);
  const grip = [0, 2].map((i) => car.vehicle.wheelFrictionSlip(i)!);
  const v = 70 / 3.6;
  car.body.setLinvel({ x: 0, y: 0, z: -v }, true);
  let [turned, slide, wheel, last] = [0, 0, 0, car.heading()];
  for (let t = 0; t < seconds && car.forwardSpeed() > 0.8; t += FIXED_DT) {
    step(keys.throttle < 0 ? keys : { ...keys, throttle: car.forwardSpeed() < v ? 1 : 0 });
    const h = car.heading();
    turned += Math.atan2(Math.sin(h - last), Math.cos(h - last));
    last = h;
    slide = Math.max(slide, Math.abs(car.slipAngle()));
    if (t < 0.6) wheel = Math.max(wheel, Math.abs(car.steer));
  }
  const p = car.position();
  physics.world.free();
  EASY.on = false;
  return { turned: turned * 57.3, slide: slide * 57.3, wheel, metres: Math.hypot(p.x, p.z), front: grip[0]!, rear: grip[1]! };
}
const bend: CarControls = { throttle: 1, steer: 1, handbrake: false };
const brake: CarControls = { throttle: -1, steer: 0, handbrake: false };

describe('rain and snow at the tyres', () => {
  it('one number says how much of it arrives', () => {
    expect(strength).toBeGreaterThanOrEqual(0.5);
    expect(strength).toBeLessThanOrEqual(1);
  });

  for (const kind of ['estate', 'sport', 'muscle_v8', 'flat_twelve', 'van', 'bus']) {
    it(`${kind}: less grip, a wider bend, a longer way to stop, and no spin`, () => {
      const [dry, rain, snow] = [1, share('rain'), share('snow')].map((sky) => ({ sky, ...drive(kind, sky, bend, 2.5), stop: drive(kind, sky, brake, 25).metres }));
      for (const wet of [rain!, snow!]) {
        expect(wet.front / dry!.front).toBeCloseTo(1 - (strength ?? 1) * (1 - wet.sky), 2);
        expect(wet.rear).toBeLessThan(dry!.rear * 0.97);
        expect(wet.rear / dry!.rear).toBeLessThanOrEqual(wet.front / dry!.front + 0.01);
      }
      expect(rain!.turned).toBeLessThan(dry!.turned * 0.9);
      expect(snow!.turned).toBeLessThan(dry!.turned * 0.75);
      expect(rain!.slide).toBeLessThan(dry!.slide + 12);
      expect(snow!.slide).toBeLessThan(dry!.slide + 20);
      expect(rain!.wheel).toBeLessThan(dry!.wheel * 0.93); // the helping hand asks for what the wet road can give
      expect(rain!.stop).toBeGreaterThan(dry!.stop * 1.1);
      expect(snow!.stop).toBeGreaterThan(dry!.stop * 1.4);
    });
  }
});
