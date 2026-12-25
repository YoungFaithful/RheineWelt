// The walkers' questions to the world: where there is room for somebody upright, and where nobody walks.
import { expect, it } from 'vitest';
import { createWalkers } from '../../src/people/street';
import { G_ALL, G_BUILDING, G_OBJECT, G_WALL, groups } from '../../src/player/physics';
import { FEET } from '../../src/player/walker';
import { SURFACE_CLASSES } from '../../src/world/surfaces';
import type { WayWorld } from '../../src/people/ways';

it('asks the physics for a standing body and the map for its surfaces', () => {
  const asked: unknown[][] = [];
  let hit: object | null = null;
  const player = { physics: { world: { intersectionWithShape: (...a: unknown[]) => (asked.push(a), hit) } } };
  const world = { mapTiles: [], surfaceAt: (x: number) => x };
  const walkers = createWalkers({ world, player } as unknown as Parameters<typeof createWalkers>[0]);
  const { free, forbidden } = (walkers as unknown as { ctx: { world: WayWorld } }).ctx.world;
  expect(free(3, 4, 10)).toBe(true);
  hit = {};
  expect(free(3, 4, 10)).toBe(false);
  const [at, turned, , but, among] = asked[0]!;
  expect([at, turned, but, among]).toEqual([{ x: 3, y: 10 + FEET + 0.25, z: 4 }, { x: 0, y: 0, z: 0, w: 1 }, undefined, groups(G_ALL, G_BUILDING | G_OBJECT | G_WALL)]);
  expect(SURFACE_CLASSES.filter((_, i) => forbidden(i, 0)).sort()).toEqual(['ballast', 'building', 'water']);
});
