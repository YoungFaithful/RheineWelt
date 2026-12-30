// The overhead line of the trams: where masts may stand, that neighbouring tiles agree, and that no wire goes through anything.
import * as THREE from 'three';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { InventedFurniture, Manifest, RailLine, StreetEdges, TileData } from '../../src/core/types';
import type { CarCatalogue, StreetCatalogue } from '../../src/world/dressing/catalogue';
import { shelterOutlines } from '../../src/world/dressing/place-kit';
import { Site, readDecks, type SiteTile } from '../../src/world/dressing/site';
import { Surface, SurfaceMap } from '../../src/world/dressing/surface-map';
import { TilePlanner, hasTunnel, type Crossings, type TileFiles, type TilePart } from '../../src/world/dressing/tile-plan';
import { parseShrubs, parseTrees } from '../../src/world/layers';
import { Beams, beamsIn } from '../../src/world/tram-wires/beams';
import { CONTACT, planTramWires, together } from '../../src/world/tram-wires/plan';
import { MAST_HIGH, isMast, withTramMasts } from '../../src/world/tram-wires/mast-model';
import { addMasts, wireMesh } from '../../src/world/tram-wires/look';
import { Tracks, missing, placeAt, runsOf } from '../../src/world/tram-wires/tracks';

const rail = (id: string, line: number[], more: Partial<RailLine> = {}): RailLine => ({ id, class: 'tram', width: 3, electrified: 'contact_line', line, ...more });
const site = (tile: Partial<SiteTile>): { site: Site; tiles: SiteTile[] } => {
  const tiles: SiteTile[] = [{ id: '0_0', points: [], invented: [], barriers: [], roads: [], buildings: [], trees: [], shrubs: [], ...tile }];
  return { site: new Site(tiles, [], new SurfaceMap({ x0: 0, x1: 500, z0: 0, z1: 500 }), () => 40), tiles };
};
const own = { x0: 0, z0: 0, x1: 500, z1: 500 };

describe('tram tracks', () => {
  it('leave out railways, tunnels and lines without wire', () => {
    const l = [0, 0, 50, 0];
    expect(runsOf('0_0', [rail('a', l), rail('b', l, { class: 'rail' }), rail('c', l, { tunnel: true }), rail('d', l, { electrified: 'no' }), rail('e', l, { class: 'light_rail' })]).map((r) => r.id)).toEqual(['a', 'e']);
  });
  it('are joined where two lines go on, whatever way they were drawn, not at points', () => {
    expect(runsOf('0_0', [rail('a', [10, 10, 60, 10]), rail('b', [110, 10, 60, 10])]).map((r) => Math.round(r.long))).toEqual([100]);
    expect(runsOf('0_0', [rail('a', [10, 10, 60, 10]), rail('b', [110, 10, 60, 10]), rail('c', [60, 10, 100, 14])])).toHaveLength(3);
  });
  it('have supports evenly, closer in a curve, and only where some are missing', () => {
    const [straight] = runsOf('0_0', [rail('a', [10, 10, 290, 10])]);
    const at = missing(straight!, []);
    expect(at).toHaveLength(10);
    expect(at[1]! - at[0]!).toBeCloseTo(28, 5);
    expect(missing(straight!, at)).toEqual([]);
    const arc = Array.from({ length: 31 }, (_, i) => [200 + 30 * Math.sin((i / 30) * Math.PI), 200 - 30 * Math.cos((i / 30) * Math.PI)]).flat();
    const [curve] = runsOf('0_0', [rail('b', arc)]);
    expect(curve!.long / missing(curve!, []).length).toBeLessThan(14);
  });
  it('across a place are found with their distance, those close together as one', () => {
    const t = new Tracks(runsOf('0_0', [rail('a', [10, 10, 290, 10]), rail('b', [290, 13, 10, 13]), rail('c', [10, 24, 290, 24]), rail('d', [100, 0, 100, 40])]));
    const all = t.across(placeAt(t.runs[0]!, 100), 20);
    expect(all.map((o) => Math.round(Math.abs(o.t)))).toEqual([0, 3, 14]);
    expect(together(all)).toHaveLength(2);
  });
});

