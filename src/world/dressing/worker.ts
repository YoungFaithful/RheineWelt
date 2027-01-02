// Decides away from the main thread what stands where in the streets, one tile at a time (loading by
// distance; the rules are in tile-plan.ts). It reads a tile's files when the tile or a neighbour is
// asked for, never the whole world.
import { limitFetch } from '../../core/fetch-limit';
import { useBundles } from '../bundles';
import { turn } from '../give-up';
import { EvenKerbs, fixedBy } from '../kerb-line';
import { mended } from '../mend';
import { landOf } from '../street-land';
import { townOf } from '../town';
import type { InventedFurniture, Manifest, StreetEdges, TileData } from '../../core/types';
import { outOfWater } from '../barriers/over-water';
import { handOver, inUse, type BarrierFile } from '../barriers/plan';
import { widthOf } from '../barriers/runs';
import type { Ring } from '../barriers/own-railing';
import { parseShrubs, parseTrees } from '../layers';
import { openPlan, planFile } from '../tiles/baked';
import { fetchOk, surfaceFiles } from './plan';
import { groundPlan } from '../ground-picture';
import type { Reasons } from '../ground-reason';
import { doorsOf } from './gardens/doors';
import { pointToSegment } from './geometry';
import type { Still } from '../levels';
import { stripsOf, type Drive, type Slab } from '../drives/plan';
import { drivesOfTile, slabsIn } from '../drives/tile';
import type { SiteTile } from './site';
import { TilePlanner, hasTunnel, neighbourhood, type Books, type Crossings, type TileFiles, type TilePart } from './tile-plan';

limitFetch();

export type PlanRequest =
  /**
   * Which world; reading begins with the ground round the tiles in `first`. `whole`: only fences that
   * close something off (switch `realFences`). `railings`: in whole runs (switch `oneRailing`). `dry`: none in water (switch `bridgeWater`). `gardens`: with doors and ground classes, for gardens and
   * tree pits. `level`: streets are laid even, but for `still`. `drives`: of garages. `tidy`: ground classes put in order (ground-plan.ts). `land`: street land is known (street-land.ts). `even`: kerbs lose the jags of the map (kerb-line.ts). `alike`: one look for the fence of a house (switch `straightFences`). `rings`: railings of landmark models (barriers/own-railing.ts). `crossings`: paved up to the kerb where people cross (mend/crossings.ts). `known`: known pavements as they are (mend/known-paving.ts).
   */
  | { base: string; manifest: Manifest; first: string[]; fences: boolean; whole?: boolean; railings?: boolean; dry?: boolean; gardens?: boolean; level?: boolean; still?: Still; drives?: boolean; tidy?: boolean; land?: boolean; even?: boolean; alike?: boolean; rings?: Ring[]; crossings?: boolean; known?: boolean }
  /** What everything is chosen from. */
  | { books: Books }
  | { plan: string }
  /** Nobody waits for this plan any more; it is answered all the same, soon and with an error. */
  | { leave: string };
export type PlanAnswer = { id: string; part: TilePart; ms: number } | { id: string; error: string };

/** Tiles read at the same time: their files are large. */
const AT_ONCE = 4;
let reading = 0;
const queue: (() => void)[] = [];

const spot = ({ x, z }: { x: number; z: number }): { x: number; z: number } => ({ x, z });

