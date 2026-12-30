// Street kit planned tile by tile: the same as the whole world at once, whatever comes first.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { InventedFurniture, Manifest, StreetEdges, TileData } from '../../src/core/types';
import type { CarCatalogue, StreetCatalogue } from '../../src/world/dressing/catalogue';
import { DressingPlanner, collisionOf } from '../../src/world/dressing';
import { planTown } from '../../src/world/dressing/plan';
import { withSignModels } from '../../src/world/dressing/place-signs';
import type { SignBook, SignFacts } from '../../src/world/dressing/sign-facts';
import type { SiteTile } from '../../src/world/dressing/site';
import { SurfaceMap } from '../../src/world/dressing/surface-map';
import { TilePlanner, type Books, type Crossings, type TileFiles, type TilePart } from '../../src/world/dressing/tile-plan';
import { parseShrubs, parseTrees } from '../../src/world/layers';
import { loadWorld, worldDir } from './helpers';

const world = loadWorld();
const m = world.manifest;
const dir = worldDir();
const file = (path: string): ArrayBuffer => {
  const b = readFileSync(join(dir, path));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};
const json = <T>(path: string): T => JSON.parse(readFileSync(join(dir, path), 'utf8')) as T;
const models = join(import.meta.dirname, '../../public/models');
const book = <T>(path: string): T => JSON.parse(readFileSync(join(models, path), 'utf8')) as T;

