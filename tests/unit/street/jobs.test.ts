// The rules of the jobs without a browser: how a load takes the ride, pay, tip and time of a delivery, the
// round from its first order to its plate, the list of places, and addresses on a small made-up town.
import { afterEach, describe, expect, it } from 'vitest';
import { useRealNames } from '../../../src/core/names';
import { addressFrom, atStreet, roundFrom, seeded, type Address } from '../../../src/game/street/jobs/addresses';
import { Care, type Ride } from '../../../src/game/street/jobs/care';
import { BONUS, bonusOf, Delivery, dropsOf, FOOD, limitOf, payOf, SPOILT, stepOf, STEPS, TIP, tipOf } from '../../../src/game/street/jobs/delivery';
import { DESTINATIONS, destinationName, HOSPITALS, hospitalName, kitchenName, KITCHENS, RANKS } from '../../../src/game/street/jobs/places';
import { factorOf, fareLimit, fareTip, meter, Taxi, type Riders } from '../../../src/game/street/jobs/taxi';
import { Ambulance, callPay, outLimit, shiftOf, type Call } from '../../../src/game/street/jobs/ambulance';
import { consequences } from '../../../src/game/blaulicht/rules';
import { BURDEN, clearOf, Special, specialAddress, specialPay } from '../../../src/game/street/jobs/special';
import avoid from '@region/content/jobs/avoid.json';
import type { JobHook } from '../../../src/core/types';
import { beats, type Me } from '../../../src/game/street/jobs/work';

const DT = 1 / 60;
const ride = (over: Partial<Ride> = {}): Ride => ({ speed: 12, heading: 0, air: false, hit: 0, ...over });
const address = (x: number, metres = 500): Address => ({ x, z: 0, radius: 5, street: `Straße ${x}`, label: `Straße ${x}, Hinterhaus`, metres, heading: 0 });
const me = (over: Partial<Me> = {}): Me => ({ ...ride(), x: 0, z: 0, riding: true, ...over });

function round(step: 1 | 2 | 3 = 1, xs = [100, 200]) {
  const paid: number[] = [];
  const said: string[] = [];
  const drops = dropsOf(xs.map((x) => address(x)), step);
  return { paid, said, drops, work: new Delivery('Test', 'pizza', drops, { pay: (c) => void paid.push(c), say: (t) => void said.push(t) }) };
}

describe('care', () => {
  it('ordinary driving, braking and corners cost the pizza nothing', () => {
    const c = new Care(FOOD);
    for (let t = 0; t < 5; t += DT) c.update(DT, ride({ speed: 14 - t * 2.5, heading: t * 0.4 }));
    expect(c.value).toBe(1);
  });
  it('a hard blow costs once, not again as braking', () => {
    const c = new Care(FOOD);
    c.update(DT, ride({ speed: 20 }));
    c.update(DT, ride({ speed: 8, hit: 12 }));
    const after = c.value;
    expect(after).toBeCloseTo(1 - (12 - FOOD.hit.free) * FOOD.hit.per, 5);
    for (let i = 0; i < 20; i++) c.update(DT, ride({ speed: 8 }));
    expect(c.value).toBe(after);
  });
  it('a long jump costs on landing, a kerb does not', () => {
    const c = new Care(FOOD);
    c.update(DT, ride());
    for (let t = 0; t < 0.2; t += DT) c.update(DT, ride({ air: true }));
    c.update(DT, ride());
    expect(c.value).toBe(1);
    for (let t = 0; t < 1; t += DT) c.update(DT, ride({ air: true }));
    expect(c.value).toBe(1);
    c.update(DT, ride());
    expect(c.value).toBeLessThan(0.75);
    expect(c.rough).toBe('landing');
  });
  it('being put somewhere else is no jolt', () => {
    const c = new Care(FOOD);
    c.update(DT, ride({ speed: 30 }));
    for (let i = 0; i < 30; i++) c.update(DT, ride({ speed: 0, heading: 3 }));
    expect(c.value).toBe(1);
  });
});

