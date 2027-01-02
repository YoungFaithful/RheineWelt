// Street furniture and parked cars, from the map to the picture: decides what stands where
// (place-kit.ts, place-cars.ts), hands out one solid body per object, loads the models and draws
// them (layer.ts). Everything is switched in switches.ts.
import * as THREE from 'three';
import { borrow, finerParked } from '../../vehicles/bodies/parked';
import { withNewCars } from '../../vehicles/new-cars';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { lampHeads, lampPoints } from '../night/glow';
import { seedAt, warmUp } from '../night/dark';
import { dataUrl } from '../../core/base';
import { measureBounds } from '../../core/bounds';
import type { GroundAt, Manifest, ObjectCollision } from '../../core/types';
import { postPlace } from '../brook-crossings';
import { isCleared } from '../clearings';
import type { Still } from '../levels';
import { LEFT_BEHIND, until } from '../give-up';
import { breathe } from '../tiles/pace';
import type { CarCatalogue, CarModel, Placed, StreetCatalogue } from './catalogue';
import { graveItems, graveModels } from './grave-look';
import { posterItems, posterModels, posterSheet } from './posters/look';
import { graffitiItems, graffitiModels, graffitiSheet } from './graffiti-look';
import { nearCars } from '../near-cars';
import { InstanceLayer, type LayerItem, type LayerLevel, type LayerModel } from './layer';
import { binModels, binPaint, isBin } from './bin-look';
import { mouldedModels } from './moulded';
import { SIGNAL_LEVELS, buttonPaint, isSignal } from './signal-look';
import { STOP_LEVELS, printItems, printModels, stopFlags, stopName, type Flags } from './stop-look';
import { GLOWS, LEAVES, METALLIC, carMaterials, kitMaterials, lampLightMaterial, rectFromInstance, type CarMaterials, type KitMaterials } from './materials';
import { isPlain } from '../../vehicles/palette';
import { REACH } from '../../vehicles/shade';
import { collisionOf, fetchOk, planTown, surfaceFiles, type DressingPlan, type DressingStats, type PlanInput } from './plan';
import { withSignModels } from './place-signs';
import { loadSigns, SIGNS, type SignBook } from './sign-facts';
import { CYCLE_FACE, drawCycleAtlas } from './cycle-atlas';
import { cycleBook, type CycleBook, type CycleData, type RouteInserts } from './cycle-signs';
import { BIN, SHELTER_LIGHT, isShelter, shelterFit } from './shelter-fit';
import { shelterModels } from './shelter-look';
import { bladeFittings, kitModels, loadSignKit, signKit } from './sign-kit';
import { footOfSign, nameIds, plateItems, plateMaterial, postItems, signIds, signLook } from './sign-layer';
import { buildCase } from './reasons/shelter-case';
import { ownRailings } from '../barriers/own-railing';
import type { KeepFree, SiteTile, readDecks } from './site';
import { sheetAt } from '../../water/flat-water';
import { SurfaceMap } from './surface-map';
import { dressingParts } from './switches';
import { WeedLayer } from './weed-layer';
import type { TimetableFile } from '../stops/board';
import { caseItems, caseModels } from '../stops/case-look';
import { StopSigns } from '../stops/look';
import type { Case } from '../stops/reach';
import type { GardenPart } from './gardens/design';
import { floraLook } from './gardens/flora';
import { layPaint, liftPaint, updateGround } from './gardens/ground';
import { gardenItems, gardenModels } from './gardens/look';
import { pitItems, pitModels } from './pits/look';
import { setPits } from './pits/open';
import { type TilePart } from './tile-plan';
import { isOn } from '../../core/switches';
import { CarportLayer, loadCarports, type CarportLook } from '../carports';
import type { Carport } from '../carports/choose';
import { carportBodies } from '../carports/place';
import type { PlanAnswer, PlanRequest } from './worker';
import { isPost, markPost } from '../finer/posts';
import { finerLampShapes, withFinerLamps } from '../finer/lamps';
import { withRailMasts } from '../rail-wires/mast-model';
import { addRailMasts } from '../rail-wires/look';
import { withTramMasts } from '../tram-wires/mast-model';
import { addMasts, warmTramWires, wireMesh } from '../tram-wires/look';
import { finerBinShapes, finerLook, withFinerBins } from '../finer/bins';
import { statueLayer } from '../statues';

const STREET = dataUrl('/models/street');
const CARS = dataUrl('/models/vehicles');

export { collisionOf, cutOutlines, planDressing, type DressingPlan, type DressingStats, type PlanInput } from './plan';

/** Milliseconds from one flash of an alarm to the next. */
const BLINK = 1000 / 1.5;

type Lift = (x: number, z: number) => number;
type Part = Pick<TilePart, 'objects' | 'cars' | 'decals' | 'graves' | 'graffiti' | 'posters' | 'gardens' | 'pits'>;
/** A list of copies and how what is planned becomes copies in it. */
interface Maker {
  layer: InstanceLayer;
  items(p: Part, lift: Lift, name: string): Iterable<LayerItem>;
}
const catalogues = (): Promise<[StreetCatalogue, CarCatalogue]> =>
  Promise.all([fetchOk(`${STREET}/street.json`).then(async (r) => withRailMasts(withTramMasts(withFinerBins(withFinerLamps(withSignModels((await r.json()) as StreetCatalogue))), isOn('tramWires')), isOn('railWires'))), fetchOk(`${CARS}/parked.json`).then(async (r) => withNewCars((await r.json()) as CarCatalogue))]);

/** What the traffic signs need; null when they are switched off or their files are missing (then the kit's simple signs stand). */
const signBook = async (base: string): Promise<SignBook | null> =>
  isOn('signs')
    ? Promise.all([loadSigns(base), isOn('cycleSigns') ? Promise.all([import('@region/content/cycle.json'), import('@region/content/cycle-routes.json')]) : null]).then(([book, cycle]) => (cycle ? { ...book, cycle: cycleBook(cycle[0].default as unknown as CycleData, cycle[1].default as unknown as RouteInserts) } : book)).catch((e) => {
        console.warn('world: traffic signs not loaded, simple ones are used', e);
        return null;
      })
    : null;

/** Things made between two looks at the clock while a tile comes in. */
const PORTION = 60;
/** Plans on their way to the worker at the same time: one in work, one whose files are being read. */
const IN_WORK = 2;

/**
 * Plans the streets tile by tile in a worker, for loading by distance: first what somebody waits for
 * (`get`), then what comes next on the way (`want`). The reading begins at once round the tiles in `first`.
 */
export class DressingPlanner {
  readonly books = catalogues();
  /** Milliseconds each plan took in the worker. */
  readonly ms: Record<string, number> = {};
  private worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  readonly signs: Promise<SignBook | null>;
  private asked = new Map<string, { answer: Promise<TilePart>; resolve(p: TilePart): void; reject(e: unknown): void }>();
  private queue: string[] = [];
  /** With the worker, and nobody waits for them any more; so many answers of each are thrown away. */
  private left = new Map<string, number>();
  /** Asked for by somebody who waits. */
  private urgent = new Set<string>();
  private failed = new Map<string, number>();
  private working = 0;
  private broken: Error | null = null;

