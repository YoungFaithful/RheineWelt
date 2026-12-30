// World: loads the whole area behind a progress bar (no loading while moving),
// shows ground and buildings, and owns `groundAt`.
import type { StreetFacts } from './weather/street-water';
import { otherCanopies } from './carports/choose';
import * as THREE from 'three';
import { dataUrl } from '../core/base';
import type { Events } from '../core/events';
import type { Models } from '../core/models';
import type { Bounds, GroundAt, InventedFurniture, Manifest, RoadApi, StreetEdges, TileCollision, TileData, WorldApi } from '../core/types';
import { overFlood } from '../water/depth';
import { drawnWater } from '../water/flat-water';
import { level } from '../water/level';
import { isOn } from '../core/switches';
import { worldHas } from './boulevard/covers';
import { loadBuildings } from './buildings';
import { Houses, loadHouseMaterials } from './houses';
import { Landmark } from './landmarks';
import { runAlone } from './light-clock';
import { Bridges } from './bridges';
import { buildApron, buildGroundGeometry, buildWater, chunkGround, painted } from './ground';
import { HeightField, parseBuildingCollision, type HeightTile } from './heightgrid';
import { RoadNetwork, makeBlocked, railBarriers } from './roads';
import { SURFACE_CLASSES, SURFACE_LOOK, loadGroundKit, makePhotoMaterial, makeWallMaterial, type GroundKit } from './surfaces';
import { placeFurniture, type FurnitureStats } from './furniture';
import { Barriers, type BarrierLayer } from './barriers';
import { parseShrubs, parseTrees } from './layers';
import { Overview } from './overview';
import { PropLayer, type PropInstance } from './props';
import { Dressing, cutOutlines, type DressingStats } from './dressing';
import { paintedAt } from './dressing/gardens/ground';
import type { Fields } from './fields';
import type { Roadside } from './motorway/roadside';
import type { KeepFree } from './dressing/site';
import { busNear } from './line-ways';
import { insideRing } from './lines';
import type { Openings } from './openings';
import { Lids, tubesOf } from './lids';
import { RaisedGround } from './raised';
import { Streets, shoreGeometry } from './streets';
import { LAND, SUN_BEARING_DEG, SUN_ELEVATION_DEG, VIEW_DISTANCE } from './look';
import { bareOn, setYear, winter, type MonthDay } from './season';
import { loadVegetation, Vegetation } from './vegetation';
import type { Kept } from './tiles/course';
import { TileStream, type TileSink } from './tiles/stream';
import { isDriven, keepDriven } from './drives/driven';
import { keepWays } from './ways-kept';
import { lowered, stripsOf, type Drive } from './drives/plan';
import { drivesOfTile, slabsIn } from './drives/tile';
import { laidIn, tidyPicture, type LaidAt } from './ground-picture';
import { EvenKerbs, fixedBy } from './kerb-line';
import { mended } from './mend';
import { townOf } from './town';
import { Levels } from './levels';
import { drawingMirror, inMirrorPicture, notInMirrors } from './mirror-view';
import { GroundInfo, type GroundLook } from './vegetation/ground-info';
import { plantWorld, type Planted, type PlantStats } from './vegetation/plant';

/** Where collision goes: the Player's physics (PLAN.md section 7, rule 7). */
export interface CollisionSink {
  addTile(tile: TileCollision): void;
  removeTile(id: string): void;
  /** Roads of the area and the car-only barriers along its railway tracks; called before `setBounds`. */
  setRoads(roads: RoadApi, railBarriers: [number, number][][]): void;
  setBounds(bounds: Bounds, minY: number, maxY: number): void;
}

export interface WorldStats {
  tiles: number;
  bytes: number;
  loadMs: number;
  groundTriangles: number;
  buildingTriangles: number;
  streetTriangles: number;
  bridgeTriangles: number;
  /** What the tile layers put into the world; null in a world without layers. */
  plants: PlantStats | null;
  furniture: FurnitureStats | null;
  /** Street kit and parked cars; null when switched off or in a world without real streets. */
  dressing: DressingStats | null;
}

/** A street this far above the feet or the wheels is another storey: the one over a tunnel, metres. */
const STOREY = 2;
/** Metres above the water from which something is not in it. */
const ABOVE_WATER = 0.5;
/** The same over a sheet at its real level: a low footbridge is dry. */
const ABOVE_SHEET = 0.2;
/** So far above and below feet and wheels a deck is looked for that carries them. */
const UNDERFOOT = 0.5;
/** Under a deck lower than this over the water nobody has room: who is put there stands on the deck. */
const CRAWL = 1;
/** Metres above the ground from which a floor is a bridge's: lower ones lie on what is around them. */
const DECK = 1;
const [WATER, ASPHALT] = [SURFACE_CLASSES.indexOf('water'), SURFACE_CLASSES.indexOf('asphalt')];
/** Built surfaces: what stands above them is as hard. */
const HARD = new Set((['unknown', 'asphalt', 'paved', 'sports', 'building'] as const).map((c) => SURFACE_CLASSES.indexOf(c)));
/** Strength of the sun in look.ts; the light shining through leaves is worked out from it. */
const SUN_LIGHT = new THREE.Color(1.0, 0.955, 0.87).multiplyScalar(3);

/**
 * Whatever depends on where the camera is. three.js calls `update(camera)` of an object marked
 * `isLOD` once per picture, before it collects what to draw, so nobody else has to call it.
 */
class ViewDriven extends THREE.Object3D {
  readonly isLOD = true;
  readonly autoUpdate = true;
  readonly followers: ((camera: THREE.PerspectiveCamera) => void)[] = [];
  /** True while a photo is drawn piece by piece: everything stays laid out for the whole view, and nothing moves. */
  held = false;
  update(camera: THREE.Camera): void {
    if (!this.held && !drawingMirror && (camera as THREE.PerspectiveCamera).isPerspectiveCamera) for (const f of this.followers) f(camera as THREE.PerspectiveCamera);
  }
}

