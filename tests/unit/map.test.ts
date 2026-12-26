// The pure parts of the maps: transform with rotation, symbols on the rim, the route behind and
// ahead, what the adapter takes from the tiles, and the switch for names.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { businessName, placeName, usePrivateNames, useRealNames, vehicleName } from '../../src/core/names';
import type { Manifest, TileData } from '../../src/core/types';
import { fromTiles } from '../../src/ui/map/data';
import { RouteTrack, stickToRim, toGround, toPicture, type MapView } from '../../src/ui/map/geometry';
import { spread } from '../../src/ui/map/symbols';
import { worldDir } from './helpers';

interface Poi {
  id: string;
  type: string;
  name?: string;
  brand?: string;
}
const dir = worldDir();
const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')) as Manifest;
const tiles = manifest.tiles.map((t) => JSON.parse(readFileSync(join(dir, 'tiles', t.id, 'data.json'), 'utf8')) as TileData & { pois?: Poi[] });
const pois = tiles.flatMap((t) => t.pois ?? []);

describe('world to picture', () => {
  const view: MapView = { cx: 500, cz: -500, scale: 2, up: 0, ox: 100, oy: 80 };
  it('north up: east is right, south is down', () => {
    expect(toPicture(view, 510, -500)).toEqual({ x: 120, y: 80 });
    expect(toPicture(view, 500, -490)).toEqual({ x: 100, y: 100 });
  });
  it('the heading of the view points up, whatever it is', () => {
    for (const up of [0, 0.7, Math.PI / 2, -2.4, 3.1]) {
      // headingToDir of the contract: (−sin h, −cos h)
      const p = toPicture({ ...view, up }, 500 - Math.sin(up) * 30, -500 - Math.cos(up) * 30);
      expect(p.x).toBeCloseTo(100, 6);
      expect(p.y).toBeCloseTo(80 - 60, 6);
    }
  });
  it('looking west, north is on the right', () => {
    expect(toPicture({ ...view, up: Math.PI / 2 }, 500, -510).x).toBeCloseTo(120, 6);
  });
  it('and back again', () => {
    const v = { ...view, up: 1.234 };
    const p = toPicture(v, 612.5, -332.6);
    const q = toGround(v, p.x, p.y);
    expect(q.x).toBeCloseTo(612.5, 6);
    expect(q.z).toBeCloseTo(-332.6, 6);
  });
});

describe('symbols on the rim', () => {
  const middle = { x: 100, y: 100 };
  it('inside stays, outside goes to the rim in the same direction', () => {
    expect(stickToRim({ x: 130, y: 140 }, middle, 60)).toEqual({ x: 130, y: 140, stuck: false });
    const p = stickToRim({ x: 100 + 300, y: 100 - 400 }, middle, 50);
    expect(p).toEqual({ x: 130, y: 60, stuck: true });
  });
  it('symbols on one spot are moved apart, others stay', () => {
    const list = spread([{ x: 10, y: 10 }, { x: 10, y: 10 }, { x: 11, y: 10 }, { x: 200, y: 10 }], 20);
    expect(list.map((p) => p.x)).toEqual([10, 30, 50, 200]);
  });
});

describe('route on the map', () => {
  const track = (): RouteTrack => new RouteTrack([{ x: 0, z: 0 }, { x: 100, z: 0 }, { x: 100, z: 100 }]);
  it('knows its length, the distance to the player and what is left', () => {
    const t = track();
    expect(t.length).toBe(200);
    expect(t.follow({ x: 40, z: 5 })).toBeCloseTo(5);
    expect(t.left()).toBeCloseTo(160);
    expect(t.rest()).toEqual([{ x: 40, z: 0 }, { x: 100, z: 0 }, { x: 100, z: 100 }]);
  });
  it('does not jump ahead to a stretch that comes back past the player', () => {
    const t = new RouteTrack([{ x: 0, z: 0 }, { x: 100, z: 0 }, { x: 100, z: 4 }, { x: 0, z: 4 }]);
    t.follow({ x: 10, z: 3.9 });
    expect(t.left()).toBeGreaterThan(190);
  });
});

