// Small bridges over brooks that show the water going through (switch `brookCrossings`, docs/dev/brook-crossings.md): what they change in a
// tile as it is read, and their meshes. The files of the world stay as they are.
import * as THREE from 'three';
import posts from '@region/content/bridges/small.json';
import { isOn } from '../../core/switches';
import type { BarrierLine, BoxCollision, RoadLine, WaterShape } from '../../core/types';
import { type BankPlant, changeBank } from '../../water/bank-line';
import { looks } from '../boulevard/look';
import { sampleTile } from '../heightgrid';
import { cutTriangles } from '../openings';
import { geometryOf, still } from '../meshes';
import { join } from '../riverside/bank';
import type { NearFiles } from '../tiles/near';
import type { Triangles } from '../tiles/solids';
import type { SmallBridge } from './bridge';
import { opened, place, placedIn } from './placed';
import { boxesOf, buildCrossing, edging, Weathered } from './build';
import { apron, boxRound, clearOf, covered, type Crossing, deckOver, nearTo, openCrossings, type PavementEnd, pavementEnds, placeOf, toConcrete, toWall, wallsAcross } from './plan';

/** `placed`: the crossings of the list that are built by the part, last in `crossings`. */
interface Made { crossings: Crossing[]; deck: Triangles; ends: PavementEnd[]; placed: SmallBridge[] }
const made = new Map<string, Made>();
/** No bush within this many metres of a wall or its railing: one should see that it is a bridge. */
const FREE = 6;

/** All crossings of the tiles that are near; for the tests and the debug hook. */
export const crossingsNow = (): Crossing[] => [...made.values()].flatMap((m) => m.crossings);

/** Returns the outlines of buildings that go: headwalls the survey has as houses. */
export function openTile(tile: string, f: NearFiles, d: { roads?: RoadLine[]; water?: WaterShape[]; barriers?: BarrierLine[]; buildings?: { fn?: string; h?: number; ring?: number[] }[] } | null | undefined): number[][] {
  made.delete(tile);
  const own = placedIn(tile);
  if (!isOn('brookCrossings') || !d?.water?.length || !(own.length || d.roads?.some((r) => r.bridge)) || !f.road) return [];
  if (own.some((p) => p.only)) d.water = opened(d.water, own);
  const { x0, z0, size } = f.heights;
  const n = f.classes ? Math.sqrt(f.classes.length) : 0;
  const paved = (x: number, z: number): boolean => {
    const c = f.classes?.[Math.floor(((z - z0) / size) * n) * n + Math.floor(((x - x0) / size) * n)];
    return c === 1 || c === 2;
  };
  const dig = (): ReturnType<typeof openCrossings> & { heights: Float32Array } => {
    const heights = f.heights.heights.slice();
    return { ...openCrossings(f.heights, heights, d.roads ?? [], d.water!, d.barriers ?? [], paved, deckOver(f.walls, (x, z) => sampleTile(f.heights, x, z)), nearTo(f.road!.solid, 2)), heights };
  };
  let dug = dig();
  const ends = pavementEnds(dug.crossings, d.roads ?? [], f.road.solid);
  if (ends.length) {
    f.road.solid = cutTriangles(f.road.solid, ends.map((e) => e.ring));
    dug = dig(); // the bank may begin where the paving ends now
  }
  const { heights } = dug;
  const placed = own.map((p) => place(p, f.heights, heights));
  const crossings = [...dug.crossings, ...placed.map((b) => b.crossing)];
  const grounds = [...(dug.deck ? [dug.deck] : []), ...placed.map((b) => b.ground)];
  if (!grounds.length) return [];
  const deck = ends.reduce((all, e) => join(all, apron(e, (x, z) => sampleTile({ ...f.heights, heights }, x, z))), grounds.reduce((a, b) => join(a, b)));
  f.heights = { ...f.heights, heights };
  f.road.solid = join(f.road.solid, deck);
  f.shrubs = f.shrubs.filter((s) => s.hedge || crossings.every((c) => toWall(c, s.x, s.z) > FREE));
  if (f.fences) f.fences = { ...f.fences, runs: clearOf(f.fences.runs, crossings) };
  made.set(tile, { crossings, deck, ends, placed });
  // with the overhang of their caps
  return wallsAcross(d.buildings ?? [], crossings, d.water).map((r) => boxRound(r, 0.5));
}

/** No bush or bank plant here? */
export const atCrossing = (x: number, z: number): boolean => {
  for (const m of made.values()) if (m.crossings.some((c) => toWall(c, x, z) < FREE)) return true;
  return false;
};

