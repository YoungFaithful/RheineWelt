// Player: owns the physics world and its fixed step, the walker, the car, the camera
// and the input (PLAN.md section 7, rules 7 and 9; docs/contracts/runtime.md).
import { softenArms } from '../people/arms';
import * as THREE from 'three';
import type { Content } from '../core/content';
import { headingToDir } from '../core/coords';
import type { Events } from '../core/events';
import type { Models, PersonModel, VehicleModel } from '../core/models';
import type { SaveService } from '../core/save';
import type { Bounds, BoxCollision, CameraPose, GroundAt, KeepOut, Movement, ObjectCollision, PlayerApi, Staged, PlayerBody, PlayerMode, PlayerSound, PostCollision, RoadApi, TileCollision, Vec3, VehicleGauge, WaterShape } from '../core/types';
import type { Damage } from '../crash/rules';
import { Stored } from '../crash/stored';
import { Astride } from './astride';
import { createBody } from './body';
import { FollowCamera, SENSITIVITY } from './camera';
import { CHASE, Chase } from './chase';
import { Inside, hasSeat } from './inside';
import { seatFov } from './inside/head';
import { ViewMemory, nextView, type ViewName } from './inside/views';
import { readSettings } from '../core/settings';
import { isOn } from '../core/switches';
import { drawVehicle } from '../vehicles/draw';
import { Helicopter } from '../vehicles/helicopter';
import { Aircraft, restOf } from '../vehicles/air/aircraft';
import { AirCamera } from '../vehicles/air/camera';
import { Flying } from '../vehicles/air';
import type { VehicleLook } from '../vehicles/street';
import { doorDistance, kindOf, waysOut, type VehicleGroup, type VehicleKind } from '../vehicles/kinds';
import { live as instruments } from '../vehicles/instruments/live';
import { soundOf } from '../vehicles/sounds';
import { TwoWheeler } from '../vehicles/two-wheeler';
import type { VehicleView } from '../vehicles/view';
import { Water } from '../vehicles/water';
import { isLevelGround, yawQuat, type Car, type CarControls, type CarMoment, type Pose } from './car';
import { Fleet, MOST_CARS, type ParkedCar } from './fleet';
import { floorNear } from './floor';
import { beep } from './horn';
import { Input, type VirtualControls } from './input';
import { tooFastToLeave } from './leaving';
import { crashShake, engineShake, kerbShake, landingShake } from './pad';
import { KerbFeel } from './kerbs';
import { FIXED_DT, G_BUILDING, Physics, initPhysics, type SolidMesh } from './physics';
import { PROFILES, type CarProfile } from './profiles';
import { Walker } from './walker';
import { InTheWater } from '../water';
import type { Lit } from '../world/night/headlight';

export interface PlayerOptions {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  dom: HTMLElement;
  events: Events;
  save: SaveService;
  content: Content;
  /** Height one stands on: terrain or raised pavement (`WorldApi.standAt`). */
  groundAt: GroundAt;
  gripAt?: (x: number, z: number) => number;
  /** What rain and snow leave of it there: 1 = dry. */
  weatherAt?: (x: number, z: number) => number;
  /** Drawn height of a carriageway above the ground physics uses. */
  roadLiftAt?: (x: number, z: number) => number;
  /** Makes sure that the world is solid round a point (tiles that load by distance). */
  secure?: (x: number, z: number) => void;
  /** Are the walls and floors there in the physics? */
  isSolid?: (x: number, z: number) => boolean;
  /** Is there a square of the world at this place, loaded or not? */
  builtAt?: (x: number, z: number) => boolean;
  /** Is there firm ground at the water's level (a jetty), not the water itself? */
  firmAt?: (x: number, z: number) => boolean;
  /** The water of the loaded map, asked for once everything is there: where boats go. */
  waterShapes?: () => WaterShape[];
  models: Models;
}

interface Spot {
  x: number;
  z: number;
  heading: number;
  /** Height of the floor there, where it is not the terrain (a bridge deck, a stair). */
  y?: number;
}

/** Seconds from coming off a two-wheeler to standing again. */
const TUMBLE = 1.7;
/** How each group of vehicles finds its way (src/world/routing/profiles.ts). */
const MOVES: Record<VehicleGroup, Movement> = { car: 'car', cycle: 'bicycle', motorbike: 'car', heavy: 'heavy', boat: 'boat', air: 'fly' };
const EYE = 1.58;
/** R looks for a road this far away … */
const ROAD_REACH = 60;
/** … and when pressed again right after, at least this far from the spot that did not help. */
const ROAD_AGAIN = 8;
const CAM_FOOT = 5.5;
/** Which of the vehicle's views (`kind.camera.views`: three distances, then the driver's) comes first. */
const CAR_VIEW = 1;
/** Degrees the picture opens up at top speed. */
const SPEED_FOV = 9;

/** Something else than his legs moves the figure on foot (flying: src/cheats/flight.ts). It writes `walker.curr` itself. */
export interface Mover {
  /** Instead of `walker.fixedUpdate`. `still`: input is frozen. */
  fixedUpdate(still: boolean, dt: number): void;
  /** After the figure got its place and movement for this picture. */
  render(figure: THREE.Group, dt: number): void;
  /** m/s over ground. */
  speed(): number;
  /** 0..1 for the camera: draws back and opens up. */
  pace(): number;
  /** The way down, as when the player ends it. */
  land(): void;
  /** Ends at once, wherever the figure is put next. */
  stop(): void;
  /** Where a loaded game puts the player: always on the ground. */
  saveSpot(): { x: number; z: number };
  /** Where the figure would come down now. */
  landingSpot(): Vec3;
}

/** Looks on while the player's vehicle moves, and may change what the driver wants (src/crash/). */
export interface Watcher {
  controls(car: Car, wish: CarControls): CarControls;
  /** Around the physics step. */
  before(car: Car, driving: boolean): void;
  after(car: Car): void;
  /** The engine is broken and silent. */
  dead(car: Car): boolean;
}

export class Player implements PlayerApi {
  mode: PlayerMode = 'foot';
  readonly physics: Physics;
  readonly input: Input;
  readonly body: PlayerBody;
  readonly cam: FollowCamera;
  walker: Walker | null = null;
  car: Car | null = null;
  frozen = false;
  /** Steps of physics done since the start (for tests). */
  steps = 0;