describe('delivery: pay, tip, time', () => {
  it('further and higher steps pay more; later steps ask for a higher speed', () => {
    expect(payOf(1000, 1)).toBeGreaterThan(payOf(500, 1));
    expect(payOf(500, 3)).toBeGreaterThan(payOf(500, 1));
    expect(payOf(500, 1) % 100).toBe(0);
    expect(limitOf(1000, 3)).toBeLessThan(limitOf(1000, 1));
    // even the hardest step can be done at 50 km/h on average
    expect(1500 / limitOf(1500, 3)).toBeLessThan(50 / 3.6);
  });
  it('the tip melts with time and with the state of the ware', () => {
    expect(tipOf(10_000, 0.8, 1)).toBe(10_000 * TIP);
    expect(tipOf(10_000, 0.25, 1)).toBe((10_000 * TIP) / 2);
    expect(tipOf(10_000, 0.8, 0.5)).toBe((10_000 * TIP) / 2);
    expect(tipOf(10_000, 0, 1)).toBe(0);
    expect(tipOf(10_000, 1, SPOILT - 0.01)).toBe(0);
  });
  it('three steps by rounds done', () => {
    expect([0, 1, 2, 4, 5, 50].map(stepOf)).toEqual([1, 1, 2, 2, 3, 3]);
    expect(STEPS[1].orders).toBeLessThan(STEPS[3].orders);
  });
});

describe('delivery: the round', () => {
  it('a clean round pays every order, tips and the bonus, and has a time', () => {
    const { work, paid, drops } = round();
    work.update(DT, me());
    expect(work.goal()).toMatchObject({ x: 100 });
    work.update(DT, me({ x: 100 })); // too fast: drives through
    expect(paid).toEqual([]);
    work.update(DT, me({ x: 100, speed: 1 }));
    expect(paid[0]).toBe(drops[0]!.pay + tipOf(drops[0]!.pay, 1, 1));
    expect(work.goal()).toMatchObject({ x: 200 });
    work.update(DT, me({ x: 200, speed: 1 }));
    expect(work.end).toMatchObject({ won: true, title: 'Alles warm' });
    expect(work.end!.time).not.toBeNull();
    expect(paid[2]).toBe(bonusOf(drops.map((d) => d.pay)));
    expect(Math.abs(paid[2]! - drops.reduce((s, d) => s + d.pay, 0) * BONUS)).toBeLessThanOrEqual(50); // whole euros
    expect(work.earned).toBe(paid.reduce((a, b) => a + b, 0));
    expect(work.goal()).toBeNull();
  });
  it('an order that comes too late pays nothing, and the round goes on without bonus', () => {
    const { work, paid, said, drops } = round();
    for (let t = 0; t < drops[0]!.limit + 1; t += 0.1) work.update(0.1, me());
    expect(paid).toEqual([]);
    expect(said.join()).toContain('Straße 100');
    expect(work.goal()).toMatchObject({ x: 200 });
    work.update(DT, me({ x: 200, speed: 0 }));
    expect(paid).toHaveLength(1);
    expect(work.end).toMatchObject({ won: false, title: 'Feierabend', time: null });
  });
  it('spoilt ware: half the pay, no tip', () => {
    const { work, paid, drops } = round();
    work.update(DT, me());
    work.update(DT, me({ hit: 14 }));
    work.update(DT, me({ hit: 14 }));
    work.update(DT, me({ x: 100, speed: 0 }));
    expect(paid[0]).toBe(Math.round(drops[0]!.pay / 200) * 100);
  });
  it('given up: what was paid stays, the plate says why', () => {
    const { work, paid } = round();
    work.update(DT, me({ x: 100, speed: 0 }));
    work.quit('Aufgegeben.');
    work.update(DT, me({ x: 200, speed: 0 }));
    expect(paid).toHaveLength(1);
    expect(work.end).toMatchObject({ won: false, text: 'Aufgegeben.' });
  });
});

describe('places', () => {
  afterEach(() => useRealNames(false));
  it('the south has its kitchens, and the pizza place in Hasselsstraße is among them', () => {
    for (const d of ['Benrath', 'Hassels', 'Garath', 'Urdenbach']) expect(KITCHENS.filter((k) => k.district === d).length, d).toBeGreaterThanOrEqual(4);
    expect(KITCHENS.find((k) => k.street === 'Hasselsstraße' && k.ware === 'pizza')?.special).toBe(true);
    expect(new Set(KITCHENS.map((k) => k.id)).size).toBe(KITCHENS.length);
  });
  it('by default every place has an invented name of its own and no real name shows', () => {
    const real = new Set(KITCHENS.map((k) => k.name));
    const shown = KITCHENS.map(kitchenName);
    expect(new Set(shown).size).toBe(KITCHENS.length);
    expect(shown.filter((n) => real.has(n))).toEqual([]);
  });
  it('a kitchen of the special delivery has no real name, not in the data and in no build', () => {
    const special = KITCHENS.filter((k) => k.special);
    expect(special).toHaveLength(51);
    expect(special.filter((k) => 'name' in k)).toEqual([]);
    useRealNames(true);
    expect(special.map(kitchenName)).toEqual(special.map((k) => k.invented));
    const other = KITCHENS.find((k) => !k.special)!;
    expect(kitchenName(other)).toBe(other.name);
  });
});

