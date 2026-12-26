import { describe, expect, it } from 'vitest';
import list from '../../regions/de-0211-duesseldorf/content/posters.json';
import type { RoadLine } from '../../src/core/types';
import type { Placed } from '../../src/world/dressing/catalogue';
import { canDraw } from '../../src/world/dressing/posters/look';
import { BARE, PAPER, placePosters } from '../../src/world/dressing/posters/place';
import { quarterOf } from '../../src/world/dressing/quarter';
import { Site, type SiteTile } from '../../src/world/dressing/site';
import { SurfaceMap } from '../../src/world/dressing/surface-map';

const road = { class: 'residential', name: 'Am Bahndamm', width: 6, line: [0, 14, 400, 14] } as RoadLine;
const garage = { fn: '31001_2463', ring: [20, 20, 380, 20, 380, 30, 20, 30] };
const house = { fn: '31001_1000', ring: [20, -10, 60, -10, 60, -20, 20, -20] };
function hang(objects: Placed[], points: unknown[] = []) {
  const tiles = [{ id: 'a', points, invented: [], barriers: [], roads: [road], buildings: [garage, house], areas: [], water: [], trees: [], shrubs: [] } as unknown as SiteTile];
  const site = new Site(tiles, [], new SurfaceMap({ x0: -50, z0: -50, x1: 450, z1: 50 } as never), () => 5);
  const models = Object.fromEntries(['litfass', 'shelter', 'lamp-park'].map((m) => [m, {}]));
  return placePosters(site, tiles, objects, { models } as never, quarterOf(site, tiles), { x0: 0, z0: -50, x1: 400, z1: 50 });
}
const thing = (id: string, model: string, x: number, more: Partial<Placed> = {}): Placed => ({ id, model, x, y: 5, z: 9, rotation: 0.4, ...more });

describe('posters', () => {
  it('cover a pillar all round: paper first, six by two sheets on it', () => {
    const list = hang([thing('p', 'litfass', 10)]).filter((o) => o.id.startsWith('p#'));
    expect(list.filter((o) => o.pick === BARE)).toHaveLength(6);
    expect(list).toHaveLength(18);
    expect(new Set(list.map((o) => o.id)).size).toBe(18);
    for (const o of list) expect(o.y - o.h / 2 > 5.3 && o.y + o.h / 2 < 8, `${o.y} ${o.h}`).toBe(true);
  });
  it('hang on both sides of a shelter case, and further out on a wider one', () => {
    const [a, b] = hang([thing('s', 'shelter', 50)]).filter((o) => o.id.startsWith('s#'));
    expect(Math.hypot(a!.x - b!.x, a!.z - b!.z)).toBeCloseTo(0.18, 5);
    expect(Math.cos(a!.r - b!.r)).toBeCloseTo(-1, 5);
    const wide = hang([thing('s', 'shelter', 50, { scaleX: 1.5 })]).find((o) => o.id === 's#poster0')!;
    expect(Math.hypot(wide.x - 50, wide.z - 9)).toBeCloseTo(1.92 * 1.5 + 0.09, 5);
  });
  it('hang in pairs on some lamp posts, never on one with signs', () => {
    const lamps = Array.from({ length: 60 }, (_, i) => thing(`l${i}`, 'lamp-park', 5 + i * 6));
    const n = (o: Placed[]): number => hang(o).filter((p) => p.id.startsWith('l')).length;
    expect(n(lamps) % 2).toBe(0);
    expect(n(lamps)).toBeLessThan(60);
    expect(n(lamps.map((l) => ({ ...l, signs: {} as never })))).toBe(0);
  });
  it('stand on the garage wall that looks at the street, and a mapped board hangs on the house beside it', () => {
    const wall = hang([]).filter((o) => o.id.startsWith('poster'));
    expect(wall.length).toBeGreaterThan(2);
    for (const o of wall) expect([Math.abs(o.z - 20) < 0.1, Math.cos(o.r) < -0.99]).toEqual([true, true]);
    const board = hang([], [{ id: 'b', kind: 'billboard', x: 40, z: -8 }]).filter((o) => o.w > 1);
    expect(board).toHaveLength(3);
    for (const o of board) expect(Math.abs(o.z + 10)).toBeLessThan(0.1);
    expect(hang([], [{ id: 'b', kind: 'billboard', x: 200, z: -40 }]).filter((o) => o.w > 1)).toEqual([]);
  });
  it('has a cell and a picture for every one in the list', () => {
    expect(list.length).toBeLessThanOrEqual(PAPER);
    for (const p of list) expect([canDraw(p.picture), p.colours.length, p.lines.length <= 3], p.id).toEqual([true, 3, true]);
  });
});