  /** `fences`: the switch `barriers` is on, their module takes its share of the map. `still`: where streets are not laid even (levels.ts). */
  constructor(base: string, manifest: Manifest, first: string[], keepFree: KeepFree[], fences = false, still: Still = { tiles: [], round: [] }) {
    this.worker.onmessage = (e: MessageEvent<PlanAnswer>) => {
      const a = e.data;
      this.working--;
      const left = this.left.get(a.id);
      if (left) {
        if (left > 1) this.left.set(a.id, left - 1);
        else this.left.delete(a.id);
      } else if ('error' in a) this.asked.get(a.id)?.reject(new Error(a.error));
      else {
        this.ms[a.id] = a.ms;
        this.asked.get(a.id)?.resolve(a.part);
      }
      this.pump();
    };
    this.worker.onerror = (e) => {
      this.broken = new Error(`street kit: ${e.message}`);
      for (const q of this.asked.values()) q.reject(this.broken);
    };
    this.send({
      base: new URL(base, location.href).href, manifest, first, fences, whole: isOn('realFences'), railings: isOn('oneRailing'), dry: isOn('bridgeWater'), gardens: (dressingParts().gardens || dressingParts().pits) ?? false,
      level: isOn('levelStreets'), still, even: isOn('realPavements'), drives: isOn('garageDrives'), tidy: isOn('realPavements') && isOn('cleanGround'), land: isOn('streetLand'), crossings: isOn('pavedCrossings'), known: isOn('knownPaving'), alike: isOn('straightFences'), rings: ownRailings(),
    });
    this.signs = signBook(base);
    Promise.all([this.books, this.signs]).then(([[kit, cars], signs]) => this.send({ books: { keepFree, kit, cars, signs, on: dressingParts() } }), () => undefined);
  }

  private send(q: PlanRequest): void {
    this.worker.postMessage(q);
  }

  /** The plan of a tile, before everything that is only wanted. */
  get(id: string): Promise<TilePart> {
    this.urgent.add(id);
    const answer = this.ask(id);
    this.sort(this.queue.filter((o) => !this.urgent.has(o)));
    this.pump();
    return answer;
  }

  /** Tiles that will be needed, the most urgent first; those wanted earlier and no longer in the list are left. */
  want(ids: readonly string[]): void {
    const now = new Set(ids);
    for (const id of this.queue) if (!this.urgent.has(id) && !now.has(id)) this.asked.delete(id);
    for (const id of ids) this.ask(id);
    this.sort(ids);
    this.pump();
  }

  /** Somebody has passed these tiles: their plans are not made, or not to the end. */
  leave(ids: Iterable<string>): void {
    for (const id of ids) {
      const q = this.asked.get(id);
      if (!q || id in this.ms) continue;
      this.urgent.delete(id);
      this.asked.delete(id);
      const n = this.queue.indexOf(id);
      if (n >= 0) this.queue.splice(n, 1);
      else {
        this.left.set(id, (this.left.get(id) ?? 0) + 1);
        this.send({ leave: id });
      }
      q.reject(LEFT_BEHIND);
    }
  }

  /** Tiles whose plans are not there yet. */
  open(): string[] {
    return [...this.asked.keys()].filter((id) => !(id in this.ms));
  }

  private sort(after: readonly string[]): void {
    const queued = new Set(this.queue);
    this.queue = [...new Set([...this.urgent, ...after])].filter((id) => queued.has(id));
  }

  /** Ends the worker: nothing will be planned. */
  stop(): void {
    this.broken ??= new Error('street kit: stopped');
    this.worker.terminate();
  }

  /** Forgets a plan; it would come out the same again. */
  forget(id: string): void {
    if (!(id in this.ms)) return;
    delete this.ms[id];
    this.asked.delete(id);
  }

  private ask(id: string): Promise<TilePart> {
    const known = this.asked.get(id);
    if (known) return known.answer;
    let [resolve, reject] = [(_: TilePart): void => undefined, (_: unknown): void => undefined];
    const answer = new Promise<TilePart>((yes, no) => ([resolve, reject] = [yes, no]));
    answer.then(
      () => this.urgent.delete(id),
      (e: unknown) => {
        if (e === LEFT_BEHIND) return; // may have been asked for again already
        this.urgent.delete(id);
        const n = (this.failed.get(id) ?? 0) + 1;
        this.failed.set(id, n);
        if (n < 3 && !this.broken) this.asked.delete(id); // may be asked for again
      },
    );
    this.asked.set(id, { answer, resolve, reject });
    if (this.broken) reject(this.broken);
    else this.queue.push(id);
    return answer;
  }

  private pump(): void {
    while (this.working < IN_WORK && this.queue.length && !this.broken) {
      this.working++;
      this.send({ plan: this.queue.shift()! });
    }
  }
}

/** Nothing: what is there when the tiles come one by one. */
const NONE: DressingPlan = {
  objects: [], cars: [], decals: [], hedges: [], graves: [], weeds: null, graffiti: [], posters: [], gardens: null, pits: null, carports: [], tramWires: null, railWires: null, shelters: [],
  stats: { kit: { placed: {}, mapped: 0, invented: 0, moved: {}, dropped: {}, notDrawn: {} }, cars: null, bicycles: 0, decals: 0, placeMs: 0 },
};

/** Turns the glowing points of a traffic light's lenses into plain dark ones. The button for people, lower down, stays. */
export function unlight(g: THREE.BufferGeometry): void {
  const [at, colour] = [g.getAttribute('position'), g.getAttribute('color')];
  if (!colour) return;
  for (let i = 0; i < at.count; i++) if (Math.floor(colour.getW(i) * 4 + 0.5) === GLOWS && at.getY(i) > 2) colour.setXYZW(i, 0.01, 0.01, 0.01, 0);
  colour.needsUpdate = true;
}

/** Milliseconds a tile waits for its plan; after that it comes with bare streets and nothing waits for ever. */
const PLAN_WAIT = 90_000;

export class Dressing {
  readonly group = new THREE.Group();
  readonly layers: InstanceLayer[] = [];
  /** Null = switched off. */
  readonly weeds: WeedLayer | null;
  /** What grows in the beds of gardens; null = switched off. */
  readonly beds: WeedLayer | null;
  /** Lamp heads and signs glow; 0 = day, 1 = night. */
  private night = { value: 0 };
  /** Lamp light on the ground, by tile (`''` = everything at once); built when it gets dark. */
  private light = new Map<string, (THREE.Mesh | THREE.Points)[]>();
  private lighting = false;
  /** Lamps that a vehicle felled, and where each lamp's patch of light lies in the mesh of its square. */
  private felled = new Set<string>();
  private patches = new Map<string, { tile: string; key: string; from: number; count: number }>();
  private lightMaterial = lampLightMaterial(this.night);
  /** The overhead lines of trams and railway, one mesh for a tile. */
  private wires = new Map<string, THREE.Mesh>();
  /** The modelled shelters have a light under the roof. */
  private litShelters = false;
  /** What stands in each tile planned so far, when the tiles come and go; null = everything is there. */
  private parts: Map<string, TilePart> | null = null;
  private shown = new Set<string>();
  /** Parked cars and bicycles that somebody took: neither drawn nor solid again, whatever its tile does. */
  readonly gone = new Set<string>();
  /** Parked cars that are away for a while, because their street is closed. */
  private away: ((c: Placed) => boolean) | null = null;
  private make: Maker[] = [];
  /** The traffic lights are the modelled ones, whose lit lamps have places of their own (src/signals/lamp-look.ts). */
  modelledSignals = false;
  /** Boards of the stops; null = the round sign with a name plate. */
  private flags: Flags | null = null;
  /** The points of the traffic lights. */
  private signals: THREE.BufferGeometry[] = [];
  /** Street names of single tiles. */
  private boards = new Map<string, Maker & { free(): void }>();
  private font: Promise<unknown> | null = null;
  /** The signs of the stops, and the list they are drawn from. */
  private stops: { signs: StopSigns; layer: InstanceLayer } | null = null;
  /** Carports of single tiles (`''` = all at once), and what they are made of; null = switched off. */
  readonly carports = new Map<string, CarportLayer>();
  private carportLook: CarportLook | null = null;
  /** Objects with traffic signs on them. */
  private signed = new Map<string, Placed>();

