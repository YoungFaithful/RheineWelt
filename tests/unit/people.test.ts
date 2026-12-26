// The rules of the people: gait against speed, head, who is out where and when, sight, stepping
// aside, jumping clear of a car, ways on the pavement.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { CAST } from '../../src/people/cast';
import { gaitFor, gaitRate, HEAD, headTurn, type Gait } from '../../src/people/gait';
import { PeopleHour } from '../../src/people/hour';
import { BUDGET, LOOKS, pickPerson, sharesAt, wantedCount, Zones, type Zone } from '../../src/people/mix';
import { dangerFrom, outOfBox, runsInto, stepAside, type MovingBox } from '../../src/people/sense';
import { inSight, type Eye } from '../../src/people/sight';
import { makeWay, pointOnWay, reversed, trackFinder, type OnWay, type WayWorld } from '../../src/people/ways';
import type { RailLine, TileData } from '../../src/core/types';

const pack = JSON.parse(readFileSync('public/models/people/manifest.json', 'utf8')) as { figures: { id: string; speedScale: number }[] };
const inPack = new Set(pack.figures.map((f) => f.id));
/** The player's figure: clips_m at a speed scale of 0.9513. */
const TEEN = { walk: 1.4 * 0.9513, run: 4.01 * 0.9513, sprint: 5.84 * 0.9513 };

describe('gait', () => {
  it('uses the run at 4 m/s and the sprint at 5.8 m/s, both close to the recorded speed', () => {
    expect(gaitFor(4, 'walk', TEEN)).toBe('run');
    expect(gaitRate(4, 'run', TEEN)).toBeCloseTo(1.05, 1);
    expect(gaitFor(5.8, 'run', TEEN)).toBe('sprint');
    expect(gaitRate(5.8, 'sprint', TEEN)).toBeCloseTo(1.04, 1);
  });

  it('covers exactly the ground at every speed and never plays absurdly fast', () => {
    let gait: Gait = 'idle';
    for (let v = 0.2; v < 7.5; v += 0.05) {
      gait = gaitFor(v, gait, TEEN);
      if (gait === 'idle') throw new Error(`stands at ${v} m/s`);
      const rate = gaitRate(v, gait, TEEN);
      expect(rate * TEEN[gait]).toBeCloseTo(v, 6);
      expect(rate).toBeLessThan(1.6);
    }
    expect(gait).toBe('sprint');
  });

  it('does not flicker near a change of gait', () => {
    const v = TEEN.walk * 1.45;
    expect(gaitFor(v, 'walk', TEEN)).toBe('walk');
    expect(gaitFor(v, 'run', TEEN)).toBe('run');
  });
});

describe('head', () => {
  it('turns towards somebody beside, within its limits, and not to somebody behind', () => {
    expect(headTurn(-1, 0, -1, 0).yaw).toBeCloseTo(Math.PI / 4); // front left of somebody facing north
    expect(headTurn(1, 0, -1, 0).yaw).toBeCloseTo(-Math.PI / 4);
    expect(headTurn(-3, 0, 0, 0).yaw).toBe(HEAD.yaw);
    expect(headTurn(0, 0, 3, 0)).toEqual({ yaw: 0, pitch: 0 });
    expect(headTurn(0, 9, -1, 0).pitch).toBe(HEAD.pitch);
  });
});

describe('who is out', () => {
  it('names only figures of the pack', () => {
    for (const id of [...Object.values(CAST), ...Object.values(LOOKS).flat()]) expect(inPack.has(id), id).toBe(true);
  });

  const count = (zone: Zone, hour: number, group: string): number => {
    let seed = 1;
    const random = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
    let n = 0;
    for (let i = 0; i < 1000; i++) if (pickPerson(zone, hour, random).group === group) n++;
    return n / 1000;
  };

  it('mostly pupils at the school in the morning and at noon, few in the afternoon', () => {
    expect(count('school', 7.7, 'pupil')).toBeGreaterThan(0.6);
    expect(count('school', 13, 'pupil')).toBeGreaterThan(0.6);
    expect(count('school', 16, 'pupil')).toBeLessThan(0.1);
  });

  it('older people in the palace park', () => {
    expect(count('park', 15, 'senior')).toBeGreaterThan(0.35);
    expect(count('park', 15, 'senior')).toBeGreaterThan(count('station', 15, 'senior') * 2);
  });

  it('nobody under age and hardly anybody at all at night', () => {
    for (const zone of ['school', 'park', 'station', 'street'] as const) {
      expect(sharesAt(zone, 23).pupil).toBe(0);
      expect(wantedCount('high', zone, 23)).toBeLessThanOrEqual(8);
    }
  });

  it('never more than the budget', () => {
    for (const q of ['low', 'medium', 'high'] as const) for (const z of ['school', 'park', 'station', 'street'] as const) for (let h = 0; h < 24; h += 0.5) expect(wantedCount(q, z, h)).toBeLessThanOrEqual(BUDGET[q]);
    expect(wantedCount('medium', 'station', 16)).toBe(40);
  });

  it('knows the places from the map', () => {
    const square = (x: number, z: number, h: number): number[] => [x - h, z - h, x + h, z - h, x + h, z + h, x - h, z + h];
    const zones = new Zones([
      { areas: [{ id: 'a', kind: 'school_ground', rings: [square(500, 0, 50)] }, { id: 'b', kind: 'park', rings: [square(0, 0, 100)] }], points: [{ id: 'c', kind: 'station', x: 0, z: 1000 }] },
    ] as unknown as TileData[]);
    expect(zones.at(0, 0)).toBe('park');
    expect(zones.at(600, 0)).toBe('school');
    expect(zones.at(40, 1040)).toBe('station');
    expect(zones.at(300, 300)).toBe('street');
  });
});

