// Who wants a taxi and where to, and where people sit in buses and trams: the rules without a browser.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Roads } from '../../../src/game/street/jobs/addresses';
import { fareFrom, helloOf, type Place } from '../../../src/game/street/jobs/trips';
import { placesIn, seatsOf } from '../../../src/game/street/passengers/crowd';
import { farBuses } from '../../../src/traffic/stock/buses';
import { LENGTH } from '../../../src/traffic/stock/parts';

/** A town of streets every 100 m, all ways straight. */
const world = {
  bounds: { x0: -9000, x1: 9000, z0: -9000, z1: 9000 },
  nearestRoad: (x: number, z: number) => ({ id: 1, name: `Straße ${Math.round(x / 100)}`, x, z: Math.round(z / 100) * 100, heading: Math.PI / 2, width: 7, distance: Math.abs(z - Math.round(z / 100) * 100), class: 'residential' }),
  route: (a: { x: number; z: number }, b: { x: number; z: number }) => ({ points: [a, b], length: Math.hypot(a.x - b.x, a.z - b.z) * 1.2 }),
  roadSpots: () => [],
} as unknown as Roads;
const seeded = (n: number) => () => ((n = (n * 16807) % 2147483647) - 1) / 2147483646;
const places: Place[] = (['shop', 'doctor', 'pub', 'food', 'station', 'hotel'] as const).flatMap((why, i) =>
  Array.from({ length: 12 }, (_, k) => ({ id: `${why}${k}`, name: `${why} ${k}`, x: Math.cos(k + i) * (200 + k * 330), z: Math.sin(k + i) * (200 + k * 330), why })));

describe('taxi fares', () => {
  const many = (night: boolean) => {
    const random = seeded(7);
    return Array.from({ length: 200 }, () => fareFrom(world, { x: 0, z: 0 }, random, places, [], { night, wet: false })).filter((f) => f !== null);
  };
  it('somebody near, short hops and ways across town, one to three people, and a line for each', () => {
    const fares = many(false);
    expect(fares.length).toBeGreaterThan(150);
    for (const f of fares) expect(Math.hypot(f.pick.x, f.pick.z)).toBeLessThan(700);
    const metres = fares.map((f) => f.to.metres);
    expect(Math.min(...metres)).toBeLessThan(1500);
    expect(Math.max(...metres)).toBeGreaterThan(3000);
    expect(new Set(fares.map((f) => f.people))).toEqual(new Set([1, 2, 3]));
    expect(fares.every((f) => f.hello!.includes(f.to.label))).toBe(true);
  });
  it('at night to pubs and home, not to the doctor', () => {
    const ids = many(true).map((f) => f.id);
    expect(ids.some((i) => i.startsWith('pub'))).toBe(true);
    expect(ids.some((i) => i.startsWith('home'))).toBe(true);
    expect(ids.filter((i) => i.startsWith('doctor') || i.startsWith('shop'))).toEqual([]);
  });
  it('by default nobody names a real person, club or slogan', () => {
    const whys = ['shop', 'hair', 'doctor', 'sport', 'home'] as const;
    const said = whys.flatMap((why) => Array.from({ length: 40 }, (_, i) => helloOf({ name: 'X', why }, 1, false, () => i / 40)));
    expect(said.join()).toContain('Heimspiel!');
    expect(said.filter((t) => /Beckham|Schmidt|Fortuna|Geiz ist/.test(t))).toEqual([]);
  });
  it('a group says so', () => expect(helloOf({ name: 'Oper', why: 'show' }, 3, false, () => 0)).toContain('zu dritt'));
});

describe('seats', () => {
  it('at the windows of a bus on both sides, a seat apart, none in a door', () => {
    const list = placesIn(farBuses.bus!().glass as THREE.BufferGeometry, LENGTH.bus);
    for (const side of [1, -1]) {
      const zs = list.filter((p) => p.side === side).map((p) => p.z);
      expect(zs.length).toBeGreaterThan(5);
      zs.slice(1).forEach((z, i) => expect(z - zs[i]!).toBeGreaterThanOrEqual(0.79));
    }
    expect(Math.max(...list.map((p) => p.y))).toBeLessThan(1.4);
  });
  it('the bus one drives has a place for everybody: seats first, then the aisle', () => {
    const seats = seatsOf('bus_12m', 0);
    const first = seats.findIndex((s) => s.stands);
    expect(first).toBeGreaterThan(25);
    expect(seats.slice(first).every((s) => s.stands)).toBe(true);
    expect(seatsOf('bus', -3).length).toBeGreaterThan(50);
    expect(seatsOf('hatch', 0)).toEqual([]);
  });
});
