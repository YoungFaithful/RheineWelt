// Graves in the cemeteries: along the ways, never on them, in a building, by a tree or outside the
// outline, and the same on every visit.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { GroundAt, InventedFurniture, Manifest, RoadLine, StreetEdges, TileData } from '../../src/core/types';
import type { CarCatalogue, Placed, StreetCatalogue } from '../../src/world/dressing/catalogue';
import { pointToSegment, rectCorners, rectSamples, rectsTouch, type Rect } from '../../src/world/dressing/geometry';
import { graveModels } from '../../src/world/dressing/grave-look';
import { GRAVES, graveBodies, placeGraves, type GraveModel } from '../../src/world/dressing/place-graves';
import { Site, type Area, type SiteTile } from '../../src/world/dressing/site';
import { SurfaceMap } from '../../src/world/dressing/surface-map';
import { collisionOf, planDressing } from '../../src/world/dressing/plan';
import { TilePlanner, type Crossings, type TileFiles, type TilePart } from '../../src/world/dressing/tile-plan';
import { parseShrubs, parseTrees } from '../../src/world/layers';
import { insideRing } from '../../src/world/lines';
import { worldDir } from './helpers';

const plot = (g: Placed): Rect => {
  const [w, l] = GRAVES[g.model as GraveModel].plot;
  return { x: g.x, z: g.z, hx: w / 2, hz: l / 2, r: g.rotation };
};
/** Metres from a point to the edge of the nearest way. */
const toWay = (roads: readonly RoadLine[], x: number, z: number): number => {
  let d = Infinity;
  for (const r of roads) for (let i = 0; i + 3 < r.line.length; i += 2) d = Math.min(d, pointToSegment(x, z, r.line[i]!, r.line[i + 1]!, r.line[i + 2]!, r.line[i + 3]!) - r.width / 2);
  return d;
};

