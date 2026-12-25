// Jumping to a point of the map: where one lands, on the real terrain and streets.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { jumpSpot, vehicleFits, type Land, type Ride } from '../../src/cheats/spots';
import { roomOf } from '../../src/cheats/vehicles';
import type { TileData } from '../../src/core/types';
import { G_ALL, G_BUILDING, Physics, RAPIER, groups, initPhysics } from '../../src/player/physics';
import { kindOf } from '../../src/vehicles/kinds';
import { Water } from '../../src/vehicles/water';
import { RoadNetwork, makeBlocked } from '../../src/world/roads';
import { loadWorld, worldDir } from './helpers';

const world = loadWorld();
const data = world.manifest.tiles.map((t) => JSON.parse(readFileSync(join(worldDir(), 'tiles', t.id, 'data.json'), 'utf8')) as TileData);
const net = new RoadNetwork(data.flatMap((t) => t.roads), makeBlocked(data));
const water = new Water(data.flatMap((t) => t.water));
let physics: Physics;
let land: Land;
const car: Ride = { room: roomOf(kindOf('estate')) };

/** The middle of a long bridge of the road data, and a deck built there for the test. */
const bridge = data.flatMap((t) => t.roads).filter((r) => r.bridge && r.line.length >= 4 && (r.class === 'secondary' || r.class === 'primary' || r.class === 'tertiary' || r.class === 'residential'))
  .map((r) => ({ r, len: Math.hypot(r.line[2]! - r.line[0]!, r.line[3]! - r.line[1]!) })).sort((a, b) => b.len - a.len)[0];
const HIGH = 8;

beforeAll(async () => {
  await initPhysics();
  physics = new Physics();
  for (const t of world.tiles) physics.addTile(t);
  physics.setBounds(world.manifest.bounds, 30, 60);
  if (bridge) {
    const [ax, az, bx, bz] = bridge.r.line as [number, number, number, number];
    const mid = { x: (ax + bx) / 2, z: (az + bz) / 2 };
    const y = world.standAt(mid.x, mid.z)! + HIGH;
    const s = 12;
    const h = Math.hypot(bx - ax, bz - az);
    const [dx, dz] = [(bx - ax) / h, (bz - az) / h];
    // a square plate, larger than the bridge is wide
    const corner = (a: number, b: number): number[] => [mid.x + dx * a - dz * b, y, mid.z + dz * a + dx * b];
    const vertices = new Float32Array([corner(-s, -s), corner(s, -s), corner(s, s), corner(-s, s)].flat());
    const indices = new Uint32Array([0, 2, 1, 0, 3, 2, 0, 1, 2, 0, 2, 3]);
    physics.world.createCollider(RAPIER.ColliderDesc.trimesh(vertices, indices).setCollisionGroups(groups(G_BUILDING, G_ALL)));
    net.readStructures([{ vertices, indices }], world.standAt);
  }
  physics.step();
  land = { physics, groundAt: world.standAt, bounds: () => world.manifest.bounds, isWater: (x, z) => water.at(x, z) };
});

const roofed = (p: { x: number; y: number; z: number }) => physics.castRay(p.x, p.y + 0.5, p.z, 0, 1, 0, 120, G_BUILDING) !== null;
const jump = (x: number, z: number, ride: Ride | null = null, facing = 0) => jumpSpot(land, net, { x, z }, facing, ride);
const palace = { x: 98, z: -890 };

describe('jumping to a point of the map', () => {
  it('on foot on open ground: right there', () => {
    const s = jump(200, -905)!;
    expect(s).toMatchObject({ x: 200, z: -905 });
    expect(Math.abs(s.y - world.standAt(200, -905)!)).toBeLessThan(0.05);
  });

  it('a point in a house: the nearest street or path, never inside', () => {
    expect(roofed({ ...palace, y: world.standAt(palace.x, palace.z)! }), 'the point is in the palace').toBe(true);
    const s = jump(palace.x, palace.z)!;
    expect(roofed(s)).toBe(false);
    expect(net.nearestRoad(s.x, s.z, { for: 'foot', maxDistance: 5 })!.distance).toBeLessThan(0.5);
    const c = jump(palace.x, palace.z, car)!;
    expect(roofed(c)).toBe(false);
    const streets = net.roadSpots(palace.x, palace.z, { for: 'car', maxDistance: 200 }).length;
    console.log(`palace: ${streets} street spots within 200 m, the car stands ${Math.hypot(c.x - palace.x, c.z - palace.z).toFixed(0)} m away`);
    expect(net.nearestRoad(c.x, c.z, { for: streets ? 'car' : 'foot', maxDistance: 5 })!.distance).toBeLessThan(0.5);
  });

  it('a car stands along the street, the way it looked before', () => {
    for (const facing of [0, Math.PI]) {
      const s = jump(610, -600, car, facing)!;
      const road = net.nearestRoad(s.x, s.z, { for: 'car', maxDistance: 5 })!;
      expect(Math.abs(Math.sin(s.heading - road.heading))).toBeLessThan(0.05);
      expect(Math.cos(s.heading - facing)).toBeGreaterThanOrEqual(-0.001);
      expect(vehicleFits(land, s.x, s.z, s.y, s.heading, car.room)).not.toBeNull();
    }
  });

  it('a point in the water: on foot the bank, in a boat the water itself', () => {
    let wet: { x: number; z: number } | null = null;
    for (let x = 10; x < 990 && !wet; x += 6) for (let z = -990; z < -10 && !wet; z += 6) if (water.at(x, z) && (water.bank(x, z, 6)?.distance ?? 6) >= 6) wet = { x, z };
    expect(wet).not.toBeNull();
    const s = jump(wet!.x, wet!.z)!;
    expect(water.at(s.x, s.z)).toBe(false);
    expect(water.bank(s.x, s.z, 6), 'at the bank').not.toBeNull();
    const c = jump(wet!.x, wet!.z, car)!;
    expect(water.at(c.x, c.z)).toBe(false);
    const b = jump(wet!.x, wet!.z, { room: roomOf(kindOf('rowboat')), water })!;
    expect(water.at(b.x, b.z)).toBe(true);
    expect(Math.hypot(b.x - wet!.x, b.z - wet!.z)).toBeLessThan(3);
  });

  it.runIf(bridge)('a point on a bridge: on its deck, on foot and in a car', () => {
    const [ax, az, bx, bz] = bridge!.r.line as [number, number, number, number];
    const [x, z] = [(ax + bx) / 2, (az + bz) / 2];
    for (const ride of [null, car]) {
      const s = jump(x, z, ride)!;
      expect(Math.hypot(s.x - x, s.z - z)).toBeLessThan(1.5);
      expect(s.y - world.standAt(x, z)!).toBeCloseTo(HIGH, 1);
    }
  });

  it('anywhere in the area: never in a house, never in the water', () => {
    for (let x = 25; x < 1000; x += 75) {
      for (let z = -975; z < 0; z += 75) {
        for (const ride of [null, car]) {
          const s = jump(x, z, ride);
          expect(s, `${x} ${z}`).not.toBeNull();
          if (ride === null) expect(roofed(s!), `${x} ${z}`).toBe(false);
          expect(water.at(s!.x, s!.z) && s!.y - world.standAt(s!.x, s!.z)! < 1, `${x} ${z}`).toBe(false);
        }
      }
    }
  });
});
