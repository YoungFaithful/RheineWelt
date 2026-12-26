import { describe, expect, it } from 'vitest';
import { setSwitch } from '../../../src/core/switches';
import { createEvents } from '../../../src/core/events';
import { callPay } from '../../../src/game/street/jobs/ambulance';
import { payOf } from '../../../src/game/street/jobs/delivery';
import { stopPay } from '../../../src/game/street/jobs/line';
import { payBy } from '../../../src/game/street/jobs/pay';
import { meter } from '../../../src/game/street/jobs/taxi';
import { createCareer, type Career, type CareerContext } from '../../../src/game/street/career';
import { districtOf, levelsOf, shaped, type CareerLevel } from '../../../src/game/street/career/rules';
import { RACES } from '../../../src/game/street/races/defs';
import { levelOf } from '../../../src/game/street/races/levels';
import { labelOf } from '../../../src/game/street/catalogue';
import { usePrivateNames } from '../../../src/core/names';
import { KINDS, kindOf } from '../../../src/vehicles/kinds';

const levels = levelsOf(RACES);
const on = (l: CareerLevel) => RACES.filter((d) => levels.get(d.id) === l);

describe('career: the level of a race', () => {
  it('is spread over four levels', () => {
    const table = new Map<string, number[]>();
    for (const d of RACES) {
      const row = table.get(districtOf(d)) ?? [0, 0, 0, 0];
      row[levels.get(d.id)! - 1]!++;
      table.set(districtOf(d), row);
    }
    for (const l of [1, 2, 3, 4] as const) expect(on(l).length).toBeGreaterThan(RACES.length / 8);
  });
  it('gives every district a race to begin with', () => {
    const with1 = new Set(on(1).map(districtOf));
    expect(RACES.map(districtOf).filter((d) => !with1.has(d))).toEqual([]);
  });
  it('starts with the first race, has ★ races on every level, and the races get longer from level to level', () => {
    expect(levels.get(RACES.find((d) => d.first)!.id)).toBe(1);
    const stars = (l: CareerLevel) => on(l).filter((d) => d.star).length;
    expect(stars(1)).toBeGreaterThan(5);
    for (const l of [2, 3, 4] as const) expect(stars(l)).toBeGreaterThan(0);
    const km = (l: CareerLevel) => on(l).reduce((n, d) => n + (d.laps ?? 1) * d.via.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - d.via[i]![0], p[1] - d.via[i]![1]), 0), 0) / on(l).length;
    expect(km(1)).toBeLessThan(km(2));
    expect(km(2)).toBeLessThan(km(3));
    expect(km(3)).toBeLessThan(km(4));
  });
  it('does not depend on the order of the list', () => {
    const turned = levelsOf([...RACES].reverse());
    for (const d of RACES) expect(turned.get(d.id)).toBe(levels.get(d.id));
  });
  it('lets the racing cars drive in some races of level 4 only, and the prototype in the finale alone', () => {
    const career = createCareer(context({}))!;
    const finale = career.debugState().finale;
    /** As begin() picks them. */
    const drivers = (d: (typeof career.races)[number]) => Array.from({ length: d.rivals ?? 0 }, (_, i) => (d.type === 'duel' ? d.field!.at(-1)! : d.field![(i + 1) % d.field!.length]!));
    const racers = ['gt_sixties', 'flat_twelve', 'proto_silver'];
    const met = career.races.map((d) => ({ d, cars: drivers(d).filter((k) => racers.includes(k)) })).filter((o) => o.cars.length);
    expect(met.every(({ d }) => levels.get(d.id) === 4)).toBe(true);
    expect(met.filter(({ cars }) => cars.includes('proto_silver')).map(({ d }) => d.id)).toEqual([finale]);
    for (const k of ['gt_sixties', 'flat_twelve']) expect(met.filter(({ cars }) => cars.includes(k)).length, k).toBeGreaterThan(2);
    expect(met.length).toBeLessThan(on(4).filter((d) => d.rivals).length);
  });
  it('sets difficulty and rivals, all of them cars that exist', () => {
    for (const l of [1, 2, 3, 4] as const) {
      const d = shaped(RACES[0]!, l);
      expect(levelOf(d)).toBe(d.own);
      for (const k of d.field!) expect(KINDS.has(k)).toBe(true);
    }
    expect(levelOf(shaped(RACES[0]!, 1))).toBe(1);
    expect(levelOf(shaped(RACES[0]!, 4))).toBe(3);
  });
});

const context = (results: Record<string, { wins: number; best: null }>, more: Partial<CareerContext> = {}): CareerContext => ({
  events: createEvents(), races: RACES, results: () => results, owned: () => ['estate'], tuned: () => 0, money: () => 50_000, job: () => false, position: () => ({ x: 300, z: -900 }), ...more,
});

