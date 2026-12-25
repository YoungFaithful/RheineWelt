// Decides away from the main thread what stands where in the streets, one tile at a time (loading by
// distance; the rules are in tile-plan.ts). It reads a tile's files when the tile or a neighbour is
// asked for, never the whole world.
import type { InventedFurniture, Manifest, StreetEdges, TileData } from '../../core/types';
import { handOver, type BarrierFile } from '../barriers/plan';
import { parseShrubs, parseTrees } from '../layers';
import { fetchOk, surfaceFiles } from './plan';
import type { SiteTile } from './site';
import { TilePlanner, neighbourhood, type Books, type Crossings, type TileFiles, type TilePart } from './tile-plan';

export type PlanRequest =
  /** Which world; reading begins with the ground round the tiles in `first`. */
  | { base: string; manifest: Manifest; first: string[]; fences: boolean }
  /** What everything is chosen from. */
  | { books: Books }
  | { plan: string };
export type PlanAnswer = { id: string; part: TilePart; ms: number } | { id: string; error: string };

/** Tiles read at the same time: their files are large. */
const AT_ONCE = 4;
let reading = 0;
const queue: (() => void)[] = [];

const spot = ({ x, z }: { x: number; z: number }): { x: number; z: number } => ({ x, z });

/** What the map has in a tile; with `fences` their module takes its share of it first. */
async function layer(base: string, m: Manifest, t: Manifest['tiles'][number], fences: boolean): Promise<SiteTile> {
  const own = (name: string): Promise<Response> | null => (name in t.files ? fetchOk(`${base}/tiles/${t.id}/${name}`) : null);
  const [data, furniture, trees, shrubs, barriers] = await Promise.all([
    own('data.json')?.then((r) => r.json() as Promise<TileData>),
    own('furniture.json')?.then((r) => r.json() as Promise<InventedFurniture>),
    own('trees.bin')?.then((r) => r.arrayBuffer()),
    own('shrubs.bin')?.then((r) => r.arrayBuffer()),
    // a tile whose fences are missing goes without them, here as in the picture
    fences && m.barriers?.tiles.includes(t.id) ? fetchOk(`${base}/${m.barriers.path}/${t.id}.json`).then((r) => r.json() as Promise<BarrierFile>).catch(() => null) : null,
  ]);
  const made: SiteTile = {
    id: t.id,
    points: (data?.points ?? []).filter((p) => !p.modelled),
    invented: furniture?.points ?? [],
    barriers: data?.barriers ?? [],
    roads: data?.roads ?? [],
    buildings: data?.buildings ?? [],
    areas: data?.areas ?? [],
    water: data?.water ?? [],
    rails: data?.rails ?? [],
    mapped: { points: data?.points ?? [], barriers: data?.barriers ?? [] },
    trees: trees ? parseTrees(trees, t.x0, t.z0).map(spot) : [],
    shrubs: shrubs ? parseShrubs(shrubs, t.x0, t.z0).map(spot) : [],
  };
  return barriers ? { ...handOver(made, barriers), runs: barriers.runs } : made;
}

async function read(base: string, m: Manifest, t: Manifest['tiles'][number], fences: boolean): Promise<TileFiles> {
  if (reading >= AT_ONCE) await new Promise<void>((r) => queue.push(r));
  else reading++;
  try {
    const bytes = (url: string): Promise<ArrayBuffer> => fetchOk(url).then((r) => r.arrayBuffer());
    const dir = m.roads?.tiles.includes(t.id) ? `${base}/${m.roads.path}/${t.id}` : null;
    const [map, heights, solid, edges, ...streets] = await Promise.all([
      layer(base, m, t, fences),
      bytes(`${base}/tiles/${t.id}/height.bin`),
      dir ? bytes(`${dir}/collision.bin`) : null,
      dir ? fetchOk(`${dir}/edges.json`).then((r) => r.json() as Promise<StreetEdges>) : null,
      ...surfaceFiles(base, m, t.id).map(bytes),
    ]);
    return { layer: map, heights, solid, edges, streets };
  } finally {
    const next = queue.shift();
    if (next) next();
    else reading--;
  }
}

let planner: TilePlanner | null = null;
let books!: (b: Books) => void;
let last: Promise<void> = Promise.resolve();
const answer = (a: PlanAnswer): void => (self as unknown as { postMessage(m: PlanAnswer): void }).postMessage(a);

self.onmessage = (e: MessageEvent<PlanRequest>) => {
  const q = e.data;
  if ('base' in q) {
    const { base, manifest: m, fences } = q;
    const crossings = m.bridges ? fetchOk(`${base}/${m.bridges.path}/crossings.json`).then((r) => r.json() as Promise<Crossings>) : Promise.resolve(null);
    crossings.catch(() => undefined); // told with the first plan
    planner = new TilePlanner(m, (t) => read(base, m, t, fences), crossings, new Promise((r) => (books = r)));
    for (const t of m.tiles) if (q.first.includes(t.id)) for (const o of neighbourhood(m.tiles, t, m.tileSize)) planner.ground(o).catch(() => undefined);
  } else if ('books' in q) books(q.books);
  else {
    const id = q.plan;
    void planner!.look(id); // the files come while the tile before is still being planned
    last = last.then(async () => {
      try {
        answer({ id, ...(await planner!.plan(id)) });
      } catch (err) {
        answer({ id, error: String(err) });
      }
    });
  }
};
