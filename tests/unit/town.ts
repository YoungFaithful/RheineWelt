// The real tiles with everything that stands in the way, and the road network as the game builds
// it — for tests that send the game's own walker and car along routes without a browser.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { InventedFurniture, RouteResult, TileData } from '../../src/core/types';
import { Car } from '../../src/player/car';
import { FIXED_DT, Physics } from '../../src/player/physics';
import { Walker } from '../../src/player/walker';
import { placeFurniture } from '../../src/world/furniture';
import { parseShrubs, parseTrees } from '../../src/world/layers';
import { RingIndex } from '../../src/world/lines';
import { busNear } from '../../src/world/line-ways';
import { RoadNetwork, makeBlocked, railBarriers } from '../../src/world/roads';
import { RouteTrack } from '../../src/world/routing/track';
import type { VegetationManifest } from '../../src/world/vegetation/pick-tree';
import { plantWorld } from '../../src/world/vegetation/plant';
import { regionDir } from '../../tools/region.mjs';
import { loadWorld, worldDir } from './helpers';

const file = (id: string, name: string): ArrayBuffer => {
  const p = join(worldDir(), 'tiles', id, name);
  if (!existsSync(p)) return new ArrayBuffer(4);
  const b = readFileSync(p);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};
const json = <T>(id: string, name: string): T => JSON.parse(new TextDecoder().decode(file(id, name))) as T;

export function loadTown() {
  const world = loadWorld();
  const tiles = world.manifest.tiles.map((t) => json<TileData>(t.id, 'data.json'));
  const layers = world.manifest.tiles.map((t, i) => ({
    id: t.id, x0: t.x0, z0: t.z0,
    buildings: tiles[i]!.buildings ?? [], roads: tiles[i]!.roads ?? [], barriers: tiles[i]!.barriers ?? [], areas: tiles[i]!.areas ?? [], points: tiles[i]!.points ?? [],
    invented: json<InventedFurniture>(t.id, 'furniture.json').points,
    trees: parseTrees(file(t.id, 'trees.bin'), t.x0, t.z0),
    shrubs: parseShrubs(file(t.id, 'shrubs.bin'), t.x0, t.z0),
    species: t.treeSpecies ?? [],
  }));
  const vegetation = JSON.parse(readFileSync(join(import.meta.dirname, '../../public/vegetation/manifest.json'), 'utf8')) as VegetationManifest;
  const planted = plantWorld(layers, vegetation, world.field.groundAt, () => 0);
  const street = placeFurniture(layers, world.standAt, world.edges.kerbs);
  for (const t of world.tiles) {
    const [p, s] = [planted.tiles, street.tiles].map((l) => l.find((q) => q.id === t.id));
    t.posts = [...(p?.posts ?? []), ...(s?.posts ?? [])];
    t.boxes = [...(p?.boxes ?? []), ...(s?.boxes ?? [])];
  }
  const roads = tiles.flatMap((t) => t.roads);
  const net = new RoadNetwork(roads, makeBlocked(tiles));
  net.readStructures(world.tiles.flatMap((t) => (t.buildingVertices && t.buildingIndices ? [{ vertices: t.buildingVertices, indices: t.buildingIndices }] : [])), world.field.groundAt);
  net.addSolids({ boxes: world.tiles.flatMap((t) => t.boxes ?? []), posts: world.tiles.flatMap((t) => t.posts ?? []), bounds: world.manifest.bounds });
  const barriers = [...(JSON.parse(readFileSync(join(regionDir(join(import.meta.dirname, '../..')), 'content/barriers.json'), 'utf8')) as { points: [number, number][] }[]).map((b) => b.points), ...railBarriers(tiles.flatMap((t) => t.rails ?? []), roads, busNear)];
  /** Needs `initPhysics()` first. */
  const physics = (): Physics => {
    const p = new Physics();
    for (const t of world.tiles) p.addTile(t);
    const { bounds } = world.manifest;
    p.setBounds(bounds, 30, 60);
    p.setBarriers(barriers, world.standAt);
    p.step();
    return p;
  };
  const houses = new RingIndex(tiles.flatMap((t) => t.buildings.map((b) => b.ring)));
  const water = new RingIndex(tiles.flatMap((t) => t.water.flatMap((w) => (w.rings?.[0] ? [w.rings[0]] : []))));
  const { x0, x1, z0, z1 } = world.manifest.bounds;
  /** A place out of doors, away from the edge of the world. */
  const place = (random: () => number): { x: number; z: number } => {
    for (;;) {
      const p = { x: x0 + 8 + random() * (x1 - x0 - 16), z: z0 + 8 + random() * (z1 - z0 - 16) };
      if (!houses.has(p.x, p.z) && !water.has(p.x, p.z)) return p;
    }
  };
  return { world, tiles, roads, net, physics, place, standAt: world.standAt };
}

export interface Trip {
  arrived: boolean;
  /** Where he stands at the end, and the metres of the way that were left. */
  x: number;
  z: number;
  left: number;
  seconds: number;
  recoveries: number;
}