describe.skipIf(!world.edges.kerbs.length)('the street kit tile by tile', () => {
  const books: Books = { keepFree: [], kit: book<StreetCatalogue>('street/street.json'), cars: book<CarCatalogue>('vehicles/parked.json'), signs: null, on: { plots: true, wear: true, parked: true } };
  const signs: SignBook = { faces: book<Pick<SignBook, 'faces'>>('signs/signs.json').faces, facts: book<SignFacts>('signs/south/signs.json'), words: '' };
  const signed: Books = { ...books, kit: withSignModels(books.kit), signs };
  const streets = (t: Manifest['tiles'][number]): ArrayBuffer[] => [`roads/${t.id}/roads.glb`, `bridges/${t.id}/bridges.glb`].filter((p) => existsSync(join(dir, p))).map(file);
  const layers: SiteTile[] = m.tiles.map((t) => {
    const d = json<TileData>(`tiles/${t.id}/data.json`);
    return { id: t.id, points: d.points ?? [], invented: json<InventedFurniture>(`tiles/${t.id}/furniture.json`).points, barriers: d.barriers ?? [], roads: d.roads ?? [], buildings: d.buildings ?? [], areas: d.areas ?? [], trees: parseTrees(file(`tiles/${t.id}/trees.bin`), t.x0, t.z0), shrubs: parseShrubs(file(`tiles/${t.id}/shrubs.bin`), t.x0, t.z0) };
  });
  const crossings = existsSync(join(dir, 'bridges/crossings.json')) ? json<Crossings>('bridges/crossings.json') : null;
  const planner = (use = signed): TilePlanner => {
    const read = async (t: Manifest['tiles'][number]): Promise<TileFiles> => ({ layer: layers.find((l) => l.id === t.id)!, heights: file(`tiles/${t.id}/height.bin`), solid: file(`roads/${t.id}/collision.bin`), edges: json<StreetEdges>(`roads/${t.id}/edges.json`), streets: streets(t) });
    return new TilePlanner(m, read, Promise.resolve(crossings), Promise.resolve(use));
  };
  const lists = (p: Pick<TilePart, 'objects' | 'cars' | 'decals' | 'hedges' | 'graves'>): string[] => [
    ...p.objects.map((o) => JSON.stringify(o)), ...p.cars.map((o) => JSON.stringify(o)), ...p.decals.map((o) => JSON.stringify(o)), ...p.hedges.map((o) => JSON.stringify(o)), ...p.graves.map((o) => JSON.stringify(o)),
  ].sort();

  it.each([['without', books], ['with', signed], ['with reasons and', { ...signed, on: { ...signed.on, reasons: true } }]])('gives what the whole world at once gives, %s traffic signs', async (name, use) => {
    const surface = new SurfaceMap(m.bounds);
    for (const t of m.tiles) for (const s of streets(t)) surface.add(s);
    const whole = planTown({ tiles: layers, edges: world.edges, surface, standAt: world.standAt, ...use }, crossings, use.on);
    const p = planner(use);
    const parts: TilePart[] = [];
    const ms: Record<string, number> = {};
    const reading: Record<string, number> = {};
    for (const t of m.tiles) {
      let t0 = performance.now();
      for (const o of m.tiles) if (Math.abs(o.x0 - t.x0) < 750 && Math.abs(o.z0 - t.z0) < 750) await p.ground(o);
      reading[t.id] = performance.now() - t0;
      t0 = performance.now();
      parts.push((await p.plan(t.id)).part);
      ms[t.id] = performance.now() - t0;
    }
    // a fence that ends exactly on the outer edge of the world stands in no tile: it was never drawn by tile
    const inside = (o: { x: number; z: number }): boolean => m.tiles.some((t) => o.x >= t.x0 && o.x < t.x0 + m.tileSize && o.z >= t.z0 && o.z < t.z0 + m.tileSize);
    const all = lists({ ...whole, objects: whole.objects.filter(inside), cars: whole.cars.filter(inside), decals: whole.decals.filter(inside) });
    const own = parts.flatMap(lists).sort();
    const [a, b] = [new Set(all), new Set(own)];
    const [missing, more] = [all.filter((s) => !b.has(s)), own.filter((s) => !a.has(s))];
    if (process.env.OUT) writeFileSync(`${process.env.OUT}-${name}.json`, JSON.stringify({ all: all.length, own: own.length, missing, more, ms, reading, whole: whole.stats.placeMs, hedges: whole.hedges.length, counts: [whole.objects.length, whole.cars.length, whole.decals.length], mix: whole.stats }, null, 1));
    const ids = parts.flatMap((q) => [...q.objects, ...q.cars].map((o) => o.id));
    expect(new Set(ids).size, 'every id once').toBe(ids.length);
    expect(missing).toEqual([]);
    expect(more).toEqual([]);
    expect(own.length).toBe(all.length);
  }, 300_000);

  it('gives the same whichever tile comes first', async () => {
    const some = m.tiles.slice(-4);
    const [a, b] = [planner(), planner()];
    const first = new Map<string, string[]>();
    for (const t of some) first.set(t.id, lists((await a.plan(t.id)).part));
    for (const t of [...some].reverse()) expect(lists((await b.plan(t.id)).part)).toEqual(first.get(t.id));
  }, 120_000);

  it('comes the same way out of the worker, what somebody waits for first', async () => {
    // the real worker file and its messages, with files from disk instead of the network
    const asked: string[] = [];
    const self = { onmessage: (_: { data: unknown }): void => undefined, postMessage: (_: unknown): void => undefined };
    vi.stubGlobal('self', self);
    vi.stubGlobal('location', { href: 'http://game/', search: '' });
    vi.stubGlobal('fetch', async (url: string) => {
      const path = String(url).replace('http://game', '');
      const b = path.startsWith('/world/') ? readFileSync(join(dir, path.slice(7))) : readFileSync(join(models, path.replace(/^\/?models\//, '')));
      return new Response(b, { headers: { 'content-type': 'application/octet-stream' } });
    });
    class Thread {
      onmessage: ((e: { data: unknown }) => void) | null = null;
      onerror = null;
      private ready = import('../../src/world/dressing/worker').then(() => (self.postMessage = (d) => void (asked.push((d as { id: string }).id), this.onmessage?.({ data: structuredClone(d) }))));
      postMessage(d: unknown): void {
        const data = structuredClone(d);
        void this.ready.then(() => self.onmessage({ data }));
      }
      terminate(): void {}
    }
    vi.stubGlobal('Worker', Thread);
    const four = m.tiles.slice(-4).map((t) => t.id);
    const p = new DressingPlanner('/world', m, four, []);
    p.want(four);
    const last = await p.get(four[3]!);
    const again = planner(books);
    const direct = (await again.plan(four[3]!)).part;
    // the kit alone: parked cars are switched off here
    const steady = (o: { model: string }): boolean => !/^(bicycle|wheelie|fence|wall|railing)/.test(o.model);
    expect(last.objects.filter(steady).length).toBe(direct.objects.filter(steady).length);
    expect(collisionOf(last, books.kit, books.cars).length).toBeGreaterThan(300);
    const first = await p.get(four[0]!);
    p.want([]);
    expect(first.objects.length).toBeGreaterThan(300);
    expect(asked.indexOf(four[3]!), 'at most the two already in work come before').toBeLessThan(3);
    p.forget(four[0]!);
    expect(lists(await p.get(four[0]!))).toEqual(lists(first));
    vi.unstubAllGlobals();
  }, 120_000);
});
