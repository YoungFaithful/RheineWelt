// Ordering at the breweries, the waiter who runs after somebody, the round, and what the region's file says of the places.
import { describe, expect, it } from 'vitest';
import { answerTo, CHASE, chaseEnds, crowdAt, drift, DRINKS, isOpen, Round, sway, Tally } from '../../src/game/events/pubs/rules';
import { alongLine, frameOf, PLACES, problemsOf } from '../../src/game/events/pubs/plan';
import evening from '@region/content/events/laengste-theke.json';

describe('the card', () => {
  it('has four drinks: one is brought, two are ignored, one is a mistake', () => {
    expect(DRINKS.map(answerTo)).toEqual(['serves', 'ignores', 'ignores', 'chases']);
  });
  it('is open from the morning to an hour after midnight, and fullest in the evening', () => {
    expect([9.5, 10, 23.9, 0.5, 1.5].map(isOpen)).toEqual([false, true, true, true, false]);
    expect(crowdAt(12)).toBeLessThan(crowdAt(17));
    expect(crowdAt(20)).toBe(1);
    expect(crowdAt(0.5)).toBeGreaterThan(0);
    expect(crowdAt(4)).toBe(0);
  });
});

describe('the mat', () => {
  it('counts strokes by house, starts anew each day and survives a save', () => {
    const t = new Tally();
    t.on('a');
    t.add('x');
    t.add('x');
    t.add('y');
    const copy = new Tally();
    copy.restore(JSON.parse(JSON.stringify(t.save())));
    expect([copy.of('x'), copy.all]).toEqual([2, 3]);
    copy.on('b');
    expect(copy.all).toBe(0);
    copy.restore('rubbish');
    expect(copy.all).toBe(0);
  });
  it('pays for getting away once a day at each house', () => {
    const t = new Tally();
    t.on('a');
    expect([t.prize('x'), t.prize('x'), t.prize('y')]).toEqual([CHASE.prize, 0, CHASE.prize]);
  });
});

describe('the chase', () => {
  const o = { t: 5, toPlayer: 6, fromHouse: 20, up: 0, onFoot: true };
  it('ends with a shove, out of breath, out of sight, or too far from the house', () => {
    expect(chaseEnds(o)).toBeNull();
    expect(chaseEnds({ ...o, toPlayer: 1 })).toBe('grabbed');
    expect(chaseEnds({ ...o, toPlayer: 1, up: 4 })).toBeNull();
    expect(chaseEnds({ ...o, toPlayer: 40 })).toBe('lost');
    expect(chaseEnds({ ...o, fromHouse: 200 })).toBe('leash');
    expect(chaseEnds({ ...o, t: 60 })).toBe('puffed');
    expect(chaseEnds({ ...o, onFoot: false })).toBe('lost');
  });
  it('gives a head start', () => expect(chaseEnds({ ...o, t: 0.5, toPlayer: 1 })).toBeNull());
});

describe('the sway', () => {
  it('grows with each glass, has an end, and turns nobody round', () => {
    expect(sway(0, 100)).toBe(0);
    expect(sway(1, 100)).toBeLessThan(sway(3, 100));
    expect(sway(20, 100)).toBe(1);
    expect(sway(3, 0)).toBe(0);
    for (let t = 0; t < 200; t += 0.1) expect(Math.abs(drift(t, 1))).toBeLessThan(0.5);
  });
});

describe('the round', () => {
  const make = (): Round => new Round(['a', 'b'], 100);
  it('is won with one glass in every house, in any order', () => {
    const r = make();
    expect(r.drank('a')).toBe(false);
    r.begin();
    expect([r.drank('b'), r.drank('b'), r.drank('c')]).toEqual([true, false, false]);
    expect(r.next({ x: 0, z: 0 }, () => ({ x: 1, z: 1 }))).toBe('a');
    r.update(30, true);
    r.drank('a');
    expect([r.phase, r.taken]).toEqual(['won', 30]);
  });
  it('is over when the time is up, or after a while on wheels', () => {
    const r = make();
    r.begin();
    r.update(101, true);
    expect(r.phase).toBe('late');
    r.begin();
    expect([r.update(3, false), r.update(2, false), r.phase]).toEqual([false, true, 'off']);
  });
});

describe('the places of the region', () => {
  it('fit together', () => expect(problemsOf(PLACES)).toEqual([]));
  it('are the four breweries and two windows, and the evening names this part', () => {
    expect(PLACES.breweries.map((b) => b.nameReal)).toEqual(['Zum Uerige', 'Zum Schlüssel', 'Im Füchschen', 'Frankenheim']);
    expect(PLACES.hatches).toHaveLength(2);
    expect([evening.id, evening.part]).toEqual([PLACES.round.event, 'pubs']);
  });
  it('look away from their walls: every table stands on the street side', () => {
    const street = { 'brauerei-berger-strasse': [-6570, -8213], 'brauerei-bolkerstrasse': [-6386, -8337.6], 'brauerei-ratinger-strasse': [-6330, -8696], 'brauerei-wielandstrasse': [-5100, -8625] } as Record<string, [number, number]>;
    for (const b of PLACES.breweries) {
      const f = frameOf(b.front);
      const [x, z] = street[b.id]!;
      const m = f.at(f.length / 2, 0);
      expect((x - m.x) * f.nx + (z - m.z) * f.nz, b.id).toBeGreaterThan(1);
    }
  });
  it('measure along a line', () => expect(alongLine([0, 0, 10, 0, 10, 10], 5).map((p) => [p.x, p.z])).toEqual([[2.5, 0], [7.5, 0], [10, 2.5], [10, 7.5]]));
});
