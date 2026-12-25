// Races on the motorway: gates of their own across the carriageway, lanes for the field, the speed camera, road to brake on, and their place in the career.
import { describe, expect, it } from 'vitest';
import tuning from '../../../content/career.json';
import list from '@region/content/races/motorway.json';
import { districtOf, finaleOf, levelsOf, prizeOn, shaped } from '../../../src/game/street/career/rules';
import { RACES } from '../../../src/game/street/races/defs';
import { chooseLane, laneOf, laneSide, lanesAt, type Lanes, type Seen } from '../../../src/game/street/races/lanes';
import { Line } from '../../../src/game/street/races/line';
import { motorwayRaces, type MotorwayCourse } from '../../../src/game/street/races/motorway';
import { Rival, type Obstacle, type Pace } from '../../../src/game/street/races/rival';
import { Race, type Me, type RaceDef } from '../../../src/game/street/races/rules';

const FAST: Pace = { top: 75, pull: 6, lateral: 9, brake: 7 };
const LANES: Lanes = [{ s: 0, left: -5.6, count: 3, width: 3.75 }, { s: 3000, left: -3.75, count: 2, width: 3.75 }];
const LONG = 5000;
const BEHIND = 450;
const line = new Line([{ x: 0, z: 0 }, { x: 0, z: -(LONG + BEHIND) }], false, () => 6);
const course: MotorwayCourse = {
  id: 'probe', kind: 'speedtrap', title: 'Probe', rivals: 3, traffic: 'off', via: [[0, 0], [0, -LONG]], after: [0, -(LONG + BEHIND)], runout: BEHIND, length: LONG, trap: 3,
  gates: [1000, 2000, 3000, 4000, 5000].map((s) => ({ s, x: 2, z: -s, y: 40, width: 12 })), lanes: LANES.map((l) => [l.s, l.left, l.count, l.width]),
};
const def = motorwayRaces([course])[0]!;
const field = (pace = FAST): Rival[] => [0, 1, 2].map((i) => new Rival(`r${i}`, line, pace, { s: 8 + 8 * i, side: laneSide(LANES[0]!, 2 - i) }, LANES));
const me = (s: number, speed: number, x = 0): Me => ({ x, z: -s, speed, slip: 0, riding: true, crashed: false });

describe('motorway: lanes', () => {
  it('are found by the way, by number and by place', () => {
    expect(lanesAt(LANES, 2999).count).toBe(3);
    expect(lanesAt(LANES, 3000).count).toBe(2);
    expect(laneSide(LANES[0]!, 0)).toBeCloseTo(-3.725);
    for (const k of [0, 1, 2]) expect(laneOf(LANES[0]!, laneSide(LANES[0]!, k))).toBe(k);
  });
  it('a free lane is kept; held up, the left one is taken first, a taken one never', () => {
    const l = LANES[0]!;
    const slow = (k: number, gap: number, speed = 25): Seen => ({ side: laneSide(l, k), gap, behind: -gap - 4.4, speed, halfWidth: 0.95 });
    expect(chooseLane(l, 1, [], 60, 70, 7)).toBe(1);
    expect(chooseLane(l, 1, [slow(1, 80)], 60, 70, 7)).toBe(0);
    expect(chooseLane(l, 1, [slow(1, 80), slow(0, 90)], 60, 70, 7)).toBe(2);
    expect(chooseLane(l, 1, [slow(1, 80), slow(0, -3), slow(2, -3)], 60, 70, 7)).toBe(1); // somebody beside on both sides
    expect(chooseLane(l, 1, [slow(1, 80), { ...slow(0, -30, 80), behind: 25 }, slow(2, -3)], 60, 70, 7)).toBe(1); // one who comes from behind much faster
  });
  it('a rival drives in the middle of its lane, passes slower ones without touching them, and is back in a lane; a lane that ends is left', () => {
    const r = new Rival('r', line, FAST, { s: 0, side: laneSide(LANES[0]!, 2) }, LANES);
    const slow = [{ s: 700, k: 2 }, { s: 900, k: 1 }, { s: 1900, k: 2 }];
    let between = 0;
    let t = 0;
    for (; r.s < LONG && t < 200; t += 0.05) {
      const others: Obstacle[] = slow.map((o) => ({ x: laneSide(LANES[0]!, o.k), z: -(o.s + 25 * t), speed: 25, halfWidth: 1.25, halfLength: 6 }));
      r.update(0.05, Infinity, others);
      for (const o of others) expect(Math.abs(o.x - r.x) < 1.25 + 0.95 && Math.abs(o.z - r.z) < 6 + 2.2, `touch at ${r.s.toFixed(0)} m`).toBe(false);
      const l = lanesAt(LANES, r.s);
      if (Math.abs(r.side - laneSide(l, laneOf(l, r.side))) > 0.4) between += 0.05;
    }
    expect(between).toBeLessThan(14);
    expect(t).toBeLessThan(105); // it got past: behind them it would have taken two minutes and more
    expect(r.side).toBeGreaterThan(-3.75);
    expect(r.side).toBeLessThan(3.75);
  });
});