describe('addresses', () => {
  // streets every 100 m in both directions, named by their number
  const world = {
    bounds: { x0: -3000, z0: -3000, x1: 3000, z1: 3000 },
    nearestRoad: (x: number, z: number) => {
      const row = Math.round(z / 100) * 100;
      return { x, z: row, heading: Math.PI / 2, class: 'residential', name: `Weg ${row}`, width: 6, distance: Math.abs(z - row) };
    },
    route: (a: { x: number; z: number }, b: { x: number; z: number }) => ({ points: [a, { x: a.x, z: b.z }, b].map((p) => ({ ...p, y: null })) }),
  } as unknown as Parameters<typeof addressFrom>[0];
  it('lie at the kerb, within the distance asked for, each in another street', () => {
    const list = roundFrom(world, { x: 0, z: 0 }, 4, 500, 1000, seeded('a'));
    expect(list).toHaveLength(4);
    expect(new Set(list.map((a) => a.street)).size).toBe(4);
    for (const a of list) {
      expect(a.metres).toBeGreaterThanOrEqual(500);
      expect(a.metres).toBeLessThanOrEqual(1250);
      expect(Math.abs(a.z - Math.round(a.z / 100) * 100)).toBeCloseTo(1.5, 3); // off the middle
      expect(a.label).not.toMatch(/\d+[a-z]?$/); // no house number
    }
  });
  it('are the same every time for the same place and step', () => {
    const one = roundFrom(world, { x: 0, z: 0 }, 3, 500, 1000, seeded('n1 1'));
    expect(roundFrom(world, { x: 0, z: 0 }, 3, 500, 1000, seeded('n1 1'))).toEqual(one);
    expect(roundFrom(world, { x: 0, z: 0 }, 3, 500, 1000, seeded('n1 2'))).not.toEqual(one);
  });
});

describe('where a place meets its street', () => {
  // a yard 5 m behind the house, the street it is named after 20 m in front of it
  const road = (z: number, name: string | undefined, cls: string) => ({ x: 0, z, heading: 0, class: cls, name, width: 6, distance: Math.abs(z) });
  const world = (...roads: ReturnType<typeof road>[]) => ({ roadSpots: () => roads }) as unknown as Parameters<typeof atStreet>[0];
  const [yard, side, main] = [road(-5, undefined, 'service'), road(12, 'Seitenweg', 'residential'), road(20, 'Hauptstraße', 'tertiary')];
  it('the street of its name, not the nearer yard; a little towards the house', () => {
    expect(atStreet(world(yard, side, main), { x: 0, z: 0, street: 'Hauptstraße' })).toEqual({ x: 0, z: 19 });
  });
  it('without such a street the nearest named one, without any the place itself', () => {
    expect(atStreet(world(yard, side, main), { x: 0, z: 0, street: 'Anderswo' })).toEqual({ x: 0, z: 11 });
    expect(atStreet(world(yard), { x: 3, z: 4 })).toEqual({ x: 3, z: 4 });
  });
});

describe('best results', () => {
  it('fewer seconds beat more, more points beat fewer, a round without either beats nothing', () => {
    expect(beats({ time: 90 }, undefined)).toBe(true);
    expect(beats({ time: 90 }, 100)).toBe(true);
    expect(beats({ time: 100 }, 90)).toBe(false);
    expect(beats({ time: null, points: 120 }, 100)).toBe(true);
    expect(beats({ time: null, points: 80 }, 100)).toBe(false);
    expect(beats({ time: null }, undefined)).toBe(false);
  });
});

