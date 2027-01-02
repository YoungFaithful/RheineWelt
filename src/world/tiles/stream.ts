// Loading the world by distance (switch `tileLoading`): a layer round the per-tile loaders that
// World.load uses for the whole world at once.
//
// At the start, behind the progress bar: the street map of ALL tiles with what the solids say about
// the roads (far.ts), so routes are right everywhere. Then the tiles round the player.
//
// Heights, solid triangles, plants, fences and ground classes are read a ring ahead of the tiles that
// come in (near.ts), and forgotten behind the player; what stands in a tile is worked out when it
// comes (things.ts). `groundAt`, `standAt` and `surfaceAt` are therefore exact near the player; far
// away the ground is a coarse grid, and of the classes only water is known.
//
// While playing, one tile at a time comes in: first its walls, kerbs, posts and trees as solids,
// then photo, ground, streets, bridges, houses, furniture, cut into slices of a few milliseconds
// (pace.ts), sent to the graphics card before anybody sees it, and shown in one picture while the
// far view steps back. Dropping goes the other way round. If somebody gets to a tile before its
// solids do, `secure` makes them at once: a long picture, but never a missing wall.
//
// At speed and far away a tile comes in light (level.ts): baked streets and simple houses. It is `in` like any other;
// `raise` builds the full streets, houses and the street kit beside the light ones and changes them over in one picture.
//
// In the air (rules.ts, `flightOf`): high and fast, the far view is enough and nothing comes in. Lower than
// 90 m, or there within 12 s of sinking, the squares below and 8 s ahead get their solids first, in slices.
import { otherCanopies } from '../carports/choose';
import * as THREE from 'three';
import { outOfWater } from '../barriers/over-water';
import { liftSolids } from '../deck-level';
import { overTunnels } from '../lids';
import { dataUrl } from '../../core/base';
import type { Bounds, BoxCollision, GroundAt, KeepOut, Manifest, ObjectCollision, PostCollision, TileData } from '../../core/types';
import type { Events } from '../../core/events';
import { isOn } from '../../core/switches';
import { headingToDir } from '../../core/coords';
import type { SolidMesh } from '../../player/physics';
import { loadBuildings } from '../buildings';
import { atSlabs, drawingWalls, slabCutter, slabs, wallBoxes, wallsHere, wallsOn, withoutSlabs } from '../free-walls';
import { maybeWall, type WallBuilding } from '../free-walls/plan';
import { still } from '../meshes';
import { liftDecks, partIds, partsGone, turfOf } from '../bridge-kit';
import { Bridges, leaveOut } from '../bridges';
import { clearFronts, HOUSES } from '../house-models/plan';
import { worldHas } from '../boulevard/covers';
import { clearWalls, roofsGone } from '../boulevard/tile';
import { STREET as CANAL } from '../canal-street/plan';
import { editTile as editCanal, fabricGone } from '../canal-street/tile';
import { editTile as editHarbour } from '../harbour-bridges/tile';
import { crossingBoxes, crossingMeshes, forgetCrossings, openTile, pavingCut } from '../brook-crossings';
import { shownAgain } from '../brook-crossings/plan';
import { patchesIn } from '../laid-patches';
import { bridgesGone, clearSlope, editTile, housesGone, plantsAt, streetEdit } from '../riverside/tile';
import { Dressing, DressingPlanner, cutOutlines } from '../dressing';
import { neighbourhood } from '../dressing/tile-plan';
import { isDriven, keepDriven } from '../drives/driven';
import { laidIn } from '../ground-picture';
import { EvenKerbs, fixedBy } from '../kerb-line';
import { Levels } from '../levels';
import type { KeepFree } from '../dressing/site';
import { buildGroundGeometry, buildWater, chunkGround, painted } from '../ground';
import { Far, near as touching, sheltersOf, surveyWorld } from '../far';
import { HeightField, sampleTile } from '../heightgrid';
import { FirmEdge, keepEdge, sinkAtEdges } from '../railed-edge';
import { Houses, loadHouseMaterials } from '../houses';
import { fitSolids } from '../landmark-finish';
import { Landmark } from '../landmarks';
import { Power } from '../power';
import { Overview } from '../overview';
import { nearTiles } from '../overview/rules';
import { makeSkyline } from '../overview/skyline';
import { insideRing } from '../lines';
import { drawBarriers, type BarrierLayer } from '../barriers';
import { planBarriers } from '../barriers/plan';
import type { PropInstance, PropLayer } from '../props';
import { cutGeometry, cutTriangles, type Openings } from '../openings';
import type { RaisedGround } from '../raised';
import { RoadNetwork } from '../roads';
import { Obstacles } from '../routing/obstacles';
import { Streets, lightBook, shoreGeometry } from '../streets';
import { SURFACE_CLASSES, loadGroundKit, makePhotoMaterial, makeWallMaterial, type GroundKit } from '../surfaces';
import { loadVegetation, Vegetation } from '../vegetation';
import type { VegetationManifest } from '../vegetation/pick-tree';
import { bareIn, coveredIn, mendHeights, showBare } from '../mend/ground';
import paint from '@region/content/ground/paint.json';
import type { GroundPaint } from './ground-paint';
import { plantGardens, plantHedges } from '../vegetation/plant';
import type { CollisionSink, WorldStats } from '../world';
import { TileColours } from './colours';
import { NearStore, readSolids, type NearFiles } from './near';
import { Course, FAR_HOLD, type Kept } from './course';
import { markLeft, marksToLoad, type Sight } from './near-marks';
import { NEAR as FULL_WITHIN, givesUp, isFast, levelOf, loadsFirst, nextToRaise, type Seen } from './level';
import { guardMesh, type SlideTile } from '../motorway/guard';
import { Roadside } from '../motorway/roadside';
import { Graffiti } from '../motorway/graffiti';
import { Weeds } from '../motorway/weeds';
import { LEFT_BEHIND, resting, until } from '../give-up';
import type { Cancel } from '../files';
import { Uploads } from '../uploads';
import { atOnce, breathe, breathe as pause, hurry, nextPicture, paced, picture, setStreaming, SOON, sliceBefore, tidy, tidyLater, tidyMore, type Steps } from './pace';
import { inStrips, writeStrips } from './strips';
import { Waiting } from './queue';
import { wayAhead, type Way } from './way';
import { lookAhead, REACH, REACHES, atStart, flightOf, footing, gap, givenUp, jumped, LEFT, needed, notLeft, passed, underFoot, retryAfter, toDrop, toLay, toLoad, floorStays, speedTowards, untilGap, urgency, COURSE, type Anchor, type Flight, type Reach, nextToLay } from './rules';
import { Fields } from '../fields';
import { fieldsShown } from '../fields/tiles';
import { solidPieces } from './solids';
import { level } from '../../water/level';
import { RiverGround } from '../../water/level/ground';
import { channelEnds, wallOf } from '../../water/channel-ends';
import type { WaterLevels } from '../../water/flat-water';
import { channelEndMesh } from '../channel-ends';
import { readSettings } from '../../core/settings';
import { makeThings, type Things } from './things';
import { Towers, towersOf } from './towers';
import type { PictureAnswer, PictureRequest } from './worker';
import { useBundles } from '../bundles';
import { BAKED_SWITCHES, planFile } from './baked';
import { planRequest, type PlanRequest } from './plan';

/** What the Player offers beyond `CollisionSink` for tiles that come and go. */
export interface TileSink extends CollisionSink {
  openTile(id: string): void;
  addMesh(id: string, m: SolidMesh): void;
  /** Closed loops along railway tracks that keep vehicles off them. */
  addRails(id: string, loops: [number, number][][]): void;
  addObjects(id: string, posts: readonly PostCollision[], boxes: readonly BoxCollision[], keepOut?: KeepOut[]): void;
  /** Things of the street kit and parked cars, each with an id of its own. */
  addThings(id: string, objects: readonly ObjectCollision[]): void;
  addObstacles(id: string, boxes: readonly BoxCollision[]): void;
  detachTile(id: string): (n: number) => boolean;
  refreshQueries(): void;
  anchors(): Anchor[];
}

/** What World lends: the parts it keeps as its own. */
export interface StreamHost {
  group: THREE.Group;
  view: THREE.Object3D;
  followers: ((camera: THREE.PerspectiveCamera) => void)[];
  field: HeightField;
  raised: RaisedGround;
  props: PropLayer | null;
  stats: WorldStats;
  night: { value: number };
  renderer: THREE.WebGLRenderer | null;
  events: Events;
  standAt(x: number, z: number): number | null;
  /** Where stairs go down through the ground. */
  openings: Openings | null;
  sun: { direction: THREE.Vector3; color: THREE.Color };
  /** Ground where no furniture and no parked car may stand. */
  keepFree: KeepFree[];
  /** Outlines [x, z, …] of buildings that a part of the game draws itself: the plain ones stay solid and are not drawn. */
  drawnElsewhere: readonly number[][];
}

type Entry = Manifest['tiles'][number];

interface Floor {
  pictures: PictureAnswer;
  mesh: THREE.Mesh;
  material: THREE.Material;
  farm: { places: Parameters<typeof makePhotoMaterial>[1]['fields'] } | null;
}

/** What of a tile in the picture stands only until it is raised, and what raising it needs. */
interface Light {
  part: THREE.Group;
  pictures: PictureAnswer;
  material: THREE.Material;
}

interface Tile {
  t: Entry;
  /** Ends this try to bring it in or to lay its ground, at whatever step it is; null = nothing is under way. */
  stop: AbortController | null;
  /** Little is left to do of it. */
  nearly: boolean;
  id: string;
  x0: number;
  z0: number;
  ix: number;
  iz: number;
  /** Place in `tiles`; plants are filtered by it. */
  n: number;
  data: TileData | null;
  /** Somebody asked for the ground here while it was far away, and got it from the heights or the whole tile. */
  asked: 'heights' | 'whole' | null;
  /** What stands in it, from when its solids are begun until it is in the picture. */
  things: Things | null;
  /** The world's own props (`manifest.props`). */
  props: PropInstance[];
  /** What is left to do until its solids are complete; null = not begun. */
  jobs: (() => void)[] | null;
  solid: boolean;
  /** Street kit and parked cars are solid too. */
  dressed: boolean;
  /** All of them are in the physics, those of the street kit included. */
  whole: boolean;
  /** Its plants are in the lists of the forest. */
  planted: boolean;
  /** All of those that come with its files are, so that they can be shown. */
  grown: boolean;
  state: 'out' | 'coming' | 'in' | 'going';
  failed: number;
  /** After a failure it is not asked for before this (`performance.now()`). */
  retryAt: number;
  root: THREE.Group | null;
  /** It came in light and was not raised yet (switch `lightTiles`). */
  light: Light | null;
  /** Its ground alone, shown until the whole tile is (switch `groundFirst`), and what it was made from. */
  floor: Floor | null;
  /** The ground being laid right now. */
  laying: Promise<void> | null;
  furniture: THREE.Group | null;
  photo: THREE.Texture | null;
  /** Does its photo show the fields? null = it has none. */
  painted: boolean | null;
  surface: THREE.Texture | null;
  colours: Uint8Array | null;
}

export interface StreamStats {
  loaded: string[];
  solid: string[];
  /** The tile that is built or raised right now. */
  coming: string | null;
  going: string | null;
  /** Those of `loaded` that are light. */
  light: string[];
  /** Tiles wanted here that are not in yet. */
  missing: number;
  /** Tiles that are too far away and not gone yet. */
  leaving: number;
  /** Tiles whose heights, solids, plants and fences are read. */
  known: number;
  /** How often solids had to be made at once because somebody was there before them. */
  forced: number;
  /** Milliseconds from the first to the last slice of the slowest tile, and what the start took. */
  slowestMs: number;
  startMs: number;
  errors: number;
}

/** How one tile came in, for measuring: `performance.now()` when it was first wanted and begun, then each step and when it ended. */
export interface TileTimes {
  /** Milliseconds from asked until there was ground to drive on, if that came ahead of the rest (switch `groundFirst`). */
  drivable?: number;
  id: string;
  asked: number;
  begun: number;
  steps: [string, number][];
  /** It came in light, or this is how a light tile was raised. */
  light?: boolean;
  raised?: boolean;
}

/** How far round a body the solids must be there. */
const MARGIN = 30;
/** Posts and boxes made per slice. */
const OBJECTS = 40;
const WATER = SURFACE_CLASSES.indexOf('water');
const NOTHING: ReadonlySet<string> = new Set();
/** Outlines of the fountains in a tile. */
const basinsOf = (t: { data: TileData | null }): (readonly number[])[] => (t.data?.areas ?? []).filter((a) => a.kind === 'fountain').flatMap((a) => a.rings.slice(0, 1));
const LANDMARK = { load: 1200, drop: 1500 };
/** Plants booked per slice. */
const PLANTS = 400;
/** Ground the region lays over a tile's pictures (switch `palaceTones`). */
function paintOf(tile: string): Pick<PictureRequest, 'paint'> {
  const ground = isOn('palaceTones') ? (paint.tiles as unknown as Record<string, GroundPaint[] | undefined>)[tile] : undefined;
  return ground ? { paint: { tile, ground } } : {};
}

/** Tiles this near the eye own their place in the picture of ground colours (grass reaches 30 m). */
const COLOUR_REACH = 60;
/** Metres from the eye: what is nearer goes with him in the air, what is farther stands somewhere of its own. */
const WITH_HIM = 500;

function boundsOf(m: Manifest): Bounds {
  const s = m.tileSize;
  return { x0: Math.min(...m.tiles.map((t) => t.x0)), x1: Math.max(...m.tiles.map((t) => t.x0 + s)), z0: Math.min(...m.tiles.map((t) => t.z0)), z1: Math.max(...m.tiles.map((t) => t.z0 + s)) };
}

async function get(url: string, signal?: AbortSignal): Promise<Response> {
  const r = await fetch(url, signal && { signal });
  if (!r.ok) throw new Error(`${url}: ${r.status} ${r.statusText}`);
  return r;
}

/**
 * Tiles whose pictures and ground plans are worked out side by side. One was too few for a fast drive (the ground came
 * after 9 s instead of 2); a third gained nothing over two and holds its memory.
 */
const PICTURE_WORKERS = 2;
/** The worker of a tile: always the same one. */
const workerOf = (url: string, n: number): number => [...url.slice(url.lastIndexOf('/') + 1)].reduce((s, c) => (s * 31 + c.charCodeAt(0)) >>> 0, 0) % n;
/** Milliseconds a tile's pictures may take in the worker, with all that waits before them. */
const WORKER_WAIT = 120_000;
/** For so long after the start, and with so many milliseconds of each picture, the rest of the surroundings comes in. */
const SETTLING = 60_000;
const SETTLE = 30;
/** So many tiles ask for their small files at the same time at the start. */
const AT_ONCE = 12;
/** The pictures of a tile that nobody will see. */
const closeAll = (a: PictureAnswer): void => [...(a.photo ?? []), a.surface].forEach((b) => b?.close());
/** Metres round somebody that a post or a parked car keeps clear when a tile gets its street kit around him, besides its own size. */
const CLEAR = 1.2;
/** Heights of so many far tiles are kept for the next question. */
const GLIMPSES = 8;
/** Ground nearer than this (metres on his way) comes before the houses and kerbs of the tile being built. */
const WAITED = 300;
/** From this speed on (m/s) his way along the road is looked up. */
const WAY_FROM = 14;
/** Metres from the middle of a road on which he is taken to follow it. */
const ON_ROAD = 30;
/** The camera this near to somebody goes with him. */
const BESIDE_HIM = 100;
/** So many times faster is a tile taken apart that is wanted again. */
const HE_IS_BACK = 10;
/** Seconds a tile takes from its beginning to the picture: guessed at first, then what the last ones took, within limits. */
const TAKES = { first: 6, least: 2, most: 8 };

