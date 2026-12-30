// The rules of src/world/dressing/reasons/ on the real tiles: what the plan of the street kit looks like with the switch on.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { InventedFurniture, TileData } from '../../src/core/types';
import type { CarCatalogue, StreetCatalogue } from '../../src/world/dressing/catalogue';
import { KerbIndex, pointToSegment } from '../../src/world/dressing/geometry';
import { GRATE } from '../../src/world/dressing/reasons/marks';
import { withSignModels } from '../../src/world/dressing/place-signs';
import { planDressing } from '../../src/world/dressing/plan';
import type { SignBook, SignFacts } from '../../src/world/dressing/sign-facts';
import { network } from '../../src/world/dressing/reasons/lines';
import { STREET, readDecks } from '../../src/world/dressing/site';
import { Surface, SurfaceMap, eachRoadTriangle } from '../../src/world/dressing/surface-map';
import { parseShrubs, parseTrees } from '../../src/world/layers';
import { loadWorld, worldDir } from './helpers';

const world = loadWorld();
const dir = worldDir();
const file = (path: string): ArrayBuffer => {
  const b = readFileSync(join(dir, path));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};
const json = <T>(path: string): T => JSON.parse(new TextDecoder().decode(file(path))) as T;
const book = <T>(path: string): T => JSON.parse(readFileSync(join(import.meta.dirname, '../../public/models', path), 'utf8')) as T;

