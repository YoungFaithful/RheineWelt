// What stands where in the streets, as plain data: the whole world at once. Pure (no three.js), so the
// same code runs in the game, in its worker (worker.ts) and in the unit tests.
import type { GroundAt, KerbLine, ObjectCollision, ParkingRow } from '../../core/types';
import type { Slab } from '../drives/plan';
import { RoadIndex, insideRing } from '../lines';
import { carShape, kitShape, type CarCatalogue, type Decal, type Placed, type StreetCatalogue } from './catalogue';
import { placeCars, type CarStats } from './place-cars';
import { kerbGone, sweptBy } from '../tracks/gone';
import { placeBicycles, placeKit, shelterOutlines, type KitStats } from './place-kit';
import { chooseCarports, type Carport } from '../carports/choose';
import { carsUnder } from '../carports/place';
import { gardenBodies } from './gardens/kit';
import { graveBodies, placeGraves } from './place-graves';
import { placeWear } from './place-wear';
import { placeWeeds, type Weeds } from './place-weeds';
import { hoopBodies, placePits, type PitPlan } from './pits/place';
import { placeGraffiti, type Faces, type Graffito } from './place-graffiti';
import { causeMarks } from './reasons/marks';
import { placePosters, type Poster } from './posters/place';
import { quarterOf } from './quarter';
import { designGardens, type GardenPart } from './gardens/design';
import type { SignBook } from './sign-facts';
import { STREET, Site, readDecks, type Area, type Deck, type KeepFree, type SiteTile } from './site';
import type { SurfaceMap } from './surface-map';
import { dressingParts, type DressingParts } from './switches';
import { Beams } from '../tram-wires/beams';
import { planRailWires, type RailWires } from '../rail-wires/plan';
import { planTramWires, type TramWires } from '../tram-wires/plan';

export interface DressingStats {
  kit: KitStats;
  cars: CarStats | null;
  bicycles: number;
  decals: number;
  /** Milliseconds for deciding where everything stands. */
  placeMs: number;
  /** With loading by distance: milliseconds for each tile planned so far, in the worker. */
  tileMs?: Readonly<Record<string, number>>;
}

/** Everything placed, before anything is drawn. Pure data; the unit tests check this. */
export interface DressingPlan {
  objects: Placed[];
  cars: Placed[];
  decals: Decal[];
  hedges: { line: number[]; height: number; tile: string; own?: number }[];
  /** Graves in the cemeteries (place-graves.ts, grave-look.ts). */
  graves: Placed[];
  /** Weeds of `own`; null = switched off. */
  weeds: Weeds | null;
  graffiti: Graffito[];
  /** Posters (posters/place.ts). */
  posters: Poster[];
  /** Gardens of the houses of `own`; null = switched off, or the world is planned as a whole. */
  gardens: GardenPart | null;
  /** Pits of street trees and their hoops (pits/place.ts); null = switched off. */
  pits: PitPlan | null;
  /** Carports (../carports/); empty = switched off. */
  carports: Carport[];
  /** Overhead line of the trams (../tram-wires/); null = switched off. Its masts are among the objects. */
  tramWires: TramWires | null;
  /** The same of the railway (../rail-wires/). */
  railWires: RailWires | null;
  /** Outlines of buildings that are drawn as bus shelters instead. */
  shelters: number[][];
  stats: DressingStats;
}

export interface PlanInput {
  tiles: SiteTile[];
  edges: { kerbs: KerbLine[]; parking: ParkingRow[] };
  surface: SurfaceMap;
  standAt: GroundAt;
  keepFree?: KeepFree[];
  /** Paving of drives. */
  slabs?: readonly Slab[];
  decks?: Deck[];
  /** Place only what reaches into this square (tile-plan.ts). */
  area?: Area;
  /** The tile that is asked for: weeds grow in it alone. */
  own?: Area;
  /** Standing faces of bridges, and the landmarks nobody sprays at. */
  faces?: readonly Faces[];
  quiet?: readonly { x: number; z: number }[];
  /** Lying surfaces of the drawn bridges, for the overhead line. */
  beams?: readonly Float32Array[];
  kit: StreetCatalogue;
  cars: CarCatalogue;
  /** Traffic signs (switch `signs`); without them the kit's simple signs stand. */
  signs?: SignBook | null;
}