describe('an overhead line on open ground', () => {
  it('stands between two tracks that lie apart, and one mast holds both', () => {
    const { site: s, tiles } = site({ rails: [rail('a', [0, 100, 500, 100]), rail('b', [500, 104.5, 0, 104.5])] });
    const w = planTramWires(s, tiles, [], own);
    expect(w.stats.middle).toBe(18);
    expect(w.masts.every((m) => Math.abs(m.z - 102.25) < 0.01)).toBe(true);
  });
  it('uses one mast with an arm beside a single track', () => {
    const { site: s, tiles } = site({ rails: [rail('a', [0, 100, 500, 100])] });
    const w = planTramWires(s, tiles, [], own);
    expect(w.stats).toMatchObject({ arm: 18, span: 0, none: 0 });
  });
  it('is tied to house walls where a narrow street has no room', () => {
    const wall = (z0: number, z1: number): SiteTile['buildings'][number] => ({ h: 14, ring: [0, z0, 500, z0, 500, z1, 0, z1] });
    const { site: s, tiles } = site({ rails: [rail('a', [0, 100, 500, 100]), rail('b', [0, 103, 500, 103])], buildings: [wall(88, 98.4), wall(104.6, 115)] });
    const w = planTramWires(s, tiles, [], own);
    expect(w.masts).toHaveLength(0);
    expect(w.stats.wall).toBe(36);
  });
  it('stands on the deck of its own bridge, at the height of the rails and not of the ground below', () => {
    const line: [number, number, number][] = [[100, 48, 100], [400, 48, 100]];
    const { tiles } = site({ rails: [rail('a', [0, 100, 100, 100]), rail('b', [100, 100, 400, 100], { bridge: true }), rail('c', [400, 100, 500, 100])] });
    const s = new Site(tiles, [], new SurfaceMap({ x0: 0, x1: 500, z0: 0, z1: 500 }), (x) => (x > 100 && x < 400 ? 40 : 48), [], new Set(), [{ ways: ['b'], line, half: 2.3 }]);
    const w = planTramWires(s, tiles, [], own);
    expect(w.stats).toMatchObject({ none: 0, deck: 0 });
    expect(w.masts.every((m) => m.y === 48)).toBe(true);
    // beside the tracks, on the edge of the deck
    expect(w.masts.filter((m) => m.x > 105 && m.x < 395).every((m) => Math.abs(m.z - 100) < 2.4)).toBe(true);
  });
  it('hangs from a low bridge over it', () => {
    const { tiles } = site({ rails: [rail('a', [0, 100, 500, 100])] });
    const s = new Site(tiles, [], new SurfaceMap({ x0: 0, x1: 500, z0: 0, z1: 500 }), () => 40, [], new Set(), [{ ways: ['r'], line: [[250, 46.5, 0], [250, 46.5, 200]], half: 14 }]);
    expect(planTramWires(s, tiles, [], own).stats).toMatchObject({ bridge: 2, none: 0, deck: 0 });
  });
  it('hangs under the beams of a bridge as they are drawn, deeper than its road tells', () => {
    const { site: s, tiles } = site({ rails: [rail('a', [0, 100, 500, 100])] });
    // a slab from x 240 to 260 whose underside lies 4.8 m over the rail
    s.beams = new Beams([Float32Array.from([240, 80, 260, 80, 260, 120, 44.8, 44.8, 44.8, 240, 80, 260, 120, 240, 120, 44.8, 44.8, 44.8])]);
    const w = planTramWires(s, tiles, [], own);
    const contact: number[] = [];
    for (let i = 0; i < w.wires.length; i += 7) if (w.wires[i + 6] === 0.006 && w.wires[i]! < 247 && w.wires[i + 3]! > 247) contact.push(w.wires[i + 1]!);
    expect(contact).toHaveLength(1); // and no carrying wire over it
    expect(contact[0]).toBeCloseTo(44.65, 5);
    expect(w.masts.some((m) => m.x > 240 && m.x < 260)).toBe(false);
    // the carrying wire does not end in the air: on both sides it comes down to the contact wire
    const carrying: number[][] = [];
    for (let i = 0; i < w.wires.length; i += 7) if (w.wires[i + 6] === 0.006 && Math.max(w.wires[i + 1]!, w.wires[i + 4]!) > 45.5) carrying.push([...w.wires.slice(i, i + 6)]);
    for (const side of [carrying.filter((c) => c[0]! < 250), carrying.filter((c) => c[0]! > 250)]) {
      const last = side.flatMap((c) => [c.slice(0, 3), c.slice(3, 6)]).sort((a, b) => Math.abs(a[0]! - 250) - Math.abs(b[0]! - 250))[0]!;
      expect(last[1]).toBeCloseTo(44.65, 2);
    }
    // and at every support it is where the arm holds it: at the top of the dropper there
    const corners = new Set(carrying.flatMap((c) => [c.slice(0, 3), c.slice(3, 6)]).map((c) => c.map((v) => v.toFixed(2)).join(' ')));
    let held = 0;
    for (let i = 0; i < w.wires.length; i += 7) if (w.wires[i + 6] === 0.003 && Math.abs(w.wires[i + 4]! - w.wires[i + 1]! - 1.2) < 1e-6) {
      held++;
      expect(corners).toContain([3, 4, 5].map((c) => w.wires[i + c]!.toFixed(2)).join(' '));
    }
    expect(held).toBeGreaterThan(10);
  });
  it('reaches farther across a wide street than elsewhere', () => {
    const lanes = (z: number): SiteTile['roads'][number] => ({ id: `r${z}`, class: 'primary', width: 16, line: [0, z, 500, z] }) as SiteTile['roads'][number];
    const { site: s, tiles } = site({ rails: [rail('a', [0, 100, 500, 100]), rail('b', [0, 103, 500, 103])], roads: [lanes(91), lanes(112)] });
    expect(planTramWires(s, tiles, [], own).stats).toMatchObject({ span: 18, none: 0 });
  });
  it('takes the place of an electric lamp near by', () => {
    const { site: s, tiles } = site({ rails: [rail('a', [0, 100, 500, 100])] });
    const lamp = { id: 'lamp', model: 'lamp-led-street', x: 14 * 1.0, y: 40, z: 102, rotation: 1 };
    const w = planTramWires(s, tiles, [lamp], own);
    expect(w.lamps).toEqual(['lamp']);
    expect(w.masts.find((m) => m.model === 'tram-mast-lamp')).toMatchObject({ x: lamp.x, z: lamp.z, rotation: 1 });
  });
});

