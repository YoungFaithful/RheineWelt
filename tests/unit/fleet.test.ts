// Several vehicles at once: every kind finds room, stands there, and the door that is nearest counts.
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { boatSpot, vehicleFits, vehicleSpot, type Land } from '../../src/cheats/spots';
import { roomOf, vehicleKinds } from '../../src/cheats/vehicles';
import type { WaterShape } from '../../src/core/types';
import { Fleet } from '../../src/player/fleet';
import { FIXED_DT, G_ALL, G_CAR, RAPIER, groups, initPhysics } from '../../src/player/physics';
import { kindOf, waysOut } from '../../src/vehicles/kinds';
import { ArticulatedBus } from '../../src/vehicles/truck';
import { drawn } from '../../src/vehicles/view';
import { Ground } from './vehicles/ground';

beforeAll(initPhysics);

const LAKE = [{ id: 'lake', kind: 'water', rings: [[20, -60, 60, -60, 60, 60, 20, 60]] }] as unknown as WaterShape[];
const landOf = (g: Ground): Land => ({ physics: g.physics, groundAt: g.groundAt, bounds: () => g.bounds, isWater: (x, z) => g.water.at(x, z) });
const me = { x: 0, y: 0, z: 0 };

describe('room for every kind', () => {
  it.each(vehicleKinds().map((k) => [k.id, k] as const))('%s: a free spot, stands there upright', (_id, k) => {
    const g = new Ground(LAKE);
    g.block(0, 2, -9, 4, 2, 1); // a wall straight ahead
    const land = landOf(g);
    const spot = k.group === 'boat' ? boatSpot(land, g.water, me, roomOf(k)) : vehicleSpot(land, me, 0, roomOf(k), [me]);
    expect(spot).not.toBeNull();
    if (k.group === 'boat') expect(g.water.at(spot!.x, spot!.z)).toBe(true);
    const c = g.make(k.id, spot!.x, spot!.z, spot!.heading);
    g.run(c, 2, null);
    const p = c.position();
    expect(c.upY()).toBeGreaterThan(0.97);
    expect(Math.hypot(p.x - spot!.x, p.z - spot!.z), 'was not pushed away').toBeLessThan(0.3);
    if (k.group !== 'boat') expect(vehicleFits(land, spot!.x, spot!.z, 0, spot!.heading, roomOf(k)), 'taken now').toBeNull();
  });

  it('no boat without water', () => {
    const g = new Ground();
    expect(boatSpot(landOf(g), g.water, me, roomOf(kindOf('rowboat')))).toBeNull();
  });

  it('the rear part of the bus lies inside the room it asks for', () => {
    const g = new Ground();
    const bus = g.make<ArticulatedBus>('bus', 0, 0, 0);
    const room = roomOf(kindOf('bus'));
    const end = (z: number) => g.physics.world.intersectionWithShape({ x: 0, y: 1.5, z }, { x: 0, y: 0, z: 0, w: 1 }, new RAPIER.Cuboid(1, 0.5, 0.05), undefined, groups(G_ALL, G_CAR)) !== null;
    expect(end(room.z + room.behind! - 0.3)).toBe(true);
    expect(end(room.z + room.behind! + 0.3)).toBe(false);
    bus.dispose();
  });
});

describe('fleet', () => {
  const view = () => drawn({ body: new THREE.Group() });

  it('takes the vehicle whose door is nearest, hands it over, and removes one for good', () => {
    const g = new Ground(LAKE);
    const fleet = new Fleet(() => 0);
    const add = (id: string, kind: string, x: number, z: number) => fleet.list.push({ id, car: g.make(kind, x, z), view: view() });
    add('car', 'hatch', 0, 0);
    add('bike', 'bicycle', 3, 0);
    add('far', 'van', 0, 30);
    expect(fleet.nearest({ x: 2.4, y: 0, z: 0 })?.parked.id).toBe('bike');
    expect(fleet.nearest({ x: -1.5, y: 0, z: 0 })?.parked.id).toBe('car');
    expect(fleet.nearest({ x: 0, y: 0, z: 14 })).toBeNull();
    expect(fleet.nearest({ x: 0, y: 7, z: 0 }), 'another level').toBeNull();
    const bodies = g.physics.world.bodies.len();
    expect(fleet.release('bike')?.id).toBe('bike');
    expect(fleet.nearest({ x: 2.4, y: 0, z: 0 })?.parked.id, 'the next one').toBe('car');
    expect(g.physics.world.bodies.len(), 'the released one lives on').toBe(bodies);
    expect(fleet.remove('car')).toBe(true);
    expect(g.physics.world.bodies.len()).toBe(bodies - 1);
    expect(fleet.remove('nobody')).toBe(false);
  });

  it('parked vehicles of all kinds stand still together, and are drawn where they stand', () => {
    const g = new Ground(LAKE);
    const fleet = new Fleet(() => 0);
    const land = landOf(g);
    for (const k of vehicleKinds()) {
      const s = k.group === 'boat' ? boatSpot(land, g.water, me, roomOf(k))! : vehicleSpot(land, me, 0, roomOf(k), [me], 90)!;
      expect(s, k.id).not.toBeNull();
      fleet.list.push({ id: k.id, car: g.make(k.id, s.x, s.z, s.heading), view: view() });
    }
    const before = fleet.list.map(({ car }) => ({ ...car.position() }));
    for (let i = 0; i < 5 / FIXED_DT; i++) {
      fleet.before(FIXED_DT);
      g.physics.step();
      fleet.after(FIXED_DT);
    }
    fleet.render(1, FIXED_DT);
    fleet.list.forEach(({ id, car, view: v }, i) => {
      const p = car.position();
      expect(Math.hypot(p.x - before[i]!.x, p.z - before[i]!.z), id).toBeLessThan(0.35);
      expect(car.upY(), id).toBeGreaterThan(0.97);
      expect(Math.hypot(v.root.position.x - p.x, v.root.position.z - p.z), id).toBeLessThan(0.1);
    });
    // each can be left where it stands
    for (const { id, car } of fleet.list) expect(waysOut(kindOf(id), car).length, id).toBeGreaterThan(3);
  });
});
