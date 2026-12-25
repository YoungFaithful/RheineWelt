// What traffic and people are told of the player's vehicle: as long as it is solid, the jointed bus with its rear part.
import { beforeAll, describe, expect, it } from 'vitest';
import { Physics, initPhysics } from '../../../src/player/physics';
import { boxesOf } from '../../../src/vehicles/boxes';
import { kindOf } from '../../../src/vehicles/kinds';
import { SOLIDS } from '../../../src/vehicles/solids';
import { ArticulatedBus } from '../../../src/vehicles/truck';
import { Car } from '../../../src/player/car';

beforeAll(initPhysics);

describe('the player\'s vehicle as boxes', () => {
  it('the jointed bus: two, one behind the other, 18 m in all, also when it stands across', () => {
    const bus = new ArticulatedBus(new Physics(), () => 0, 10, 20, 1.2, kindOf('bus').profile);
    const [front, rear, ...more] = boxesOf(bus);
    expect(more).toEqual([]);
    const [fx, fz] = [-Math.sin(1.2), -Math.cos(1.2)];
    const along = (b: { x: number; z: number }): number => (b.x - 10) * fx + (b.z - 20) * fz;
    expect((front!.x - 10) * fz - (front!.z - 20) * fx).toBeCloseTo(0, 5);
    expect((rear!.x - 10) * fz - (rear!.z - 20) * fx).toBeCloseTo(0, 1);
    const long = along(front!) + front!.halfLength - (along(rear!) - rear!.halfLength);
    expect(long).toBeGreaterThan(16.5);
    expect(long).toBeLessThan(18.5);
    expect(rear!.heading).toBeCloseTo(1.2, 2);
  });

  it('a car: from the first to the last of what is solid', () => {
    const car = new Car(new Physics(), () => 0, 0, 0, 0, kindOf('estate').profile);
    const [b, ...more] = boxesOf(car);
    expect(more).toEqual([]);
    const z = SOLIDS.estate!.flat().map((q) => q[0]);
    expect(b!.z - b!.halfLength).toBeCloseTo(Math.min(...z), 5);
    expect(b!.z + b!.halfLength).toBeCloseTo(Math.max(...z), 5);
  });
});