/** What the map has in a tile; with `fences` their module takes its share of it first. */
async function layer(base: string, m: Manifest, t: Manifest['tiles'][number], fences: boolean, whole: boolean, railings: boolean, dry: boolean, alike: boolean, rings: Ring[]): Promise<SiteTile> {
  const own = (name: string): Promise<Response> | null => (name in t.files ? fetchOk(`${base}/tiles/${t.id}/${name}`) : null);
  const [data, furniture, trees, shrubs, barriers] = await Promise.all([
    own('data.json')?.then((r) => r.json() as Promise<TileData>),
    own('furniture.json')?.then((r) => r.json() as Promise<InventedFurniture>),
    own('trees.bin')?.then((r) => r.arrayBuffer()),
    own('shrubs.bin')?.then((r) => r.arrayBuffer()),
    // a tile whose fences are missing goes without them, here as in the picture
    fences && m.barriers?.tiles.includes(t.id) ? fetchOk(`${base}/${m.barriers.path}/${t.id}.json`).then(async (r) => inUse(t.id, (await r.json()) as BarrierFile, whole, railings, alike, rings)).catch(() => null) : null,
  ]);
  const made: SiteTile = {
    id: t.id,
    points: (data?.points ?? []).filter((p) => !p.modelled),
    invented: furniture?.points ?? [],
    barriers: data?.barriers ?? [],
    roads: data?.roads ?? [],
    buildings: data?.buildings ?? [],
    areas: data?.areas ?? [],
    pois: data?.pois,
    water: data?.water ?? [],
    rails: data?.rails ?? [],
    mapped: { points: data?.points ?? [], barriers: data?.barriers ?? [] },
    trees: trees ? parseTrees(trees, t.x0, t.z0).map(spot) : [],
    shrubs: shrubs ? parseShrubs(shrubs, t.x0, t.z0).map(spot) : [],
  };
  return barriers ? { ...handOver(made, barriers), runs: (dry ? outOfWater(barriers, made.roads, made.water ?? []) : barriers).runs, gates: barriers.pieces.filter((p) => p.t.startsWith('gate')).map(widthOf) } : made; // weeds grow at their feet
}

/** The ground classes of a tile, a number per metre. */
async function classes(url: string, tidy: boolean, drives: Promise<readonly Slab[]>, why: Promise<Reasons> | null): Promise<Uint8Array | undefined> {
  if (typeof OffscreenCanvas === 'undefined') return undefined;
  const bitmap = await createImageBitmap(await (await fetchOk(url)).blob(), { colorSpaceConversion: 'none' });
  const N = 500;
  const [slabs, reasons] = await Promise.all([drives, why]);
  const whole = tidy || slabs.length > 0;
  const M = whole ? bitmap.width : N;
  const g = new OffscreenCanvas(M, M).getContext('2d', { willReadFrequently: true })!;
  g.imageSmoothingEnabled = false; // the grey value is the class
  g.drawImage(bitmap, 0, 0, M, M);
  bitmap.close();
  const { data } = g.getImageData(0, 0, M, M);
  const all = new Uint8Array(M * M);
  for (let i = 0; i < all.length; i++) all[i] = data[i * 4]!;
  if (!whole) return all;
  const { classes: made } = groundPlan(all, M, N / M, slabs, tidy, reasons);
  const at = (i: number): number => Math.floor(((i + 0.5) * M) / N);
  const coarse = new Uint8Array(N * N);
  for (let j = 0, k = 0; j < N; j++) for (let i = 0; i < N; i++, k++) coarse[k] = made[at(j) * M + at(i)]!;
  return coarse;
}
let parts: Promise<{ parts: { id: number; name: string }[] }> | null = null;

/** The plans that are asked for, and the tiles whose ground each of them needs. */
const plans: { id: string; round: ReadonlySet<string>; stop: AbortController }[] = [];
/** The ground of the start is read before any plan is asked for. */
let begun: ReadonlySet<string> = new Set();
/** Ends the reading of a tile's ground when all plans that need it have been given up. */
async function stillNeeded(id: string): Promise<void> {
  await turn(never);
  if (!begun.has(id) && !plans.some((p) => !p.stop.signal.aborted && p.round.has(id))) throw new Error('given up');
}
const never = new AbortController().signal;

