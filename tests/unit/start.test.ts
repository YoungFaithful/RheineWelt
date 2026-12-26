// Where a new game begins (src/core/start.ts), with the region's own places.
import { expect, it } from 'vitest';
import { apart } from '../../src/core/coords';
import { buildContent } from '../../src/core/content';
import { chooseStart, firstHome, groundIn } from '../../src/core/start';
import { COURSES } from '../../src/game/street/races/courses';
import { readContent } from './content-helper';

const content = () => buildContent(readContent());
const tile = (x0: number, z0: number) => ({ x0, z0 }) as never;
const centre = groundIn({ tileSize: 500, tiles: [tile(0, -500), tile(0, -1000), tile(500, -500), tile(500, -1000)] });

it('begins by the river below the castle tower, the car on the street close by', () => {
  const c = content();
  chooseStart(c, () => true);
  const [me, car] = [c.place(c.config.startPlace), c.place(c.config.vehicles[0]!.place)];
  expect(c.config.startPlace).toBe('rheinufer-schlossturm');
  expect(apart(me, { x: -6628, z: -8473 })).toBeLessThan(80);
  expect(apart(me, car)).toBeLessThan(45);
  expect(c.config.besideRace).toBeUndefined();
  const near = Math.min(...COURSES.filter((r) => r.first).map((r) => apart(car, { x: r.via[0]![0], z: r.via[0]![1] })));
  expect(near).toBeLessThan(900);
});

it('begins at the palace where the world is only the four first tiles, or by the address', () => {
  const small = content();
  chooseStart(small, centre);
  const asked = content();
  chooseStart(asked, () => true, 'schloss');
  for (const c of [small, asked]) expect([c.config.startPlace, c.config.vehicles[0]!.place, c.config.vehicles[0]!.id, c.config.besideRace, c.config.welcome]).toEqual(['schloss-ehrenhof', 'schloss-ostplatz', 'auto-1', true, undefined]);
  const c = content();
  chooseStart(c, () => true, 'nirgends');
  expect(c.config.startPlace).toBe('rheinufer-schlossturm');
  expect(firstHome(c)).toMatchObject({ id: 'schloss-ehrenhof' });
});