describe('a made-up cemetery', () => {
  const way = (id: string, line: number[], width = 2): RoadLine => ({ id, class: 'footway', width, line }) as RoadLine;
  const yard = [10, 10, 130, 10, 130, 90, 10, 90];
  const house = [60, 40, 70, 40, 70, 48, 60, 48];
  const tile = (name?: string): SiteTile => ({
    id: '0_0',
    points: [{ id: 'g', kind: 'gate', x: 10, z: 50 }], invented: [], barriers: [],
    roads: [way('a', [0, 50, 140, 50], 3), way('b', [40, 10, 40, 90]), way('c', [47, 10, 47, 50]), way('d', [90, 90, 95, 70, 110, 60, 130, 58])],
    buildings: [{ ring: house }],
    areas: [{ id: 'w1', kind: 'cemetery', ...(name ? { name } : {}), rings: [yard, [100, 20, 110, 20, 110, 30, 100, 30]] }, { id: 'p', kind: 'parking', rings: [[112, 70, 130, 70, 130, 90, 112, 90]] }],
    water: [{ id: 'k', kind: 'pond', rings: [[20, 70, 30, 70, 30, 80, 20, 80]] }],
    trees: Array.from({ length: 30 }, (_, i) => ({ x: 14 + ((i * 37) % 112), z: 14 + ((i * 23) % 72) })),
    shrubs: [],
  });
  const place = (t: SiteTile, area?: Area, standAt: GroundAt = (x) => 40 + x * 0.02): Placed[] => placeGraves(new Site([t], [], new SurfaceMap({ x0: 0, z0: 0, x1: 500, z1: 500 }), standAt, [], new Set(), [], area));
  const t = tile();
  const graves = place(t);

  it('has rows of graves that keep clear of everything else', () => {
    expect(graves.length).toBeGreaterThan(150);
    for (const g of graves) {
      const q = plot(g);
      for (const [x, z] of rectSamples(q, 0.3)) {
        expect(insideRing(x, z, yard), g.id).toBe(true);
        for (const r of [house, t.areas![0]!.rings[1]!, t.areas![1]!.rings[0]!, t.water![0]!.rings![0]!]) expect(insideRing(x, z, r), g.id).toBe(false);
        expect(toWay(t.roads, x, z), g.id).toBeGreaterThan(0.15);
      }
      for (const p of t.trees) expect(rectsTouch(q, { x: p.x, z: p.z, hx: 0.3, hz: 0.3, r: 0 }), g.id).toBe(false);
      expect(Math.hypot(g.x - 10, g.z - 50)).toBeGreaterThan(5);
    }
    for (const [i, a] of graves.entries()) for (const b of graves.slice(i + 1)) expect(rectsTouch(plot(a), plot(b)), `${a.id} and ${b.id}`).toBe(false);
  });

  it('is the same every time, and in the part of it that is asked for', () => {
    expect(place(tile())).toEqual(graves);
    const near = (g: Placed): boolean => g.x < 60;
    expect(place(t, { x0: 0, z0: 0, x1: 100, z1: 100 }).filter(near)).toEqual(graves.filter(near));
  });

  it('stands level or not at all, and has a solid stone at the head, away from the way', () => {
    expect(place(t, undefined, (x) => x * 0.5)).toEqual([]);
    const bodies = new Map(graveBodies(graves).map((b) => [b.id, b]));
    for (const g of graves) {
      const b = bodies.get(g.id);
      expect(!!b).toBe(g.model !== 'plate');
      if (b && GRAVES[g.model as GraveModel].plot[1] === 2) expect(toWay(t.roads, b.x, b.z) + 1e-6).toBeGreaterThan(0.25 + 0.15);
      if (b) expect(rectCorners(plot(g)).some(([x, z]) => Math.hypot(b.x - x, b.z - z) < 1.1)).toBe(true);
      expect(b?.knock ?? 'solid').toBe('solid');
    }
  });

  it('Jewish cemeteries and war graves have plain stones only; one without ways gets rows too', () => {
    const plain = place(tile('Alter Jüdischer Friedhof'));
    expect(new Set(plain.map((g) => g.model))).toEqual(new Set(['slabtall']));
    const small: SiteTile = { ...tile('Kriegsgräber'), roads: [], areas: [{ id: 'w2', kind: 'cemetery', name: 'Kriegsgräber', rings: [[200, 200, 230, 210, 225, 228, 195, 218]] }] };
    const war = place(small);
    expect(war.length).toBeGreaterThan(30);
    expect(new Set(war.map((g) => g.model))).toEqual(new Set(['slablow']));
  });

  it('with the switch off there is no grave and no solid stone', () => {
    const none = { models: {}, decals: {}, lamps: {} } as unknown as StreetCatalogue;
    const cars = { colours: [], plates: 1, plateCell: [0, 0], models: {} } as unknown as CarCatalogue;
    const bare: SiteTile = { ...tile(), points: [] };
    const plan = (on: boolean) => planDressing({ tiles: [bare], edges: { kerbs: [], parking: [] }, surface: new SurfaceMap({ x0: 0, z0: 0, x1: 500, z1: 500 }), standAt: () => 40, kit: none, cars }, { plots: false, wear: false, parked: false, graves: on });
    expect(collisionOf(plan(true), none, cars).filter((b) => b.id.startsWith('grave')).length).toBeGreaterThan(100);
    expect(plan(false).graves).toEqual([]);
    expect(collisionOf(plan(false), none, cars).filter((b) => b.id.startsWith('grave'))).toEqual([]);
  });

  it('models fit their plots and stay simple', () => {
    for (const [id, m] of graveModels({ value: 0 })) {
      const [w, l] = GRAVES[id as GraveModel].plot;
      const tris = m.levels.map((v) => v.parts[0]!.geometry.getAttribute('position').count / 3);
      for (const v of m.levels) {
        const g = v.parts[0]!.geometry;
        g.computeBoundingBox();
        const b = g.boundingBox!;
        expect([...g.getAttribute('position').array, ...g.getAttribute('normal').array].every(Number.isFinite), id).toBe(true);
        expect(b.max.x - b.min.x, id).toBeLessThan(w + 0.02);
        expect(b.max.z - b.min.z, id).toBeLessThan(l + 0.02);
      }
      expect(tris[0], id).toBeLessThan(2200);
      expect(tris[1], id).toBeLessThan(90);
    }
  });
});

/** Tiles of the real world with a cemetery; GRAVES=0_0,-1_0 chooses, else the first two. */
const dir = worldDir();
const m = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')) as Manifest;
const file = (path: string): ArrayBuffer => {
  const b = readFileSync(join(dir, path));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};
const json = <T>(path: string): T => JSON.parse(readFileSync(join(dir, path), 'utf8')) as T;
const wanted = process.env.GRAVES?.split(',');
const tiles = m.roads ? m.tiles.filter((t) => (wanted ? wanted.includes(t.id) : json<TileData>(`tiles/${t.id}/data.json`).areas?.some((a) => a.kind === 'cemetery'))).slice(0, wanted ? 99 : 2) : [];

