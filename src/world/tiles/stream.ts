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
// In the air (rules.ts, `flightOf`): high and fast, the far view is enough and nothing comes in. Lower than
// 90 m, or there within 12 s of sinking, the squares below and 8 s ahead get their solids first, in slices.
import { otherCanopies } from '../carports/choose';
import * as THREE from 'three';
import { overTunnels } from '../lids';
import { dataUrl } from '../../core/base';
import type { Bounds, BoxCollision, GroundAt, KeepOut, Manifest, ObjectCollision, PostCollision, TileData } from '../../core/types';
import type { Events } from '../../core/events';
import { isOn } from '../../core/switches';
import type { SolidMesh } from '../../player/physics';
import { loadBuildings } from '../buildings';
import { Bridges, leaveOut } from '../bridges';
import { clearWalls, roofsGone } from '../boulevard/tile';
import { bridgesGone, clearSlope, editTile, housesGone, plantsAt, streetEdit } from '../riverside/tile';
import { Dressing, DressingPlanner, cutOutlines } from '../dressing';
import { neighbourhood } from '../dressing/tile-plan';
import { isDriven, keepDriven } from '../drives/driven';
import { filesOf, findFinished, type Finished } from '../finished';
import { laidIn } from '../ground-picture';
import { EvenKerbs, fixedBy } from '../kerb-line';
import { Levels } from '../levels';
import type { KeepFree } from '../dressing/site';
import { buildGroundGeometry, buildWater, chunkGround, painted } from '../ground';
import { Far, near as touching, sheltersOf, surveyWorld } from '../far';
import { HeightField } from '../heightgrid';
import { Houses, loadHouseMaterials } from '../houses';
import { Landmark } from '../landmarks';
import { Power } from '../power';
import { Overview } from '../overview';
import { makeSkyline } from '../overview/skyline';
import { insideRing } from '../lines';
import { drawBarriers, type BarrierLayer } from '../barriers';
import { planBarriers } from '../barriers/plan';
import type { PropInstance, PropLayer } from '../props';
import { cutGeometry, cutTriangles, type Openings } from '../openings';
import type { RaisedGround } from '../raised';
import { RoadNetwork } from '../roads';
import { Obstacles } from '../routing/obstacles';
import { Streets, shoreGeometry } from '../streets';
import { SURFACE_CLASSES, loadGroundKit, makePhotoMaterial, makeWallMaterial, type GroundKit } from '../surfaces';
import { loadVegetation, Vegetation } from '../vegetation';
import type { VegetationManifest } from '../vegetation/pick-tree';
import { plantGardens, plantHedges } from '../vegetation/plant';
import type { CollisionSink, WorldStats } from '../world';
import { TileColours } from './colours';
import { NearStore, readSolids, type NearFiles } from './near';
import { Course, FAR_HOLD, type Kept } from './course';
import { guardMesh, type SlideTile } from '../motorway/guard';
import { Roadside } from '../motorway/roadside';
import { Graffiti } from '../motorway/graffiti';
import { Weeds } from '../motorway/weeds';
import { breathe, nextPicture, picture, setStreaming } from './pace';
import { inStrips, writeStrips } from './strips';
import { REACH, REACHES, atStart, flightOf, footing, gap, toDrop, toLoad, type Anchor, type Flight, type Reach } from './rules';
import { Fields } from '../fields';
import { fieldsShown } from '../fields/tiles';
import { solidPieces } from './solids';
import { level } from '../../water/level';
import { RiverGround } from '../../water/level/ground';
import { channelEnds, wallOf } from '../../water/channel-ends';
import type { WaterLevels } from '../../water/flat-water';
import { channelEndMesh } from '../channel-ends';
import { readSettings } from '../../core/settings';
import { questionOf, type PlanQuestion } from './plan';
import { makeThings, type Things } from './things';
import { Towers, towersOf } from './towers';
import type { PictureAnswer, PictureRequest } from './worker';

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