describe('names', () => {
  afterEach(() => {
    usePrivateNames(null);
    useRealNames(false);
  });
  const real = pois.flatMap((p) => [p.name, p.brand]).filter((n): n is string => !!n);
  const same = (a: string, b: string): boolean => a.toLowerCase().includes(b.toLowerCase());

  it('by default no real business name comes out of the baked points of interest', () => {
    if (manifest.tiles.length >= 4) expect(pois.length).toBeGreaterThan(50);
    const all = pois.map((p) => businessName(p)); // even when the whole entry is handed in
    for (const shown of all) for (const name of real) expect(same(shown, name), `"${shown}" shows "${name}"`).toBe(false);
  });
  it('nor out of what the maps draw', () => {
    const d = fromTiles(tiles, manifest.bounds);
    expect(d.streets.length).toBeGreaterThan(100);
    // public sights are both a place and a point of interest; everything else must stay unnamed
    const sights = ['Schloss Benrath', 'Schlosspark Benrath', 'Orangerie', 'Östliches Torhaus', 'Rosengarten', 'Schlosskapelle', 'Schlosshof Benrath'];
    const business = real.filter((n) => !sights.includes(n));
    const stops = new Set(tiles.flatMap((t) => t.points ?? []).filter((p) => p.kind.endsWith('_stop')).map((p) => `Haltestelle ${p.name ?? ''}`.trim()));
    const shown = [...d.places.map((p) => p.name), ...d.marks.filter((m) => !(m.kind === 'stop' && stops.has(m.label))).map((m) => m.label)];
    for (const s of shown) for (const n of business) expect(same(s, n), `"${s}" shows "${n}"`).toBe(false);
  });
  it('tunnels for cars are kept apart from the streets, those for walkers are left out', () => {
    const road = (id: string, cls: string, tunnel?: true): object => ({ id, class: cls, width: 8, line: [0, 0, 50, 0], ...(tunnel && { tunnel }) });
    const d = fromTiles([{ roads: [road('a', 'primary'), road('b', 'primary', true), road('c', 'footway', true)], water: [], buildings: [] }] as unknown as Parameters<typeof fromTiles>[0], { x0: 0, x1: 100, z0: 0, z1: 100 });
    expect([d.streets.length, d.tunnels.length]).toEqual([1, 1]);
  });
  it('with real names on the name from the map; a practice, a parlour and a school show their kind only', () => {
    useRealNames(true);
    expect(businessName({ id: 'n1', type: 'bakery', name: 'Backstube Test' })).toBe('Backstube Test');
    expect(businessName({ id: 'n1', type: 'bakery', name: 'Backstube Test', invented: 'Brotkorb' })).toBe('Backstube Test');
    expect(businessName({ id: 'n1', type: 'bakery', name: 'Backstube Test', invented: 'Brotkorb', keep: true })).toBe('Brotkorb');
    for (const type of ['doctors', 'ice_cream', 'school', 'kindergarten']) expect(businessName({ type, name: 'Echter Name' })).not.toContain('Echter');
    const kept = pois.filter((p) => ['doctors', 'ice_cream', 'school', 'kindergarten'].includes(p.type) && p.name);
    const d = fromTiles(tiles, manifest.bounds);
    const shown = [...d.places.map((p) => p.name), ...d.marks.map((m) => m.label)];
    for (const p of kept) for (const s of shown) expect(same(s, p.name!), `"${s}" shows "${p.name}"`).toBe(false);
    for (const s of shown) expect(/gymnasium|grundschule/i.test(s), s).toBe(false);
    if (manifest.tiles.length >= 4) expect(d.marks.filter((m) => pois.some((p) => p.name && p.name === m.label)).length).toBeGreaterThan(20);
    expect(vehicleName('gt', 'Erfunden', 'Echt 1')).toBe('Echt 1');
    useRealNames(false);
    expect(vehicleName('gt', 'Erfunden', 'Echt 1')).toBe('Erfunden');
    expect(businessName({ id: 'n1', type: 'bakery', name: 'Backstube Test' })).toBe('Bäckerei');
  });
  it('kind in German, or the name the game invents; the private list goes first', () => {
    expect(businessName({ type: 'bakery' })).toBe('Bäckerei');
    expect(businessName({ type: 'something_new' })).toBe('Geschäft');
    expect(businessName({ id: 'b', type: 'kiosk', invented: 'Büdchen am Park' })).toBe('Büdchen am Park');
    usePrivateNames({ b: 'Bei Test' });
    expect(businessName({ id: 'b', type: 'kiosk', invented: 'Büdchen am Park' })).toBe('Bei Test');
  });
  it('public places keep their names; homes and schools never show, clubs and companies only with real names on', () => {
    useRealNames(true);
    expect(placeName({ kind: 'building', type: 'yes', name: 'Some Company' })).toBe('Some Company');
    expect(placeName({ kind: 'building', type: 'house', name: 'Haus Müller' })).toBeNull();
    expect(placeName({ kind: 'building', type: 'sports_hall', name: 'Sporthalle Test-Gymnasium' })).toBeNull();
    expect(placeName({ kind: 'area', type: 'school_ground', name: 'X' })).toBeNull();
    useRealNames(false);
    expect(placeName({ kind: 'area', type: 'park', name: 'Rosengarten' })).toBe('Rosengarten');
    expect(placeName({ kind: 'building', type: 'train_station', name: 'Düsseldorf-Benrath' })).toBe('Bahnhof Benrath');
    for (const type of ['school_ground', 'sports_ground', 'industrial', 'construction']) expect(placeName({ kind: 'area', type, name: 'X' })).toBeNull();
    expect(placeName({ kind: 'building', type: 'yes', name: 'Some Company' })).toBeNull();
  });
});
