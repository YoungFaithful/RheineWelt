// Klingelstreich: who comes when, what he sees, the streak, and where the bells are.
import { describe, expect, it } from 'vitest';
import { bellAt, homesNear, windowsOf, type HouseChunk } from '../../../src/game/street/streich/homes';
import { LINES, Tongue } from '../../../src/game/street/streich/lines';
import { DARE, Dare, Look, STREICH, Streak, homeAt, noticed, temper, type Glimpse } from '../../../src/game/street/streich/rules';

const day = { hour: 15, night: false, dog: false, kind: 'house' as const };
const plain = { how: 'one' as const, night: false, near: 20, waiting: false };

describe('a ring', () => {
  it('finds them in at night and often out at noon', () => {
    expect([homeAt(0), homeAt(12), homeAt(18), homeAt(23.9)].map((v) => Math.round(v * 100))).toEqual([100, 60, 86, 100]);
    expect(new Streak().ring('a', 'one', day, () => 0.9).who).toBe('nobody');
    expect(new Streak().ring('a', 'one', { ...day, hour: 23, night: true }, () => 0.9)).toMatchObject({ who: 'door', waiting: false, nth: 1 });
  });
  it('at the same door twice running: they are waiting; after four answers the bell is dead for five minutes', () => {
    const s = new Streak();
    const ring = (id: string) => s.ring(id, 'one', day, () => 0.3);
    expect(ring('a').waiting).toBe(false);
    expect(ring('b').waiting).toBe(false);
    expect(ring('a')).toMatchObject({ waiting: false, nth: 2 });
    expect(ring('a')).toMatchObject({ waiting: true, who: 'door', delay: 0.5 });
    ring('b');
    expect(ring('a')).toMatchObject({ waiting: true, nth: 4 });
    expect(ring('a').who).toBe('off');
    s.update(STREICH.forget + 1, true);
    expect(ring('a')).toMatchObject({ waiting: false, nth: 1 });
  });
  it('on every bell of a block somebody always comes, and sooner', () => {
    const a = new Streak().ring('a', 'all', { ...day, kind: 'flats' }, () => 0.99);
    expect(a.who).toBe('door');
    expect(a.delay).toBeLessThan(2.7);
  });
});

/** Runs from the door for `seconds` at `speed` towards `off` (0 = straight away from it), in plain view, then stands. */
function flight(off: number, speed: number, delay: number, night = false, hiddenFrom = Infinity): Look['phase'] {
  const look = new Look(delay, 1);
  for (let t = 0; t < 12; t += 0.05) {
    const d = 0.8 + Math.min(t, 8) * speed;
    const g: Glimpse = { distance: d, off, clear: d < hiddenFrom };
    look.step(0.05, night, () => [g]);
    if (look.phase === 'seen' || look.phase === 'unseen') return look.phase;
  }
  return look.phase;
}

describe('the look about', () => {
  it('sees who stands there or jogs off in the open', () => {
    expect(flight(0, 0, 2.5)).toBe('seen');
    expect(flight(0, 4, 2.5)).toBe('seen');
  });
  it('misses who sprints round a corner, or far enough before they are at the door', () => {
    expect(flight(1.4, 5.8, 2.5, false, 12)).toBe('unseen');
    expect(flight(0, 5.8, 4.4)).toBe('unseen');
    expect(flight(0, 5.8, 3.4, true)).toBe('unseen');
  });
  it('gives who runs along the wall a moment more than who runs straight across the street', () => {
    expect(noticed({ distance: 12, off: 1.5, clear: true }, 0, false)).toBe(false);
    expect(noticed({ distance: 12, off: 0.2, clear: true }, 0, false)).toBe(true);
    expect(noticed({ distance: 2, off: 3, clear: true }, 0, false)).toBe(true);
    expect(noticed({ distance: 2, off: 0, clear: false }, 0, false)).toBe(false);
  });
  it('from the windows of a block sees him too', () => {
    const look = new Look(0, 1);
    look.step(0.1, false, () => []);
    for (let i = 0; i < 10; i++) look.step(0.05, false, () => [{ distance: 12, off: 0, clear: false }, { distance: 14, off: 0.3, clear: true }]);
    expect(look.phase).toBe('seen');
  });
});