export function planDressing(input: PlanInput, on: DressingParts = dressingParts()): DressingPlan {
  const t0 = performance.now();
  const shelters = shelterOutlines(input.tiles);
  const site = new Site(input.tiles, input.edges.kerbs, input.surface, input.standAt, input.keepFree, new Set(shelters.values()), input.decks, input.area);
  if ((on.tramWires || on.railWires) && input.beams) site.beams = new Beams(input.beams);
  if (on.tracks) {
    const rails = input.tiles.flatMap((t) => t.rails ?? []);
    site.gone = kerbGone(rails);
    site.swept = sweptBy(rails);
    site.tramBed = sweptBy(rails, 2.8);
  }
  const plan = placeKit(site, input.kit, shelters, { ...on, signs: input.signs ?? null });
  const tramWires = on.tramWires ? planTramWires(site, input.tiles, plan.placed, input.own ?? null) : null;
  // a mast that takes the place of a lamp carries its light
  if (tramWires) plan.placed = [...plan.placed.filter((o) => !tramWires.lamps.includes(o.id)), ...tramWires.masts];
  const railWires = on.railWires ? planRailWires(site, input.tiles, plan.placed, input.own ?? null) : null;
  if (railWires) plan.placed.push(...railWires.masts);
  // on pavements by the one rule, on the carriageway and where cars stand by the other
  if (on.wear && on.fineWeeds) plan.decals.push(...placeWear(site, on.reasons ? [] : input.edges.parking));
  if (on.wear && on.reasons) plan.decals.push(...causeMarks(site, input.edges.parking, input.signs?.facts.stops));
  const cars = on.parked ? placeCars(site, input.edges.parking, input.cars, on.reasons) : null;
  const bicycles = on.parked ? placeBicycles(site, plan, input.kit) : [];
  const objects = [...plan.placed, ...bicycles];
  const quarter = quarterOf(site, input.tiles);
  const gardens = on.gardens && input.own ? designGardens({ site, tiles: input.tiles, own: input.own, doors: input.tiles.flatMap((t) => t.doors ?? []), classAt: classesOf(input.tiles, input.own), intoLaid: laidOf(input.tiles, input.own), onePaving: on.onePaving, streetFronts: on.streetFronts, shopRows: on.shopRows, houseModels: on.houseModels, slabs: input.slabs, groups: on.groups, straight: on.straightFences }) : null;
  const carports = on.carports ? chooseCarports(input.tiles, new Set(shelters.values()), input.own ?? null) : [];
  const own = input.own ?? input.area ?? null;
  const pits = on.pits ? placePits(site, input.tiles, (input.own && classesOf(input.tiles, input.own)) ?? undefined, gardens?.paint ?? null) : null;
  const weeds = on.weeds ? placeWeeds(site, on.reasons ? pavedTrams(input.tiles) : input.tiles, objects, input.kit, quarter, own, input.own ? undefined : Infinity, pits?.pits, on.fineWeeds) : null;
  const graffiti = on.graffiti ? placeGraffiti(site, input.tiles, objects, input.kit, quarter, own, input.faces ?? [], input.quiet ?? [], on.shelters) : [];
  const posters = on.posters ? placePosters(site, input.tiles, objects, input.kit, quarter, own, on.reasons, on.shelters) : [];
  const graves = on.graves === false ? [] : placeGraves(site);
  return {
    objects,
    cars: cars ? [...cars.placed, ...carsUnder(carports, input.cars, input.standAt)] : [],
    decals: plan.decals,
    hedges: plan.hedges,
    graves,
    weeds,
    graffiti,
    posters,
    gardens,
    pits,
    carports,
    tramWires,
    railWires,
    shelters: [...shelters.values()],
    stats: { kit: plan.stats, cars: cars?.stats ?? null, bicycles: bicycles.length, decals: plan.decals.length, placeMs: performance.now() - t0 },
  };
}