describe.skipIf(!tiles.length)('the real cemeteries', () => {
  it('no grave on a way, in a building, outside, or in another one, across tile borders too', async () => {
    const models = join(import.meta.dirname, '../../public/models');
    const book = <T>(path: string): T => JSON.parse(readFileSync(join(models, path), 'utf8')) as T;
    const data = new Map<string, TileData>();
    const read = async (t: Manifest['tiles'][number]): Promise<TileFiles> => {
      const d = json<TileData>(`tiles/${t.id}/data.json`);
      data.set(t.id, d);
      const road = m.roads!.tiles.includes(t.id);
      const spot = ({ x, z }: { x: number; z: number }): { x: number; z: number } => ({ x, z });
      return {
        layer: { id: t.id, points: d.points ?? [], invented: json<InventedFurniture>(`tiles/${t.id}/furniture.json`).points, barriers: d.barriers ?? [], roads: d.roads ?? [], buildings: d.buildings ?? [], areas: d.areas ?? [], water: d.water ?? [], trees: parseTrees(file(`tiles/${t.id}/trees.bin`), t.x0, t.z0).map(spot), shrubs: parseShrubs(file(`tiles/${t.id}/shrubs.bin`), t.x0, t.z0).map(spot) },
        heights: file(`tiles/${t.id}/height.bin`), solid: road ? file(`roads/${t.id}/collision.bin`) : null, edges: road ? json<StreetEdges>(`roads/${t.id}/edges.json`) : null,
        streets: [`roads/${t.id}/roads.glb`, `bridges/${t.id}/bridges.glb`].filter((p) => existsSync(join(dir, p))).map(file),
      };
    };
    const planner = new TilePlanner(m, read, Promise.resolve(existsSync(join(dir, 'bridges/crossings.json')) ? json<Crossings>('bridges/crossings.json') : null), Promise.resolve({ keepFree: [], kit: book<StreetCatalogue>('street/street.json'), cars: book<CarCatalogue>('vehicles/parked.json'), signs: null, on: { plots: true, wear: true, parked: true, borders: false } }));
    const all: Placed[] = [];
    const parts: TilePart[] = [];
    const ms: Record<string, number> = {};
    for (const t of tiles) {
      const { part, ms: took } = await planner.plan(t.id);
      parts.push(part);
      all.push(...part.graves);
      ms[t.id] = Math.round(took);
    }
    const near = [...data.values()];
    const yards = near.flatMap((d) => d.areas ?? []).filter((a) => a.kind === 'cemetery');
    const count: Record<string, number> = {};
    const faults: string[] = [];
    const cells = new Map<string, Placed[]>();
    const roads = new Map<string, RoadLine[]>();
    const cell = (x: number, z: number): string => `${Math.floor(x / 20)}_${Math.floor(z / 20)}`;
    for (const r of near.flatMap((d) => d.roads ?? [])) {
      if (r.tunnel || r.bridge || (r.layer ?? 0) < 0) continue;
      for (let i = 0; i + 3 < r.line.length; i += 2) {
        const [ax, az, bx, bz] = r.line.slice(i, i + 4) as [number, number, number, number];
        for (let x = Math.floor((Math.min(ax, bx) - 8) / 20); x <= Math.floor((Math.max(ax, bx) + 8) / 20); x++) {
          for (let z = Math.floor((Math.min(az, bz) - 8) / 20); z <= Math.floor((Math.max(az, bz) + 8) / 20); z++) roads.set(`${x}_${z}`, [...(roads.get(`${x}_${z}`) ?? []), { ...r, line: [ax, az, bx, bz] }]);
        }
      }
    }
    const houses = near.flatMap((d) => d.buildings ?? []).map((b) => b.ring).filter((r) => yards.some((y) => Math.abs(y.rings[0]![0]! - r[0]!) < 700 && Math.abs(y.rings[0]![1]! - r[1]!) < 700));
    for (const g of all) {
      const q = plot(g);
      const own = yards.filter((y) => insideRing(g.x, g.z, y.rings[0]!)).map((y) => `${y.name ?? '?'} ${y.id}`);
      for (const k of new Set(own)) count[k] = (count[k] ?? 0) + 1;
      for (const [x, z] of rectCorners(q)) {
        if (!yards.some((y) => insideRing(x, z, y.rings[0]!))) faults.push(`${g.id} outside`);
        if (houses.some((r) => insideRing(x, z, r))) faults.push(`${g.id} in a building`);
        if (toWay(roads.get(cell(x, z)) ?? [], x, z) < 0.1) faults.push(`${g.id} on a way`);
      }
      const key = cell(g.x, g.z);
      for (const o of cells.get(key) ?? []) if (rectsTouch(q, plot(o))) faults.push(`${g.id} in ${o.id}`);
      cells.set(key, [...(cells.get(key) ?? []), g]);
    }
    const others: Record<string, number> = {};
    for (const o of parts.flatMap((p) => [...p.objects, ...p.cars])) if (yards.some((y) => insideRing(o.x, o.z, y.rings[0]!))) others[o.model] = (others[o.model] ?? 0) + 1;
    console.log(`graves: ${JSON.stringify(count)}; by tile ${JSON.stringify(Object.fromEntries(tiles.map((t, i) => [t.id, parts[i]!.graves.length])))}; plan ms ${JSON.stringify(ms)}; other things there: ${JSON.stringify(others)}`);
    if (process.env.OUT) (await import('node:fs')).writeFileSync(process.env.OUT, JSON.stringify({ count, ms, others, tiles: Object.fromEntries(tiles.map((t, i) => [t.id, parts[i]!.graves.length])), graves: all }));
    expect(new Set(all.map((g) => g.id)).size).toBe(all.length);
    expect(faults).toEqual([]);
    expect(all.length).toBeGreaterThan(20);
  }, 600_000);
});
