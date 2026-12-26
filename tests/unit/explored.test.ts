// What the player has uncovered of the map (src/core/explored.ts).
import { afterEach, describe, expect, it } from 'vitest';
import { createEvents, type GameEvents } from '../../src/core/events';
import { CELL, Explored, UNCOVER_RADIUS, explored, trackExplored, uncoverAll, uncovered } from '../../src/core/explored';
import { SaveService } from '../../src/core/save';
import { setSwitch } from '../../src/core/switches';

const WORLD = { x0: -11000, x1: 4000, z0: -9000, z1: 4000 };
const at = (x: number, z: number) => ({ x, y: 0, z, heading: 0, view: 0, speed: 0, mode: 'foot', car: { x, z, heading: 0 } }) as GameEvents['player.moved'];
const store = () => {
  const data = new Map<string, string>();
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) };
};

describe('the grid', () => {
  it('is covered at first; being somewhere uncovers a circle', () => {
    const e = new Explored(WORLD);
    expect(e.has(0, 0)).toBe(false);
    expect(e.uncover(0, 0)).toBe(true);
    expect(e.has(0, 0)).toBe(true);
    for (const a of [0, 1, 2, 3, 4, 5, 6]) {
      const [x, z] = [Math.cos(a), Math.sin(a)];
      expect(e.has(x * (UNCOVER_RADIUS - CELL), z * (UNCOVER_RADIUS - CELL))).toBe(true);
      expect(e.has(x * (UNCOVER_RADIUS + CELL), z * (UNCOVER_RADIUS + CELL))).toBe(false);
    }
    const { version } = e;
    expect(e.uncover(0, 0)).toBe(false); // nothing new
    expect(e.version).toBe(version);
  });

  it('knows nothing beyond the world, and does not mind its edge', () => {
    const e = new Explored(WORLD);
    e.uncover(3990, 3990);
    expect(e.has(3990, 3990)).toBe(true);
    expect(e.has(4100, 3990)).toBe(false);
    expect(e.has(-10990, 3990)).toBe(false); // no wrapping round
  });

  it('comes back from the save, also in a world that has grown', () => {
    const e = new Explored(WORLD);
    e.uncover(-3000, -2000);
    const raw = JSON.parse(JSON.stringify(e.save()));
    expect(JSON.stringify(raw).length).toBeLessThan(2000);
    for (const world of [WORLD, { x0: -14000, x1: 6000, z0: -12000, z1: 7000 }]) {
      const f = new Explored(world);
      f.restore(raw);
      for (let x = -11000 + CELL / 2; x < 4000; x += CELL) for (let z = -9000 + CELL / 2; z < 4000; z += CELL) if (f.has(x, z) !== e.has(x, z)) throw new Error(`${x} ${z}`);
      expect(f.has(-13000, -11000)).toBe(false);
    }
  });

  it('keeps what was uncovered through a visit in a smaller world', () => {
    const large = new Explored(WORLD);
    large.uncover(-8000, -7000);
    const small = new Explored({ x0: 0, x1: 1000, z0: -1000, z1: 0 });
    small.restore(JSON.parse(JSON.stringify(large.save())));
    small.uncover(500, -500);
    const again = new Explored(WORLD);
    again.restore(JSON.parse(JSON.stringify(small.save())));
    expect([again.has(-8000, -7000), again.has(500, -500), again.has(-4000, -3000)]).toEqual([true, true, false]);
    expect([again.x, again.z, again.w, again.h]).toEqual([large.x, large.z, large.w, large.h]);
  });

  it('takes something unreadable for nothing', () => {
    const e = new Explored(WORLD);
    for (const raw of [null, 'x', {}, { ...e.save(), bits: 'ff' }, { ...e.save(), cell: 100 }]) {
      e.uncover(0, 0);
      e.restore(raw);
      expect(e.has(0, 0)).toBe(false);
    }
  });
});

describe('in the game', () => {
  afterEach(() => setSwitch('mapFog', false));

  function game(save: SaveService) {
    const events = createEvents();
    trackExplored(events, save, () => ({ x: 0, z: 0 }));
    events.emit('area.ready', { bounds: WORLD });
    return events;
  }

  it('follows the player and keeps it', () => {
    setSwitch('mapFog', true);
    const disk = store();
    let events = game(new SaveService(disk));
    expect(uncovered(0, 0)).toBe(false);
    events.emit('game.start', { fresh: true });
    events.emit('player.moved', at(0, 0));
    expect(uncovered(0, 0)).toBe(true);
    expect(uncovered(-3500, 0)).toBe(false);
    events.emit('player.moved', at(-2000, 0));
    expect(uncovered(-3500, 0)).toBe(true);

    // the page loaded again
    events = game(new SaveService(disk));
    events.emit('player.moved', at(0, 0)); // put in his place before the save is read
    events.emit('game.start', { fresh: false });
    expect(uncovered(-3500, 0)).toBe(true);
    expect(uncovered(-5000, 0)).toBe(false);
  });

  it('a save from before knows the start and what lies round the player', () => {
    setSwitch('mapFog', true);
    const save = new SaveService(store());
    save.set('street', { owned: [] });
    const events = game(save);
    events.emit('game.start', { fresh: false });
    events.emit('player.moved', at(-6000, -5000));
    expect([uncovered(0, 0), uncovered(-6000, -5000), uncovered(-3000, -2500)]).toEqual([true, true, false]);
    expect(save.get('explored')).toBeTruthy();
  });

  it('the cheat shows everything, a second time only what was driven', () => {
    setSwitch('mapFog', true);
    const save = new SaveService(store());
    game(save).emit('game.start', { fresh: true });
    uncoverAll(true, save);
    expect(uncovered(-9000, -8000)).toBe(true);
    uncoverAll(false, save);
    expect([uncovered(-9000, -8000), uncovered(0, 0)]).toEqual([false, true]);
    expect(explored()!.all).toBe(false);
  });

  it('without the switch everything is known', () => {
    game(new SaveService(store()));
    expect(uncovered(-9000, -8000)).toBe(true);
  });
});