export class World implements WorldApi {
  readonly group = new THREE.Group();
  readonly stats: WorldStats = { tiles: 0, bytes: 0, loadMs: 0, groundTriangles: 0, buildingTriangles: 0, streetTriangles: 0, bridgeTriangles: 0, plants: null, furniture: null, dressing: null };
  manifest: Manifest | null = null;
  private field = new HeightField();
  private view = new ViewDriven();
  /** Lamps, benches, bins …: instanced objects. */
  props: PropLayer | null = null;
  /** Fences, walls, guard rails, gates (src/world/barriers/); null when switched off. */
  barriers: BarrierLayer | null = null;
  /** Street kit and parked cars (src/world/dressing/); null when switched off. */
  dressing: Dressing | null = null;
  /** Posts and signs of the motorways (src/world/motorway/); null = the world has none. */
  roadside: Roadside | null = null;
  /** Ground on which `load` puts no furniture and no parked cars: start places and the way from them to the street. */
  keepFree: KeepFree[] = [];
  /** Outlines of buildings that a part of the game draws itself, set before `load` (tiles by distance only). */
  drawnElsewhere: number[][] = [];
  /** Trees, bushes, hedges, grass; null without the layers or without the model files. */
  vegetation: Vegetation | null = null;
  /** Ground class and ground colour; null in a world without `surface.png`. */
  ground: GroundLook | null = null;
  /** Detailed houses; null when the world has none (then the plain building shapes show). */
  houses: Houses | null = null;
  /** Hand-built landmark models (the Schloss). */
  landmarks: Landmark[] = [];
  readonly night = { value: 0 };
  /** Up to this distance houses show every window, door and gutter; the simple level beyond. */
  detailRange = 200;
  /**
   * What the quality setting allows beside the houses: `trees` scales the distances at which
   * trees change level (1 = full), `grass` is the share of tufts, `grassReach` the metres of 3D
   * grass round the camera, `landmarks` the share of a landmark's `farDistance` within which
   * its detailed level shows.
   */
  detail = { trees: 1, grass: 1, grassReach: 30, landmarks: 1 };
  /** Real streets; null in a world without them (then the ground picture alone shows the roads). */
  streets: Streets | null = null;
  /** Farm fields (switch `fields`); null when it is off or the region has none. */
  fields: Fields | null = null;
  /** The far view around the detailed tiles (switch `overview`); null when it is off. */
  overview: Overview | null = null;
  /** Loads and drops tiles by distance (switch `tileLoading`); null = everything is there. */
  stream: TileStream | null = null;
  readonly streetEdges: StreetEdges = { kerbs: [], parking: [] };
  private raised = new RaisedGround();
  /** Stairs and tunnels below the ground; set before `load`. */
  openings: Openings | null = null;
  /** data.json of all tiles, for the map screen. */
  mapTiles: readonly TileData[] = [];
  private roads = new RoadNetwork([]);
  readonly nearestRoad: RoadApi['nearestRoad'] = (x, z, o) => this.roads.nearestRoad(x, z, o);
  readonly roadSpots: RoadApi['roadSpots'] = (x, z, o) => this.roads.roadSpots(x, z, o);
  readonly deckPoint = (x: number, z: number): ReturnType<RoadNetwork['deckPoint']> => this.roads.deckPoint(x, z);
  readonly roadAt = (x: number, y: number, z: number): ReturnType<RoadNetwork['roadAt']> => this.roads.roadAt(x, y, z);
  readonly route: RoadApi['route'] = (from, to, o) => this.roads.route(from, to, o);

  constructor(
    scene: THREE.Scene,
    private events: Events,
    private renderer: THREE.WebGLRenderer | null = null,
    models: Models | null = null,
  ) {
    this.group.name = 'world';
    scene.add(this.group);
    this.view.name = 'view driven';
    inMirrorPicture((on) => this.houses?.simple(on));
    notInMirrors(() => [...(this.vegetation?.small ?? []), this.fields?.crops, this.stream?.weeds?.group, this.stream?.graffiti?.group, this.dressing?.weeds?.group, this.dressing?.beds?.group,
      ...(this.overview?.children.filter((o) => o.name !== 'far water') ?? [])]);
    this.group.add(this.view);
    if (models) {
      const props = new PropLayer(models, this.builtAt);
      this.props = props;
      this.view.add(props.group);
      this.view.followers.push((camera) => props.update(camera));
    }
  }

  get bounds(): Bounds {
    return this.field.bounds;
  }

  readonly groundAt: GroundAt = (x, z) => this.field.groundAt(x, z);

  readonly standAt: GroundAt = (x, z, from = Infinity) => {
    return this.stand(this.field.groundAt(x, z), x, z, from);
  };

  private stand(ground: number | null, x: number, z: number, from: number): number | null {
    if (ground === null) return null;
    const top = this.raised.topAt(x, z, from + STOREY);
    const { openings } = this;
    if (openings) {
      // below the ground, or where there is none
      const hole = openings.has(x, z);
      const low = hole || from + STOREY < ground ? openings.floors.topAt(x, z, from + STOREY) : null;
      if (low !== null) return hole ? Math.max(low, top ?? low) : low;
    }
    return Math.max(ground, top ?? ground);
  }

  /** As `standAt`, for whoever moves about: where water is drawn as a flat sheet over the ground, its surface. */
  readonly surfaceTop: GroundAt = (x, z, from = Infinity) => {
    const stand = this.standAt(x, z, from);
    const water = drawnWater(x, z);
    if (stand === null || !water || water.level <= stand) return stand;
    if (stand < (this.field.groundAt(x, z) ?? stand) - 0.05) return stand; // in a tunnel under it
    const lid = this.solidTop(x, z, water.level + CRAWL);
    return lid !== null && lid > water.level && lid < water.level + CRAWL - 0.01 ? lid : water.level;
  };

