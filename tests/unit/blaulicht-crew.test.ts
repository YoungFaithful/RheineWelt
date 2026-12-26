// The police who are out, together with the rules, on the real streets but without houses
// (everybody sees everything within reach): do they come, catch, and go home, and is nobody run into?
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { TileData } from '../../src/core/types';
import { Crew, touches, type Entry, type Orders, type Quarry, type Report } from '../../src/game/blaulicht/crew';
import { Pursuit, type PursuitEvent, type Stage } from '../../src/game/blaulicht/rules';
import { sightRange } from '../../src/game/blaulicht/sight';
import { RoadNetwork } from '../../src/world/roads';
import { loadWorld, rng, worldDir } from './helpers';

const { manifest } = loadWorld();
const net = new RoadNetwork(
  manifest.tiles.map((t) => join(worldDir(), 'tiles', t.id, 'data.json')).filter(existsSync).flatMap((f) => (JSON.parse(readFileSync(f, 'utf8')) as TileData).roads),
);
const entries: Entry[] = [{ x: 359, z: -998, seconds: 5 }, { x: 462, z: -998, seconds: 8 }];
const make = (sees = true) =>
  new Crew({ roads: net, bounds: manifest.bounds, standAt: () => 0, random: rng(3), body: { sees: () => sees, walks: () => true, floorAt: () => 0, underRoof: () => false } }, entries);

const quarry = (x: number, z: number, o: Partial<Quarry> = {}): Quarry => ({ x, y: 0, z, heading: 0, speed: 0, inVehicle: false, lit: false, parked: false, hidden: false, ...o });

/** Rules and crew together, like the game does it. */
function play(seconds: number, q: Quarry, move: (q: Quarry, dt: number, t: number) => void, stage: Stage = 3, sees = true) {
  const crew = make(sees);
  const p = new Pursuit();
  p.begin(stage, stage);
  const dt = 1 / 30;
  let r: Report | null = null;
  let hit = false;
  let most = 0;
  const events: (PursuitEvent & { t: number })[] = [];
  let t = 0;
  for (; t < seconds; t += dt) {
    move(q, dt, t);
    const mode: Orders['mode'] = p.phase === 'jagd' ? 'chase' : p.phase === 'suche' ? 'search' : 'leave';
    r = crew.update(dt, q, { mode, at: p.search ?? p.last ?? q, radius: p.search?.radius ?? 40, cars: stage >= 4 ? 2 : 1, blocks: false, bike: false, sky: stage === 5 });
    p.update(dt, { x: q.x, z: q.z, inVehicle: q.inVehicle, aerger: 0, witnessDistance: 0, witnessSees: false, seen: r.seen, coming: r.coming, matches: true, slip: false, fleeing: false, held: r.held });
    events.push(...p.take().map((e) => ({ ...e, t })));
    const units = crew.units();
    most = Math.max(most, units.filter((u) => u.kind === 'car').length);
    for (const u of units) {
      if (u.kind !== 'car') continue;
      const near = q.inVehicle ? touches(q, u) : Math.hypot(u.x - q.x, u.z - q.z) < 1.3;
      if (near && Math.abs(u.speed) > 0.3) hit = true;
    }
    if (p.phase === 'ruhe' && crew.out === 0) break;
  }
  return { events, hit, most, crew, p, t, caught: events.find((e) => e.type === 'caught') };
}

