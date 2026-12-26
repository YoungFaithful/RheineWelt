// Street furniture and parked cars on the real tiles: nothing stands in a lane, on a crossing or in a
// house, and every object is solid on its own. Lanes are taken from the exact triangles of roads.glb,
// not from the coarser grid the placement itself works with.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { InventedFurniture, ObjectCollision, TileData } from '../../src/core/types';
import { Car } from '../../src/player/car';
import { FIXED_DT, Physics, initPhysics } from '../../src/player/physics';
import { Walker } from '../../src/player/walker';
import { collisionOf, cutOutlines, planDressing } from '../../src/world/dressing';
import type { CarCatalogue, StreetCatalogue } from '../../src/world/dressing/catalogue';
import { pointToSegment, rectCorners, rectPoint, rectSamples, rectsTouch, type Rect } from '../../src/world/dressing/geometry';
import { readDecks } from '../../src/world/dressing/site';
import { SurfaceMap, eachRoadTriangle } from '../../src/world/dressing/surface-map';
import { parseShrubs, parseTrees } from '../../src/world/layers';
import { busNear } from '../../src/world/line-ways';
import { RingIndex, insideRing } from '../../src/world/lines';
import { loadWorld, worldDir } from './helpers';

vi.mock('../../src/world/line-ways', { spy: true });

const world = loadWorld();
const dir = worldDir();
const file = (path: string): ArrayBuffer => {
  const b = readFileSync(join(dir, path));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};
const json = <T>(path: string): T => JSON.parse(new TextDecoder().decode(file(path))) as T;
/** Everything on, whatever the game's switches say. */
const ALL = { plots: true, wear: true, parked: true };
const models = join(import.meta.dirname, '../../public/models');
const kit = JSON.parse(readFileSync(join(models, 'street/street.json'), 'utf8')) as StreetCatalogue;
const cars = JSON.parse(readFileSync(join(models, 'vehicles/parked.json'), 'utf8')) as CarCatalogue;

const real = !!world.edges.kerbs.length;