  /** As `standAt`, for what has its place on the ground for good: the river does not lift it when it rises. */
  readonly builtAt: GroundAt = (x, z, from = Infinity) => {
    return this.stand(level.now?.groundAt(x, z) ?? this.field.groundAt(x, z), x, z, from);
  };

  /** Ground that a part of the game lays over the terrain (a platform); null takes it away. */
  raise(id: string, mesh: { vertices: Float32Array; indices: Uint32Array } | null): void {
    this.raised.remove(id);
    if (mesh) this.raised.add(mesh, id);
  }

  /** As `standAt`, but never waits for a file: rough where the square is not read. For traffic that drives all over the city. */
  readonly roughStandAt: GroundAt = (x, z, from = Infinity) => {
    const g = this.stream ? this.stream.roughAt(x, z) : this.field.groundAt(x, z);
    return this.stand(g, x, z, from);
  };

  /** The highest solid (house, bridge, lid of a tunnel) at a point, or the highest lower than `below`; set once there are physics. */
  solidTop: (x: number, z: number, below?: number) => number | null = () => null;
  private lidsOf: { roads: RoadNetwork; lids: Lids } | null = null;
  private get lids(): Lids {
    if (this.lidsOf?.roads !== this.roads) this.lidsOf = { roads: this.roads, lids: new Lids(tubesOf(new Set(this.roads.segments.map((s) => s.road))), (x, z, below) => this.solidTop(x, z, below)) };
    return this.lidsOf.lids;
  }
  /**
   * Height of the street for what is put onto it. `standAt` knows only the ground, which is dug out down to the floor of
   * the road tunnels: over one of them this is its lid. Exact where the solids are loaded.
   */
  readonly streetAt = (x: number, z: number): number | null => this.lids.streetAt(x, z, this.standAt(x, z));
  /** As `roughStandAt`, for a vehicle whose lane does not know its height: on the solid ramp at the mouth of a tunnel, not in the ditch under it. */
  readonly laneGroundAt: GroundAt = (x, z) => this.lids.roadAt(x, z, this.roughStandAt(x, z));

  readonly gripAt = (x: number, z: number, y?: number): number => SURFACE_LOOK[SURFACE_CLASSES[this.surfaceAt(x, z, y)] ?? 'unknown'].grip;

  private facts: { of: unknown; is: StreetFacts } | null = null;
  /** What decides where rain stands on streets (src/world/weather/street-water.ts); another object when more of it is known. */
  readonly streetFacts = (): StreetFacts => {
    if (this.stream) return this.stream.streetFacts();
    if (this.facts?.of !== this.mapTiles) this.facts = { of: this.mapTiles, is: { kerbs: this.streetEdges.kerbs, roads: this.mapTiles.flatMap((t) => t.roads), points: this.mapTiles.flatMap((t) => t.points ?? []), areas: this.mapTiles.flatMap((t) => t.areas ?? []) } };
    return this.facts!.is;
  };

  /**
   * How far a carriageway is drawn above the terrain that physics uses (1 to 4 cm, thicker in the
   * middle): figures and cars are drawn this much higher, so that soles and tyres do not sink in.
   */
  readonly roadLiftAt = (x: number, z: number): number => (this.streets?.covers(x, z) && this.raised.topAt(x, z) === null ? 0.025 : 0);

  /**
   * True where the detailed tile is drawn and solid. `groundAt`, `standAt` and `surfaceAt` answer
   * for the whole world also where this is false (docs/contracts/world.md).
   */
  isLoaded(x: number, z: number): boolean {
    return this.stream ? this.stream.isLoaded(x, z) : this.field.groundAt(x, z) !== null;
  }

  /** The same with all details of houses and streets: at speed and far away a tile is there without them (src/world/tiles/level.ts). */
  isFull(x: number, z: number): boolean {
    return this.stream ? this.stream.isFull(x, z) : this.isLoaded(x, z);
  }

  /** Loads the world along a way and keeps it (see WorldApi). */
  readonly keep = (points: readonly { x: number; z: number }[], margin = 250): Kept => this.stream?.keep(points, margin) ?? { ready: () => true, release: () => undefined };

  /** Makes sure that walls and floors round a point are in the physics. */
  readonly secure = (x: number, z: number): void => this.stream?.secure(x, z);
  /** The same for a place somebody will jump to, over several pictures; call what it answers with once he is there. */
  readonly prepare = (points: readonly { x: number; z: number }[]): Promise<() => void> => this.stream?.prepare(points) ?? Promise.resolve(() => undefined);
  /** The speed (m/s) somebody driving may have towards ground that is not there yet; Infinity = as he likes. */
  readonly speedFor = (at: { x: number; z: number; vx: number; vz: number }): number => this.stream?.speedFor(at) ?? Infinity;
  /** Are they there now? */
  readonly isSolid = (x: number, z: number): boolean => this.stream?.isSolid(x, z) ?? true;

  /**
   * Ground class at a point (`surface.png`, docs/contracts/world.md); 0 = unknown. The map knows no heights: under a bridge it
   * says what the bridge crosses. With `y`, the height of the feet or wheels, a deck or a tunnel is what they stand on.
   */
  surfaceAt(x: number, z: number, y?: number): number {
    const map = this.mapClass(x, z);
    return y === undefined || HARD.has(map) ? map : this.floorClass(map, x, z, y);
  }

  private floorClass(map: number, x: number, z: number, y: number): number {
    if (map === WATER) return this.clearOfWater(x, z, y) ? ASPHALT : map;
    const ground = this.field.groundAt(x, z);
    if (ground === null) return map;
    if (this.inTunnel(ground, x, z, y)) return ASPHALT;
    // a course or a platform laid over the terrain (`raise`) is no bridge
    return y > ground + DECK && y > (this.raised.topAt(x, z, y + STOREY) ?? ground) + DECK ? ASPHALT : map;
  }

