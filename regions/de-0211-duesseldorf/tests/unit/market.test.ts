// Christmas markets: nothing stands on a road, on tracks, in a house or in a lamp; fallen tables move; the switch of place.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { Manifest, TileData } from '../../../../src/core/types';
import { compassToHeading } from '../../../../src/core/coords';
import { initPhysics, Physics } from '../../../../src/player/physics';
import type { BarrierFile } from '../../../../src/world/barriers/plan';
import { insideRing } from '../../../../src/world/lines';
import { parseTrees } from '../../../../src/world/layers';
import { buildMarket, type Built } from '../../../../src/world/market/build';
import { folk } from '../../../../src/world/market/folk';
import { SIGNS, SIGNS_MOST } from '../../../../src/world/market/look';
import { extent, HUT, KINDS, MARKETS, parts, solids, tables, type Hut, type MarketPlace } from '../../../../src/world/market/plan';
import { PROFILES } from '../../../../src/world/routing/profiles';

/** The worlds the markets stand in: the first that has all their tiles counts. */
const WORLDS = [process.env.WORLD ?? '', join(import.meta.dirname, '../../../../public/world-full'), join(import.meta.dirname, '../../../../public/world')].filter((d) => existsSync(join(d || '/none', 'manifest.json')));
const tileId = (x: number, z: number): string => `${Math.floor(x / 500)}_${Math.floor(z / 500)}`;

interface Town { data: TileData[]; fences: number[][]; trees: { x: number; z: number }[] }
function townOf(m: MarketPlace): Town | null {
  const e = extent(m);
  const ids = new Set([-1, 1].flatMap((a) => [-1, 1].map((b) => tileId(e.x + a * (e.r + 30), e.z + b * (e.r + 30)))));
  for (const dir of WORLDS) {
    const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')) as Manifest;
    const here = manifest.tiles.filter((t) => ids.has(t.id));
    if (here.length < ids.size) continue;
    return {
      data: here.map((t) => JSON.parse(readFileSync(join(dir, 'tiles', t.id, 'data.json'), 'utf8')) as TileData),
      fences: here.flatMap((t) => {
        const f = join(dir, 'barriers', `${t.id}.json`);
        return existsSync(f) ? (JSON.parse(readFileSync(f, 'utf8')) as BarrierFile).runs.map((r) => r.line) : [];
      }),
      trees: here.flatMap((t) => {
        const f = join(dir, 'tiles', t.id, 'trees.bin');
        if (!existsSync(f)) return [];
        const b = readFileSync(f);
        return parseTrees(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, t.x0, t.z0);
      }),
    };
  }
  return null;
}

/** Points all over a hut, `more` metres beyond its walls; the roof and the awning reach out in front. */
function footprint(h: Hut, more = 0): [number, number][] {
  const a = compassToHeading(h.to);
  const [c, s] = [Math.cos(a), Math.sin(a)];
  const out: [number, number][] = [];
  const [x0, z0, z1] = [h.w / 2 + more, -(HUT.half + HUT.front + more), HUT.half + more];
  for (let i = 0; i <= 8; i++) for (let k = 0; k <= 8; k++) {
    const [x, z] = [-x0 + (2 * x0 * i) / 8, z0 + ((z1 - z0) * k) / 8];
    out.push([h.x + c * x + s * z, h.z - s * x + c * z]);
  }
  return out;
}
function toLine(x: number, z: number, l: readonly number[]): number {
  let best = Infinity;
  for (let i = 0; i + 3 < l.length; i += 2) {
    const [ax, az, bx, bz] = [l[i]!, l[i + 1]!, l[i + 2]!, l[i + 3]!];
    const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2 || 1)));
    best = Math.min(best, Math.hypot(ax + t * (bx - ax) - x, az + t * (bz - az) - z));
  }
  return best;
}

