// The people pack from disk for headless tests, and the real town as the walkers see it.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { TileData } from '../../src/core/types';
import { FigureLibrary } from '../../src/people/library';
import type { MovingBox } from '../../src/people/sense';
import type { Quality } from '../../src/people/mix';
import { Walkers } from '../../src/people/walkers';
import { trackFinder } from '../../src/people/ways';
import { CAR, Car } from '../../src/player/car';
import type { CarProfile } from '../../src/player/profiles';
import { FIXED_DT, G_ALL, G_BUILDING, G_OBJECT, G_WALL, Physics, RAPIER, groups, initPhysics } from '../../src/player/physics';
import { FEET, WALKER } from '../../src/player/walker';
import { placeFurniture } from '../../src/world/furniture';
import { parseShrubs, parseTrees } from '../../src/world/layers';
import { RoadNetwork, makeBlocked } from '../../src/world/roads';
import { SURFACE_CLASSES } from '../../src/world/surfaces';
import { plantWorld } from '../../src/world/vegetation/plant';
import { loadWorld, worldDir } from './helpers';

const DIR = 'public/models/people';

/** The file without its pictures, which node cannot open. */
function readGlb(path: string): Promise<GLTF> {
  const b = readFileSync(`${DIR}/${path}`);
  const length = b.readUInt32LE(12);
  const json = JSON.parse(b.subarray(20, 20 + length).toString('utf8'));
  delete json.textures;
  delete json.images;
  delete json.extensionsUsed;
  delete json.extensionsRequired;
  for (const m of json.materials ?? []) {
    delete m.normalTexture;
    delete m.pbrMetallicRoughness.baseColorTexture;
    delete m.pbrMetallicRoughness.metallicRoughnessTexture;
  }
  let text = Buffer.from(JSON.stringify(json));
  text = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)]);
  const head = Buffer.alloc(20);
  const rest = b.subarray(20 + length);
  head.writeUInt32LE(0x46546c67, 0);
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(20 + text.length + rest.length, 8);
  head.writeUInt32LE(text.length, 12);
  head.writeUInt32LE(0x4e4f534a, 16);
  const all = Buffer.concat([head, text, rest]);
  return new GLTFLoader().parseAsync(all.buffer.slice(all.byteOffset, all.byteOffset + all.byteLength) as ArrayBuffer, '');
}

const files = new Map<string, Promise<GLTF>>();
export function makeLibrary(): FigureLibrary {
  const library = new FigureLibrary('');
  library.file = (path) => files.get(path) ?? files.set(path, readGlb(path)).get(path)!;
  (library as unknown as { manifest: unknown }).manifest = JSON.parse(readFileSync(`${DIR}/manifest.json`, 'utf8'));
  return library;
}

/** Grey picture with 8 bits: the ground classes. */
function readGrey(path: string): { n: number; data: Uint8Array } {
  const b = readFileSync(path);
  const n = b.readUInt32BE(16);
  const parts: Buffer[] = [];
  for (let at = 8; at < b.length; ) {
    const length = b.readUInt32BE(at);
    if (b.toString('latin1', at + 4, at + 8) === 'IDAT') parts.push(b.subarray(at + 8, at + 8 + length));
    at += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(parts));
  const data = new Uint8Array(n * n);
  for (let j = 0; j < n; j++) {
    const kind = raw[j * (n + 1)]!;
    for (let i = 0; i < n; i++) {
      const a = i ? data[j * n + i - 1]! : 0;
      const u = j ? data[(j - 1) * n + i]! : 0;
      const c = i && j ? data[(j - 1) * n + i - 1]! : 0;
      const p = a + u - c;
      const paeth = Math.abs(p - a) <= Math.abs(p - u) && Math.abs(p - a) <= Math.abs(p - c) ? a : Math.abs(p - u) <= Math.abs(p - c) ? u : c;
      data[j * n + i] = raw[j * (n + 1) + 1 + i]! + [0, a, u, (a + u) >> 1, paeth][kind]!;
    }
  }
  return { n, data };
}

/** Why `makeTown` cannot run here; false when it can. The committed fixture has no ground classes. */
export const noTown = !existsSync(join(worldDir(), 'tiles/0_-2/surface.png')) && 'needs public/world with surface.png: pnpm world:get';