  private scene: THREE.Scene;
  private events: Events;
  private save: SaveService;
  private content: Content;
  private groundAt: GroundAt;
  private gripAt: PlayerOptions['gripAt'];
  private weatherAt: PlayerOptions['weatherAt'];
  private roadLiftAt: PlayerOptions['roadLiftAt'];
  private secure: PlayerOptions['secure'];
  private builtAt: PlayerOptions['builtAt'];
  /** Aircraft that stand ready, and their pilot's remarks (src/vehicles/air/). */
  private newAir: () => Flying | null;
  private air: Flying | null = null;
  private isSolid: PlayerOptions['isSolid'];
  /** The helicopter's winch (src/vehicles/air/hoist.ts): around every physics step. */
  hoist: { before(dt: number): void; after(): void; readonly winch: { action(key: string): { hint: string; run: () => void } | null } } | null = null;
  private carLift = 0;
  private walkerLift = 0;
  private roads: RoadApi | null = null;
  private railBarriers: [number, number][][] = [];
  /** Hedges, bollards and the like of the tiles, until the road network has taken them. */
  private tileSolids: { boxes: BoxCollision[]; posts: PostCollision[] } | null = { boxes: [], posts: [] };
  /** Where R put the player last, on a road. */
  private lastRoadSpot: Spot | null = null;
  private bounds: Bounds = { x0: 0, x1: 0, z0: 0, z1: 0 };
  private walkerModel: PersonModel;
  private walkerView: THREE.Group;
  private models: Models;
  /** Which car it is (profiles.ts) and its model; every model is made once and kept. */
  private profile: CarProfile;
  private carView: VehicleView;
  private carViews = new Map<string, VehicleView>();
  /** All other vehicles; the player can get into any of them. */
  private fleet: Fleet;
  private carCount = 0;
  mover: Mover | null = null;
  watcher: Watcher | null = null;
  /** State of the vehicles that are put away. */
  readonly stored = new Stored();
  private water: Water | null = null;
  /** Swimming, cars in the water, boats at their moorings (src/water/). */
  readonly wet: InTheWater;
  /** Kinds whose keys were explained since the start. */
  private helped = new Set<string>();
  private waterShapes: PlayerOptions['waterShapes'];
  /** Coming off a two-wheeler: seconds left, and how the figure rolls on. */
  private tumble: { left: number; vx: number; vz: number } | null = null;
  /** Pushed over (`sitDown`). */
  private sat: { t: number; seconds: number; does: string } | null = null;
  /** His pose on a saddle or at the oars, and getting on and off; null for the placeholder figure. */
  private astride: Astride | null;
  /** The camera's jump between him and a two-wheeler, taken back softly: metres, and radians of yaw and pitch. */
  private camSlip = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 };
  private wheelTurn = 0;
  private lookOut = new THREE.Vector3();
  /** Seconds the walker has been off the ground (for the jump movement). */
  private airTime = 0;
  private wasSeated = false;
  private carId = 'auto-1';
  private running = false;
  private saveTimer = 0;
  private walkerTrail: Spot[] = [];
  private carTrail: Spot[] = [];
  /** Where somebody was put before the ground there was in: `y` as in `Spot`, missing for the topmost street, which is not known yet. */
  private landing: (Spot & { mode: 'foot' | 'car' }) | null = null;
  private lastCarHeading = 0;
  private lastCarVel = { x: 0, y: 0, z: 0 };
  private lastRecoveries = 0;
  private gaugeShown = false;
  private airTop: number | null = null;
  /** On foot: through the eyes. In the car: index into the kind's views. */
  private firstPerson = false;
  private carViewIndex: number = CAR_VIEW;
  private runFactor = 1;
  /** An arcade has the input: nobody walks or drives. */
  private arcade = false;
  private fired = false;
  private pose: CameraPose | null = null;
  private worldFov: number;
  /** The free-roam game: how much more the camera shows speed. 0 = as always, 1 = a racing game, 2 = nitro blows. */
  rush = 0;
  /** Moves the camera after it got its place behind the car (the side view of a jump, src/game/street/stunts/). */
  shot: ((camera: THREE.PerspectiveCamera, car: THREE.Vector3) => void) | null = null;
  private rushNow = 0;
  private rushTime = 0;
  /** The computer asks for calm pictures. */
  private calm = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  /** The camera's answer to speed, gas and brake; null = the still one (switch `liveCamera`). */
  private chase = isOn('liveCamera') && !this.calm ? new Chase() : null;
  private airView = isOn('heliCamera') ? new AirCamera() : null;
  /** Views from closer by and from the driver's seat (switch `insideViews`); null = the four of the vehicle's kind. */
  private views = isOn('insideViews') ? new ViewMemory() : null;
  private inside = this.views ? new Inside(this.calm) : null;
  private kerbs = isOn('kerbs') ? new KerbFeel() : null;
  private pos: Vec3 = { x: 0, y: 0, z: 0 };

  static async create(o: PlayerOptions): Promise<Player> {
    await initPhysics();
    return new Player(o);
  }

  private constructor(o: PlayerOptions) {
    this.scene = o.scene;
    this.events = o.events;
    this.save = o.save;
    this.content = o.content;
    this.groundAt = o.groundAt;
    this.isSolid = o.isSolid;
    this.gripAt = o.gripAt;
    this.weatherAt = o.weatherAt;
    this.roadLiftAt = o.roadLiftAt;
    this.secure = o.secure;
    this.fleet = new Fleet((x, z) => this.roadLiftAt?.(x, z) ?? 0, o.isSolid, (car) => {
      const [s, p] = [car.safe, car.position()];
      const floor = s.y ?? this.groundAt(s.x, s.z);
      if (floor !== null && Math.hypot(p.x - s.x, p.z - s.z) < 1 && Math.abs(p.y - car.rideHeight - floor) > 1.5) car.placeUpright(s.x, s.z, s.heading, s.y);
    });
    this.physics = new Physics();
    const harbour = {
      has: (id: string) => id === this.carId || !!this.fleet.get(id),
      add: (kind: string, spot: Spot, id: string) => void this.addCar(kind, spot, id, true),
      remove: (id: string) => void (this.fleet.get(id)?.guest && this.fleet.remove(id)),
      ready: (x: number, z: number) => (o.isSolid?.(x, z) ?? true) && this.groundAt(x, z) !== null,
    };
    this.newAir = () => (isOn('fliegen') ? new Flying(harbour, o.events) : null);
    this.builtAt = o.builtAt;
    this.wet = new InTheWater({
      water: () => this.waters(), groundAt: o.groundAt, bounds: () => this.bounds, firmAt: o.firmAt, events: o.events,
      harbour,
    });
    this.body = createBody(this.physics);
    this.input = new Input(o.dom, o.events);
    this.cam = new FollowCamera(o.camera, this.physics, o.groundAt);
    this.worldFov = o.camera.fov;

    // models by file (public/models/manifest.json), placeholders until a file is there
    this.walkerModel = o.models.person('player', 0x2f6fb5);
    this.walkerView = this.walkerModel.root;
    this.walkerView.visible = false;
    this.astride = this.walkerModel.figure ? new Astride(this.walkerModel.figure) : null;
    const v = o.content.config.vehicles[0];
    this.models = o.models;
    this.waterShapes = o.waterShapes;
    this.profile = kindOf(v?.model).profile;
    this.carView = this.viewOf(this.profile);
    this.scene.add(this.walkerView);

    this.input.takesKeys = () => this.running;
    this.input.wantsLock = () => this.running;
    this.input.context = () => (this.frozen ? 'menu' : this.arcade ? 'arcade' : 'world');
    const interact = (): void => {
      if (!this.running) return;
      this.events.emit('interact', { ...this.getPosition(), mode: this.mode, frozen: this.frozen });
    };
    const decline = (): void => {
      if (this.running) this.events.emit('input.decline', {});
    };
    const menu = (dir: -1 | 1): void => {
      if (this.running && this.frozen) this.events.emit('input.menu', { dir });
    };
    this.input.onAction('interact', interact);
    this.input.onAction('menuConfirm', interact); // Game knows from `frozen` that it answers a dialogue or a list
    this.input.onAction('decline', decline);
    this.input.onAction('menuBack', decline);
    this.input.onAction('menuUp', () => menu(-1));
    this.input.onAction('menuDown', () => menu(1));
    this.input.onAction('bag', () => {
      if (this.running) this.events.emit('input.bag', {});
    });
    this.input.onAction('map', () => {
      if (this.running && !this.arcade) this.events.emit('map.toggle', {});
    });
    this.input.onAction('fire', () => (this.fired = this.arcade));
    this.input.onAction('recover', () => this.recover());
    this.input.onAction('camera', () => this.changeView());
    this.input.onAction('horn', () => {
      beep();
      if (this.running) this.events.emit('player.horn', {});
    });
    this.input.padContext = () => (!this.running ? 'menu' : this.frozen ? 'dialogue' : this.arcade ? 'arcade' : this.mode === 'car' ? this.kind.pad : 'foot');

    this.events.on('input.freeze', ({ frozen }) => (this.frozen = frozen));
    this.events.on('game.paused', ({ paused }) => {
      this.running = !paused && this.walker !== null;
      if (paused) {
        this.input.releaseLock();
        this.writeSave();
      } else {
        this.input.requestLock();
      }
    });
  }

  // ---------------------------------------------------------------- collision from World
  addTile(tile: TileCollision): void {
    this.physics.addTile(tile);
    this.tileSolids?.boxes.push(...(tile.boxes ?? []));
    this.tileSolids?.posts.push(...(tile.posts ?? []));
  }

  removeTile(id: string): void {
    this.physics.removeTile(id);
  }

  openTile(id: string): void {
    this.physics.openTile(id);
  }

  addRails(id: string, loops: [number, number][][]): void {
    this.physics.addBarriers(id, loops, this.groundAt);
  }

  addMesh(id: string, m: SolidMesh): void {
    this.physics.addMesh(id, m);
  }

  addObjects(id: string, posts: readonly PostCollision[], boxes: readonly BoxCollision[], keepOut?: KeepOut[]): void {
    this.physics.addObjects(id, posts, boxes);
    if (keepOut) this.physics.foliage.add(id, keepOut);
  }

  addThings(id: string, objects: readonly ObjectCollision[]): void {
    this.physics.addThings(id, objects);
  }

  /** Takes a tile out of the physics: at once out of the books, its solids in portions by the returned function (true = more to do). */
  detachTile(id: string): (n: number) => boolean {
    const list = this.physics.detachTile(id);
    return (n) => {
      this.physics.discard(list, n);
      return list.length > 0;
    };
  }

  refreshQueries(): void {
    this.physics.refreshQueries();
  }

  /** Where there must be ground: the player and his car; before the start, where they will stand. */
  anchors(): { x: number; z: number; vx: number; vz: number }[] {
    if (this.walker && this.car) {
      const v = this.car.body.linvel();
      const c = this.car.position();
      const car = { x: c.x, z: c.z, vx: v.x, vz: v.z };
      return this.mode === 'car' ? [car] : [{ x: this.walker.curr.x, z: this.walker.curr.z, vx: 0, vz: 0 }, car];
    }
    const saved = this.save.get('player');
    const start = this.content.place(this.content.config.startPlace);
    const v = this.content.config.vehicles[0];
    const spots: ({ x: number; z: number } | undefined | null)[] = [start, v && this.content.place(v.place), saved, saved?.vehicles?.[saved.vehicle ?? this.carId]];
    return spots.flatMap((s) => (s && Number.isFinite(s.x) && Number.isFinite(s.z) ? [{ x: s.x, z: s.z, vx: 0, vz: 0 }] : []));
  }

  addObstacles(id: string, boxes: readonly BoxCollision[]): void {
    this.physics.addObstacles(id, boxes);
  }

  setRoads(roads: RoadApi, railBarriers: [number, number][][]): void {
    this.roads = roads;
    this.railBarriers = railBarriers;
  }

  /** The real streets as World gave them; null before that. */
  get roadNetwork(): RoadApi | null {
    return this.roads;
  }

  setBounds(bounds: Bounds, minY: number, maxY: number): void {
    this.bounds = bounds;
    this.roads?.addSolids?.({ boxes: [], posts: [], ...this.tileSolids, bounds });
    this.tileSolids = null;
    this.physics.setBounds(bounds, minY, maxY);
    // World calls this after all tiles are loaded, so groundAt knows the heights here
    this.physics.setBarriers([...this.content.barriers.map((b) => b.points), ...this.railBarriers], this.groundAt);
  }

  // ---------------------------------------------------------------- start
  /** Puts walker and car into the world. Call after `area.ready`. */
  spawn(fresh: boolean): void {
    this.mover?.stop();
    this.wet.again();
    this.air = this.newAir();
    for (const c of [...this.fleet.list]) this.fleet.remove(c.id);
    const start = this.content.place(this.content.config.startPlace);
    const v = this.content.config.vehicles[0];
    const park = v ? this.content.place(v.place) : start;
    if (v) this.carId = v.id;
    const saved = fresh ? null : this.save.get('player');
    if (saved?.vehicle && saved.vehicles?.[saved.vehicle]) this.carId = saved.vehicle;
    this.setProfile(kindOf(saved?.vehicles?.[this.carId]?.profile ?? v?.model).profile);
    const inArea = (s: { x: number; z: number } | undefined | null): s is Spot => !!s && this.groundAt(s.x, s.z) !== null;
    for (const s of [start, park, saved, saved?.vehicles?.[this.carId]]) if (s) this.secure?.(s.x, s.z);

    // a car saved inside a closed barrier (before the barrier existed) goes back to its parking place
    const savedCar = saved?.vehicles?.[this.carId];
    const carSpot: Spot = inArea(savedCar) && !this.physics.insideBarrier(savedCar.x, savedCar.z) ? savedCar : { x: park.x, z: park.z, heading: park.heading };
    const meSpot: Spot = inArea(saved) ? { x: saved.x, z: saved.z, heading: saved.heading, ...(saved.y !== undefined && { y: saved.y }) } : { x: start.x, z: start.z, heading: start.heading };

    this.stored.load(saved);
    this.buildCar(carSpot);
    this.car!.look = savedCar?.look ?? null;
    for (const [id, s] of Object.entries(saved?.vehicles ?? {})) if (id !== this.carId && inArea(s)) this.lookOf(this.addCar(s.profile ?? '', s, id), s.look ?? null);
    for (const p of [...Object.values(PROFILES), kindOf('bicycle').profile, kindOf('van').profile]) this.viewOf(p); // loaded now, so that a swap shows the car at once
    this.walker ??= new Walker(this.physics, this.groundAt, () => this.bounds, meSpot.x, meSpot.z, meSpot.heading);
    this.walker.place(meSpot.x, meSpot.z, meSpot.heading, meSpot.y);

    this.mode = 'foot';
    this.walker.setEnabled(true);
    this.walkerTrail = [];
    this.carTrail = [];
    this.cam.yaw = meSpot.heading;
    this.cam.pitch = 0.2;
    this.cam.distance = CAM_FOOT;
    this.firstPerson = false;
    this.carViewIndex = CAR_VIEW;
    this.walkerView.visible = true;
    this.carView.root.visible = true;
    this.lastCarHeading = this.car!.heading();
    if (saved?.mode === 'car' && inArea(saved)) this.enterVehicle(true);
    // let the car settle on its springs before the first picture
    for (let i = 0; i < 30; i++) this.fixedUpdate(FIXED_DT, true);
    this.running = true;
    this.render(1, 0, true);
  }

  // ---------------------------------------------------------------- which car it is
  private get kind(): VehicleKind {
    return kindOf(this.profile.id);
  }

  private viewOf(p: CarProfile): VehicleView {
    let view = this.carViews.get(p.id);
    if (!view) {
      view = kindOf(p.id).view(this.models);
      view.root.visible = false;
      this.scene.add(view.root);
      this.carViews.set(p.id, view);
    }
    return view;
  }

  private setProfile(p: CarProfile): void {
    if (p === this.profile) return;
    this.profile = p;
    this.carView.root.visible = false;
    this.carView = this.viewOf(p);
  }

  /** The water of the map; read once, when the first vehicle is made. */
  waters(): Water {
    return (this.water ??= new Water(this.waterShapes?.() ?? []));
  }

  /** A new vehicle of any kind at this spot. */
  private makeCar(profile: CarProfile, spot: Spot): Car {
    const car = kindOf(profile.id).make({ physics: this.physics, groundAt: this.groundAt, water: () => this.waters(), bounds: () => this.bounds, builtAt: this.builtAt }, spot.x, spot.z, spot.heading);
    if (this.gripAt) car.gripAt = this.gripAt;
    if (this.weatherAt) car.weatherAt = this.weatherAt;
    if (spot.y !== undefined) {
      car.placeUpright(spot.x, spot.z, spot.heading, spot.y);
      car.safe = { x: spot.x, z: spot.z, heading: spot.heading, y: spot.y };
      car.recoveries = 0;
    }
    return car;
  }

  /** The player's vehicle, new at this spot. */
  private buildCar(spot: Spot): void {
    this.secure?.(spot.x, spot.z);
    this.car?.dispose();
    this.car = this.makeCar(this.profile, spot);
    this.car.damage = this.stored.take(this.carId);
    this.carTrail = [];
    this.lastCarHeading = spot.heading;
    this.lastCarVel = { x: 0, y: 0, z: 0 };
    this.lastRecoveries = 0;
  }

  /**
   * Swaps the player's vehicle for another kind (id in src/vehicles/kinds.ts), at `spot` or where it stands now.
   * A player at the wheel stays there; the other vehicles are not touched.
   */
  swapCar(kind: string, spot?: Spot): boolean {
    if (!this.car || !this.walker) return false;
    const at = this.car.position();
    const to = spot ?? { x: at.x, z: at.z, heading: this.car.heading(), y: at.y - this.car.rideHeight };
    this.setProfile(kindOf(kind).profile);
    this.stored.put(this.carId, this.car.damage); // the same id, so the same state
    this.buildCar(to);
    if (this.mode === 'car') this.applyView();
    this.writeSave();
    this.render(1, 0, true);
    return true;
  }

  /** One more vehicle in the world (id in src/vehicles/kinds.ts), parked. Returns its id. The spot must be free (src/cheats/spots.ts). */
  addCar(kind: string, spot: Spot, id?: string, guest = false): string {
    const { profile, view: draw } = kindOf(kind);
    const taken = (i: string): boolean => i === this.carId || !!this.fleet.get(i);
    while (!id || taken(id)) id = `auto-extra-${++this.carCount}`;
    const view = draw(this.models);
    this.scene.add(view.root);
    const car = this.makeCar(profile, spot);
    car.damage = this.stored.take(id);
    this.fleet.list.push({ id, car, view, guest });
    const home = this.content.config.vehicles[0]?.id;
    const own = this.fleet.list.filter((c) => !c.guest);
    const oldest = own.length >= MOST_CARS && own.find((c) => c.id !== home);
    if (oldest) this.removeCar(oldest.id);
    this.fleet.render(1, 0);
    return id;
  }

  /** Paint, plate and bus line of one vehicle (src/vehicles/street.ts). */
  lookOf(id: string, look: VehicleLook | null): void {
    const car = id === this.carId ? this.car : this.fleet.get(id)?.car;
    if (car) car.look = look;
  }

  /** The vehicle driven last goes for good; another one of his takes its place. False = he has no other. */
  loseVehicle(): boolean {
    const other = this.fleet.list.find((c) => !c.guest);
    if (this.mode === 'car' || !other) return false;
    const id = this.carId;
    this.takeCar(other.id);
    return this.fleet.remove(id);
  }

  vehicleNow(): { id: string; kind: string } | null {
    return this.car && { id: this.carId, kind: this.profile.id };
  }

  /** A scene that moves the figure (src/game/blaulicht/arrest.ts). */
  private staged: Staged | null = null;
  stage(s: Staged | null): void {
    this.staged = s;
  }

  removeCar(id: string): boolean {
    const c = this.fleet.get(id);
    if (c) this.stored.put(id, c.car.damage);
    return this.fleet.remove(id);
  }

  /** The picture of one of the player's vehicles (for a new coat of paint), or null. */
  pictureOf(id: string): VehicleModel | null {
    if (this.car && id === this.carId) return this.carView;
    return this.fleet.list.find((c) => c.id === id)?.view ?? null;
  }

  /** All cars, the one driven last first. */
  cars(): { id: string; kind: string; car: Car; view: VehicleView }[] {
    const mine = this.car ? [{ id: this.carId, kind: this.profile.id, car: this.car, view: this.carView }] : [];
    return [...mine, ...this.fleet.list.map(({ id, car, view }) => ({ id, kind: car.profile.id, car, view }))];
  }

  /** On foot: the parked vehicle in reach, if its door is nearer than that of the one driven last. */
  private nearerCar(): ParkedCar | null {
    if (!this.walker || !this.car || this.mode !== 'foot') return null;
    const other = this.fleet.nearest(this.walker.curr);
    return other && other.distance < doorDistance(this.kind, this.car, this.walker.curr) ? other.parked : null;
  }

  /** That car becomes "the" car; the one before stays parked where it stands. */
  private takeCar(id: string): void {
    const next = this.fleet.release(id);
    if (!next || !this.car) return;
    for (const lamp of ['brake', 'reverse', 'ind_l', 'ind_r']) this.carView.setLamp(lamp, 0);
    this.carView.body.position.set(0, 0, 0);
    this.carView.body.rotation.set(0, 0, 0);
    this.fleet.list.push({ id: this.carId, car: this.car, view: this.carView });
    if (this.carViews.get(this.profile.id) === this.carView) this.carViews.delete(this.profile.id);
    this.carId = next.id;
    this.car = next.car;
    this.profile = next.car.profile;
    this.carView = next.view;
    this.carViews.get(this.profile.id)?.root.removeFromParent(); // made in advance, not needed now
    this.carViews.set(this.profile.id, next.view);
    this.carTrail = [];
    this.wheelTurn = 0;
    this.lastCarVel = { ...next.car.body.linvel() };
    this.lastRecoveries = next.car.recoveries;
  }

  /** The rider comes off a two-wheeler, rolls and gets up again; the machine stays lying. */
  private comeOff(bike: TwoWheeler): void {
    const v = bike.thrown!;
    bike.thrown = null;
    const walker = this.walker;
    if (this.mode !== 'car' || !walker) return;
    const p = bike.position();
    const floor = p.y - bike.rideHeight;
    const speed = Math.hypot(v.x, v.z);
    const f = bike.forward();
    const [dx, dz] = speed > 0.3 ? [v.x / speed, v.z / speed] : [f.x, f.z];
    walker.setEnabled(true);
    // beside the machine or behind it, never beyond what stopped it
    const near = ([[dz * 0.9, -dx * 0.9], [-dz * 0.9, dx * 0.9], [-dx * 1.4, -dz * 1.4], [-dx * 2.4, -dz * 2.4]] as const).map(([a, b]) => ({ x: p.x + a, z: p.z + b }));
    const spot = [...near, ...waysOut(this.kind, bike)].find((s) => walker.fits(s.x, s.z, floor));
    if (!spot) {
      walker.setEnabled(false); // no room to fall: he stays on
      bike.pickUp();
      return;
    }
    walker.place(spot.x, spot.z, Math.atan2(-dx, -dz), floor);
    this.astride?.stop();
    this.leave();
    this.tumble = { left: TUMBLE, vx: v.x * 0.6, vz: v.z * 0.6 };
    this.input.shake(crashShake(5));
    this.events.emit('player.thrown', { kind: this.kind.id, seconds: TUMBLE });
    this.events.emit('toast', { text: 'Autsch! Nichts passiert.', seconds: 2 });
  }

  /** Somebody pushes him over on foot: he sits there for so many seconds, gets up, and nothing of it stays. */
  sitDown(seconds: number, vx: number, vz: number): void {
    if (this.mode !== 'foot' || this.sat || this.tumble) return;
    this.sat = { t: 0, seconds, does: '' };
    this.walker?.push(vx, vz);
    this.input.shake(crashShake(3));
  }
  get sitting(): boolean {
    return this.sat !== null;
  }

  /** Falls, sits, gets up; true while one of these plays instead of standing and walking. */
  private sitOn(dt: number): boolean {
    const [s, f] = [this.sat, this.walkerModel.figure];
    if (!s) return false;
    s.t += dt;
    if (s.t >= s.seconds || this.mode !== 'foot') {
      if (f) f.over = null;
      return (this.sat = null) !== null;
    }
    if (f) f.over ??= () => softenArms(f.root); // the fall's own clip throws a straight arm up
    const does = s.t > s.seconds - 1.45 ? 'get_up' : s.t < 1.5 ? 'stagger_fall' : 'sit_ground';
    if (does !== s.does) f?.play((s.does = does), { fade: 0.15, rate: does === 'stagger_fall' ? 1.35 : 1 });
    return !!f;
  }

  /** From sitting in it to being on foot; the walker was put in his place before. */
  private leave(): void {
    this.mode = 'foot';
    this.cam.distance = this.firstPerson ? 0 : CAM_FOOT;
    this.walkerTrail = [];
    this.events.emit('player.left_vehicle', { vehicle: this.carId });
  }

  // ---------------------------------------------------------------- simulation
  /** Reads the controller. Called by main.ts once per frame, also on the start screen and in the pause menu. */
  updateInput(dt: number): void {
    this.input.pollPad(dt, this.car ? Math.abs(this.car.forwardSpeed()) / this.car.profile.maxSpeed : 0);
    const pad = this.input.device === 'pad';
    this.cam.centreAfter = pad ? 1.5 : 0.9;
    const pace = this.mode === 'car' && this.car ? Math.min(1, this.car.speed() / 25) : 0;
    this.cam.centreRate = (pad ? 1.6 : 2.2) + 2 * pace; // the faster, the sooner it is behind the car
    this.cam.behind = this.input.actionDown('lookBehind');
    this.cam.climb += ((this.mode === 'car' && this.car instanceof Aircraft ? this.car.climbAngle() * 0.55 : 0) - this.cam.climb) * 0.05;
  }

  /** One fixed step of 1/60 s. Called by main.ts only. */
  fixedUpdate(dt: number, settle = false): void {
    const walker = this.walker;
    const car = this.car;
    if (!walker || !car) return;
    if (this.secure) {
      // the same places as `anchors`: while driving, nothing is kept where the walker got in
      if (this.mode === 'foot') this.secure(walker.curr.x, walker.curr.z);
      const at = car.position();
      if (!(car instanceof Aircraft && car.high())) this.secure(at.x, at.z);
    }
    this.land();
    const c = this.input.controls();
    const still = this.frozen || this.arcade || settle || this.tumble !== null || this.sat !== null || this.astride?.busy === true;

    if (this.mode === 'foot') {
      const f = headingToDir(this.cam.yaw);
      const mx = still ? 0 : f.x * c.forward - f.z * c.right;
      const mz = still ? 0 : f.z * c.forward + f.x * c.right;
      if (this.mover) this.mover.fixedUpdate(still, dt);
      else this.wet.walk(walker, { x: mx, z: mz, run: c.run, runFactor: this.runFactor, jump: !still && c.jump }, dt);
      if (this.tumble) this.rollOn(this.tumble, walker, dt);
      this.wet.before(car);
      car.fixedUpdate(null, dt);
      this.wet.after(car, dt);
    } else {
      this.wet.before(car);
      const wish: CarControls = this.wet.drowned(car) ? { throttle: 0, steer: 0, handbrake: false } : still ? { throttle: 0, steer: 0, handbrake: true } : { throttle: c.forward, steer: -c.right, handbrake: c.handbrake, extra: c.run, rise: c.rise, ...(c.stick && { stick: true }) };
      car.fixedUpdate(this.watcher?.controls(car, wish) ?? wish, dt);
      this.wet.after(car, dt, true);
    }
    this.astride?.step(dt);
    this.fleet.before(dt, this.wet);
    if (!settle) this.wet.boats(this.mode === 'car' ? car.position() : walker.curr, dt);
    if (!settle) this.air?.update(this.mode === 'car' ? car.position() : walker.curr, this.mode === 'car' ? car : null, dt);
    this.watcher?.before(car, this.mode === 'car' && !settle);
    if (!settle) this.hoist?.before(dt);
    this.physics.step();
    this.hoist?.after();
    this.watcher?.after(car);
    this.fleet.after(dt);
    this.steps++;
    if (car.afterStep(dt) && this.mode === 'car' && !settle) this.events.emit('player.recovered', { mode: 'car', automatic: true, rule: 'righted' });
    if (car instanceof TwoWheeler && car.thrown) this.comeOff(car);

    this.feel(walker, car, settle || still ? 0 : c.forward, settle);

    if (settle) return;
    if (this.mode === 'foot') {
      if (walker.grounded && !this.wet.wet) pushTrail(this.walkerTrail, { x: walker.curr.x, z: walker.curr.z, heading: walker.heading, y: walker.curr.y }, 3);
      if (walker.falling() > 4) this.recover(); // fell for far too long: something is wrong
    } else if (car.speed() > 1.5 && car.onSafeGround() && !this.wet.drowned(car)) {
      // only spots the car drove over on level ground: R must not lead back into a ditch
      const p = car.position();
      pushTrail(this.carTrail, { x: p.x, z: p.z, heading: car.heading(), y: p.y - car.rideHeight }, 6);
    }
    this.saveTimer += dt;
    if (this.saveTimer > 5) this.writeSave();
  }

  private rollOn(t: { left: number; vx: number; vz: number }, walker: Walker, dt: number): void {
    t.left -= dt;
    if (t.left <= 0) this.tumble = null;
    walker.push(t.vx, t.vz);
    const k = Math.exp(-3 * dt);
    t.vx *= k;
    t.vz *= k;
  }

  /** Rumble: crashes and hard landings, and lightly the engine near top revs. */
  private feel(walker: Walker, car: Car, throttle: number, settle: boolean): void {
    const v = car.body.linvel();
    const dv = Math.hypot(v.x - this.lastCarVel.x, v.y - this.lastCarVel.y, v.z - this.lastCarVel.z);
    const moved = car.recoveries !== this.lastRecoveries; // put somewhere else, not a crash
    this.lastCarVel = { x: v.x, y: v.y, z: v.z };
    this.lastRecoveries = car.recoveries;
    if (this.mode === 'car') {
      this.chase?.feel(car.forwardSpeed(), FIXED_DT, moved);
      this.inside?.feel(car, FIXED_DT, moved || settle);
    }
    if (this.kerbs) {
      const { group } = this.kind;
      if (settle || moved || this.mode !== 'car' || group === 'air' || group === 'boat') this.kerbs.reset();
      else {
        const hard = this.kerbs.step((i) => {
          const at = car.vehicle.wheelIsInContact(i) ? car.vehicle.wheelContactPoint(i) : null;
          const n = at && car.vehicle.wheelContactNormal(i);
          return at && n ? { at, n } : null;
        }, car.speed(), FIXED_DT);
        if (hard) {
          this.input.shake(kerbShake(hard));
          this.events.emit('player.kerb', { hard });
        }
      }
    }
    if (settle) return;
    if (this.mover) this.airTop = null;
    else if (this.mode === 'car') {
      this.airTop = null;
      if (!moved) this.input.shake(crashShake(dv));
      this.input.shake(engineShake(throttle, Math.abs(car.forwardSpeed()) / car.profile.maxSpeed), true);
    } else if (!walker.grounded) {
      this.airTop = Math.max(this.airTop ?? -Infinity, walker.curr.y);
    } else if (this.airTop !== null) {
      this.input.shake(landingShake((this.airTop - walker.curr.y) * (this.wet.swims ? 0.3 : 1)));
      this.airTop = null;
    }
  }

  /** Draw state between the last two physics steps. `alpha` 0..1. Called by main.ts once per frame. */
  render(alpha: number, frameDt: number, snap = false): void {
    const walker = this.walker;
    const car = this.car;
    if (!walker || !car) return;

    // the drawn road lies a little above the ground of the physics
    const ease = snap ? 1 : Math.min(1, frameDt * 10);
    const lift = (now: number, x: number, z: number): number => lerp(now, this.roadLiftAt?.(x, z) ?? 0, ease);

    // vehicle
    const { prev, curr } = car.poses();
    const cx = lerp(prev.x, curr.x, alpha);
    const cy = lerp(prev.y, curr.y, alpha);
    const cz = lerp(prev.z, curr.z, alpha);
    this.carLift = lift(this.carLift, cx, cz);
    this.wheelTurn += (car.wheelSpin / car.profile.wheelRadius) * frameDt;
    drawVehicle(car, this.carView, alpha, frameDt, this.carLift, this.wheelTurn);
    const { root: g, body } = this.carView;

    this.fleet.render(alpha, frameDt);

    // walker
    const wx = lerp(walker.prev.x, walker.curr.x, alpha);
    const wy = lerp(walker.prev.y, walker.curr.y, alpha);
    const wz = lerp(walker.prev.z, walker.curr.z, alpha);
    // the figures' legs keep to the ground really covered, also along a wall
    const pace = this.walkerModel.figure ? walker.coveredSpeed(FIXED_DT) : walker.horizontalSpeed();
    // in the car the figure sits at the wheel, if it has a movement for that
    const approach = this.mode === 'car' ? this.astride?.approach() : null;
    const inWater = this.wet.draw(wx, wy, wz, walker.heading, frameDt, snap || this.mode === 'car');
    const seated = !approach && this.mode === 'car' && this.walkerModel.has('drive') && !(car instanceof TwoWheeler && car.lying);
    const staged = this.mode === 'foot' ? this.staged : null;
    if (staged) {
      this.walkerView.position.set(staged.x, staged.y, staged.z);
      this.walkerView.rotation.set(0, staged.heading, 0, 'YXZ');
      this.walkerModel.setMotion(staged.speed > 0.2 ? 'walk' : 'idle', staged.speed);
    } else if (seated) {
      const s = car.profile.seat;
      this.walkerView.quaternion.copy(g.quaternion).multiply(body.quaternion);
      this.walkerView.position.set(s.x, s.y, s.z).applyQuaternion(body.quaternion).add(body.position).applyQuaternion(g.quaternion).add(g.position);
      this.walkerModel.setMotion('drive');
      this.airTime = 0;
    } else if (approach) {
      this.walkerView.position.set(approach.x, approach.y, approach.z);
      this.walkerView.rotation.set(0, approach.heading, 0, 'YXZ');
      this.walkerModel.setMotion('walk', approach.speed);
    } else {
      this.walkerLift = lift(this.walkerLift, wx, wz);
      this.walkerView.position.set(wx, wy + this.walkerLift - inWater.figure, wz);
      const y = this.wasSeated ? walker.heading : lerpAngle(this.walkerView.rotation.y, walker.heading, snap ? 1 : Math.min(1, frameDt * 12));
      this.walkerView.rotation.set(0, y, 0, 'YXZ');
      if (this.tumble) {
        // on his front, rolling out, and up again
        const t = 1 - this.tumble.left / TUMBLE;
        const up = Math.max(0, (t - 0.6) / 0.4);
        const down = t < 0.12 ? t / 0.12 : 1 - up * up * (3 - 2 * up);
        this.walkerView.rotation.x = -1.45 * down;
        this.walkerView.position.y += 0.16 * down;
      }
      this.airTime = walker.grounded ? 0 : this.airTime + frameDt;
      const motion = this.mode !== 'foot' || this.mover || this.wet.swims ? 'idle' : this.airTime > 0.12 && this.walkerModel.has('jump') ? 'jump' : pace < 0.3 ? 'idle' : pace > 4.9 ? 'sprint' : pace > 2.4 ? 'run' : 'walk';
      if (!this.sitOn(frameDt)) this.walkerModel.setMotion(motion, pace);
      if (inWater.lay && this.walkerModel.figure) this.walkerModel.figure.lifted = true; // no shadow of soles on the water
    }
    this.wasSeated = seated;
    // from the driver's seat: his place with wheel and instruments instead of the figure
    const seat = this.viewNow() === 'seat' && !this.pose && !this.arcade && !(this.cam.behind && this.inside!.blind(this.kind)) ? this.inside!.open(this.carView, this.kind) : null;
    if (!seat) this.inside?.close();
    this.walkerView.visible = !!staged || (((seated && !seat) || !!approach || (this.mode === 'foot' && !this.cam.firstPerson())) && !this.pose);
    this.walkerModel.update(frameDt);
    this.mover?.render(this.walkerView, frameDt);
    const rider = seated ? this.carView.rider : undefined;
    // a figure's joints are moved later, when it is drawn: the pose has to come after that
    const swims = this.mode === 'foot' && !this.mover && !this.tumble ? inWater.lay : null;
    if (this.astride) this.astride.render(rider ? (person) => rider(person, car) : (staged?.pose ?? swims), swims ? inWater.frame : g);
    else rider?.(this.walkerView, car);
    this.carView.root.visible = true;
    this.carView.setLamp('brake', this.mode === 'car' && car.braking ? 1 : 0);
    this.carView.setLamp('reverse', this.mode === 'car' && car.reversing ? 1 : 0);
    // outside and on the instruments it is one and the same blinking
    this.carView.setLamp('ind_l', this.mode === 'car' && instruments.lit.has('left') ? 1 : 0);
    this.carView.setLamp('ind_r', this.mode === 'car' && instruments.lit.has('right') ? 1 : 0);

    // camera
    const look = this.input.consumeLook();
    const stick = seat ? this.input.padStick() : null;
    const turn = seat ? { right: 0, down: 0 } : this.input.padLook(frameDt);
    if (this.arcade) {
      if (!this.frozen && this.running) {
        this.events.emit('input.aim', {
          dx: look.dx * SENSITIVITY + turn.right,
          dy: look.dy * SENSITIVITY + turn.down,
          primary: this.fired,
          primaryHeld: this.fired || this.input.actionDown('fire'),
          hold: this.input.actionDown('holdBreath'),
          assist: this.input.aimAssist(),
          move: ((c) => ({ x: c.right, y: c.forward }))(this.input.controls()),
          drive: this.input.drive(),
        });
      }
      this.fired = false;
    } else if (!seat) {
      this.cam.look(look.dx, look.dy);
      this.cam.turn(turn.right, turn.down);
    }
    if (snap) this.settleSlip();
    const slip = this.camSlip;
    const kept = Math.exp(-5 * frameDt);
    this.cam.yaw -= slip.yaw * (1 - kept);
    this.cam.pitch -= slip.pitch * (1 - kept);
    for (const k of ['x', 'y', 'z', 'yaw', 'pitch'] as const) slip[k] *= kept;
    const fast = this.mode === 'car' ? Math.min(1, car.speed() / 50) : (this.mover?.pace() ?? 0);
    this.rushNow += ((this.mode === 'car' ? this.rush : 0) - this.rushNow) * Math.min(1, frameDt * 5);
    this.rushTime += frameDt;
    const { group } = this.kind;
    const live = this.mode === 'car' && !this.cam.firstPerson() && group !== 'air' && group !== 'boat' ? this.chase : null;
    if (live) live.update(car.speed(), Math.max(0, this.rushNow - 1), frameDt, snap);
    else this.chase?.reset();
    const above = this.mode === 'car' && !this.cam.firstPerson() && car instanceof Helicopter ? this.airView : null;
    if (above) above.update(car as Helicopter, frameDt, snap);
    else this.airView?.reset();
    this.cam.back = live?.back ?? above?.back ?? 0;
    this.cam.down = above?.down ?? 0;
    this.cam.low = live?.low ?? 0;
    if (seat && !this.pose) this.setFov(seatFov(car.speed(), Math.max(0, this.rushNow - 1)));
    else if (!this.pose) this.setFov(this.worldFov + (live ? live.wide : above ? above.wide : (SPEED_FOV + 6 * Math.min(1, this.rushNow)) * fast ** 1.5 + 5 * Math.max(0, this.rushNow - 1)));
    if (this.mode === 'foot') {
      this.cam.stretch = 1 + 0.4 * fast;
      this.cam.shyOfLeaves = 1;
      this.pos = { x: wx, y: wy, z: wz };
      this.cam.update({ x: wx + slip.x, y: wy + EYE - (this.mover ? 0 : inWater.eyes) + slip.y, z: wz + slip.z }, frameDt, null, snap, wy);
    } else {
      const heading = poseHeading(g.quaternion);
      const wheels = cy - car.rideHeight;
      const gy = this.groundAt(cx, cz, wheels);
      // `groundAt` knows neither bridges nor the lid of a tunnel: far above it, a car on wheels stands on one of them
      const onDeck = gy !== null && group !== 'air' && group !== 'boat' && wheels - gy > 1.5;
      this.pos = { x: cx, y: gy === null || onDeck ? wheels : gy, z: cz };
      if (seat) {
        const keys = Number(this.input.actionDown('lookLeft')) - Number(this.input.actionDown('lookRight'));
        const off = this.inside!.look(this.cam.camera, this.carView, car, { mouse: { left: -look.dx * SENSITIVITY, up: -look.dy * SENSITIVITY }, stick, keys: this.frozen ? 0 : keys, behind: this.cam.behind }, this.vehicleGauge()!, frameDt, snap);
        this.cam.yaw = heading + (this.cam.behind ? 0 : off);
      } else if (this.cam.firstPerson()) {
        // over the bonnet: the view turns with the car; looking back it is over the boot
        this.cam.yaw += angleDiff(heading, this.lastCarHeading);
        const b = car.profile.bonnet;
        const eye = this.lookOut.set(b.x, b.y, this.cam.behind ? (this.inside ? Math.max(2.3, (car.profile.frame?.half.z ?? 0) + 0.15) : 2.3) : b.z).applyQuaternion(g.quaternion).add(g.position);
        this.cam.update(eye, frameDt, heading, snap, cy - car.rideHeight);
      } else {
        // swings after the car, and in a slide half towards where it really goes
        const moving = car.forwardSpeed() > 1.5;
        this.cam.stretch = above ? 1 : 1 + (0.14 + 0.1 * Math.min(1, this.rushNow)) * fast + 0.08 * Math.max(0, this.rushNow - 1);
        // at speed the picture trembles a little, more with nitro
        const tremble = this.rushNow > 0 ? 0.035 * (fast ** 3 * Math.min(1, this.rushNow) + 0.6 * Math.max(0, this.rushNow - 1)) : live ? CHASE.tremble * fast ** 3 : 0;
        const shake = tremble * Math.sin(this.rushTime * 47) * Math.sin(this.rushTime * 13.1) + (this.calm ? 0 : (this.kerbs?.knock ?? 0));
        this.cam.shyOfLeaves = Math.max(0, Math.min(1, 1.6 - car.speed() / 8));
        this.cam.update({ x: cx + slip.x, y: cy + this.kind.camera.eye + shake + slip.y, z: cz + slip.z }, frameDt, moving ? heading + car.slipAngle() * (live ? CHASE.slide : 0.5) : null, snap, cy - car.rideHeight);
      }
      this.lastCarHeading = heading;
    }
    if (this.pose) this.applyPose(this.pose);
    else if (this.mode === 'car' && !this.cam.firstPerson()) this.shot?.(this.cam.camera, g.position);

    if (this.running) {
      this.events.emit('player.moved', { ...this.pos, floor: this.mode === 'car' ? cy - car.rideHeight : wy, ...(this.mode === 'car' && { movement: MOVES[this.kind.group] }), heading: this.getHeading(), view: this.cam.yaw, speed: this.getSpeed(), mode: this.mode, car: { x: curr.x, z: curr.z, heading: car.heading() } });
      const gauge = this.vehicleGauge();
      if (gauge || this.gaugeShown) this.events.emit('vehicle.gauge', { gauge });
      this.gaugeShown = gauge !== null;
    }
  }

  // ---------------------------------------------------------------- PlayerApi
  drawn(): { figure: THREE.Group; vehicle: VehicleModel; kind: string } {
    return { figure: this.walkerView, vehicle: this.carView, kind: this.profile.id };
  }

  /** The vehicle he sits in, for its lamps; null on foot. */
  driven(): Lit | null {
    return this.mode === 'car' && this.car ? { view: this.carView, profile: this.profile, braking: this.car.braking, group: this.kind.group, damage: this.car.damage } : null;
  }

  getPosition(): Vec3 {
    return { ...this.pos };
  }

  getHeading(): number {
    if (this.mode === 'car' && this.car) return this.car.heading();
    return this.walker?.heading ?? 0;
  }

  getSpeed(): number {
    if (this.mode === 'car' && this.car) return this.car.speed();
    return this.mover?.speed() ?? this.walker?.horizontalSpeed() ?? 0;
  }

  /** For the sounds: what the player does in this frame. */
  soundState(): PlayerSound {
    const c = this.mode === 'car' ? this.car : null;
    const w = this.walker;
    return {
      mode: this.mode,
      x: this.pos.x,
      z: this.pos.z,
      speed: this.getSpeed(),
      grounded: (w?.grounded ?? true) || this.wet.swims, // the water has sounds of its own
      rising: (w?.verticalSpeed() ?? 0) > 1,
      ...(this.inside?.active && { inside: true }),
      car: c ? { profile: c.profile.id, maxSpeed: c.profile.maxSpeed, throttle: c.throttle, handbrake: c.handbrake, locked: c.rearLock.amount, slip: c.slipAngle(), wheelSpin: c.wheelSpin, airborne: c.wheelsOnGround() < 2, sound: soundOf(this.kind, c), dead: this.watcher?.dead(c) ?? false } : null,
    };
  }

  /** The gear the engine sound is in (src/audio/world), for the dial. */
  gearing: () => VehicleGauge['heard'] | null = () => null;

  vehicleGauge(): VehicleGauge | null {
    if (this.mode !== 'car' || !this.car) return null;
    const v = this.car.body.linvel();
    const heard = this.gearing();
    return { id: this.profile.id, steer: this.car.steer / Math.max(0.2, this.car.profile.steerLock), ...(heard && { heard }), kmh: Math.hypot(v.x, v.z) * 3.6, reversing: this.car.reversing, handbrake: this.car.handbrake, scaleKmh: this.car.profile.scaleKmh, ...(this.car instanceof Aircraft && { sign: `${Math.round(this.car.height)} m`, height: this.car.height }), ...(this.inside?.active && { dash: true }) };
  }

  get inAircraft(): boolean {
    return this.mode === 'car' && this.car instanceof Aircraft;
  }

  get flying(): boolean {
    return this.mover !== null || (this.mode === 'car' && this.car instanceof Aircraft && this.car.airborne());
  }

  /** How one says it for the vehicle in use or in reach. */
  vehicleWords(): { enter: string; leave: string; stuck: string } {
    const nearer = this.nearerCar();
    const { group } = nearer ? kindOf(nearer.car.profile.id) : this.kind;
    if (group === 'cycle' || group === 'motorbike') return { enter: 'aufsteigen', leave: 'absteigen', stuck: 'Hier ist kein Platz zum Absteigen.' };
    const stuck = group === 'boat' ? (this.wet.swimmer ? 'Hier ist kein Platz zum Aussteigen.' : 'Erst ans Ufer. Schwimmen ist heute nicht.') : group === 'air' ? 'Erst landen, und zwar auf etwas Ebenem.' : 'Hier ist kein Platz zum Aussteigen.';
    return { enter: 'einsteigen', leave: 'aussteigen', stuck };
  }

  /** Why the key does not let him out right now: too fast. A car going under is left at any speed. */
  tooFastToLeave(): string | null {
    return this.mode === 'car' && this.car && !this.wet.drowned(this.car) ? tooFastToLeave(this.kind.group, this.car.speed()) : null;
  }

  vehicleInReach(): boolean {
    if (this.mode !== 'foot' || !this.walker || !this.car || this.mover || this.tumble || this.wet.climbs) return false;
    return this.nearerCar() !== null || doorDistance(this.kind, this.car, this.walker.curr) < 0;
  }

  /** Into the driver's seat of this very vehicle of the player's, wherever he stands (fetched from the garage, just bought). */
  enterCar(id: string): boolean {
    if (!this.walker || !this.car) return false;
    if (this.mode === 'car') {
      if (this.carId === id) return true;
      if (!this.exitVehicle()) return false;
    }
    if (this.carId !== id) this.takeCar(id);
    return this.carId === id && this.enterVehicle(true);
  }

  enterVehicle(force = false): boolean {
    if (!this.walker || !this.car) return false;
    if (!force && (this.frozen || !this.vehicleInReach())) return false;
    this.mover?.stop();
    const nearer = this.nearerCar();
    if (nearer) this.takeCar(nearer.id);
    if (this.car.upY() < 0.5) this.car.placeUpright(this.car.position().x, this.car.position().z, this.car.heading(), this.car.position().y - this.car.rideHeight);
    if (this.car instanceof TwoWheeler) this.car.pickUp();
    if (this.car instanceof Helicopter) this.car.hard = readSettings().hardFlight === true;
    this.tumble = null;
    this.astride?.stop();
    const gently = !force && this.car instanceof TwoWheeler;
    const from = { ...this.pos, y: this.pos.y + EYE, yaw: this.cam.yaw, pitch: this.cam.pitch };
    if (gently) this.astride?.mount({ x: this.walker.curr.x, y: this.walkerView.position.y, z: this.walker.curr.z, heading: this.walker.heading }, this.middleOf(this.car));
    this.mode = 'car';
    this.wet.swimmer?.reset();
    this.walker.setEnabled(false);
    this.lastCarHeading = this.car.heading();
    this.cam.yaw = this.lastCarHeading;
    this.applyView();
    if (gently && !this.cam.firstPerson()) this.slipFrom(from);
    const { id, radio, group, help, pad } = this.kind;
    this.events.emit('player.entered_vehicle', { vehicle: this.carId, kind: id, radio });
    if (group !== 'car' && !this.helped.has(id) && this.helped.add(id)) this.events.emit('toast', { text: help, seconds: 6, context: pad });
    return true;
  }

  exitVehicle(): boolean {
    const walker = this.walker;
    const car = this.car;
    if (this.mode !== 'car' || !walker || !car || this.frozen) return false;
    if (car instanceof Aircraft && !car.ditched && !car.landed()) return false; // only on firm, flat ground
    const p = car.position();
    const h = car.heading();
    const floor = p.y - car.rideHeight;
    const boat = this.kind.group === 'boat';
    // on a deck or a roof, in a tunnel or next to a jetty, the street is not what one steps onto
    const raised = this.otherStorey(p.x, p.z, floor);
    const nearY = boat ? floor + 0.4 : raised ? floor : undefined;
    walker.setEnabled(true);
    for (const { x, z } of waysOut(this.kind, car)) {
      if (!walker.fits(x, z, nearY)) continue;
      if (this.water?.at(x, z) && !raised) {
        const stand = floorNear(this.physics, x, z, floor + 0.4, 1.2, 1.4);
        if (stand === null || stand < (this.groundAt(x, z) ?? stand) + 0.15) continue; // that is the water itself
      }
      // not through a wall: a clear line from the vehicle to the spot
      const d = Math.hypot(x - p.x, z - p.z);
      if (this.physics.castRay(p.x, p.y + (boat ? 1.3 : 0.3), p.z, (x - p.x) / d, 0, (z - p.z) / d, d + 0.4, G_BUILDING) !== null) continue;
      const cycle = car instanceof TwoWheeler;
      const from = { x: p.x, y: p.y + this.kind.camera.eye, z: p.z, yaw: this.cam.yaw, pitch: this.cam.pitch };
      walker.place(x, z, h, nearY);
      if (cycle) this.astride?.dismount({ x, z }, this.middleOf(car));
      this.leave();
      if (cycle && !this.cam.firstPerson()) this.slipFrom(from);
      return true;
    }
    // no land within a step: over the side
    for (const { x, z } of raised ? [] : waysOut(this.kind, car)) {
      if (!this.wet.floats(x, z) || !walker.fits(x, z)) continue;
      walker.place(x, z, h);
      this.leave();
      return true;
    }
    walker.setEnabled(false);
    return false;
  }

  /** True where the height y is not the topmost street or the terrain: on a deck or a roof, or in a tunnel under a street. */
  private otherStorey(x: number, z: number, y: number): boolean {
    return Math.abs(y - (this.groundAt(x, z) ?? y)) > 1.5;
  }

  /** The ground has come in under somebody who was put there before: the street over a tunnel is only known now, he may stand beneath it. */
  private land(): void {
    const l = this.landing;
    if (!l || !(this.isSolid?.(l.x, l.z) ?? true)) return;
    this.landing = null;
    const [car, walker] = [this.car!, this.walker!];
    const at = this.mode === 'car' ? { ...car.position(), y: car.position().y - car.rideHeight } : walker.curr;
    if (l.mode !== this.mode || Math.hypot(at.x - l.x, at.z - l.z) > 6 || Math.abs(at.y - (l.y ?? this.groundAt(l.x, l.z) ?? at.y)) < 1.5) return;
    const y = l.y !== undefined && { y: l.y };
    if (this.mode === 'car') {
      car.placeUpright(l.x, l.z, l.heading, l.y);
      car.safe = { x: l.x, z: l.z, heading: l.heading, ...y };
    } else {
      walker.place(l.x, l.z, l.heading, l.y);
      walker.safe = { x: l.x, z: l.z, ...y };
    }
  }

  /** The vehicle's middle on the ground. */
  private middleOf(car: Car): { x: number; y: number; z: number; heading: number } {
    const p = car.position();
    return { x: p.x, y: p.y - car.rideHeight, z: p.z, heading: car.heading() };
  }

  /** Nothing is on its way any more: he was put somewhere. */
  private settleSlip(): void {
    this.astride?.stop();
    this.camSlip = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 };
  }

  /** The camera now looks at something else than at `from`: it goes there softly. */
  private slipFrom(from: { x: number; y: number; z: number; yaw: number; pitch: number }): void {
    const car = this.car!;
    const w = this.walker!.curr;
    const to = this.mode === 'car' ? { ...car.position(), y: car.position().y + this.kind.camera.eye } : { x: w.x, y: w.y + EYE, z: w.z };
    this.camSlip = { x: from.x - to.x, y: from.y - to.y, z: from.z - to.z, yaw: angleDiff(from.yaw, this.cam.yaw), pitch: from.pitch - this.cam.pitch };
    this.cam.yaw = from.yaw;
    this.cam.pitch = from.pitch;
  }

  /** `nearY`: onto the floor nearest to that height (a bridge deck, a stair) instead of the terrain. */
  teleport(x: number, z: number, heading?: number, nearY?: number): void {
    if (this.groundAt(x, z) === null) return;
    this.settleSlip();
    const known = this.isSolid?.(x, z) ?? true;
    const y = nearY !== undefined && this.otherStorey(x, z, nearY) ? nearY : undefined;
    this.landing = known ? null : { x, z, heading: heading ?? this.getHeading(), mode: this.mode, ...(y !== undefined && { y }) };
    this.secure?.(x, z);
    this.mover?.stop();
    if (this.mode === 'car' && this.car) {
      this.car.placeUpright(x, z, heading ?? this.car.heading(), nearY);
      const at = this.car.position(); // a boat goes to the nearest water
      this.car.safe = { x: at.x, z: at.z, heading: heading ?? this.car.heading(), ...(nearY !== undefined && { y: nearY }) };
      this.carTrail = [];
      this.lastCarHeading = this.car.heading();
    } else if (this.walker) {
      this.wet.swimmer?.reset();
      this.walker.place(x, z, heading, nearY);
      this.walker.safe = { x, z, ...(nearY !== undefined && { y: nearY }) };
      this.walkerTrail = [];
    }
    if (heading !== undefined) this.cam.yaw = heading;
    this.render(1, 0, true);
  }

  /** Back to an earlier moment of the drive in this vehicle of his, at the speed it had then; he gets in again if he came off it. */
  rewind(id: string, m: CarMoment): boolean {
    if (!this.running || this.frozen || this.arcade || !this.enterCar(id) || !this.car) return false;
    this.settleSlip();
    this.landing = null;
    this.secure?.(m.at.x, m.at.z);
    this.car.goBack(m);
    this.lastCarHeading = this.car.heading();
    this.car.safe = { x: m.at.x, z: m.at.z, heading: this.lastCarHeading, y: m.at.y - this.car.rideHeight };
    this.carTrail = [];
    this.cam.yaw = this.lastCarHeading;
    this.render(1, 0, true);
    return true;
  }

  setRunFactor(factor: number): void {
    this.runFactor = factor;
  }

  setInputMode(mode: 'normal' | 'arcade'): void {
    this.arcade = mode === 'arcade';
    this.fired = false;
    this.input.consumeLook();
  }

  setCamera(pose: CameraPose | null): void {
    if (!pose && this.pose) this.setFov(this.worldFov);
    const back = this.pose !== null && pose === null;
    this.pose = pose;
    if (pose) this.applyPose(pose);
    else if (back) this.render(1, 0, true);
  }

  private applyPose(p: CameraPose): void {
    const c = this.cam.camera;
    c.position.set(p.x, p.y, p.z);
    c.rotation.set(p.pitch, p.heading, 0, 'YXZ');
    this.setFov(p.fov ?? this.worldFov);
  }

  private setFov(fov: number): void {
    const c = this.cam.camera;
    if (Math.abs(c.fov - fov) < 1e-3) return;
    c.fov = fov;
    c.updateProjectionMatrix();
  }

  // ---------------------------------------------------------------- extras
  /**
   * R key: onto the nearest road (on foot: road or path), heading along it; pressed again there,
   * onto the next free spot. Without a road nearby: back to the last safe positions, one by one.
   */
  recover(): void {
    if (!this.running || this.frozen || this.arcade || !this.walker || !this.car) return;
    if (this.mover) return this.mover.land();
    // On a bridge or a stair the roads known by their line lie on another level (the street below
    // the deck): there the way back is the player's own trail, which knows its height.
    const at = this.mode === 'car' ? this.car.position() : this.walker.curr;
    const feet = this.mode === 'car' ? at.y - this.car.rideHeight : at.y;
    const raised = this.otherStorey(at.x, at.z, feet);
    // a boat or a helicopter goes back to where it was fine before
    const off = this.mode === 'car' && (this.kind.group === 'boat' || this.kind.group === 'air');
    const road = raised || off ? null : this.roadSpot();
    this.lastRoadSpot = road;
    if (this.mode === 'car') {
      const p = this.car.position();
      const spot = road ?? popTrail(this.carTrail, p.x, p.z, 5) ?? this.car.safe;
      this.car.placeUpright(spot.x, spot.z, spot.heading, spot.y);
      this.lastCarHeading = this.car.heading();
      this.cam.yaw = this.lastCarHeading;
    } else {
      const swims = this.wet.swims;
      this.wet.swimmer?.reset();
      const spot = road ?? popTrail(this.walkerTrail, this.walker.curr.x, this.walker.curr.z, 2) ?? (swims ? ashore(this.wet.shore(this.walker.curr, this.walker), this.walker.heading) : null);
      if (spot) this.walker.place(spot.x, spot.z, spot.heading, spot.y);
      else this.walker.recover();
    }
    this.events.emit('player.recovered', { mode: this.mode, automatic: false, rule: road ? 'road' : 'trail' });
  }

  /** Nearest spot on a road where the player fits, heading along the road the way he roughly looks. */
  private roadSpot(): Spot | null {
    if (!this.roads || !this.walker || !this.car) return null;
    const inCar = this.mode === 'car';
    const at = inCar ? this.car.position() : this.walker.curr;
    const facing = inCar ? this.car.heading() : this.walker.heading;
    const last = this.lastRoadSpot;
    const again = last && Math.hypot(last.x - at.x, last.z - at.z) < 3;
    let onKerb: Spot | null = null;
    for (const p of this.roads.roadSpots(at.x, at.z, { for: inCar ? 'car' : 'foot', maxDistance: ROAD_REACH, set: true })) {
      if (again && p.distance < ROAD_AGAIN) continue;
      const along = Math.cos(p.heading - facing) >= 0 ? p.heading : p.heading + Math.PI;
      if (!(inCar ? this.carFits(p.x, p.z, along) : this.walker.fits(p.x, p.z))) continue;
      const spot = { x: p.x, z: p.z, heading: Math.atan2(Math.sin(along), Math.cos(along)) };
      if (!inCar || this.wheelsClearOfKerbs(spot)) return spot;
      onKerb ??= spot; // better than nothing, if there is no spot with all wheels on the road
    }
    return onKerb;
  }

  private wheelsClearOfKerbs(s: Spot): boolean {
    const y = this.groundAt(s.x, s.z)!;
    const f = headingToDir(s.heading);
    return this.profile.wheels.every((w) => {
      const side = Math.sign(w.x) * (Math.abs(w.x) + 0.15);
      return !this.physics.onKerb(s.x - f.z * side - f.x * w.z, y, s.z + f.x * side - f.z * w.z);
    });
  }

  private carFits(x: number, z: number, heading: number): boolean {
    if (!isLevelGround(this.groundAt, x, z) || this.physics.insideBarrier(x, z)) return false;
    const { half: body, rideHeight } = this.car!.frame;
    const half = { x: body.x + 0.2, y: body.y, z: body.z + 0.3 };
    return this.physics.boxFits(x, this.groundAt(x, z)! + rideHeight + 0.1, z, half, yawQuat(heading));
  }

  setFirstPerson(on: boolean): void {
    if (this.mode === 'car' && this.views) this.views.set(this.kind.id, on ? 'bonnet' : 'chase');
    else if (this.mode === 'car') this.carViewIndex = on ? this.kind.camera.views.indexOf(0) : CAR_VIEW;
    else this.firstPerson = on;
    this.applyView();
  }

  /** What the camera shows of the vehicle in use; null on foot and without the switch. */
  viewNow(): ViewName | null {
    return this.views && this.mode === 'car' ? this.views.of(this.kind.id, hasSeat(this.kind)) : null;
  }

  /** Debug hook and tests: one of the vehicle's views, for this kind from now on. */
  setView(view: ViewName): void {
    if (this.mode !== 'car' || !this.views) return;
    this.views.set(this.kind.id, view);
    this.applyView();
  }

  /** Corners of the windscreen he looks through, in the world: left below, right below, right above, left above; null = none, or another view. */
  windscreen(): readonly THREE.Vector3[] | null {
    return this.inside?.windscreen(this.carView) ?? null;
  }

  /** V key: on foot through the eyes or from behind; in a vehicle its next one. */
  private changeView(): void {
    const now = this.viewNow();
    if (now) this.views!.set(this.kind.id, nextView(now, hasSeat(this.kind)));
    else if (this.mode === 'car') this.carViewIndex = (this.carViewIndex + 1) % this.kind.camera.views.length;
    else this.firstPerson = !this.firstPerson;
    this.applyView();
  }

  private applyView(): void {
    const { views } = this.kind.camera;
    const now = this.viewNow();
    // the two from behind are the kind's own distances: the middle one as always, and the short one
    const back = now ? { chase: views[CAR_VIEW]!, near: views[0]!, bonnet: 0, seat: 0 }[now] : views[this.carViewIndex]!;
    this.cam.distance = this.mode === 'car' ? back : this.firstPerson ? 0 : CAM_FOOT;
    if (this.mode === 'car') this.cam.pitch = this.cam.distance === 0 ? 0.08 : 0.24;
  }

  /** Move the car without the player in it (debug hook and tests). */
  placeCar(x: number, z: number, heading: number, nearY?: number): void {
    this.secure?.(x, z);
    this.car?.placeUpright(x, z, heading, nearY);
    if (this.car) this.car.safe = { x, z, heading, ...(nearY !== undefined && { y: nearY }) };
  }

  setVirtualInput(v: VirtualControls | null): void {
    this.input.setVirtual(v);
  }

  debugState(): Record<string, unknown> {
    const car = this.car;
    const walker = this.walker;
    const cp = car?.position();
    return {
      mode: this.mode,
      frozen: this.frozen,
      arcade: this.arcade,
      runFactor: this.runFactor,
      fov: this.cam.camera.fov,
      steps: this.steps,
      position: this.getPosition(),
      heading: this.getHeading(),
      speed: this.getSpeed(),
      vehicleInReach: this.vehicleInReach(),
      walker: walker ? { ...walker.curr, grounded: walker.grounded, ground: this.groundAt(walker.curr.x, walker.curr.z, walker.curr.y) } : null,
      flying: this.flying,
      water: this.wet.swimmer && { state: this.wet.swimmer.state, depth: this.wet.swimmer.depth, strength: this.wet.swimmer.strength, climbing: this.wet.climbs },
      carId: this.carId,
      cars: this.cars().map(({ id, kind, car: c }) => ({ id, kind, ...c.position(), heading: c.heading(), up: c.upY() })),
      car: car && cp ? { x: cp.x, y: cp.y, z: cp.z, ground: this.groundAt(cp.x, cp.z, cp.y - car.rideHeight), up: car.upY(), speed: car.forwardSpeed(), wheelsOnGround: car.wheelsOnGround(), kind: car.profile.id, slip: car.slipAngle(), wheelSpin: car.wheelSpin, lean: { ...car.lean }, recoveries: car.recoveries, heading: car.heading() } : null,
      camera: { view: this.viewNow(), yaw: this.cam.yaw, pitch: this.cam.pitch, distance: this.cam.distance, x: this.cam.camera.position.x, y: this.cam.camera.position.y, z: this.cam.camera.position.z, ground: this.groundAt(this.cam.camera.position.x, this.cam.camera.position.z) },
    };
  }

  vehicleDamage(): Damage | null {
    return this.car?.damage ?? null;
  }

  /** Repairs the vehicle driven last, wholly (null) or in part. */
  mendVehicle(to: Damage | null): void {
    if (this.car) this.car.damage = to;
    this.writeSave();
  }

  /** Where the save puts him while he is in a place that a save cannot lead back to (a hall of its own); null = where he is. */
  savedAt: { x: number; z: number; heading: number } | null = null;

  private writeSave(): void {
    this.saveTimer = 0;
    if (!this.walker || !this.car) return;
    const cp = restOf(this.car);
    const me = this.savedAt && this.mode === 'foot' ? this.savedAt : this.mode === 'car' ? { x: cp.x, z: cp.z, heading: this.car.heading() } : { ...(this.mover?.saveSpot() ?? { x: this.walker.curr.x, z: this.walker.curr.z }), heading: this.walker.heading };
    const feet = this.mode === 'car' ? cp.y - this.car.rideHeight : this.walker.curr.y;
    const storey = me !== this.savedAt && !this.mover && this.otherStorey(me.x, me.z, feet) && { y: feet };
    const vehicles = Object.fromEntries(
      this.cars().filter(({ id }) => !this.fleet.get(id)?.guest).map(({ id, kind, car }) => {
        const p = restOf(car);
        // the height only where it is not the street: a bridge deck, a tunnel
        const other = this.otherStorey(p.x, p.z, p.y - car.rideHeight);
        return [id, { x: p.x, z: p.z, heading: car.heading(), profile: kind, ...(other && { y: p.y - car.rideHeight }), ...(car.damage && { damage: car.damage }), ...(car.look && { look: car.look }) }];
      }),
    );
    const stored = this.stored.save();
    this.save.set('player', { ...me, ...storey, mode: this.mode, vehicle: this.carId, vehicles, ...(stored && { stored }) });
  }
}

const ashore = (at: { x: number; z: number } | null, heading: number): Spot | null => at && { ...at, heading };

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function angleDiff(a: number, b: number): number {
  const d = a - b;
  return Math.atan2(Math.sin(d), Math.cos(d));
}

function lerpAngle(a: number, b: number, t: number): number {
  return a + angleDiff(b, a) * t;
}

function poseHeading(q: THREE.Quaternion): number {
  const fx = -2 * (q.x * q.z + q.w * q.y);
  const fz = -(1 - 2 * (q.x * q.x + q.y * q.y));
  return Math.atan2(-fx, -fz);
}

function pushTrail(trail: Spot[], s: Spot, spacing: number): void {
  const last = trail[trail.length - 1];
  if (last && Math.hypot(last.x - s.x, last.z - s.z) < spacing) return;
  trail.push(s);
  if (trail.length > 40) trail.shift();
}

/** Newest spot that is at least `minDist` away; older ones stay for the next press. */
function popTrail(trail: Spot[], x: number, z: number, minDist: number): Spot | null {
  while (trail.length) {
    const s = trail.pop()!;
    if (Math.hypot(s.x - x, s.z - z) >= minDist) return s;
  }
  return null;
}

export type { Pose };
