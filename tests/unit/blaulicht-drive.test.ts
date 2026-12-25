// The patrol car on the real street graph, and an officer on foot.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { TileData } from '../../src/core/types';
import { CarMover, FootMover, OFFICER } from '../../src/game/blaulicht/movers';
import { RoadNetwork } from '../../src/world/roads';
import { loadWorld, rng, worldDir } from './helpers';

const { manifest } = loadWorld();
const dir = worldDir();
const tiles = manifest.tiles.map((t) => join(dir, 'tiles', t.id, 'data.json')).filter(existsSync).map((f) => JSON.parse(readFileSync(f, 'utf8')) as TileData);
const net = new RoadNetwork(tiles.flatMap((t) => t.roads));
const b = manifest.bounds;

describe('patrol car', () => {
  it('keeps its lane at speed on 150 random drives, needs one turning circle at most in a hairpin, and arrives', () => {
    const r = rng(7);
    const spot = () => net.nearestRoad(b.x0 + r() * (b.x1 - b.x0), b.z0 + r() * (b.z1 - b.z0), { for: 'car', maxDistance: 400 })!;
    let fast = 0;
    let slow = 0;
    let drives = 0;
    for (let k = 0; k < 150; k++) {
      // The planner begins and ends where a car can really get to (startGap, endGap), so a patrol
      // enters at the first point of its way, never at the point asked for.
      const p = net.route(spot(), spot(), { for: 'car' })?.points;
      if (!p || p.length < 4) continue;
      drives++;
      const car = new CarMover(p[0]!.x, p[0]!.z, r() * 6.28);
      car.follow(p);
      let t = 0;
      while (!car.arrived && t < 400) {
        car.update(1 / 30, { cruise: 13.9, room: 100 });
        t += 1 / 30;
        expect(car.speed).toBeLessThanOrEqual(13.91);
        if (t < 12) continue; // it may have to turn round first
        if (car.speed > 8) fast = Math.max(fast, car.offWay());
        else slow = Math.max(slow, car.offWay());
      }
      expect(car.arrived, `drive ${k}`).toBe(true);
      const end = p[p.length - 1]!;
      expect(Math.hypot(car.x - end.x, car.z - end.z), `drive ${k}`).toBeLessThan(4);
    }
    expect(drives).toBeGreaterThan(100);
    expect(fast, 'metres beside the lane above 8 m/s').toBeLessThan(3.5);
    expect(slow, 'turning circle').toBeLessThan(9.6);
  });

  it('stops before whatever is in front of it', () => {
    const car = new CarMover(0, 0, 0);
    car.follow([{ x: 0, z: 0 }, { x: 0, z: -300 }]);
    let wall = 0;
    for (let i = 0; i < 900; i++) {
      car.update(1 / 30, { cruise: 30, room: 150 + car.z - 1.5 });
      wall = Math.max(wall, -car.z);
    }
    expect(wall).toBeLessThan(150);
    expect(car.speed).toBeLessThan(0.3);
  });
});

describe('officer on foot (5.8 m/s is the sprint of the player)', () => {
  /** Both run along an empty road; does he get within reach? */
  const race = (start: number, kind: 'young' | 'older', factor = 1): boolean => {
    const o = new FootMover(0, 0, 0, kind);
    o.speed = 5;
    for (let t = 0, z = -start; t < 60; t += 0.05, z -= 5.8 * factor * 0.05) {
      o.update(0.05, { x: 0, z }, o.running, 1, () => true, () => null);
      if (Math.hypot(o.x, o.z - z) < 2) return true;
    }
    return false;
  };
  it('8 m ahead is enough, 3 m is not; good shoes help', () => {
    expect(race(8, 'young')).toBe(false);
    expect(race(3, 'young')).toBe(true);
    expect(race(3, 'young', 1.12)).toBe(false);
    expect(race(3, 'older')).toBe(false);
  });
  it('is out of breath after 15 s and gets it back', () => {
    const o = new FootMover(0, 0, 0);
    const run = (s: number, want: number) => {
      for (let i = 0; i < s * 20; i++) o.update(0.05, { x: 0, z: -1e4 }, want, 1, () => true, () => null);
    };
    run(16, 9);
    expect(o.running).toBe(OFFICER.young.tired);
    run(20, 1.5);
    expect(o.running).toBe(OFFICER.young.fast);
  });
  it('goes round a wall', () => {
    const free = (ax: number, az: number, bx: number, bz: number) => !(az > -5 !== bz > -5 && Math.abs(ax + ((bx - ax) * (-5 - az)) / (bz - az)) < 4);
    const o = new FootMover(0, 0, 0);
    for (let i = 0; i < 400 && Math.hypot(o.x, o.z + 12) > 1.2; i++) o.update(0.05, { x: 0, z: -12 }, 4, 1, free, () => null);
    expect(Math.hypot(o.x, o.z + 12)).toBeLessThan(1.3);
  });
});
