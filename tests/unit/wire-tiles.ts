// The planner of the street kit over real tiles, read from the full world as the game's worker reads them: for the tests of the overhead lines.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { InventedFurniture, Manifest, StreetEdges, TileData } from '../../src/core/types';
import type { CarCatalogue, StreetCatalogue } from '../../src/world/dressing/catalogue';
import type { SiteTile } from '../../src/world/dressing/site';
import { SurfaceMap } from '../../src/world/dressing/surface-map';
import { TilePlanner, hasTunnel, type Crossings, type TileFiles } from '../../src/world/dressing/tile-plan';
import { parseShrubs, parseTrees } from '../../src/world/layers';
import { withRailMasts } from '../../src/world/rail-wires/mast-model';
import { Beams, beamsIn } from '../../src/world/tram-wires/beams';
import { withTramMasts } from '../../src/world/tram-wires/mast-model';

export const dir = join(import.meta.dirname, '../../public/world-full');
export const full = existsSync(join(dir, 'manifest.json'));

export function wireTiles(wires: { tramWires?: boolean; railWires?: boolean }) {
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
  }, Promise.resolve(crossings), Promise.resolve({ keepFree: [], kit: withRailMasts(withTramMasts(book<StreetCatalogue>('street/street.json'), true), true), cars: book<CarCatalogue>('vehicles/parked.json'), signs: null, on: { plots: true, wear: true, parked: true, tracks: true, ...wires } }));
  /** All lying surfaces of the drawn bridges of the tiles read so far: every kind, whatever the plan takes for a bridge. */
  const bridges = (): Beams => new Beams([...layers.keys()].map((id) => `bridges/${id}/bridges.glb`).filter((p) => existsSync(join(dir, p))).map((p) => beamsIn([file(p)], /./)));
  return { m, layers, crossings, surfaces, planner, bridges };
}
