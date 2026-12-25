// Traffic signs on the real tiles (WORLD=/folder for another world): free of lanes, crossings and
// driveways, facing their traffic, one-way streets with both ends signed. Prints the counts.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { InventedFurniture, TileData } from '../../src/core/types';
import { collisionOf, Dressing, planDressing } from '../../src/world/dressing';
import { InstanceLayer } from '../../src/world/dressing/layer';
import { plateItems, postItems, signLook } from '../../src/world/dressing/sign-layer';
import type { CarCatalogue, StreetCatalogue } from '../../src/world/dressing/catalogue';
import { KerbIndex, pointToSegment } from '../../src/world/dressing/geometry';
import { MOST_FACES, MOST_POSTS, withSignModels } from '../../src/world/dressing/place-signs';
import type { SignBook, SignFacts } from '../../src/world/dressing/sign-facts';
import { readDecks } from '../../src/world/dressing/site';
import { Surface, SurfaceMap } from '../../src/world/dressing/surface-map';
import { parseShrubs, parseTrees } from '../../src/world/layers';
import { RoadIndex } from '../../src/world/lines';
import { loadWorld, worldDir } from './helpers';

const pub = join(import.meta.dirname, '../../public/models');
const read = <T>(p: string): T => JSON.parse(readFileSync(p, 'utf8')) as T;
const atlas = read<{ faces: SignBook['faces'] }>(join(pub, 'signs/signs.json'));
const facts = read<SignFacts>(join(pub, 'signs/south/signs.json'));
const code = readFileSync(join(import.meta.dirname, '../../src/world/dressing/place-signs.ts'), 'utf8');

describe('the picture of the signs', () => {
  it('has every number the rules and the map facts use', () => {
    const inCode = [...code.matchAll(/'((?:1\d\d|2\d\d|3\d\d|6\d\d|10\d\d)(?:\.\d|-\d+)?)'/g)].map((m) => m[1]!);
    expect(inCode.length).toBeGreaterThan(20);
    const used = [...inCode, ...facts.nodes.flatMap((n) => n.signs), ...facts.turns.map((t) => t.sign), ...facts.halt.map((h) => h.sign), ...Object.values(facts.signed).flatMap((w) => w.signs)];
    expect([...new Set(used)].filter((n) => !atlas.faces[n])).toEqual([]);
    const words = [...facts.boards.flatMap((b) => [b.cell, ...(b.back ? [b.back] : [])]), ...facts.stops.map((s) => s.cell)];
    expect(words.filter((n) => !facts.cells[n])).toEqual([]);
  });
});