const ahead = (track: RouteTrack, metres: number): { x: number; z: number } => {
  let left = metres;
  const rest = track.rest();
  for (let i = 0; i + 1 < rest.length; i++) {
    const d = Math.hypot(rest[i + 1]!.x - rest[i]!.x, rest[i + 1]!.z - rest[i]!.z);
    if (d >= left && d > 0) return { x: rest[i]!.x + ((rest[i + 1]!.x - rest[i]!.x) * left) / d, z: rest[i]!.z + ((rest[i + 1]!.z - rest[i]!.z) * left) / d };
    left -= d;
  }
  return rest[rest.length - 1]!;
};

/** On a street wide enough one drives on its right half. */
function beside(a: { x: number; z: number }, b: { x: number; z: number }, roads: RoadNetwork, more = 0): { x: number; z: number } {
  const len = Math.hypot(b.x - a.x, b.z - a.z);
  const width = roads.nearestRoad(a.x, a.z, { for: 'car', maxDistance: 5 })?.width ?? 0;
  if (len < 0.1) return a;
  const off = (width < 5 ? 0 : width / 4) + more;
  return { x: a.x - ((b.z - a.z) / len) * off, z: a.z + ((b.x - a.x) / len) * off };
}

/** Runs along a route; gives up after 6 s without getting on. */
export function walkAlong(physics: Physics, standAt: (x: number, z: number) => number | null, bounds: { x0: number; x1: number; z0: number; z1: number }, route: RouteResult): Trip {
  const track = RouteTrack.of(route);
  const start = track.points[0]!;
  const w = new Walker(physics, standAt, () => bounds, start.x, start.z, 0);
  physics.step();
  let [best, stuck, t] = [Infinity, 0, 0];
  while (track.left() > 1.5 && stuck < 12) {
    track.follow(w.curr);
    const to = ahead(track, 1.2);
    let [mx, mz] = [to.x - w.curr.x, to.z - w.curr.z];
    if (stuck > 0.6) {
      // something small in the way: a few steps to one side, then to the other, as anybody would
      const side = Math.floor(stuck / 1.5) % 2 ? 1 : -1;
      [mx, mz] = stuck % 1.5 < 0.8 ? [-mz * side, mx * side] : [mx, mz];
    }
    w.fixedUpdate({ x: mx, z: mz, run: true, jump: false }, FIXED_DT);
    physics.step();
    t += FIXED_DT;
    if (track.left() < best - 0.3) [best, stuck] = [track.left(), 0];
    else stuck += FIXED_DT;
  }
  const trip = { arrived: track.left() <= 1.5, x: w.curr.x, z: w.curr.z, left: track.left(), seconds: t, recoveries: 0 };
  physics.world.removeRigidBody(w.body);
  return trip;
}

/** Drives along the part of a route that is for the car, like a careful driver; gives up after 8 s without getting on. */
export function driveAlong(physics: Physics, standAt: (x: number, z: number) => number | null, route: RouteResult, roads: RoadNetwork): Trip {
  const main = route.parts.find((p) => !p.across)!;
  const track = RouteTrack.of({ ...route, parts: [main] });
  const to = ahead(track, 4);
  const start = beside(track.points[0]!, to, roads);
  const car = new Car(physics, standAt, start.x, start.z, Math.atan2(-(to.x - start.x), -(to.z - start.z)));
  let [best, stuck, t] = [Infinity, 0, 0];
  for (let i = 0; i < 40; i++) {
    car.fixedUpdate(null, FIXED_DT);
    physics.step();
    car.afterStep(FIXED_DT);
  }
  // at something in the way: back a little, and past it on the other side
  let [back, more, tries, since] = [0, 0, 0, 0];
  while (track.left() > 4 && stuck < 40) {
    const at = car.position();
    track.follow(at);
    const v = car.speed();
    const p = beside(ahead(track, 3.5 + v * 0.45), ahead(track, 4.5 + v * 0.45), roads, more);
    const turn = (q: { x: number; z: number }): number => {
      const e = Math.atan2(-(q.x - at.x), -(q.z - at.z)) - car.heading();
      return Math.atan2(Math.sin(e), Math.cos(e));
    };
    const e = turn(p);
    const later = Math.abs(turn(ahead(track, 6 + v * 1.6)));
    const limit = Math.max(3, 12 - 11 * Math.max(Math.abs(e), later));
    since += FIXED_DT;
    if (back <= 0 && since > 6 && stuck > 1.5) [back, tries, since] = [2.6, tries + 1, 0];
    if (back > 0) more = tries % 2 ? 1.1 : -1.1;
    else if (stuck === 0 && since > 12) more = 0;
    back -= FIXED_DT;
    if (back > 0) car.fixedUpdate({ throttle: -0.7, steer: Math.abs(e) > 0.6 ? -Math.sign(e) : 0, handbrake: false }, FIXED_DT);
    else car.fixedUpdate({ throttle: v < limit ? 0.8 : v > limit + 1 ? -0.8 : 0, steer: Math.max(-1, Math.min(1, e * 2.8)), handbrake: false }, FIXED_DT);
    physics.step();
    car.afterStep(FIXED_DT);
    t += FIXED_DT;
    if (track.left() < best - 0.3) [best, stuck] = [track.left(), 0];
    else stuck += FIXED_DT;
  }
  const p = car.position();
  const trip = { arrived: track.left() <= 4, x: p.x, z: p.z, left: track.left(), seconds: t, recoveries: car.recoveries };
  car.dispose();
  return trip;
}