describe('its shapes', () => {
  const triangles = (g: THREE.BufferGeometry): number => (g.index ?? g.getAttribute('position')).count / 3;
  it('have the number of triangles the catalogue names, and a lamp gives its head to the mast', () => {
    const box = new THREE.BoxGeometry(0.2, 7, 0.2).translate(0, 3.5, 0);
    const lamp = new THREE.BoxGeometry(0.3, 0.2, 0.8).translate(0, 8.2, -1.5);
    for (const g of [box, lamp]) g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(24 * 4).fill(10), 4, true));
    const joined = new THREE.BufferGeometry();
    for (const n of ['position', 'normal', 'uv', 'color']) {
      const [a, b] = [box.getAttribute(n), lamp.getAttribute(n)];
      joined.setAttribute(n, new THREE.BufferAttribute(new (a.array.constructor as Float32ArrayConstructor)([...a.array, ...b.array]), a.itemSize, a.normalized));
    }
    joined.setIndex([...box.index!.array, ...[...lamp.index!.array].map((i) => i + 24)]);
    const kit = new Map([['lamp-led-street.near.opaque', joined], ['lamp-led-street.far.opaque', joined], ['lamp-park.near.opaque', box]]);
    addMasts(kit);
    const old = { size: [0.3, 8.3, 2], min: [-0.15, 0, -1.9], light: [0, 8.1, -1.6] };
    const { models } = withTramMasts({ models: { 'lamp-led-street': old }, decals: {}, lamps: {} } as unknown as StreetCatalogue, true);
    expect(models['tram-mast-lamp']!.light).toEqual(old.light); // else its street is dark at night
    expect(models['tram-mast']!.light).toBeUndefined();
    const { tris } = models['tram-mast']!;
    expect(triangles(kit.get('tram-mast.near.opaque')!)).toBe(tris.near);
    expect(triangles(kit.get('tram-mast.far.opaque')!)).toBe(tris.far);
    expect(triangles(kit.get('tram-mast-lamp.near.opaque')!)).toBe(tris.near! + 12);
  });
  it('are two triangles for a piece of wire', () => {
    expect(triangles(wireMesh(new Float32Array(21), 0, 0).geometry)).toBe(6);
  });
});