const dir = worldDir();
const world = loadWorld();
const real = !!world.manifest.roads;
describe.runIf(real)('signs in the streets', () => {
  const file = (p: string): ArrayBuffer => {
    const b = readFileSync(join(dir, p));
    return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
  };
  const m = world.manifest;
  const surface = new SurfaceMap(m.bounds);
  if (real) for (const id of m.roads!.tiles) surface.add(file(`${m.roads!.path}/${id}/roads.glb`));
  if (real) for (const t of m.bridges?.tiles ?? []) if (t.model) surface.add(file(`${m.bridges!.path}/${t.id}/bridges.glb`));
  const tiles = (real ? m.tiles : []).map((t) => {
    const d = read<TileData>(join(dir, `tiles/${t.id}/data.json`));
    return { id: t.id, points: (d.points ?? []).filter((p) => !p.modelled), invented: read<InventedFurniture>(join(dir, `tiles/${t.id}/furniture.json`)).points, barriers: d.barriers ?? [], roads: d.roads ?? [], buildings: d.buildings ?? [], areas: d.areas ?? [], trees: parseTrees(file(`tiles/${t.id}/trees.bin`), t.x0, t.z0), shrubs: parseShrubs(file(`tiles/${t.id}/shrubs.bin`), t.x0, t.z0) };
  });
  const roads = tiles.flatMap((t) => t.roads);
  const kit = withSignModels(read<StreetCatalogue>(join(pub, 'street/street.json')));
  const cars = read<CarCatalogue>(join(pub, 'vehicles/parked.json'));
  const decks = real && existsSync(join(dir, 'bridges/crossings.json')) ? readDecks(read(join(dir, 'bridges/crossings.json')), roads) : [];
  const plan = planDressing({ tiles, edges: world.edges, surface, standAt: world.standAt, decks, kit, cars, signs: { faces: atlas.faces, facts, words: '' } }, { plots: true, wear: false, parked: false });
  const posts = plan.objects.filter((o) => o.signs);
  const faces = posts.flatMap((o) => o.signs!.faces.map((f) => ({ o, f })));
  const kerbs = new KerbIndex(world.edges.kerbs);
  const streets = new RoadIndex(roads.filter((r) => /^(trunk|primary|secondary|tertiary|unclassified|residential|living_street)/.test(r.class) && !r.bridge && !r.tunnel));
  const where = (o: { id: string; x: number; z: number }): string => `${o.id} at ${o.x.toFixed(1)},${o.z.toFixed(1)}`;
  /** Direction of the nearest street. */
  const street = (x: number, z: number, reach = 16) => {
    const n = streets.nearest(x, z, reach);
    if (!n) return null;
    let [best, u] = [Infinity, [1, 0] as [number, number]];
    const L = n.road.line;
    for (let i = 0; i + 3 < L.length; i += 2) {
      const [dx, dz] = [L[i + 2]! - L[i]!, L[i + 3]! - L[i + 1]!];
      const l = Math.hypot(dx, dz) || 1;
      const t = Math.max(0, Math.min(1, ((n.x - L[i]!) * dx + (n.z - L[i + 1]!) * dz) / (l * l)));
      const d = Math.hypot(n.x - L[i]! - dx * t, n.z - L[i + 1]! - dz * t);
      if (d < best) [best, u] = [d, [dx / l, dz / l]];
    }
    return { ...n, u };
  };

  // for tools/signs/picture.py
  if (real && process.env.SIGNS_DUMP) writeFileSync(process.env.SIGNS_DUMP, JSON.stringify(posts));

  it('fills every tile without passing the cap, and replaces the simple signs', () => {
    const per = m.tiles.map((t) => posts.filter((o) => o.x >= t.x0 && o.x < t.x0 + m.tileSize && o.z >= t.z0 && o.z < t.z0 + m.tileSize)).map((l) => [l.length, l.reduce((s, o) => s + o.signs!.faces.length, 0)] as const);
    const most = per.reduce((a, b) => (b[0] > a[0] ? b : a));
    console.log(`signs: ${posts.length} posts, ${faces.length} faces in ${m.tiles.length} tiles; most in one tile ${most[0]} posts, ${most[1]} faces; triangles near 24 per face + 40 per post`);
    console.log(JSON.stringify(plan.stats.kit.signs), `placing took ${plan.stats.placeMs.toFixed(0)} ms`);
    expect(Math.max(...per.map((p) => p[0]))).toBeLessThanOrEqual(MOST_POSTS);
    expect(Math.max(...posts.map((o) => o.signs!.faces.length))).toBeLessThanOrEqual(MOST_FACES);
    // stop poles and town signs share their post with nothing but their own plate
    expect(posts.filter((o) => o.signs!.faces.some((f) => /^(224|31[01]:)/.test(f.cell)) && o.signs!.faces.some((f) => !/^(224|31[01]:|stop:)/.test(f.cell))).map((o) => o.id)).toEqual([]);
    expect(plan.stats.kit.signs!.full).toBe(0);
    expect(posts.length).toBeGreaterThan(m.tiles.length * 10);
    expect(plan.objects.filter((o) => /^(stop-sign|sign-(give-way|stop|crossing|zone-30))$/.test(o.model))).toEqual([]);
    expect(new Set(plan.objects.map((o) => o.id)).size).toBe(plan.objects.length);
  });

  it('no post in a lane, a yard, a track, a driveway or on a crossing', () => {
    const faults: string[] = [];
    for (const o of posts) for (const x of o.signs!.posts) {
      const [px, pz] = [o.x + Math.cos(o.rotation) * x, o.z - Math.sin(o.rotation) * x];
      if (surface.touches(px, pz, 0.25, [Surface.lane, Surface.drive, Surface.track])) faults.push(`${where(o)} on the road`);
      const k = kerbs.nearest(px, pz, 4);
      if (k?.p.drop && k.p.drop !== 'corner') faults.push(`${where(o)} in a ${k.p.drop}`);
    }
    expect(faults).toEqual([]);
    const solid = collisionOf(plan, kit, cars).filter((b) => posts.some((o) => o.id === b.id));
    expect(solid.length).toBe(posts.length);
    expect(solid.filter((b) => b.light).length).toBe(posts.filter((o) => o.model === 'sign-mast').length);
  });

  it('faces look at the traffic they speak to, within 20 degrees', () => {
    const faults: string[] = [];
    for (const { o, f } of faces) {
      const r = o.rotation + f.turn;
      const looks = [-Math.sin(r), -Math.cos(r)] as const;
      if (-(looks[0] * f.go[0] + looks[1] * f.go[1]) < Math.cos((20 * Math.PI) / 180)) faults.push(`${f.cell} ${where(o)} turned`);
      // and that traffic really drives along the street beside it
      if (!/^(205|206|301|306|350|274)/.test(f.cell)) continue;
      const s = street(o.x, o.z, 10);
      if (s && Math.abs(s.u[0] * f.go[0] + s.u[1] * f.go[1]) < Math.cos((20 * Math.PI) / 180) && !streets.nearest(o.x + f.go[0] * 6, o.z + f.go[1] * 6, 9)) faults.push(`${f.cell} ${where(o)} beside no street of its direction`);
    }
    expect(faults).toEqual([]);
  });

  it('give way and stop stand on minor arms only', () => {
    const level = (c: string): number => (/^trunk/.test(c) ? 5 : /^primary/.test(c) ? 4 : /^secondary/.test(c) ? 3 : /^tertiary/.test(c) ? 2 : 1);
    const faults: string[] = [];
    for (const { o, f } of faces) {
      if (!/^20[56]$/.test(f.cell) || !o.invented || o.signs!.faces.some((g) => g.cell === '215')) continue;
      // the street it stands at, and the higher one ahead
      const at = roads.filter((r) => level(r.class) >= 1 && /^(trunk|primary|secondary|tertiary|unclassified|residential|living_street)/.test(r.class));
      let own: { d: number; class: string; name?: string } | null = null;
      for (const q of at) for (let i = 0; i + 3 < q.line.length; i += 2) {
        const [ax, az, bx, bz] = [q.line[i]!, q.line[i + 1]!, q.line[i + 2]!, q.line[i + 3]!];
        const l = Math.hypot(bx - ax, bz - az) || 1;
        const d = pointToSegment(o.x, o.z, ax, az, bx, bz);
        // the street that runs its way
        if (Math.abs(((bx - ax) * f.go[0] + (bz - az) * f.go[1]) / l) > 0.9 && d < 14 && (!own || d < own.d)) own = { d, class: q.class, ...(q.name ? { name: q.name } : {}) };
      }
      const ahead = [4, 8, 12, 16, 20].map((d) => streets.nearest(o.x + f.go[0] * d, o.z + f.go[1] * d, 12)?.road.class).filter((c) => c).map((c) => level(c!));
      if (own && Math.max(0, ...ahead) <= level(own.class)) faults.push(`${f.cell} ${where(o)} on ${own.class} ${own.name}`);
    }
    expect(faults).toEqual([]);
  });

  it('a one-way street has 220 at its beginning and 267 at its end', () => {
    const [starts, ends] = ['sign:220', 'sign:267'].map((p) => posts.filter((o) => o.id.startsWith(p)));
    expect(starts!.length).toBeGreaterThan(0);
    for (const o of starts!) expect(o.signs!.faces.map((f) => f.cell).sort()).toEqual(['220-10', '220-20']);
    const names = (l: typeof posts): Set<string> => new Set(l.map((o) => street(o.x, o.z)?.road.name ?? '?'));
    console.log(`one-way: ${starts!.length} beginnings, ${ends!.length} no-entry posts`, [...names(starts!)].slice(0, 12));
    expect(ends!.length).toBeGreaterThanOrEqual(starts!.length);
  });

  it('a sign that is knocked over takes its plates and its post along', () => {
    const o = posts.find((p) => p.model === 'sign-mast' && p.signs!.faces.length > 1)!;
    const small = { objects: [o], cars: [], decals: [] } as unknown as typeof plan;
    const d = new Dressing(small, [], kit, cars, world.standAt);
    // the lists as loadModels() makes them, without pictures and meshes
    const inside = d as unknown as { addKit(m: Map<string, THREE.BufferGeometry>, l: object): void; layer(l: InstanceLayer, i: (p: typeof plan) => Iterable<never>): void; layers: InstanceLayer[]; make: { layer: InstanceLayer; items: (p: typeof plan) => Iterable<never> }[] };
    const look = signLook(new THREE.Texture(), new THREE.Texture(), { value: 0 });
    const book: SignBook = { faces: atlas.faces, facts, words: '' };
    const at = (q: typeof o): THREE.Matrix4 => new THREE.Matrix4().compose(new THREE.Vector3(q.x, q.y, q.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(q.pitch ?? 0, q.rotation, -(q.roll ?? 0), 'YXZ')), new THREE.Vector3(1, 1, 1));
    inside.addKit(new Map(), {});
    for (const l of look.plates) inside.layer(new InstanceLayer(l.name, l.models, { name: 'iRect', size: 4 }), (p) => plateItems(p.objects, book, l.words, at) as Iterable<never>);
    inside.layer(new InstanceLayer('sign posts', look.posts), (p) => postItems(p.objects, at) as Iterable<never>);
    for (const { layer, items } of inside.make) {
      layer.add('', [...items(small)]);
      layer.reveal('');
    }
    const height = (id: string): number => inside.layers.map((l) => l.matrixOf(id)).find((m) => m)!.elements[13]! - o.y;
    expect(height(`${o.id}#sign0`)).toBeGreaterThan(2);
    // flat on its back
    d.moveTo(o.id, { x: o.x, y: o.y, z: o.z }, new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2));
    for (const [i] of o.signs!.faces.entries()) expect(Math.abs(height(`${o.id}#sign${i}`))).toBeLessThan(0.2);
    const camera = new THREE.PerspectiveCamera();
    camera.position.set(o.x, o.y + 1.6, o.z + 5);
    camera.updateMatrixWorld();
    for (const l of inside.layers) l.update(camera);
    expect(inside.layers.find((l) => l.group.name === 'sign posts')!.stats.drawn).toBe(1);
  });
});