  isBelow(x: number, z: number, y: number): boolean {
    const ground = this.field.groundAt(x, z);
    return ground !== null && this.inTunnel(ground, x, z, y);
  }

  private inTunnel(ground: number, x: number, z: number, y: number): boolean {
    return y + STOREY < ground && (this.openings?.floors.topAt(x, z, y + STOREY) ?? null) !== null;
  }

  /** Where the map has water: do feet or wheels at `y` stand on a deck, a quay or a promenade above it, or in a tunnel below? */
  readonly clearOfWater = (x: number, z: number, y: number): boolean => {
    const surface = this.field.groundAt(x, z); // the terrain is the water's surface, unless a sheet is drawn over it
    if (surface === null) return false;
    const sheet = drawnWater(x, z);
    const wet = sheet && sheet.over < 0 ? sheet.level : null;
    if (y > (wet === null ? surface + ABOVE_WATER : wet + ABOVE_SHEET) || this.inTunnel(surface, x, z, y)) return true;
    // the deck of a low bridge may lie only a hand's breadth over the water of its brook
    if (wet !== null && (this.solidTop(x, z, y + UNDERFOOT) ?? -Infinity) > Math.max(wet, y - UNDERFOOT)) return true;
    return overFlood(this.builtAt, x, z, y);
  };

  private mapClass(x: number, z: number): number {
    const garden = paintedAt(x, z);
    const deep = level.now?.water(x, z) ?? null;
    if (deep !== null && deep > 0) return SURFACE_CLASSES.indexOf('water');
    if (deep !== null && !garden && this.ground?.surfaceAt(x, z) === SURFACE_CLASSES.indexOf('water')) return SURFACE_CLASSES.indexOf('gravel');
    return garden ? SURFACE_CLASSES.indexOf((['lawn', 'soil', 'paved'] as const)[garden - 1]!) : (this.ground?.surfaceAt(x, z) ?? 0);
  }