describe('the hour the people go by', () => {
  it('follows the clock', () => {
    const h = new PeopleHour();
    h.follow(7.75, false);
    expect(h.now).toBe(7.75);
    h.ask({ preset: 'night', clock: true }); // the clock's own word changes nothing
    h.follow(18, false);
    expect(h.now).toBe(18);
  });

  it('without a clock it is afternoon or late evening, as asked', () => {
    const h = new PeopleHour();
    h.follow(null, false);
    expect(h.now).toBe(15.5);
    h.ask({ preset: 'night' });
    h.follow(null, false);
    expect(h.now).toBe(23);
    h.ask({ preset: 'day' });
    expect(h.now).toBe(15.5);
  });

  it('a cheat overrules the clock until its next part of the day, or until it is given back', () => {
    for (const end of [{ preset: 'dusk', clock: true }, { preset: 'day', back: true }] as const) {
      const h = new PeopleHour();
      h.ask({ preset: 'night' });
      h.follow(15.6, false);
      expect(h.now).toBe(23);
      h.ask(end);
      h.follow(16.5, false);
      expect(h.now).toBe(16.5);
    }
  });

  it('stands still while a race runs, and catches up afterwards', () => {
    const h = new PeopleHour();
    h.follow(15.5, false);
    h.follow(23.5, true);
    expect(h.now).toBe(15.5);
    h.follow(23.5, false);
    expect(h.now).toBe(23.5);
  });
});

describe('sight', () => {
  const eye: Eye = { x: 0, y: 1.6, z: 0, dx: 0, dy: 0, dz: -1, half: 0.8 };
  it('nobody may come or go inside the picture', () => {
    expect(inSight(eye, 0, 0, -50, 140)).toBe(true);
    expect(inSight(eye, 30, 0, -40, 140)).toBe(true);
    expect(inSight(eye, 0, 0, 50, 140)).toBe(false);
    expect(inSight(eye, 0, 0, 4, 140)).toBe(true); // right behind the camera: the shadow, a quick turn
    expect(inSight(eye, 0, 0, -150, 140)).toBe(false); // too far to be drawn
  });
});

describe('stepping aside', () => {
  it('makes room for somebody straight ahead, to the right', () => {
    expect(stepAside({ ahead: 2, side: 0, along: -1.3 }, 1.3)).toBeGreaterThan(0.6);
  });
  it('goes to the free side', () => {
    expect(stepAside({ ahead: 1.5, side: 0.3, along: -1.3 }, 1.3)).toBeLessThan(0);
    expect(stepAside({ ahead: 1.5, side: -0.3, along: 0 }, 1.3)).toBeGreaterThan(0);
  });
  it('ignores people beside, behind and far off', () => {
    expect(stepAside({ ahead: 2, side: 1.2, along: 0 }, 1.3)).toBe(0);
    expect(stepAside({ ahead: -1, side: 0, along: 0 }, 1.3)).toBe(0);
    expect(stepAside({ ahead: 9, side: 0, along: -1.3 }, 1.3)).toBe(0);
    expect(stepAside({ ahead: 2, side: 0, along: 1.3 }, 1.3)).toBe(0); // same pace
  });
});

describe('cars', () => {
  const car = (kmh: number, more: Partial<MovingBox> = {}): MovingBox => ({ x: 0, z: 0, heading: 0, speed: kmh / 3.6, halfWidth: 0.9, halfLength: 2, ...more });

  it.each([30, 60, 100])('at %i km/h there is time to get clear before the bumper arrives', (kmh) => {
    // the first moment the danger is seen, coming from far off
    for (const side of [0, 0.4, -0.8]) {
      for (let d = 80; d > 0; d -= 0.2) {
        const danger = dangerFrom(car(kmh), side, -d);
        if (!danger) continue;
        expect(danger.metres / 4.4).toBeLessThan(danger.seconds - 0.4);
        break;
      }
    }
  });

  it('jumps to the nearer side', () => {
    expect(dangerFrom(car(50), 0.5, -10)!.dx).toBeCloseTo(1);
    expect(dangerFrom(car(50), -0.5, -10)!.dx).toBeCloseTo(-1);
  });

  it('is not afraid of a car that stands, passes beside or drives away', () => {
    expect(dangerFrom(car(2), 0, -5)).toBeNull();
    expect(dangerFrom(car(50), 3, -10)).toBeNull();
    expect(dangerFrom(car(50), 0, 10)).toBeNull();
    expect(dangerFrom(car(-20), 0, 6)).not.toBeNull(); // reversing at him
  });

  it('pushes a point out of the car, sideways when it moves', () => {
    const p = outOfBox(car(50), 0.2, -1.9)!;
    expect(p.x).toBeCloseTo(1.2);
    expect(outOfBox(car(50), p.x + 1e-6, p.z)).toBeNull();
    expect(outOfBox(car(0), 0, 5)).toBeNull();
    const turned = outOfBox(car(0, { heading: Math.PI / 2 }), 0, 0.5)!;
    expect(Math.abs(turned.z)).toBeCloseTo(1.2);
  });
});

