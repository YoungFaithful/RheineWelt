// Get on, move, get off on the real ground, for every kind: the person ends up on something solid, not in
// a wall, not in the water, not below the floor; the same rules as Player.exitVehicle, without the picture.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { WaterShape } from '../../../src/core/types';
import type { Car, CarControls } from '../../../src/player/car';
import { floorNear } from '../../../src/player/floor';
import { FIXED_DT, Physics, initPhysics } from '../../../src/player/physics';
import { Walker } from '../../../src/player/walker';
import type { Helicopter } from '../../../src/vehicles/helicopter';
import { KINDS, doorDistance, waysOut, type VehicleKind } from '../../../src/vehicles/kinds';
import { Water } from '../../../src/vehicles/water';
import { loadWorld, worldDir } from '../helpers';

const world = loadWorld();
const { groundAt } = world.field;
const full = world.manifest.tiles.length > 3;
let physics: Physics;
let water: Water;

beforeAll(async () => {
  await initPhysics();
  physics = new Physics();
  for (const t of world.tiles) physics.addTile(t);
  physics.setBounds(world.manifest.bounds, 30, 50);
  physics.step();
  water = new Water(world.manifest.tiles.flatMap((t) => (JSON.parse(readFileSync(join(worldDir(), 'tiles', t.id, 'data.json'), 'utf8')) as { water: WaterShape[] }).water));
});

function run(c: Car, seconds: number, controls: Partial<CarControls> | null, until?: () => boolean): void {
  for (let i = 0; i < seconds / FIXED_DT; i++) {
    c.fixedUpdate(controls && { throttle: 0, steer: 0, handbrake: false, ...controls }, FIXED_DT);
    physics.step();
    c.afterStep(FIXED_DT);
    if (until?.()) return;
  }
}

/** Stands the person at the first free way out, lets him stand for a second and returns his height above what is solid there. */
function stepOff(k: VehicleKind, c: Car, raised = false): { x: number; y: number; z: number; above: number; again: number } | null {
  const floor = c.position().y - c.rideHeight;
  const nearY = raised ? floor : k.group === 'boat' ? floor + 0.4 : undefined;
  const w = new Walker(physics, groundAt, () => world.manifest.bounds, 215, -880, 0);
  const spot = waysOut(k, c).find((s) => w.fits(s.x, s.z, nearY) && (raised || !water.at(s.x, s.z)));
  if (!spot) return null;
  w.place(spot.x, spot.z, 0, nearY);
  for (let i = 0; i < 60; i++) {
    w.fixedUpdate({ x: 0, z: 0, run: false, jump: false }, FIXED_DT);
    physics.step();
  }
  const { x, y, z } = w.curr;
  w.setEnabled(false);
  return { x, y, z, above: y - (raised ? floorNear(physics, x, z, floor)! : groundAt(x, z)!), again: doorDistance(k, c, w.curr) };
}

const alive: Car[] = [];
afterEach(() => alive.splice(0).forEach((c) => c.dispose())); // also when a test failed: it would stand in the way of the next

function made(k: VehicleKind, w: Parameters<VehicleKind['make']>[0], x: number, z: number, heading: number): Car {
  const c = k.make(w, x, z, heading);
  alive.push(c);
  return c;
}

describe.skipIf(!full)('on the real ground', () => {
  it.each([...KINDS.values()].filter((k) => k.group !== 'boat' && k.group !== 'air').map((k) => [k.id, k] as const))('%s: on, across the square at the Schloss, off', (_id, k) => {
    const c = made(k, { physics, groundAt, water: () => water, bounds: () => world.manifest.bounds }, 215, -893, -Math.PI / 2);
    run(c, 1, null);
    const x = c.position().x;
    let up = 1;
    run(c, 4, { throttle: 0.6 }, () => ((up = Math.min(up, c.upY())), c.position().x > 232));
    run(c, 6, { throttle: 0, handbrake: true });
    const off = stepOff(k, c);
    expect(c.position().x - x).toBeGreaterThan(4);
    expect(up).toBeGreaterThan(0.95);
    expect(c.recoveries).toBe(0);
    expect(off).not.toBeNull();
    expect(Math.abs(off!.above)).toBeLessThan(0.1);
    expect(off!.again, 'can get on again').toBeLessThan(0);
  });

  it.each(['rowboat', 'motorboat'])('%s: across the long pond, ashore only at the bank', (id) => {
    const k = KINDS.get(id)!;
    const c = made(k, { physics, groundAt, water: () => water, bounds: () => world.manifest.bounds }, 88, -470, 0);
    run(c, 1, null);
    expect(stepOff(k, c), 'not in the middle').toBeNull();
    run(c, 60, { throttle: 1, steer: 0.35 }, () => (water.bank(c.position().x, c.position().z)?.distance ?? 9) < 1.3);
    run(c, 2, { handbrake: true });
    const off = stepOff(k, c);
    expect(off).not.toBeNull();
    expect(water.at(off!.x, off!.z)).toBe(false);
    expect(Math.abs(off!.above)).toBeLessThan(0.1);
    expect(off!.again).toBeLessThan(0);
  });

  it('helicopter: up from the square, down on a real flat roof, off onto the roof', () => {
    const k = KINDS.get('helicopter')!;
    const c = made(k, { physics, groundAt, water: () => water, bounds: () => world.manifest.bounds }, 225, -893, 0) as Helicopter;
    run(c, 20, { rise: 1 }, () => c.position().y > 70);
    expect(c.position().y).toBeGreaterThan(70);
    expect(c.landed()).toBe(false);
    c.placeUpright(940, -782, 0, 51.6);
    run(c, 8, { rise: 1 }, () => c.position().y > 65);
    run(c, 4, {});
    run(c, 40, { rise: -1 }, () => c.landed());
    expect(c.landed()).toBe(true);
    const off = stepOff(k, c, true);
    expect(off).not.toBeNull();
    expect(off!.y).toBeGreaterThan(51);
    expect(Math.abs(off!.above)).toBeLessThan(0.1);
  });
});