async function read(base: string, m: Manifest, t: Manifest['tiles'][number], fences: boolean, whole: boolean, railings: boolean, dry: boolean, gardens: boolean, level: Still | null, drives: boolean, tidy: boolean, straight: boolean, alike: boolean, rings: Ring[], laid: boolean, known: boolean, land: boolean): Promise<TileFiles> {
  if (reading >= AT_ONCE) await new Promise<void>((r) => queue.push(r));
  else reading++;
  try {
    await stillNeeded(t.id);
    const bytes = (url: string): Promise<ArrayBuffer> => fetchOk(url).then((r) => r.arrayBuffer());
    const dir = m.roads?.tiles.includes(t.id) ? `${base}/${m.roads.path}/${t.id}` : null;
    const [mapped, edged] = [layer(base, m, t, fences, whole, railings, dry, alike, rings), dir ? fetchOk(`${dir}/edges.json`).then((r) => r.json() as Promise<StreetEdges>) : null];
    const line = straight && edged ? Promise.all([edged, mapped]).then(([e, map]) => new EvenKerbs(e.kerbs, e.parking, map.buildings, { x0: t.x0, z0: t.z0, size: m.tileSize, fixed: fixedBy(map) })) : null;
    // the join tool has planned the drives already, and with them it leaves out reading the eight tiles round this one
    const plan = m.baked && tidy && drives && land && straight && !laid && !known ? planFile(m.baked, t.id) : undefined;
    const live = (): Promise<Drive[]> => drivesOfTile(base, { ...m, even: straight, land }, t).catch(() => []);
    const baked = plan ? fetchOk(`${base}/${m.baked!.path}/${plan}`).then(openPlan).catch((e: unknown) => (console.warn(`world: baked drives of ${t.id} not used: ${e instanceof Error ? e.message : String(e)}`), null)) : null;
    const garages = !drives ? Promise.resolve([]) : baked ? baked.then((p) => p?.drives ?? live()) : live();
    const file = dir ? bytes(`${dir}/roads.glb`) : null;
    // the same pavements as in the picture (tiles/worker.ts)
    const streets = tidy && file && edged ? Promise.all([file, edged, mapped, land ? landOf(t.x0, t.z0) : undefined]).then((all) => stillNeeded(t.id).then(() => all)).then(([f, e, map, own]) => mended({ file: f, hide: new Uint8Array((m.tileSize / 2) ** 2 / 4) }, e.kerbs, map.buildings, { x0: t.x0, z0: t.z0, size: m.tileSize }, { roads: map.roads, areas: map.areas ?? [], buildings: map.buildings, pois: map.pois }, own, laid, known).file) : file;
    // the same reasons for laid ground as in the picture (tiles/worker.ts)
    const why = tidy && gardens ? Promise.all([mapped, streets, land ? landOf(t.x0, t.z0) : undefined]).then(([map, made, own]): Reasons => ({ x0: t.x0, z0: t.z0, land: own, streets: made, areas: map.areas ?? [], buildings: map.buildings, roads: map.roads, pois: map.pois })) : null;
    for (const p of [streets, why]) p?.catch(() => undefined); // told where they are awaited, which may be later
    // a tile whose houses or classes are missing has gardens without them
    const yards = gardens
      ? Promise.all([
          m.houses?.tiles.includes(t.id) ? Promise.all([bytes(`${base}/${m.houses.path}/${t.id}/instances.bin`), (parts ??= fetchOk(`${base}/${m.houses.path}/kit/kit.json`).then((r) => r.json()))]).then(([b, k]) => doorsOf(b, k.parts)).catch(() => []) : [],
          'surface.png' in t.files ? classes(`${base}/tiles/${t.id}/surface.png`, tidy, garages.then((d) => slabsIn(d, t.x0, t.z0)), why).catch(() => undefined) : undefined,
        ])
      : null;
    const [map, heights, solid, edges, even, ...surfaces] = await Promise.all([
      mapped,
      bytes(`${base}/tiles/${t.id}/height.bin`),
      dir ? bytes(`${dir}/collision.bin`) : null,
      edged,
      line,
      ...surfaceFiles(base, m, t.id).map((url) => (streets && url === `${dir}/roads.glb` ? streets : bytes(url))),
    ]);
    const [doors, ground] = (await yards) ?? [];
    if (doors) map.doors = doors;
    if (ground) map.classes = ground;
    const ways = await garages;
    if (ways.length) {
      const strips = ways.flatMap(stripsOf);
      const free = (tree: boolean) => (p: { x: number; z: number }): boolean => !strips.some((s) => !(tree && s.walk) && pointToSegment(p.x, p.z, s.ax, s.az, s.bx, s.bz) < s.r + 0.1);
      map.trees = map.trees.filter(free(true));
      map.shrubs = map.shrubs.filter(free(false));
    }
    // what looked green between the shop fronts is paved
    const town = tidy ? townOf({ roads: map.roads, areas: map.areas ?? [], buildings: map.buildings, pois: map.pois }) : null;
    if (town) map.shrubs = map.shrubs.filter((p) => !town(p.x, p.z));
    const lids = hasTunnel(map) && 'buildings_col.bin' in t.files ? await bytes(`${base}/tiles/${t.id}/buildings_col.bin`) : null;
    return { layer: map, heights, solid, edges: edges && even ? { ...edges, kerbs: even.kerbs } : edges, even: even ?? undefined, streets: surfaces, level, drives: ways, lids };
  } finally {
    const next = queue.shift();
    if (next) next();
    else reading--;
  }
}