/** Terrain, streets, houses, trees, hedges and furniture as the game has them; no pictures. */
export async function makeTown() {
  await initPhysics();
  const world = loadWorld();
  const dir = worldDir();
  const buffer = (path: string): ArrayBuffer => {
    const b = readFileSync(join(dir, path));
    return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
  };
  const json = <T>(path: string): T => JSON.parse(readFileSync(join(dir, path), 'utf8')) as T;
  const { bounds, tileSize } = world.manifest;
  const classes = new Map(world.manifest.tiles.map((t) => [`${t.x0},${t.z0}`, readGrey(join(dir, 'tiles', t.id, 'surface.png'))]));
  const surfaceAt = (x: number, z: number): number => {
    const x0 = bounds.x0 + Math.floor((x - bounds.x0) / tileSize) * tileSize;
    const z0 = bounds.z0 + Math.floor((z - bounds.z0) / tileSize) * tileSize;
    const c = classes.get(`${x0},${z0}`);
    return c ? c.data[Math.floor(((z - z0) / tileSize) * c.n) * c.n + Math.floor(((x - x0) / tileSize) * c.n)]! : 0;
  };
  const data = world.manifest.tiles.map((t) => json<TileData>(`tiles/${t.id}/data.json`));
  const layers = world.manifest.tiles.map((t, i) => {
    const d = data[i]!;
    return {
      id: t.id, buildings: d.buildings ?? [], roads: d.roads ?? [], barriers: d.barriers ?? [], areas: d.areas ?? [], points: d.points ?? [],
      invented: 'furniture.json' in t.files ? (json<{ points?: never[] }>(`tiles/${t.id}/furniture.json`).points ?? []) : [],
      trees: 'trees.bin' in t.files ? parseTrees(buffer(`tiles/${t.id}/trees.bin`), t.x0, t.z0) : [],
      shrubs: 'shrubs.bin' in t.files ? parseShrubs(buffer(`tiles/${t.id}/shrubs.bin`), t.x0, t.z0) : [],
      species: t.treeSpecies ?? [],
    };
  });
  const furniture = placeFurniture(layers, world.standAt);
  const planted = plantWorld(layers, JSON.parse(readFileSync('public/vegetation/manifest.json', 'utf8')), world.field.groundAt, surfaceAt);
  const physics = new Physics();
  for (const t of world.tiles) {
    const [p, f] = [planted.tiles.find((q) => q.id === t.id), furniture.tiles.find((q) => q.id === t.id)];
    physics.addTile({ ...t, posts: [...(p?.posts ?? []), ...(f?.posts ?? [])], boxes: [...(p?.boxes ?? []), ...(f?.boxes ?? [])], keepOut: p?.keepOut ?? [] });
  }
  physics.setBounds(bounds, 30, 50);
  physics.step();
  const net = new RoadNetwork(data.flatMap((d) => d.roads), makeBlocked(data));
  net.readStructures(world.tiles.flatMap((t) => (t.buildingVertices && t.buildingIndices ? [{ vertices: t.buildingVertices, indices: t.buildingIndices }] : [])), world.field.groundAt);
  const body = new RAPIER.Capsule(WALKER.halfHeight, WALKER.radius);
  const upright = { x: 0, y: 0, z: 0, w: 1 };
  /** Anything but the ground and the kerbs inside a person standing there? */
  const free = (x: number, z: number, y: number): boolean =>
    physics.world.intersectionWithShape({ x, y: y + FEET + 0.25, z }, upright, body, undefined, groups(G_ALL, G_BUILDING | G_OBJECT | G_WALL)) === null;
  const noWalking = new Set(['water', 'building', 'ballast'].map((c) => SURFACE_CLASSES.indexOf(c as never)));
  const kindAt = (x: number, z: number): string => SURFACE_CLASSES[surfaceAt(x, z)] ?? 'unknown';
  const onTrack = trackFinder(data.flatMap((d) => d.rails ?? []));
  return { ...world, onTrack, physics, net, data, free, kindAt, forbidden: (x: number, z: number) => noWalking.has(surfaceAt(x, z)) };
}
export type Town = Awaited<ReturnType<typeof makeTown>>;

/** A player with a camera behind him, his car, and the walkers round him. */
export function populate(town: Town, at: { x: number; z: number }, quality: Quality = 'medium') {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.1, 900);
  const library = makeLibrary();
  const me = { ...at, y: town.standAt(at.x, at.z)!, onFoot: true, heading: 0 };
  let car: Car | null = null;
  const box: MovingBox = { x: 0, z: 0, heading: 0, speed: 0, halfWidth: CAR.halfExtents.x, halfLength: CAR.halfExtents.z };
  const { net } = town;
  const walkers = new Walkers({
    scene, camera, figures: library,
    world: {
      route: (a, b, o) => net.route(a, b, o), nearestRoad: (x, z, o) => net.nearestRoad(x, z, o), roadSpots: (x, z, o) => net.roadSpots(x, z, o),
      groundAt: town.field.groundAt, standAt: town.standAt, free: town.free, forbidden: town.forbidden, onTrack: town.onTrack,
    },
    roadLiftAt: () => 0,
    tiles: town.data,
    quality: () => quality,
    player: () => me,
    cars: () => {
      if (!car) return [];
      const p = car.position();
      const v = car.body.linvel();
      box.x = p.x;
      box.z = p.z;
      box.heading = car.heading();
      box.speed = Math.hypot(v.x, v.z) * (car.forwardSpeed() < 0 ? -1 : 1);
      box.halfWidth = car.frame.half.x;
      box.halfLength = car.frame.half.z;
      return [box];
    },
    standing: () => [],
    solid: (id, boxes) => town.physics.addObstacles(id, boxes),
  });
  const look = (): void => {
    if (car) {
      const p = car.position();
      Object.assign(me, { x: p.x, z: p.z, y: town.standAt(p.x, p.z) ?? me.y, heading: car.heading() });
    }
    camera.position.set(me.x + Math.sin(me.heading) * 5, me.y + 2.4, me.z + Math.cos(me.heading) * 5);
    camera.lookAt(me.x, me.y + 1.2, me.z);
    camera.updateMatrixWorld();
  };
  look();
  return {
    scene, camera, library, walkers, me, look,
    /** One picture: 1/60 s. */
    tick(): void {
      look();
      walkers.update(1 / 60);
    },
    /** Lets the files of the figures arrive. */
    async load(): Promise<void> {
      for (let i = 0; i < 40 && [...library.figures].some((f) => !f.ready); i++) await new Promise((r) => setTimeout(r, 20));
    },
    drive(x: number, z: number, heading: number, profile?: CarProfile): Car {
      car = new Car(town.physics, town.field.groundAt, x, z, heading, profile);
      me.onFoot = false;
      return car;
    },
    leaveCar(): void {
      if (car) {
        town.physics.world.removeVehicleController(car.vehicle);
        town.physics.world.removeRigidBody(car.body);
      }
      car = null;
      me.onFoot = true;
    },
    end(): void {
      this.leaveCar();
      for (const w of walkers.list) town.physics.addObstacles(`walker ${w.id}`, []);
    },
  };
}
export { FIXED_DT };