  async load(base: string, sink: CollisionSink): Promise<void> {
    const t0 = performance.now();
    const manifest = (await fetchOk(`${base}/manifest.json`).then((r) => r.json())) as Manifest;
    this.manifest = manifest;
    if (isOn('tileLoading') || isOn('fullWorld')) return this.loadByDistance(base, manifest, sink as TileSink, t0);
    // with detailed houses the plain building shapes are not loaded at all (collision still is)
    const detailed = manifest.houses ?? null;
    const wanted = ['height.bin', 'ground.webp', 'buildings_col.bin', 'data.json', 'trees.bin', 'shrubs.bin', 'surface.png', 'furniture.json', ...(detailed ? [] : ['buildings.glb'])];
    const total = manifest.tiles.reduce((sum, t) => sum + wanted.reduce((s, f) => s + (t.files[f] ?? 0), 0), 0) + (detailed?.bytes ?? 0) + (manifest.roads?.bytes ?? 0) + (manifest.bridges?.bytes ?? 0);
    let loaded = 0;
    const progress = (bytes: number, label: string): void => {
      loaded += bytes;
      this.events.emit('load.progress', { loaded, total, label });
    };
    this.events.emit('load.progress', { loaded: 0, total, label: 'Karte' });

    const texLoader = new THREE.TextureLoader();
    const maxAniso = this.renderer?.capabilities.getMaxAnisotropy() ?? 1;
    const wallMaterial = makeWallMaterial();
    worldHas(manifest.landmarks ?? []);
    const bridges = manifest.bridges ? await Bridges.create(`${base}/${manifest.bridges.path}`, manifest.bridges, dataUrl('/textures/buildings'), Math.min(8, maxAniso), this.openings?.doors) : null;
    bridges?.passages.add(wallMaterial); // passages through houses
    const vegetationModels = manifest.tiles.some((t) => 'trees.bin' in t.files) ? loadVegetation() : Promise.resolve(null);
    // tiling ground materials for the ground near the camera; without them the photo alone shows
    const hasSurface = manifest.tiles.some((t) => 'surface.png' in t.files);
    const kit: GroundKit | null = hasSurface
      ? await loadGroundKit(dataUrl('/textures/ground')).catch((e) => {
          console.warn('world: ground materials not loaded, the aerial photo alone is used', e);
          return null;
        })
      : null;

    // 1. fetch everything, tiles in parallel
    const fetched = await Promise.all(
      manifest.tiles.map(async (t) => {
        const dir = `${base}/tiles/${t.id}`;
        const bin = async (name: string): Promise<ArrayBuffer | null> => {
          if (!(name in t.files)) return null;
          const buf = await fetchOk(`${dir}/${name}`).then((r) => r.arrayBuffer());
          progress(t.files[name] ?? buf.byteLength, name);
          return buf;
        };
        const json = async <T>(name: string): Promise<T | null> => {
          const buf = await bin(name);
          return buf && (JSON.parse(new TextDecoder().decode(buf)) as T);
        };
        const roadDir = manifest.roads?.tiles.includes(t.id) ? `${base}/${manifest.roads.path}/${t.id}` : null;
        const road = roadDir
          ? Promise.all([
              fetchOk(`${roadDir}/collision.bin`).then((r) => r.arrayBuffer()),
              fetchOk(`${roadDir}/terrain_hide.bin`).then((r) => r.arrayBuffer()),
              fetchOk(`${roadDir}/edges.json`).then((r) => r.json() as Promise<StreetEdges>),
            ]).then(([solid, hide, edges]) => ({ solid: parseBuildingCollision(solid), hide: new Uint8Array(hide), edges }))
          : null;
        const [height, glb, col, data, trees, shrubs, furniture, photo, surface] = await Promise.all([
          bin('height.bin'),
          detailed?.tiles.includes(t.id) ? Promise.resolve(null) : bin('buildings.glb'),
          bin('buildings_col.bin'),
          json<TileData>('data.json'),
          bin('trees.bin'),
          bin('shrubs.bin'),
          json<InventedFurniture>('furniture.json'),
          texLoader.loadAsync(`${dir}/ground.webp`).then((tex) => {
            progress(t.files['ground.webp'] ?? 0, 'ground.webp');
            return tex;
          }),
          'surface.png' in t.files
            ? texLoader.loadAsync(`${dir}/surface.png`).then((tex) => {
                progress(t.files['surface.png'] ?? 0, 'surface.png');
                return tex;
              })
            : Promise.resolve(null),
        ]);
        if (!height) throw new Error(`tile ${t.id}: height.bin is missing`);
        const heights = new Float32Array(height);
        if (heights.length !== manifest.samples * manifest.samples) throw new Error(`tile ${t.id}: height.bin has the wrong size`);
        return {
          t,
          heights,
          glb,
          col,
          photo,
          surface,
          data,
          road: await road,
          layer: {
            id: t.id,
            buildings: data?.buildings ?? [],
            roads: data?.roads ?? [],
            barriers: [...(data?.barriers ?? [])],
            areas: data?.areas ?? [],
            water: data?.water ?? [],
            rails: data?.rails ?? [],
            mapped: { points: data?.points ?? [], barriers: data?.barriers ?? [] },
            points: (data?.points ?? []).filter((p) => !p.modelled),
            invented: furniture?.points ?? [],
            trees: trees ? parseTrees(trees, t.x0, t.z0) : [],
            shrubs: shrubs ? parseShrubs(shrubs, t.x0, t.z0) : [],
            species: t.treeSpecies ?? [],
          },
        };
      }),
    );

    // 1b. laid ground tidied, streets laid even, drives of garages (the same as tiles/stream.ts does tile by tile)
    const tidy = isOn('realPavements') && isOn('cleanGround');
    const levels = new Map<string, Levels>();
    const drives = new Map<string, Drive[]>();
    const laid = new Map<string, LaidAt | undefined>();
    const asked = new Map<string, HTMLCanvasElement>();
    const even = new Map<string, EvenKerbs>();
    const files = new Map<string, ArrayBuffer>();
    for (const f of fetched) {
      const asBaked = f.road?.edges.kerbs;
      if (isOn('realPavements') && f.road) {
        const e = new EvenKerbs(f.road.edges.kerbs, f.road.edges.parking, f.data?.buildings ?? [], { x0: f.t.x0, z0: f.t.z0, size: manifest.tileSize, fixed: fixedBy(f.data) });
        even.set(f.t.id, e);
        f.road.edges = { ...f.road.edges, kerbs: e.kerbs };
        keepWays(f.t.id, e.kerbs, f.data);
        f.road.solid = { ...f.road.solid, vertices: e.move(f.road.solid.vertices) };
      }
      if (isOn('garageDrives') && f.data) {
        drives.set(f.t.id, await drivesOfTile(base, { ...manifest, even: isOn('realPavements') }, f.t).catch((e: unknown) => (console.warn(`world: no garage drives in ${f.t.id}`, e), [])));
        keepDriven(f.t.id, drives.get(f.t.id)!);
        f.layer.trees = f.layer.trees.filter((p) => !isDriven(p.x, p.z, true));
        f.layer.shrubs = f.layer.shrubs.filter((p) => !isDriven(p.x, p.z));
      }
      const slabs = slabsIn(drives.get(f.t.id) ?? [], f.t.x0, f.t.z0);
      if (f.surface && (tidy || slabs.length)) {
        const roads = tidy && manifest.roads?.tiles.includes(f.t.id) ? await fetch(`${base}/${manifest.roads.path}/${f.t.id}/roads.glb`).then((r) => (r.ok ? r.arrayBuffer() : null)) : null;
        if (roads && f.road) {
          const m = mended({ file: roads, hide: f.road.hide }, asBaked!, f.data?.buildings ?? [], { x0: f.t.x0, z0: f.t.z0, size: manifest.tileSize }, f.data ? { roads: f.data.roads, areas: f.data.areas ?? [], buildings: f.data.buildings, pois: f.data.pois } : undefined);
          files.set(f.t.id, m.file);
          f.road.hide = m.hide as Uint8Array<ArrayBuffer>;
        }
        const town = tidy && f.data ? townOf({ roads: f.data.roads, areas: f.data.areas ?? [], buildings: f.data.buildings, pois: f.data.pois }) : null;
        if (town) f.layer.shrubs = f.layer.shrubs.filter((p) => !town(p.x, p.z));
        const reasons = tidy ? { x0: f.t.x0, z0: f.t.z0, streets: files.get(f.t.id) ?? roads, areas: f.data?.areas ?? [], buildings: f.data?.buildings ?? [], roads: f.data?.roads ?? [], pois: f.data?.pois } : null;
        const { picture, asked: classes, plan } = tidyPicture(f.surface.image as CanvasImageSource, manifest.tileSize, slabs, tidy, reasons);
        (f.surface as THREE.Texture).image = picture;
        asked.set(f.t.id, classes);
        laid.set(f.t.id, laidIn(plan, f.t.x0, f.t.z0, manifest.tileSize));
      }
      if (isOn('levelStreets') && f.road && f.data) {
        const l = new Levels({ x0: f.t.x0, z0: f.t.z0, size: manifest.tileSize, heights: f.heights, roads: f.data.roads, kerbs: f.road.edges.kerbs });
        levels.set(f.t.id, l);
        f.heights = l.heights as Float32Array<ArrayBuffer>;
        f.road.solid = { ...f.road.solid, vertices: l.lift(f.road.solid.vertices) };
      }
      await new Promise((r) => setTimeout(r, 0));
    }

    // 2. all heights first: slopes at tile borders need the neighbours
    const heightTiles = new Map<string, HeightTile>();
    for (const f of fetched) {
      const ht: HeightTile = { x0: f.t.x0, z0: f.t.z0, size: manifest.tileSize, samples: manifest.samples, heights: f.heights };
      heightTiles.set(f.t.id, ht);
      this.field.add(ht);
      if (f.road) {
        this.raised.add(f.road.solid);
        this.streetEdges.kerbs.push(...lowered(f.road.edges.kerbs, drives.get(f.t.id) ?? []));
        this.streetEdges.parking.push(...f.road.edges.parking);
      }
    }

    // 3. plants and street furniture: they look across tile borders, so all tiles at once
    if (fetched.some((f) => f.surface)) {
      this.ground = new GroundInfo(fetched.map((f) => ({ x0: f.t.x0, z0: f.t.z0, photo: f.photo.image as CanvasImageSource, surface: asked.get(f.t.id) ?? (f.surface?.image as CanvasImageSource | undefined) ?? null })), this.field.bounds, manifest.tileSize);
    }
    const barriers = isOn('barriers')
      ? await Barriers.load(base, manifest).catch((e) => {
          console.warn('world: barriers not loaded', e);
          return null;
        })
      : null;
    const layers = fetched.map((f) => barriers?.take(f.layer) ?? f.layer);
    // the street kit needs the real streets; without them, or switched off, the simple shapes stand in
    const dressing = isOn('streetKit') && manifest.roads
      ? await Dressing.plan(base, manifest, layers, this.streetEdges, this.standAt, [...this.keepFree, ...[...drives.values()].flat().flatMap(stripsOf)]).catch((e) => {
          console.warn('world: street kit not loaded, simple shapes are used', e);
          return null;
        })
      : null;
    this.dressing = dressing;
    this.stats.dressing = dressing?.stats ?? null;
    for (const h of dressing?.plan.hedges ?? []) layers.find((l) => l.id === h.tile)?.barriers.push({ id: `plot ${h.line.join()}`, kind: 'hedge', line: h.line, height: h.height, own: h.own });
    const furniture = placeFurniture(dressing ? layers.map((l) => ({ ...l, points: l.points.filter((p) => p.kind === 'boulder'), invented: [], barriers: [] })) : layers, this.standAt, dressing ? [] : this.streetEdges.kerbs);
    this.stats.furniture = furniture.stats;
    const models = await vegetationModels;
    let planted: Planted | null = null;
    if (models) {
      planted = plantWorld(layers, models.manifest, this.groundAt, (x, z) => this.surfaceAt(x, z));
      this.stats.plants = planted.stats;
    }

    const streets = manifest.roads && kit ? await Streets.create(`${base}/${manifest.roads.path}`, kit) : null;
    if (streets) this.group.add(streets.group);
    const solids: { vertices: Float32Array; indices: Uint32Array }[] = [];

    // 4. meshes and collision per tile
    for (const f of fetched) {
      const ht = heightTiles.get(f.t.id)!;
      f.photo.colorSpace = THREE.SRGBColorSpace;
      f.photo.anisotropy = Math.min(8, maxAniso);
      f.photo.wrapS = f.photo.wrapT = THREE.ClampToEdgeWrapping;
      this.renderer?.initTexture(f.photo);
      if (f.surface) {
        // the grey value IS the class: nearest pixel, no mipmaps, no colour conversion
        f.surface.colorSpace = THREE.NoColorSpace;
        f.surface.magFilter = f.surface.minFilter = THREE.NearestFilter;
        f.surface.generateMipmaps = false;
        f.surface.wrapS = f.surface.wrapT = THREE.ClampToEdgeWrapping;
      }

      const tileGroup = new THREE.Group();
      tileGroup.name = `tile ${f.t.id}`;
      const ground = new THREE.Mesh(buildGroundGeometry(ht, this.groundAt, fetched.flatMap((o) => o.data?.water ?? []), fetched.flatMap((o) => o.data?.barriers ?? [])), makePhotoMaterial(f.photo, { detail: true, surface: f.surface, kit, tidy }));
      ground.name = 'ground';
      ground.userData.shadow = 'receive'; // flat land throws no shadows worth their cost
      ground.matrixAutoUpdate = false;
      tileGroup.add(ground);
      this.stats.groundTriangles += (manifest.samples - 1) ** 2 * 2;
      if (streets && f.road) {
        const shore = shoreGeometry(painted(ground, ht, (f.data?.water ?? []).filter((w) => !w.modelled)), this.groundAt, { x0: f.t.x0, z0: f.t.z0, size: manifest.tileSize });
        await streets.loadTile({ id: f.t.id, x0: f.t.x0, z0: f.t.z0, size: manifest.tileSize, photo: f.photo, ground, hide: f.road.hide, file: files.get(f.t.id), roads: f.data?.roads, levels: levels.get(f.t.id), even: even.get(f.t.id), drives: drives.get(f.t.id), laid: laid.get(f.t.id), stops: { roads: f.data?.roads ?? [], areas: f.data?.areas ?? [], points: f.data?.points ?? [], trees: f.layer.trees, buildings: f.data?.buildings ?? [], pois: f.data?.pois }, ...(isOn('trackBed') ? { rails: f.data?.rails ?? [], groundAt: this.groundAt } : {}) }, shore ? [{ geometry: shore, kind: 'path_gravel_edge' }] : [], bridges?.edit(f.t.id) ?? null, this.groundAt);
        progress(manifest.roads!.bytes / manifest.roads!.tiles.length, 'Straßen');
      }
      // in pieces, so that ground outside the picture is not drawn (after the streets cut their part out)
      tileGroup.remove(ground);
      const water = buildWater(ground, ht, { id: f.t.id, sink: sink as TileSink });
      if (water) tileGroup.add(water);
      tileGroup.add(chunkGround(ground, f.t.x0, f.t.z0, manifest.tileSize));
      if (bridges) {
        await bridges.loadTile({ id: f.t.id, x0: f.t.x0, z0: f.t.z0, size: manifest.tileSize, photo: f.photo }, streets);
        progress(manifest.bridges!.bytes / manifest.tiles.length, 'Brücken');
      }

      if (f.glb) {
        const b = await loadBuildings(f.glb, f.photo, wallMaterial, bridges?.passages);
        tileGroup.add(b.group);
        this.stats.buildingTriangles += b.triangles;
      }
      this.group.add(tileGroup);

      const col = f.col ? parseBuildingCollision(f.col) : null;
      if (col && dressing) col.indices = cutOutlines(col.vertices, col.indices, dressing.plan.shelters);
      if (col) solids.push(col);
      const plants = planted?.tiles.find((p) => p.id === f.t.id);
      const street = furniture.tiles.find((p) => p.id === f.t.id);
      const fences = barriers?.plan(f.t.id, this.standAt);
      sink.addTile({
        id: f.t.id,
        x0: f.t.x0,
        z0: f.t.z0,
        size: manifest.tileSize,
        samples: manifest.samples,
        heights: f.heights,
        buildingVertices: col?.vertices ?? null,
        buildingIndices: col?.indices ?? null,
        ...(f.road && { streetVertices: f.road.solid.vertices, streetIndices: f.road.solid.indices }),
        posts: [...(plants?.posts ?? []), ...(street?.posts ?? []), ...(fences?.posts ?? [])],
        boxes: [...(plants?.boxes ?? []), ...(street?.boxes ?? []), ...(fences?.boxes ?? [])],
        keepOut: plants?.keepOut ?? [],
        objects: dressing?.collision.filter((o) => o.x >= f.t.x0 && o.x < f.t.x0 + manifest.tileSize && o.z >= f.t.z0 && o.z < f.t.z0 + manifest.tileSize) ?? [],
      });
      // let the progress bar repaint between tiles
      await new Promise((r) => setTimeout(r, 0));
    }

    this.streets = streets;
    if (bridges) this.group.add(bridges.group);
    this.stats.bridgeTriangles = bridges?.triangles ?? 0;
    this.stats.streetTriangles = streets?.triangles ?? 0;

    const marks = manifest.landmarks ?? [];
    const houseMats = detailed || marks.length ? await loadHouseMaterials(dataUrl('/textures/buildings'), Math.min(8, maxAniso)) : null;
    if (bridges && houseMats) for (const m of Object.values(houseMats)) bridges.passages.add(m);
    for (const entry of marks) {
      const mark = new Landmark(base, entry, houseMats!, this.night, bridges?.passages);
      await mark.loadFar();
      this.group.add(mark.group);
      this.landmarks.push(mark);
    }
    if (detailed) {
      const houses = new Houses(`${base}/${detailed.path}`, houseMats!, bridges?.passages);
      houses.night = this.night;
      await houses.loadKit();
      for (const id of detailed.tiles) {
        const own = fetched.find((f) => f.t.id === id)?.data;
        await houses.loadTile(id, own?.buildings, own?.roads, { near: fetched.flatMap((f) => (f.t.id === id ? [] : (f.data?.buildings ?? []))), roads: fetched.flatMap((f) => f.data?.roads ?? []) });
        progress(detailed.bytes / detailed.tiles.length, 'Häuser');
      }
      if (dressing) {
        const rings = dressing.plan.shelters;
        await houses.cut(rings, (v, i) => cutOutlines(v, i, rings), (x, z) => rings.some((r) => insideRing(x, z, r)));
      }
      houses.group.name = 'houses';
      this.group.add(houses.group);
      this.houses = houses;
      this.stats.buildingTriangles += houses.triangles;
    }

    this.mapTiles = fetched.flatMap((f) => f.data ?? []);
    const lines = this.mapTiles.flatMap((t) => t.roads);
    this.roads = new RoadNetwork(lines, makeBlocked(this.mapTiles));
    this.roads.readStructures(solids, this.groundAt);
    sink.setRoads(this.roads, railBarriers(this.mapTiles.flatMap((t) => t.rails ?? []), lines, busNear, { groundAt: this.groundAt, fences: [] }));

    const minY = Math.min(...manifest.tiles.map((t) => t.minY));
    const maxY = Math.max(...manifest.tiles.map((t) => t.maxY));
    sink.setBounds(this.field.bounds, minY, maxY);
    if (isOn('overview')) await this.addOverview(new Set(heightTiles.keys()));
    else this.group.add(buildApron([...heightTiles.values()], this.groundAt, VIEW_DISTANCE * 3, LAND));

    if (models && planted && this.ground) {
      const vegetation = new Vegetation(models, planted.placements, this.ground, this.standAt, sunlight(), undefined, this.streets?.cover);
      this.vegetation = vegetation;
      this.view.add(vegetation);
      this.view.followers.push((camera) => vegetation.update(camera));
    }

    if (barriers) {
      const drawn = await barriers.draw(dataUrl('/textures/buildings'), Math.min(8, maxAniso));
      this.barriers = drawn;
      this.view.add(drawn.group);
      this.view.followers.push((camera) => drawn.update(camera));
    }
    if (dressing) {
      await dressing.build(Math.min(8, maxAniso), this.roadLiftAt);
      await this.houses?.cutCanopies(dressing.carportRings(''), otherCanopies(this.mapTiles.flatMap((t) => t.buildings), dressing.carportRings('')), insideRing);
      dressing.setNight(this.night.value);
      this.view.add(dressing.group);
      this.view.followers.push((camera) => dressing.update(camera, this.detail.trees, this.detail.grass));
    }

    if (this.props) {
      // the tile layers, plus an optional list for the whole area that the manifest names
      const extra = manifest.props
        ? await fetch(`${base}/${manifest.props}`)
            .then((r) => (r.ok ? (r.json() as Promise<PropInstance[]>) : []))
            .catch(() => [] as PropInstance[])
        : [];
      await this.props.set([...furniture.instances, ...(Array.isArray(extra) ? extra : [])]);
    }

    this.stats.tiles = manifest.tiles.length;
    this.stats.bytes = total;
    this.stats.loadMs = performance.now() - t0;
    this.events.emit('area.ready', { bounds: this.field.bounds });
    // the landmarks' detailed level is large: fetched while the game already runs
    setTimeout(() => {
      void (async () => {
        for (const mark of this.landmarks) {
          await mark.loadNear().catch((e) => console.warn(`world: detailed ${mark.entry.name} not loaded, the simple one stays`, e));
          this.stats.buildingTriangles += mark.triangles;
        }
      })();
    }, 800);
  }