let planner: TilePlanner | null = null;
let tiles!: Manifest;
let books!: (b: Books) => void;
let last: Promise<void> = Promise.resolve();
const answer = (a: PlanAnswer): void => (self as unknown as { postMessage(m: PlanAnswer): void }).postMessage(a);

self.onmessage = (e: MessageEvent<PlanRequest>) => {
  const q = e.data;
  if ('base' in q) {
    const { base, manifest: m, fences, whole = false, railings = false, dry = false, gardens = false, level = false, still = { tiles: [], round: [] }, drives = false, tidy = false, land = false, even = false, alike = false, rings = [], crossings: laid = false, known = false } = q;
    useBundles(base, m.bundles);
    const crossings = m.bridges ? fetchOk(`${base}/${m.bridges.path}/crossings.json`).then((r) => r.json() as Promise<Crossings>) : Promise.resolve(null);
    crossings.catch(() => undefined); // told with the first plan
    planner = new TilePlanner(m, (t) => read(base, m, t, fences, whole, railings, dry, gardens, level ? still : null, drives, tidy, even, alike, rings, laid, known, land), crossings, new Promise((r) => (books = r)));
    begun = new Set(m.tiles.filter((t) => q.first.includes(t.id)).flatMap((t) => neighbourhood(m.tiles, t, m.tileSize).map((o) => o.id)));
    tiles = m;
    for (const t of m.tiles) if (q.first.includes(t.id)) for (const o of neighbourhood(m.tiles, t, m.tileSize)) planner.ground(o).catch(() => undefined);
  } else if ('books' in q) books(q.books);
  else if ('leave' in q) plans.find((p) => p.id === q.leave && !p.stop.signal.aborted)?.stop.abort(new Error('given up'));
  else {
    const id = q.plan;
    const own = tiles.tiles.find((t) => t.id === id)!;
    const mine = { id, round: new Set(neighbourhood(tiles.tiles, own, tiles.tileSize).map((o) => o.id)), stop: new AbortController() };
    plans.push(mine);
    void planner!.look(id); // the files come while the tile before is still being planned
    last = last.then(async () => {
      try {
        answer({ id, ...(await planner!.plan(id, mine.stop.signal)) });
      } catch (err) {
        answer({ id, error: String(err) });
      } finally {
        plans.splice(plans.indexOf(mine), 1);
      }
    });
  }
};
