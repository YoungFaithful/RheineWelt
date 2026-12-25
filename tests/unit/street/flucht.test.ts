// The getaway driver without a browser: the job from the van to the press, what draws attention, what the police
// change, how it fails, and the list of places.
import { afterEach, describe, expect, it } from 'vitest';
import { useRealNames } from '../../../src/core/names';
import { consequences } from '../../../src/game/blaulicht/rules';
import { Getaway, payOf, TUNE, type PoliceView, type Way } from '../../../src/game/street/flucht/getaway';
import { HEISTS, HOMES, YARDS } from '../../../src/game/street/flucht/places';
import type { Address } from '../../../src/game/street/jobs/addresses';
import { payBy } from '../../../src/game/street/jobs/pay';
import type { Me } from '../../../src/game/street/jobs/work';

const DT = 0.1;
const at = (x: number, metres = 2000): Address => ({ x, z: 0, radius: 5, street: `Straße ${x}`, label: `Haus ${x}`, metres, heading: 0 });
const WAY: Way = { target: at(100), home: at(2000), yard: at(4000), victim: 'Juwelier Test', quarter: 'Eller', yardName: 'Schrottplatz', inside: 40, pay: 1 };

function job() {
  const log: string[] = [];
  const paid: number[] = [];
  const police: PoliceView = { stage: 0, seen: false, unseenFor: Infinity };
  const world = { inside: true, van: true };
  const g = new Getaway('Test', WAY, {
    inside: () => world.inside,
    van: () => (world.van ? { x: 0, z: 0 } : null),
    crew: (w) => void log.push(w),
    bell: (on) => void log.push(on ? 'bell' : 'quiet'),
    step: () => {},
    police: () => police,
    call: (known) => void log.push(`call ${known}`),
    scrap: () => void log.push('scrap'),
    dispose: () => void log.push('dispose'),
  }, { pay: (c) => void paid.push(c), say: () => {} });
  const run = (seconds: number, x: number, over: Partial<Me> = {}): void => {
    for (let t = 0; t < seconds && !g.end; t += DT) g.update(DT, { x, z: 0, speed: 0, heading: 0, air: false, hit: 0, riding: world.inside, ...over });
  };
  /** To the kerb of the target, the crew inside. */
  const arrive = (): void => {
    run(0.2, 0);
    run(2, 100);
  };
  return { g, log, paid, police, world, run, arrive };
}