interface Tile {
  t: Entry;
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
  state: 'out' | 'coming' | 'in' | 'going';
  failed: number;
  root: THREE.Group | null;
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
  coming: string | null;
  going: string | null;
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

/** How far round a body the solids must be there. */
const MARGIN = 30;
/** Posts and boxes made per slice. */
const OBJECTS = 40;
const WATER = SURFACE_CLASSES.indexOf('water');
const NOTHING: ReadonlySet<string> = new Set();
const LANDMARK = { load: 1200, drop: 1500 };
/** Plants booked per slice. */
const PLANTS = 400;
/** Tiles this near the eye own their place in the picture of ground colours (grass reaches 30 m). */
const COLOUR_REACH = 60;
/** Metres from the eye: what is nearer goes with him in the air, what is farther stands somewhere of its own. */
const WITH_HIM = 500;

function boundsOf(m: Manifest): Bounds {
  const s = m.tileSize;
  return { x0: Math.min(...m.tiles.map((t) => t.x0)), x1: Math.max(...m.tiles.map((t) => t.x0 + s)), z0: Math.min(...m.tiles.map((t) => t.z0)), z1: Math.max(...m.tiles.map((t) => t.z0 + s)) };
}

async function get(url: string): Promise<Response> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status} ${r.statusText}`);
  return r;
}

/** So many tiles ask for their small files at the same time at the start. */
const AT_ONCE = 12;
/** Heights of so many far tiles are kept for the next question. */
const GLIMPSES = 8;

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
  private worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  private tickets = new Map<number, (a: PictureAnswer) => void>();
  private ticket = 0;
  /** Pavements, drives and laid ground worked out before (switch `finishedGround`). */
  private finished: Finished | null = null;
  private shown = new Set<string>();
  private standby = new Set<string>();
  private shownNumbers = new Set<number>();
  private coming: Tile | null = null;
  private going: Tile | null = null;
  private running = false;
  private lastLook = 0;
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
  private leaving = 0;
  /** Ways whose tiles stay (`keep`), and their tiles now. */
  private courses: Course[] = [];
  private held: ReadonlySet<string> = NOTHING;
  /** Somebody is on such a way, and all its tiles fit: nothing leaves. */
  private quiet = false;
  private counts = { forced: 0, slowestMs: 0, startMs: 0, errors: 0 };
  private warmTarget = new THREE.WebGLRenderTarget(1, 1);
  private warmScene = new THREE.Scene();
  private warmCamera = new THREE.PerspectiveCamera();
  private shared: ReadonlySet<unknown> = new Set();
  private anisotropy: number;

  constructor(private base: string, private manifest: Manifest, private host: StreamHost, private sink: TileSink) {
    this.size = manifest.tileSize;
    this.riverGround = level.now && new RiverGround(level.now, sink, (t) => host.openings?.of(t.x0, t.z0, t.size));
    this.anisotropy = Math.min(8, host.renderer?.capabilities.getMaxAnisotropy() ?? 1);
    this.worker.onmessage = (e: MessageEvent<PictureAnswer>) => {
      this.tickets.get(e.data.ticket)?.(e.data);
      this.tickets.delete(e.data.ticket);
    };
    this.warmScene.overrideMaterial = new THREE.MeshBasicMaterial();
    this.warmScene.matrixWorldAutoUpdate = false;
    this.warmCamera.layers.enableAll();
  }

  // ── the start ──────────────────────────────────────────────────────────────────────
  async start(progress: (bytes: number, label: string) => void): Promise<void> {
    const t0 = performance.now();
    const { manifest: m, base, host, sink } = this;
    setStreaming(false);
    // asked for first: what the whole city needs is large, and the rest can load meanwhile
    const survey = Far.read(base, m, get);
    const bridging = m.bridges ? Bridges.create(`${base}/${m.bridges.path}`, m.bridges, dataUrl('/textures/buildings'), this.anisotropy, host.openings?.doors) : null;
    for (const p of [survey, bridging]) p?.catch(() => undefined); // told where they are awaited
    // they were made with all three on
    const ready = isOn('finishedGround') && this.tidy && isOn('garageDrives') && m.houses && m.roads ? findFinished(new URL(base, location.href).href, m) : null;
    const [kit, models] = await Promise.all([
      m.tiles.some((t) => 'surface.png' in t.files)
        ? loadGroundKit(dataUrl('/textures/ground')).catch((e) => {
            console.warn('world: ground materials not loaded, the aerial photo alone is used', e);
            return null;
          })
        : null,
      m.tiles.some((t) => 'trees.bin' in t.files) ? loadVegetation(undefined, this.host.renderer) : null,
    ]);
    this.finished = await ready;
    this.kit = kit;
    this.flora = models?.manifest ?? null;
    const near = atStart(m.tiles, sink.anchors(), this.size).map((t) => t.id);
    this.fields = isOn('fields') && kit ? await Fields.load(host.field.exactAt) : null;
    if (this.fields) host.view.add(this.fields.crops);
    const planner = isOn('streetKit') && m.roads ? new DressingPlanner(base, m, near, host.keepFree, isOn('barriers'), { tiles: m.tiles.filter((t) => streetEdit(t.id)).map((t) => t.id), round: host.openings?.all ?? [] }, this.finished) : null;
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
      classes: async (t) => {
        if (!('surface.png' in t.files)) return null;
        const a = await this.ask({ url: `${base}/tiles/${t.id}`, surface: true, classesOnly: true, ...this.planned(t) });
        keepDriven(t.id, a.drives ?? []);
        return a.classes ?? null;
      },
      come: (id, files) => this.come(this.byId.get(id)!, files),
      gone: (id) => this.gone(this.byId.get(id)!),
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

    // 3. what all tiles share
    this.streets = m.roads && this.kit ? await Streets.create(`${base}/${m.roads.path}`, this.kit) : null;
    if (this.streets) host.group.add(this.streets.group);
    const marks = m.landmarks ?? [];
    const looks = m.houses || marks.length ? await loadHouseMaterials(dataUrl('/textures/buildings'), this.anisotropy) : null;
    if (this.bridges && looks) for (const l of Object.values(looks)) this.bridges.passages.add(l);
    for (const entry of marks) {
      const mark = new Landmark(base, entry, looks!, host.night, this.bridges?.passages);
      await mark.loadFar();
      mark.group.visible = false;
      host.group.add(mark.group);
      this.landmarks.push(mark);
    }
    if (m.structures) {
      // nothing waits for them
      void Power.load(`${base}/${m.structures.path}/power.json`).then((drawn) => {
        this.power = { drawn, solid: new Towers(drawn.solids, this.sink) };
        host.group.add(drawn.group);
        host.followers.push((camera) => drawn.update(camera));
      }).catch((e: unknown) => console.warn('world: no power lines', e));
    }
    if (m.houses) {
      this.houses = new Houses(`${base}/${m.houses.path}`, looks!, this.bridges?.passages);
      this.houses.night = host.night;
      await this.houses.loadKit();
      this.houses.group.name = 'houses';
      host.group.add(this.houses.group);
      this.shared = new Set([...this.houses.kit.values()].flatMap((g) => [g.index, ...Object.values(g.attributes)]));
    }
    if (models) {
      this.vegetation = new Vegetation(models, [], this.colours, this.streetAt, host.sun, (x, z) => this.at(x, z)?.n ?? -1, this.streets?.cover);
      this.vegetation.forest.prepare();
      this.vegetation.forest.shown = this.shownNumbers;
      host.view.add(this.vegetation);
      const v = this.vegetation;
      v.solid = (boxes) => sink.addObstacles('forest floor', boxes);
      host.followers.push((camera) => v.update(camera));
    }

    // 4. the tiles round the player (and round his car, and the saved place)
    const anchors = sink.anchors();
    const first = atStart(this.tiles, anchors, this.size);
    const pictures = new Map(first.map((t) => [t.id, this.pictures(t)] as const));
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
      far.setDetailed(this.shown);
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
      this.half = q.level === 'low';
    });
    setStreaming(true);
    this.begun = performance.now();
    this.running = true;
    this.counts.startMs = this.begun - t0;
  }

  /** Bytes the progress bar has to wait for. */
  startBytes(): number {
    const first = atStart(this.manifest.tiles, this.sink.anchors(), this.size);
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
      t, id: t.id, x0: t.x0, z0: t.z0, ix, iz, n, data: await data, asked: null,
      things: null, props: [],
      jobs: null, solid: false, dressed: false, whole: false, planted: false, state: 'out', failed: 0, root: null, furniture: null, photo: null, surface: null, colours: null, painted: null,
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

  /** The files of a tile are there: its ground is exact and solid from now on. */
  private come(t: Tile, f: NearFiles): void {
    const { host, sink, manifest: m } = this;
    if (isOn('realPavements') && f.road && f.kerbs.length) {
      f.even = new EvenKerbs(f.kerbs, f.parking ?? [], t.data?.buildings ?? [], { x0: t.x0, z0: t.z0, size: m.tileSize, fixed: fixedBy(t.data) });
      f.kerbs = f.even.kerbs;
      f.road.solid = { ...f.road.solid, vertices: f.even.move(f.road.solid.vertices) };
    }
    if (isOn('levelStreets') && f.road && t.data && !streetEdit(t.id)) {
      f.levels = new Levels({ x0: t.x0, z0: t.z0, size: m.tileSize, heights: f.heights.heights, roads: t.data.roads, kerbs: f.kerbs, still: host.openings?.all ?? [] });
      f.heights = { ...f.heights, heights: f.levels.heights };
      f.road.solid = { ...f.road.solid, vertices: f.levels.lift(f.road.solid.vertices) };
    }
    // bus shelters have a model of their own: their building goes, also as a solid
    const rings = this.goneIn(t);
    if (f.walls && rings.length) f.walls.indices = cutOutlines(f.walls.vertices, f.walls.indices, rings);
    editTile(t.id, f, t.t);
    clearWalls(t.id, f);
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
  private async stock(t: Tile): Promise<Things> {
    if (t.things?.whole) return t.things;
    const round = neighbourhood(this.tiles, t, this.size);
    await Promise.all(round.map((o) => (o === t ? this.near.load(o.id) : this.near.load(o.id).catch(() => null))));
    await breathe();
    t.things = this.makeThings(t, round);
    await breathe();
    return t.things;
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
    return { loaded: [...this.shown], solid: this.tiles.filter((t) => t.solid).map((t) => t.id), coming: this.coming?.id ?? null, going: this.going?.id ?? null, missing: this.missing, leaving: this.leaving, known: this.near.ids().length, ...this.counts };
  }

  // ── once per picture ───────────────────────────────────────────────────────────────
  update(eye: THREE.Vector3): void {
    if (!this.running) return;
    picture();
    this.eye.x = eye.x;
    this.eye.z = eye.z;
    const now = performance.now();
    if (now - this.lastLook < 250) return;
    this.lastLook = now;
    this.look(eye, now);
    this.fillColours();
    if (this.fields && !this.painting) {
      const old = this.tiles.filter((t) => t.state === 'in' && t.painted !== null && t.painted !== fieldsShown()).sort((a, b) => gap(a, eye.x, eye.z, this.size) - gap(b, eye.x, eye.z, this.size))[0];
      if (old) void this.repaint(old);
    }
    const anchors = [...this.sink.anchors(), this.eye];
    const { flight, air } = this;
    const up = flight === 'ground' ? [] : footing(this.tiles, air, this.size).filter((t) => t.failed < 3);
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
    const load = [...new Set([...first, ...toLoad(this.tiles, looking, loaded, this.reach, this.size)])].filter((t) => t.failed < 3);
    this.missing = load.length + (this.coming ? 1 : 0);
    if (!this.coming && load[0] && !afoot && !this.footed) void this.load(load[0]); // in the air the solids below go first
    const away = quiet && !rolls ? [] : toDrop(this.tiles, anchors, new Set(this.tiles.filter((t) => t.state === 'in' && !this.held.has(t.id)).map((t) => t.id)), this.reach, this.size);
    this.leaving = away.length + (this.going ? 1 : 0);
    if (!this.going && (!quiet || rolls)) {
      const drop = away[0];
      if (drop) void this.drop(drop);
      // solids made in a hurry for somebody who has left again
      else for (const t of this.tiles) if (t.state === 'out' && t.solid && !this.held.has(t.id) && !this.awaited(t.id) && anchors.every((a) => gap(t, a.x, a.z, this.size) > this.reach.drop)) void this.dissolve(t);
    }
    // a ring of tiles ahead of the loading is read and planned; what lies far behind is forgotten
    const { load: near, drop } = this.reach;
    const beside = new Set([...this.held].flatMap((id) => neighbourhood(this.tiles, this.byId.get(id)!, this.size).map((t) => t.id)));
    const ring = [...new Set([...this.held, ...toLoad(this.tiles, looking, NOTHING, { load: near + this.size, drop }, this.size).map((t) => t.id), ...beside])];
    // a square on its way asks its neighbours for their heights to the end, also when he has jumped away meanwhile
    const busy = new Set([this.coming, this.footed].flatMap((t) => (t ? neighbourhood(this.tiles, t, this.size).map((o) => o.id) : [])));
    const within = (more: number) => (id: string): boolean => {
      const t = this.byId.get(id)!;
      return t.state !== 'out' || t.solid || beside.has(id) || busy.has(id) || this.awaited(id) || anchors.some((a) => gap(t, a.x, a.z, this.size) < drop + more);
    };
    for (const id of ring) void this.near.load(id);
    this.dressing?.want(ring);
    if (!quiet || rolls) {
      this.near.keep(within(this.size));
      this.dressing?.keep(within(2 * this.size));
    }
    if (!settled && !this.markBusy && now - this.begun > 800) void this.landmarkLevels(anchors);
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

  /** The solids of one square in slices, ahead of its picture. */
  private async foot(t: Tile): Promise<void> {
    this.footed = t;
    try {
      await this.stock(t);
      await this.makeSolid(t);
      this.sink.refreshQueries();
    } catch (e) {
      t.failed++;
      console.warn(`world: the solids of tile ${t.id} are not there`, e);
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
  private readonly there = (id: string): boolean => this.byId.get(id)!.state === 'in' || this.byId.get(id)!.failed > 2;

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

  private async landmarkLevels(anchors: readonly Anchor[]): Promise<void> {
    this.markBusy = true;
    for (const mark of this.landmarks) {
      const [x, , z] = mark.entry.anchor;
      const d = Math.min(...anchors.map((a) => Math.hypot(a.x - x, a.z - z)), ...this.courses.map((c) => c.distance(x, z)));
      if (!mark.detailed && d < LANDMARK.load) {
        const before = mark.triangles;
        try {
          await mark.loadNear((parts) => this.warm(parts));
        } catch (e) {
          console.warn(`world: detailed ${mark.entry.name} not loaded, the simple one stays`, e);
        }
        this.host.stats.buildingTriangles += mark.triangles - before;
      } else if (mark.detailed && d > LANDMARK.drop) mark.unloadNear();
    }
    this.markBusy = false;
  }

  // ── one tile in ────────────────────────────────────────────────────────────────────
  private ask(q: Omit<PictureRequest, 'ticket'>): Promise<PictureAnswer> {
    const ticket = ++this.ticket;
    return new Promise((resolve, reject) => {
      this.tickets.set(ticket, (a) => (a.error ? reject(new Error(a.error)) : resolve(a)));
      this.worker.postMessage({ ...q, url: new URL(q.url, location.href).href, ticket } satisfies PictureRequest);
    });
  }

  /** Laid ground gets straight outlines and one pattern (src/world/ground-plan.ts). */
  private readonly tidy = isOn('realPavements') && isOn('cleanGround');

  /** What the worker has to know of a tile for its ground, drives and pavements. */
  private planned(t: Entry): Omit<PlanQuestion, 'url'> {
    return { tidy: this.tidy, ...questionOf(new URL(this.base, location.href).href, this.manifest, t, { tidy: this.tidy, drives: isOn('garageDrives'), even: isOn('realPavements') }), finished: filesOf(this.finished, t.id) };
  }

  private pictures(t: Tile): Promise<PictureAnswer> {
    const fields = this.fields?.inTile(t.x0, t.z0, this.size) ?? [];
    const p = this.ask({ url: `${this.base}/tiles/${t.id}`, surface: 'surface.png' in t.t.files, classesOnly: false, half: this.half, ...this.planned(t.t), ...(fields.length && { farm: { fields, x0: t.x0, z0: t.z0, size: this.size, paint: fieldsShown() } }) });
    p.catch(() => undefined); // reported by whoever waits for it
    return p;
  }

  private async load(t: Tile): Promise<void> {
    this.coming = t;
    const t0 = performance.now();
    try {
      await this.bring(t, this.pictures(t));
      this.counts.slowestMs = Math.max(this.counts.slowestMs, performance.now() - t0);
    } catch (e) {
      this.counts.errors++;
      t.failed++;
      console.warn(`world: tile ${t.id} not loaded`, e);
      await this.free(t);
      t.state = 'out';
    }
    this.coming = null;
  }

  /** Parapets and tunnel walls of a square, smooth to slide along; null = there are none. */
  private async slides(id: string): Promise<ReturnType<typeof guardMesh>> {
    const e = this.manifest.structures;
    if (!e?.tiles.includes(id)) return null;
    const r = await fetch(`${this.base}/${e.path}/${id}.json`);
    if (!r.ok) throw new Error(`structures ${id}: ${r.status}`);
    const { slide } = (await r.json()) as SlideTile;
    return guardMesh(slide.map((s) => s.line), slide);
  }

  private async bring(t: Tile, pictures: Promise<PictureAnswer>): Promise<void> {
    t.state = 'coming';
    const planned = this.dressing?.ready(t.id);
    this.roadside?.fetch(t.id)?.catch(() => undefined); // reported by `bring`
    const extras = Promise.all([this.weeds, this.graffiti].map((l) => l?.bring(t.id).catch((e: unknown) => console.warn(`world: no weeds or paint in ${t.id}`, e))));
    const slides = this.slides(t.id);
    slides.catch(() => undefined); // reported where it is waited for
    const things = await this.stock(t);
    await this.makeSolid(t);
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
    }
    const p = await pictures;
    await nextPicture();
    if (p.fieldMap) t.painted = p.painted!;
    const { manifest: m, streets, bridges, houses, host } = this;
    const files = this.near.now(t.id); // there since `stock`
    const photo = (t.photo = await inStrips(this.host.renderer, p.photo!, { srgb: true, anisotropy: this.anisotropy }));
    if (p.surface) {
      // the grey value IS the class: nearest pixel, no smaller levels, no colour conversion
      const s = this.texture(p.surface);
      s.magFilter = s.minFilter = THREE.NearestFilter;
      s.generateMipmaps = false;
      if (!this.tidy) s.format = THREE.RedFormat; // one number per pixel: a quarter of the room
      t.surface = s;
      host.renderer?.initTexture(s);
    }
    const farm = p.fieldMap && this.fields?.lay(t.x0, t.z0, p.fieldMap);
    if (farm) {
      t.surface = farm.picture;
      host.renderer?.initTexture(farm.picture);
      if (gap(t, this.eye.x, this.eye.z, this.size) < COLOUR_REACH) this.vegetation?.groundChanged();
    }
    t.colours = p.colours ?? null;

    const root = new THREE.Group();
    root.name = `tile ${t.id}`;
    root.visible = false;
    root.matrixAutoUpdate = false;
    t.root = root;
    host.group.add(root); // look.ts makes new materials part of the light while they come in
    const material = makePhotoMaterial(photo, { detail: true, surface: t.surface, kit: this.kit, fields: farm?.places, tidy: this.tidy });
    material.userData.perTile = true;
    const round = neighbourhood(this.tiles, t, m.tileSize);
    const ground = new THREE.Mesh(buildGroundGeometry(files.heights, level.now ? (x, z) => level.now!.groundAt(x, z) ?? host.field.exactAt(x, z) : host.field.exactAt, round.flatMap((o) => o.data?.water ?? []), round.flatMap((o) => o.data?.barriers ?? [])), material);
    this.riverGround?.begin(t.id, ground);
    ground.name = 'ground';
    ground.userData.shadow = 'receive';
    ground.matrixAutoUpdate = false;
    host.stats.groundTriangles += (m.samples - 1) ** 2 * 2;
    await breathe();
    const openings = host.openings?.of(t.x0, t.z0, m.tileSize) ?? [];
    cutGeometry(ground.geometry, openings);
    if (streets && files.road) {
      const shore = shoreGeometry(painted(ground, files.heights, t.data?.water ?? []), level.now ? (x, z) => level.now!.groundAt(x, z) ?? host.field.groundAt(x, z) : host.field.groundAt, { x0: t.x0, z0: t.z0, size: m.tileSize });
      streets.into = root;
      await streets.loadTile({ id: t.id, x0: t.x0, z0: t.z0, size: m.tileSize, photo, ground, hide: p.streets?.hide ?? files.road.hide, file: p.streets?.file, openings, rails: t.data?.rails ?? [], groundAt: this.roughAt, roads: t.data?.roads, levels: files.levels, even: files.even, drives: p.drives, laid: p.laid && laidIn(p.laid, t.x0, t.z0, m.tileSize), stops: { roads: t.data?.roads ?? [], areas: t.data?.areas ?? [], points: t.data?.points ?? [], trees: files.trees, buildings: t.data?.buildings ?? [], pois: t.data?.pois } }, shore ? [{ geometry: shore, kind: 'path_gravel_edge' }] : [], leaveOut(bridges?.edit(t.id) ?? null, streetEdit(t.id)), host.field.groundAt);
      streets.into = null;
      this.vegetation?.layAgain({ x0: t.x0, z0: t.z0, x1: t.x0 + m.tileSize, z1: t.z0 + m.tileSize });
      await breathe();
    }
    if (isOn('channelEnds')) {
      const cuts = (ground.geometry.userData.waterLevels as WaterLevels | undefined)?.cuts ?? [];
      const ends = channelEnds(round.flatMap((o) => o.data?.water ?? []), cuts, host.field.groundAt, { x0: t.x0, z0: t.z0, size: m.tileSize });
      const walls = channelEndMesh(ends, this.wallMaterial);
      if (walls) root.add(walls);
      if (ends.length) this.sink.addObjects(t.id, [], ends.map(wallOf));
    }
    const water = buildWater(ground, files.heights, { id: t.id, sink: this.sink });
    if (water) root.add(water);
    const pieces = chunkGround(ground, t.x0, t.z0, m.tileSize);
    this.riverGround?.finish(t.id, ground, pieces, m.samples);
    root.add(pieces);
    await breathe();
    if (bridges) {
      bridges.into = root;
      await bridges.loadTile({ id: t.id, x0: t.x0, z0: t.z0, size: m.tileSize, photo }, streets, [...(host.openings?.clearOf(t.x0, t.z0, m.tileSize) ?? []), ...bridgesGone(t.id)], clearSlope(t.id));
      bridges.into = null;
      await breathe();
    }
    if (houses && m.houses?.tiles.includes(t.id)) {
      houses.into = root;
      const round = neighbourhood(this.tiles, t, this.size);
      await houses.loadTile(t.id, t.data?.buildings, t.data?.roads, { near: round.flatMap((o) => (o === t ? [] : (o.data?.buildings ?? []))), roads: round.flatMap((o) => o.data?.roads ?? []) });
      houses.into = null;
      const rings = [...this.goneIn(t), ...host.drawnElsewhere.filter((r) => r.some((v, i) => i % 2 === 0 && v >= t.x0 && v < t.x0 + this.size && r[i + 1]! >= t.z0 && r[i + 1]! < t.z0 + this.size))];
      if (rings.length) {
        await houses.cut(rings, (v, i) => cutOutlines(v, i, rings), (x, z) => rings.some((r) => insideRing(x, z, r)), t.id);
      }
    } else if ('buildings.glb' in t.t.files) {
      const b = await loadBuildings(await (await get(`${this.base}/tiles/${t.id}/buildings.glb`)).arrayBuffer(), photo, this.wallMaterial, bridges?.passages);
      for (const o of b.group.children as THREE.Mesh[]) if ((o.material as THREE.Material).name !== this.wallMaterial.name) (o.material as THREE.Material).userData.perTile = true;
      root.add(b.group);
      host.stats.buildingTriangles += b.triangles;
    }
    await breathe();
    if ((await planned) && houses) await houses.cutCanopies(this.dressing!.carportRings(t.id), otherCanopies(t.data?.buildings ?? [], this.dressing!.carportRings(t.id)), insideRing, t.id);
    const yards = planBarriers({ runs: this.dressing?.gardensIn(t.id)?.runs ?? [], pieces: [] }, this.over(t, host.standAt), this.open);
    if (things.fences || yards.panels.length) {
      const layer = await drawBarriers([...(things.fences ? [things.fences] : []), yards], dataUrl('/textures/buildings'), this.anisotropy);
      root.add(layer.group);
      this.barrierLayers.set(t.id, layer);
      await breathe();
    }
    if (host.props) {
      t.furniture = new THREE.Group();
      t.furniture.name = `props ${t.id}`;
      t.furniture.visible = false;
      host.props.group.add(t.furniture);
      await host.props.add(t.id, [...things.props, ...t.props], t.furniture);
    }
    if (await planned) await this.dress(t);
    if (this.roadside?.has(t.id)) {
      const light = await this.roadside.bring(t.id);
      await breathe();
      for (let k = 0; k < light.length; k += OBJECTS) {
        this.sink.addThings(t.id, light.slice(k, k + OBJECTS));
        await breathe();
      }
    }
    await extras;
    t.whole = true;
    for (const f of this.onSolid) f({ x0: t.x0, x1: t.x0 + this.size, z0: t.z0, z1: t.z0 + this.size });
    // a carriageway is drawn a little above the ground
    await this.dressing?.bring(t.id, (x, z) => (streets?.covers(x, z) && host.raised.topAt(x, z) === null ? 0.025 : 0));
    await this.warm(root);
    await nextPicture();

    t.state = 'in';
    t.things = null;
    root.visible = true;
    this.dressing?.reveal(t.id);
    this.roadside?.reveal(t.id);
    this.weeds?.reveal(t.id);
    this.graffiti?.reveal(t.id);
    if (t.furniture) t.furniture.visible = true;
    if (t.colours && this.colours.free(t.ix, t.iz)) this.colours.put(t.ix, t.iz, t.colours);
    this.shown.add(t.id);
    this.changed();
  }

  /** The season of the fields has changed: the photo of a tile is written anew into the texture that all of its parts use. */
  private async repaint(t: Tile): Promise<void> {
    this.painting = true;
    try {
      const p = await this.pictures(t);
      const { photo } = t;
      await writeStrips(this.host.renderer, p.photo!, photo, () => t.photo === photo);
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
    this.shownNumbers.clear();
    for (const t of this.tiles) if (this.shown.has(t.id)) this.shownNumbers.add(t.n);
    if (this.vegetation) this.vegetation.forest.changes++;
    this.vegetation?.forest.refresh();
    for (const mark of this.landmarks) {
      const t = this.at(mark.entry.anchor[0], mark.entry.anchor[2]);
      mark.group.visible = !mark.replaced && (mark.skyline || (!!t && this.shown.has(t.id)));
    }
    this.overview?.setDetailed(this.shown, this.standby);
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
  private async makeSolid(t: Tile): Promise<void> {
    if (t.solid) return;
    for (const job of this.solidJobs(t)) {
      job();
      await breathe();
    }
    t.solid = true;
    t.jobs = null;
  }

  /** Buildings that something else stands for: bus shelters, entrances of stations. */
  private goneIn(t: Tile): number[][] {
    return [...this.sheltersIn(t), ...(this.host.openings?.goneOf(t.x0, t.z0, this.size) ?? [])];
  }

  /** Outlines of bus shelters that touch a tile, and of other houses that have a model instead. */
  private sheltersIn(t: Tile): number[][] {
    let rings = this.shelters.get(t.id);
    if (!rings) {
      rings = isOn('streetKit') ? touching(sheltersOf(neighbourhood(this.tiles, t, this.size)), t, this.size) : [];
      rings = [...rings, ...housesGone(t.id), ...touching(roofsGone(t.id), t, this.size)];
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

  /** The solids of the street kit and the garden hedges it invents, in slices. */
  private async dress(t: Tile): Promise<void> {
    if (t.dressed) return;
    t.dressed = true;
    const { sink, flora } = this;
    const things = this.dressing!.collisionIn(t.id);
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
  private async warm(root: THREE.Object3D): Promise<void> {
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
    return this.quiet || this.held.has(t.id) || toDrop([t], [...this.sink.anchors(), this.eye], new Set([t.id]), this.reach, this.size).length === 0;
  }

  private async drop(t: Tile): Promise<void> {
    this.going = t;
    // the far tile must be there first, so that no hole shows
    this.standby.add(t.id);
    this.overview?.setDetailed(this.shown, this.standby);
    const until = performance.now() + 8000;
    while (this.overview && !this.overview.ready(t.id, this.eye.x, this.eye.z) && performance.now() < until) await nextPicture();
    this.standby.delete(t.id);
    if (this.wanted(t)) {
      this.overview?.setDetailed(this.shown, this.standby);
      this.going = null;
      return; // somebody came back
    }
    t.state = 'going';
    this.shown.delete(t.id);
    t.root!.visible = false;
    this.changed();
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
    t.planted = false;
    t.jobs = t.things = null;
    this.vegetation?.forest.removeGroup(t.id);
    const more = this.sink.detachTile(t.id);
    while (more(OBJECTS)) await breathe();
  }

  /** Frees everything a tile holds on the graphics card. */
  private async free(t: Tile): Promise<void> {
    const { root, furniture } = t;
    this.streets?.forget(t.id);
    this.houses?.forget(t.id);
    this.host.props?.forget(t.id);
    this.dressing?.drop(t.id);
    this.roadside?.drop(t.id);
    this.weeds?.drop(t.id);
    this.graffiti?.drop(t.id);
    this.barrierLayers.delete(t.id);
    this.colours.release(t.ix, t.iz);
    this.fields?.lift(t.x0, t.z0);
    root?.removeFromParent();
    furniture?.removeFromParent();
    const { photo, surface } = t;
    t.root = t.furniture = t.photo = t.surface = t.colours = t.painted = null;
    const materials = new Set<THREE.Material>();
    const meshes: THREE.Mesh[] = [];
    root?.traverse((o) => void ((o as THREE.Mesh).isMesh && meshes.push(o as THREE.Mesh)));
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
      await breathe();
    }
    for (const o of furniture?.children ?? []) (o as THREE.InstancedMesh).dispose();
    for (const m of materials) m.dispose();
    photo?.dispose();
    surface?.dispose();
  }
}