describe('taxi', () => {
  const at = (x: number, metres: number, label: string): Address => ({ x, z: 0, heading: 0, radius: 5, street: label, label, metres });
  const me = (x: number, o: Partial<Me> = {}): Me => ({ x, z: 0, speed: 0, heading: 0, riding: true, air: false, hit: 0, ...o });
  const shift = (fares = 9, riders: Riders | null = null) => {
    const paid: number[] = [];
    const said: string[] = [];
    let n = 0;
    const next = () => (n++ < fares ? { id: `${n}`, pick: at(1000 * n, 300, `Ecke ${n}`), to: at(1000 * n + 500, 1500, `Ziel ${n}`) } : null);
    return { taxi: new Taxi('Schicht', next, { x: 0, z: 0 }, { pay: (c) => void paid.push(c), say: (t) => void said.push(t) }, riders), paid, said };
  };
  /** Fetches fare `n` and brings him there, `seconds` on the way. */
  const ride = (taxi: Taxi, n: number, seconds: number, hit = 0) => {
    taxi.update(0.1, me(1000 * n));
    for (let t = 0; t < seconds; t += 0.5) taxi.update(0.5, me(1000 * n + 100, { hit: t === 1 ? hit : 0 }));
    taxi.update(0.1, me(1000 * n + 500));
  };
  it('pays by distance, and a tip that melts with time and with comfort', () => {
    expect(meter(3000)).toBeGreaterThan(meter(1500));
    expect(fareTip(10_000, 0.3, 1)).toBeGreaterThan(fareTip(10_000, 0.1, 1));
    expect(fareTip(10_000, 0.3, 1)).toBeGreaterThan(fareTip(10_000, 0.3, 0.6));
    expect(fareTip(10_000, -1, 1)).toBe(0);
  });
  it('somebody waves, gets in when the taxi stops, and fares in a row pay more', () => {
    const { taxi, paid } = shift();
    expect(taxi.waiting()?.x).toBe(1000);
    ride(taxi, 1, 40);
    expect(paid).toHaveLength(1);
    expect(taxi.row).toBe(1);
    expect(taxi.waiting()?.x).toBe(2000);
    ride(taxi, 2, 40);
    expect(paid[1]).toBeGreaterThan(paid[0]!);
    expect(taxi.earned).toBe(paid[0]! + paid[1]!);
    expect(factorOf(50)).toBe(1.5);
  });
  it('the ride begins when all of them sit, and driving off leaves them at the kerb', () => {
    let sit = 0;
    const calls: string[] = [];
    const { taxi } = shift(9, { call: () => void calls.push('call'), board: () => {}, stay: () => void calls.push('stay'), seated: () => sit, alight: () => void calls.push('alight') });
    taxi.update(0.1, me(1005));
    expect(taxi.phase).toBe('board');
    taxi.update(0.1, me(1020, { speed: 8 }));
    expect(taxi.phase).toBe('pick');
    expect(calls).toEqual(['call', 'stay']);
    taxi.update(0.1, me(1005));
    sit = 1;
    taxi.update(0.1, me(1005));
    expect(taxi.phase).toBe('drive');
    taxi.update(0.1, me(1500));
    expect(calls).toEqual(['call', 'stay', 'alight', 'call']);
  });
  it('too late: the meter is paid without a tip, and the row is over', () => {
    const { taxi, paid } = shift();
    ride(taxi, 1, 40);
    ride(taxi, 2, fareLimit(1500) + 5);
    expect(paid[1]).toBe(Math.round((meter(1500) * factorOf(1)) / 100) * 100);
    expect(taxi.row).toBe(0);
  });
  it('a fare thrown about gets out as soon as it stands and pays nothing', () => {
    const { taxi, paid } = shift();
    taxi.update(0.1, me(1000));
    taxi.update(0.1, me(1050, { speed: 10 }));
    taxi.update(0.1, me(1051, { speed: 10, hit: 40 }));
    expect(taxi.phase).toBe('throw');
    taxi.update(0.1, me(1051));
    expect(paid).toEqual([]);
    expect(taxi.end).toBeNull();
    expect(taxi.waiting()?.x).toBe(2000);
  });
  it('a tour of the town is noticed and costs his good mood', () => {
    const { taxi, said } = shift();
    taxi.update(0.1, me(1000));
    for (let i = 0; i < 300; i++) taxi.update(0.5, me(1100, { speed: 20 }));
    expect(said.some((t) => /Umweg|Stadtrundfahrt|Zähler/.test(t))).toBe(true);
    expect(taxi.board().bars.find((b) => b.id === 'job-care')!.value).toBeLessThan(1);
  });
  it('nobody waits for ever, and a town without a fare is asked again', () => {
    const { taxi } = shift();
    for (let t = 0; t < 200 && taxi.waiting()?.x === 1000; t++) taxi.update(1, me(0));
    expect(taxi.waiting()?.x).toBe(2000);
    const none = shift(0).taxi;
    none.update(5, me(0));
    expect(none.end).toBeNull();
    expect(none.goal()).toBeNull();
  });
  it('ends without a plate when the driver leaves the car; what was earned is his', () => {
    const { taxi, paid } = shift();
    ride(taxi, 1, 40);
    for (let t = 0; t < 10; t++) taxi.update(0.5, me(0, { riding: false }));
    expect(taxi.end).toMatchObject({ won: true, quiet: true });
    expect(taxi.earned).toBe(paid[0]);
  });
});

