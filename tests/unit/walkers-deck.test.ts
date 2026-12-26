// People and strips closed for an event, on the ground and on a deck (a bridge, the lid of a tunnel), whose height only the way knows.
import { afterEach, expect, it } from 'vitest';
import type { Way } from '../../src/people/ways';
import { closeToWalkers, forgetClearings, isClosedToWalkers } from '../../src/world/clearings';
import { populate, type Town } from './people-helper';

/** Flat ground at 0 that reads as water throughout, no streets. */
const town = {
  net: { route: () => null, nearestRoad: () => null, roadSpots: () => [] },
  field: { groundAt: () => 0 }, standAt: () => 0, free: () => true, forbidden: () => true, onTrack: () => false,
  data: [], physics: { addObstacles: () => {} },
} as unknown as Town;

/** Eastwards along z = 0, that high above the ground. */
function wayAt(height: number, length = 60): Way {
  const n = length + 1;
  const row = (f: (i: number) => number): Float32Array => Float32Array.from({ length: n }, (_, i) => f(i));
  return { n, x: row((i) => i), y: row(() => height), z: row(() => 0), s: row((i) => i), left: row(() => 1), right: row(() => 1), crossing: new Uint8Array(n), length } as unknown as Way;
}

afterEach(forgetClearings);

/** How far east somebody gets in half a minute who starts at x = 5. */
async function walk(): Promise<number> {
  const t = populate(town, { x: 20, z: 12 });
  t.tick();
  const inside = t.walkers as unknown as { add(way: Way, s: number, lane: number, look: string, pace: number, cut: boolean): (typeof t.walkers.list)[number] };
  const w = inside.add(wayAt(3), 5, 0, t.library.list()[0]!.id, 1, true);
  await t.load();
  w.rest = 1e9; // he does not stop to look round
  expect(w.y).toBe(3);
  let most = w.x;
  for (let i = 0; i < 60 * 30; i++) {
    t.tick();
    most = Math.max(most, w.x);
  }
  t.end();
  return most;
}

it('somebody on a deck stops before a strip that is closed for an event', async () => {
  closeToWalkers([[20, -5], [20, 5]], 3);
  const most = await walk();
  expect(most, 'comes up to it').toBeGreaterThan(15);
  expect(most, 'but not onto it').toBeLessThan(17.01);
});

it('what lies below the deck does not stop him, nor a strip that is open again', async () => {
  closeToWalkers([[20, -5], [20, 5]], 3)();
  expect(await walk()).toBeGreaterThan(30);
});

/** The town on dry ground, with ways that were planned before anything was closed. */
function crowd(height: number): ReturnType<typeof populate> {
  const t = populate({ ...town, forbidden: (x: number, z: number) => isClosedToWalkers({ x, z }) } as unknown as Town, { x: 30, z: 25 });
  (t.walkers as unknown as { ways: Way[] }).ways = Array.from({ length: 8 }, () => wayAt(height));
  return t;
}
const STRIP = [[20, -5], [20, 5]];
const closedIn = (t: ReturnType<typeof populate>): number => t.walkers.list.filter((w) => isClosedToWalkers(w)).length;

it.each([['the ground', 0], ['a deck', 3]])('on %s nobody is placed inside a closed strip, and who is there when it closes is taken away at once', (_, height) => {
  const open = closeToWalkers(STRIP, 8);
  const t = crowd(height);
  t.tick();
  expect(t.walkers.list.length).toBeGreaterThan(8);
  for (let i = 0; i < 60 * 20; i++) {
    t.tick();
    expect(closedIn(t)).toBe(0);
  }
  t.end();

  open();
  const u = crowd(height);
  u.walkers.stand('stall', [{ x: 20, z: 0, heading: 0 }]);
  u.tick();
  closeToWalkers(STRIP, 8);
  expect(closedIn(u), 'there before').toBeGreaterThan(1);
  u.tick();
  // who was put there on purpose stays: the people of the event itself
  expect(u.walkers.list.filter((w) => isClosedToWalkers(w)).map((w) => w.post !== null)).toEqual([true]);
  u.end();
});
