// Slides after the handbrake (LONG in src/player/car.ts), measured on a flat plate: longer than before on a dry road,
// over sooner on a wet one, no vehicle turns round, and without the handbrake nothing changes.
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { EASY, LONG, type CarControls } from '../../src/player/car';
import { FIXED_DT, G_ALL, Physics, RAPIER, groups, initPhysics } from '../../src/player/physics';
import { KINDS } from '../../src/vehicles/kinds';

const WET = 0.83; // asphalt with a film of water (src/world/weather/states.ts)
beforeAll(initPhysics);
afterEach(() => void (EASY.on = LONG.on = false));

interface Part {
  seconds: number;
  keys: CarControls;
}
/** Brings the vehicle to `kmh`, then drives the parts. Seconds beyond 10° of slide, the largest angle and the one at the end (degrees), km/h at the end. */
function drive(kind: string, kmh: number, long: boolean, grip: number, parts: Part[]): { seconds: number; most: number; end: number; kmh: number } {
  EASY.on = true;
  LONG.on = long;
  const physics = new Physics();
  physics.world.createCollider(RAPIER.ColliderDesc.cuboid(5000, 1, 5000).setTranslation(0, -1, 0).setCollisionGroups(groups(0x0001, G_ALL)));
  physics.step();
  const none = { x0: -5000, x1: 5000, z0: -5000, z1: 5000 };
  const car = KINDS.get(kind)!.make({ physics, groundAt: () => 0, water: () => null as never, bounds: () => none }, 0, 0, 0);
  car.gripAt = () => grip;
  let [seconds, most] = [0, 0];
  const step = (keys: CarControls | null): void => {
    car.fixedUpdate(keys, FIXED_DT);
    physics.step();
    car.afterStep(FIXED_DT);
  };
  for (let i = 0; i < 60; i++) step(null);
  for (let i = 0; i < 3000 && car.forwardSpeed() * 3.6 < kmh; i++) step({ throttle: 1, steer: 0, handbrake: false });
  for (const p of parts) {
    for (let t = 0; t < p.seconds; t += FIXED_DT) {
      step(p.keys);
      const slip = car.forwardSpeed() < 0 ? 180 : Math.abs(car.slipAngle()) * 57.3;
      most = Math.max(most, slip);
      if (slip > 10) seconds += FIXED_DT;
    }
  }
  const out = { seconds, most, end: Math.abs(car.slipAngle()) * 57.3, kmh: car.forwardSpeed() * 3.6 };
  physics.world.free();
  return out;
}
const pull: Part = { seconds: 0.5, keys: { throttle: 0, steer: 1, handbrake: true } };
const away: Part = { seconds: 3, keys: { throttle: 1, steer: 0, handbrake: false } };
const held: Part = { seconds: 3, keys: { throttle: 1, steer: 1, handbrake: false } };

describe('slides after the handbrake', () => {
  for (const kind of ['estate', 'hatch', 'sport', 'gt_track']) {
    it(`${kind}: clearly longer on a dry road, and caught`, () => {
      const [was, now] = [false, true].map((long) => drive(kind, 70, long, 1, [pull, away]));
      expect(now!.seconds).toBeGreaterThan(was!.seconds * 1.4);
      expect(now!.seconds).toBeLessThan(1.8);
      expect(now!.end).toBeLessThan(3);
      expect(now!.kmh).toBeGreaterThan(was!.kmh - 12);
    });
  }
  for (const kind of ['estate', 'sport', 'van', 'bus', 'proto_silver', 'flat_twelve']) {
    it(`${kind}: the key held into the bend, dry and wet, turns nothing round`, () => {
      const kmh = kind === 'van' || kind === 'bus' ? 50 : 70;
      for (const grip of [1, WET]) expect(drive(kind, kmh, true, grip, [pull, held]).most, `grip ${grip}`).toBeLessThan(65);
    });
    it(`${kind}: without the handbrake as firm as before, by key and by stick`, () => {
      for (const grip of [1, WET]) {
        for (const stick of [false, true]) {
          const keys = { throttle: 1, steer: 1, handbrake: false, ...(stick && { stick }) };
          const [was, now] = [false, true].map((long) => drive(kind, 60, long, grip, [{ seconds: 3, keys }]).most);
          expect(now, `grip ${grip}, ${stick ? 'stick' : 'key'}`).toBeLessThan(was! + 2);
        }
      }
    });
  }
  it('a wet road: the slide ends by itself when the wheel is straight', () => {
    expect(drive('sport', 70, true, WET, [pull, away]).end).toBeLessThan(5);
  });
});