/** The bake lays every tram and light rail track in a paved bed: nothing grows tall beside it, whether the map calls it `embedded` or not. */
export const pavedTrams = (tiles: readonly SiteTile[]): SiteTile[] => tiles.map((t) => ({ ...t, rails: (t.rails ?? []).map((r) => (/^(tram|light_rail)$/.test(r.class) ? { ...r, embedded: true as const } : r)) }));

/** The ground class at a point, from the tiles that bring theirs; 0 = not known. */
function classesOf(tiles: readonly SiteTile[], own: Area): ((x: number, z: number) => number) | undefined {
  const size = own.x1 - own.x0;
  const known = new Map(tiles.flatMap((t) => (t.classes ? [[t.id, t.classes] as const] : [])));
  if (!known.size) return undefined;
  const n = Math.sqrt(known.values().next().value!.length);
  let [i0, j0, last] = [NaN, NaN, undefined as Uint8Array | undefined];
  return (x, z) => {
    const [i, j] = [Math.floor(x / size), Math.floor(z / size)];
    if (i !== i0 || j !== j0) [i0, j0, last] = [i, j, known.get(`${i}_${j}`)];
    return last ? last[Math.floor(((z - j * size) / size) * n) * n + Math.floor(((x - i * size) / size) * n)]! : 0;
  };
}

/** Metres into laid ground at a point, below 0 outside it, mixed between the middles of the metres; null where no tile tells. */
export function laidOf(tiles: readonly Pick<SiteTile, 'id' | 'toLaid'>[], own: Area): ((x: number, z: number) => number | null) | undefined {
  const size = own.x1 - own.x0;
  const known = new Map(tiles.flatMap((t) => (t.toLaid ? [[t.id, t.toLaid] as const] : [])));
  if (!known.size) return undefined;
  const n = Math.sqrt(known.values().next().value!.length);
  const step = size / n;
  const at = (i: number, j: number): number | undefined => known.get(`${Math.floor(i / n)}_${Math.floor(j / n)}`)?.[(((j % n) + n) % n) * n + (((i % n) + n) % n)];
  return (x, z) => {
    const [u, v] = [x / step - 0.5, z / step - 0.5];
    const [i, j] = [Math.floor(u), Math.floor(v)];
    const [a, b, c, d] = [at(i, j), at(i + 1, j), at(i, j + 1), at(i + 1, j + 1)];
    if (a === undefined || b === undefined || c === undefined || d === undefined) return null;
    return (a + (b - a) * (u - i)) * (1 - v + j) + (c + (d - c) * (u - i)) * (v - j);
  };
}

/** What a car knocks over in the game: bins, bicycles, small signs (phase 3; lamps, fences and signals stand fast). */
const LIGHT = /^(wheelie-|bin-green|bicycle-|sign-|stop-sign|guidepost|hydrant-sign|bollard-(redwhite|wood))/;

/** One solid body per object, with what a vehicle does to it. */
export function collisionOf(plan: Pick<DressingPlan, 'objects' | 'cars'> & { graves?: Placed[]; gardens?: GardenPart | null; pits?: PitPlan | null }, kit: StreetCatalogue, cars: CarCatalogue): ObjectCollision[] {
  const out: ObjectCollision[] = [...graveBodies(plan.graves ?? []), ...gardenBodies(plan.gardens?.things ?? []), ...hoopBodies(plan.pits?.hoops ?? [])];
  for (const o of plan.objects) {
    const m = kit.models[o.model]!;
    const shape = kitShape(m, o.scale ?? 1, o.scaleX ?? 1);
    if (shape) out.push({ id: o.id, model: o.model, x: o.x, y: o.y, z: o.z, rotation: o.rotation, shape, knock: m.knock, ...(m.breakSpeed ? { breakSpeed: m.breakSpeed } : {}), mass: m.mass, ...(LIGHT.test(o.model) ? { light: true as const } : {}) });
  }
  for (const o of plan.cars) {
    const m = cars.models[o.model]!;
    out.push({ id: o.id, model: o.model, x: o.x, y: o.y, z: o.z, rotation: o.rotation, pitch: o.pitch ?? 0, roll: o.roll ?? 0, shape: carShape(m, o.model), knock: 'solid', mass: m.mass });
  }
  return out;
}