// Real tiles: Benrath by default; WIRES=<ids> looks at others. Needs the whole city.
const dir = join(import.meta.dirname, '../../public/world-full');
const full = existsSync(join(dir, 'manifest.json'));
describe.skipIf(!full)('the overhead line of real tiles', () => {
  const m = (full ? JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')) : { tiles: [] }) as Manifest;
  const file = (p: string): ArrayBuffer => new Uint8Array(readFileSync(join(dir, p))).buffer as ArrayBuffer;
  const json = <T>(p: string): T => JSON.parse(readFileSync(join(dir, p), 'utf8')) as T;
  const book = <T>(p: string): T => JSON.parse(readFileSync(join(import.meta.dirname, '../../public/models', p), 'utf8')) as T;
  const layers = new Map<string, SiteTile>();
  const layer = (t: Manifest['tiles'][number]): SiteTile => {
    const d = json<TileData>(`tiles/${t.id}/data.json`);
    const has = (n: string): boolean => existsSync(join(dir, 'tiles', t.id, n));
    const made: SiteTile = { id: t.id, points: (d.points ?? []).filter((p) => !p.modelled), invented: has('furniture.json') ? json<InventedFurniture>(`tiles/${t.id}/furniture.json`).points : [], barriers: d.barriers ?? [], roads: d.roads ?? [], buildings: d.buildings ?? [], areas: d.areas ?? [], rails: d.rails ?? [], trees: has('trees.bin') ? parseTrees(file(`tiles/${t.id}/trees.bin`), t.x0, t.z0) : [], shrubs: has('shrubs.bin') ? parseShrubs(file(`tiles/${t.id}/shrubs.bin`), t.x0, t.z0) : [] };
    layers.set(t.id, made);
    return made;
  };
  const crossings = full && existsSync(join(dir, 'bridges/crossings.json')) ? json<Crossings>('bridges/crossings.json') : null;
  const surfaces = new Map<string, SurfaceMap>();
  const planner = new TilePlanner(m, async (t): Promise<TileFiles> => {
    const roads = m.roads?.tiles.includes(t.id);
    const streets = [`roads/${t.id}/roads.glb`, `bridges/${t.id}/bridges.glb`].filter((p) => existsSync(join(dir, p))).map(file);
    const s = new SurfaceMap(m.bounds);
    for (const g of streets) s.add(g);
    surfaces.set(t.id, s);
    const map = layer(t);
    // over a road tunnel the street lies on a lid, as in the game's worker
    const lids = hasTunnel(map) && existsSync(join(dir, `tiles/${t.id}/buildings_col.bin`)) ? file(`tiles/${t.id}/buildings_col.bin`) : null;
    return { layer: map, lids, heights: file(`tiles/${t.id}/height.bin`), solid: roads ? file(`roads/${t.id}/collision.bin`) : null, edges: roads ? json<StreetEdges>(`roads/${t.id}/edges.json`) : null, streets };
  }, Promise.resolve(crossings), Promise.resolve({ keepFree: [], kit: withTramMasts(book<StreetCatalogue>('street/street.json'), true), cars: book<CarCatalogue>('vehicles/parked.json'), signs: null, on: { plots: true, wear: true, parked: true, tracks: true, tramWires: true } }));

  it('meets at the border, and stands and hangs clear', async () => {
    const ids = (process.env.WIRES ?? '0_-3 0_-2').split(' ');
    const parts = new Map<string, TilePart>();
    const report: Record<string, unknown> = {};
    for (const id of ids) {
      const { part, ms } = await planner.plan(id);
      parts.set(id, part);
      const masts = part.objects.filter((o) => isMast(o.model));
      report[id] = { ms: Math.round(ms), masts: masts.length, lamps: masts.filter((o) => o.model.endsWith('lamp')).length, pieces: (part.tramWires?.length ?? 0) / 7 };
    }
    const all = [...layers.values()];
    const s = new Site(all, [], new SurfaceMap(m.bounds), () => 0, [], new Set(shelterOutlines(all).values()), crossings ? readDecks(crossings, all.flatMap((t) => t.roads)) : []);
    const tracks = new Tracks(all.flatMap((t) => runsOf(t.id, t.rails ?? [])));
    const beams = new Beams([...layers.keys()].map((id) => `bridges/${id}/bridges.glb`).filter((p) => existsSync(join(dir, p))).map((p) => beamsIn([file(p)], /./))); // every kind, whatever the plan takes for a bridge
    const surface = (x: number, z: number): Surface => surfaces.get(`${Math.floor(x / 500)}_${Math.floor(z / 500)}`)?.at(x, z) ?? Surface.none;
    const wrong: string[] = [];
    const masts = [...parts.values()].flatMap((p) => p.objects.filter((o) => isMast(o.model)));
    for (const o of masts) {
      const at = `${o.x.toFixed(1)},${o.z.toFixed(1)}`;
      if (surface(o.x, o.z) === Surface.lane || surface(o.x, o.z) === Surface.drive) wrong.push(`mast on a carriageway ${at}`);
      if (beams.over(o.x, o.z, o.y + 1) < o.y + MAST_HIGH) wrong.push(`mast through a bridge ${at}`);
      if (tracks.away(o.x, o.z, 3) < 1.5) wrong.push(`mast on a track ${at}`);
      if (s.houses.has(o.x, o.z)) wrong.push(`mast in a house ${at}`);
      if (s.trunk({ x: o.x, z: o.z, hx: 0.1, hz: 0.1, r: 0 }, 0.3)) wrong.push(`mast in a trunk ${at}`);
      if (masts.some((q) => q !== o && Math.hypot(q.x - o.x, q.z - o.z) < 2)) wrong.push(`two masts ${at}`);
    }
    const ends = new Map<string, number[]>();
    for (const [id, p] of parts) {
      const w = p.tramWires ?? new Float32Array();
      for (let i = 0; i < w.length; i += 7) {
        const [ax, ay, az, bx, by, bz, half] = w.slice(i, i + 7) as unknown as [number, number, number, number, number, number, number];
        if (![ax, ay, az, bx, by, bz].every(Number.isFinite)) wrong.push(`no number in ${id}`);
        const long = Math.hypot(bx - ax, bz - az);
        // the last metre may end in a wall
        for (let d = 1; d < long - 1; d += 0.5) {
          const [x, z] = [ax + ((bx - ax) * d) / long, az + ((bz - az) * d) / long];
          const y = ay + ((by - ay) * d) / long;
          // the drawn underside of a bridge between it and the train below
          const beam = beams.over(x, z, y - 1.8);
          if (beam < y) {
            wrong.push(`wire through a bridge ${x.toFixed(1)},${z.toFixed(1)}: ${y.toFixed(1)}, the beam ${beam.toFixed(1)}`);
            break;
          }
          const house = s.houses.has(x, z) && all.some((t) => t.buildings.some((b) => (b.h ?? 0) > 5 && Math.abs(b.ring[0]! - x) < 100 && Math.abs(b.ring[1]! - z) < 100 && inside(x, z, b.ring)));
          if (house) {
            wrong.push(`wire through a house ${x.toFixed(1)},${z.toFixed(1)} half ${half}`);
            break;
          }
        }
        for (const [x, y, z] of [[ax, ay, az], [bx, by, bz]] as const) if (half > 0.0055 && half < 0.0065 && [x, z].some((v) => Math.abs(v / 500 - Math.round(v / 500)) * 500 < 0.02)) {
          const k = `${Math.round(x * 5)},${Math.round(z * 5)}`;
          ends.set(k, [...(ends.get(k) ?? []), y]);
        }
      }
    }
    // each border point has a contact and a carrying wire from both sides, at the same heights
    let met = 0;
    for (const [k, ys] of ends) {
      if (ys.length !== 4) continue;
      met++;
      const h = [...ys].sort((a, b) => a - b);
      if (h[1]! - h[0]! > 0.03 || h[3]! - h[2]! > 0.03) wrong.push(`a step at the border ${k}: ${h.map((v) => v.toFixed(2)).join(' ')}`);
    }
    report.met = met;
    report.wrong = wrong.length;
    if (process.env.OUT) writeFileSync(process.env.OUT, JSON.stringify({ report, wrong, masts: masts.map((o) => [o.x, o.y, o.z, o.model]) }, null, 1));
    console.log(JSON.stringify(report));
    expect(masts.length).toBeGreaterThan(5);
    expect(wrong).toEqual([]);
    expect(CONTACT + 1).toBeLessThan(MAST_HIGH);
  }, 900_000);
});

function inside(x: number, z: number, r: readonly number[]): boolean {
  let hit = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if (r[i + 1]! > z !== r[j + 1]! > z && x < ((r[j]! - r[i]!) * (z - r[i + 1]!)) / (r[j + 1]! - r[i + 1]!) + r[i]!) hit = !hit;
  return hit;
}