  private async loadByDistance(base: string, manifest: Manifest, sink: TileSink, t0: number): Promise<void> {
    const { group, view, field, raised, props, stats, night, renderer, events, builtAt } = this;
    const stream = new TileStream(base, manifest, { group, view, followers: view.followers, field, raised, props, stats, night, renderer, events, standAt: builtAt, openings: this.openings, sun: sunlight(), keepFree: this.keepFree, drawnElsewhere: this.drawnElsewhere }, sink);
    this.stream = stream;
    const total = stream.startBytes();
    let loaded = 0;
    events.emit('load.progress', { loaded, total, label: 'Karte' });
    await stream.start((bytes, label) => events.emit('load.progress', { loaded: (loaded += bytes), total, label }));
    this.ground = stream.colours;
    this.streets = stream.streets;
    this.houses = stream.houses;
    this.landmarks = stream.landmarks;
    this.vegetation = stream.vegetation;
    this.overview = stream.overview;
    this.mapTiles = stream.mapTiles;
    this.roads = stream.roads;
    const roadside = (this.roadside = stream.roadside);
    if (roadside) view.followers.push((camera) => roadside.update(camera, this.detail.trees));
    const fields = (this.fields = stream.fields);
    if (fields) view.followers.push((camera) => fields.update(camera, this.detail.grass));
    const { weeds, graffiti } = stream;
    view.followers.push((camera) => {
      weeds?.update(camera, this.detail);
      graffiti?.update(camera, this.detail);
    });
    const dressing = (this.dressing = stream.dressing);
    if (dressing) {
      stats.dressing = dressing.stats;
      dressing.setNight(night.value);
      view.followers.push((camera) => dressing.update(camera, this.detail.trees, this.detail.grass));
    }
    stats.bytes = total;
    stats.loadMs = performance.now() - t0;
    events.emit('area.ready', { bounds: field.bounds });
  }

