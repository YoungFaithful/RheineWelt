import { expect, it } from 'vitest';
import type { KerbLine, ParkingRow } from '../../src/core/types';
import { KerbIndex } from '../../src/world/dressing/geometry';
import { placeWear } from '../../src/world/dressing/place-wear';
import type { Site } from '../../src/world/dressing/site';
import { Surface } from '../../src/world/dressing/surface-map';

// 600 m of kerb along +x: lanes in front of it (z < 0), 3 m of pavement behind; trees from x = 100 to 200, houses on the south side from 300 on
const kerb: KerbLine = { id: 'k', part: 0, road: 'r', class: 'residential', name: null, behind: 'pavement', line: [0, 0, 600, 0], top: [0.12, 0.12], depth: [3, 3], drops: [[50, 54, 'driveway']] };
const parking: ParkingRow[] = [{ kind: 'lane', road: 'r', name: null, from: 'rule', side: 'right', length: 200, width: 2, dir: 90, line: [400, -1.2, 600, -1.2] }];
const site = (at = (z: number): Surface => (z < 0 ? Surface.lane : z < 3 ? Surface.pavement : Surface.none)): Site => ({
  kerbs: new KerbIndex([kerb]), wants: () => true, surface: { at: (_: number, z: number) => at(z) },
  trunk: ({ x }: { x: number }) => x > 100 && x < 200, houses: { has: (x: number, z: number) => x > 300 && z > 4 },
}) as unknown as Site;
const decals = placeWear(site(), parking);
const of = (kind: string) => decals.filter((d) => d.kind === `decal-${kind}`);

it('marks lie where they have a reason: leaves under trees, moss at the back in the shade, oil where cars stand', () => {
  expect(of('leaves').length).toBeGreaterThan(10);
  for (const d of of('leaves')) expect(d.x > 95 && d.x < 205 && d.z > 0).toBe(true);
  for (const d of of('moss')) expect(d.z).toBeGreaterThan(2.7);
  const shady = of('moss').filter((d) => d.x > 300).length / 300;
  expect(shady).toBeGreaterThan((4 * of('moss').filter((d) => d.x < 300).length) / 300);
  const oil = of('stain').filter((d) => d.z < 0);
  expect(oil.length).toBeGreaterThan(8);
  for (const d of of('stain')) expect(d.x).toBeGreaterThan(398);
  for (const d of oil) for (const o of oil) if (o !== d) expect(Math.hypot(o.x - d.x, o.z - d.z)).toBeGreaterThan(10);
  for (const kind of ['valve', 'hydrant', 'manhole', 'gum', 'litter']) expect(of(kind).length, kind).toBeGreaterThan(0);
});

it('is the same in every run and keeps off lawns', () => {
  expect(placeWear(site(), parking)).toEqual(decals);
  expect(placeWear(site(() => Surface.verge), parking)).toEqual([]);
});