  constructor(
    readonly plan: DressingPlan,
    readonly collision: ObjectCollision[],
    private kit: StreetCatalogue,
    private cars: CarCatalogue,
    private standAt: GroundAt,
    /** Where the plans come from when the tiles come and go; none = the world is there as a whole. */
    private planner: DressingPlanner | null = null,
    private signs: SignBook | null = null,
  ) {
    this.group.name = 'dressing';
    this.weeds = dressingParts().weeds ? new WeedLayer() : null;
    if (this.weeds) this.group.add(this.weeds.group);
    this.beds = planner && dressingParts().gardens ? new WeedLayer(floraLook()) : null;
    if (this.beds) this.group.add(this.beds.group);
    // drawn once, dark and far below: the shaders of the evening are there before the evening
    const speck = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, -999, 0, 0, -999, 0, 0, -999, 0], 3)).setAttribute('aFall', new THREE.Float32BufferAttribute([0, 0, 0], 1));
    this.group.add(warmUp(new THREE.Mesh(speck.setAttribute('aSeed', new THREE.Uint8BufferAttribute([0, 0, 0], 1, true)), this.lightMaterial)), warmUp(lampHeads([0, -999, 0], [false])));
    if (planner) this.parts = new Map();
    this.noteSigns(plan.objects);
  }

  /** For loading by distance: the models are loaded, nothing is planned yet. */
  static async byTile(planner: DressingPlanner, standAt: GroundAt, anisotropy: number): Promise<Dressing> {
    const [[kit, cars], signs] = await Promise.all([planner.books, planner.signs]);
    const d = new Dressing(NONE, [], kit, cars, standAt, planner, signs);
    await d.loadModels(anisotropy);
    return d;
  }

  /** Reads what is needed and decides where everything stands. `base` is the world's folder. */
  static async plan(base: string, manifest: Manifest, tiles: SiteTile[], edges: PlanInput['edges'], standAt: GroundAt, keepFree: KeepFree[]): Promise<Dressing> {
    const [[kit, cars], signs] = await Promise.all([catalogues(), signBook(base)]);
    const surface = new SurfaceMap(manifest.bounds);
    for (const file of await Promise.all(surfaceFiles(base, manifest).map((f) => fetchOk(f).then((r) => r.arrayBuffer())))) surface.add(file);
    const crossings = manifest.bridges ? ((await fetchOk(`${base}/${manifest.bridges.path}/crossings.json`).then((r) => r.json())) as Parameters<typeof readDecks>[0]) : null;
    const plan = planTown({ tiles, edges, surface, standAt, keepFree, kit, cars, signs }, crossings, dressingParts());
    return new Dressing(plan, [...collisionOf(plan, kit, cars), ...carportBodies(plan.carports, standAt)], kit, cars, standAt, undefined, signs);
  }

  get stats(): DressingStats {
    return this.planner ? { ...this.plan.stats, tileMs: this.planner.ms } : this.plan.stats;
  }

  /** Loads the models and builds everything at once. `lift` = how much higher than the ground a carriageway is drawn. */
  async build(anisotropy: number, lift: Lift): Promise<void> {
    await this.loadModels(anisotropy);
    const boards = this.names(this.plan.objects);
    if (boards) {
      this.make.push(boards);
      this.addLayer(boards.layer);
    }
    for (const { layer, items } of this.make) {
      layer.add('', [...items(this.plan, lift, '')]);
      layer.reveal('');
    }
    await this.bringCarports('', this.plan.carports);
    this.carports.get('')?.layer.reveal('');
    const wires = [...(this.plan.tramWires?.wires ?? []), ...(this.plan.railWires?.wires ?? [])];
    if (wires.length) {
      this.addWires('', Float32Array.from(wires));
      this.wires.get('')!.visible = true;
    }
    if (this.plan.weeds) this.weeds?.add('', this.plan.weeds);
    this.weeds?.reveal('');
  }

  // ---------------------------------------------------------------- tile by tile
  /** Tiles that will come soon, the most urgent first. */
  want(ids: readonly string[]): void {
    this.planner?.want(ids.filter((id) => !this.parts!.has(id)));
  }

  /** Somebody has passed these tiles. */
  leave(passed: (id: string) => boolean): void {
    this.planner?.leave(this.planner.open().filter(passed));
  }

  private inTime(plan: Promise<TilePart>): Promise<TilePart> {
    return new Promise((yes, no) => {
      const timer = setTimeout(() => no(new Error('not planned in time')), PLAN_WAIT);
      void plan.then(yes, no).finally(() => clearTimeout(timer));
    });
  }

  /** Waits for the plan of a tile; null (with a warning) when it could not be made: the tile then has bare streets. Null too when it is given up (`signal`). */
  async ready(id: string, signal?: AbortSignal): Promise<TilePart | null> {
    try {
      const p = this.parts!.get(id) ?? this.clearOfBridges(withoutCleared(await until(this.inTime(this.planner!.get(id)), signal)));
      this.parts!.set(id, p);
      this.noteSigns(p.objects);
      return p;
    } catch (e) {
      if (e !== LEFT_BEHIND) console.warn(`world: tile ${id} without street kit`, e);
      return null;
    }
  }

  /** Posts that stood against the coping of a small bridge stand beside it. */
  private clearOfBridges(p: TilePart): TilePart {
    if (!p.objects.some((o) => postPlace(o.id))) return p;
    return { ...p, objects: p.objects.map((o) => {
      const [x, z] = postPlace(o.id) ?? [];
      return x === undefined || z === undefined ? o : { ...o, x, z, y: this.standAt(x, z) ?? o.y };
    }) };
  }

  /** A parked car as it was planned. */
  car(id: string): Placed | null {
    for (const p of this.parts?.values() ?? [this.plan]) {
      const o = p.cars.find((c) => c.id === id);
      if (o) return o;
    }
    return null;
  }

  /** Parked cars of all tiles that are there, without those taken. */
  *carsHere(): Generator<Placed> {
    const plans = this.parts ? [...this.shown].map((id) => this.parts!.get(id)) : [this.plan];
    for (const p of plans) for (const c of p?.cars ?? []) if (!this.gone.has(c.id) && !this.away?.(c)) yield c;
  }

  /** The bicycles of each plan, looked for once. */
  private bicycles = new WeakMap<Part, Placed[]>();
  /** Bicycles at stands and fences in all tiles that are there, without those taken. */
  *bikesHere(): Generator<Placed> {
    const plans = this.parts ? [...this.shown].map((id) => this.parts!.get(id)) : [this.plan];
    for (const p of plans) {
      if (!p) continue;
      let list = this.bicycles.get(p);
      if (!list) this.bicycles.set(p, (list = p.objects.filter((o) => o.model.startsWith('bicycle-'))));
      for (const b of list) if (!this.gone.has(b.id)) yield b;
    }
  }

  carModel(model: string): CarModel {
    return this.cars.models[model]!;
  }

  /** Takes a parked car, with its shade, or a bicycle out of the picture for good. */
  takeCar(id: string): void {
    this.gone.add(id);
    this.show(id, false);
  }

  /** Parked cars stay away where `test` is true, until the next call; null = all are back. Returns whose picture changed, by tile. */
  keepAway(test: ((c: Placed) => boolean) | null): { tile: string; left: string[]; back: string[] }[] {
    const was = this.away;
    this.away = test;
    const out: { tile: string; left: string[]; back: string[] }[] = [];
    for (const [tile, p] of this.parts ?? [['', this.plan] as const]) {
      const change = { tile, left: [] as string[], back: [] as string[] };
      for (const c of p?.cars ?? []) {
        const [before, now] = [was?.(c) ?? false, test?.(c) ?? false];
        if (before === now || this.gone.has(c.id)) continue;
        change[now ? 'left' : 'back'].push(c.id);
        this.show(c.id, !now);
      }
      if (change.left.length || change.back.length) out.push(change);
    }
    return out;
  }

  /** Lets go of the plans of tiles far away. */
  keep(near: (id: string) => boolean): void {
    for (const id of Object.keys(this.planner?.ms ?? {})) {
      if (this.shown.has(id) || near(id)) continue;
      for (const o of this.parts!.get(id)?.objects ?? []) this.signed.delete(o.id);
      this.parts!.delete(id);
      this.planner!.forget(id);
    }
  }

  /** What stands in each tile that is in the picture (`''` = everything at once). */
  *squares(): Generator<readonly [string, readonly Placed[]]> {
    if (!this.parts) yield ['', this.plan.objects];
    else for (const id of this.shown) yield [id, this.parts.get(id)!.objects];
  }

  /** Puts out the lights painted on the traffic lights, for good: somebody else shows the real ones (src/signals/lenses.ts). */
  lightsOut(): void {
    for (const g of this.signals) unlight(g);
  }

  /** What is solid in a tile. */
  collisionIn(id: string): ObjectCollision[] {
    const p = this.parts?.get(id);
    const away = new Set(this.away ? p?.cars.filter(this.away).map((c) => c.id) : []);
    return p ? [...collisionOf(p, this.kit, this.cars), ...(this.carportLook ? carportBodies(p.carports, this.standAt) : [])].filter((o) => !this.gone.has(o.id) && !away.has(o.id)) : [];
  }

  /** Garden hedges invented in a tile: the vegetation draws them. */
  hedgesIn(id: string): DressingPlan['hedges'] {
    return this.parts?.get(id)?.hedges ?? [];
  }

  /** Gardens of a tile: their fences and trees are drawn by the modules for those (tiles/stream.ts). */
  gardensIn(id: string): GardenPart | null {
    return this.parts?.get(id)?.gardens ?? null;
  }

  /** Makes the copies of a tile, in slices (tiles/pace.ts); nothing of it is seen before `reveal`. */
  async bring(id: string, lift: Lift): Promise<void> {
    const p = this.parts?.get(id);
    if (!p) return;
    setPits(id, p.pits?.pits ?? []);
    const boards = this.names(p.objects);
    await breathe();
    if (boards) {
      this.boards.set(id, boards);
      this.addLayer(boards.layer);
    }
    for (const { layer, items } of boards ? [...this.make, boards] : this.make) {
      let portion: LayerItem[] = [];
      for (const i of items(p, lift, id)) {
        if (layer.has(i.id)) continue;
        portion.push(i);
        if (portion.length < PORTION) continue;
        layer.add(id, portion);
        portion = [];
        await breathe();
      }
      layer.add(id, portion);
      await breathe();
    }
    await this.bringCarports(id, p.carports);
    if (p.wires) this.addWires(id, p.wires);
    if (p.weeds) this.weeds?.add(id, p.weeds);
    if (p.gardens) {
      this.beds?.add(id, p.gardens.beds);
      liftPaint(id);
      layPaint(id, p.gardens.paint);
    }
    for (const o of this.gone) this.show(o, false);
    if (this.away) for (const c of p.cars) if (this.away(c)) this.show(c.id, false);
    if (this.night.value > 0) await this.lightTile(id, p.objects);
  }

  /** Hidden until its tile is revealed. */
  private addWires(id: string, list: Float32Array): void {
    if (this.wires.has(id)) return;
    const mesh = wireMesh(list, list[0]!, list[2]!);
    mesh.visible = false;
    this.wires.set(id, mesh);
    this.group.add(mesh);
  }

  private async bringCarports(id: string, list: readonly Carport[]): Promise<void> {
    if (!this.carportLook || !list.length || this.carports.has(id)) return;
    const made = new CarportLayer(this.carportLook);
    this.carports.set(id, made);
    this.addLayer(made.layer);
    await made.add(id, list, this.standAt);
  }

  /** Outlines whose plain roof on posts gives way to a carport; `''` = in all tiles. */
  carportRings(id: string): number[][] {
    if (!this.carportLook) return [];
    return (this.parts ? (this.parts.get(id)?.carports ?? []) : this.plan.carports).map((c) => c.ring);
  }

  reveal(id: string): void {
    if (!this.parts?.has(id)) return;
    this.shown.add(id);
    for (const l of this.layers) l.reveal(id);
    const wires = this.wires.get(id);
    if (wires) wires.visible = true;
    this.weeds?.reveal(id);
    this.beds?.reveal(id);
    for (const m of this.light.get(id) ?? []) m.visible = this.night.value > 0;
  }

  /** Takes a tile out of the picture and frees what was made for it. Does nothing for one that is not there. */
  drop(id: string): void {
    this.shown.delete(id);
    // when it comes back, everything stands again
    if (this.felled.size) for (const o of this.parts?.get(id)?.objects ?? []) this.felled.delete(o.id);
    for (const l of this.layers) l.remove(id);
    const wires = this.wires.get(id);
    wires?.removeFromParent();
    wires?.geometry.dispose();
    this.wires.delete(id);
    this.weeds?.remove(id);
    this.beds?.remove(id);
    liftPaint(id);
    setPits(id, []);
    const boards = this.boards.get(id);
    if (boards) {
      this.layers.splice(this.layers.indexOf(boards.layer), 1);
      boards.free();
      this.boards.delete(id);
    }
    const carports = this.carports.get(id);
    if (carports) {
      this.layers.splice(this.layers.indexOf(carports.layer), 1);
      carports.free();
      this.carports.delete(id);
    }
    for (const m of this.light.get(id) ?? []) {
      m.removeFromParent();
      m.geometry.dispose();
    }
    this.light.delete(id);
  }

  /** Objects and cars that are drawn, tile by tile. */
  inPicture(): Record<string, { objects: number; cars: number }> {
    return Object.fromEntries([...this.shown].map((id) => [id, { objects: this.parts!.get(id)!.objects.length, cars: this.parts!.get(id)!.cars.length }]));
  }

  /** Loads the models and gets the lists ready, still empty. */
  async loadModels(anisotropy: number): Promise<void> {
    const loader = new GLTFLoader();
    const meshes = async (url: string): Promise<Map<string, THREE.BufferGeometry>> => {
      const gltf = await loader.loadAsync(url);
      measureBounds(gltf.scene);
      const out = new Map<string, THREE.BufferGeometry>();
      // the loader drops dots from node names; the mesh name in the file is kept in the parser's data
      const names = (gltf.parser.json as { meshes: { name: string }[] }).meshes.map((m) => m.name);
      await Promise.all(names.map(async (name, i) => out.set(name, ((await gltf.parser.getDependency('mesh', i)) as THREE.Mesh).geometry)));
      for (const g of out.values()) {
        g.computeBoundingSphere();
        g.computeBoundingBox();
      }
      return out;
    };
    this.font ??= new FontFace('Barlow Semi Condensed', `url(${STREET}/barlow-semi-condensed-600.woff2)`, { weight: '600' }).load().then((f) => document.fonts.add(f));
    await this.font;
    const on = dressingParts();
    const parked = this.planner ? on.parked : this.plan.cars.length > 0;
    const [kitMeshes, kitLook, carMeshes, carLook, lamps, finerBins] = await Promise.all([
      meshes(`${STREET}/kit.glb`), kitMaterials(STREET, this.night, anisotropy),
      parked ? meshes(`${CARS}/parked.glb`) : new Map<string, THREE.BufferGeometry>(),
      parked ? carMaterials(CARS, this.cars.plateCell, anisotropy) : null,
      finerLampShapes(),
      finerBinShapes(),
      this.signs ? this.addSigns(this.signs, anisotropy) : null,
    ]);
    for (const [name, g] of [...lamps, ...finerBins]) kitMeshes.set(name, g);
    if (on.tramWires) addMasts(kitMeshes);
    if (on.railWires) addRailMasts(kitMeshes);
    if (on.tramWires || on.railWires) warmTramWires();
    if (isOn('finerProps')) for (const [name, g] of kitMeshes) if (isPost(name)) markPost(g);
    if (on.reasons) buildCase(kitMeshes, kitLook.glass);
    const statues = await statueLayer(kitLook);
    if (statues) this.addLayer(statues);
    const bins = carLook && isOn('mouldedBins') ? await binModels(carLook.opaque) : null;
    // without `signals` nobody lights the lamps of the modelled ones: the kit's have theirs painted on
    const lights = carLook && isOn('mouldedSignals') ? await mouldedModels('signals.glb', carLook.opaque, SIGNAL_LEVELS, 3.8) : null;
    this.modelledSignals = lights !== null;
    const stops = carLook && this.flags ? await mouldedModels('stops.glb', carLook.opaque, STOP_LEVELS, 3.4) : null;
    const shelters = carLook && isOn('mouldedShelters') ? await shelterModels(carLook.opaque, carLook.glass, kitLook.glass, kitLook.opaque) : null;
    this.litShelters = shelters !== null;
    this.addKit(kitMeshes, kitLook, (model) => (bins !== null && isBin(model)) || (lights !== null && isSignal(model)) || (shelters !== null && isShelter(model)));
    if (shelters) {
      this.layer(new InstanceLayer('shelters', shelters, { name: 'iPaint', size: 4 }), function* (p) {
        for (const o of p.objects) {
          if (!isShelter(o.model)) continue;
          const { model, scale } = o.model === BIN ? { model: 'bin', scale: 1 } : shelterFit(o.scaleX);
          yield { id: o.id, model, matrix: matrixOf({ ...o, scaleX: scale }), data: [1, 1, 1, 0] };
        }
      });
    }
    if (lights) {
      this.layer(new InstanceLayer('traffic lights', lights, { name: 'iPaint', size: 4 }), function* (p) {
        for (const o of p.objects) if (isSignal(o.model)) yield { id: o.id, model: 'light', matrix: matrixOf(o), data: buttonPaint(o) };
      });
    }
    if (stops) {
      const flags = this.flags;
      this.layer(new InstanceLayer('stop posts', stops, { name: 'iPaint', size: 4 }), function* (p) {
        for (const o of p.objects) if (stopName(o, flags) !== null) yield { id: `${o.id}#post0`, model: 'stop', matrix: matrixOf({ ...o, scaleX: 1 }), data: [1, 1, 1, 0] };
      });
    }
    if (bins) {
      this.layer(new InstanceLayer('house bins', bins, { name: 'iPaint', size: 4 }), function* (p) {
        for (const o of p.objects) {
          if (!isBin(o.model)) continue;
          const [model, data] = binPaint(o);
          yield { id: o.id, model, matrix: matrixOf(o), data };
        }
      });
    }
    if (on.carports)
      this.carportLook = await loadCarports(kitLook).catch((e) => {
        console.warn('world: carports not loaded, the plain roofs stay', e);
        return null;
      });
    if (on.graffiti) this.layer(new InstanceLayer('graffiti', graffitiModels(graffitiSheet(anisotropy)), { name: 'iPaint', size: 4 }), (p) => graffitiItems(p.graffiti));
    if (on.posters) this.layer(new InstanceLayer('posters', posterModels(posterSheet(anisotropy, on.reasons), on.reasons ? this.night : null), { name: 'iRect', size: 4 }), (p) => posterItems(p.posters, on.reasons));
    if (on.stops && this.signs) {
      const times = isOn('stopTimetables') ? await import('@region/content/traffic/timetables.json').then((m) => m.default as unknown as TimetableFile).catch((e) => {
        console.warn('world: timetables not loaded, the cases keep their grey bars', e);
        return null;
      }) : null;
      const cases = times && carLook && isOn('mouldedCases') ? await caseModels(carLook.opaque, carLook.glass) : null;
      const signs = new StopSigns(this.night, anisotropy, times, isOn('timetableFilm'), cases !== null, shelters !== null && isOn('shelterTimetables'));
      const layer = new InstanceLayer('stop signs', signs.models, { name: 'iSheet', size: 4 });
      this.stops = { signs, layer };
      // a stop with a modelled post and board of its own (stop-look.ts) gets no second sign
      const flags = stops ? this.flags : null;
      const other = (o: Placed): boolean => stopName(o, flags) !== null;
      this.layer(layer, (p) => signs.items(p.objects, matrixOf, other));
      if (cases) this.layer(new InstanceLayer('timetable cases', cases, { name: 'iPaint', size: 4 }), (p) => caseItems(p.objects, matrixOf, other));
    }
    if (on.graves) this.layer(new InstanceLayer('graves', graveModels(this.night), { name: 'iTint', size: 4 }), (p) => graveItems(p.graves, matrixOf));
    if (this.beds) this.layer(new InstanceLayer('gardens', gardenModels(), { name: 'iTint', size: 4 }), (p) => gardenItems(p.gardens?.things ?? [], matrixOf));
    if (on.pits) this.layer(new InstanceLayer('tree pits', pitModels(), { name: 'iTint', size: 4 }), (p, lift) => pitItems(p.pits?.pits ?? [], p.pits?.hoops ?? [], matrixOf, lift));
    if (carLook) {
      for (const [id, m] of Object.entries(this.cars.models)) if (m.instead) borrow(carMeshes, m.instead.of, id);
      await finerParked(carMeshes, Object.keys(this.cars.models));
      this.addCars(carMeshes, carLook);
    }
    if (this.planner ? on.wear : this.plan.decals.length) this.addDecals(kitLook.decal);
  }

  private addLayer(layer: InstanceLayer): void {
    this.layers.push(layer);
    this.group.add(layer.group);
  }

  private layer(layer: InstanceLayer, items: Maker['items']): void {
    this.addLayer(layer);
    this.make.push({ layer, items });
  }

  private addKit(meshes: Map<string, THREE.BufferGeometry>, look: KitMaterials, apart: (model: string) => boolean = () => false): void {
    const models = new Map<string, LayerModel>();
    for (const [id, m] of Object.entries(this.kit.models)) {
      const parts = (level: string): LayerLevel['parts'] => (['opaque', 'cutout', 'glass'] as const).flatMap((k) => {
        const geometry = meshes.get(`${id}.${level}.${k}`);
        return geometry ? [{ geometry, material: look[k] }] : [];
      });
      if (id.startsWith('traffic-light')) for (const level of ['near', 'far']) this.signals.push(...parts(level).map((p) => p.geometry));
      const near = parts('near');
      const far = m.tris.far ? parts('far') : near;
      const small = m.collision.shape === 'none';
      const thrown = isOn('furnitureShadows');
      const slender = thrown && m.tall === true && m.collision.shape === 'cylinder' && Math.max(m.size[0], m.size[2]) < m.size[1];
      const shadow = small || slender ? 'receive' : 'both';
      const caster = m.tall || (thrown && !small) ? far.find((p) => p.material === look.opaque)?.geometry : undefined;
      models.set(id, {
        levels: [{ parts: near, to: m.near, shadow }, { parts: far, to: m.far, shadow }],
        ...(caster ? { caster, ...(slender ? { throws: 'slender' } : m.tall ? {} : { throws: 'low' }) } : {}),
        radius: Math.hypot(m.size[0], m.size[1], m.size[2]),
      });
    }
    this.layer(new InstanceLayer('street kit', models), function* (p) {
      for (const o of p.objects) {
        if (apart(o.model)) continue;
        const l = finerLook(o);
        yield { id: o.id, model: l.model, matrix: matrixOf(l) };
      }
    });
  }

  /** The parked cars, once there are any. */
  private parked: InstanceLayer | null = null;

  private addCars(meshes: Map<string, THREE.BufferGeometry>, look: CarMaterials): void {
    const models = new Map<string, LayerModel>();
    for (const [id, m] of Object.entries(this.cars.models)) {
      const body = meshes.get(`${id}.near.opaque`);
      if (body) this.bodies.set(id, body);
      const parts = (level: string): LayerLevel['parts'] => (['opaque', 'glass'] as const).flatMap((k) => {
        const geometry = meshes.get(`${id}.${level}.${k}`);
        return geometry ? [{ geometry, material: look[k] }] : [];
      });
      const hull = parts('hull');
      models.set(id, {
        levels: [{ parts: parts('near'), to: 17, shadow: 'both' }, { parts: parts('far'), to: 110, shadow: 'both' }, { parts: hull, to: 260, shadow: 'receive' }],
        caster: hull[0]!.geometry,
        radius: Math.hypot(m.size[0] / 2, m.size[1], m.size[2] / 2),
      });
    }
    const colour = new THREE.Color();
    const book = this.cars.models;
    this.parked = new InstanceLayer('parked cars', models, { name: 'iPaint', size: 4 });
    this.layer(this.parked, function* (p, lift) {
      for (const o of p.cars) {
        const fixed = book[o.model]!.paint;
        if (fixed) colour.setRGB(...fixed, THREE.LinearSRGBColorSpace);
        else colour.set(o.paint!);
        yield { id: o.id, model: o.model, matrix: matrixOf(o, lift(o.x, o.z)), data: [colour.r, colour.g, colour.b, (o.plate ?? 0) + (fixed || isPlain(o.paint!) ? 0 : METALLIC)] };
      }
    });
    // the dark patch under each car, one flat rectangle for all
    const flat = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const worked = isOn('carShade');
    const under = new Map<string, LayerModel>([['shade', { levels: [{ parts: [{ geometry: flat, material: look.shadow }], to: 60, shadow: 'none' }], radius: 1 }]]);
    this.layer(new InstanceLayer('parked car shade', under, worked ? { name: 'iShade', size: 4 } : null), function* (p, lift) {
      for (const o of p.cars) {
        const { box, wheels, shadow } = book[o.model]!;
        if (worked) {
          const [w, l, mid] = [box.halfExtents[0], box.halfExtents[2], box.centre[2]];
          const zs = wheels.map((q) => q[1] - mid);
          const matrix = matrixOf(o, lift(o.x, o.z) + 0.015).multiply(new THREE.Matrix4().makeTranslation(0, 0, mid)).multiply(new THREE.Matrix4().makeScale((w + REACH) * 2, 1, (l + REACH) * 2));
          yield { id: `shade ${o.id}`, model: 'shade', matrix, data: [w, l, Math.min(...zs), Math.max(...zs)] };
          continue;
        }
        const [x0, z0, x1, z1] = shadow;
        const matrix = matrixOf(o, lift(o.x, o.z) + 0.015).multiply(new THREE.Matrix4().makeTranslation((x0 + x1) / 2, 0, (z0 + z1) / 2)).multiply(new THREE.Matrix4().makeScale(x1 - x0, 1, z1 - z0));
        yield { id: `shade ${o.id}`, model: 'shade', matrix };
      }
    });
  }

  private addDecals(material: THREE.Material): void {
    const flat = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const models = new Map<string, LayerModel>([['decal', { levels: [{ parts: [{ geometry: flat, material }], to: 55, shadow: 'receive' }], radius: 1 }]]);
    const [ex, ey, ez] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    const { standAt } = this;
    const book = this.kit.decals;
    this.layer(new InstanceLayer('street wear', models, { name: 'iRect', size: 4 }), function* (p, lift, name) {
      for (const [i, d] of p.decals.entries()) {
        const { size, uv } = book[d.kind]!;
        const y = standAt(d.x, d.z);
        if (y === null) continue;
        // lies in the slope of the ground
        const h = (dx: number, dz: number): number => standAt(d.x + dx, d.z + dz) ?? y;
        const slope = (a: number, b: number): number => (!d.gutter ? a - b : Math.abs(a - y) < Math.abs(b - y) ? 2 * (a - y) : 2 * (y - b));
        let up = 0;
        if (d.long && !d.gutter) {
          // a long piece rests on the heights at its own ends, so that the next one meets it, and nowhere under the road,
          // which waves by some centimetres within a few metres
          const [cx, sx] = [Math.cos(d.rotation), Math.sin(d.rotation)];
          const [L, W] = [(size[0] * d.scale * d.long) / 2, (size[1] * d.scale) / 2];
          const on = (a: number, b: number): number => h(cx * L * a + sx * W * b, -sx * L * a + cx * W * b);
          const [a0, a1, b0, b1] = [on(-1, 0), on(1, 0), on(0, -1), on(0, 1)];
          const [ka, kb] = [(a1 - a0) / 2, (b1 - b0) / 2];
          for (const a of [-1, -0.5, 0, 0.5, 1]) for (const b of [-1, 0, 1]) up = Math.max(up, on(a, b) - y - ka * a - kb * b);
          up = Math.min(up, 0.03);
          ey.set(-(cx * ka) / L - (sx * kb) / W, 1, (sx * ka) / L - (cx * kb) / W).normalize();
        } else ey.set(slope(h(-0.5, 0), h(0.5, 0)), 1, slope(h(0, -0.5), h(0, 0.5))).normalize();
        if (ey.y < 0.985) continue; // over a kerb
        ex.set(Math.cos(d.rotation), 0, -Math.sin(d.rotation)).projectOnPlane(ey).normalize();
        ez.crossVectors(ex, ey);
        const matrix = new THREE.Matrix4().makeBasis(ex.clone().multiplyScalar(size[0] * d.scale * (d.long ?? 1)), ey.clone(), ez.clone().multiplyScalar(size[1] * d.scale)).setPosition(d.x, y + up + lift(d.x, d.z) + 0.012, d.z);
        // opacity in whole hundredths on top of the last texture coordinate (materials.ts)
        const [u0, u1] = d.cut ? d.cut.map((c) => uv[0] + (uv[2] - uv[0]) * c) as [number, number] : [uv[0], uv[2]];
        yield { id: `decal ${name} ${i}`, model: 'decal', matrix, data: [u0, uv[3], u1, uv[1] + 2 * (Math.round(d.alpha * 100) + (d.kind === 'decal-leaves' ? LEAVES : 0))] };
      }
    });
  }

  /** Metres that the blade with a name is long. */
  private widths = new Map<string, number>();

  /** Street-name boards: the real names of these objects, all on one picture. */
  private names(objects: readonly Placed[]): (Maker & { free(): void }) | null {
    const names = [...new Set(objects.flatMap((o) => o.blades?.map((b) => b.name) ?? []))];
    if (!names.length) return null;
    // many names share one picture at 0.6 of the size: sharp from 2 m on
    const k = names.length > 60 ? 0.6 : 1;
    const [W, H] = [1024, 96];
    const canvas = document.createElement('canvas');
    canvas.width = 2 * W;
    const g = canvas.getContext('2d')!;
    const font65 = '600 65px "Barlow Semi Condensed"';
    g.font = font65;
    // in rows, each filled from the left
    let [px, row] = [0, 0];
    const spots = names.map((name) => {
      const w = Math.min(W, Math.max(230, Math.ceil(g.measureText(name).width) + 60));
      if ((px + w) * k > canvas.width) [px, row] = [0, row + 1];
      const spot = { name, x: px, y: row * H, w };
      px += w;
      return spot;
    });
    canvas.height = Math.ceil((row + 1) * H * k);
    const [CW, CH] = [canvas.width / k, canvas.height / k];
    g.scale(k, k);
    const at = new Map<string, { rect: number[]; width: number }>();
    for (const { name, x, y, w } of spots) {
      g.font = font65;
      g.fillStyle = '#14161c';
      g.fillRect(x, y, w, H);
      g.strokeStyle = g.fillStyle = '#eeeeea';
      g.lineWidth = 2.6;
      g.beginPath();
      g.roundRect(x + 6, y + 6, w - 12, H - 12, 10);
      g.stroke();
      g.textAlign = 'center';
      g.fillText(name, x + w / 2, y + 70, w - 40);
      this.widths.set(name, (w / H) * 0.175);
      at.set(name, { rect: [x / CW, y / CH, (x + w) / CW, (y + H) / CH], width: (w / H) * 0.175 });
    }
    const map = new THREE.CanvasTexture(canvas);
    map.flipY = false;
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;
    const material = new THREE.MeshStandardMaterial({ map, roughness: 0.4 });
    material.name = 'street names';
    rectFromInstance(material, 'street-names', false);
    // a plate one metre long from the post outwards; both faces carry the text
    const plate = new THREE.BoxGeometry(1, 0.175, 0.018).translate(0.5, 0, 0);
    const [uv, normal, position] = [plate.getAttribute('uv'), plate.getAttribute('normal'), plate.getAttribute('position')];
    for (let i = 0; i < uv.count; i++) {
      const u = normal.getZ(i) < -0.5 ? 1 - position.getX(i) : position.getX(i);
      if (Math.abs(normal.getZ(i)) > 0.5) uv.setXY(i, u, 0.5 - position.getY(i) / 0.175);
      else uv.setXY(i, 0.01, 0.02);
    }
    const models = new Map<string, LayerModel>([['name', { levels: [{ parts: [{ geometry: plate, material }], to: 130, shadow: 'both' }], radius: 1.8 }]]);
    const layer = new InstanceLayer('street names', models, { name: 'iRect', size: 4 });
    const items: Maker['items'] = function* (p) {
      for (const o of p.objects) {
        for (const [i, b] of (o.blades ?? []).entries()) {
          const { rect, width } = at.get(b.name)!;
          const matrix = bladeMatrix(o, b, width);
          yield { id: `${o.id}#name${i}`, model: 'name', matrix, data: rect };
        }
      }
    };
    const free = (): void => {
      layer.dispose();
      plate.dispose();
      material.dispose();
      map.dispose();
    };
    return { layer, items, free };
  }

  private async cyclePicture(book: CycleBook, anisotropy: number): Promise<THREE.Texture> {
    await new FontFace(CYCLE_FACE, `url(${STREET}/barlow-semi-condensed-600.woff2)`, { weight: '600' }).load().then((f) => document.fonts.add(f), (e: unknown) => console.warn('world: typeface of the cycle signs', e));
    const t = new THREE.CanvasTexture(drawCycleAtlas(book));
    t.flipY = false;
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = anisotropy;
    return t;
  }

  /** Traffic signs: one list for the faces, one for the boards with words, one for all posts. */
  private async addSigns(book: SignBook, anisotropy: number): Promise<void> {
    const picture = async (url: string): Promise<THREE.Texture> => {
      const t = await new THREE.TextureLoader().loadAsync(url);
      t.flipY = false;
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = anisotropy;
      return t;
    };
    const [faces, words] = await Promise.all([picture(`${SIGNS}/signs.webp`), book.words ? picture(book.words) : null, loadSignKit()]);
    const cycle = book.cycle ? await this.cyclePicture(book.cycle, anisotropy) : null;
    const look = signLook(faces, words, this.night, cycle);
    const shapes = signKit();
    const { widths } = this;
    if (shapes) {
      this.layer(new InstanceLayer('street name frames', kitModels(shapes)), function* (p) {
        for (const o of p.objects) if (o.blades?.length) yield* bladeFittings(`${o.id}#hold`, footOfSign(o, matrixOf), o.signs?.radius ?? null, o.blades.map((b) => ({ matrix: bladeMatrix(o, b, widths.get(b.name) ?? 0.8), y: b.y, turn: b.rotation - o.rotation })));
      });
    }
    const flags = isOn('mouldedStops') && isOn('parkedCars') ? await stopFlags(book) : null;
    if (flags) {
      const print = printModels(plateMaterial(await picture(flags.picture), this.night));
      this.layer(new InstanceLayer('stop boards', print, { name: 'iRect', size: 4 }), (p) => printItems(p.objects, flags, matrixOf, isOn('stopSigns') && isOn('stopTimetables')));
    }
    this.flags = flags;
    const plain = (p: { objects: readonly Placed[] }): readonly Placed[] => (flags ? p.objects.filter((o) => stopName(o, flags) === null) : p.objects);
    for (const l of look.plates) this.layer(new InstanceLayer(l.name, l.models, { name: 'iRect', size: 4 }), (p) => plateItems(plain(p), book, l.words, matrixOf, l.cycle));
    this.layer(new InstanceLayer('sign posts', look.posts), (p) => postItems(plain(p), matrixOf, book));
  }

  /** Indicators of parked cars whose alarm goes: car id and until when, in milliseconds. */
  private alarms = new Map<string, number>();
  private blinkers = lampPoints(32, 0.6);

  /** All four corners of a parked car blink for so many seconds. */
  alarm(id: string, seconds: number): void {
    if (!this.blinkers.root.parent) this.group.add(this.blinkers.root);
    this.alarms.set(id, performance.now() + seconds * 1000);
  }

  private blink(): void {
    if (!this.alarms.size) return;
    const now = performance.now();
    this.blinkers.begin();
    for (const [id, until] of this.alarms) {
      const car = this.gone.has(id) ? undefined : this.car(id);
      const at = car && this.layers.find((l) => l.has(id))?.matrixOf(id);
      if (!car || !at || now > until) {
        this.alarms.delete(id);
        continue;
      }
      if (now % BLINK > BLINK / 2) continue;
      for (const c of this.cornersOf(car.model)) this.blinkers.add(this.corner.copy(c).applyMatrix4(at), 1.8, 0.62, 0.02);
    }
    this.blinkers.end();
  }
  private corner = new THREE.Vector3();
  private bodies = new Map<string, THREE.BufferGeometry>();
  private corners = new Map<string, THREE.Vector3[]>();

  /** Where a car's indicators sit, near enough: the point of the body farthest out to each corner, at the height of the lamps. */
  private cornersOf(model: string): THREE.Vector3[] {
    let list = this.corners.get(model);
    if (list) return list;
    const p = this.bodies.get(model)?.getAttribute('position');
    list = [];
    for (const x of [-1, 1]) for (const z of [-1, 1]) {
      const best = new THREE.Vector3();
      for (let i = 0; p && i < p.count; i++) if (p.getY(i) > 0.6 && p.getY(i) < 0.88 && 1.7 * p.getX(i) * x + p.getZ(i) * z > 1.7 * best.x * x + best.z * z) best.fromBufferAttribute(p, i);
      if (best.lengthSq()) list.push(best.add(new THREE.Vector3(x * 0.03, 0, z * 0.03)));
    }
    this.corners.set(model, list);
    return list;
  }

  /** The timetables at the stops, for whoever stands in front of one (switch `stopTimetables`); null without them. */
  timetables(): { times: TimetableFile; near(x: number, z: number, r: number): Case[] } | null {
    const stops = this.stops;
    const times = stops?.signs.times;
    return stops && times ? { times, near: (x, z, r) => stops.signs.cases(stops.layer, x, z, r) } : null;
  }

  /** Once per picture. `growth`: the detail of what grows. */
  update(camera: THREE.PerspectiveCamera, detail: number, growth = 1): void {
    this.blink();
    this.weeds?.update(camera, growth);
    if (this.beds) {
      this.beds.update(camera, growth);
      updateGround({ x: camera.matrixWorld.elements[12]!, z: camera.matrixWorld.elements[14]! });
    }
    if (this.stops) this.stops.signs.update(this.stops.layer, camera);
    if (this.parked) this.parked.first = nearCars.metres;
    for (const l of this.layers) {
      l.reach = 0.6 + 0.4 * detail;
      l.update(camera);
    }
    if (!this.parts || this.lighting || this.night.value === 0) return;
    // it got dark while tiles were there: one after the other gets its lamp light
    for (const id of this.shown) {
      if (this.light.has(id)) continue;
      this.lighting = true;
      void this.lightTile(id, this.parts.get(id)!.objects).then(() => (this.lighting = false));
      return;
    }
  }

  setNight(night: number): void {
    this.night.value = night;
    if (night > 0 && !this.parts && !this.light.size) for (const l of this.pools('', this.plan.objects)) void l;
    for (const [id, list] of this.light) for (const m of list) m.visible = night > 0 && (!this.parts || this.shown.has(id));
  }

  private async lightTile(id: string, objects: readonly Placed[]): Promise<void> {
    if (this.light.has(id)) return;
    this.light.set(id, []);
    for (const step of this.pools(id, objects)) {
      void step;
      await breathe();
      if (!this.light.has(id)) return; // the tile went meanwhile
    }
  }

  /** Light of the lamps on the ground: round patches that follow the ground, joined per 125 m square. A generator: lamp by lamp. */
  private *pools(id: string, objects: readonly Placed[]): Generator<void> {
    const cells = new Map<string, { p: number[]; fall: number[]; seed: number[]; index: number[]; heads: number[]; seeds: number[]; ids: string[] }>();
    const [RINGS, STEPS] = [8, 24]; // fine enough to follow kerbs and verges
    for (const o of objects) {
      const tube = this.litShelters && o.model === 'shelter';
      const light = tube ? SHELTER_LIGHT : this.kit.models[o.model]!.light;
      if (!light) continue;
      const [c, s] = [Math.cos(o.rotation), Math.sin(o.rotation)];
      const [cx, cz] = [o.x + c * light[0] + s * light[2], o.z - s * light[0] + c * light[2]];
      const reach = tube ? 4.2 : 7 + light[1] * 1.25;
      const key = `${Math.floor(cx / 125)}_${Math.floor(cz / 125)}`;
      let cell = cells.get(key);
      if (!cell) cells.set(key, (cell = { p: [], fall: [], seed: [], index: [], heads: [], seeds: [], ids: [] }));
      const base = cell.fall.length;
      const seed = seedAt(o.x, o.z); // the lamp's glass works out the same (materials.ts)
      if (!tube) { // a tube has no bright point to shine from afar
        cell.heads.push(cx, o.y + light[1] - 0.05, cz);
        cell.ids.push(o.id);
        cell.seeds.push(seed);
      }
      this.patches.set(o.id, { tile: id, key, from: base, count: (RINGS + 1) * STEPS });
      for (let r = 0; r <= RINGS; r++) {
        for (let q = 0; q < STEPS; q++) {
          const d = (reach * r) / RINGS;
          const [x, z] = [cx + Math.cos((q / STEPS) * 2 * Math.PI) * d, cz + Math.sin((q / STEPS) * 2 * Math.PI) * d];
          const at = this.standAt(x, z);
          const ground = at === null || at < o.y - 1.5 ? o.y : at; // a lamp over a tunnel lights the street, not the ground dug out under it
          const water = sheetAt(x, z) ?? -Infinity;
          const wet = water > ground; // the patch lies on the water, not on its bed, and water is not brightened: it only mirrors
          cell.p.push(x, Math.max(ground, water) + 0.1, z);
          cell.seed.push(seed * 255);
          cell.fall.push(wet || this.felled.has(o.id) ? 0 : 1 - r / RINGS);
          if (r === RINGS) continue;
          const [a, b] = [base + r * STEPS + q, base + r * STEPS + ((q + 1) % STEPS)];
          cell.index.push(a, b, a + STEPS, b, b + STEPS, a + STEPS);
        }
      }
      yield;
    }
    this.light.set(id, [...cells].flatMap(([key, cell]) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(cell.p, 3));
      g.setAttribute('aFall', new THREE.Float32BufferAttribute(cell.fall, 1));
      g.setAttribute('aSeed', new THREE.Uint8BufferAttribute(cell.seed, 1, true));
      g.setIndex(cell.index);
      g.computeBoundingSphere();
      const m = new THREE.Mesh(g, this.lightMaterial);
      m.name = `lamp light ${key}`;
      m.userData.shadow = 'none';
      m.matrixAutoUpdate = false;
      m.visible = this.night.value > 0 && (!this.parts || this.shown.has(id));
      const heads = lampHeads(cell.heads, cell.ids.map((o) => !this.felled.has(o)), cell.seeds);
      heads.name = `lamp heads ${key}`;
      heads.userData.ids = cell.ids;
      heads.visible = m.visible;
      this.group.add(m, heads);
      return [m, heads];
    }));
  }

  /** The lamp lies on the ground: no light under it any more. */
  darken(id: string): void {
    this.felled.add(id);
    const p = this.patches.get(id);
    const fall = p && this.light.get(p.tile)?.find((m) => m.name === `lamp light ${p.key}`)?.geometry.getAttribute('aFall');
    const heads = p && this.light.get(p.tile)?.find((m) => m.name === `lamp heads ${p.key}`);
    if (heads) {
      const colour = heads.geometry.getAttribute('color') as THREE.BufferAttribute;
      colour.setXYZ((heads.userData.ids as string[]).indexOf(id), 0, 0, 0);
      colour.needsUpdate = true;
    }
    if (!p || !fall) return;
    for (let i = p.from; i < p.from + p.count; i++) fall.setX(i, 0);
    fall.needsUpdate = true;
  }

  /** Draws an object at another pose of its foot, with the boards on it. */
  moveTo(id: string, position: { x: number; y: number; z: number }, rotation: { x: number; y: number; z: number; w: number }): void {
    const layer = this.layers.find((l) => l.has(id));
    const old = layer?.matrixOf(id);
    if (!layer || !old) return;
    const size = new THREE.Vector3().setFromMatrixScale(old);
    const to = new THREE.Matrix4().compose(new THREE.Vector3(position.x, position.y, position.z), new THREE.Quaternion(rotation.x, rotation.y, rotation.z, rotation.w), size);
    const change = to.clone().multiply(old.clone().invert());
    for (const l of this.layers) {
      for (const board of this.hangingOn(id)) {
        const m = l.matrixOf(board);
        if (m) l.move(board, change.clone().multiply(m));
      }
    }
    layer.move(id, to);
  }

  /** Takes one object out of the picture, with the boards on it and the shade under it, or puts it back. */
  show(id: string, visible: boolean): void {
    for (const l of this.layers) for (const k of [id, ...this.hangingOn(id), `shade ${id}`]) l.show(k, visible);
  }

  private noteSigns(objects: readonly Placed[]): void {
    for (const o of objects) if (o.signs) this.signed.set(o.id, o);
  }

  /** Copies in other lists that belong to an object: name boards, traffic signs and their posts, graffiti, posters. */
  private hangingOn(id: string): string[] {
    const o = this.signed.get(id);
    return [`${id}#tag`, `${id}#stop`, `${id}#case`, `${id}#poster0`, `${id}#poster1`, ...(o ? signIds(o) : nameIds(id))];
  }
}