describe('motorway: a race', () => {
  it('has the gates of its list, across the carriageway, and ends at the last one with road behind it', () => {
    const race = new Race(def, line, field());
    expect(race.gates.map(Math.round)).toEqual([1000, 2000, 3000, 4000, 5000]);
    expect(race.total).toBeCloseTo(LONG, 0);
    expect(race.gate()).toMatchObject({ x: 2, z: -1000, half: 6, last: false, across: { ux: 0, uz: -1 } });
  });
  it('the camera keeps the speed driven through it, and the finish tells it', () => {
    const race = new Race(def, line, []);
    let s = 0;
    for (let i = 0; !race.over && i < 5000; i++) {
      const v = s > 3900 && s < 4100 ? 80 : 60;
      s += v * 0.05;
      race.update(0.05, me(s, v, 5), []);
    }
    expect(race.camera).toBe(288);
    expect(race.trapped).toBe(216 * 4 + 288);
    expect(race.over).toMatchObject({ won: true, score: 1152 });
    expect(race.over!.text).toContain('Topspeed-Blitzer: 288 km/h, Spitze 288 km/h');
  });
  it('a gate does not count from the other carriageway', () => {
    const race = new Race(def, line, []);
    for (let s = 0; s < 1200; s += 3) race.update(0.05, me(s, 60, -18), []);
    expect(race.next).toBe(0);
  });
  it('the field goes through the finish at speed and brakes behind it, on the road that is there', () => {
    const race = new Race({ ...def, type: 'sprint' }, line, field());
    const through: number[] = [];
    for (let t = 0; t < 140; t += 0.05) {
      const was = race.rivals.map((r) => r.s);
      race.update(0.05, me(0, 0, 200), []);
      race.rivals.forEach((r, i) => was[i]! < race.total && r.s >= race.total && through.push(r.speed));
    }
    expect(through).toHaveLength(3);
    expect(Math.min(...through)).toBeGreaterThan(55);
    for (const r of race.rivals) {
      expect(r.speed).toBeLessThan(0.5);
      expect(r.s).toBeLessThan(line.length);
    }
    const ends = race.rivals.map((r) => r.s).sort((a, b) => a - b);
    for (let i = 1; i < ends.length; i++) expect(ends[i]! - ends[i - 1]!).toBeGreaterThan(4.4);
  });
});

describe('motorway: in the career', () => {
  const long: RaceDef[] = motorwayRaces([
    { ...course, id: 'ring', kind: 'circuit', title: 'Der große Ring', length: 102_000 }, { ...course, id: 'short', kind: 'sprint', length: 2300 }, { ...course, id: 'mid', kind: 'sprint', length: 19_000 },
  ]);
  const all = [...RACES, ...long];
  const levels = levelsOf(all);
  it('is for levels 3 and 4, changes no level of the town and is never the finale', () => {
    expect(long.map((d) => levels.get(d.id))).toEqual([4, 3, 4]);
    const before = levelsOf(RACES);
    for (const d of RACES) expect(levels.get(d.id)).toBe(before.get(d.id));
    expect(finaleOf(all, levels)).toBe(finaleOf(RACES, before));
    for (const l of [1, 2, 3, 4] as const) expect(prizeOn(l, all, levels, null)).toBe(prizeOn(l, RACES, before, null));
  });
  it('pays by its length, at most the cap', () => {
    expect(shaped(long[0]!, 4).prize).toBe(tuning.motorway.most);
    expect(shaped(long[2]!, 4).prize).toBe(26_200);
  });
  it('counts in a district that is there', () => {
    const town = new Set(RACES.map(districtOf));
    for (const d of long) expect(town.has(districtOf(d))).toBe(true);
  });
});

it('the list: gates in order, the last one the finish, lanes from the start on', () => {
  const races = motorwayRaces(list as MotorwayCourse[]);
  expect(races.length).toBeGreaterThan(0);
  for (const { id, motorway: m } of races) {
    const s = m!.gates.map((g) => g.s);
    expect(s, id).toEqual([...s].sort((a, b) => a - b));
    expect(Math.abs(s[s.length - 1]! - m!.length), id).toBeLessThan(5);
    expect(m!.lanes[0]!.s, id).toBe(0);
    expect(m!.after, id).not.toBeNull();
  }
});