describe('ways', () => {
  // a street along z = 0 from x = 0 to 100, 6 m wide, with pavements 2 m wide on both sides,
  // cut by a side street 6 m wide at x = 50
  const raised = (x: number, z: number): boolean => Math.abs(z) > 3 && Math.abs(z) < 5 && Math.abs(x - 50) > 3;
  const road = { heading: -Math.PI / 2, class: 'residential', name: null, width: 6 };
  const world: WayWorld = {
    route: (a, b) => ({ parts: [], points: [{ x: a.x, z: 0, y: null }, { x: b.x, z: 0, y: null }], length: Math.abs(b.x - a.x), startGap: 0, endGap: 0, startClear: true, endClear: true }),
    nearestRoad: (x, z) => ({ x, z: 0, distance: Math.abs(z), ...road }),
    roadSpots: (x, z, o) => (Math.abs(z) <= o.maxDistance ? [{ x, z: 0, distance: Math.abs(z), ...road }] : []),
    groundAt: () => 0,
    standAt: (x, z) => (raised(x, z) ? 0.1 : 0),
    free: (x, z) => Math.abs(z) < 4.8 && Math.hypot(x - 20, z - 4.5) > 0.4, // garden walls, one post
    forbidden: () => false,
    onTrack: () => false,
  };

  it('run on the pavement and cross the side street as a crossing', () => {
    const way = makeWay(world, { x: 0, z: 0 }, { x: 100, z: 0 }, 1)!;
    expect(way.length).toBeGreaterThan(90);
    for (let i = 0; i < way.n; i++) {
      expect(way.z[i]).toBeGreaterThan(3); // right of somebody going east is south
      expect(world.free(way.x[i]!, way.z[i]!, 0)).toBe(true);
    }
    const left = makeWay(world, { x: 0, z: 0 }, { x: 100, z: 0 }, -1)!;
    expect(left.z[10]).toBeLessThan(-3);
  });

  it('give points along them, also backwards', () => {
    const way = makeWay(world, { x: 0, z: 0 }, { x: 100, z: 0 }, 1)!;
    const out: OnWay = { i: 0, x: 0, z: 0, y: 0, dx: 0, dz: 0, right: 0, left: 0, crossing: false };
    const p = { ...pointOnWay(way, 30, 0, out) };
    expect(p.dx).toBeCloseTo(1, 2);
    const q = pointOnWay(reversed(way), way.length - 30, 0, out);
    expect(q.x).toBeCloseTo(p.x, 2);
    expect(q.dx).toBeCloseTo(-1, 2);
    expect(q.left).toBeCloseTo(p.right, 5);
  });

  it('never lead along the rails, only across them', () => {
    const onTrack = trackFinder([{ line: [60, -50, 60, 50] }, { line: [70, 4, 100, 4] }] as unknown as RailLine[]);
    const way = makeWay({ ...world, onTrack }, { x: 0, z: 0 }, { x: 100, z: 0 }, 1)!;
    expect(way.x[way.n - 1]).toBeLessThan(70);
    expect(way.x[way.n - 1]).toBeGreaterThan(63); // across the first
  });

  it('end where a wall closes the pavement', () => {
    const closed: WayWorld = { ...world, free: (x, z, y) => world.free(x, z, y) && Math.abs(x - 80) > 1 };
    const way = makeWay(closed, { x: 0, z: 0 }, { x: 100, z: 0 }, 1)!;
    expect(way.x[way.n - 1]).toBeLessThan(79.5);
  });
});

describe('a car runs into somebody', () => {
  const car: MovingBox = { x: 0, z: 0, heading: 0, speed: 14, halfWidth: 0.9, halfLength: 2.1 }; // goes north, to -z
  it('when its front or side reaches him within the step, not when it passes', () => {
    expect(runsInto(car, 0, -2.5, 1 / 60)).toBe(true);
    expect(runsInto(car, 1.1, 0, 1 / 60), 'its side').toBe(true);
    expect(runsInto(car, 0, -4, 1 / 60), 'still in front').toBe(false);
    expect(runsInto(car, 1.4, -2, 1 / 60), 'beside it').toBe(false);
    expect(runsInto(car, 0, 2.5, 1 / 60), 'behind it').toBe(false);
  });
  it('backwards too, and never at a walking pace', () => {
    expect(runsInto({ ...car, speed: -6 }, 0, 2.4, 1 / 60)).toBe(true);
    expect(runsInto({ ...car, speed: 1.5 }, 0, -2.2, 1 / 60)).toBe(false);
  });
});