/** Where the plants of the map were cleared away (../clearings.ts) there is no trunk and no pit. */
function withoutCleared(p: TilePart): TilePart {
  if (!p.pits) return p;
  const pits = p.pits.pits.filter((q) => !isCleared(q.tree));
  return pits.length === p.pits.pits.length ? p : { ...p, pits: { pits, hoops: p.pits.hoops.filter((h) => !isCleared(h)) } };
}
/** A street-name blade on its post, stretched to `width` metres. */
const bladeMatrix = (o: Placed, b: { rotation: number; y: number }, width: number): THREE.Matrix4 => footOfSign(o, matrixOf).multiply(new THREE.Matrix4().makeRotationY(b.rotation - o.rotation).setPosition(0, b.y, 0)).multiply(new THREE.Matrix4().makeTranslation(0.035, 0, 0)).multiply(new THREE.Matrix4().makeScale(width, 1, 1));

function matrixOf(o: Placed, lift = 0): THREE.Matrix4 {
  const s = o.scale ?? 1;
  // pitch > 0 lifts the nose (−z), roll > 0 lowers the right side (+x)
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(o.pitch ?? 0, o.rotation, -(o.roll ?? 0), 'YXZ'));
  return new THREE.Matrix4().compose(new THREE.Vector3(o.x, o.y + lift, o.z), q, new THREE.Vector3(s * (o.scaleX ?? 1), s, s));
}