describe.skipIf(!world.edges.kerbs.length)('streets with a reason, on the real tiles', () => {
  const ids = world.edges.kerbs.length ? world.manifest.tiles.map((t) => t.id) : [];
  const surface = new SurfaceMap(world.manifest.bounds);
  for (const id of ids) for (const p of [`roads/${id}/roads.glb`, `bridges/${id}/bridges.glb`]) if (existsSync(join(dir, p))) surface.add(file(p));
  const tiles = world.manifest.tiles.filter((t) => ids.includes(t.id)).map((t) => {
    const d = json<TileData>(`tiles/${t.id}/data.json`);
    return { id: t.id, points: d.points ?? [], invented: json<InventedFurniture>(`tiles/${t.id}/furniture.json`).points, barriers: d.barriers ?? [], roads: d.roads ?? [], buildings: d.buildings ?? [], areas: d.areas ?? [], rails: d.rails ?? [], trees: parseTrees(file(`tiles/${t.id}/trees.bin`), t.x0, t.z0), shrubs: parseShrubs(file(`tiles/${t.id}/shrubs.bin`), t.x0, t.z0) };
  });
  const decks = existsSync(join(dir, 'bridges/crossings.json')) ? readDecks(json('bridges/crossings.json'), tiles.flatMap((t) => t.roads)) : [];
  const signs: SignBook = { faces: book<Pick<SignBook, 'faces'>>('signs/signs.json').faces, facts: book<SignFacts>('signs/south/signs.json'), words: '' };
  const input = { tiles, edges: world.edges, surface, standAt: world.standAt, decks, kit: withSignModels(book<StreetCatalogue>('street/street.json')), cars: book<CarCatalogue>('vehicles/parked.json'), signs };
  const plan = ids.length ? planDressing(input, { plots: true, wear: true, parked: true, reasons: true }) : null!;
  const of = (kind: string): { x: number; z: number }[] => plan.decals.filter((d) => d.kind === kind);
  const apart = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);

  it('has no two covers within 20 m, and all marks of the road on it', () => {
    const covers = of('decal-manhole');
    expect(covers.length).toBeGreaterThan(100);
    for (const a of covers) for (const b of covers) if (a !== b) expect(apart(a, b)).toBeGreaterThanOrEqual(20);
    for (const d of [...covers, ...of('decal-patch')]) expect(surface.at(d.x, d.z)).toBe(Surface.lane);
    // the plan of surfaces is coarse: a grate wholly in the gutter may lie in the cell of the kerb
    const kerbs = new KerbIndex(world.edges.kerbs);
    for (const d of of('decal-drain')) expect(kerbs.nearest(d.x, d.z, 1)!.d).toBeCloseTo(GRATE.out, 1);
  });
  it('has a drain on every kerb of 12 m or more, and one within 14 m of every bus stop at a kerb', () => {
    const drains = of('decal-drain');
    const kerbs = new KerbIndex(world.edges.kerbs);
    const dry = kerbs.runs.filter((r) => r.length >= 24 && /^(primary|secondary|tertiary|unclassified|residential|living_street)$/.test(r[0]!.kerb.class) && !r.some((k) => drains.some((d) => apart(d, k) < 1)));
    expect(dry.map((r) => r[0]!.kerb.name)).toEqual([]);
    const stops = tiles.flatMap((t) => t.points).filter((p) => p.kind === 'bus_stop' && kerbs.nearest(p.x, p.z, 6));
    for (const s of stops) expect(Math.min(...drains.map((d) => apart(d, s))), s.id).toBeLessThan(14);
  });
  it('has a drain beside most lowered kerbs of crossings, and none in one', () => {
    const drains = of('decal-drain');
    const kerbs = new KerbIndex(world.edges.kerbs);
    for (const d of drains) expect(kerbs.nearest(d.x, d.z, 1)!.p.drop, `${d.x} ${d.z}`).toBeNull();
    let [all, with_] = [0, 0];
    for (const run of kerbs.runs) {
      for (let i = 0; i < run.length; i++) {
        if (run[i]!.drop !== 'crossing') continue;
        let j = i;
        while (run[j + 1]?.drop === 'crossing') j++;
        all++;
        if (drains.some((d) => Math.min(apart(d, run[i]!), apart(d, run[j]!)) < 2)) with_++;
        i = j;
      }
    }
    expect(with_ / all).toBeGreaterThan(0.75);
  });
  it('has oil only where cars or buses stand: parked, at a stop, waiting at a junction', () => {
    const stops = tiles.flatMap((t) => t.points).filter((p) => p.kind === 'bus_stop');
    const row = (d: { x: number; z: number }): boolean => world.edges.parking.some(({ line: l }) => l.some((_, i) => i % 2 === 0 && i + 3 < l.length && pointToSegment(d.x, d.z, l[i]!, l[i + 1]!, l[i + 2]!, l[i + 3]!) < 1));
    // cars that wait at the mouth of a street
    const meets = network(tiles.flatMap((t) => t.roads).filter((r) => STREET.test(r.class))).filter((n) => n.arms.length > 2);
    const waits = (d: { x: number; z: number }): boolean => meets.some((n) => apart(n, d) < 22);
    // the long ones are the tyre tracks at drives
    for (const d of plan.decals.filter((q) => q.kind === 'decal-stain' && !q.long)) expect(row(d) || stops.some((s) => apart(s, d) < 20) || waits(d), `${d.x} ${d.z}`).toBe(true);
  });
  it('puts the zebra sign only where bars are painted', () => {
    const bars: { x: number; z: number }[] = [];
    for (const id of ids) eachRoadTriangle(file(`roads/${id}/markings.glb`), (_, t) => void bars.push({ x: (t[0]! + t[2]! + t[4]!) / 3, z: (t[1]! + t[3]! + t[5]!) / 3 }));
    const posts = plan.objects.filter((o) => o.signs?.faces.some((f) => f.cell === '350'));
    expect(posts.length).toBeGreaterThan(0);
    const crossings = tiles.flatMap((t) => t.points).filter((p) => p.kind === 'crossing');
    for (const o of posts) expect(crossings.some((c) => apart(o, c) < 14 && bars.filter((b) => apart(b, c) < 4).length >= 8), `${o.x} ${o.z}`).toBe(true);
  });
  it('leaves the posts of stops where they are, with one bin at most and nothing invented beside them', () => {
    const posts = (q: typeof plan) => q.objects.filter((o) => o.signs?.faces.some((f) => f.cell === '224'));
    const old = posts(planDressing(input, { plots: true, wear: true, parked: true }));
    const now = posts(plan);
    expect(now.length).toBe(old.length);
    const mapped = tiles.flatMap((t) => t.points);
    let bins = 0;
    for (const o of now) {
      expect(old.some((q) => apart(o, q) < 2)).toBe(true); // a bin less can give the mapped place back
      const stop = mapped.find((p) => p.id === o.id) ?? o;
      const near = plan.objects.filter((q) => apart(q, stop) < 10);
      expect(near.filter((q) => q.invented && /^bench-/.test(q.model)), `${o.x} ${o.z}`).toEqual([]);
      const own = near.filter((q) => /^bin-/.test(q.model) && q.id.endsWith('#bin'));
      expect(own.length, `${o.x} ${o.z}`).toBeLessThanOrEqual(1);
      if (near.some((q) => /^bin-/.test(q.model))) bins++;
    }
    console.log(`stops with a bin: ${bins} of ${now.length}`);
    expect(bins / now.length).toBeGreaterThan(0.75);
  });
});
