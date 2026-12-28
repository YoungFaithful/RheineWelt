// What a tile's pavements, garage drives and laid ground become: read from its finished files (src/world/finished/) where they
// are there, else worked out from the baked ones. For the picture worker, and for the tool that makes the finished files.
import type { Manifest, StreetEdges, TileData } from '../../core/types';
import type { Drive } from '../drives/plan';
import { drivesOfTile, placesRound, slabsIn, type DrivesWorld } from '../drives/tile';
import { read } from '../files';
import { readGround, readStreets, type FinishedFiles } from '../finished';
import { groundPlan } from '../ground-picture';
import type { Reasons } from '../ground-reason';
import { mended, type StreetFiles } from '../mend';
import { CLASS_N } from '../vegetation/ground-info';

type Entry = Pick<Manifest['tiles'][number], 'id' | 'x0' | 'z0'>;

export interface PlanQuestion {
  /** Folder of the tile. */
  url: string;
  /** Outlines of laid ground put straight (src/world/ground-plan.ts); `surface` then carries their distance and the direction of the stones too. */
  tidy?: boolean;
  /** With `tidy`: corner and streets of the tile, by which laid ground has to give its reason (src/world/ground-reason.ts). */
  reasons?: { x0: number; z0: number; streets: string | null };
  /** Drives of garages are laid into the ground (switch `garageDrives`). */
  drives?: { base: string; world: DrivesWorld; tile: Entry };
  /** All of this worked out before (switch `finishedGround`). */
  finished?: FinishedFiles;
}

export interface Plan {
  ground: ReturnType<typeof groundPlan>;
  drives: Drive[];
  /** The streets with their pavements mended; read when somebody asks. */
  streets: () => Promise<StreetFiles | null>;
}

const TILE = 500;

/** What is asked about a tile. `base`: whole address of the world. */
export function questionOf(base: string, m: Pick<Manifest, 'houses' | 'roads' | 'tileSize' | 'tiles'>, { id, x0, z0 }: Entry, on: { tidy: boolean; drives: boolean; even: boolean }): Pick<PlanQuestion, 'reasons' | 'drives'> {
  const { houses, roads, tileSize, tiles } = m;
  const out: Pick<PlanQuestion, 'reasons' | 'drives'> = {};
  if (on.tidy) out.reasons = { x0, z0, streets: roads?.tiles.includes(id) ? `${base}/${roads.path}/${id}/roads.glb` : null };
  if (on.drives && houses && roads) {
    // only what is asked of the lists of tiles: they are long, and every message copies them
    const round = placesRound(tiles, { x0, z0 }, tileSize).map((t) => ({ id: t.id, x0: t.x0, z0: t.z0 }));
    const only = <T extends { tiles: string[] }>(l: T): T => ({ ...l, tiles: l.tiles.filter((t) => round.some((o) => o.id === t)) });
    out.drives = { base, world: { houses: only(houses), roads: only(roads), tileSize, tiles: round, even: on.even }, tile: { id, x0, z0 } };
  }
  return out;
}

const glb = (url: string): Promise<ArrayBuffer> => read(url).then((r) => r.arrayBuffer());
const dataOf = (q: PlanQuestion): Promise<TileData> => read(`${q.url}/data.json`).then((r) => r.json() as Promise<TileData>);

async function streetsOf({ x0, z0, streets }: NonNullable<PlanQuestion['reasons']>, data: Promise<TileData>): Promise<StreetFiles | null> {
  if (!streets) return null;
  const beside = (name: string): Promise<Response> => read(streets.replace(/[^/]*$/, name));
  const [d, file, edges, hide] = await Promise.all([data, glb(streets), beside('edges.json').then((r) => r.json() as Promise<StreetEdges>), beside('terrain_hide.bin').then((r) => r.arrayBuffer())]);
  return mended({ file, hide: new Uint8Array(hide) }, edges.kerbs, d.buildings ?? [], { x0, z0, size: TILE }, { roads: d.roads ?? [], areas: d.areas ?? [], buildings: d.buildings ?? [], pois: d.pois });
}

async function reasonsOf({ x0, z0 }: NonNullable<PlanQuestion['reasons']>, data: Promise<TileData>, streets: Promise<StreetFiles | null>): Promise<Reasons> {
  const [d, made] = await Promise.all([data, streets]);
  return { x0, z0, streets: made?.file ?? null, areas: d.areas ?? [], buildings: d.buildings ?? [], roads: d.roads ?? [], pois: d.pois };
}

/** `classesOf`: reads a `surface.png`. */
export async function planTile(q: PlanQuestion, classesOf: (url: string) => Promise<Uint8Array>): Promise<Plan> {
  const there = q.finished && (await readGround(q.finished.ground));
  if (there) {
    const [baked, file] = [q.reasons?.streets, q.finished!.streets];
    let streets: Promise<StreetFiles | null> | null = null;
    const get = async (): Promise<StreetFiles | null> => {
      if (!baked) return null;
      return (file && (await readStreets(file, await glb(baked)))) || streetsOf(q.reasons!, dataOf(q));
    };
    return { ...there, streets: () => (streets ??= get().catch(() => null)) };
  }
  const data = q.reasons ? dataOf(q) : null;
  const mend = q.reasons ? streetsOf(q.reasons, data!) : Promise.resolve(null);
  mend.catch(() => undefined); // told with the reasons
  const [classes, reasons, drives, streets] = await Promise.all([
    classesOf(`${q.url}/surface.png`),
    q.reasons ? reasonsOf(q.reasons, data!, mend).catch((e: unknown) => (console.warn(`world: laid ground of ${q.url} not judged`, e), null)) : null,
    q.drives ? drivesOfTile(q.drives.base, q.drives.world, q.drives.tile).catch((e: unknown) => (console.warn(`world: no garage drives in ${q.url}`, e), [])) : [],
    mend.catch(() => null),
  ]);
  const slabs = q.drives ? slabsIn(drives, q.drives.tile.x0, q.drives.tile.z0) : [];
  return { ground: groundPlan(classes, CLASS_N, TILE / CLASS_N, slabs, !!q.tidy, reasons), drives, streets: async () => streets };
}