/** Would a plant as wide as this (metres from its middle) grow through the concrete of a bridge here? */
export const inConcrete = (x: number, z: number, wide: number): boolean => {
  for (const m of made.values()) if (m.crossings.some((c) => toConcrete(c, x, z) < wide)) return true;
  return false;
};

/** Where a post stands that the street kit sets against the edge of a bridge: by its id in the map, chosen by hand. */
export const postPlace = (id: string): readonly number[] | undefined => (isOn('brookCrossings') ? (posts.posts as Readonly<Record<string, readonly number[]>>)[id] : undefined);

/** Deck and walls of a tile: the deck wears the ground's own material, so the paving goes on over it. */
export function crossingMeshes(tile: string, t: { x0: number; z0: number; size: number }, ground: THREE.Material, night: { value: number }, levels?: Float32Array): THREE.Mesh[] {
  const m = made.get(tile);
  if (!m) return [];
  const uv: number[] = [];
  const position = Array.from(m.deck.vertices);
  for (let i = 0; i < position.length; i += 3) uv.push((position[i]! - t.x0) / t.size, 1 - (position[i + 2]! - t.z0) / t.size);
  const g = geometryOf({ position: [position, 3], uv: [uv, 2] }, Array.from(m.deck.indices));
  g.computeVertexNormals();
  const o = placeOf(m.crossings[0]!, 0, 0);
  const f = new Weathered([o[0], 0, o[1]]);
  const more: BankPlant[] = [];
  for (const c of m.crossings) {
    const water = c.sides.map((w) => levelNear(t, levels, placeOf(c, (w.open[0] + w.open[1]) / 2, w.o)) ?? w.bed + 0.25) as [number, number];
    if (!m.placed.some((b) => b.crossing === c)) buildCrossing(f, c, water);
    more.push(...reeds(c, water));
  }
  for (const e of m.ends) for (const line of e.edges) edging(f, line);
  changeBank(t.x0, t.z0, (p) => !m.crossings.some((c) => covered(c, p.x, p.z)), more);
  const walls = new THREE.Mesh(f.geometry(), looks(night).still);
  walls.position.set(o[0], 0, o[1]);
  walls.updateMatrix();
  const parts = m.placed.map((b) => {
    const o = new THREE.Mesh(b.walls.geometry(), looks(night).still);
    o.position.set(...b.origin);
    o.updateMatrix();
    return still(o, `small bridge ${b.crossing.id}`, 'both');
  });
  return [still(new THREE.Mesh(g, ground), 'brook crossing deck', 'both'), ...(m.placed.length < m.crossings.length ? [still(walls, 'brook crossing walls', 'both')] : []), ...parts];
}

export const forgetCrossings = (tile: string): void => void made.delete(tile);

export const crossingBoxes = (tile: string): BoxCollision[] => (made.get(tile)?.crossings ?? []).flatMap(boxesOf);

/** Level of the water at the nearest corner of the grid that has one. */
function levelNear(t: { x0: number; z0: number; size: number }, levels: Float32Array | undefined, [x, z]: readonly [number, number]): number | null {
  if (!levels) return null;
  const n = Math.sqrt(levels.length);
  const step = t.size / (n - 1);
  const y = levels[Math.round((z - t.z0) / step) * n + Math.round((x - t.x0) / step)]!;
  return Number.isNaN(y) ? null : y;
}

/** Reeds at the ends of the wing walls, where sand settles. */
function reeds(c: Crossing, water: readonly [number, number]): BankPlant[] {
  return c.sides.flatMap((w, n) => (n === c.blind ? [] : w.wings).flatMap((v, i) => Array.from({ length: 5 }, (_, k): BankPlant => {
    const [d, way] = [i ? 1 : -1, Math.sign(w.o)];
    const r = (e: number): number => Math.abs(Math.sin(v.end[0] * 31.7 + k * 12.9 + e * 78.2 + n) * 43758.5) % 1;
    const [x, z] = placeOf(c, v.end[0] - d * (0.15 + 0.35 * r(1)), v.end[1] + way * (0.1 + 1.3 * r(2)));
    return { kind: k < 3 ? 'reed' : 'sedge', x, y: water[n]! - 0.05, z, nx: c.u[0] * d, nz: c.u[1] * d, turn: 6.28 * r(3), lean: 0.1, size: 0.7 + 0.35 * r(4), tone: 0.85 + 0.25 * r(5) };
  })));
}

/** Where the paving of the streets is cut back beside a bridge. */
export const pavingCut = (tile: string): PavementEnd['ring'][] => (made.get(tile)?.ends ?? []).map((e) => e.ring);