/** Milliseconds within which a tile that was given up and begun again is not given up a second time. */
const AGAIN = 60_000;
/** The files of so many tiles that come next are kept when they change places. */
const NEXT = 3;
/** From these steps on the rest is quickly done. */
const NEARLY_THERE: ReadonlySet<string> = new Set(['furniture, kit, signs', 'kit drawn', 'shown']);

export class TileStream {
  reach: Reach = { ...REACH };
  /** Low quality: ground pictures at half size, for squares that come from now on. */
  private half = readSettings().quality === 'low';
  streets: Streets | null = null;
  houses: Houses | null = null;
  overview: Overview | null = null;
  vegetation: Vegetation | null = null;
  /** Street kit and parked cars (switch `streetKit`): planned a ring ahead of the tiles, solid and drawn with each. */
  dressing: Dressing | null = null;
  /** Posts and signs of the motorways; null = the world has none. */
  roadside: Roadside | null = null;
  /** Farm fields (switch `fields`); null = the region has none. */
  fields: Fields | null = null;
  private painting = false;
  /** What grows beside the motorways; null = the world has none. */
  weeds: Weeds | null = null;
  /** Paint on their bridges and walls; null = the world has none. */
  graffiti: Graffiti | null = null;
  /** Outlines of buildings that are drawn as bus shelters instead. */
  private shelters = new Map<string, number[][]>();
  /** What plants are chosen from; null = there are none. */
  private flora: VegetationManifest | null = null;
  private near!: NearStore;
  private far!: Far;
  private obstacles = new Obstacles();
  /** Heights of far tiles somebody asked about last. */
  private glimpses = new HeightField();
  private glimpsed: Tile[] = [];
  private byId = new Map<string, Tile>();
  colours!: TileColours;
  roads!: RoadNetwork;
  readonly landmarks: Landmark[] = [];
  mapTiles: TileData[] = [];
  private bridges: Bridges | null = null;
  private wallMaterial = makeWallMaterial();
  private kit: GroundKit | null = null;
  private tiles: Tile[] = [];
  /** Tiles by row and column, for `secure`. */
  private grid: (Tile | null)[] = [];
  private gx = 0;
  private gz = 0;
  private gw = 0;
  private gh = 0;
  private size = 500;
  /** The picture workers; a tile's requests go to the same one, which keeps what it worked out for it. */
  private workers: Worker[] = [];
  /** What waits for each of them. */
  private asking: Waiting<PictureRequest>[] = [];
  private tickets = new Map<number, (a: PictureAnswer) => void>();
  private ticket = 0;
  private shown = new Set<string>();
  /** Tiles of which only the ground is there yet. */
  private laid = new Set<string>();
  private laidAt = new Map<string, number>();
  private standby = new Set<string>();
  private shownNumbers = new Set<number>();
  private coming: Tile | null = null;
  /** The light tile that gets its details, and what decides whether that goes on. */
  private raising: Tile | null = null;
  private raisingStop: AbortController | null = null;
  /** Little is left to do of it. */
  private raisingNearly = false;
  /** Whose ground is laid ahead right now. */
  private laying: Tile | null = null;
  /** When a tile was given up last, by what was done with it. */
  private leftAt = new Map<string, number>();
  /** The landmark whose details are being loaded. */
  private marking: { mark: Landmark; stop: AbortController } | null = null;
  private seen: Seen = { who: [], fast: false, near: FULL_WITHIN.medium };
  private going: Tile | null = null;
  private running = false;
  private lastLook = 0;
  /** Where he was in the last picture. */
  private was: { x: number; z: number } | null = null;
  /** He has jumped, and the tile under him does not stand yet: until then there is nothing but that tile. */
  private arriving = false;
  /** All that the tile being built still waits for is the plan of its street kit: the main thread is free for others. */
  private forKit = false;
  /** Tiles of the place he jumped away from: out of the picture already, taken apart when the new place stands. */
  private remains: Tile[] = [];
  private begun = 0;
  private markBusy = false;
  private eye: Anchor = { x: 0, z: 0, vx: 0, vz: 0 };
  /** Is the eye in the air, where is it and how fast (m/s) does it move? */
  private flight: Flight = 'ground';
  private air: Anchor & { y: number; vy: number; at: number } = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, at: 0 };
  /** What is tall is solid for him wherever he is; made when somebody flies for the first time. */
  towers: Towers | null = null;
  /** Power lines and turbines, and those of them that are solid now: also for a car, the squares do not have them. */
  private power: { drawn: Power; solid: Towers } | null = null;
  /** The square that gets its solids for somebody in the air. */
  private footed: Tile | null = null;
  private missing = 0;
  private takes = TAKES.first;
  /** Does the way count for somebody fast (switch `courseFirst`)? */
  private readonly course = isOn('courseFirst');
  /** The way ahead of whoever drives now, as of the last look; null = he is slow, or in the air. */
  private way: Way | null = null;
  private readonly roadNear = (x: number, z: number): { x: number; z: number; dx: number; dz: number } | null => {
    const r = this.roads.nearestRoad(x, z, { for: 'car', maxDistance: ON_ROAD });
    if (!r) return null;
    const d = headingToDir(r.heading);
    return { x: r.x, z: r.z, dx: d.x, dz: d.z };
  };
  private leaving = 0;
  /** Ways whose tiles stay (`keep`), and their tiles now. */
  private courses: Course[] = [];
  private held: ReadonlySet<string> = NOTHING;
  /** Somebody is on such a way, and all its tiles fit: nothing leaves. */
  private quiet = false;
  /** Everybody as of the last look, the camera too. */
  private anchorsNow: readonly Anchor[] = [];
  /** The tiles that came in, at the start and while playing, the last 100. */
  readonly times: TileTimes[] = [];
  private askedAt = new Map<string, number>();
  private counts = { forced: 0, slowestMs: 0, startMs: 0, errors: 0 };
  private warmTarget = new THREE.WebGLRenderTarget(1, 1);
  /** What comes in goes to the graphics card a few megabytes per picture, and is shown when all of it is there. */
  readonly uploads: Uploads | null = null;
  private warmScene = new THREE.Scene();
  private warmCamera = new THREE.PerspectiveCamera();
  private shared: ReadonlySet<unknown> = new Set();
  private anisotropy: number;

  constructor(private base: string, private manifest: Manifest, private host: StreamHost, private sink: TileSink) {
    this.size = manifest.tileSize;
    this.riverGround = level.now && new RiverGround(level.now, sink, (t) => host.openings?.of(t.x0, t.z0, t.size));
    this.anisotropy = Math.min(8, host.renderer?.capabilities.getMaxAnisotropy() ?? 1);
    for (let n = 0; n < PICTURE_WORKERS; n++) this.startWorker(n);
    if (host.renderer && isOn('uploadQueue')) this.uploads = new Uploads(host.renderer, this.warmTarget);
    this.warmScene.overrideMaterial = new THREE.MeshBasicMaterial();
    this.warmScene.matrixWorldAutoUpdate = false;
    this.warmCamera.layers.enableAll();
  }

  /** What has to stand before the game is shown. */
  private atOnce<T extends Entry | Tile>(tiles: readonly T[], anchors: readonly Anchor[]): T[] {
    return (isOn('quickStart') ? underFoot : atStart)(tiles, anchors, this.size);
  }

  // ── the start ──────────────────────────────────────────────────────────────────────
  async start(progress: (bytes: number, label: string) => void): Promise<void> {
    const t0 = performance.now();
    const { manifest: m, base, host, sink } = this;
    setStreaming(false);
    useBundles(base, m.bundles);
    // asked for first: what the whole city needs is large, and the rest can load meanwhile
    const survey = Far.read(base, m, get);
    worldHas(m.landmarks ?? []);
    const bridging = m.bridges ? Bridges.create(`${base}/${m.bridges.path}`, m.bridges, dataUrl('/textures/buildings'), this.anisotropy, host.openings?.doors) : null;
    for (const p of [survey, bridging]) p?.catch(() => undefined); // told where they are awaited
    const [kit, models] = await Promise.all([
      m.tiles.some((t) => 'surface.png' in t.files)
        ? loadGroundKit(dataUrl('/textures/ground')).catch((e) => {
            console.warn('world: ground materials not loaded, the aerial photo alone is used', e);
            return null;
          })
        : null,
      m.tiles.some((t) => 'trees.bin' in t.files) ? loadVegetation(undefined, this.host.renderer) : null,
    ]);
    this.kit = kit;
    this.flora = models?.manifest ?? null;
    const near = this.atOnce(m.tiles, sink.anchors()).map((t) => t.id);
    this.fields = isOn('fields') && kit ? await Fields.load(host.field.exactAt) : null;
    if (this.fields) host.view.add(this.fields.crops);
    const planner = isOn('streetKit') && m.roads ? new DressingPlanner(base, m, near, host.keepFree, isOn('barriers'), { tiles: m.tiles.filter((t) => streetEdit(t.id)).map((t) => t.id), round: host.openings?.all ?? [] }) : null;
    planner?.want(near);
    const kitting = planner && Dressing.byTile(planner, this.streetAt, this.anisotropy).catch((e) => {
      console.warn('world: street kit not loaded, simple shapes are used', e);
      planner.stop();
      return null;
    });
    this.bridges = await bridging;
    if (this.bridges) {
      this.bridges.passages.add(this.wallMaterial);
      host.group.add(this.bridges.group);
    }

    if (m.roadside) {
      this.roadside = new Roadside(`${base}/${m.roadside.path}`, m.roadside, host.night, this.anisotropy);
      host.view.add(this.roadside.group);
    }
    if (m.weeds) {
      this.weeds = new Weeds(`${base}/${m.weeds.path}`, m.weeds);
      host.view.add(this.weeds.group);
    }
    if (m.graffiti) {
      this.graffiti = new Graffiti(`${base}/${m.graffiti.path}`, m.graffiti, dataUrl('/textures/graffiti'), this.anisotropy);
      host.view.add(this.graffiti.group);
    }

    // 1. the small files of every tile
    this.colours = new TileColours(m.tileSize, host.renderer, (ix, iz) => this.classesOf(ix, iz), this.guessSurface, (ix, iz) => this.classesRead(ix, iz));
    host.followers.push((camera) => {
      for (const l of this.barrierLayers.values()) l.update(camera);
    });
    // a few tiles at a time: a browser refuses to hold thousands of requests at once
    let next = 0;
    this.tiles = new Array<Tile>(m.tiles.length);
    const known = await survey;
    await Promise.all(
      Array.from({ length: Math.min(AT_ONCE, m.tiles.length) }, async () => {
        for (let n = next++; n < m.tiles.length; n = next++) this.tiles[n] = await this.fetchSmall(m.tiles[n]!, n, progress, known?.maps);
      }),
    );
    this.byId = new Map(this.tiles.map((t) => [t.id, t]));
    this.makeGrid();
    known?.maps.clear();
    this.far = known ?? (await this.survey());

    // 2. roads of the whole city, and the ground: exact round the player, roughly elsewhere
    this.near = new NearStore(base, m, {
      fences: isOn('barriers'),
      kerbs: !planner || isOn('levelStreets') || isOn('realPavements'),
      ways: this.far.ways.size ? this.far.ways : null,
      records: (id) => wallsOn() && (this.byId.get(id)!.data?.buildings ?? []).some(maybeWall),
      rank: (id) => urgency(this.byId.get(id)!, this.anchorsNow, this.reach, this.size),
      classes: async (t, signal) => {
        if (!('surface.png' in t.files)) return null;
        const a = await this.ask({ url: `${base}/tiles/${t.id}`, surface: true, classesOnly: true, ...this.planOf(t), ...this.bakedOf(t.id) }, signal);
        keepDriven(t.id, a.drives ?? []);
        return a.classes ?? null;
      },
      ready: (id, files) => this.levelled(this.byId.get(id)!, files),
      come: (id, files) => this.come(this.byId.get(id)!, files),
      gone: (id) => (forgetCrossings(id), this.gone(this.byId.get(id)!)),
    });
    host.field.frame(boundsOf(m));
    host.field.beyond = this.beyond;
    this.mapTiles = this.tiles.flatMap((t) => t.data ?? []);
    this.roads = new RoadNetwork(this.mapTiles.flatMap((t) => t.roads), Object.assign(() => false, { obstacles: this.obstacles }));
    this.roads.divide(this.tiles.map((t) => ({ id: t.id, roads: t.data?.roads ?? [] })));
    this.roads.applyFacts(this.tiles.flatMap((t) => this.far.factsOf(t.id, t.data?.roads ?? [])), (x, z) => host.field.exactAt(x, z) ?? this.far.groundAt(x, z));
    await Promise.all(near.map((id) => this.near.load(id)));
    const dressing = (this.dressing = await kitting);
    if (dressing) {
      host.view.add(dressing.group);
    }
    await this.props();
    sink.setRoads(this.roads, []);
    const minY = Math.min(...m.tiles.map((t) => t.minY));
    const maxY = Math.max(...m.tiles.map((t) => t.maxY));
    sink.setBounds(host.field.bounds, minY, maxY);
    sink.addObstacles('edge of the world', this.edgeWalls(host.field.bounds, minY, maxY));

    // 3. what all tiles share, side by side
    const marks = m.landmarks ?? [];
    const [streets, looks] = await Promise.all([
      m.roads && this.kit ? Streets.create(`${base}/${m.roads.path}`, this.kit) : null,
      m.houses || marks.length ? loadHouseMaterials(dataUrl('/textures/buildings'), this.anisotropy) : null,
    ]);
    this.streets = streets;
    if (this.streets) host.group.add(this.streets.group);
    if (this.bridges && looks) for (const l of Object.values(looks)) this.bridges.passages.add(l);
    this.landmarks.push(...marks.map((entry) => new Landmark(base, entry, looks!, host.night, this.bridges?.passages)));
    if (m.houses) {
      this.houses = new Houses(`${base}/${m.houses.path}`, looks!, this.bridges?.passages);
      this.houses.night = host.night;
    }
    await Promise.all([this.houses?.loadKit(), ...this.landmarks.map(async (mark) => {
      await mark.loadFar();
      mark.group.visible = false;
    })]);
    for (const mark of this.landmarks) host.group.add(mark.group); // in the order of the world, whatever arrived first
    if (m.structures) {
      // nothing waits for them
      void Power.load(`${base}/${m.structures.path}/power.json`).then((drawn) => {
        this.power = { drawn, solid: new Towers(drawn.solids, this.sink) };
        host.group.add(drawn.group);
        host.followers.push((camera) => drawn.update(camera));
      }).catch((e: unknown) => console.warn('world: no power lines', e));
    }
    if (this.houses) {
      this.houses.group.name = 'houses';
      host.group.add(this.houses.group);
      this.shared = new Set([...this.houses.kit.values()].flatMap((g) => [g.index, ...Object.values(g.attributes)]));
    }
    if (models) {
      this.vegetation = new Vegetation(models, [], this.colours, this.streetAt, host.sun, (x, z) => this.at(x, z)?.n ?? -1, this.streets?.cover, (x, z) => host.field.exactAt(x, z));
      this.vegetation.forest.prepare();
      this.vegetation.forest.shown = this.shownNumbers;
      host.view.add(this.vegetation);
      const v = this.vegetation;
      v.solid = (boxes) => sink.addObstacles('forest floor', boxes);
      host.followers.push((camera) => v.update(camera));
    }

    // 4. the tiles round the player (and round his car, and the saved place)
    const anchors = sink.anchors();
    const first = this.atOnce(this.tiles, anchors);
    const pictures = new Map(first.map((t) => [t.id, this.pictures(t)] as const));
    for (const t of first) this.ahead(t);
    for (const t of first) {
      await this.bring(t, pictures.get(t.id)!);
      progress(first.length ? this.bigBytes(t) : 0, 'Straßen und Häuser');
      await new Promise((r) => setTimeout(r, 0));
    }

    // 5. the far view stands in for every tile that is not there
    try {
      // a joined world brings the far view of all its parts; the south's own stands in where a world has none
      const far = await Overview.create(`${this.base}/overview`, host.renderer, host.field.exactAt).catch(() =>
        Overview.create(dataUrl('/overview'), host.renderer, host.field.exactAt),
      );
      far.farm = this.fields?.inTile ?? null;
      far.setNear(nearTiles(this.tiles, this.standby));
      host.events.on('quality.changed', (q) => far.setQuality(q.level));
      const a = anchors[0] ?? { x: 0, z: 0 };
      await far.prepare(a.x, a.z, 1400);
      host.group.add(far);
      if (level.now) far.follow(level.now);
      this.overview = far;
      // once the game runs: the tall buildings beyond the far view
      if (isOn('skyline')) void makeSkyline(this.mapTiles, this.far.groundAt, this.landmarks.filter((l) => l.skyline).map((l) => ({ x: l.entry.anchor[0], z: l.entry.anchor[2] }))).then((sky) => far.add(sky)).catch((e: unknown) => console.warn('world: no skyline', e));
    } catch (e) {
      console.warn('world: no far view, unloaded tiles stay empty', e);
    }
    host.stats.streetTriangles = this.streets?.triangles ?? 0;
    host.stats.bridgeTriangles = this.bridges?.triangles ?? 0;
    host.stats.buildingTriangles += this.houses?.triangles ?? 0;
    host.stats.tiles = m.tiles.length;
    host.events.on('quality.changed', (q) => {
      this.reach = { ...REACHES[q.level] };
      this.seen.near = FULL_WITHIN[q.level];
      this.half = q.level === 'low';
    });
    setStreaming(true);
    if (this.uploads) this.uploads.live = true;
    this.begun = performance.now();
    this.running = true;
    this.counts.startMs = this.begun - t0;
  }

  /** Bytes the progress bar has to wait for. */
  startBytes(): number {
    const first = this.atOnce(this.manifest.tiles, this.sink.anchors());
    return this.manifest.tiles.reduce((s, t) => s + this.smallBytes(t), 0) + first.reduce((s, t) => s + this.bigBytes({ t }), 0);
  }

  private smallBytes(t: Entry): number {
    return t.files['data.json'] ?? 0;
  }

  private bigBytes({ t }: { t: Entry }): number {
    const { houses, roads, bridges } = this.manifest;
    const share = (e: { tiles: readonly unknown[]; bytes: number } | null | undefined): number => (e ? e.bytes / Math.max(1, e.tiles.length) : 0);
    return ['height.bin', 'buildings_col.bin', 'ground.webp', 'surface.png', 'trees.bin', 'shrubs.bin', 'furniture.json'].reduce((s, f) => s + (t.files[f] ?? 0), 0) + (houses?.tiles.includes(t.id) ? share(houses) : 0) + (roads?.tiles.includes(t.id) ? share(roads) : 0) + (bridges?.tiles.some((b) => b.id === t.id) ? share(bridges) : 0);
  }

  /** A vehicle went through a fence: its panels lie down (src/crash/). */
  layBarrier(...gap: Parameters<BarrierLayer['lay']>): void {
    for (const l of this.barrierLayers.values()) l.lay(...gap);
  }
  /** Fences, walls, guard rails, gates (switch `barriers`): solids with the tile, pictures while it is in. */
  private barrierLayers = new Map<string, BarrierLayer>();

  private async fetchSmall(t: Entry, n: number, progress: (bytes: number, label: string) => void, maps?: ReadonlyMap<string, TileData>): Promise<Tile> {
    const { manifest: m, base } = this;
    const data = maps?.get(t.id) ?? ('data.json' in t.files ? ((await get(`${base}/tiles/${t.id}/data.json`)).json() as Promise<TileData>) : null);
    const [ix, iz] = [Math.round(t.x0 / m.tileSize), Math.round(t.z0 / m.tileSize)];
    const tile: Tile = {
      t, stop: null, nearly: false, id: t.id, x0: t.x0, z0: t.z0, ix, iz, n, data: await data, asked: null,
      things: null, props: [],
      jobs: null, solid: false, dressed: false, whole: false, planted: false, grown: false, state: 'out', failed: 0, retryAt: 0, floor: null, light: null, laying: null, root: null, furniture: null, photo: null, surface: null, colours: null, painted: null,
    };
    progress(this.smallBytes(t), 'Karte');
    return tile;
  }

  /** The world has no folder `far/` that fits: works it out now, block by block. */
  private async survey(): Promise<Far> {
    const { manifest: m, base } = this;
    const far = new Far(m.tileSize);
    for await (const t of surveyWorld(m.tiles, m.tileSize, async (id) => ({ ...this.byId.get(id)!, ...(await readSolids(base, m, this.byId.get(id)!.t)) }))) {
      far.add(this.byId.get(t.id)!, t.facts, t.coarse);
      far.ways.set(t.id, t.ways);
    }
    return far;
  }

  /** The kerbs without their jags and the ground laid even: long work, in steps while the files come in. */
  private *levelled(t: Tile, f: NearFiles): Steps<void> {
    const { host, manifest: m } = this;
    mendHeights(t.id, f.heights); // before the streets are laid even on it
    if (isOn('realPavements') && f.road && f.kerbs.length) {
      f.even = yield* EvenKerbs.making(f.kerbs, f.parking ?? [], t.data?.buildings ?? [], { x0: t.x0, z0: t.z0, size: m.tileSize, fixed: fixedBy(t.data) });
      f.kerbs = f.even.kerbs;
      yield;
      f.road.solid = { ...f.road.solid, vertices: f.even.move(f.road.solid.vertices) };
      yield;
    }
    if (isOn('levelStreets') && f.road && t.data && !streetEdit(t.id)) {
      f.levels = yield* Levels.making({ x0: t.x0, z0: t.z0, size: m.tileSize, heights: f.heights.heights, roads: t.data.roads, kerbs: f.kerbs, still: host.openings?.all ?? [], pits: host.openings?.pits });
      f.heights = { ...f.heights, heights: f.levels.heights };
      yield;
      f.road.solid = { ...f.road.solid, vertices: f.levels.lift(f.road.solid.vertices) };
      yield;
    }
    f.ready = true;
  }

  /** The files of a tile are there: its ground is exact and solid from now on. */
  private come(t: Tile, f: NearFiles): void {
    const { host, sink, manifest: m } = this;
    if (!f.ready) atOnce(this.levelled(t, f));
    if (isOn('railedEdges')) {
      const was = { ...f.heights, heights: f.heights.heights.slice() };
      const edge = new FirmEdge({ x0: t.x0, z0: t.z0, size: m.tileSize }, (x, z) => sampleTile(was, x, z));
      keepEdge(t.id, edge);
      if (!edge.empty) {
        f.firm = edge;
        edge.raise(f.heights);
        if (f.road) edge.lift(f.road.solid.vertices);
      }
    }
    // bus shelters have a model of their own: their building goes, also as a solid
    const rings = this.goneIn(t);
    if (f.walls) fitSolids(t.id, f.walls.vertices);
    if (f.walls && rings.length) f.walls.indices = cutOutlines(f.walls.vertices, f.walls.indices, rings);
    const grey = this.slabsIn(t, f);
    if (f.walls && grey.length) f.walls.indices = withoutSlabs(f.walls.vertices, f.walls.indices, grey);
    if (f.walls) liftDecks(t.id, f.walls.vertices);
    f.walls = liftSolids(t.id, f.walls);
    editTile(t.id, f, t.t);
    clearWalls(t.id, f);
    if (isOn('bridgeWater') && f.fences) f.fences = outOfWater(f.fences, t.data?.roads ?? [], t.data?.water ?? [], (x, z) => sampleTile(f.heights, x, z));
    editCanal(t.id, f, t.t);
    editHarbour(t.id, f);
    const across = openTile(t.id, f, t.data);
    if (across.length) {
      if (f.walls) f.walls.indices = cutOutlines(f.walls.vertices, f.walls.indices, across);
      this.shelters.set(t.id, [...this.sheltersIn(t).filter((r) => !across.some((o) => String(o) === String(r))), ...across]);
    }
    if (isOn('houseModels')) clearFronts(f);
    if (f.walls && host.openings) f.walls = host.openings.clearWalls(f.walls, t.x0, t.z0, m.tileSize);
    const land = level.now?.take(f.heights) ?? f.heights;
    host.field.add(land);
    const openings = host.openings?.of(t.x0, t.z0, m.tileSize) ?? [];
    if (f.road && openings.length) f.road.solid = cutTriangles(f.road.solid, openings);
    if (f.road) host.raised.add(f.road.solid, t.id);
    if (f.ways) this.obstacles.addTile(t.x0, t.z0, m.tileSize, f.ways);
    sink.addTile({ id: `${t.id} ground`, x0: t.x0, z0: t.z0, size: m.tileSize, samples: m.samples, heights: land.heights, buildingVertices: null, buildingIndices: null, openings });
    for (const f of this.onKnown) f(t.id);
  }

  /** The ground of the river's tiles follows its level (switch `riverLevel`). */
  private riverGround: RiverGround | null;

  private gone(t: Tile): void {
    const { host, sink } = this;
    host.field.remove(t.x0, t.z0);
    keepEdge(t.id, null);
    level.now?.drop(t);
    host.raised.remove(t.id);
    this.obstacles.removeTile(t.x0, t.z0, this.size);
    sink.removeTile(`${t.id} ground`);
    for (const f of this.onGone) f(t.id);
  }

  /**
   * Ground of a tile that is not read: exact the first time somebody asks (marks and gates are set up once,
   * far from the player), then roughly. On a road the heights are enough for that; beside one there may be a
   * kerb, and the whole tile is read.
   */
  private readonly beyond: GroundAt = (x, z) => {
    const t = this.at(x, z);
    if (!t) return null;
    if (this.flight !== 'ground') return this.far.groundAt(x, z); // in the air nothing waits for a file
    if (t.asked === 'whole') return this.far.groundAt(x, z);
    const road = this.roads.nearestRoad(x, z, { for: 'car', maxDistance: 12 });
    if (!road || road.distance > road.width / 2) {
      t.asked = 'whole';
      this.near.now(t.id);
      return this.host.field.exactAt(x, z);
    }
    if (!t.asked) {
      t.asked = 'heights';
      this.glimpses.add(this.near.heightsNow(t.id));
      if (this.glimpsed.push(t) > GLIMPSES) {
        const old = this.glimpsed.shift()!;
        this.glimpses.remove(old.x0, old.z0);
      }
    }
    return this.glimpses.exactAt(x, z) ?? this.far.groundAt(x, z);
  };

  /** The ground without ever waiting for a file: exact where the squares are read, else rough. For what moves far away. */
  readonly roughAt: GroundAt = (x, z) => this.host.field.exactAt(x, z) ?? this.far.groundAt(x, z);

  /** Props that belong to the world itself. */
  private async props(): Promise<void> {
    const { props } = this.manifest;
    if (!props) return;
    const list = await fetch(`${this.base}/${props}`)
      .then((r) => (r.ok ? (r.json() as Promise<PropInstance[]>) : []))
      .catch(() => [] as PropInstance[]);
    for (const p of Array.isArray(list) ? list : []) this.at(p.x, p.z)?.props.push(p);
  }

  private inGrid(ix: number, iz: number): Tile | null {
    const [i, j] = [ix - this.gx, iz - this.gz];
    return (i >= 0 && j >= 0 && i < this.gw && j < this.gh ? this.grid[j * this.gw + i] : null) ?? null;
  }

  private classesOf(ix: number, iz: number): Uint8Array | null {
    const t = this.inGrid(ix, iz);
    return (t && this.near.get(t.id)?.classes) ?? null;
  }

  /** After a jump the solids of a tile are read at once, its ground classes a moment later. */
  private classesRead(ix: number, iz: number): boolean {
    const t = this.inGrid(ix, iz);
    return !t || !!this.near.get(t.id)?.whole;
  }

  /** Ground class where the classes are not read: whoever looks for a place far away must not land in water. */
  private readonly guessSurface = (x: number, z: number): number =>
    this.at(x, z)?.data?.water.some((w) => w.rings?.[0] && insideRing(x, z, w.rings[0]) && !w.rings.slice(1).some((h) => insideRing(x, z, h))) ? WATER : 0;

  /** What stands in a tile. */
  private makeThings(t: Tile, round: readonly Tile[]): Things {
    const { host } = this;
    const own = plantsAt(t.id);
    return makeThings(
      t.id,
      round.map((o) => ({ id: o.id, x0: o.x0, z0: o.z0, species: o.t.treeSpecies ?? [], data: o.data, near: this.near.get(o.id) ?? null })),
      { size: this.size, vegetation: this.flora, kit: this.dressing !== null, trackside: isOn('trackside'), groundAt: (x, z) => own?.(x, z) ?? level.now?.groundAt(x, z) ?? host.field.groundAt(x, z), standAt: host.standAt, open: this.open, classAt: this.colours.surfaceAt },
    );
  }

  /** Reads what is needed to say what stands in a tile, and says it. */
  private async stock(t: Tile, signal?: AbortSignal): Promise<Things> {
    if (t.things?.whole) return t.things;
    const round = neighbourhood(this.tiles, t, this.size);
    const rest = resting(breathe, signal);
    await until(Promise.all(round.map((o) => (o === t ? this.near.load(o.id) : this.near.load(o.id).catch(() => null)))), signal);
    await rest();
    const things = (t.things = this.makeThings(t, round));
    await rest();
    return things;
  }

  private makeGrid(): void {
    const ix = this.tiles.map((t) => t.ix);
    const iz = this.tiles.map((t) => t.iz);
    [this.gx, this.gz] = [Math.min(...ix), Math.min(...iz)];
    this.gw = Math.max(...ix) - this.gx + 1;
    this.gh = Math.max(...iz) - this.gz + 1;
    this.grid = new Array<Tile | null>(this.gw * this.gh).fill(null);
    for (const t of this.tiles) this.grid[(t.iz - this.gz) * this.gw + t.ix - this.gx] = t;
  }

  /** The tile at a point, loaded or not; null outside the world. */
  private at(x: number, z: number): Tile | null {
    const i = Math.floor(x / this.size) - this.gx;
    const j = Math.floor(z / this.size) - this.gz;
    return i >= 0 && j >= 0 && i < this.gw && j < this.gh ? this.grid[j * this.gw + i]! : null;
  }

  /** Walls along the outline of the world where it is not a rectangle (the four outer sides have theirs). */
  private edgeWalls(b: Bounds, minY: number, maxY: number): BoxCollision[] {
    const out: BoxCollision[] = [];
    const s = this.size;
    for (const t of this.tiles) {
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const [x, z] = [t.x0 + s / 2 + (dx * s) / 2, t.z0 + s / 2 + (dz * s) / 2];
        if (x === b.x0 || x === b.x1 || z === b.z0 || z === b.z1) if ((dx && (x === b.x0 || x === b.x1)) || (dz && (z === b.z0 || z === b.z1))) continue;
        if (this.at(t.x0 + s / 2 + dx * s, t.z0 + s / 2 + dz * s)) continue;
        out.push({ x: x + dx * 1, z: z + dz * 1, y0: minY - 50, y1: maxY + 250, hx: dx ? 2.5 : s / 2 + 5, hz: dz ? 2.5 : s / 2 + 5, rotation: 0 });
      }
    }
    return out;
  }

  // ── what others ask ────────────────────────────────────────────────────────────────
  /** True where the tile is drawn in detail and all its solids are in the physics. */
  isLoaded(x: number, z: number): boolean {
    const t = this.at(x, z);
    return !!t && t.solid && t.state === 'in';
  }

  /** The same with all its details: a light tile has the simple houses only. */
  isFull(x: number, z: number): boolean {
    return this.isLoaded(x, z) && !this.at(x, z)!.light;
  }

  /** Told when the files of a tile are read, a ring ahead of its solids, and when they are forgotten. */
  readonly onKnown: ((id: string) => void)[] = [];
  readonly onGone: ((id: string) => void)[] = [];

  /** Told when all solids of a tile are in the physics, street kit and parked cars included. */
  readonly onSolid: ((tile: Bounds) => void)[] = [];

  /** Are they, for every tile that touches this rectangle? Outside the world there is nothing to wait for. */
  solidIn(b: Bounds): boolean {
    for (let x = Math.floor(b.x0 / this.size); x * this.size <= b.x1; x++) {
      for (let z = Math.floor(b.z0 / this.size); z * this.size <= b.z1; z++) if (this.at((x + 0.5) * this.size, (z + 0.5) * this.size)?.whole === false) return false;
    }
    return true;
  }

  /** Makes the solids round a point at once if they are not there yet. Cheap when they are. */
  readonly secure = (x: number, z: number): void => {
    let made = false;
    for (let k = 0; k < 4; k++) {
      const t = this.at(x + (k & 1 ? MARGIN : -MARGIN), z + (k & 2 ? MARGIN : -MARGIN));
      if (!t || t.solid) continue;
      for (const job of this.solidJobs(t)) job();
      t.solid = true;
      t.jobs = null;
      made = true;
    }
    if (!made) return;
    if (this.running) this.counts.forced++;
    this.sink.refreshQueries();
  };

  /** Tiles somebody will jump to in a moment: read and kept although nobody is near yet. */
  private expected: ReadonlySet<string>[] = [];

  /**
   * Reads the tiles round some points and makes their solids in slices, so that `secure` has nothing left to do
   * when somebody arrives. What it answers with lets go of them again: call it once he is there.
   */
  async prepare(points: readonly { x: number; z: number }[], reach = 2 * MARGIN): Promise<() => void> {
    const tiles = this.tiles.filter((t) => !t.solid && points.some((p) => gap(t, p.x, p.z, this.size) < reach));
    const ids = new Set(tiles.flatMap((t) => neighbourhood(this.tiles, t, this.size).map((o) => o.id)));
    this.expected.push(ids);
    const done = (): void => void (this.expected = this.expected.filter((e) => e !== ids));
    try {
      await Promise.all(tiles.map(async (t) => {
        await this.stock(t);
        await this.makeSolid(t);
      }));
      this.sink.refreshQueries();
    } catch (e) {
      console.warn('world: the place of the jump is made when somebody is there', e);
    }
    return done;
  }

  private awaited(id: string): boolean {
    return this.expected.some((e) => e.has(id));
  }

  /** Are the walls and floors at a point in the physics? */
  isSolid(x: number, z: number): boolean {
    return this.at(x, z)?.solid ?? true;
  }

  /** The tiles that are read, and their place on the map. */
  known(): string[] {
    return this.near.ids();
  }

  boundsOf(id: string): Bounds {
    const t = this.byId.get(id)!;
    return { x0: t.x0, x1: t.x0 + this.size, z0: t.z0, z1: t.z0 + this.size };
  }

  tileAt(x: number, z: number): string | null {
    return this.at(x, z)?.id ?? null;
  }

  stats(): StreamStats {
    return { loaded: [...this.shown], solid: this.tiles.filter((t) => t.solid).map((t) => t.id), coming: (this.coming ?? this.raising)?.id ?? null, going: this.going?.id ?? null, light: this.tiles.filter((t) => t.light).map((t) => t.id), missing: this.missing, leaving: this.leaving, known: this.near.ids().length, ...this.counts };
  }

  // ── once per picture ───────────────────────────────────────────────────────────────
  update(eye: THREE.Vector3): void {
    if (!this.running) return;
    picture();
    this.uploads?.update(this.sink.anchors().every((a) => Math.hypot(a.vx, a.vz) < 3));
    this.eye.x = eye.x;
    this.eye.z = eye.z;
    const now = performance.now();
    const at = this.sink.anchors()[0];
    const jump = isOn('giveUp') && !!at && jumped(this.was, at);
    this.was = at ? { x: at.x, z: at.z } : null;
    if (now - this.lastLook < 250 && !jump) return;
    this.lastLook = now;
    this.look(eye, now);
    this.fillColours();
    if (this.fields && !this.painting && !this.arriving && !jump) {
      const old = this.tiles.filter((t) => t.state === 'in' && t.painted !== null && t.painted !== fieldsShown()).sort((a, b) => gap(a, eye.x, eye.z, this.size) - gap(b, eye.x, eye.z, this.size))[0];
      if (old) void this.repaint(old);
    }
    const { flight, air } = this;
    const who = this.sink.anchors();
    // the camera is as fast as he is, or it would ask for all that lies round him first
    const his = who.find((a) => Math.hypot(a.x - eye.x, a.z - eye.z) < BESIDE_HIM && Math.hypot(a.vx, a.vz) > 1) ?? air;
    [this.eye.vx, this.eye.vz] = this.course ? [his.vx, his.vz] : [0, 0];
    const v = Math.hypot(his.vx, his.vz);
    // in the air there is no road: straight on
    this.way = this.course && v > WAY_FROM ? wayAhead(his, lookAhead(v, this.reach) + this.size, flight === 'ground' ? this.roadNear : undefined) : null;
    // a passenger on a train stands still on his feet and is as fast as the picture he sees
    const carried = his === air && v > COURSE.from && who[0] && Math.hypot(who[0].x - eye.x, who[0].z - eye.z) < BESIDE_HIM && Math.hypot(who[0].vx, who[0].vz) < 1;
    const all: Anchor[] = [...(carried ? [{ ...who[0]!, vx: air.vx, vz: air.vz }, ...who.slice(1)] : who), this.eye].map((a) => (this.way && Math.hypot(a.x - his.x, a.z - his.z) < BESIDE_HIM && Math.hypot(a.vx, a.vz) > WAY_FROM ? { ...a, way: this.way } : a));
    this.arriving ||= jump;
    const anchors = this.counting(all, LEFT.load);
    const staying = this.counting(all, LEFT.drop);
    this.anchorsNow = anchors;
    if (jump) this.leaveBehind(all, staying);
    this.takeBack();
    const up = flight === 'ground' ? [] : footing(this.tiles, air, this.size).filter((t) => t.retryAt <= now);
    const afoot = flight === 'low' ? up.find((t) => !t.solid && t.state === 'out') : undefined;
    if (afoot && !this.footed) void this.foot(afoot);
    if (flight !== 'ground') this.towers ??= new Towers(towersOf(this.mapTiles, this.landmarks.filter((l) => l.skyline).map((l) => ({ name: l.entry.name, x: l.entry.anchor[0], z: l.entry.anchor[2], far: l.far })), this.far.groundAt), this.sink);
    if (this.towers?.update(flight !== 'ground', air.x, air.z, (x, z) => this.isSolid(x, z))) this.sink.refreshQueries();
    if (this.power?.solid.update(true, eye.x, eye.z, this.power.drawn.tooFar)) this.sink.refreshQueries();
    const loaded = new Set(this.tiles.filter((t) => t.state !== 'out').map((t) => t.id));
    // whoever is on a way that is held gets nothing but its tiles, and loses none
    const { quiet, rolls, settled } = this.follow(anchors);
    this.quiet = quiet && !rolls;
    const bound = quiet ? anchors.filter((a) => !this.courses.some((c) => c.holds(a.x, a.z))) : anchors;
    // high in the air nothing is wanted for him; what else stands about (a parked car) keeps its squares
    const looking = flight === 'high' ? bound.filter((a) => Math.hypot(a.x - air.x, a.z - air.z) > WITH_HIM) : bound;
    const first = [...this.held].map((id) => this.byId.get(id)!).filter((t) => t.state === 'out');
    const load = [...new Set([...first, ...toLoad(this.tiles, looking, loaded, this.reach, this.size, this.takes)])].filter((t) => t.retryAt <= now);
    // after a jump the tile he stands on comes first, and alone
    const home = this.at(all[0]!.x, all[0]!.z);
    this.arriving &&= flight === 'ground' && !!home && ((home === this.coming && !this.forKit) || home.state === 'going' || load.includes(home));
    const { arriving } = this;
    if (arriving && load.includes(home!)) load.unshift(...load.splice(load.indexOf(home!), 1));
    tidyLater(arriving && home!.state !== 'going');
    this.missing = load.length + (this.coming ? 1 : 0);
    const wanted = new Set(load.map((t) => t.id));
    for (const id of this.askedAt.keys()) if (!wanted.has(id)) this.askedAt.delete(id);
    for (const id of wanted) if (!this.askedAt.has(id)) this.askedAt.set(id, now);
    this.see(anchors, load);
    if (isOn('giveUp')) this.giveUp([...load, ...up], staying, now);
    const raise = this.toRaise(now);
    if (!this.coming && !this.raising && !afoot && !this.footed) {
      // in the air the solids below go first
      if (raise && !loadsFirst(load, this.seen, this.held, this.size)) void this.raise(raise);
      else if (load[0] && (!arriving || load[0] === home)) void this.load(load[0]);
    }
    const pressing = !!load[0] && needed(load[0], anchors, this.size);
    // just after a quick start or a jump, while nobody is under way yet, the surroundings come in with most of each picture
    const settling = ((isOn('quickStart') && !!load[0] && now - this.begun < SETTLING) || arriving) && anchors.every((a) => Math.hypot(a.vx, a.vz) < 3);
    // houses that are missing are worth less of a picture than ground that is missing
    const driving = flight === 'ground' ? looking : []; // from above the far view fills a gap
    const whole = untilGap(this.tiles, driving, (t) => t.state === 'in' || t.retryAt > now, this.size);
    const ground = pressing ? 0 : untilGap(this.tiles, driving, (t) => t.state === 'in' || !!t.floor || t.retryAt > now, this.size);
    hurry(true, settling ? SETTLE : Math.max(sliceBefore(whole, SOON), sliceBefore(ground)));
    // the ground in the order he gets there, also of a square he leaves before all of it could stand
    if (isOn('groundFirst') && this.running && !afoot && !this.footed && !arriving) this.layAhead(first.length || !this.course ? load : toLay(load, looking, this.reach, this.size), looking);
    const next = arriving ? [] : load.filter((t) => t !== this.coming).slice(0, 1); // the one after it is on its way meanwhile
    const read = new Set([this.coming, this.raising, ...(arriving ? [] : load.slice(0, NEXT))].flatMap((t) => (t ? [t.id] : [])));
    this.houses?.keepAhead(read);
    this.bridges?.keepAhead(read);
    for (const t of next) this.ahead(t);
    const away = quiet && !rolls ? [] : toDrop(this.tiles, staying, new Set(this.tiles.filter((t) => t.state === 'in' && t !== this.raising && !this.held.has(t.id) && !this.bears(t, all)).map((t) => t.id)), this.reach, this.size);
    this.leaving = away.length + this.remains.length + (this.going ? 1 : 0);
    tidyMore((this.going && this.wanted(this.going)) || (arriving && home!.state === 'going') ? HE_IS_BACK : Math.min(4, this.leaving));
    if (!this.going && !arriving && (!quiet || rolls)) {
      const drop = away[0];
      const left = this.remains.shift();
      if (left) void this.takeApart(left);
      else if (drop) void this.drop(drop);
      // solids made in a hurry for somebody who has left again
      else for (const t of this.tiles) if (t.state === 'out' && t.solid && !this.held.has(t.id) && !this.awaited(t.id) && all.every((a) => gap(t, a.x, a.z, this.size) > this.reach.drop)) void this.dissolve(t);
    }
    // a ring of tiles ahead of the loading (at speed what lies on the way) is read and planned; what lies far behind is forgotten
    const { load: near, drop } = this.reach;
    const beside = new Set([...this.held].flatMap((id) => neighbourhood(this.tiles, this.byId.get(id)!, this.size).map((t) => t.id)));
    const ring = [...new Set([...this.held, ...toLoad(this.tiles, looking, NOTHING, { load: this.way ? near : near + this.size, drop }, this.size).map((t) => t.id), ...beside])];
    // a square on its way asks its neighbours for their heights to the end, also when he has jumped away meanwhile
    const busy = new Set([this.coming, this.raising, this.footed, this.laying].flatMap((t) => (t && !t.stop?.signal.aborted ? neighbourhood(this.tiles, t, this.size).map((o) => o.id) : [])));
    const within = (more: number) => (id: string): boolean => {
      const t = this.byId.get(id)!;
      return t.state !== 'out' || t.solid || reading.has(id) || busy.has(id) || this.awaited(id) || all.some((a) => gap(t, a.x, a.z, this.size) < drop + more);
    };
    // what is built next needs its neighbours too: at speed the ring is a strip, and they may lie beside it
    const soon = arriving ? [home!] : load.slice(0, 3);
    const reading = new Set([...soon.flatMap((t) => [t, ...neighbourhood(this.tiles, t, this.size)]).map((t) => t.id), ...(arriving ? [] : ring)]);
    if (isOn('giveUp')) {
      const left = (id: string): boolean => !reading.has(id) && !busy.has(id) && !this.awaited(id) && (arriving || !this.isAgain(`read ${id}`, now)) && passed(this.byId.get(id)!, anchors, { load: drop, drop: drop + 2 * this.size }, this.size);
      this.dressing?.leave(left);
      this.near.giveUp((id) => left(id) && !!this.leftAt.set(`read ${id}`, now));
    }
    for (const id of reading) void this.near.load(id);
    // at speed tiles come in light, and most of them are never raised: their street kit is planned once he is slow again
    this.dressing?.want(this.seen.fast && isOn('lightTiles') ? [...this.held] : [...new Set([...soon.map((t) => t.id), ...(arriving ? [] : ring)])]);
    if (!quiet || rolls) {
      this.near.keep(within(this.size));
      this.dressing?.keep(within(2 * this.size));
    }
    if (!settled && !arriving && !this.markBusy && now - this.begun > 800) void this.landmarkLevels(anchors);
  }

  /** Those whose surroundings count: he, the camera, and what he left standing while he is near it; right after a jump not even that. */
  private counting(all: readonly Anchor[], metres: number): readonly Anchor[] {
    if (!isOn('giveUp')) return all;
    const [him, eye] = [all[0]!, all[all.length - 1]!];
    return [him, ...notLeft(him, all.slice(1, -1), this.arriving ? this.size : metres), eye];
  }

  /** Does something he left stand on this tile? Then it stays as it is, or its walls would be made anew at once. */
  private bears(t: Tile, all: readonly Anchor[]): boolean {
    return all.slice(1, -1).some((a) => gap(t, a.x, a.z, this.size) < MARGIN);
  }

  /** He has jumped: the tiles of the old place leave the picture at once; taking them apart waits. */
  private leaveBehind(all: readonly Anchor[], staying: readonly Anchor[]): void {
    const { raising } = this;
    if (raising && this.nobodyAt(raising, staying)) this.raisingStop?.abort(LEFT_BEHIND);
    const old = this.tiles.filter((t) => t.state === 'in' && t !== this.going && t !== raising && !this.held.has(t.id) && !this.awaited(t.id) && !this.bears(t, all) && this.nobodyAt(t, staying));
    if (!old.length) return;
    for (const t of old) {
      t.state = 'going';
      this.shown.delete(t.id);
      t.root!.visible = false;
    }
    this.remains.push(...old);
    this.changed();
  }

  private nobodyAt(t: Tile, anchors: readonly Anchor[]): boolean {
    return toDrop([t], anchors, new Set([t.id]), this.reach, this.size).length > 0;
  }

  /** He came back before they were taken apart: they are shown again as they were. */
  private takeBack(): void {
    const who = this.counting([...this.sink.anchors(), this.eye], LEFT.drop);
    const back = this.remains.filter((t) => this.held.has(t.id) || !this.nobodyAt(t, who));
    if (!back.length) return;
    this.remains = this.remains.filter((t) => !back.includes(t));
    for (const t of back) {
      t.state = 'in';
      this.shown.add(t.id);
      t.root!.visible = true;
    }
    this.changed();
  }

  private isAgain(what: string, now: number): boolean {
    return now - (this.leftAt.get(what) ?? -Infinity) < AGAIN;
  }

  /** Ends the work on tiles that nobody will get to, at whatever step it is. */
  private giveUp(waiting: readonly Tile[], anchors: readonly Anchor[], now: number): void {
    for (const [what, at] of this.leftAt) if (now - at > AGAIN) this.leftAt.delete(what);
    for (const t of new Set([this.coming, this.laying, this.footed])) {
      if (!t?.stop || t.stop.signal.aborted || this.held.has(t.id) || this.awaited(t.id)) continue;
      if (!givenUp(t, waiting.filter((o) => o !== t), anchors, this.reach, { nearly: t.nearly, again: this.isAgain(t.id, now), high: this.flight === 'high', jumped: this.arriving }, this.size)) continue;
      this.leftAt.set(t.id, now);
      t.stop.abort(LEFT_BEHIND);
    }
    const { marking } = this;
    if (marking && this.leftMark(marking.mark, anchors)) marking.stop.abort(LEFT_BEHIND);
  }

  /** The signal of the try that is under way with a tile, or that begins now. */
  private signalOf(t: Tile): AbortSignal {
    return (t.stop ??= new AbortController()).signal;
  }

  /** Who looks, and how fast he is: what light and full tiles go by. */
  private see(anchors: readonly Anchor[], load: readonly Tile[]): void {
    const him = anchors[0]!;
    const { air, seen } = this;
    const speed = Math.max(Math.hypot(him.vx, him.vz), Math.hypot(air.vx, air.vz));
    this.seen = { near: seen.near, fast: isFast(speed, seen.fast), who: [him, { x: this.eye.x, z: this.eye.z, vx: air.vx, vz: air.vz }] };
    // details are built only as long as he is slow and near
    if (this.raising && !this.raisingNearly && givesUp(this.raising, load, this.seen, this.held, this.size)) this.raisingStop?.abort(LEFT_BEHIND);
  }

  /** Light tiles that may be raised. */
  private lights(): Tile[] {
    return this.tiles.filter((t) => t.light && t.state === 'in' && t !== this.going);
  }

  private toRaise(now: number): Tile | null {
    return nextToRaise(this.lights().filter((t) => t.retryAt <= now), this.seen, this.held, this.size);
  }

  /** Does a tile that is built now come in light? What a race holds is whole, unless it is held as he goes. */
  private comesLight(t: Tile): boolean {
    if (!isOn('lightTiles') || !this.running) return false;
    if (this.held.has(t.id) && !(this.seen.fast && this.courses.some((c) => c.rolls))) return false;
    return levelOf(t, this.seen, this.lights(), this.size) === 'light';
  }

  /** Where the eye is in the air, and how fast it goes. A jump is not a speed, and he may land from it at once. */
  private look(eye: THREE.Vector3, now: number): void {
    const { air } = this;
    const dt = Math.max(0.001, (now - air.at) / 1000);
    air.at = now;
    const [dx, dy, dz] = [eye.x - air.x, eye.y - air.y, eye.z - air.z];
    const jumped = dt > 10 || Math.hypot(dx, dy, dz) > (this.flight === 'ground' ? Math.max(40, 150 * dt) : 400);
    const s = 1 - Math.exp(-dt / 0.4);
    if (jumped) air.vx = air.vy = air.vz = 0;
    else {
      air.vx += (dx / dt - air.vx) * s;
      air.vy += (dy / dt - air.vy) * s;
      air.vz += (dz / dt - air.vz) * s;
    }
    [air.x, air.y, air.z] = [eye.x, eye.y, eye.z];
    const ground = this.far.groundAt(eye.x, eye.z);
    this.flight = ground === null ? 'ground' : flightOf(eye.y - ground, -air.vy, Math.hypot(air.vx, air.vz), this.flight);
    this.overview?.travel(air.vx, air.vz, this.flight !== 'ground');
  }

  private layingAhead = false;

  /** While one tile is built, the ground of the next ones is laid; ground that nobody wants any more goes. */
  private layAhead(load: readonly Tile[], anchors: readonly Anchor[]): void {
    if (this.layingAhead) return;
    const gone = [...this.laid].map((id) => this.byId.get(id)!).find((t) => t.state === 'out' && !t.laying && !load.includes(t) && !floorStays(t, anchors, this.reach, this.size));
    const next = gone ?? nextToLay(load, this.coming);
    if (!next) return;
    this.layingAhead = true;
    const signal = next === gone ? null : this.signalOf(next);
    this.laying = signal && next;
    void (async () => {
      try {
        if (signal) await this.lay(next);
        else await this.clear(next);
      } catch (e) {
        if (!signal?.aborted) this.missed(next, 'has no ground', e);
        // one that is being built already is cleared by whoever builds it
        if (next.state === 'out') await this.clear(next);
      } finally {
        this.laying = null;
        this.layingAhead = false;
      }
    })();
  }

  /** Takes away what there is of a tile that is not in the picture; the next try starts from nothing. */
  private async clear(t: Tile): Promise<void> {
    if (t.state === 'going') return; // somebody else who worked on it does that already
    t.state = 'going';
    await this.free(t).catch((f: unknown) => console.warn(`world: tile ${t.id} not cleared`, f));
    await this.dissolve(t).catch((f: unknown) => console.warn(`world: tile ${t.id} not cleared`, f));
    t.stop = null;
    t.nearly = false;
    t.state = 'out';
    this.changed();
  }

  /** A tile that failed is asked for again, later each time. */
  private missed(t: Tile, what: string, why: unknown): void {
    const wait = retryAfter(++t.failed);
    t.retryAt = performance.now() + wait;
    console.warn(`world: tile ${t.id} ${what} (try ${t.failed}, again in ${wait / 1000} s): ${why instanceof Error ? why.message : String(why)}`);
  }

  /** The solids of one square in slices, ahead of its picture. */
  private async foot(t: Tile): Promise<void> {
    this.footed = t;
    const signal = this.signalOf(t);
    try {
      await this.stock(t, signal);
      await this.makeSolid(t, signal);
      this.sink.refreshQueries();
    } catch (e) {
      if (signal.aborted) {
        this.footed = null; // the next one need not wait until this one is taken apart
        this.lastLook = 0;
        return this.clear(t);
      }
      this.missed(t, 'has no solids', e);
    }
    this.footed = null;
    this.lastLook = Math.min(this.lastLook, performance.now() - 250); // the next one at once
  }

  /** Loads the tiles along a way and keeps them; while one is on it, nothing else comes or goes. */
  keep(points: readonly { x: number; z: number }[], margin: number): Kept {
    const course = new Course(points, margin, this.tiles, this.size);
    this.courses.push(course);
    this.overview?.hold(this.courses.map((c) => (x, z) => c.distance(x, z)), FAR_HOLD);
    this.lastLook = 0;
    return {
      ready: () => (course.ready ||= course.start.every(this.there)),
      release: () => {
        if (!this.courses.includes(course)) return;
        this.courses = this.courses.filter((c) => c !== course);
        this.overview?.hold(this.courses.map((c) => (x, z) => c.distance(x, z)), FAR_HOLD);
        this.lastLook = 0;
      },
    };
  }

  /** In the picture, all its solids too; or it cannot be loaded. */
  private readonly there = (id: string): boolean => (this.byId.get(id)!.state === 'in' && !this.byId.get(id)!.light) || this.byId.get(id)!.failed > 2;

  /** The tiles held for where everybody is now; `quiet`: somebody is on such a way, `settled`: and all of it is there. */
  private follow(anchors: readonly Anchor[]): { quiet: boolean; rolls: boolean; settled: boolean } {
    const held = new Set<string>();
    let quiet = false;
    let settled = false;
    for (const c of this.courses) {
      const tiles = c.held(this.eye.x, this.eye.z);
      for (const id of tiles) held.add(id);
      c.ready ||= c.start.every(this.there);
      c.settled ||= !this.coming && !this.going && !this.markBusy && [...tiles].every(this.there) && (this.overview?.holding() ?? true);
      const on = anchors.some((a) => c.holds(a.x, a.z));
      quiet ||= on;
      settled ||= on && c.settled;
    }
    this.held = held;
    return { quiet, settled, rolls: this.courses.some((c) => c.rolls) };
  }

  /** Grass takes its colour from the tiles round the eye. */
  private fillColours(): void {
    for (const t of this.tiles) {
      if (!t.colours || this.colours.has(t.ix, t.iz)) continue;
      if (!this.colours.free(t.ix, t.iz) && gap(t, this.eye.x, this.eye.z, this.size) > COLOUR_REACH) continue;
      this.colours.put(t.ix, t.iz, t.colours);
      return; // one a time
    }
  }

  /** Metres from the nearest of them, or of the ways that are held, to a landmark. */
  private awayFrom(mark: Landmark, anchors: readonly Anchor[]): number {
    const [x, , z] = mark.entry.anchor;
    return Math.min(...anchors.map((a) => Math.hypot(a.x - x, a.z - z)), ...this.courses.map((c) => c.distance(x, z)));
  }

  /** Who sees landmarks in detail, now. */
  private get sight(): Sight {
    return { who: this.seen.who, y: this.air.y, fast: this.seen.fast, ways: this.courses };
  }

  /** One would be drawn in detail now and is not there yet: a photo waits for it. */
  get markMissing(): boolean {
    return isOn('landmarksBySight') && marksToLoad(this.landmarks, { ...this.sight, fast: true, ways: [] }).length > 0;
  }

  private leftMark(mark: Landmark, anchors: readonly Anchor[]): boolean {
    return isOn('landmarksBySight') ? markLeft(mark, this.sight) : this.awayFrom(mark, anchors) > LANDMARK.drop;
  }

  /** The landmarks in the order in which they are looked at; asked anew after each, because one may take long. */
  private *marksInTurn(): Generator<Landmark> {
    if (!isOn('landmarksBySight')) return yield* this.landmarks;
    const tried = new Set<Landmark>(); // one that failed waits for the next round
    for (;;) {
      yield* this.landmarks.filter((m) => m.detailed && markLeft(m, this.sight));
      const next = marksToLoad(this.landmarks, this.sight).find((m) => !tried.has(m));
      if (!next) return;
      tried.add(next);
      yield next;
    }
  }

  private async landmarkLevels(anchors: readonly Anchor[]): Promise<void> {
    this.markBusy = true;
    const bySight = isOn('landmarksBySight');
    for (const mark of this.marksInTurn()) {
      const now = this.anchorsNow.length ? this.anchorsNow : anchors; // the one before may have taken long
      if (!mark.detailed && (bySight || this.awayFrom(mark, now) < LANDMARK.load)) {
        const before = mark.triangles;
        const stop = new AbortController();
        this.marking = { mark, stop };
        try {
          await mark.loadNear((parts) => until(this.warm(parts), stop.signal).catch((e: unknown) => {
            this.uploads?.forget(parts);
            throw e;
          }), stop.signal);
        } catch (e) {
          if (!stop.signal.aborted) console.warn(`world: detailed ${mark.entry.name} not loaded, the simple one stays`, e);
        }
        this.marking = null;
        this.host.stats.buildingTriangles += mark.triangles - before;
      } else if (mark.detailed && this.leftMark(mark, now)) mark.unloadNear();
    }
    this.markBusy = false;
  }

  private startWorker(n: number): void {
    const worker = (this.workers[n] = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }));
    const asking = (this.asking[n] ??= new Waiting<PictureRequest>((q) => this.workers[n]!.postMessage(q), (q) => this.rankOf(q)));
    asking.clear();
    worker.onmessage = (e: MessageEvent<PictureAnswer>) => {
      this.answered(e.data);
      asking.answered();
    };
    // one that broke down answers nothing any more: a new one, and the tiles that waited are asked for again
    worker.onerror = (e) => {
      console.warn('world: the picture worker broke down, a new one is started', e.message);
      worker.terminate();
      this.startWorker(n);
      for (const ticket of [...this.tickets.keys()]) this.answered({ ticket, error: 'the picture worker broke down' });
    };
  }

  /** What the worker does first: the ground somebody reaches within `WAITED` metres, then what the tile being built waits for, then by the way there. */
  private rankOf(q: PictureRequest): number {
    const t = this.byId.get(q.url.slice(q.url.lastIndexOf('/') + 1));
    if (!this.running || !t) return 0;
    const { coming } = this;
    const waited = !!coming && Math.abs(t.ix - coming.ix) <= 1 && Math.abs(t.iz - coming.iz) <= 1;
    const metres = Math.min(1e5, urgency(t, this.anchorsNow, this.reach, this.size));
    if (!q.classesOnly) return q.streetsOnly ? WAITED : metres;
    return waited ? Math.min(WAITED, metres) : metres + WAITED;
  }

  private answered(a: PictureAnswer): void {
    const take = this.tickets.get(a.ticket);
    if (take) take(a);
    else closeAll(a); // given up meanwhile
    this.tickets.delete(a.ticket);
  }

  // ── one tile in ────────────────────────────────────────────────────────────────────
  /** `signal`: what waits is taken back, what the worker has begun ends there at its next step. */
  private ask(q: Omit<PictureRequest, 'ticket'>, signal?: AbortSignal): Promise<PictureAnswer> {
    if (signal?.aborted) return Promise.reject(signal.reason);
    const ticket = ++this.ticket;
    const n = workerOf(q.url, this.workers.length);
    return new Promise((resolve, reject) => {
      const leave = (): void => {
        clearTimeout(timer);
        this.tickets.delete(ticket);
        if (!this.asking[n]!.take((o) => o.ticket === ticket)) this.workers[n]!.postMessage({ cancel: ticket } satisfies Cancel);
        reject(signal!.reason);
      };
      signal?.addEventListener('abort', leave, { once: true });
      const timer = setTimeout(() => this.answered({ ticket, error: 'the picture worker does not answer' }), WORKER_WAIT);
      this.tickets.set(ticket, (a) => (clearTimeout(timer), signal?.removeEventListener('abort', leave), a.error ? reject(new Error(a.error)) : resolve(a)));
      this.asking[n]!.add({ ...q, url: new URL(q.url, location.href).href, ticket, bundles: this.manifest.bundles && { base: new URL(this.base, location.href).href, spec: this.manifest.bundles } } satisfies PictureRequest);
    });
  }

  /** Laid ground gets straight outlines and one pattern (src/world/ground-plan.ts). */
  private readonly tidy = isOn('realPavements') && isOn('cleanGround');

  /** What the picture worker is asked about the ground of a tile. */
  private planOf(t: Entry): Omit<PlanRequest, 'url'> {
    const on = { tidy: this.tidy, drives: isOn('garageDrives'), even: isOn('realPavements'), ownPaths: isOn('houseModels') ? HOUSES.map((h) => h.instead) : [], crossings: isOn('pavedCrossings'), known: isOn('knownPaving'), land: isOn('streetLand') };
    const { url: _, ...q } = planRequest(new URL(this.base, location.href).href, this.manifest, t, on);
    return { ...q, ...paintOf(t.id), ...(isOn('canalStreet') && CANAL.tiles.includes(t.id) && { pave: { x0: t.x0, z0: t.z0 } }), ...(isOn('bridgeWater') && { wet: { x0: t.x0, z0: t.z0, samples: this.manifest.samples } }), ...(isOn('brookBridges') && { fill: { x0: t.x0, z0: t.z0, samples: this.manifest.samples, open: isOn('brookCrossings') } }), ...(isOn('tunnelLawn') && { lawn: { x0: t.x0, z0: t.z0 } }), ...(isOn('laidPatches') && patchesIn(t.x0, t.z0, this.size).length && { patch: { x0: t.x0, z0: t.z0 } }) };
  }

  /** The join tool's ground plan of a tile, if it was made with what this game asks for. */
  private bakedOf(id: string): Pick<PictureRequest, 'baked'> {
    const { baked } = this.manifest;
    const file = baked && planFile(baked, id, paintOf(id).paint?.ground);
    // baked plans still lay a path to the door of a house that has a model with a path of its own
    const { x0, z0 } = this.byId.get(id)!;
    const ownPath = isOn('houseModels') && HOUSES.some(({ at: [x, , z] }) => x! >= x0 && x! < x0 + this.size && z! >= z0 && z! < z0 + this.size);
    // nor do they know pavements laid by `pavedCrossings` and `knownPaving`
    const fits = file && !ownPath && !isOn('pavedCrossings') && !isOn('knownPaving') && this.tidy === BAKED_SWITCHES.tidy && isOn('garageDrives') === BAKED_SWITCHES.drives && isOn('streetLand') === BAKED_SWITCHES.land;
    return fits ? { baked: new URL(`${this.base}/${baked.path}/${file}`, location.href).href } : {};
  }

  private pictures(t: Tile, signal?: AbortSignal): Promise<PictureAnswer> {
    const fields = this.fields?.inTile(t.x0, t.z0, this.size) ?? [];
    const p = this.ask({ url: `${this.base}/tiles/${t.id}`, surface: 'surface.png' in t.t.files, classesOnly: false, half: this.half, ...this.planOf(t.t), ...this.bakedOf(t.id), ...(fields.length && { farm: { fields, x0: t.x0, z0: t.z0, size: this.size, paint: fieldsShown() } }) }, signal);
    // reported by whoever waits for it; given up, what came is let go of
    p.then((a) => (signal?.aborted ? closeAll(a) : signal?.addEventListener('abort', () => closeAll(a), { once: true })), () => undefined);
    return p;
  }

  /** The streets with their pavements mended: they come with the pictures, or are asked for where the plan was baked. */
  private async streetsFor(t: Tile, pictures: Promise<PictureAnswer>, signal?: AbortSignal): Promise<PictureAnswer['streets']> {
    const p = await pictures.catch(() => null); // told by whoever waits for the pictures
    if (!p?.unmended) return p?.streets;
    try {
      return (await this.ask({ url: `${this.base}/tiles/${t.id}`, surface: false, classesOnly: false, streetsOnly: true, ...this.planOf(t.t) }, signal)).streets;
    } catch (e) {
      if (signal?.aborted) return undefined;
      console.warn(`world: the streets of tile ${t.id} stay as baked: ${e instanceof Error ? e.message : String(e)}`);
      return undefined;
    }
  }

  /** Asks for the large files of a tile at once, so that building it does not wait for one after another. */
  private ahead(t: Tile): void {
    if (this.manifest.houses?.tiles.includes(t.id)) this.houses?.ahead(t.id, this.comesLight(t));
    this.bridges?.ahead(t.id);
  }

  private async load(t: Tile): Promise<void> {
    this.coming = t;
    const t0 = performance.now();
    const signal = this.signalOf(t);
    try {
      await this.bring(t, t.floor ? Promise.resolve(t.floor.pictures) : this.pictures(t, signal), signal);
      const took = performance.now() - t0;
      this.counts.slowestMs = Math.max(this.counts.slowestMs, took);
      this.takes = Math.min(TAKES.most, Math.max(TAKES.least, this.takes + (took / 1000 - this.takes) / 3));
      t.failed = 0;
    } catch (e) {
      if (signal.aborted) {
        // no failure: the next one begins at once, while this one is taken apart
        this.takes = Math.min(TAKES.most, Math.max(this.takes, (performance.now() - t0) / 1000));
        this.coming = null;
        this.lastLook = 0;
      } else {
        this.counts.errors++;
        this.missed(t, 'not loaded', e);
      }
      this.riverGround?.gone(t.id);
      for (const part of [this.streets, this.bridges, this.houses]) if (part) part.into = null;
      await this.clear(t);
    }
    if (this.coming === t) this.coming = null;
  }

  /** Parapets and tunnel walls of a square, smooth to slide along; null = there are none. */
  private async slides(id: string, signal?: AbortSignal): Promise<ReturnType<typeof guardMesh>> {
    const e = this.manifest.structures;
    if (!e?.tiles.includes(id)) return null;
    const r = await fetch(`${this.base}/${e.path}/${id}.json`, signal && { signal });
    if (!r.ok) throw new Error(`structures ${id}: ${r.status}`);
    const { slide } = (await r.json()) as SlideTile;
    return guardMesh(slide.map((s) => s.line), slide);
  }

  /** The pictures of a tile onto the graphics card, and the material of its ground. */
  private async surfaceOf(t: Tile, p: PictureAnswer, signal?: AbortSignal): Promise<Pick<Floor, 'material' | 'farm'>> {
    await nextPicture();
    signal?.throwIfAborted();
    if (p.fieldMap) t.painted = p.painted!;
    const { host } = this;
    const photo = (t.photo = await inStrips(host.renderer, p.photo!, { srgb: true, anisotropy: this.anisotropy }, this.uploads?.room, signal));
    signal?.throwIfAborted();
    if (p.surface) {
      // the grey value IS the class: nearest pixel, no smaller levels, no colour conversion
      const s = this.texture(p.surface);
      s.magFilter = s.minFilter = THREE.NearestFilter;
      s.generateMipmaps = false;
      if (!this.tidy) s.format = THREE.RedFormat; // one number per pixel: a quarter of the room
      t.surface = s;
      await this.uploads?.room(p.surface.width * p.surface.height * 4);
      host.renderer?.initTexture(s);
    }
    const farm = (p.fieldMap && this.fields?.lay(t.x0, t.z0, p.fieldMap)) || null;
    if (farm) {
      t.surface = farm.picture;
      await this.uploads?.room(p.fieldMap!.byteLength);
      host.renderer?.initTexture(farm.picture);
      if (gap(t, this.eye.x, this.eye.z, this.size) < COLOUR_REACH) this.vegetation?.groundChanged();
    }
    t.colours = p.colours ?? null;
    const material = makePhotoMaterial(photo, { detail: true, surface: t.surface, kit: this.kit, fields: farm?.places, tidy: this.tidy });
    material.userData.perTile = true;
    return { material, farm };
  }

  private groundMesh(t: Tile, material: THREE.Material): THREE.Mesh {
    const { host } = this;
    const round = neighbourhood(this.tiles, t, this.size);
    const ground = new THREE.Mesh(buildGroundGeometry(this.near.now(t.id).heights, level.now ? (x, z) => level.now!.groundAt(x, z) ?? host.field.exactAt(x, z) : host.field.exactAt, round.flatMap((o) => o.data?.water ?? []), round.flatMap((o) => o.data?.barriers ?? [])), material);
    if (isOn('railedEdges')) sinkAtEdges(t.id, ground.geometry.getAttribute('position').array as Float32Array);
    ground.name = 'ground';
    ground.userData.shadow = 'receive';
    ground.matrixAutoUpdate = false;
    cutGeometry(ground.geometry, host.openings?.of(t.x0, t.z0, this.size) ?? []);
    return ground;
  }

  /** What a driver needs of a tile, ahead of the rest of it: its ground with the streets as the photo shows them, solid. */
  private lay(t: Tile, pictures?: Promise<PictureAnswer>): Promise<void> {
    return (t.laying ??= (async () => {
      const signal = this.signalOf(t);
      const asked = pictures ?? this.pictures(t, signal);
      await until(this.near.load(t.id), signal);
      const p = await asked;
      const made = await this.surfaceOf(t, p, signal);
      const mesh = this.groundMesh(t, made.material);
      try {
        await (this.uploads ? until(this.uploads.send([mesh], true), signal) : breathe());
        signal.throwIfAborted();
      } catch (e) {
        this.uploads?.forget(mesh);
        mesh.geometry.dispose();
        made.material.dispose();
        throw e;
      }
      t.nearly = true;
      this.host.group.add(mesh);
      t.floor = { pictures: p, mesh, ...made };
      this.tellFar();
      await this.makeSolid(t, signal);
      this.sink.refreshQueries();
      this.laid.add(t.id);
      this.laidAt.set(t.id, performance.now());
      this.changed();
    })().finally(() => (t.laying = null)));
  }

  /** The ground alone goes: the whole tile stands in its place, or nobody wants it any more. */
  private unlay(t: Tile): void {
    if (!t.floor) return;
    this.uploads?.forget(t.floor.mesh);
    t.floor.mesh.removeFromParent();
    t.floor.mesh.geometry.dispose();
    this.laid.delete(t.id);
    t.floor = null;
    this.tellFar(); // in the same picture: the whole tile shows, or the far ground again
  }

  /**
   * Is the tile really in the picture: streets, houses and furniture, all of it on the graphics card? A light tile
   * counts too; `isFull` asks for all details.
   * From the picture on that shows it until the one that takes it away. For the far view and whoever stands in for a tile.
   */
  inPicture(id: string): boolean {
    return this.shown.has(id);
  }

  /** Is there ground to drive on, whole tile or not? */
  isLaid(x: number, z: number): boolean {
    const t = this.at(x, z);
    return !!t && t.solid && (t.state === 'in' || !!t.floor);
  }

  /** The speed (m/s) for somebody driving there: less where the ground straight ahead is not laid yet; Infinity = as he likes. */
  speedFor(a: Anchor): number {
    // along a way that is held only its own tiles come: what lies straight ahead beside it says nothing
    const { way } = this;
    return this.running && way && this.flight === 'ground' && !this.courses.some((c) => c.holds(a.x, a.z)) ? speedTowards({ ...a, way }, this.drivable) : Infinity;
  }

  /** Outside the world, and where a tile cannot be loaded, nobody waits for anything. */
  private readonly drivable = (x: number, z: number): boolean => {
    const t = this.at(x, z);
    return !t || t.failed > 0 || this.isLaid(x, z);
  };

  /** `signal`: ends it at the next step. */
  private async bring(t: Tile, pictures: Promise<PictureAnswer>, signal = this.signalOf(t)): Promise<void> {
    t.state = 'coming';
    const light = this.comesLight(t);
    const times: TileTimes = { id: t.id, asked: this.askedAt.get(t.id) ?? performance.now(), begun: performance.now(), steps: [], ...(light && { light }) };
    const breathe = resting(pause, signal);
    const step = (name: string): void => {
      times.steps.push([name, performance.now()]);
      t.nearly = NEARLY_THERE.has(name);
      signal.throwIfAborted();
    };
    if (this.times.push(times) > 100) this.times.shift();
    this.ahead(t);
    if (isOn('groundFirst') && this.running) {
      if (!t.floor) await this.lay(t, pictures);
      step('floor');
      times.drivable = this.laidAt.get(t.id)! - times.asked;
    }
    const mending = light ? Promise.resolve(undefined) : this.streetsFor(t, t.floor ? Promise.resolve(t.floor.pictures) : pictures, signal);
    const planned = light ? null : this.dressing?.ready(t.id, signal);
    this.roadside?.fetch(t.id, signal)?.catch(() => undefined); // reported by `bring`
    const extras = Promise.all([this.weeds, this.graffiti].map((l) => l?.bring(t.id, signal).catch((e: unknown) => signal.aborted || console.warn(`world: no weeds or paint in ${t.id}`, e))));
    const slides = this.slides(t.id, signal);
    slides.catch(() => undefined); // reported where it is waited for
    const things = await this.stock(t, signal);
    step('files');
    await this.makeSolid(t, signal);
    step('solids');
    const guard = await this.roadside?.solid(t.id);
    if (guard) this.sink.addMesh(t.id, { ...guard, kind: 'rail' });
    const slide = await slides;
    if (slide) this.sink.addMesh(t.id, { ...slide, kind: 'rail' });
    if (this.vegetation && !t.planted) {
      t.planted = true;
      for (let k = 0; k < things.plants.length; k += PLANTS) {
        this.vegetation.plant(t.id, things.plants.slice(k, k + PLANTS));
        await breathe();
      }
      // on its laid ground they are seen from now on, and the far view's trees go
      t.grown = true;
      if (t.floor) this.changed();
    }
    step('plants');
    const p = t.floor?.pictures ?? (await pictures);
    step('pictures');
    const { manifest: m, streets, bridges, houses, host } = this;
    const { material } = t.floor ?? (await this.surfaceOf(t, p, signal));
    const files = this.near.now(t.id); // there since `stock`
    const photo = t.photo!;

    const root = new THREE.Group();
    root.name = `tile ${t.id}`;
    root.visible = false;
    root.matrixAutoUpdate = false;
    t.root = root;
    host.group.add(root); // look.ts makes new materials part of the light while they come in
    // what gives way when the tile is raised lies in a group of its own
    const part = light ? this.partOf(root, 'light') : root;
    const round = neighbourhood(this.tiles, t, m.tileSize);
    const ground = this.groundMesh(t, material);
    this.riverGround?.begin(t.id, ground);
    host.stats.groundTriangles += (m.samples - 1) ** 2 * 2;
    await breathe();
    step('ground picture and mesh');
    if (streets && files.road) {
      const mended = await mending;
      step('streets mended');
      await this.layStreets(t, part, ground, p, mended, light, signal);
      this.vegetation?.layAgain({ x0: t.x0, z0: t.z0, x1: t.x0 + m.tileSize, z1: t.z0 + m.tileSize });
      await breathe();
    }
    step('streets');
    if (isOn('channelEnds')) {
      const cuts = (ground.geometry.userData.waterLevels as WaterLevels | undefined)?.cuts ?? [];
      const ends = channelEnds(round.flatMap((o) => o.data?.water ?? []), cuts, host.field.groundAt, { x0: t.x0, z0: t.z0, size: m.tileSize });
      const walls = channelEndMesh(ends, this.wallMaterial);
      if (walls) root.add(walls);
      if (ends.length) this.sink.addObjects(t.id, [], ends.map(wallOf));
    }
    const levels = (ground.geometry.userData.waterLevels as WaterLevels | undefined)?.level;
    const water = buildWater(ground, files.heights, { id: t.id, sink: this.sink });
    if (water) root.add(water);
    for (const o of crossingMeshes(t.id, files.heights, ground.material as THREE.Material, this.host.night, levels)) root.add(o);
    const railings = crossingBoxes(t.id);
    if (railings.length) this.sink.addObjects(t.id, [], railings);
    const turf = turfOf(t.id, { x0: t.x0, z0: t.z0, size: m.tileSize }, host.field.groundAt);
    if (turf) root.add(still(new THREE.Mesh(turf, ground.material), 'turf behind bank walls', 'receive'));
    const pieces = chunkGround(ground, t.x0, t.z0, m.tileSize);
    this.riverGround?.finish(t.id, ground, pieces, m.samples);
    part.add(pieces);
    await breathe();
    step('water and ground');
    if (bridges) {
      bridges.into = root;
      await bridges.loadTile({ id: t.id, x0: t.x0, z0: t.z0, size: m.tileSize, photo }, streets, [...(host.openings?.clearOf(t.x0, t.z0, m.tileSize) ?? []), ...bridgesGone(t.id)], clearSlope(t.id), signal, (kind) => fabricGone(t.id, kind));
      bridges.into = null;
      this.sink.addObjects(t.id, [], bridges.boxes.get(t.id) ?? []);
      await breathe();
    }
    step('bridges');
    void this.uploads?.send([root]); // on its way while the houses are built; nothing changes these any more
    if (houses && m.houses?.tiles.includes(t.id)) {
      await this.buildHouses(t, houses, part, light, signal);
      if (this.slabsIn(t).length) {
        // they stay when the tile is raised; only the slabs are cut out of either level (`buildHouses`)
        const near = round.flatMap((o) => (o === t ? this.recordsOf(t) : (o.data?.buildings ?? [])));
        const walls = wallsHere({ own: this.recordsOf(t), near, basins: basinsOf(t), gone: partIds(), inTile: (x, z) => x >= t.x0 && x < t.x0 + m.tileSize && z >= t.z0 && z < t.z0 + m.tileSize }, host.field.groundAt);
        await breathe();
        root.add(await paced(drawingWalls(walls, houses.materials), resting(breathe, signal)));
        this.sink.addObjects(t.id, [], wallBoxes(walls));
        await breathe();
      }
    } else if ('buildings.glb' in t.t.files) {
      const b = await loadBuildings(await (await get(`${this.base}/tiles/${t.id}/buildings.glb`, signal)).arrayBuffer(), photo, this.wallMaterial, bridges?.passages);
      for (const o of b.group.children as THREE.Mesh[]) if ((o.material as THREE.Material).name !== this.wallMaterial.name) (o.material as THREE.Material).userData.perTile = true;
      root.add(b.group);
      host.stats.buildingTriangles += b.triangles;
    }
    await breathe();
    this.forKit = true;
    const kit = await Promise.resolve(planned).finally(() => (this.forKit = false));
    if (kit && houses) await this.cutCarports(t, houses, signal);
    step('houses');
    void this.uploads?.send([root]);
    const yards = this.yardsOf(light ? null : t);
    if (things.fences || yards.panels.length) {
      const layer = await drawBarriers([...(things.fences ? [things.fences] : []), yards], dataUrl('/textures/buildings'), this.anisotropy);
      root.add(layer.group);
      this.barrierLayers.set(t.id, layer);
      await breathe();
    }
    step('fences');
    if (host.props) {
      t.furniture = new THREE.Group();
      t.furniture.name = `props ${t.id}`;
      t.furniture.visible = false;
      host.props.group.add(t.furniture);
      await host.props.add(t.id, [...things.props, ...t.props], t.furniture);
    }
    // a tile with bare streets is better than a hole in the world
    if (await planned) await this.dress(t).catch((e: unknown) => console.warn(`world: no street kit in ${t.id}`, e));
    signal.throwIfAborted();
    if (this.roadside?.has(t.id)) {
      const light = await this.roadside.bring(t.id);
      await breathe();
      for (let k = 0; k < light.length; k += OBJECTS) {
        this.sink.addThings(t.id, light.slice(k, k + OBJECTS));
        await breathe();
      }
    }
    step('furniture, kit, signs');
    await extras;
    t.whole = true;
    for (const f of this.onSolid) f({ x0: t.x0, x1: t.x0 + this.size, z0: t.z0, z1: t.z0 + this.size });
    // a carriageway is drawn a little above the ground
    if (!light) await this.dressing?.bring(t.id, this.lift);
    step('kit drawn');
    await until(this.warm(root, t.furniture, this.dressing?.group, this.roadside?.group, this.weeds?.group, this.graffiti?.group), signal); // lists and signs it brought along
    await nextPicture();
    step('shown');

    t.stop = null;
    t.nearly = false;
    t.state = 'in';
    t.things = null;
    root.updateMatrixWorld(true); // once: its parts are shown one by one later, some in the middle of drawing (shown-only.ts)
    root.visible = true;
    t.light = light ? { part, pictures: p, material } : null;
    this.unlay(t);
    if (!light) this.dressing?.reveal(t.id);
    this.roadside?.reveal(t.id);
    this.weeds?.reveal(t.id);
    this.graffiti?.reveal(t.id);
    if (t.furniture) t.furniture.visible = true;
    if (t.colours && this.colours.free(t.ix, t.iz)) this.colours.put(t.ix, t.iz, t.colours);
    this.shown.add(t.id);
    this.changed();
  }

  private partOf(root: THREE.Group, name: string): THREE.Group {
    const part = new THREE.Group();
    part.name = `${root.name} ${name}`;
    part.matrixAutoUpdate = false;
    root.add(part);
    return part;
  }

  /** A carriageway is drawn a little above the ground. */
  private readonly lift = (x: number, z: number): number => (this.streets?.covers(x, z) && this.host.raised.topAt(x, z) === null ? 0.025 : 0);

  /** The streets of a tile into `into`; they take what they cover out of `ground`. */
  private async layStreets(t: Tile, into: THREE.Group, ground: THREE.Mesh, p: PictureAnswer, mended: PictureAnswer['streets'], light: boolean, signal: AbortSignal): Promise<void> {
    const { manifest: m, host, bridges } = this;
    const streets = this.streets!;
    const files = this.near.now(t.id);
    const shore = shoreGeometry(painted(ground, files.heights, t.data?.water ?? []), level.now ? (x, z) => level.now!.groundAt(x, z) ?? host.field.groundAt(x, z) : host.field.groundAt, { x0: t.x0, z0: t.z0, size: m.tileSize });
    const openings = host.openings?.of(t.x0, t.z0, m.tileSize) ?? [];
    const gone = pavingCut(t.id);
    streets.into = into;
    const bare = bareIn(t.id, t.data?.areas ?? []);
    await streets.loadTile({ id: t.id, light, signal, x0: t.x0, z0: t.z0, size: m.tileSize, photo: t.photo!, ground, hide: shownAgain(showBare(mended?.hide ?? files.road!.hide, { x0: t.x0, z0: t.z0, size: m.tileSize }, bare), gone, { x0: t.x0, z0: t.z0, size: m.tileSize, samples: m.samples }), file: mended?.file, bare, openings, pavingCut: gone, rails: t.data?.rails ?? [], groundAt: this.roughAt, roads: t.data?.roads, levels: files.levels, firm: files.firm, even: files.even, drives: p.drives, laid: p.laid && laidIn(p.laid, t.x0, t.z0, m.tileSize), stops: { roads: t.data?.roads ?? [], areas: t.data?.areas ?? [], points: t.data?.points ?? [], trees: files.trees, buildings: t.data?.buildings ?? [], pois: t.data?.pois } }, shore ? [{ geometry: shore, kind: 'path_gravel_edge' }] : [], leaveOut(bridges?.edit(t.id) ?? null, streetEdit(t.id)), host.field.groundAt);
    streets.into = null;
  }

  private async buildHouses(t: Tile, houses: Houses, into: THREE.Group, light: boolean, signal: AbortSignal): Promise<void> {
    houses.into = into;
    const round = neighbourhood(this.tiles, t, this.size);
    await houses.loadTile(t.id, t.data?.buildings, t.data?.roads, { near: round.flatMap((o) => (o === t ? [] : (o.data?.buildings ?? []))), roads: round.flatMap((o) => o.data?.roads ?? []) }, light, signal);
    houses.into = null;
    const rings = [...this.goneIn(t), ...coveredIn(t.id), ...this.host.drawnElsewhere.filter((r) => r.some((v, i) => i % 2 === 0 && v >= t.x0 && v < t.x0 + this.size && r[i + 1]! >= t.z0 && r[i + 1]! < t.z0 + this.size))];
    if (rings.length) await houses.cut(rings, (v, i) => cutOutlines(v, i, rings), (x, z) => rings.some((r) => insideRing(x, z, r)), light ? lightBook(t.id) : t.id, resting(breathe, signal));
    const grey = this.slabsIn(t);
    if (grey.length) await houses.cut(grey, slabCutter(grey), atSlabs(grey), light ? lightBook(t.id) : t.id, resting(breathe, signal));
  }

  /** Where the street kit has a carport, the plain roof on posts goes. */
  private cutCarports(t: Tile, houses: Houses, signal: AbortSignal): Promise<void> {
    const rings = this.dressing!.carportRings(t.id);
    return houses.cutCanopies(rings, otherCanopies(t.data?.buildings ?? [], rings), insideRing, t.id, resting(breathe, signal));
  }

  /** The fences of the gardens that the street kit invents; null = none. */
  private yardsOf(t: Tile | null): ReturnType<typeof planBarriers> {
    return planBarriers({ runs: (t && this.dressing?.gardensIn(t.id)?.runs) ?? [], pieces: [] }, t ? this.over(t, this.host.standAt) : this.host.standAt, this.open);
  }

  /** A light tile gets its details: built beside the light parts, unseen, and changed over in one picture. */
  private async raise(t: Tile): Promise<void> {
    this.raising = t;
    const { part, pictures: p, material } = t.light!;
    const { manifest: m, streets, houses } = this;
    const times: TileTimes = { id: t.id, asked: performance.now(), begun: performance.now(), steps: [], raised: true };
    if (this.times.push(times) > 100) this.times.shift();
    const stop = (this.raisingStop = new AbortController());
    const { signal } = stop;
    this.raisingNearly = false;
    const step = (name: string): void => {
      times.steps.push([name, performance.now()]);
      if (name === 'kit drawn') this.raisingNearly = true; // from there on the rest is quickly done, and only a jump ends it
      signal.throwIfAborted();
    };
    const full = this.partOf(t.root!, 'full');
    full.visible = false;
    const back = this.riverGround?.hold(t.id);
    try {
      const planned = this.dressing?.ready(t.id, signal);
      const mending = this.streetsFor(t, Promise.resolve(p), signal);
      await until(Promise.all(neighbourhood(this.tiles, t, this.size).map((o) => this.near.load(o.id).catch(() => null))), signal);
      step('files');
      const ground = this.groundMesh(t, material);
      this.riverGround?.begin(t.id, ground);
      await breathe();
      if (streets && this.near.now(t.id).road) await this.layStreets(t, full, ground, p, await mending, false, signal);
      const pieces = chunkGround(ground, t.x0, t.z0, m.tileSize);
      this.riverGround?.finish(t.id, ground, pieces, m.samples);
      full.add(pieces);
      await breathe();
      step('streets');
      void this.uploads?.send([full]);
      if (houses && m.houses?.tiles.includes(t.id)) await this.buildHouses(t, houses, full, false, signal);
      if ((await planned) && houses) await this.cutCarports(t, houses, signal);
      step('houses');
      void this.uploads?.send([full]);
      const yards = this.yardsOf(t);
      if (yards.panels.length) {
        const layer = await drawBarriers([yards], dataUrl('/textures/buildings'), this.anisotropy);
        full.add(layer.group);
        this.barrierLayers.set(`${t.id} yards`, layer);
        await breathe();
      }
      step('fences');
      if (await planned) await this.dressing!.bring(t.id, this.lift);
      step('kit drawn');
      await until(this.warm(full, this.dressing?.group), signal);
      step('sent');
      this.raisingStop = null;
      // nobody runs into what he does not see yet: the posts are made solid last
      if (await planned) await this.dress(t).catch((e: unknown) => console.warn(`world: no street kit in ${t.id}`, e));
      await nextPicture();
    } catch (e) {
      if (!signal.aborted) {
        this.counts.errors++;
        this.missed(t, 'stays light', e);
      }
      back?.();
      this.raisingStop = null;
      for (const part of [streets, houses]) if (part) part.into = null;
      this.forgetFull(t.id);
      full.removeFromParent();
      this.raising = null;
      await this.scrap(full);
      return;
    }
    full.visible = true;
    part.removeFromParent();
    this.forgetLight(t.id);
    t.light = null;
    t.failed = 0;
    this.dressing?.reveal(t.id);
    this.vegetation?.layAgain({ x0: t.x0, z0: t.z0, x1: t.x0 + m.tileSize, z1: t.z0 + m.tileSize });
    this.changed();
    for (const f of this.onSolid) f({ x0: t.x0, x1: t.x0 + this.size, z0: t.z0, z1: t.z0 + this.size });
    times.steps.push(['shown', performance.now()]);
    this.raising = null;
    await this.scrap(part); // its materials are the full parts' too
  }

  private forgetLight(id: string): void {
    this.streets?.forget(lightBook(id));
    this.houses?.forget(lightBook(id));
  }

  private forgetFull(id: string): void {
    this.streets?.forget(id);
    this.houses?.forget(id);
    this.dressing?.drop(id);
    this.barrierLayers.delete(`${id} yards`);
  }

  /** The season of the fields has changed: the photo of a tile is written anew into the texture that all of its parts use. */
  private async repaint(t: Tile): Promise<void> {
    this.painting = true;
    try {
      const p = await this.pictures(t);
      const { photo } = t;
      await writeStrips(this.host.renderer, p.photo!, photo, () => t.photo === photo, this.uploads?.room);
      if (t.photo !== photo) return; // dropped meanwhile
      this.fields?.show(t.x0, t.z0);
      if (gap(t, this.eye.x, this.eye.z, this.size) < COLOUR_REACH) this.vegetation?.groundChanged();
      t.painted = p.painted!;
    } catch (e) {
      t.painted = fieldsShown(); // it stays as it is until it comes again
      console.warn(`world: the fields of tile ${t.id} stay as they are`, e);
    } finally {
      this.painting = false;
    }
  }

  private texture(bitmap: ImageBitmap): THREE.Texture {
    const t = new THREE.Texture(bitmap);
    t.flipY = false; // the worker has turned it
    t.needsUpdate = true;
    t.onUpdate = () => bitmap.close();
    return t;
  }

  /** After a tile came or went: plants, landmarks and far view follow in the same picture. */
  private changed(): void {
    const { whole, grown } = nearTiles(this.tiles, this.standby);
    this.shownNumbers.clear();
    for (const t of this.tiles) if (whole.has(t.id) || grown.has(t.id)) this.shownNumbers.add(t.n);
    this.vegetation?.tilesChanged();
    for (const mark of this.landmarks) {
      const t = this.at(mark.entry.anchor[0], mark.entry.anchor[2]);
      mark.group.visible = !mark.replaced && (mark.skyline || (!!t && this.shown.has(t.id)));
    }
    this.tellFar();
  }

  /** The far view hears of the detailed tiles from here only, so that it is never told two different things. */
  private tellFar(): void {
    this.overview?.setNear(nearTiles(this.tiles, this.standby));
  }

  private *solidJobs(t: Tile): Generator<() => void> {
    if (!t.jobs) {
      const { sink } = this;
      // somebody may be here before the files: the tile's own at once, of its neighbours what is there
      const files = this.near.now(t.id);
      t.things ??= this.makeThings(t, neighbourhood(this.tiles, t, this.size));
      const { posts, boxes, keepOut, rails } = t.things;
      const pieces = solidPieces(files.walls, files.road?.solid ?? null);
      t.jobs = [() => sink.openTile(t.id), ...pieces.map((p) => () => sink.addMesh(t.id, p()))];
      for (let k = 0; k < posts.length; k += OBJECTS) t.jobs.push(() => sink.addObjects(t.id, posts.slice(k, k + OBJECTS), []));
      for (let k = 0; k < boxes.length; k += OBJECTS) t.jobs.push(() => sink.addObjects(t.id, [], boxes.slice(k, k + OBJECTS)));
      t.jobs.push(() => sink.addObjects(t.id, [], [], keepOut), () => sink.addRails(t.id, rails));
    }
    for (let job = t.jobs.shift(); job; job = t.jobs?.shift()) yield job;
  }

  /** The solids in slices; `secure` may finish the rest in between. */
  private async makeSolid(t: Tile, signal?: AbortSignal): Promise<void> {
    if (t.solid) return;
    const rest = resting(breathe, signal);
    // with the neighbours read, or the plants at the edge ask for their ground and everything waits for the files
    if (!t.jobs && !t.things) await this.stock(t, signal);
    if (t.solid) return; // `secure` was faster
    for (const job of this.solidJobs(t)) {
      job();
      await rest();
    }
    t.solid = true;
    t.jobs = null;
  }

  /** Buildings that something else stands for: bus shelters, entrances of stations. */
  private goneIn(t: Tile): number[][] {
    return [...this.sheltersIn(t), ...(this.host.openings?.goneOf(t.x0, t.z0, this.size) ?? [])];
  }

  /** Outlines of the survey's walls, which are built as walls instead of slabs (switch `freeWalls`). */
  private slabsIn(t: Tile, f?: NearFiles): (readonly number[])[] {
    return wallsOn() && this.houses ? slabs(this.recordsOf(t, f), partIds(), basinsOf(t)) : [];
  }

  /** The full records of a tile's walls and the houses beside them; `t.data` may come from `far/`, which does not say what belongs to a landmark. */
  private recordsOf(t: Tile, f = this.near.now(t.id)): readonly WallBuilding[] {
    return f.records ?? [];
  }

  /** Outlines of bus shelters that touch a tile, and of other houses that have a model instead. */
  private sheltersIn(t: Tile): number[][] {
    let rings = this.shelters.get(t.id);
    if (!rings) {
      rings = isOn('streetKit') ? touching(sheltersOf(neighbourhood(this.tiles, t, this.size)), t, this.size) : [];
      rings = [...rings, ...housesGone(t.id), ...touching(roofsGone(t.id), t, this.size), ...partsGone(t.id, t.data?.buildings ?? [])];
      this.shelters.set(t.id, rings);
    }
    return rings;
  }

  /** By the solids of a tile: the look-up of its streets. */
  private streetsOver = new WeakMap<object, GroundAt>();
  /** As `standAt` of the host, but over a road tunnel the street above it. For all that is laid onto the street or grows there. */
  private readonly streetAt: GroundAt = (x, z, from) => {
    const t = this.at(x, z);
    const walls = t && this.near.get(t.id)?.walls;
    if (!walls) return this.host.standAt(x, z);
    let over = this.streetsOver.get(walls);
    if (!over) this.streetsOver.set(walls, (over = this.over(t, this.host.standAt)));
    return over(x, z, from);
  };
  private over(t: Tile, groundAt: GroundAt): GroundAt {
    return overTunnels(neighbourhood(this.tiles, t, this.size).map((o) => ({ roads: o.data?.roads ?? [], walls: this.near.get(o.id)?.walls })), groundAt);
  }

  private readonly open = (x: number, z: number): boolean => (this.host.openings?.has(x, z) ?? false) || isDriven(x, z);

  /** Would it come to stand on somebody? Then it stays away for good, drawn and solid. */
  private inTheWay(o: ObjectCollision): boolean {
    if (!this.running) return false;
    const r = CLEAR + (o.shape.kind === 'box' ? Math.max(o.shape.half[0], o.shape.half[2]) : o.shape.radius);
    if (!this.sink.anchors().some((a) => Math.hypot(a.x - o.x, a.z - o.z) < r)) return false;
    this.dressing!.takeCar(o.id);
    return true;
  }

  /** The solids of the street kit and the garden hedges it invents, in slices. */
  private async dress(t: Tile): Promise<void> {
    if (t.dressed) return;
    t.dressed = true;
    const { sink, flora } = this;
    const things = this.dressing!.collisionIn(t.id).filter((o) => !this.inTheWay(o));
    for (let k = 0; k < things.length; k += OBJECTS) {
      sink.addThings(t.id, things.slice(k, k + OBJECTS));
      await breathe();
    }
    const gardens = this.dressing!.gardensIn(t.id);
    if (gardens) {
      const { boxes } = planBarriers({ runs: gardens.runs, pieces: [] }, this.over(t, this.host.standAt), this.open);
      const trees = flora && plantGardens(gardens.plants, flora, this.over(t, this.host.field.groundAt));
      for (let k = 0; k < boxes.length; k += OBJECTS) {
        sink.addObjects(t.id, [], boxes.slice(k, k + OBJECTS));
        await breathe();
      }
      if (trees) {
        sink.addObjects(t.id, trees.posts, [], trees.keepOut);
        this.vegetation?.plant(t.id, trees.placements);
        await breathe();
      }
    }
    const lines = this.dressing!.hedgesIn(t.id);
    if (!flora || !lines.length) return;
    const roads = neighbourhood(this.tiles, t, this.size).flatMap((o) => o.data?.roads ?? []);
    const made = plantHedges(lines, roads, flora, this.over(t, this.host.field.groundAt));
    await breathe();
    for (let k = 0; k < made.boxes.length; k += OBJECTS) {
      sink.addObjects(t.id, [], made.boxes.slice(k, k + OBJECTS));
      await breathe();
    }
    sink.addObjects(t.id, [], [], made.keepOut);
    this.vegetation?.plant(t.id, made.placements);
    await breathe();
  }

  // ── to the graphics card before it is seen ─────────────────────────────────────────
  private async warm(root: THREE.Object3D, ...more: (THREE.Object3D | null | undefined)[]): Promise<void> {
    if (this.uploads) return this.uploads.send([root, ...more]);
    const r = this.host.renderer;
    if (!r) return;
    const meshes: THREE.Mesh[] = [];
    const seen = new Set<THREE.BufferGeometry>();
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || seen.has(m.geometry)) return;
      seen.add(m.geometry);
      meshes.push(m);
    });
    for (const m of meshes) {
      const { visible, frustumCulled, onBeforeRender, onAfterRender } = m;
      const { start, count } = m.geometry.drawRange;
      const target = r.getRenderTarget();
      m.visible = true;
      m.frustumCulled = false;
      m.onBeforeRender = m.onAfterRender = () => undefined;
      m.geometry.setDrawRange(0, 3);
      this.warmScene.children = [m]; // its parent stays as it is
      r.setRenderTarget(this.warmTarget);
      r.render(this.warmScene, this.warmCamera);
      r.setRenderTarget(target);
      this.warmScene.children = [];
      m.geometry.setDrawRange(start, count);
      Object.assign(m, { visible, frustumCulled, onBeforeRender, onAfterRender });
      await breathe();
    }
  }

  // ── one tile out ───────────────────────────────────────────────────────────────────
  private wanted(t: Tile): boolean {
    return this.quiet || this.held.has(t.id) || !this.nobodyAt(t, this.counting([...this.sink.anchors(), this.eye], LEFT.drop));
  }

  private async drop(t: Tile): Promise<void> {
    this.going = t;
    // the far tile must be there first, so that no hole shows
    this.standby.add(t.id);
    this.tellFar();
    const until = performance.now() + 8000;
    while (this.overview && !this.overview.ready(t.id, this.eye.x, this.eye.z) && performance.now() < until) await nextPicture();
    this.standby.delete(t.id);
    if (this.wanted(t)) {
      this.tellFar();
      this.going = null;
      return; // somebody came back
    }
    t.state = 'going';
    this.shown.delete(t.id);
    t.root!.visible = false;
    this.changed();
    await this.takeApart(t);
  }

  /** What is out of the picture already. */
  private async takeApart(t: Tile): Promise<void> {
    this.going = t;
    this.riverGround?.gone(t.id);
    await this.free(t);
    await this.dissolve(t);
    t.state = 'out';
    this.going = null;
  }

  /** Takes the solids of a tile out, in slices. */
  private async dissolve(t: Tile): Promise<void> {
    t.solid = false;
    t.dressed = t.whole = false;
    t.planted = t.grown = false;
    t.jobs = t.things = null;
    this.vegetation?.forest.removeGroup(t.id);
    const more = this.sink.detachTile(t.id);
    while (more(OBJECTS)) await tidy();
  }

  /** Frees everything a tile holds on the graphics card. */
  private async free(t: Tile): Promise<void> {
    const { root, furniture } = t;
    this.forgetFull(t.id);
    this.forgetLight(t.id);
    this.host.props?.forget(t.id);
    this.roadside?.drop(t.id);
    this.weeds?.drop(t.id);
    this.graffiti?.drop(t.id);
    this.barrierLayers.delete(t.id);
    this.colours.release(t.ix, t.iz);
    this.fields?.lift(t.x0, t.z0);
    // a floor whose tile never got as far as a root keeps its material to itself
    if (t.floor && !root) t.floor.material.dispose();
    this.unlay(t);
    if (furniture) this.uploads?.forget(furniture);
    root?.removeFromParent();
    furniture?.removeFromParent();
    const { photo, surface } = t;
    t.root = t.furniture = t.photo = t.surface = t.colours = t.painted = t.light = null;
    const materials = root ? await this.scrap(root) : [];
    for (const o of furniture?.children ?? []) {
      (o as THREE.InstancedMesh).dispose();
      await tidy();
    }
    for (const m of materials) m.dispose();
    await tidy();
    photo?.dispose();
    surface?.dispose();
  }

  /** Frees the shapes below `root` and answers with the materials made for this tile alone. */
  private async scrap(root: THREE.Object3D): Promise<Set<THREE.Material>> {
    this.uploads?.forget(root); // given up or changed over: what still waits does not go up any more
    const materials = new Set<THREE.Material>();
    const meshes: THREE.Mesh[] = [];
    root.traverse((o) => void ((o as THREE.Mesh).isMesh && meshes.push(o as THREE.Mesh)));
    // three.js looks through the states of every geometry in the world when an instanced mesh is disposed of. A
    // geometry's own states it finds at once: so the instances' buffers go with the geometry, that nobody else has.
    const instances = new Map<THREE.BufferGeometry, THREE.InstancedMesh[]>();
    for (const m of meshes) {
      const list = instances.get(m.geometry) ?? [];
      instances.set(m.geometry, list);
      if ((m as THREE.InstancedMesh).isInstancedMesh) list.push(m as THREE.InstancedMesh);
    }
    for (const m of meshes) {
      const g = m.geometry;
      const last = instances.get(g)?.map((i) => [i.instanceMatrix, i.instanceColor]).flat() ?? [];
      instances.delete(g);
      // buffers that other tiles use too must survive
      if (g.index && this.shared.has(g.index)) g.index = null;
      for (const [name, a] of Object.entries(g.attributes)) if (this.shared.has(a)) g.deleteAttribute(name);
      last.forEach((a, i) => a && g.setAttribute(`last${i}`, a));
      g.dispose();
      last.forEach((_, i) => g.deleteAttribute(`last${i}`));
      for (const x of Array.isArray(m.material) ? m.material : [m.material]) if (x.userData.perTile) materials.add(x);
      await tidy();
    }
    return materials;
  }
}