/** Leaves the triangles out whose middle lies in one of the outlines (or within `margin` of it). */
export function cutOutlines(vertices: ArrayLike<number>, indices: ArrayLike<number>, rings: readonly number[][], margin = 0.4): Uint32Array {
  const boxes = rings.map((ring) => {
    const grown = growRing(ring, margin);
    return { ring: grown, x0: Math.min(...grown.filter((_, i) => i % 2 === 0)), x1: Math.max(...grown.filter((_, i) => i % 2 === 0)), z0: Math.min(...grown.filter((_, i) => i % 2 === 1)), z1: Math.max(...grown.filter((_, i) => i % 2 === 1)) };
  });
  const keep: number[] = [];
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = [indices[i]!, indices[i + 1]!, indices[i + 2]!];
    const x = (vertices[a * 3]! + vertices[b * 3]! + vertices[c * 3]!) / 3;
    const z = (vertices[a * 3 + 2]! + vertices[b * 3 + 2]! + vertices[c * 3 + 2]!) / 3;
    if (!boxes.some((q) => x > q.x0 && x < q.x1 && z > q.z0 && z < q.z1 && insideRing(x, z, q.ring))) keep.push(a, b, c);
  }
  return Uint32Array.from(keep);
}
function growRing(ring: readonly number[], by: number): number[] {
  const n = ring.length / 2;
  let [cx, cz] = [0, 0];
  for (let i = 0; i < n; i++) [cx, cz] = [cx + ring[i * 2]! / n, cz + ring[i * 2 + 1]! / n];
  return ring.map((v, i) => {
    const k = i - (i % 2);
    const [dx, dz] = [ring[k]! - cx, ring[k + 1]! - cz];
    return v + ((i % 2 ? dz : dx) / (Math.hypot(dx, dz) || 1)) * by * 1.4;
  });
}

/** `planDressing` for a loaded world: reads the bridge decks and keeps a way free from each start place to its street. */
export function planTown(input: Omit<PlanInput, 'decks'>, crossings: Parameters<typeof readDecks>[0] | null, on: DressingParts): DressingPlan {
  const roads = input.tiles.flatMap((t) => t.roads);
  const keepFree = input.keepFree ?? [];
  const streets = new RoadIndex(roads.filter((r) => STREET.test(r.class)));
  const ways = keepFree.flatMap((k) => {
    const n = streets.nearest(k.ax, k.az, 30);
    return n ? [{ ax: k.ax, az: k.az, bx: n.x, bz: n.z, r: 1.1 }] : [];
  });
  return planDressing({ ...input, keepFree: [...keepFree, ...ways], decks: crossings ? readDecks(crossings, roads) : [] }, on);
}

/** The files that hold what the ground is made of: streets, and the carriageways on bridges; of all tiles or of one. */
export function surfaceFiles(base: string, manifest: { roads?: { path: string; tiles: string[] }; bridges?: { path: string; tiles: { id: string; model?: unknown }[] } }, tile?: string): string[] {
  const wanted = (id: string): boolean => tile === undefined || id === tile;
  return [
    ...(manifest.roads?.tiles ?? []).filter(wanted).map((id) => `${base}/${manifest.roads!.path}/${id}/roads.glb`),
    ...(manifest.bridges?.tiles ?? []).filter((t) => t.model && wanted(t.id)).map((t) => `${base}/${manifest.bridges!.path}/${t.id}/bridges.glb`),
  ];
}

export const fetchOk = async (url: string): Promise<Response> => {
  const r = await fetch(url);
  if (!r.ok || (r.headers.get('content-type') ?? '').includes('text/html')) throw new Error(`${url}: not found`);
  return r;
};