describe('christmas markets', () => {
  it.for(MARKETS.map((m) => [m.id, m] as const))('%s stands free', ([, m], ctx) => {
    const town = townOf(m);
    if (!town) return ctx.skip('no world with these tiles, needs public/world-full: pnpm world:get --full');
    const e = extent(m);
    const near = (l: readonly number[]): boolean => toLine(e.x, e.z, l) < e.r + 40;
    const roads = town.data.flatMap((d) => d.roads).filter((r) => near(r.line) && r.class in PROFILES.car.cost && !r.tunnel);
    const rails = town.data.flatMap((d) => d.rails ?? []).filter((r) => near(r.line) && !r.tunnel);
    const houses = town.data.flatMap((d) => d.buildings).filter((b) => near(b.ring));
    const wrong: string[] = [];
    const spots = [
      ...m.huts.map((h, i) => ({ name: `hut ${i} ${h.kind}`, at: footprint(h), body: footprint(h, 0.25) })),
      ...parts({ ...m, huts: [] }).map((p, i) => {
        const r = p === m.tree ? 1.2 : p === m.carousel ? m.carousel.r + 0.5 : 0.5;
        const ring = Array.from({ length: 12 }, (_, k): [number, number] => [p!.x + Math.sin(k / 1.909) * r, p!.z + Math.cos(k / 1.909) * r]);
        return { name: `part ${i}`, at: ring, body: ring };
      }),
    ];
    for (const s of spots) {
      for (const r of roads) if (s.at.some(([x, z]) => toLine(x, z, r.line) < r.width / 2 + 1.2)) wrong.push(`${s.name} on ${r.class} ${r.name ?? r.id}`);
      for (const r of rails) if (s.at.some(([x, z]) => toLine(x, z, r.line) < 2.6)) wrong.push(`${s.name} on rails ${r.id}`);
      for (const b of houses) if (s.body.some(([x, z]) => insideRing(x, z, b.ring) || toLine(x, z, [...b.ring, b.ring[0]!, b.ring[1]!]) < 0.9)) wrong.push(`${s.name} at house ${b.id}`);
      for (const l of [...town.fences, ...town.data.flatMap((d) => d.barriers).map((b) => b.line)]) if (s.body.some(([x, z]) => toLine(x, z, l) < 0.4)) wrong.push(`${s.name} at a fence ${l[0]} ${l[1]}`);
      const hit = (x: number, z: number, r: number): boolean => s.body.some(([a, b]) => Math.hypot(a - x, b - z) < r);
      for (const p of town.data.flatMap((d) => d.points ?? [])) if (p.kind !== 'manhole' && hit(p.x, p.z, p.kind === 'bus_stop' ? 2.5 : 0.5)) wrong.push(`${s.name} at ${p.kind} ${p.x} ${p.z}`);
      for (const t of town.trees) if (hit(t.x, t.z, 0.6)) wrong.push(`${s.name} at a tree ${t.x} ${t.z}`);
      // huts of one row stand wall to wall, a hand's breadth apart
      for (const o of spots) if (o !== s && (s.name.startsWith('hut') && o.name.startsWith('hut') ? o.at.some(([x, z]) => s.at.some(([a, b]) => Math.hypot(a - x, b - z) < 0.2)) : o.at.some(([x, z]) => hit(x, z, 0.35)))) wrong.push(`${s.name} at ${o.name}`);
    }
    expect([...new Set(wrong)]).toEqual([]);
  });

  it('no race course or bus stop has a point in a market', () => {
    const at = (f: string): string => readFileSync(join(import.meta.dirname, '../../../..', f), 'utf8');
    const races = (JSON.parse(at('regions/de-0211-duesseldorf/content/races/candidates.json')) as { via: [number, number][] }[]).flatMap((c) => c.via);
    const stops = (JSON.parse(at('regions/de-0211-duesseldorf/content/jobs/lines.json')) as { turns: { stops: { x: number; z: number }[] }[] }).turns.flatMap((t) => t.stops.map((s): [number, number] => [s.x, s.z]));
    expect(races.length * stops.length).toBeGreaterThan(0);
    for (const m of MARKETS) for (const h of m.huts) for (const [x, z] of [...races, ...stops]) expect(Math.hypot(h.x - x, h.z - z), `${m.id} ${h.kind}`).toBeGreaterThan(4);
  });

  it('has room in the picture for every sign', () => {
    expect(SIGNS.length).toBeLessThanOrEqual(SIGNS_MOST);
  });

  it('puts people where they can stand, the same ones every time', () => {
    let [everybody, inCaps] = [0, 0];
    for (const m of MARKETS) {
      const lights = m.huts.map(({ x, z }) => ({ x, z }));
      const all = folk(m, () => 40, lights);
      expect(all.length, m.id).toBeGreaterThan(m.huts.length);
      expect(folk(m, () => 40, lights)).toEqual(all);
      const caps = all.filter((p) => p.wear.includes('cap') || p.wear.includes('bobble')).length;
      [everybody, inCaps] = [everybody + all.length, inCaps + caps];
      // a share says something only about a crowd
      if (all.length >= 40) expect(caps / all.length, m.id).toBeLessThan(0.45);
      for (const p of all.filter((o) => !o.wear.includes('apron') && !o.path)) {
        for (const h of m.huts) {
          const a = compassToHeading(h.to);
          const [dx, dz] = [p.x - h.x, p.z - h.z];
          expect(Math.abs(Math.cos(a) * dx - Math.sin(a) * dz) < h.w / 2 && Math.abs(Math.sin(a) * dx + Math.cos(a) * dz) < HUT.half, `${m.id} ${p.x} ${p.z}`).toBe(false);
        }
      }
    }
    expect(inCaps / everybody).toBeLessThan(0.4);
  });

  it('is a few meshes of modest size, tables last', () => {
    for (const m of MARKETS) {
      const work = buildMarket(m, { ...extent(m), y: 40 }, () => 40);
      let step = work.next();
      while (!step.done) step = work.next();
      const b = step.value;
      const points = b.body.getAttribute('position').count;
      const all = [b.body, b.sparkle, b.caster, ...b.rotors.map((r) => r.geometry)].reduce((n, g) => n + g.getAttribute('position').count / 3, 0);
      console.info(`${m.id}: ${Math.round(all)} triangles, ${b.halos.length / 3} halos`);
      expect(all).toBeLessThan(260000);
      expect([...(b.body.getAttribute('position').array as Float32Array)].every(Number.isFinite)).toBe(true);
      expect(b.tables.reduce((n, t) => n + t.count, 0) + (b.tables[0]?.from ?? points)).toBe(points);
      for (const h of m.huts) expect(h.kind in KINDS).toBe(true);
    }
  });

  it('has its detail for pictures only when asked, and the tables still last', () => {
    const whole = MARKETS.find((o) => o.id === 'altstadt-marktplatz')!;
    // a few stalls are enough: all of them are two million triangles
    const m = { ...whole, huts: whole.huts.slice(0, 4), strings: [] };
    const built = (photo: boolean): Built => {
      const work = buildMarket(m, { ...extent(m), y: 40 }, () => 40, photo);
      let step = work.next();
      while (!step.done) step = work.next();
      return step.value;
    };
    const [played, photo] = [built(false), built(true)];
    const size = (b: Built): number => (b.body.getAttribute('position').count + b.sparkle.getAttribute('position').count) / 3;
    console.info(`pictures: ${size(photo)} triangles instead of ${size(played)}`);
    expect(size(photo)).toBeGreaterThan(2 * size(played));
    for (const g of [photo.body, photo.sparkle]) expect((g.getAttribute('position').array as Float32Array).every(Number.isFinite)).toBe(true);
    expect(photo.tables.reduce((n, t) => n + t.count, 0) + photo.tables[0]!.from).toBe(photo.body.getAttribute('position').count);
  });

  it('comes near, goes far, and not without ground; a table can fall', async () => {
    await initPhysics();
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => new Proxy({}, { get: (_, k) => (String(k).endsWith('Gradient') ? () => ({ addColorStop() {} }) : () => undefined), set: () => true }) }) });
    const THREE = await import('three');
    const { Markets } = await import('../../../../src/world/market');
    const physics = new Physics();
    const scene = new THREE.Scene();
    let there = false;
    const world = { night: { value: 1 }, isLoaded: () => there, standAt: () => (there ? 40 : null) };
    const markets = new Markets(scene, world as never, physics);
    const m = MARKETS[0]!;
    const e = extent(m);
    markets.update(e, 0.02);
    expect(markets.standing).toEqual([]);
    there = true;
    markets.update(e, 0.02);
    expect(markets.standing).toEqual([m.id]);
    const solid = physics.world.colliders.len();
    expect(solid).toBe(solids(m, () => 40).length + tables(m, () => 40).length);
    const t = tables(m, () => 40)[0]!;
    const body = markets.group.children[0]!.children[0] as InstanceType<typeof THREE.Mesh>;
    const before = [...(body.geometry.getAttribute('position').array as Float32Array)];
    expect(markets.moved(t.id, { x: t.x + 2, y: t.y, z: t.z }, { x: 0, y: Math.sin(t.rotation / 2), z: 0, w: Math.cos(t.rotation / 2) })).toBe(true);
    const after = body.geometry.getAttribute('position').array as Float32Array;
    const moved = before.map((v, i) => after[i]! - v).filter((d) => Math.abs(d) > 1e-3);
    expect(moved.length).toBeGreaterThan(50);
    expect(moved.every((d) => Math.abs(d - 2) < 1e-3)).toBe(true);
    expect(markets.moved('lamp 7', t, { x: 0, y: 0, z: 0, w: 1 })).toBe(false);
    markets.update({ x: e.x + 2000, z: e.z }, 0.02);
    expect(markets.standing).toEqual([]);
    expect(physics.world.colliders.len()).toBe(0);
    vi.unstubAllGlobals();
  });
});
