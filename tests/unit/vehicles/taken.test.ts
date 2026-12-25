// What the player takes out of the street is what he drives: the model stays, and it drives, stands and has doors like the others.
import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { kindOfModel } from '../../../src/player/parked';
import { initPhysics } from '../../../src/player/physics';
import { KINDS as TRAFFIC } from '../../../src/traffic/kinds';
import { KINDS, STREET_KINDS, isKind, kindOf, vehicleList } from '../../../src/vehicles/kinds';
import { Ground, kmh } from './ground';

const models = join(import.meta.dirname, '../../../public/models');
const read = (p: string): never => JSON.parse(readFileSync(join(models, p), 'utf8')) as never;
const parked = Object.keys((read('vehicles/parked.json') as { models: object }).models);
const pack = (read('manifest.json') as { vehicles: Record<string, { file: string; wheels?: string[] }> }).vehicles;
/** Made in code, for the street and for the player by the same shapes. */
const CODE: Record<string, string> = { bus_12m: 'bus_12m', bus_18m: 'bus' };
const street = [...new Set([...parked, ...TRAFFIC.map((k) => k.id), 'streifenwagen', 'bicycle_city'])];

beforeAll(initPhysics);

describe('a taken vehicle', () => {
  it.each(street)('%s: the model before and after is the same, and its file is there', (model) => {
    const kind = kindOfModel(model);
    expect(isKind(kind), kind).toBe(true);
    expect(model === 'bicycle_city' ? 'bicycle_city' : kindOf(kind).profile.model).toBe(model);
    expect(existsSync(join(models, pack[model]!.file)), pack[model]!.file).toBe(true);
    if (model !== 'bicycle_city') expect(pack[model]!.wheels).toHaveLength(4);
  });
  it.each(Object.entries(CODE))('%s becomes %s', (model, kind) => {
    expect(kindOfModel(model)).toBe(kind);
    expect(isKind(kind)).toBe(true);
  });
  it('is in no list of what one can buy or call by cheat; jobs find taxi and buses by their kind', () => {
    for (const id of STREET_KINDS.keys()) {
      expect(KINDS.has(id)).toBe(false);
      expect(vehicleList().some((v) => v.id === id)).toBe(false);
      expect(kindOf(id).id).toBe(id);
    }
    expect(kindOfModel('car_taxi')).toBe('taxi');
    expect(kindOf('taxi').name).toMatch(/taxi/i);
  });
  it.each([...STREET_KINDS.keys()])('%s: stands on four wheels, pulls away, steers and stops', (id) => {
    const g = new Ground();
    const c = g.make(id);
    expect(c.wheelsOnGround()).toBe(4);
    expect(c.upY()).toBeGreaterThan(0.999);
    expect(Math.abs(c.position().y - c.rideHeight), 'the tyres touch').toBeLessThan(0.03);
    g.run(c, 20, { throttle: 1 }, () => kmh(c) > 50);
    expect(kmh(c)).toBeGreaterThan(50);
    const h = c.heading();
    g.run(c, 2, { throttle: 0.2, steer: 0.5 });
    expect(Math.abs(c.heading() - h)).toBeGreaterThan(0.2);
    expect(c.upY()).toBeGreaterThan(0.9);
    g.run(c, 8, { throttle: -1 }, () => c.forwardSpeed() < 0.5);
    expect(c.forwardSpeed()).toBeLessThan(0.5);
    c.dispose();
  });
  it('the small ones are lighter and slower than the hatch of the menu is quick', () => {
    const top = (id: string): number => kindOf(id).profile.maxSpeed;
    expect(top('car_small_b')).toBeLessThan(top('hatch'));
    expect(top('bus_12m')).toBeLessThan(top('car_van_a'));
    expect(kindOf('car_small_b').profile.mass).toBeLessThan(kindOf('hatch').profile.mass);
  });
});
