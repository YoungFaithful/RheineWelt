// The drives of a tile, read and planned, for the picture of the ground (tiles/worker.ts) and for the street kit's worker.
import type { AreaShape, Manifest, RailLine, RoadLine, StreetEdges, WaterShape } from '../../core/types';
import { doorsOf } from '../dressing/gardens/doors';
import { insideRing } from '../lines';
import { EvenKerbs, fixedBy } from '../kerb-line';
import { plotLimits, setBack } from '../mend/plot-edge';
import { landOf } from '../street-land';
import { townOf } from '../town';
import { planDrives, slabsOf, type Drive, type DrivesInput, type Slab } from './plan';

type Place = Pick<Manifest['tiles'][number], 'id' | 'x0' | 'z0'>;
/** What is needed of the manifest. */
export type DrivesWorld = Pick<Manifest, 'houses' | 'roads' | 'tileSize'> & {
  /** At least those round the tile (`placesRound`), in the order of the manifest. */
  tiles: readonly Place[];
  /** Kerbs without their jags (kerb-line.ts): only where they are read here. */
  even?: boolean;
  /** Outlines of houses that have a model with a path of its own: none is laid to their doors. */
  ownPaths?: readonly (readonly number[])[];
  /** Pavements end at the plots (switch `streetLand`). */
  land?: boolean;
};

interface MapPart {
  roads: readonly RoadLine[];
  buildings: readonly { ring: number[]; fn?: string }[];
  barriers?: readonly { line: number[]; kind?: string }[];
  rails?: readonly RailLine[];
  water?: readonly WaterShape[];
  areas?: readonly AreaShape[];
  /** Shops, offices, markets: `type` is the value of the map's tag. */
  pois?: readonly { type?: string; x: number; z: number }[];
}
/** What a tile brings into its own plan and those of the tiles round it. */
type Part = Pick<DrivesInput, 'doors' | 'buildings' | 'roads' | 'kerbs'> & { entries?: DrivesInput['entries']; bars: NonNullable<DrivesInput['bars']>; fences: NonNullable<DrivesInput['fences']> };

let parts: Promise<{ parts: { id: number; name: string }[] }> | null = null;

const read = async (url: string): Promise<Response> => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r;
};

/** Every tile is asked for by up to nine plans: it is read once while they are made. */
const known = new Map<string, Promise<Part>>();
const KEPT = 40;

async function readPart(base: string, m: DrivesWorld, t: Place): Promise<Part> {
  const [file, kit, edges, map] = await Promise.all([
    m.houses?.tiles.includes(t.id) ? read(`${base}/${m.houses.path}/${t.id}/instances.bin`).then((r) => r.arrayBuffer()) : null,
    m.houses ? (parts ??= read(`${base}/${m.houses.path}/kit/kit.json`).then((r) => r.json() as Promise<{ parts: { id: number; name: string }[] }>)) : null,
    m.roads?.tiles.includes(t.id) ? read(`${base}/${m.roads.path}/${t.id}/edges.json`).then((r) => r.json() as Promise<StreetEdges>) : null,
    read(`${base}/tiles/${t.id}/data.json`).then((r) => r.json() as Promise<MapPart>),
  ]);
  // in the pedestrian zone the doors open onto paving
  const town = townOf({ roads: map.roads, areas: map.areas ?? [], buildings: map.buildings, pois: map.pois });
  const doors = file && kit ? doorsOf(file, kit.parts) : [];
  // drives and paths go as far as the pavement really reaches
  const own = m.land && edges ? await landOf(t.x0, t.z0) : undefined;
  const kerbs = edges && own?.length ? setBack(edges.kerbs, plotLimits(edges.kerbs, own, map, { x0: t.x0, z0: t.z0, size: m.tileSize })) : edges?.kerbs;
  return {
    doors: doors.filter((d) => d.garage).map((d) => ({ ...d, wide: d.wide || 2.4 })),
    entries: m.even ? doors.filter((d) => !d.garage && !m.ownPaths?.some((r) => insideRing(d.x, d.z, r)) && !town?.(d.x + d.nx, d.z + d.nz)).map((d) => ({ ...d, wide: d.wide || 1.1 })) : [],
    buildings: map.buildings, roads: map.roads, bars: [...(map.rails ?? []), ...(map.water ?? [])],
    fences: (map.barriers ?? []).filter((b) => /hedge|fence|wall/.test(b.kind ?? '')),
    kerbs: !kerbs || !edges ? [] : m.even ? new EvenKerbs(kerbs, edges.parking, map.buildings, { x0: t.x0, z0: t.z0, size: m.tileSize, fixed: fixedBy(map) }).kerbs : kerbs,
  };
}

function partOf(base: string, m: DrivesWorld, t: Place): Promise<Part> {
  const key = `${base}/${t.id}`;
  const made = known.get(key) ?? readPart(base, m, t);
  known.delete(key); // to the end: used last
  known.set(key, made);
  made.catch(() => known.delete(key)); // may be tried again
  if (known.size > KEPT) known.delete(known.keys().next().value!);
  return made;
}

/** The tile and the up to eight round it, in the order of the list. */
export const placesRound = <T extends { x0: number; z0: number }>(tiles: readonly T[], t: { x0: number; z0: number }, size: number): T[] =>
  tiles.filter((o) => Math.abs(o.x0 - t.x0) < size * 1.5 && Math.abs(o.z0 - t.z0) < size * 1.5);

/** Those that reach into the tile, also from doors beyond its border. A neighbour that cannot be read is left out. */
export async function drivesOfTile(base: string, m: DrivesWorld, t: Place): Promise<Drive[]> {
  if (!m.roads?.tiles.includes(t.id)) return [];
  const round = await Promise.all(placesRound(m.tiles, t, m.tileSize).map(async (o) => ({ id: o.id, part: await partOf(base, m, o).catch((e: unknown) => {
    if (o.id === t.id) throw e;
    return null;
  }) })));
  return drivesFrom(round.flatMap(({ id, part }) => (part ? [{ own: id === t.id, part }] : [])), { x0: t.x0, z0: t.z0, size: m.tileSize });
}

/** The plan from the parts of a tile and those round it. */
export function drivesFrom(round: readonly { own: boolean; part: Part }[], at: { x0: number; z0: number; size: number }): Drive[] {
  const all = <K extends keyof Part>(k: K): Part[K] => round.flatMap((r) => r.part[k] as unknown[]) as unknown as Part[K];
  const mine = round.findIndex((r) => r.own);
  const from = round.slice(0, mine).reduce((n, r) => n + r.part.kerbs.length, 0);
  return planDrives({ doors: all('doors'), entries: round.flatMap((r) => r.part.entries ?? []), buildings: all('buildings'), roads: all('roads'), bars: all('bars'), fences: all('fences'), kerbs: all('kerbs'), own: [from, from + round[mine]!.part.kerbs.length], ...at });
}

/** The paving of a tile's drives, metres from its corner. */
export const slabsIn = (drives: readonly Drive[], x0: number, z0: number): Slab[] => drives.flatMap(slabsOf).map((s) => ({ ...s, x: s.x - x0, z: s.z - z0 }));
