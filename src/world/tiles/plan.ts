// The ground plan of a tile: its class picture put in order, the drives of its garages and its streets with mended pavements.
// It depends on nothing but the map, so the join tool works it out too (tools/plan.mjs) and the game reads the result
// (baked.ts); where there is none, the picture worker makes it here. No canvas: the classes of `surface.png` are handed in.
import type { Manifest, StreetEdges, TileData } from '../../core/types';
import type { Drive } from '../drives/plan';
import { drivesOfTile, placesRound, slabsIn, type DrivesWorld } from '../drives/tile';
import { read } from '../files';
import { turn } from '../give-up';
import { groundPlan } from '../ground-picture';
import type { Reasons } from '../ground-reason';
import type { GroundPaint } from './ground-paint';
import { mended, type StreetFiles } from '../mend';
import { landOf } from '../street-land';

/** Pixels per side of the class picture and metres of a tile. */
const N = 1024;
const TILE = 500;

export interface PlanRequest {
  /** Folder of the tile. */
  url: string;
  /** Outlines of laid ground put straight (src/world/ground-plan.ts). */
  tidy?: boolean;
  /** With `tidy`: corner and streets of the tile, by which laid ground has to give its reason (src/world/ground-reason.ts). */
  reasons?: { x0: number; z0: number; streets: string | null; decks: string | null; crossings?: boolean; known?: boolean; land?: boolean };
  /** The promenade of a canal street is paved in it (switch `canalStreet`): corner of the tile. */
  pave?: { x0: number; z0: number };
  /** Water goes on under the bridges (switch `bridgeWater`): corner of the tile, points of its heights along an edge. */
  wet?: { x0: number; z0: number; samples: number };
  /** The path over a brook whose bridge is filled up is laid in one piece (switch `brookBridges`): as `wet`. */
  fill?: { x0: number; z0: number; samples: number; /** Opened below as well (`brookCrossings`). */ open?: boolean };
  /** Grass goes on over road tunnels (switch `tunnelLawn`), and paving drawn by hand is laid (`laidPatches`): corner of the tile. */
  lawn?: { x0: number; z0: number };
  patch?: { x0: number; z0: number };
  /** Ground of the region laid over the two pictures (ground-paint.ts); baked as a second plan of the tile. */
  paint?: { tile: string; ground: GroundPaint[] };
  /** Drives of garages are laid into the ground (switch `garageDrives`). */
  drives?: { base: string; world: DrivesWorld; tile: Pick<Manifest['tiles'][number], 'id' | 'x0' | 'z0'> };
}

export interface Plan {
  ground: ReturnType<typeof groundPlan>;
  drives: Drive[];
  streets: StreetFiles | null;
  /** Read from the join tool's file (baked.ts), which has no streets: whoever needs them mends them (`streetsOf`). */
  baked?: true;
}

/** What is asked for a tile of the world under `base`; the page and the join tool ask the same. */
export function planRequest(base: string, m: Pick<Manifest, 'houses' | 'roads' | 'bridges' | 'tileSize' | 'tiles'>, { id, x0, z0 }: Pick<Manifest['tiles'][number], 'id' | 'x0' | 'z0'>, on: { tidy: boolean; drives: boolean; even: boolean; ownPaths?: readonly (readonly number[])[]; crossings?: boolean; known?: boolean; land?: boolean }): PlanRequest {
  const { houses, roads, bridges, tileSize } = m;
  const streets = roads?.tiles.includes(id) ? `${base}/${roads.path}/${id}/roads.glb` : null;
  const q: PlanRequest = { url: `${base}/tiles/${id}`, tidy: on.tidy };
  const decks = bridges?.tiles.some((b) => b.id === id && b.model) ? `${base}/${bridges.path}/${id}/bridges.glb` : null;
  if (on.tidy) q.reasons = { x0, z0, streets, decks, land: !!on.land, ...(on.crossings && { crossings: true }), ...(on.known && { known: true }) };
  if (on.drives && houses && roads) {
    // only what is asked of the lists of tiles: they are long, and every message copies them
    const round = placesRound(m.tiles, { x0, z0 }, tileSize).map((t) => ({ id: t.id, x0: t.x0, z0: t.z0 }));
    const only = <T extends { tiles: string[] }>(l: T): T => ({ ...l, tiles: l.tiles.filter((t) => round.some((o) => o.id === t)) });
    q.drives = { base, world: { houses: only(houses), roads: only(roads), tileSize, tiles: round, even: on.even, ownPaths: on.ownPaths, land: !!on.land }, tile: { id, x0, z0 } };
  }
  return q;
}