describe('ranks and destinations', () => {
  it('Benrath station has a rank and is a destination; nobody is sent to a school', () => {
    expect(RANKS.some((r) => r.name === 'Bahnhof Benrath')).toBe(true);
    expect(DESTINATIONS.some((d) => d.name === 'Bahnhof Benrath')).toBe(true);
    expect(DESTINATIONS.filter((d) => /schul|gymnasium|kinder|jugend/i.test(d.name))).toEqual([]);
    const ids = [...KITCHENS, ...RANKS].map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it('a hotel, a private stage and a club show no real name by default', () => {
    const own = DESTINATIONS.filter((d) => d.business);
    expect(own.map((d) => d.type)).toEqual(expect.arrayContaining(['hotel', 'pub', 'theatre', 'museum', 'marina', 'stadium']));
    for (const d of own) expect(destinationName(d)).not.toContain(d.name);
    expect(own.map(destinationName)).not.toContain('Geschäft');
  });
});

describe('ambulance', () => {
  const at = (x: number, metres: number, label: string): Address => ({ x, z: 0, heading: 0, radius: 5, street: label, label, metres });
  const me = (x: number, o: Partial<Me> = {}): Me => ({ x, z: 0, speed: 0, heading: 0, riding: true, air: false, hit: 0, ...o });
  const calls = (n: number): Call[] => Array.from({ length: n }, (_, i) => ({ pick: at(1000 + i * 100, 800, `Straße ${i + 1}`), bay: at(0, 800, 'Klinik') }));
  const shift = (n: number, inside = () => true) => {
    const paid: number[] = [];
    return { paid, job: new Ambulance('Klinik', calls(n), 1, { pay: (c) => void paid.push(c), say: () => {} }, inside) };
  };
  const wait = (job: Ambulance, seconds: number, m: Me) => {
    for (let t = 0; t < seconds; t += 0.1) job.update(0.1, m);
  };
  it('loads and hands over only standing still, and pays by the way and by how he is', () => {
    const { job, paid } = shift(1);
    wait(job, 5, me(1000, { speed: 2 }));
    expect(job.phase).toBe('out');
    wait(job, 3.3, me(1000));
    expect(job.phase).toBe('back');
    expect(job.waiting()).toBeNull();
    wait(job, 3.3, me(0));
    expect(job.end).toMatchObject({ won: true, title: 'Alle da' });
    expect(job.end!.points).toBeGreaterThan(90);
    expect(paid).toHaveLength(1);
    expect(callPay(1600, 1, 1)).toBeGreaterThan(callPay(1600, 1, 0.3));
    expect(callPay(1600, 3, 1)).toBeGreaterThan(callPay(1600, 1, 1));
  });
  it('the state falls with time and faster with rough driving; at nothing the run is lost, in one plain line', () => {
    const calm = shift(1).job;
    const rough = shift(1).job;
    for (const j of [calm, rough]) wait(j, 3.3, me(1000));
    wait(calm, 20, me(500));
    for (let i = 0; i < 200; i++) rough.update(0.1, me(500, { hit: i % 50 === 0 ? 5 : 0 }));
    const state = (j: Ambulance) => j.board().bars.find((b) => b.id === 'job-care')!.value;
    expect(state(calm)).toBeLessThan(1);
    expect(state(rough)).toBeLessThan(state(calm));
    wait(rough, 600, me(500));
    expect(rough.end).toMatchObject({ won: false, text: 'Der Patient hat es nicht geschafft.' });
    expect(rough.end!.points).toBeUndefined();
    expect(rough.earned).toBe(0);
  });
  it('too late at the patient: another one was there first', () => {
    const { job, paid } = shift(1);
    wait(job, outLimit(800, 1) + 1, me(0));
    expect(job.end).toMatchObject({ won: false, title: 'Zu spät' });
    expect(paid).toEqual([]);
  });
  it('only the ambulance can load', () => {
    const { job } = shift(1, () => false);
    wait(job, 10, me(1000));
    expect(job.phase).toBe('out');
  });
  it('several patients in a row, and shifts grow with the good ones', () => {
    const { job, paid } = shift(2);
    wait(job, 3.3, me(1000));
    wait(job, 3.3, me(0));
    expect(job.end).toBeNull();
    expect(job.waiting()?.x).toBe(1100);
    wait(job, 3.3, me(1100));
    wait(job, 3.3, me(0));
    expect(job.end?.won).toBe(true);
    expect(paid).toHaveLength(2);
    expect([0, 2, 5].map(shiftOf)).toEqual([1, 2, 3]);
  });
  it('the hospital of Benrath is there; by default no real one shows', () => {
    expect(HOSPITALS.map((h) => h.name)).toContain('Krankenhaus Benrath');
    expect(HOSPITALS.map(hospitalName).filter((n) => HOSPITALS.some((h) => h.name === n))).toEqual([]);
  });
});

describe('the special delivery', () => {
  const start = () => {
    const paid: number[] = [];
    const hooks: (JobHook | null)[] = [];
    return { paid, hooks, work: new Special('Test', address(1000, 1200), { pay: (c) => void paid.push(c), say: () => {}, police: (h) => void hooks.push(h) }) };
  };
  it('pays three to four times an ordinary order, once, on arrival', () => {
    const { paid, work } = start();
    const usual = payOf(1200, 1);
    expect(specialPay(1200) / usual).toBeGreaterThan(3);
    expect(specialPay(1200) / usual).toBeLessThan(4);
    work.update(DT, me({ x: 1000, speed: 0 }));
    work.update(DT, me({ x: 1000, speed: 0 }));
    expect(paid).toEqual([specialPay(1200)]);
    expect(work.end).toMatchObject({ title: 'Abgeliefert', won: true });
  });
  it('stopped by the police: box and money gone, and it takes no fine itself', () => {
    const { paid, hooks, work } = start();
    expect(hooks[0]!.burden!()).toEqual(BURDEN);
    // what the plate says is what the police can take at the worst
    const worst = consequences({ stage: 5, balance: 1e7, inVehicle: true, gaveUp: false, fine: BURDEN.fine }).fine / 100;
    expect(work.board().bars.find((b) => b.id === 'job-fine')!.text).toBe(`bis ${worst} €`);
    work.caught();
    expect(work.end).toMatchObject({ title: 'Erwischt', won: false });
    expect(work.earned).toBe(0);
    expect(paid).toEqual([]);
    work.dispose();
    expect(hooks).toHaveLength(2);
    expect(hooks[1]).toBeNull();
  });
  it('never leads near a school, a day nursery or a playground', () => {
    expect(avoid.xz.length / 2).toBeGreaterThan(1500);
    expect(clearOf({ x: avoid.xz[0]! + 100, z: avoid.xz[1]! })).toBe(false);
    for (let i = 0; i < 60; i++) {
      const from = KITCHENS[(i * 7) % KITCHENS.length]!;
      const a = specialAddress(wideTown, from, seeded(`s${i}`));
      if (a) expect(clearOf(a)).toBe(true);
    }
  });
});

/** Roads everywhere. */
const wideTown = {
  bounds: { x0: -11000, x1: 4000, z0: -9000, z1: 4000 },
  nearestRoad: (x: number, z: number) => ({ x, z, heading: 0, class: 'residential', name: `Weg ${Math.round(x)}`, width: 6, distance: 0 }),
  roadSpots: () => [],
  route: (a: { x: number; z: number }, b: { x: number; z: number }) => ({ points: [a, b] }),
} as unknown as Parameters<typeof specialAddress>[0];
