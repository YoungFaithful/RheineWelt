// A map jump in a car to a place far away: what happens while and after the place is made solid.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const found = vi.hoisted(() => ({ spot: null as { x: number; y: number; z: number; heading: number } | null }));
vi.mock('../../src/cheats/spots', async (real) => ({ ...(await real<object>()), jumpSpot: () => found.spot }));
const { Extras } = await import('../../src/cheats/extras');

const DECK = { x: 500, z: 500, y: 40, heading: 0 };
const UNDER = { x: 520, y: 20, z: 505, heading: 0 };

function setUp(deck: typeof DECK | null) {
  let at = { x: 0, y: 10, z: 0 };
  let solid = false;
  const said: string[] = [];
  const teleport = (x: number, z: number, _h: number, y = 20): void => void (at = { x, y, z });
  const player = { mode: 'car', cars: () => [{ kind: 'estate' }], car: { position: () => ({ ...at }) }, getPosition: () => ({ ...at, y: 20 }), // the ground under a bridge, not the car
    getHeading: () => 0, waters: () => [], teleport };
  const world = { isSolid: () => solid, deckPoint: () => deck, roadSpots: () => [{ x: 510, z: 510, heading: 0 }], prepare: async () => ((solid = true), () => {}) };
  const extras = Object.create(Extras.prototype) as InstanceType<typeof Extras>;
  Object.assign(extras, { jumps: 0, cheats: { land: {}, say: (t: string) => said.push(t), done: () => {}, ctx: { player, world, game: { cheat: { people: () => [] } } } } });
  return { said, at: () => at, go: () => (extras as unknown as { jumpPrepared(p: object): Promise<void> }).jumpPrepared({ x: 500, z: 500 }) };
}

describe('a far map jump in a car', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('stays on the deck: his own car takes the place the search looks at', async () => {
    found.spot = null;
    const t = setUp(DECK);
    await t.go();
    expect(t.at()).toMatchObject({ x: 500, y: 40, z: 500 });
    found.spot = UNDER; // the deck is taken by himself, so the search names the bank
    await vi.advanceTimersByTimeAsync(20_000);
    expect(t.at()).toMatchObject({ x: 500, y: 40, z: 500 });
  });

  it('no room at the first look: set on the street, and looked for again', async () => {
    found.spot = null;
    const t = setUp(null);
    await t.go();
    expect(t.said).toEqual([]);
    expect(t.at()).toMatchObject({ x: 510, z: 510 });
    found.spot = UNDER;
    await vi.advanceTimersByTimeAsync(1000);
    expect(t.at()).toMatchObject({ x: 520, z: 505 });
  });

  it('no room for good: back where he came from', async () => {
    found.spot = null;
    const t = setUp(null);
    await t.go();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(t.at()).toMatchObject({ x: 0, z: 0 });
    expect(t.said).toEqual(['Da ist kein Platz']);
  });
});