describe('patrol cars and people in the street', () => {
  it('the station is kilometres away: a car comes from some streets off, not from there', () => {
    const crew = new Crew({ roads: net, bounds: manifest.bounds, standAt: () => 0, random: rng(3), body: { sees: () => true, walks: () => true, floorAt: () => 0, underRoof: () => false } }, [{ x: 454, z: -4000, seconds: 200 }]);
    const q = quarry(454, -700);
    let first: { x: number; z: number; t: number } | null = null;
    for (let t = 0; t < 60 && !first; t += 1 / 30) {
      crew.update(1 / 30, q, { mode: 'go', at: q, radius: 60, cars: 1, blocks: false, bike: false, sky: false });
      const u = crew.units()[0];
      if (u) first = { x: u.x, z: u.z, t };
    }
    expect(first!.t).toBeLessThan(15);
    const d = Math.hypot(first!.x - q.x, first!.z - q.z);
    expect(d).toBeGreaterThan(195);
    expect(d).toBeLessThan(500);
  });

  it('a hundred people step out before a patrol car, near and far: none is touched, and it drives on after them', () => {
    const crew = make();
    const at = net.nearestRoad(454, -800, { for: 'car' })!;
    const q = quarry(at.x + 70, at.z); // not in their way
    const random = rng(4);
    let [tried, nearest, fastest, wait, left] = [0, 9, 0, 0, 0];
    let p: { x: number; z: number } | null = null;
    for (let t = 0; t < 1800 && tried < 100; t += 1 / 30) {
      const target = { x: 454 + Math.sin(t / 40) * 60, z: -800 + Math.cos(t / 40) * 160 };
      crew.update(1 / 30, q, { mode: 'patrol', at: target, radius: 320, cars: 1, blocks: false, bike: false, sky: false });
      const u = crew.units().find((k) => k.kind === 'car');
      if (!u) continue;
      fastest = Math.max(fastest, u.speed);
      const [fx, fz] = [-Math.sin(u.heading), -Math.cos(u.heading)];
      if (p) {
        const [dx, dz] = [p.x - u.x, p.z - u.z];
        nearest = Math.min(nearest, Math.hypot(Math.max(0, Math.abs(dx * fx + dz * fz) - 2.35), Math.max(0, Math.abs(dz * fx - dx * fz) - 0.95)));
        if ((left -= 1 / 30) < 0) [p, wait] = [null, 1.5];
      } else if ((wait -= 1 / 30) < 0 && u.speed > 5) {
        const [f, s] = [2.35 + 0.8 + random() * 14, (random() - 0.5) * 2];
        p = { x: u.x + fx * f - fz * s, z: u.z + fz * f + fx * s };
        left = 3;
        tried++;
      }
      crew.people = p ? [p] : [];
    }
    expect(tried).toBe(100);
    expect(fastest).toBeGreaterThan(8);
    expect(nearest).toBeGreaterThan(0.28);
  });
});

describe('the crew', () => {
  it('somebody takes a patrol car: not while it drives; the officer gets out, another car comes, and he is gone once out of sight', () => {
    const crew = make();
    const at = net.nearestRoad(454, -800, { for: 'car' })!;
    const q = quarry(at.x + 4, at.z);
    const go = (mode: Orders['mode'], seconds: number, until = (): boolean => false): void => {
      for (let t = 0; t < seconds && !until(); t += 1 / 30) crew.update(1 / 30, q, { mode, at: q, radius: 40, cars: 1, blocks: false, bike: false, sky: false });
    };
    const car = () => crew.units().find((u) => u.kind === 'car');
    go('go', 60, () => (car()?.speed ?? 0) > 5);
    const { id } = car()!;
    expect(crew.take(id, { x: 0, z: 0 })).toBe(false);
    go('watch', 120, () => car()?.speed === 0);
    const c = car()!;
    const beside = { x: c.x - Math.cos(c.heading) * 1.6, z: c.z + Math.sin(c.heading) * 1.6 };
    expect(crew.take(id, beside)).toBe(true);
    expect(crew.take(id, beside)).toBe(false);
    expect(car()).toBeUndefined();
    expect(crew.units().filter((u) => u.kind === 'foot').length).toBe(1);
    go('chase', 60, () => !!car());
    expect(car()!.id).not.toBe(id);
    q.x += 400;
    go('leave', 200, () => crew.units().length === 0);
    expect(crew.units()).toEqual([]);
  });

  it('comes from the entry road, takes hold of somebody who stands still, and drives home', () => {
    const at = net.nearestRoad(454, -800, { for: 'car' })!;
    const r = play(300, quarry(at.x + 4, at.z), () => {});
    expect(r.caught).toMatchObject({ stage: 3, gaveUp: false });
    expect(r.hit, 'never run into').toBe(false);
    expect(r.crew.out, 'gone home').toBe(0);
  });

  it('boxes in a car that has stopped, without touching it', () => {
    const at = net.nearestRoad(454, -760, { for: 'car' })!;
    for (const stage of [3, 4] as const) {
      const r = play(300, quarry(at.x, at.z, { inVehicle: true, heading: at.heading }), () => {}, stage);
      expect(r.caught, `stage ${stage}`).toBeDefined();
      expect(r.hit).toBe(false);
      expect(r.most).toBeLessThanOrEqual(stage === 4 ? 2 : 1);
    }
  });

  it('follows a car that drives on for a minute and catches it only when it stops', () => {
    const from = net.nearestRoad(454, -780, { for: 'car' })!;
    const way = net.route(from, { x: 480, z: -160 }, { for: 'car' })!.points;
    let i = 0;
    const r = play(300, quarry(from.x, from.z, { inVehicle: true }), (q, dt) => {
      const next = way[i + 1];
      q.speed = next ? 11 : 0;
      if (!next) return;
      const d = Math.hypot(next.x - q.x, next.z - q.z);
      q.heading = Math.atan2(-(next.x - q.x), -(next.z - q.z));
      if (d < 11 * dt) i++;
      q.x -= Math.sin(q.heading) * Math.min(d, 11 * dt);
      q.z -= Math.cos(q.heading) * Math.min(d, 11 * dt);
    });
    expect(r.caught).toBeDefined();
    expect(way.length - 1, 'only at the end of his way').toBe(i);
  });

  it('who cannot be seen is searched for and then left alone', () => {
    const r = play(400, quarry(454, -800), () => {}, 3, false);
    expect(r.caught).toBeUndefined();
    expect(r.events.map((e) => e.type)).toEqual(expect.arrayContaining(['lost', 'gone', 'escaped']));
    expect(r.crew.out).toBe(0);
  });

  it('the helicopter only comes at stage 5 and its light finds somebody in the open', () => {
    const crew = make();
    const q = quarry(454, -800);
    const orders: Orders = { mode: 'search', at: { x: 454, z: -790 }, radius: 40, cars: 0, blocks: false, bike: false, sky: true };
    let first = -1;
    let seen = false;
    for (let t = 0; t < 120; t += 1 / 30) {
      seen ||= crew.update(1 / 30, q, orders).seen;
      if (first < 0 && crew.units().some((u) => u.light?.on)) first = t;
    }
    expect(first, 'heard 10 s before').toBeGreaterThan(10);
    expect(seen).toBe(true);
  });
});