  private async addOverview(detailed: ReadonlySet<string>): Promise<void> {
    const far = await Overview.create(dataUrl('/overview'), this.renderer, this.groundAt);
    far.setNear({ whole: detailed, laid: new Set(), grown: new Set(), standby: new Set() });
    this.events.on('quality.changed', (q) => far.setQuality(q.level));
    const b = this.field.bounds;
    await far.prepare((b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2, 1400);
    this.group.add(far);
    this.overview = far;
  }

  /** A photo (src/photo/) stops here everything that follows the camera, and lets it go on afterwards. */
  hold(on: boolean): void {
    this.view.held = on;
  }

  /** Once per picture: chooses what is drawn in detail around the eye. */
  update(eye: THREE.Vector3): void {
    if (this.landmarks.length) runAlone(performance.now());
    this.stream?.update(eye);
    this.houses?.update(eye, this.detailRange);
    this.streets?.update(eye, this.detailRange);
    for (const mark of this.landmarks) mark.update(eye, this.detail.landmarks);
    this.vegetation?.setDetail(this.detail);
    this.vegetation?.forest.changeOver();
  }

  /** A vehicle went through a fence or a hedge between a and b, in the direction dx, dz (src/crash/). */
  breakThrough(hedge: boolean, ...gap: Parameters<BarrierLayer['lay']>): void {
    const [ax, az, bx, bz] = gap;
    if (hedge) return void this.vegetation?.forest.clearHedge((ax + bx) / 2, (az + bz) / 2, Math.hypot(bx - ax, bz - az) / 2);
    this.barriers?.lay(...gap);
    this.stream?.layBarrier(...gap);
  }

  /** A vehicle going dx, dz snapped the young tree that stands here (src/crash/). */
  fellTree(x: number, z: number, dx: number, dz: number): void {
    this.vegetation?.forest.fell(x, z, dx, dz);
  }

  /**
   * The year goes on: colours of leaves and lawns by the date, at once. `bare`: trees may lose or get their leaves now
   * (before `load`, in the dark, or when the player has chosen another day); that takes a moment.
   */
  setSeason(date: MonthDay, bare: boolean): void {
    setYear(date);
    if (bare) this.setWinter(bareOn(date));
  }

  /** Bare trees, no flowers, the open-air pool closed. Before `load` it decides what is loaded; later it changes over what stands there. */
  setWinter(on: boolean): void {
    if (winter.value === (on ? 1 : 0)) return;
    winter.value = on ? 1 : 0;
    for (const mark of this.landmarks) mark.season = on ? 'winter' : 'summer';
    this.vegetation?.setBare(on).catch((e: unknown) => console.warn('vegetation: stays as it is,', e));
  }

  /** 0 = day, 1 = night (lit windows). */
  setNight(night: number): void {
    this.night.value = night;
    this.vegetation?.setNight(night);
    this.dressing?.setNight(night);
  }
}

function sunlight(): { direction: THREE.Vector3; color: THREE.Color } {
  const [bearing, height] = [SUN_BEARING_DEG, SUN_ELEVATION_DEG].map((d) => (d * Math.PI) / 180) as [number, number];
  return { direction: new THREE.Vector3(Math.sin(bearing) * Math.cos(height), Math.sin(height), -Math.cos(bearing) * Math.cos(height)), color: SUN_LIGHT };
}

async function fetchOk(url: string): Promise<Response> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status} ${r.statusText}`);
  return r;
}