describe('career: levels open by wins', () => {
  setSwitch('career', true);
  const make = (results: Record<string, { wins: number; best: null }> = {}) => ({ results, career: createCareer(context(results))! });
  const open = (c: Career) => new Set(c.races.filter((d) => c.offers(d)).map((d) => levels.get(d.id)));
  const win = (results: Record<string, { wins: number; best: null }>, id: string) => (results[id] = { wins: (results[id]?.wins ?? 0) + 1, best: null });

  it('is not there with the switch off', () => {
    setSwitch('career', false);
    expect(createCareer(context({}))).toBeNull();
    setSwitch('career', true);
  });
  it('offers level 1 alone at the start, and any race made up on the spot', () => {
    const { career } = make();
    expect([...open(career)]).toEqual([1]);
    expect(career.offers({ ...on(4)[0]!, id: 'zufall', random: true })).toBe(true);
  });
  it('opens the next level after three different races, each counted once', () => {
    const { career, results } = make();
    const [a, b, c] = on(1);
    const before = career.stamp;
    for (const id of [a!.id, a!.id, `${a!.id}@2`, b!.id]) (win(results, id), career.ended(true));
    expect(career.stand()).toMatchObject({ level: 1, won: 2, need: 3 });
    expect(career.stamp).toBe(before);
    win(results, c!.id);
    career.ended(true);
    expect(career.stand()).toMatchObject({ level: 2, won: 0, need: 3 });
    expect(career.stamp).toBeGreaterThan(before);
    expect([...open(career)].sort()).toEqual([1, 2]);
  });
  it('lets jobs pay more on every level, all sums by the same factor', () => {
    const { career } = make();
    payBy(() => career.jobPay);
    const sums = () => [payOf(1000, 1), meter(1500), callPay(1600, 1, 1), stopPay(400, 0, false)];
    const first = sums();
    career.setLevel(3);
    expect(career.jobPay).toBeGreaterThan(1);
    sums().forEach((s, i) => expect(Math.abs(s / first[i]! / career.jobPay - 1)).toBeLessThan(0.03));
    payBy(() => 1);
    expect(sums()).toEqual(first);
  });
  it('knows what a won race brings on its level, more on every one', () => {
    const { career } = make();
    const pay = ([1, 2, 3, 4] as const).map((l) => (career.setLevel(l), career.racePay));
    expect(pay).toEqual([...pay].sort((a, b) => a - b));
    const third = career.races.filter((d) => levels.get(d.id) === 3).map((d) => d.prize);
    expect(pay[2]).toBeCloseTo(third.reduce((a, b) => a + b, 0) / third.length, 5);
  });
  it('names a car on the dealer\'s list with one maker, the real or the invented', () => {
    const labels = () => ['gt_track', 'suv_turbo', 'coupe_biturbo'].map((id) => labelOf(kindOf(id)));
    const invented = labels();
    const makers = ['gt_track', 'suv_turbo', 'coupe_biturbo'].map((id) => kindOf(id).maker);
    usePrivateNames({ 'vehicle:gt_track': 'Echt Eins', 'vehicle:suv_turbo': 'Echt Zwei' });
    expect(labels()).toEqual(['Echt Eins', 'Echt Zwei', 'Tanuka Ryujin Biturbo']);
    usePrivateNames(null);
    invented.forEach((l, i) => {
      expect(l).not.toContain('Echt');
      expect(l.split(makers[i]!).length, l).toBe(2); // the maker once
    });
  });
  it('keeps the finale for the end', () => {
    const { career, results } = make();
    const finale = career.debugState().finale as string;
    expect(levels.get(finale)).toBe(4);
    const race = career.races.find((d) => d.id === finale)!;
    expect(race.name).toBe('Runde durch die Stadtmitte (Finale)');
    career.setLevel(4);
    expect(career.offers(race)).toBe(false);
    for (const d of on(4).filter((d) => d.id !== finale).slice(0, 3)) win(results, d.id);
    career.ended(true);
    expect(career.offers(race)).toBe(true);
  });
  it('counts the wins of an older save, and keeps the level of its own', () => {
    const { career, results } = make();
    for (const d of on(1).slice(0, 3)) win(results, d.id);
    for (const d of on(2).slice(0, 2)) win(results, d.id);
    career.restore(undefined);
    expect(career.stand()).toMatchObject({ level: 2, won: 2, need: 3 });
    const later = make();
    later.career.restore({ level: 3 });
    expect(later.career.stand().level).toBe(3);
    later.career.restore({ level: 9 });
    expect(later.career.stand().level).toBe(1);
  });
});