describe('on a motorway', () => {
  /** 1 km straight north; the player at 160 km/h, the patrol on the same way. */
  const road = { id: 'a', class: 'motorway', oneway: true, width: 11, line: [0, 0, 0, -1000] } as unknown as TileData['roads'][number];
  const pass = (ahead: number, heading: number, open: boolean): number => {
    const crew = new Crew({ roads: new RoadNetwork([road]), bounds: manifest.bounds, standAt: () => 0, random: rng(3), body: { sees: () => true, walks: () => true, floorAt: () => 0, underRoof: () => false } }, entries);
    const q = quarry(0, -100, { inVehicle: true, speed: 44.5, open });
    crew.place({ x: 3, z: -100 - ahead, heading });
    let seen = 0;
    for (let t = 0; t < 5; t += 1 / 30) {
      q.z -= 44.5 / 30;
      if (crew.update(1 / 30, q, { mode: 'patrol', at: { x: 0, z: -500 }, radius: 320, cars: 0, blocks: false, bike: false, sky: false }).seen) seen += 1 / 30;
    }
    return seen;
  };
  it('a patrol sees who races past it, whichever way it looks', () => {
    for (const [ahead, heading] of [[80, Math.PI], [120, Math.PI], [22, 0], [60, 0], [120, 0]] as const) expect(pass(ahead, heading, true), `${ahead} m ahead, heading ${heading.toFixed(1)}`).toBeGreaterThan(1);
  });
  it('with the eyes of the town the same passes would be over nearly before they have looked', () => {
    expect(pass(80, Math.PI, true)).toBeGreaterThan(pass(80, Math.PI, false) + 0.4);
  });
});

describe('how far a patrol car sees', () => {
  const t = { lit: false, parked: false };
  it.each([
    ['by day', { night: false, bad: false }, t, 60, 150],
    ['at night with the lights on', { night: true, bad: false }, { ...t, lit: true }, 60, 150],
    ['at night without', { night: true, bad: false }, t, 35, 35],
    ['in fog', { night: false, bad: true }, t, 25, 25],
    ['a parked car', { night: false, bad: false }, { ...t, parked: true }, 6, 6],
  ])('%s: in town and on a motorway', (_, c, target, town, open) => {
    expect([sightRange('car', c, target), sightRange('car', c, { ...target, open: true })]).toEqual([town, open]);
  });
});