describe('the streak', () => {
  it('pays more by the door up to five-fold, and keeps the best', () => {
    const s = new Streak();
    const got = Array.from({ length: 7 }, () => s.away(plain));
    expect(got.map((g) => g.points)).toEqual([10, 20, 30, 40, 50, 50, 50]);
    expect(got[6]).toMatchObject({ streak: 7, cents: 1000, record: true });
    expect(s.over()).toBe(7);
    expect(s.away(plain)).toMatchObject({ streak: 1, record: false });
    const t = new Streak();
    t.restore(JSON.parse(JSON.stringify(s.save())));
    expect([t.best, t.bestPoints, t.streak]).toEqual([7, 250, 0]);
    t.restore({ best: 'x' });
    expect(t.best).toBe(0);
  });
  it('pays for night, nerve and a whole panel', () => {
    expect(new Streak().away({ how: 'all', night: true, near: 5, waiting: false }).points).toBe(40);
  });
  it('goes to sleep without the next bell, but not while somebody is on his way', () => {
    const s = new Streak();
    s.away(plain);
    expect(s.update(STREICH.window + 1, true)).toBe(false);
    expect(s.update(STREICH.window + 1, false)).toBe(true);
    expect(s.streak).toBe(0);
  });
  it('wins the bet with five in a row in that street, once', () => {
    const d = new Dare();
    expect(d.away(DARE.street, false)).toBe(false);
    for (let i = 0; i < 4; i++) d.away(DARE.street, true);
    d.lost();
    expect(d.away('Hasselsstraße', true)).toBe(false);
    expect(Array.from({ length: 6 }, () => d.away(DARE.street, true))).toEqual([false, false, false, false, true, false]);
  });
});

describe('who has seen him', () => {
  const o = { stood: false, night: false, nth: 1, how: 'one' as const, atDoor: true };
  it('only talks to one who stands there, runs or phones now and then after one who runs', () => {
    expect(temper({ ...o, stood: true }, () => 0)).toBe('scold');
    expect([0.05, 0.3, 0.9].map((r) => temper(o, () => r))).toEqual(['police', 'chase', 'scold']);
    expect(temper({ ...o, atDoor: false }, () => 0.3)).toBe('scold');
  });
});

describe('the lines', () => {
  it('are many, short, and never the same twice running', () => {
    expect(new Set(Object.values(LINES).flat()).size).toBeGreaterThan(40);
    for (const l of Object.values(LINES).flat()) expect(l.length, l).toBeLessThan(76);
    const t = new Tongue(() => 0);
    expect(t.say('who')).not.toBe(t.say('who'));
  });
});

/** Parts as the houses have them: x, y, z, yaw, width, height each. */
function part(name: string, list: number[][]): unknown {
  const m = list.flatMap(([x, y, z, a]) => [Math.cos(a!), 0, -Math.sin(a!), 0, 0, 1, 0, 0, Math.sin(a!), 0, Math.cos(a!), 0, x!, y!, z!, 1]);
  const s = list.flatMap(([, , , , w, h]) => [w!, h!, 0, 0]);
  return { name, count: list.length, instanceMatrix: { array: m }, geometry: { getAttribute: () => ({ array: s }) } };
}

describe('the bells', () => {
  // three doors in a wall that looks east: a home with a plate, one without, and the wide door of a school
  const E = Math.PI / 2;
  const plate = (z: number, w: number) => [0, 1.35, z - (w / 2 + 0.25), E, 0.1, 0.22];
  const chunk = {
    box: { min: { x: -10, z: -30 }, max: { x: 1, z: 30 } },
    near: { children: [part('door1', [[0, 0.2, 0, E, 1, 2.1], [0, 0.2, 8, E, 1, 2.1]]), part('door5', [[0, 0.2, 16, E, 2, 2.2], [0, 0.2, -12, E, 1.75, 2.2]]), part('doorplate', [plate(0, 1), plate(16, 2), plate(-12, 1.75)]), part('win2', [[0, 3.6, 0, E, 1.4, 1.3], [-9, 3.6, 0, E + Math.PI, 1.4, 1.3]]), {}] },
  } as unknown as HouseChunk;

  it('hang at homes only', () => {
    expect(homesNear([chunk], 0, 0, 40).map((h) => [h.z, h.kind])).toEqual([[0, 'house'], [-12, 'flats']]);
    expect(homesNear([chunk], 200, 0, 40)).toEqual([]);
  });
  it('are in reach from outside, not through the wall or from the next door', () => {
    const homes = homesNear([chunk], 0, 0, 40);
    expect(bellAt(homes, { x: 1, y: 0, z: 0 })?.z).toBe(0);
    expect(bellAt(homes, { x: -1, y: 0, z: 0 })).toBeNull();
    expect(bellAt(homes, { x: 1, y: 0, z: 8 })).toBeNull();
    expect(bellAt(homes, { x: 3, y: 0, z: 0 })).toBeNull();
  });
  it('belong to a wall with windows', () => {
    expect(windowsOf([chunk], homesNear([chunk], 0, 0, 5)[0]!)).toHaveLength(1);
  });
});