/** The streets of the tile with their pavements mended, or null where it has none. */
export async function mendedStreets(q: Pick<PlanRequest, 'url' | 'reasons'>, signal?: AbortSignal): Promise<StreetFiles | null> {
  return q.reasons ? streetsOf(q.reasons, read(`${q.url}/data.json`, signal).then((r) => r.json() as Promise<TileData>), signal) : null;
}

async function streetsOf({ x0, z0, streets, crossings, known, land }: NonNullable<PlanRequest['reasons']>, data: Promise<TileData>, signal?: AbortSignal): Promise<StreetFiles | null> {
  if (!streets) return null;
  const beside = (name: string): Promise<Response> => read(streets.replace(/[^/]*$/, name), signal);
  const [d, file, edges, hide, own] = await Promise.all([data, read(streets, signal).then((r) => r.arrayBuffer()), beside('edges.json').then((r) => r.json() as Promise<StreetEdges>), beside('terrain_hide.bin').then((r) => r.arrayBuffer()), land ? landOf(x0, z0) : undefined]);
  await turn(signal);
  return mended({ file, hide: new Uint8Array(hide) }, edges.kerbs, d.buildings ?? [], { x0, z0, size: TILE }, { roads: d.roads ?? [], areas: d.areas ?? [], buildings: d.buildings ?? [], pois: d.pois }, own, crossings, known);
}

async function reasonsOf({ x0, z0, decks, land }: NonNullable<PlanRequest['reasons']>, data: Promise<TileData>, streets: Promise<StreetFiles | null>, laid: readonly GroundPaint[] = [], signal?: AbortSignal): Promise<Reasons> {
  const [d, made, drawn, own] = await Promise.all([data, streets, decks ? read(decks, signal).then((r) => r.arrayBuffer()) : null, land ? landOf(x0, z0) : undefined]);
  const gravel = laid.filter((g) => g.class === 'gravel').flatMap((g) => (g.ring ? [g.ring] : (d.areas ?? []).filter((a) => a.id === g.area).map((a) => a.rings[0]!)));
  return { x0, z0, land: own, decks: drawn, streets: made?.file ?? null, areas: d.areas ?? [], buildings: d.buildings ?? [], roads: d.roads ?? [], pois: d.pois, gravel };
}

/** `classes`: of `surface.png`, N a side. `signal`: ends it between two steps. */
export async function makePlan(q: PlanRequest, classes: () => Promise<Uint8Array>, signal?: AbortSignal): Promise<Plan> {
  const data = q.reasons ? read(`${q.url}/data.json`, signal).then((r) => r.json() as Promise<TileData>) : null;
  data?.catch(() => undefined); // told with the reasons
  const mend = q.reasons ? streetsOf(q.reasons, data!, signal) : Promise.resolve(null);
  mend.catch(() => undefined); // told with the reasons
  const [raw, reasons, drives, streets] = await Promise.all([
    classes(),
    q.reasons ? reasonsOf(q.reasons, data!, mend, q.paint?.ground, signal).catch((e: unknown) => (signal?.aborted || console.warn(`world: laid ground of ${q.url} not judged`, e), null)) : null,
    q.drives ? drivesOfTile(q.drives.base, q.drives.world, q.drives.tile).catch((e: unknown) => (console.warn(`world: no garage drives in ${q.url}`, e), [])) : [],
    mend.catch(() => null),
  ]);
  await turn(signal);
  const slabs = q.drives ? slabsIn(drives, q.drives.tile.x0, q.drives.tile.z0) : [];
  return { ground: groundPlan(raw, N, TILE / N, slabs, !!q.tidy, reasons), drives, streets };
}