describe.skipIf(!real)('street furniture and parked cars', () => {
  const surface = new SurfaceMap(world.manifest.bounds);
  /** Lane and track triangles by 4 m squares. */
  const lanes = new Map<string, { kind: string; t: number[] }[]>();
  for (const { id } of real ? world.manifest.tiles : []) {
    const roads = file(`roads/${id}/roads.glb`);
    surface.add(roads);
    if (existsSync(join(dir, `bridges/${id}/bridges.glb`))) surface.add(file(`bridges/${id}/bridges.glb`));
    eachRoadTriangle(roads, (kind, t) => {
      if (!/^(road|gutter|rail|tram|sleeper)/.test(kind)) return;
      const [ax, az, bx, bz, cx, cz] = t as unknown as [number, number, number, number, number, number];
      const tri = { kind, t: [ax, az, bx, bz, cx, cz] };
      for (let i = Math.floor(Math.min(ax, bx, cx) / 4); i <= Math.floor(Math.max(ax, bx, cx) / 4); i++) {
        for (let j = Math.floor(Math.min(az, bz, cz) / 4); j <= Math.floor(Math.max(az, bz, cz) / 4); j++) {
          const list = lanes.get(`${i}_${j}`);
          if (list) list.push(tri);
          else lanes.set(`${i}_${j}`, [tri]);
        }
      }
    });
  }
  const laneAt = (x: number, z: number): string | null => lanes.get(`${Math.floor(x / 4)}_${Math.floor(z / 4)}`)?.find(({ t }) => insideRing(x, z, t))?.kind ?? null;

  const tiles = (real ? world.manifest.tiles : []).map((t) => {
    const d = json<TileData>(`tiles/${t.id}/data.json`);
    return { id: t.id, points: d.points ?? [], invented: json<InventedFurniture>(`tiles/${t.id}/furniture.json`).points, barriers: d.barriers ?? [], roads: d.roads ?? [], buildings: d.buildings ?? [], areas: d.areas ?? [], trees: parseTrees(file(`tiles/${t.id}/trees.bin`), t.x0, t.z0), shrubs: parseShrubs(file(`tiles/${t.id}/shrubs.bin`), t.x0, t.z0) };
  });
  const roads = tiles.flatMap((t) => t.roads);
  const decks = real && existsSync(join(dir, 'bridges/crossings.json')) ? readDecks(json('bridges/crossings.json'), roads) : [];
  const input = { tiles, edges: world.edges, surface, standAt: world.standAt, decks, kit, cars };
  const plan = planDressing(input, ALL);
  const bodies = collisionOf(plan, kit, cars);
  const body = new Map(bodies.map((b) => [b.id, b]));
  /** What a solid object covers on the ground. */
  const cover = (o: ObjectCollision): Rect => {
    if (o.shape.kind === 'cylinder') return { x: o.x, z: o.z, hx: o.shape.radius, hz: o.shape.radius, r: o.rotation };
    const q = { x: o.x, z: o.z, hx: o.shape.half[0], hz: o.shape.half[2], r: o.rotation };
    [q.x, q.z] = rectPoint(q, o.shape.centre[0], o.shape.centre[2]);
    return q;
  };
  const houses = new RingIndex(tiles.flatMap((t) => t.buildings.map((b) => b.ring)).filter((r) => !plan.shelters.includes(r)));
  const where = (o: { id: string; x: number; z: number }): string => `${o.id} at ${o.x.toFixed(1)},${o.z.toFixed(1)}`;

  it('fills every tile with a town in it', () => {
    /** Metres of street in a tile: at the edge of town there are fields, forest and water, and little to place. */
    const streets = (id: string): number => tiles.find((t) => t.id === id)!.roads.filter((r) => /^(trunk|primary|secondary|tertiary|unclassified|residential|living_street)/.test(r.class)).reduce((n, { line }) => n + line.reduce((s, v, i) => (i > 1 && i % 2 === 0 ? s + Math.hypot(v - line[i - 2]!, line[i + 1]! - line[i - 1]!) : s), 0), 0);
    const town = world.manifest.tiles.filter((t) => streets(t.id) > 1000 && tiles.find((q) => q.id === t.id)!.buildings.length > 100);
    expect(town.length).toBeGreaterThanOrEqual(4);
    for (const t of town) {
      const here = (o: { x: number; z: number }): boolean => o.x >= t.x0 && o.x < t.x0 + 500 && o.z >= t.z0 && o.z < t.z0 + 500;
      expect(plan.objects.filter(here).length, `objects in ${t.id}`).toBeGreaterThan(300);
      expect(plan.cars.filter(here).length, `cars in ${t.id}`).toBeGreaterThan(30);
    }
    for (const id of Object.keys(cars.models)) expect(plan.cars.some((o) => o.model === id), `${id} stands somewhere`).toBe(true);
    const lamps = plan.objects.filter((o) => o.model.startsWith('lamp-gas'));
    expect(lamps.length).toBeGreaterThan(230); // 2005: also those taken out since
    console.log(`dressing: ${plan.objects.length} objects (${bodies.length - plan.cars.length} solid), ${plan.cars.length} cars, ${plan.decals.length} ground pictures; moved off carriageways: ${JSON.stringify(plan.stats.kit.moved)}; no place: ${JSON.stringify(plan.stats.kit.dropped)}`);
  });

  it('no object stands in a lane, on a track or in a house', () => {
    const faults: string[] = [];
    for (const o of plan.objects) {
      const b = body.get(o.id);
      const pts: [number, number][] = b ? rectSamples(cover(b), 0.25) : [[o.x, o.z]];
      const lane = pts.map(([x, z]) => laneAt(x, z)).find((k) => k);
      if (lane) faults.push(`${o.model} ${where(o)} on ${lane}`);
      if (pts.some(([x, z]) => houses.has(x, z))) faults.push(`${o.model} ${where(o)} in a house`);
    }
    expect(faults).toEqual([]);
  });

  it('every object keeps half a metre from the carriageway', () => {
    const ring = Array.from({ length: 16 }, (_, i) => [0.48 * Math.cos((i * Math.PI) / 8), 0.48 * Math.sin((i * Math.PI) / 8)] as const);
    const faults = plan.objects.filter((o) => ring.some(([x, z]) => /^road/.test(laneAt(o.x + x, o.z + z) ?? ''))).map((o) => `${o.model} ${where(o)}`);
    expect(faults).toEqual([]);
  });

  it('mapped posts, bins and benches stay near their place: 3 m, or up to 11 m out of the middle of a road', () => {
    const at = new Map(tiles.flatMap((t) => t.points).map((p) => [p.id, p]));
    const moves = plan.objects.flatMap((o) => {
      const p = at.get(o.id.split(/[@#]/)[0]!);
      return p && /^(traffic_signal|lamp|bollard|stop_sign|give_way_sign|bin|bench|info_board|bus_stop|post_box)$/.test(p.kind) ? [{ p, o, d: Math.hypot(o.x - p.x, o.z - p.z) }] : [];
    });
    expect(moves.length).toBeGreaterThan(300);
    // a signal mapped in the middle of a wide junction goes to the right-hand side of its traffic, however wide the
    // carriageway is; the last step takes it to the post line
    const across = ({ p, o, d }: (typeof moves)[number]): boolean => p.kind === 'traffic_signal' && d < 14 && Array.from({ length: Math.floor((d - 2) * 2) }, (_, i) => i / 2 / d).every((t) => laneAt(p.x + (o.x - p.x) * t, p.z + (o.z - p.z) * t));
    expect(moves.filter((m) => m.d >= 11 && !across(m)).map((m) => `${where(m.o)} moved ${m.d.toFixed(1)} m`)).toEqual([]);
    // known: 6 of 488 (0.0123) go further to reach a kerb: two lamps, two bollards, the sign of one bus stop and the bin of
    // another; a seventh turns this red
    expect(moves.filter((m) => m.d > 3 && !laneAt(m.p.x, m.p.z)).length / moves.length).toBeLessThan(0.013);
  });

  it('a parked car stands in a mapped row or car park, leaves 3 m of lane, and is in no house', () => {
    const strips = tiles.flatMap((t) => t.areas).filter((a) => a.kind === 'parking').map((a) => a.rings[0]!);
    const inRow = (x: number, z: number): boolean => world.edges.parking.some((r) => {
      for (let i = 0; i + 3 < r.line.length; i += 2) if (pointToSegment(x, z, r.line[i]!, r.line[i + 1]!, r.line[i + 2]!, r.line[i + 3]!) < 2) return true;
      return false;
    });
    const faults: string[] = [];
    let atKerb = 0;
    for (const o of plan.cars) {
      const q = cover(body.get(o.id)!);
      const pts = rectSamples(q, 0.4);
      if (pts.some(([x, z]) => houses.has(x, z))) faults.push(`${where(o)} in a house`);
      if (pts.some(([x, z]) => /^(rail|tram|sleeper)/.test(laneAt(x, z) ?? ''))) faults.push(`${where(o)} on a track`);
      if (!pts.some(([x, z]) => laneAt(x, z))) continue;
      atKerb++;
      if (!o.id.startsWith('taxi:') && !strips.some((r) => insideRing(q.x, q.z, r)) && !inRow(q.x, q.z)) faults.push(`${where(o)} on a carriageway without a parking row`);
      // free carriageway on the better side of the car, up to the kerb or the next car
      if (!o.id.startsWith('row')) continue;
      const free = [1, -1].map((side) => {
        let d = 0;
        for (; d < 3; d += 0.1) {
          const [x, z] = rectPoint(q, side * (q.hx + 0.05 + d), 0);
          if (!laneAt(x, z)) break;
        }
        return d;
      });
      if (Math.max(...free) < 2.9) faults.push(`${where(o)} leaves only ${Math.max(...free).toFixed(1)} m`);
    }
    expect(atKerb).toBeGreaterThan(300);
    expect(faults).toEqual([]);
  });

  it('where a bus or tram line runs, cars stand half on the pavement or not at all if the bus would not get past', () => {
    expect(plan.stats.cars!.pushed).toBeGreaterThan(0);
    expect(plan.stats.cars!.blocked['lane of a line']).toBeGreaterThan(0);
    // the taxis at the ranks stay, even with a rank in every fifth row and a line in every street
    const stands = world.edges.parking.filter((_, i) => i % 5 === 0).map((r, i) => ({ kind: 'taxi_stand', id: `t${i}`, x: r.line[0]!, z: r.line[1]! }));
    const ranks = { ...input, tiles: input.tiles.map((o, i) => (i ? o : { ...o, points: [...o.points, ...stands] })) };
    const usual = planDressing(ranks, ALL).stats.cars!;
    vi.mocked(busNear).mockReturnValue(true);
    const lined = planDressing(ranks, ALL).stats.cars!;
    vi.mocked(busNear).mockRestore();
    expect(lined.kerb).toBeLessThan(usual.kerb);
    expect(lined.taxis).toBeGreaterThanOrEqual(usual.taxis);
  });

  it('no car blocks a crossing, a hydrant, a stop, a driveway or another car', () => {
    const crossings = [...tiles.flatMap((t) => t.points).filter((p) => p.kind === 'crossing').map((p) => [p.x, p.z, p.x, p.z]), ...roads.filter((r) => r.footway === 'crossing').map((r) => r.line)];
    const drops = world.edges.kerbs.flatMap((k) => {
      let at = 0;
      const out: [number, number][] = [];
      for (let i = 0; i + 3 < k.line.length; i += 2) {
        const [ax, az, bx, bz] = [k.line[i]!, k.line[i + 1]!, k.line[i + 2]!, k.line[i + 3]!];
        const l = Math.hypot(bx - ax, bz - az);
        for (const [from, to, why] of k.drops) {
          if (why === 'corner') continue;
          for (let s = Math.max(from, at); s <= Math.min(to, at + l); s += 0.5) out.push([ax + ((bx - ax) * (s - at)) / (l || 1), az + ((bz - az) * (s - at)) / (l || 1)]);
        }
        at += l;
      }
      return out;
    });
    const hydrants = tiles.flatMap((t) => t.points).filter((p) => p.kind === 'fire_hydrant');
    const rects = plan.cars.map((o) => cover(body.get(o.id)!));
    const others = plan.objects.flatMap((o) => (body.get(o.id) ? [{ o, q: cover(body.get(o.id)!) }] : []));
    const faults: string[] = [];
    plan.cars.forEach((o, n) => {
      const q = rects[n]!;
      for (const line of crossings) {
        for (let i = 0; i + 3 < line.length; i += 2) {
          if (pointToSegment(q.x, q.z, line[i]!, line[i + 1]!, line[i + 2]!, line[i + 3]!) > 12) continue;
          if (rectSamples(q, 0.4).some(([x, z]) => pointToSegment(x, z, line[i]!, line[i + 1]!, line[i + 2]!, line[i + 3]!) < 2)) faults.push(`${where(o)} on a crossing`);
        }
      }
      if (hydrants.some((h) => rectsTouch(q, { x: h.x, z: h.z, hx: 0.5, hz: 0.5, r: 0 }))) faults.push(`${where(o)} over a hydrant`);
      if (o.id.startsWith('row') && drops.some(([x, z]) => Math.hypot(x - q.x, z - q.z) < q.hz)) faults.push(`${where(o)} before a lowered kerb`);
      for (let k = n + 1; k < rects.length; k++) if (rectsTouch(q, rects[k]!)) faults.push(`${where(o)} touches ${where(plan.cars[k]!)}`);
      for (const t of others) if (rectsTouch(q, t.q)) faults.push(`${where(o)} touches ${t.o.model} ${where(t.o)}`);
    });
    expect(faults).toEqual([]);
  });

  it('inside parks and gardens only mapped objects stand', () => {
    const grounds = new RingIndex(tiles.flatMap((t) => t.areas.filter((a) => /^(park|garden|nature_reserve)$/.test(a.kind) && a.rings[0]).map((a) => a.rings[0]!)));
    const invented = plan.objects.filter((o) => o.invented && !o.model.startsWith('bicycle') && !o.model.startsWith('play-') && grounds.has(o.x, o.z));
    expect(invented.map(where)).toEqual([]);
  });

  it('objects stand on the ground, and all ids differ', () => {
    for (const o of plan.objects) expect(Math.abs(o.y - world.standAt(o.x, o.z)!)).toBeLessThan(0.01);
    for (const o of plan.cars) {
      // between the heights under its wheels; at the kerb these differ by the kerb's height
      const under = cars.models[o.model]!.wheels.map(([u, v]) => world.standAt(...rectPoint({ x: o.x, z: o.z, hx: 0, hz: 0, r: o.rotation }, u, v))!);
      expect(o.y, where(o)).toBeGreaterThan(Math.min(...under) - 0.01);
      expect(o.y, where(o)).toBeLessThan(Math.max(...under) + 0.01);
    }
    expect(new Set([...plan.objects, ...plan.cars].map((o) => o.id)).size).toBe(plan.objects.length + plan.cars.length);
  });

  it('is the same on every visit, and keeps start places free', () => {
    const again = planDressing(input, ALL);
    expect(again.cars).toEqual(plan.cars);
    expect(again.objects).toEqual(plan.objects);
    const car = plan.cars[40]!;
    const free = planDressing({ ...input, keepFree: [{ ax: car.x, az: car.z, bx: car.x, bz: car.z, r: 3 }] }, ALL);
    expect(free.cars.filter((o) => Math.hypot(o.x - car.x, o.z - car.z) < 3)).toEqual([]);
  });

  it('the shelters lose their building, the houses beside them stay', () => {
    expect(plan.shelters.length).toBeGreaterThan(10);
    // not every roof has a solid in the building data; one that has is a few large triangles
    let solid = 0;
    for (const ring of plan.shelters) {
      const t = world.tiles.find((q) => ring[0]! >= q.x0 && ring[0]! < q.x0 + q.size && ring[1]! >= q.z0 && ring[1]! < q.z0 + q.size);
      if (!t?.buildingIndices) continue;
      const cut = t.buildingIndices.length - cutOutlines(t.buildingVertices!, t.buildingIndices, [ring]).length;
      if (cut) solid++;
      expect(cut, `roof at ${ring[0]},${ring[1]}`).toBeLessThan(3 * 200);
    }
    const before = world.tiles.reduce((n, t) => n + (t.buildingIndices?.length ?? 0), 0);
    const after = world.tiles.reduce((n, t) => n + (t.buildingIndices ? cutOutlines(t.buildingVertices!, t.buildingIndices, plan.shelters).length : 0), 0);
    console.log(`shelters: ${plan.shelters.length}, with a solid roof ${solid}, triangles taken out ${(before - after) / 3}`);
    expect(solid).toBeGreaterThan(0);
    expect(before - after).toBeGreaterThan(solid * 3 * 2);
    expect(before - after).toBeLessThan(solid * 3 * 60);
  });

  describe('solid', () => {
    beforeAll(() => initPhysics());
    const build = (o: ObjectCollision | null): Physics => {
      const p = new Physics();
      for (const t of world.tiles) p.addTile({ ...t, buildingVertices: null, buildingIndices: null, objects: o && o.x >= t.x0 && o.x < t.x0 + t.size && o.z >= t.z0 && o.z < t.z0 + t.size ? [o] : [] });
      p.step();
      return p;
    };
    /** Metres walked or driven towards the object from `from` metres before it, and how near the walker's middle came to its middle. */
    const run = (p: Physics, o: ObjectCollision, heading: number, from: number, by: 'foot' | 'car'): { far: number; near: number } => {
      const [dx, dz] = [-Math.sin(heading), -Math.cos(heading)];
      const [x, z] = [o.x - dx * from, o.z - dz * from];
      if (by === 'foot') {
        const w = new Walker(p, world.standAt, () => world.manifest.bounds, x, z, heading);
        let near = Infinity;
        for (let i = 0; i < 60 * 6; i++) {
          w.fixedUpdate({ x: dx, z: dz, run: true, jump: false }, FIXED_DT);
          p.step();
          near = Math.min(near, Math.hypot(w.curr.x - o.x, w.curr.z - o.z));
        }
        return { far: (w.curr.x - x) * dx + (w.curr.z - z) * dz, near };
      }
      const c = new Car(p, world.standAt, x, z, heading);
      let far = 0;
      for (let i = 0; i < 60 * 6; i++) {
        c.fixedUpdate({ throttle: 0.6, steer: 0, handbrake: false }, FIXED_DT);
        p.step();
        c.afterStep(FIXED_DT);
        far = Math.max(far, (c.position().x - x) * dx + (c.position().z - z) * dz);
      }
      return { far, near: 0 };
    };
    /** An object with level ground of 12 m before it, on which nothing else turns a walker aside. */
    const open = (list: typeof plan.objects): { o: ObjectCollision; heading: number } => {
      const bare = build(null);
      try {
        for (const p of list) {
          for (let k = 0; k < 8; k++) {
            const heading = (k * Math.PI) / 4;
            const flat = Array.from({ length: 34 }, (_, i) => world.standAt(p.x + Math.sin(heading) * (12 - i), p.z + Math.cos(heading) * (12 - i)));
            const o = body.get(p.id)!;
            if (flat.every((y) => y !== null && Math.abs(y - p.y) < 0.15) && run(bare, o, heading, 11, 'foot').near < 0.2) return { o, heading };
          }
        }
      } finally {
        bare.free();
      }
      throw new Error('no open ground');
    };
    it.each([['a parked car', 'cars'], ['a lamp post', 'lamps']])('%s stops walker and car until it is taken away', (_, kind) => {
      const { o, heading } = open(kind === 'cars' ? plan.cars : plan.objects.filter((q) => q.model.startsWith('lamp')));
      for (const by of ['foot', 'car'] as const) {
        const p = build(o);
        expect(p.object(o.id)).toBe(o);
        const met = run(p, o, heading, 11, by);
        // on foot one slides round a post or the end of a car, but never through it
        if (by === 'foot') expect(met.near, `${by} against ${o.id}`).toBeGreaterThan(o.shape.kind === 'box' ? Math.min(o.shape.half[0], o.shape.half[2]) : 0.3);
        else expect(met.far, `${by} against ${o.id}`).toBeLessThan(11);
        p.free();
        const gone = build(o);
        expect(gone.removeObject(o.id)).toBe(true);
        expect(gone.object(o.id)).toBeNull();
        gone.step();
        const free = run(gone, o, heading, 11, by);
        expect(free.far, `${by}, ${o.id} taken away`).toBeGreaterThan(12);
        if (by === 'foot') expect(free.near).toBeLessThan(0.2);
        gone.free();
      }
    });
  });
});

describe('rectangles on the ground', () => {
  const a: Rect = { x: 0, z: 0, hx: 1, hz: 2, r: 0 };
  it('touch when they overlap, turned or not', () => {
    expect(rectsTouch(a, { x: 1.9, z: 0, hx: 1, hz: 1, r: 0 })).toBe(true);
    expect(rectsTouch(a, { x: 2.1, z: 0, hx: 1, hz: 1, r: 0 })).toBe(false);
    expect(rectsTouch(a, { x: 2.3, z: 0, hx: 1, hz: 1, r: Math.PI / 4 })).toBe(true);
    expect(rectsTouch(a, { x: 2.1, z: 0, hx: 1, hz: 1, r: 0 }, 0.2)).toBe(true);
  });
  it('turn like models do: heading 90 degrees left looks west', () => {
    const [x, z] = rectPoint({ ...a, r: Math.PI / 2 }, 0, -1);
    expect(x).toBeCloseTo(-1);
    expect(z).toBeCloseTo(0);
    expect(rectCorners(a)).toHaveLength(4);
  });
});
