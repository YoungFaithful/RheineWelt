// The helping hand at the wheel (EASY in src/player/car.ts), measured on a flat plate without a town:
// a key tap, a slalom of taps and a held full lock at 100, 150 and 200 km/h.
import { beforeAll, describe, expect, it } from 'vitest';
import { Car, EASY } from '../../src/player/car';
import { KINDS } from '../../src/vehicles/kinds';
import { FIXED_DT, G_ALL, Physics, RAPIER, groups, initPhysics } from '../../src/player/physics';

let physics: Physics;
beforeAll(async () => {
  await initPhysics();
  physics = new Physics();
  physics.world.createCollider(RAPIER.ColliderDesc.cuboid(20000, 0.5, 20000).setTranslation(0, -0.5, 0).setFriction(1).setCollisionGroups(groups(0x0001, G_ALL)));
  physics.step();
});

type Keys = (t: number) => number;
/** Drives `kind` at `kmh` with the keys of `steer` (−1, 0, 1 by time) for `seconds`; the worst slide angle, how far it turned, and the slide at the end. */
function run(kind: string, kmh: number, steer: Keys, seconds: number, stick = false): { slide: number; turned: number; end: number } {
  EASY.on = true;
  const car = new Car(physics, () => 0, 0, 0, 0, KINDS.get(kind)!.profile);
  for (let f = 0; f < 1 / FIXED_DT; f++) (car.fixedUpdate(null, FIXED_DT), physics.step(), car.afterStep(FIXED_DT));
  const v = kmh / 3.6;
  car.body.setLinvel({ x: 0, y: 0, z: -v }, true); // heading 0 looks along −z
  let [slide, turned, last] = [0, 0, car.heading()];
  for (let t = 0; t < seconds; t += FIXED_DT) {
    car.fixedUpdate({ throttle: car.forwardSpeed() < v ? 1 : 0, steer: steer(t), handbrake: false, ...(stick && { stick: true }) }, FIXED_DT);
    physics.step();
    car.afterStep(FIXED_DT);
    slide = Math.max(slide, Math.abs(car.slipAngle()));
    const h = car.heading();
    turned += Math.abs(Math.atan2(Math.sin(h - last), Math.cos(h - last)));
    last = h;
  }
  const end = Math.abs(car.slipAngle());
  physics.world.removeVehicleController(car.vehicle);
  physics.world.removeRigidBody(car.body);
  EASY.on = false;
  return { slide, turned, end };
}

const tap: Keys = (t) => (t > 0.5 && t < 0.65 ? 1 : 0);
const slalom: Keys = (t) => (t % 1.6 < 0.15 ? 1 : t % 1.6 > 0.8 && t % 1.6 < 0.95 ? -1 : 0);
const hold: Keys = (t) => (t > 0.5 ? 1 : 0);

describe('steering with the helping hand', () => {
  for (const kind of ['estate', 'suv_turbo', 'gt_track', 'saloon_v8'] as const) {
    it(`${kind}: taps keep the car in line, a held key does not spin it`, () => {
      for (const kmh of [100, 150, 200]) {
        const rows = ([['tap', tap, 3], ['slalom', slalom, 6.4], ['hold', hold, 3.5]] as const).map(([name, keys, s]) => ({ name, now: run(kind, kmh, keys, s) }));
        for (const { name, now } of rows) {
          expect(now.slide, `${kind} ${kmh} ${name}`).toBeLessThan(name === 'hold' ? 0.3 : 0.12); // no spin; taps hardly slide
          if (name !== 'hold') expect(now.end).toBeLessThan(0.03); // straight again
        }
        // a tap is a lane change: the nose turns a little, not a quarter of a circle
        expect(rows[0]!.now.turned).toBeLessThan(0.6);
        expect(rows[0]!.now.turned).toBeGreaterThan(0.004);
      }
    });
  }

  it('a stick: a little of it holds a bend neatly, more turns in more, all of it lets the tail go', () => {
    for (const kind of ['estate', 'gt_track', 'suv_turbo']) {
      // as the pad hands it over: a share of the stick's way, less a quarter at the car's top speed (src/player/pad.ts)
      const top = KINDS.get(kind)!.profile.maxSpeed;
      const pad = (share: number, kmh: number): Keys => (t) => (t > 0.5 ? share * (1 - 0.25 * Math.min(1, kmh / 3.6 / top)) : 0);
      const at = (share: number): Keys => pad(share, 110);
      const [little, half, fine, full] = [0.25, 0.5, 0.7, 1].map((share) => run(kind, 110, at(share), 3.5, true));
      const town = [40, 55, 70, 90].map((kmh) => run(kind, kmh, pad(1, kmh), 3.5, true));
      expect(town[2]!.slide).toBeGreaterThan(0.12); // the tail comes at town speed too
      expect(little!.turned).toBeGreaterThan(0.05);
      expect(half!.turned).toBeGreaterThan(little!.turned * 1.5); // in between is in between
      expect(fine!.turned).toBeGreaterThan(half!.turned * 1.15);
      expect(fine!.slide).toBeLessThan(0.1); // within the grip: no slide
      expect(full!.slide).toBeGreaterThan(fine!.slide * 1.5); // beyond it: the tail comes
    }
  });
});