describe('the getaway van', () => {
  it('a calm run: in, wait, out, home, yard, full pay with the third on top', () => {
    const j = job();
    expect(j.g.phase).toBe('van');
    j.arrive();
    expect(j.g.phase).toBe('inside');
    j.run(WAY.inside - TUNE.bell + 0.5, 100);
    expect(j.g.phase).toBe('bell');
    j.run(TUNE.bell + 0.5, 100);
    expect(j.g.phase).toBe('load');
    expect(j.g.load).toBeCloseTo(1, 1);
    j.run(TUNE.load + 0.5, 100);
    expect(j.g.phase).toBe('flee');
    expect(j.log).toContain('call false');
    j.run(2, 2000);
    expect(j.g.phase).toBe('yard');
    j.run(2, 4000);
    expect(j.g.end?.won).toBe(true);
    expect(j.paid).toEqual([payOf(WAY.pay, j.g.load, true)]);
    expect(j.g.end!.points).toBe(j.paid[0]! / 100);
    expect(j.log.filter((l) => l !== 'quiet')).toEqual(['wait', 'aboard', 'in', 'bell', 'out', 'aboard', 'call false', 'home', 'scrap']);
  });

  it('three presses of the horn: the bell at once, little loot, and the van is known', () => {
    const j = job();
    j.arrive();
    j.run(5, 100);
    for (let i = 0; i < 3; i++) j.g.horn();
    j.run(0.2, 100);
    expect(j.g.phase).toBe('bell');
    j.run(TUNE.rush + TUNE.load + 1, 100);
    expect(j.g.phase).toBe('flee');
    expect(j.g.load).toBeLessThan(0.2);
    expect(j.log).toContain('call true');
  });

  it('a patrol may come past on the way and early on, not when the bell rings', () => {
    const j = job();
    j.arrive();
    expect(j.g.calm).toBe(true);
    j.run(WAY.inside / 2 + 1, 100);
    expect([j.g.phase, j.g.calm]).toEqual(['inside', false]);
  });

  it('the horn on the way there does nothing', () => {
    const j = job();
    j.run(0.2, 0);
    j.g.horn();
    expect(j.g.attention).toBe(0);
  });

  it('off the mark draws attention, far away ends it', () => {
    const j = job();
    j.arrive();
    j.run(4, 125);
    expect(j.g.attention).toBeGreaterThan(0.2);
    j.run(0.2, 100 + TUNE.gone + 5);
    expect(j.g.end?.won).toBe(false);
  });

  it('nobody at the mark when they come out: they leave without him', () => {
    const j = job();
    j.arrive();
    j.run(WAY.inside + 1, 100);
    j.run(TUNE.patience + 1, 130);
    expect(j.g.end?.title).toBe('Nicht da gewesen');
  });

  it('with the police behind him nobody goes in, and nobody gets out', () => {
    const j = job();
    Object.assign(j.police, { stage: 1 });
    j.arrive();
    expect(j.g.phase).toBe('ride');
    Object.assign(j.police, { stage: 0 });
    j.run(2, 100);
    j.run(WAY.inside + TUNE.load + 2, 100);
    expect(j.g.phase).toBe('flee');
    Object.assign(j.police, { stage: 2, seen: true, unseenFor: 0 });
    j.run(5, 2000);
    expect(j.g.phase).toBe('flee');
    Object.assign(j.police, { seen: false, unseenFor: TUNE.unseen + 1 }); // out of sight is enough
    j.run(2, 2000);
    expect(j.g.phase).toBe('yard');
    j.run(2, 4000);
    expect(j.paid).toEqual([payOf(WAY.pay, j.g.load, false)]); // two stars: no third on top
  });

  it('caught, given up, van gone, walked away: over, nothing paid', () => {
    for (const [title, end] of [
      ['Geschnappt', (j: ReturnType<typeof job>) => j.g.caught()],
      ['Abgebrochen', (j: ReturnType<typeof job>) => j.g.quit('Aufgegeben.')],
      ['Van weg', (j: ReturnType<typeof job>) => ((j.world.van = false), j.run(0.2, 0))],
      ['Stehen gelassen', (j: ReturnType<typeof job>) => ((j.world.inside = false), j.run(TUNE.onFoot + 1, 100))],
    ] as const) {
      const j = job();
      j.arrive();
      end(j);
      expect(j.g.end).toMatchObject({ title, won: false });
      expect(j.paid).toEqual([]);
    }
  });

  it('more for a full load and for a clean run', () => {
    payBy(() => 4, () => 2500); // the factor of the other jobs is not asked
    expect(payOf(1, 1, true)).toBe(500_000); // two won races
    expect(payOf(1, 0, true)).toBe(200_000);
    expect(payOf(0.5, 1, true)).toBe(250_000);
    expect(payOf(1, 1, false)).toBe(370_000);
    payBy(() => 1);
  });

  it('caught with the bags costs a fine at one star too, never more than half of what he has', () => {
    const o = { stage: 1 as const, inVehicle: true, gaveUp: false };
    expect(consequences({ ...o, balance: 100_000 }).fine).toBe(0);
    expect(consequences({ ...o, balance: 100_000, fine: 4 }).fine).toBe(4_000);
    expect(consequences({ ...o, balance: 1_000, fine: 4 }).fine).toBe(500);
  });
});

describe('the places', () => {
  afterEach(() => useRealNames(false));
  it('each has a line to announce it, and homes with a yard', () => {
    expect(new Set(HEISTS.map((h) => h.id)).size).toBe(HEISTS.length);
    for (const h of HEISTS) {
      expect(h.teaser.length).toBeGreaterThan(20);
      expect(h.homes.length).toBeGreaterThan(1);
      for (const id of h.homes) expect(YARDS[HOMES[id].yard]).toBeDefined();
    }
  });
  it('a published build names no real victim', () => {
    expect(HEISTS.map((h) => h.victim()).join()).not.toContain('Kunstpalast');
    useRealNames(true);
    expect(HEISTS.map((h) => h.victim()).join()).toContain('Kunstpalast');
  });
});
