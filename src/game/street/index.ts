// The free-roam game (switch `street`): money, a garage with the vehicles one owns, dealers that sell
// and mend them, wear and tear, and races that start where one drives up to them. Everything here hangs
// on Game through a handful of calls; an error inside switches the part off instead of stopping the game.
import type * as THREE from 'three';
import { KEY_LABELS, prompt } from '../../core/actions';
import type { Content } from '../../core/content';
import type { Events, GameEvents } from '../../core/events';
import type { Models } from '../../core/models';
import { formatEuro, toCents } from '../../core/money';
import { isOn } from '../../core/switches';
import type { JobHook, PlayerApi, PursuitApi, Vec3, WorldApi } from '../../core/types';
import { kindOf, KINDS } from '../../vehicles/kinds';
import { airOf } from '../../vehicles/racer';
import { Beacon } from '../beacon';
import type { ListMenu, MenuItem } from '../menu';
import type { Wallet } from '../wallet';
import { Aside } from './aside';
import { DEALERS, GARAGE, START, TUNER, heldBack, labelOf, ownable, ownedId, repairPrice, stockOf, wordsOf, worthOf, type Dealer } from './catalogue';
import { DAMAGE, Health, impactLoss, powerAt, smokeAt } from './damage';
import type { Door, Loot, Spot } from './door';
import { hitSomething } from '../blaulicht/rules';
import { createCamping, type CampSave } from './camp';
import { createCamper } from './camper';
import { createHall } from './hall';
import { createFlucht } from './flucht';
import { uncovered } from '../../core/explored';
import type { Mixer } from '../../audio/mixer';
import { offRoad, Settling } from './settling';
import { createJobs, type Jobs, type JobsSave } from './jobs';
import { payBy } from './jobs/pay';
import { createCareer, type Career, type CareerSave } from './career';
import { createStevie } from './career/stevie';
import { createStreich, type Streich } from './streich';
import { RACES as ALL_RACES } from './races/defs';
import { frameOf } from '../../player/car';
import { CLOCK, KEEN, LEVEL_NAMES, TOP, levelMarks, levelOf, prizeFactor, recordKey, type Level } from './races/levels';
import { APART, between, shareOf } from './races/contact';
import { dotColours } from './races/colours';
import { kindsOf, looksOf, type RivalLook } from './races/lineup';
import { lanesAt, laneSide } from './races/lanes';
import { RouteTrack } from '../../world/routing/track';
import type { CourseArrows } from '../route';
import { Line, SPACING, bendsOf, overlap, type Bend, type Corner } from './races/line';
import { Rival, type Obstacle, type Pace } from './races/rival';
import { OVERLOOKED, Race, TYPE_NAMES, TYPE_RULES, startAnewBar, type Me, type RaceDef, type Result } from './races/rules';
import { showTime } from '../../world/light-clock';
import { dateOfDay } from '../../world/sun';
import { Clock, type GameDate } from './clock';
import { Duty } from './jobs/duty';
import { DARING, Daring, type Deed } from './daring';
import { quietAt } from '../history/zone';
import { describeRide } from '../blaulicht/describe';
import { canRepaint, exhaustOf } from '../../vehicles/bodies';
import { rearOf } from '../../vehicles/new-cars';
import { NITRO, PAINTS, PAINT_PRICE, PARTS, PART_ORDER, RIMS, RIMS_PRICE, STOCK, bottle, brakeFactor, engineFactor, figures, gripFactor, flamesOf, nitroStep, paintHex, readTunes, rimsHex, stagePrice, tunable, type Tune } from './tuning';
import { Chevrons, COLOURS, Mark, NitroFlame, RivalCars, SmokeTrail, warmMarks } from './view';

export interface StreetContext {
  scene: THREE.Scene;
  events: Events;
  world: WorldApi;
  player: PlayerApi;
  models: Models;
  wallet: Wallet;
  /** Where a new game begins, and what is said there. */
  content: Pick<Content, 'config'>;
  menu: ListMenu;
  /** The mixing desk, once the browser allows sound. */
  audio?: () => { desk: Mixer | null };
  pursuit(): PursuitApi;
  /** Tells the interface that the money changed (the wallet has changed already). */
  money(delta: number, label: string): void;
  commit(): void;
  /** Tells the police of a running job (PursuitApi.setJob). */
  police(job: JobHook | null): void;
  /** Id of his vehicle that stands on the police pound: the garage does not hand it out. */
  impounded?(): string | null;
}

export interface StreetSave {
  owned: string[];
  health: Record<string, number>;
  /** Per race: how often it was won, and the best score. */
  races: Record<string, { wins: number; best: number | null }>;
  /** Per owned kind: stages of engine, tyres and nitro, and the paint. */
  tune: Record<string, Tune>;
  /** The player has started a race once: no first goal any more. */
  guided?: boolean;
  /** Seconds of play on the game's clock since 25 December 2005, 14:00. (`clock` in older saves had no date: they begin on that day.) */
  calendar?: number;
  /** Whole days the calendar was moved by choosing a date (src/game/calendar/). */
  shift?: number;
  /** Deliveries and other jobs (jobs/). */
  jobs?: JobsSave;
  /** The career's level (career/). */
  career?: CareerSave;
  /** Days of the shifts in Stevie's bus (career/stevie.ts). */
  stevie?: unknown;
  /** Best streak of the Klingelstreich (streich/). */
  streich?: unknown;
  /** Where the tent stands (camp/). */
  camp?: CampSave;
}

type Mapped = GameEvents['map.marks']['marks'][number];

export interface StreetOverview {
  /** A race is running: its name, and what the pause screen offers for it. */
  race?: { name: string; restart(): void; quit(): void };
  /** `here` = out in the world, else in the garage. */
  vehicles: { id: string; name: string; health: number; parts: string; here: boolean }[];
  /** `prize` in euros, as it is paid now; `best` = null until it was won. */
  races: { id: string; kind: string; name: string; prize: number; best: string | null; x: number; z: number; /** One to three: leicht, mittel, schwer. */ level: number; /** Carries a ★. */ star?: boolean; /** A narrow street. */ narrow?: boolean; /** On the motorway. */ motorway?: boolean }[];
}

export interface Street {
  connect(door: Door): void;
  /** `quiet`: something else has the player (a talk, a list): no race clock, no wear. */
  update(dt: number, quiet: boolean): void;
  action(e: string): { hint: string; run: () => void } | null;
  /** The cab of a tram (src/traffic/rails/drive.ts): its key, and whether he drives it. */
  setCab(c: { action(e: string): { hint: string; run: () => void } | null; driven(): boolean; what?(): string | null }): void;
  /** Takes this line bus out of the traffic (`traffic <n>`) and drives its line on. */
  takeBus(id: string): void;
  /** He drives a tram: only the job's keys and the cab's count. */
  inCab(): boolean;
  /** The tram, train or bus of the traffic he sits in, as the police describe it, or null. */
  aboard(): string | null;
  bagRows(): MenuItem[];
  marks(): Mapped[];
  /** Counts up whenever `marks()` would answer differently (the places exist now, a race began or ended): the maps are told again. */
  readonly stamp: number;
  /** Where a new player is led first: the nearest easy race, until one was started. */
  goal(): (NonNullable<ReturnType<Jobs['goal']>> & { way?: readonly { x: number; z: number; y?: number | null }[] | null }) | null;
  /** In a race, while he is on its course: the course itself for the arrows on the road. */
  course(): CourseArrows | null;
  /** A race is running: other beacons and arrows stay out of the way. */
  readonly racing: boolean;
  /** A race runs, and no mere job: whoever goes by the hour does not change in the middle of it (`Clock.update`). */
  readonly holdsHour: boolean;
  /**
   * The "again" key (switch `againKey`): from the plate of a race that is over, and in the first seconds of a race, back to
   * its start at once; later in a race only when pressed twice. False = nothing of the kind here.
   */
  again(): boolean;
  /** What a running race has to take back when the car goes back to this moment; null = no race. */
  keep(): (() => void) | null;
  /** The list of a running race in place of the bag: go on, start again, give up. */
  raceMenu(): void;
  /** Day, month, year, hour and minute of the game's calendar (switch `clock`); null without it. */
  date(): GameDate | null;
  /** The clock itself, for the calendar (src/game/calendar/); null without the switch. */
  readonly clock: Clock | null;
  /** Goes to a day (its number) and hour: the clock, the sky and the ground under it. */
  goTo(day: number, hour: number): void;
  /** So many hours go by at once (a night at the police station): the clock, the sky, the ground. */
  later(hours: number): void;
  /** This vehicle was bought, not taken. */
  owns(id: string): boolean;
  /** Why the date cannot be changed just now, in German; null = it can. */
  bound(): string | null;
  save(): StreetSave;
  restore(raw: unknown, fresh: boolean): void;
  debugState(): Record<string, unknown>;
  /** For the pause menu: the vehicles one owns and the races, as plain data. */
  overview(): StreetOverview;
  /** For tests and the debug hook. */
  /** Deliveries and other jobs; `register` adds a kind. */
  readonly jobs: Jobs;
  /** The four levels (switch `career`), or null. */
  readonly career: Career | null;
  readonly test: { /** The pitches of the camping, on his map or not. */ camps(): { id: string; x: number; z: number }[]; /** Homes with a bell about a point. */ homes(x: number, z: number, r: number): { id: string; x: number; y: number; z: number; yaw: number; w: number; kind: string }[]; start(id: string): boolean; races(): { id: string; x: number; z: number; length: number }[]; give(kind: string): void; quit(): void; /** Takes a level for a race, as its plate does. */ level(id: string, level: 1 | 2 | 3): void; /** Negative = mend. */ hit(loss: number): void; /** Sets the clock to so many seconds of play since the first afternoon. */ clock(seconds: number): void };
}

interface Site {
  id: string;
  kind: 'garage' | 'dealer' | 'tuner' | 'race';
  name: string;
  /** Where one stands or stops for it. */
  x: number;
  z: number;
  heading: number;
  mark: Mark;
  /** Stands beside the road, off the carriageway (garage, dealers, workshop). */
  beside?: boolean;
  /** The height of its mark is only the rough one: the ground was not there yet. */
  rough?: boolean;
  dealer?: Dealer;
  race?: RaceDef;
}

interface Running {
  def: RaceDef;
  line: Line;
  race: Race;
  phase: 'count' | 'run';
  count: number;
  rivalKinds: string[];
  /** Paint and plate of each, no two alike. */
  rivalLooks: RivalLook[];
  /** The car's condition when the race began (0 … 1), for a restart. */
  health: number;
  /** Gives the car the state it had at the start; null without the crash system. */
  asBefore: (() => void) | null;
  /** Where the player was before the start of the duel's second run, to tell a put-back from a crash. */
  moved: boolean;
  /** The rivals' colours on the small map, from the moment their cars are drawn. */
  dots?: string[];
  /** The point (and run) the legs on the small map were last sent for. */
  toldLegs?: number;
}

const REACH = 7;
/** Metres beside the course from which on the arrows lead back to it along the streets. */
const OFF_COURSE = 25;
const COUNT = 3.2;
/** Seconds from "go" in which "again" starts the race anew at the first press, and between two presses later on. */
const AGAIN = { start: 20, twice: 2.5 };
const TAXI = 1500; // cents
/** Rivals by tier, slowest first: kinds that exist in src/vehicles/kinds.ts. */
export const FIELD: Record<1 | 2 | 3, string[]> = { 1: ['hatch', 'mini_retro', 'saloon_80s', 'coupe_70s'], 2: ['hatch_gti', 'hatch_turbo', 'muscle_v8', 'estate_w8'], 3: ['coupe_six', 'saloon_v8', 'gt_track', 'wedge_v10'] };
const DEEDS: Record<Deed, string> = { drift: 'Quer', pass: 'Knapp vorbei', draft: 'Windschatten', jump: 'Abgehoben' };

const GRID = [
  { s: 8, side: -1.7 },
  { s: 16, side: 1.7 },
  { s: 24, side: -1.7 },
];

/** What a rival does with a car of this kind: a careful driver, a little below what the car can do. */
function paceOf(kind: string, tier: 1 | 2 | 3, level: Level = 2, gentle = false): Pace {
  const p = kindOf(kind).profile;
  const keen = (0.86 + tier * 0.03) * KEEN[level] * (gentle ? 0.86 : 1); // gentle: the very first race, to be won at a relaxed drive
  return { top: p.maxSpeed * TOP[level], pull: (p.pull / p.mass) * 0.85 * keen, lateral: 5.2 * p.grip * keen, brake: 6.5 * keen, air: airOf(kind) };
}

export function createStreet(c: StreetContext): Street | null {
  if (!isOn('street')) return null;
  const { events, world, player, wallet, menu } = c;
  const health = new Health();
  const asItIs = isOn('garageAsItIs');
  /** The state of a vehicle, 1 = sound, 0 = dead: from the crash system when it runs, else the mode's own count. */
  const healthOf = (id: string): number => (door?.wear ? door.wear.health(id) : health.get(id));
  const mend = (id: string): void => {
    door?.wear?.restore(id);
    health.mend(id);
  };
  /** A real blow against something, told by the crash system since the last step; the landing of a jump is none. */
  let knock = false;
  /** A new game: the player is set beside his car and told what to do, once the car is there. */
  let arrive = false;
  /** Seconds of the game until the new player is greeted: the first picture stands still for a while, nobody reads meanwhile. */
  let greetIn = Infinity;
  let guided = false;
  /** Seconds the engine has been dead in a running race. */
  let dead = 0;
  events.on('vehicle.crash', (e) => {
    if (!hitSomething(e)) return;
    knock = true;
    hard ||= e.band === 'heavy';
  });
  const owned: string[] = [START.vehicle];
  const results: StreetSave['races'] = {};
  /** What parts that are switched off had saved: it stays in the save until they are on again. */
  const aside = new Aside();
  const career = createCareer({
    events, races: ALL_RACES, results: () => results, owned: () => owned, money: () => wallet.get('money'), position: () => player.getPosition(), known: uncovered, stevie: () => stevie, streich: () => streich, camp: (what) => camp?.is(what) ?? false,
    tuned: () => [...tunes.values()].reduce((n, t) => n + PART_ORDER.reduce((m, p) => m + t[p], 0), 0), job: (kind) => jobs.marks().some((m) => m.kind === kind),
  });
  const RACES = career?.races ?? ALL_RACES;
  if (career) payBy(() => career.jobPay, () => career.racePay);
  else payBy(() => 1);
  /** The career offers a race from its level on; everything else is always there. */
  const shown = (s: Site): boolean => !s.race || !career || career.offers(s.race);
  let door: Door | null = null;
  let sites: Site[] | null = null;
  /** Free ground beside the road of a place; there once the places are built. */
  let beside: ((x: number, z: number) => { x: number; z: number; heading: number; beside?: boolean } | null) | null = null;
  const jobs: Jobs = createJobs({ ...c, door: () => door, marked: (x, z, r) => sites?.some((s) => Math.hypot(s.x - x, s.z - z) < r) ?? false, beside: (x, z) => beside?.(x, z) ?? null });
  const stevie = career && isOn('jobLine') ? createStevie({
    ...c, door: () => door, shift: () => jobs.shift(), day: () => Math.floor((clock?.hours() ?? 0) / 24), told: () => career.phone.has('stevie'), pay: (cents, label) => earn(cents, label),
  }) : null;
  const streich: Streich | null = createStreich({
    ...c, pay: (cents, label) => earn(cents, label), told: (sms) => career?.phone.has(sms) ?? false,
    hour: () => { const d = clock?.date(); return d ? d.hour + d.minute / 60 : null; },
  });
  if (isOn('jobFlucht')) jobs.register(createFlucht({ ...c, door: () => door }));
  let lines = new Map<string, { corners: Corner[]; closed: boolean }>();
  let running: Running | null = null;
  let broken = false;
  let lastSpeed = 0;
  /** The speed of the last quarter second, evened out: a shove from another car is not a speed one can crash from. */
  let calm = 0;
  let spared = 0;
  let crashed = false;
  /** A heavy blow in this step: in a race only that is told to the police, a scrape is part of racing. */
  let hard = false;
  /** The course of the running race, held in memory by the world (`world.keep`, where it exists), and seconds the countdown has waited for it. */
  let kept: { ready(): boolean; release(): void } | null = null;
  const isSolid = (x: number, z: number): boolean => world.isSolid?.(x, z) ?? true;
  /** Places that do not stand beside their road yet. */
  const settling = new Settling(isSolid);
  let settled = 0;
  let keptWait = 0;
  let cleared = 0;
  /** The running course as a few points, for `clearCourse`. */
  let lane: { x: number; z: number }[] = [];
  /**
   * The first `shut` metres of the course: free of others from the countdown on until the whole field has left the first
   * `metres`. Longer than the start itself: who waits at the end of it stands on the course, and must be off again before
   * the first racer is there.
   */
  let start: { points: { x: number; z: number }[]; half: number; for: number } | null = null;
  const FREE = { metres: 60, shut: 200, behind: 12, most: 40 };
  function shutStart(line: Line): void {
    const a = line.at(0);
    const at = Array.from({ length: 21 }, (_, i) => (i * FREE.shut) / 20);
    const half = Math.max(...at.map((s) => line.point(s).half)) + 1;
    start = { points: [{ x: a.x - a.ux * FREE.behind, z: a.z - a.uz * FREE.behind }, ...at.map((s) => (({ x, z }) => ({ x, z }))(line.at(s)))], half, for: 0 };
    door?.setShut?.(start);
    door?.clearCourse(start.points, a, 0, half); // the picture dips: nobody sees them go
  }
  function openStart(): void {
    if (!start) return;
    start = null;
    door?.setShut?.(null);
    if (running?.def.motorway?.traffic === 'light') door?.setMotorway?.(LIGHT);
  }
  /** Share of the usual traffic on the motorway in a race with others on the road. */
  const LIGHT = 0.45;
  let shownHealth = -1;
  let toldDead = '';
  /** Seconds until the next offence of a kind is told to the police. */
  const quiet = { blech: 0, auffaellig: 0 };
  /** The floor where a way has no height of its own: it runs on the ground there, so what lies a storey above (a bridge) is not it. */
  const floorAt = (x: number, z: number): number | null => world.standAt(x, z, world.groundAt(x, z) ?? undefined);
  warmMarks();
  const gate = new Beacon(c.scene, floorAt, COLOURS.gate, true);
  const gateAfter = new Beacon(c.scene, floorAt, 0x8a7a2a, true);
  const gateThird = new Beacon(c.scene, floorAt, 0x6a5e22);
  let chevrons: Chevrons | null = null;
  let bends: Bend[] = [];
  /** The whole course for the arrows on the road, made when they are first asked for. */
  let courseTrack: RouteTrack | null = null;
  const rivalCars = new RivalCars(c.scene, c.models, floorAt, world.roadLiftAt);
  const smoke = new SmokeTrail(c.scene);
  const flame = new NitroFlame(c.scene);
  const tunes = new Map<string, Tune>();
  /** What is fitted to a vehicle: only the player's own ones are tuned. */
  const tuneOf = (id: string, kind: string): Tune => (ownedId(kind) === id && owned.includes(kind) ? tunes.get(kind) : undefined) ?? STOCK;
  /** The bottle of the vehicle in use. */
  /** Evening, night and a short day (switch `clock`). */
  const clock = isOn('clock') ? new Clock() : null;
  const camp = isOn('camping') ? createCamping({
    ...c, door: () => door, clock, state: () => ({ racing: running !== null, job: jobs.running, chased: c.pursuit().state().stage > 0 }),
    refresh: () => void (nitro.id = ''), earn: (cents, label) => earn(cents, label),
  }) : null;
  const camper = isOn('camperTent') ? createCamper({ events: c.events, player: c.player, world: c.world, door: () => door, busy: () => running !== null || c.menu.open || (camp?.seated ?? false) }) : null;
  const hall = isOn('hallCars') ? createHall({ player: c.player, world: c.world, door: () => door }) : null;
  let sunTold = { bearing: 0, elevation: 0 };
  /** The weather runs on the calendar, from the day that is its first now. */
  const tellSky = (): void => {
    if (clock) door?.setCalendar(() => clock.hours(), dateOfDay(clock.first));
  };
  let nitro = { id: '', left: 0, on: false };
  /** Above 0 from a fetch until the player has left the garage's place. */
  let fetched = 0;
  /** Races that have ended, for `stamp`. */
  let ended = 0;
  let picking: { loot: Loot; left: number; total: number; x: number; z: number } | null = null;
  const daring = new Daring();
  let cheered = 0;
  let shownNitro = '';
  /** The vehicle he sat in at the last step. */
  let ridden = '';
  /** Seconds until paint and tyres of the owned vehicles are looked after again (a vehicle fetched anew is stock at first). */
  let dressed = 0;
  function dress(): void {
    for (const [kind, t] of tunes) {
      const id = ownedId(kind);
      if (!owned.includes(kind) || !door?.has(id)) continue;
      door.setGrip(id, gripFactor(t));
      door.setBrakes(id, brakeFactor(t));
      const hex = paintHex(t);
      if (hex) door.paint(id, hex);
      const rims = rimsHex(t);
      if (rims) door.rims(id, rims);
    }
  }

  const toast = (text: string, seconds = 5): void => events.emit('toast', { text, seconds });
  const pay = (cents: number, label: string): boolean => {
    if (!wallet.pay(cents)) return false;
    c.money(-cents, label);
    return true;
  };
  const earn = (cents: number, label: string): void => {
    if (cents > 0) c.money(wallet.add('money', cents), label);
  };
  const inside = (x: number, z: number, edge = 20): boolean => x > world.bounds.x0 + edge && x < world.bounds.x1 - edge && z > world.bounds.z0 + edge && z < world.bounds.z1 - edge;

  // ---------------------------------------------------------------- the places
  function wayOf(def: RaceDef): { corners: Corner[]; closed: boolean } {
    let got = lines.get(def.id);
    if (got) return got;
    const closed = !!def.laps;
    // every point of a race lies on the middle of a real carriageway, also start and finish
    const mid = def.via.map(([x, z]): [number, number] => {
      const r = world.nearestRoad(x, z, { for: 'car', maxDistance: 40 });
      return r ? [r.x, r.z] : [x, z];
    });
    const after = def.motorway?.after;
    const via = closed ? [...mid, mid[0]!] : after ? [...mid, after] : mid; // on the motorway the way goes on behind the finish
    const corners: Corner[] = [];
    for (let i = 0; i + 1 < via.length; i++) {
      const [a, b] = [via[i]!, via[i + 1]!];
      for (const p of world.route({ x: a[0], z: a[1] }, { x: b[0], z: b[1] }, { for: 'car' }).points) corners.push({ x: p.x, z: p.z, y: p.y });
    }
    got = { corners, closed };
    lines.set(def.id, got);
    return got;
  }

  function build(): Site[] {
    const list: Site[] = [];
    const y = (x: number, z: number): number => (world.standAt(x, z) ?? 0) + world.roadLiftAt(x, z);
    const add = (s: Omit<Site, 'mark'>, colour: number, radius?: number): Site => {
      // the exact height of a far place would be read from its file while the picture waits: roughly first, exactly when the ground is there
      const rough = !!world.roughStandAt && !isSolid(s.x, s.z);
      const site: Site = { ...s, ...(rough && { rough }), mark: new Mark(c.scene, s.x, rough ? (world.roughStandAt!(s.x, s.z) ?? 0) : y(s.x, s.z), s.z, colour, radius) };
      list.push(site);
      return site;
    };
    /** A place beside its road, or its `own` one. Until the road and the ground beside it are there (settling.ts) it stands on the road, without a road where the list has it. */
    const settle = (s: Omit<Site, 'mark' | 'x' | 'z' | 'heading'>, x: number, z: number, colour: number, own?: { x: number; z: number; heading: number }): void => {
      const r = onRoad(x, z);
      const site = add({ ...s, x: r?.x ?? x, z: r?.z ?? z, heading: r?.heading ?? 0 }, colour);
      settling.add(s.id, () => onRoad(x, z), () => {
        const r = own ? { ...own, beside: true } : road(x, z);
        if (!r?.beside) return false;
        Object.assign(site, { x: r.x, z: r.z, heading: r.heading, beside: true, rough: false });
        site.mark.root.position.set(r.x, y(r.x, r.z), r.z);
        return true;
      });
    };
    const onRoad = (x: number, z: number): { x: number; z: number; heading: number } | null => world.nearestRoad(x, z, { for: 'car', maxDistance: 90 });
    /** A place one stops at lies BESIDE the road it belongs to: off the carriageway, on free ground, on the side of the real address. */
    const road = (x: number, z: number): { x: number; z: number; heading: number; beside?: boolean } | null => {
      const r = onRoad(x, z);
      if (!r || !door) return r;
      const [rx, rz] = [Math.cos(r.heading), -Math.sin(r.heading)]; // to the right of the road's direction
      const first = (x - r.x) * rx + (z - r.z) * rz < 0 ? -1 : 1;
      const [fx, fz] = [-Math.sin(r.heading), -Math.cos(r.heading)]; // along the road
      // a driveway: free ground from the place to the carriageway, no parked car, tree or post in it
      const open = (px: number, pz: number, d: number, side: number): boolean => {
        if (door!.takeable(px, pz, 4.5).some((l) => l.from === 'parked')) return false;
        for (let t = 3.5; t < d - 1; t += 1.5) {
          const [qx, qz] = [px - rx * (d - t) * side + rx * 0 , pz - rz * (d - t) * side];
          if (door!.takeable(qx, qz, 3.2).some((l) => l.from === 'parked')) return false;
          if (t > 4.5 && !door!.fits(qx, qz, r.heading + Math.PI / 2, 'estate')) return false;
        }
        return true;
      };
      for (const pass of ['driveway', 'any'] as const) {
        for (const along of [0, 9, -9, 18, -18, 27, -27, 40, -40]) {
          for (const d of [7, 8.5, 10, 12, 14]) {
            for (const side of [first, -first]) {
              const [px, pz] = [r.x + fx * along + rx * d * side, r.z + fz * along + rz * d * side];
              if (world.nearestRoad(px, pz, { for: 'car', maxDistance: 5 })) continue;
              if (!door.fits(px, pz, r.heading, 'estate')) continue;
              if (pass === 'driveway' && !open(px, pz, d, side)) continue;
              return { x: px, z: pz, heading: r.heading, beside: true };
            }
          }
        }
      }
      return r;
    };
    beside = road;
    settle({ id: GARAGE.id, kind: 'garage', name: GARAGE.name }, GARAGE.x, GARAGE.z, COLOURS.garage, GARAGE.drive);
    for (const d of DEALERS) if (inside(d.x, d.z)) settle({ id: d.id, kind: 'dealer', name: d.name, dealer: d }, d.x, d.z, COLOURS.dealer);
    const spot = TUNER.spots.find(([x, z]) => inside(x, z));
    if (spot) settle({ id: TUNER.id, kind: 'tuner', name: TUNER.name }, spot[0], spot[1], COLOURS.tuner);
    for (const def of RACES) {
      if (!def.via.every(([x, z]) => inside(x, z))) continue;
      // the start: on the road at the first point, looking along it towards the second (the whole way is found when the race is asked for, not for all of them at once)
      const [[x0, z0], [x1, z1]] = [def.via[0]!, def.via[1]!];
      const a = world.nearestRoad(x0, z0, { for: 'car', maxDistance: 40 });
      if (!a) continue;
      if (def.motorway && !a.class.startsWith('motorway')) continue; // a world without this motorway
      const along = -Math.sin(a.heading) * (x1 - x0) - Math.cos(a.heading) * (z1 - z0) >= 0;
      if (def.motorway?.lanes.length) {
        // one stops for it on the hard shoulder, not in the middle of the carriageway
        const l = def.motorway.lanes[0]!;
        const out = (laneSide(l, l.count - 1) + l.width * 0.85) * (along ? 1 : -1);
        [a.x, a.z] = [a.x + Math.cos(a.heading) * out, a.z - Math.sin(a.heading) * out];
      }
      add({ id: def.id, kind: 'race', name: def.name, x: a.x, z: a.z, heading: along ? a.heading : a.heading + Math.PI, race: def }, def.type === 'drift' ? COLOURS.drift : def.type === 'duel' ? COLOURS.duel : COLOURS.race, 4);
    }
    return list;
  }

  const siteNear = (p: Vec3): Site | null => sites?.find((s) => shown(s) && Math.hypot(s.x - p.x, s.z - p.z) < (s.kind === 'race' ? REACH + 1 : REACH + 4)) ?? null; // places beside the road are reached from the lane

  // ---------------------------------------------------------------- the garage
  const nameOf = (kind: string): string => kindOf(kind).name;

  function fetch(kind: string, at: Spot, label: string): boolean {
    if (!door) return false;
    const id = ownedId(kind);
    if (c.impounded?.() === id) return toast('Der steht auf dem Abschlepphof. Erst auslösen.'), false;
    const spot = door.put(id, kind, at);
    if (!spot) {
      toast('Hier ist gerade kein Platz dafür.');
      return false;
    }
    // the garage gets an engine going, it does not beat out dents: that is the dealer's work and costs money
    if (asItIs && door.wear?.revive) door.wear.revive(id, 0.25);
    else mend(id);
    toldDead = '';
    nitro.id = ''; // a full bottle
    dressed = 0;
    door.enter(id); // no second key: one sits in it at once
    fetched = 1;
    toast(label);
    c.commit();
    return true;
  }

  function openGarage(site: Site): void {
    menu.show({
      id: 'garage',
      title: GARAGE.name,
      note: asItIs ? 'Was dir gehört, steht hier immer und springt an. Beulen macht der Händler raus.' : 'Was dir gehört, steht hier immer wieder wie neu.',
      verb: 'rausholen',
      rows: () =>
        owned.map((kind) => {
          const id = ownedId(kind);
          const h = healthOf(id);
          const out = door?.has(id) ?? false;
          const state = c.impounded?.() === id ? 'steht auf dem Abschlepphof' : !out ? `steht in der Garage${asItIs && h < 0.995 ? `, Zustand ${Math.max(25, Math.round(h * 100))} %` : ''}` : h <= 0 ? 'ist hin' : h < 0.995 ? `unterwegs, Zustand ${Math.round(h * 100)} %` : 'unterwegs';
          return {
            id: `fetch:${kind}`, label: nameOf(kind), detail: `${wordsOf(kindOf(kind))} · ${state}`, enabled: true,
            run: () => {
              menu.close();
              fetch(kind, site, !asItIs ? `${nameOf(kind)}: wie neu. Los.` : h < 0.995 ? `${nameOf(kind)}: läuft. Repariert wird beim Händler.` : `${nameOf(kind)}: Los.`);
            },
          };
        }),
    });
  }

  // ---------------------------------------------------------------- the tuning workshop
  function openTuner(): void {
    const mine = door?.current();
    if (!mine || player.mode !== 'car') return toast('Komm mit dem Wagen, an dem geschraubt werden soll.');
    if (ownedId(mine.kind) !== mine.id || !owned.includes(mine.kind)) return toast('An Wagen, die dir nicht gehören, schraubt hier keiner.');
    const kind = kindOf(mine.kind);
    const now = (): Tune => tunes.get(mine.kind) ?? { ...STOCK };
    const f = figures(kind, now());
    const more = (v: number): string => (v > 1 ? `+${Math.round((v - 1) * 100)} %` : 'Serie');
    menu.show({
      id: 'tuner',
      title: `${TUNER.name}: ${kind.name}`,
      note: `Spitze ca. ${f.top} km/h · 0–100 in ${f.sprint === null ? '–' : f.sprint.toFixed(1).replace('.', ',')} s · Grip ${more(f.grip)} · Bremsen ${more(f.brakes)}${f.nitro ? ` · Nitro ${f.nitro} s` : ''}`,
      verb: 'einbauen',
      back: 'tschüss',
      rows: () => {
        const t = now();
        const rows: MenuItem[] = [];
        for (const part of tunable(kind) ? PART_ORDER : []) {
          const has = t[part];
          const next = PARTS[part].stages[has];
          const euros = stagePrice(kind, part, has);
          if (!next || euros === null) {
            rows.push({ id: `tune:${part}`, label: `${PARTS[part].name}: Stufe ${has}`, detail: 'mehr geht nicht', enabled: false, reason: 'ausgebaut', run: () => undefined });
            continue;
          }
          const cents = toCents(euros);
          rows.push({
            id: `tune:${part}`, label: `${PARTS[part].name} Stufe ${has + 1}: ${next.name}`, price: cents,
            detail: part === 'nitro' ? `${next.value} Sekunden Schub · im Wagen ${prompt('sprint')} halten` : `+${Math.round((next.value - 1) * 100)} % ${PARTS[part].unit}`,
            ...(wallet.canPay(cents) ? { enabled: true } : { enabled: false, reason: 'zu teuer' }),
            run: () => {
              if (!pay(cents, next.name)) return;
              tunes.set(mine.kind, { ...t, [part]: has + 1 });
              if (part === 'nitro') nitro.id = '';
              dressed = 0;
              toast(`${next.name}: eingebaut.`);
              c.commit();
              openTuner(); // the list again, with the new figures on top
            },
          });
        }
        if (canRepaint(kind.profile.model)) rows.push({ id: 'paint', label: 'Lackierung', detail: `jetzt: ${PAINTS.find((p) => p.id === t.paint)?.name ?? 'Werkslack'}`, enabled: true, run: () => openPaint(mine.kind) });
        if (kind.profile.model !== 'bus_12m') rows.push({ id: 'rims', label: 'Felgen', detail: `jetzt: ${RIMS.find((p) => p.id === t.rims)?.name ?? 'ab Werk'}`, enabled: true, run: () => openPaint(mine.kind, true) });
        return rows;
      },
    });
  }

  /** Colours for the body, or for the wheels. */
  function openPaint(kind: string, rims = false): void {
    const cents = toCents(rims ? RIMS_PRICE : PAINT_PRICE);
    const part = rims ? 'rims' : 'paint';
    menu.show({
      id: `tuner-${part}`,
      title: `${rims ? 'Felgen' : 'Lackierung'}: ${nameOf(kind)}`,
      note: rims ? 'Sechs Farben für die Felgen, alle gleich teuer. Bleiben drauf, auch wenn du ihn neu aus der Garage holst.' : 'Zwölf Farben, alle gleich teuer. Bleibt drauf, auch wenn du ihn neu aus der Garage holst.',
      verb: 'lackieren',
      back: 'fertig',
      rows: () => {
        const t = tunes.get(kind) ?? { ...STOCK };
        return (rims ? RIMS : PAINTS).map((p) => ({
          id: `${part}:${p.id}`, label: p.name, detail: '', price: cents,
          ...(t[part] === p.id ? { enabled: false, reason: 'ist schon drauf' } : wallet.canPay(cents) ? { enabled: true } : { enabled: false, reason: 'zu teuer' }),
          run: () => {
            if (!pay(cents, `${rims ? 'Felgen' : 'Lack'} ${p.name}`)) return;
            tunes.set(kind, { ...t, [part]: p.id });
            dress();
            c.commit();
          },
        }));
      },
    });
  }

  // ---------------------------------------------------------------- dealers
  function openDealer(site: Site): void {
    const d = site.dealer!;
    menu.show({
      id: `dealer:${d.id}`,
      title: d.name,
      note: d.note,
      verb: 'kaufen',
      back: 'tschüss',
      rows: () => {
        const rows: MenuItem[] = [];
        const mine = door?.current();
        if (d.repairs && mine && Math.hypot(mine.x - site.x, mine.z - site.z) < 25) {
          const cents = toCents(repairPrice(kindOf(mine.kind), Math.min(healthOf(mine.id), door?.wear?.marred?.(mine.id) ? 0.99 : 1)));
          if (cents > 0) {
            rows.push({
              id: 'repair', label: `Reparieren: ${nameOf(mine.kind)}`, detail: `Zustand ${Math.round(healthOf(mine.id) * 100)} %`, price: cents, enabled: wallet.canPay(cents), ...(wallet.canPay(cents) ? {} : { reason: 'zu teuer' }),
              run: () => {
                if (!pay(cents, 'Reparatur')) return;
                mend(mine.id);
                door?.setPower(mine.id, 1);
                toldDead = '';
                toast('Läuft wieder wie am ersten Tag.');
                c.commit();
              },
            });
          }
        }
        for (const { kind, euros } of stockOf(d)) {
          const cents = toCents(euros);
          const has = owned.includes(kind.id);
          const held = heldBack(kind, career?.stand() ?? null);
          rows.push({
            id: `buy:${kind.id}`, label: labelOf(kind), detail: wordsOf(kind), price: cents,
            ...(has ? { enabled: false, reason: 'gehört dir schon', owned: 1 } : held ? { enabled: false, reason: held } : wallet.canPay(cents) ? { enabled: true } : { enabled: false, reason: 'zu teuer' }),
            run: () => {
              if (has || held || !pay(cents, kind.name)) return;
              owned.push(kind.id);
              menu.close();
              if (!fetch(kind.id, site, `${kind.name} gekauft. Steht draußen und ab jetzt auch in deiner Garage.`)) toast(`${kind.name} gekauft. Hol ihn aus deiner Garage.`);
              c.commit();
            },
          });
        }
        return rows;
      },
    });
  }

  // ---------------------------------------------------------------- races
  /** The level a race is driven at: the one the player took on its plate, else its own. */
  const picked = new Map<string, Level>();
  const taken = (def: RaceDef): Level => def.level ?? picked.get(def.id) ?? levelOf(def);
  /** Where its record at that level is kept. */
  const keyOf = (def: RaceDef): string => recordKey(def.id, taken(def), levelOf(def));
  const prizeOf = (def: RaceDef): number => Math.round((toCents(def.prize) * prizeFactor(taken(def), levelOf(def)) * ((results[keyOf(def)]?.wins ?? 0) > 0 ? 0.5 : 1)) / 1000) * 1000;

  /** A word about the road when it is not dry. */
  function wet(at: { x: number; z: number }): string {
    const w = door?.weather(at.x, at.z);
    return !w || w.grip > 0.93 ? '' : ` Heute: ${w.label}. ${w.grip < 0.6 ? 'Die Straße ist glatt, viel weniger Grip.' : 'Die Straße ist nass, weniger Grip.'}`;
  }

  function openRace(def: RaceDef, at: { x: number; z: number }): void {
    const r = results[keyOf(def)];
    const level = taken(def);
    menu.show({
      id: `race:${def.id}`,
      title: `${TYPE_NAMES[def.type]}: ${def.name}`,
      note: `${TYPE_RULES[def.type]}${wet(at)}`,
      verb: 'starten',
      back: 'weiterfahren',
      rows: () => [
        ...(def.random ? [{ id: 'other', label: 'Andere Strecke würfeln', detail: 'neues Ziel, neue Rennart', enabled: true, run: () => (menu.close(), offerRandom()) }] : []),
        {
          id: 'start', label: 'An den Start', price: -prizeOf(def), enabled: true,
          detail: `${Math.round(lengthOf(def) / 100) / 10} km${def.laps ? ` in ${def.laps} Runden` : ''}${def.rivals ? `, ${def.rivals} Gegner` : ''}${def.motorway ? (def.motorway.traffic === 'off' ? ', freie Bahn' : ', mit Verkehr') : ''}${r?.wins ? ' · schon gewonnen: halbes Preisgeld' : ''}`,
          run: () => {
            menu.close();
            begin(def);
          },
        },
        {
          id: 'level', label: `Schwierigkeit: ${levelMarks(level)} ${LEVEL_NAMES[level]}`, enabled: true,
          detail: `${level === levelOf(def) ? 'so ist das Rennen gedacht' : `Preisgeld ×${String(prizeFactor(level, levelOf(def))).replace('.', ',')}`} · wählen: ${LEVEL_NAMES[((level % 3) + 1) as Level]}`,
          run: () => {
            picked.set(def.id, ((level % 3) + 1) as Level);
            openRace(def, at);
          },
        },
      ],
    });
  }

  /**
   * A race made up from where the player is: a way along the roads to a place 0.7 to 1.8 km off, one of the kinds
   * that go from A to B, rivals and prize by the car he sits in. null = no good way from here.
   */
  function randomRace(): RaceDef | null {
    const mine = door?.current();
    const p = player.getPosition();
    const from = world.nearestRoad(p.x, p.z, { for: 'car', maxDistance: 40 });
    if (!mine || !from) return null;
    const worth = worthOf(kindOf(mine.kind));
    const tier = worth < 20000 ? 1 : worth < 60000 ? 2 : 3;
    const types = ['sprint', 'sprint', 'speedtrap', 'checkpoint', 'duel'] as const;
    const type = types[Math.floor(Math.random() * types.length)]!;
    for (let tries = 0; tries < 16; tries++) {
      const bearing = Math.random() * Math.PI * 2;
      const far = 700 + Math.random() * 1100;
      const [tx, tz] = [from.x + Math.sin(bearing) * far, from.z + Math.cos(bearing) * far];
      const to = inside(tx, tz, 60) ? world.nearestRoad(tx, tz, { for: 'car', maxDistance: 120 }) : null;
      if (!to || to.class === 'service') continue;
      const points = world.route({ x: from.x, z: from.z }, { x: to.x, z: to.z }, { for: 'car' }).points;
      let length = 0;
      for (let i = 0; i + 1 < points.length; i++) length += Math.hypot(points[i + 1]!.x - points[i]!.x, points[i + 1]!.z - points[i]!.z);
      const air = Math.hypot(to.x - from.x, to.z - from.z);
      const last = points[points.length - 1];
      // a way that really gets there, without a tour round half the town
      if (!last || Math.hypot(last.x - to.x, last.z - to.z) > 15 || length < 600 || length > air * 1.6) continue;
      const prize = Math.max(100, Math.round(((length / 1000) * [350, 1100, 2600][tier - 1]! * (type === 'duel' ? 1.5 : 1)) / 50) * 50);
      const def: RaceDef = {
        id: 'zufall', type, tier, random: true, prize, via: [[from.x, from.z], [to.x, to.z]],
        name: to.name ? `bis ${to.name}` : 'quer durch die Stadt',
        ...(type === 'duel' ? { rivals: 1 } : type === 'checkpoint' ? { clock: { pace: 11 + tier * 2, spare: 8 } } : { rivals: 3 }),
      };
      lines.set(def.id, { corners: points.map((q) => ({ x: q.x, z: q.z, y: q.y })), closed: false });
      return def;
    }
    return null;
  }

  function offerRandom(): void {
    const def = randomRace();
    if (def) openRace(def, player.getPosition());
    else toast('Von hier findet sich gerade keine gute Strecke. Fahr ein Stück weiter.');
  }

  function lengthOf(def: RaceDef): number {
    if (def.motorway) return def.motorway.length;
    const { corners, closed } = wayOf(def);
    let len = 0;
    for (let i = 0; i + 1 < corners.length; i++) len += Math.hypot(corners[i + 1]!.x - corners[i]!.x, corners[i + 1]!.z - corners[i]!.z);
    return len * (closed ? Math.max(1, def.laps ?? 1) : 1);
  }

  function lineOf(def: RaceDef): Line {
    const { corners, closed } = wayOf(def);
    const seen = new Map<string, number>();
    return new Line(corners, closed, (x, z) => {
      const key = `${Math.round(x / 12)},${Math.round(z / 12)}`;
      let half = seen.get(key);
      if (half === undefined) {
        half = Math.max(2.4, (world.nearestRoad(x, z, { for: 'car', maxDistance: 15 })?.width ?? 6) / 2 - 0.2);
        seen.set(key, half);
      }
      return half;
    });
  }

  /** The field stands on the lanes of the motorway, from the right one to the left, each a little farther ahead. */
  const startLane = (lanes: NonNullable<RaceDef['motorway']>['lanes'], i: number): number => {
    const n = lanesAt(lanes, 0).count;
    return n - 1 - (i % n);
  };

  function grid(r: Running, leg: 1 | 2): void {
    const { def, line } = r;
    const tier = def.tier;
    const mine = def.type === 'duel' && leg === 2 ? 16 : 0;
    const rivals: Rival[] = [];
    for (let i = 0; i < (def.rivals ?? 0); i++) {
      const slot = def.type === 'duel' ? { s: leg === 1 ? 16 : 0, side: 0 } : GRID[i % GRID.length]!;
      const kind = r.rivalKinds[i]!;
      const lanes = def.motorway?.lanes.length ? def.motorway.lanes : null;
      rivals.push(new Rival(`rival-${i}`, line, paceOf(kind, tier, taken(def), def.first === true), lanes ? { s: 8 + 8 * i, side: laneSide(lanesAt(lanes, 0), startLane(lanes, i)) } : slot, lanes));
    }
    if (leg === 1) r.race = new Race(def, line, rivals);
    else r.race.secondLeg(rivals[0]!);
    r.race.s = mine;
    const p = line.at(mine);
    const lanes = def.motorway?.lanes;
    // beside the last rival, not behind it; on the motorway in the lane they leave free, or behind the one farthest ahead
    const side = lanes?.length ? laneSide(lanesAt(lanes, 0), Math.max(0, lanesAt(lanes, 0).count - 1 - rivals.length)) : def.type === 'duel' || !rivals.length ? 0 : 1.7;
    shutStart(line);
    r.moved = true;
    player.teleport(p.x - p.uz * side, p.z + p.ux * side, Math.atan2(-p.ux, -p.uz), p.y ?? undefined);
    r.phase = 'count';
    r.count = COUNT;
    events.emit('input.freeze', { frozen: true, reason: 'race' });
    door?.setRivals(() => r.race.rivals.map((v, i) => { const y = v.y ?? floorAt(v.x, v.z); return { x: v.x, z: v.z, heading: v.heading, speed: v.speed, kind: r.rivalKinds[i]!, ...(y !== null && { y }) }; }));
  }

  function begin(def: RaceDef): boolean {
    if (running || jobs.running || !door || player.mode !== 'car') return false;
    menu.close();
    const mine = door.current();
    if (mine && healthOf(mine.id) <= 0) {
      toast('Mit totem Motor gewinnst du nichts. Erst in die Garage.');
      return false;
    }
    const line = lineOf(def);
    const field = def.field ?? FIELD[def.tier];
    if (def.level === undefined) {
      // the level is fixed from here on, also for "Nochmal" and a restart (which come with it set, and are not shaped twice):
      // the clock of a race against the time by the level; on leicht one rival fewer where there is a field
      const level = taken(def);
      const rivals = def.rivals && def.rivals > 1 && level === 1 && def.type !== 'duel' ? def.rivals - 1 : def.rivals;
      def = { ...def, level, ...(rivals !== undefined && { rivals }), ...(def.clock && { clock: { ...def.clock, pace: def.clock.pace * CLOCK[level] } }) };
    }
    const rivalKinds = kindsOf(def, field, (k) => KINDS.has(k));
    running = { def, line, race: null as unknown as Race, phase: 'count', count: COUNT, rivalKinds, rivalLooks: looksOf(rivalKinds), moved: false, health: mine ? healthOf(mine.id) : 1, asBefore: (asItIs && mine && door.wear?.snapshot?.(mine.id)) || null };
    askedAgain = -Infinity;
    guided = true;
    bends = bendsOf(line, def.motorway ? 65 : 40);
    courseTrack = null;
    kept?.release();
    kept = (world as { keep?: (points: { x: number; z: number }[], margin?: number) => { ready(): boolean; release(): void } }).keep?.(line.points.map((p) => ({ x: p.x, z: p.z })), 250) ?? null;
    keptWait = 0;
    // the very first race of a game is not ended by the police: nothing he does in it counts (stars he brought along stay)
    // in every other one bumps bring no stars
    c.police({ excused: (deed) => def.first === true || OVERLOOKED.includes(deed) });
    lane = line.points.filter((_, i, all) => i % 3 === 0 || i === all.length - 1).map((p) => ({ x: p.x, z: p.z }));
    // nothing new is put on the course ahead of whoever leads (the next 600 m of it)
    door.setCourse(() => {
      const r = running;
      if (!r?.race) return lane;
      const lead = Math.max(r.race.s, ...r.race.rivals.map((v) => v.s));
      return Array.from({ length: def.motorway ? 76 : 31 }, (_, i) => (({ x, z }) => ({ x, z }))(r.line.at(lead + i * 20)));
    });
    if (def.motorway) door.setMotorway?.(0); // light traffic comes once the field has left the start
    cleared = 0;
    dead = 0;
    door.wear?.setSpared(true); // in a race the car takes its dents but cannot fail
    events.emit('screen.dip', {});
    grid(running, 1);
    const upTo = def.motorway ? Math.ceil(running.race.total / 3) : Infinity; // not the road behind the finish
    events.emit('map.course', { points: line.points.slice(0, upTo === Infinity ? undefined : upTo + 1).filter((_, i, all) => i % 4 === 0 || i === all.length - 1).map((p) => ({ x: p.x, z: p.z })) });
    events.emit('arcade.start', { id: def.id, name: `${TYPE_NAMES[def.type]}: ${def.name}`, rule: TYPE_RULES[def.type], keys: [`${prompt('bag')} – Menü`, ...(isOn('againKey') ? [`${prompt('again')} – neu starten`] : [])], world: true });
    return true;
  }

  // somebody stops the player for a talk in the middle of a race (the police have him): the race is over, it does not run on behind the talk
  let talk = false;
  let heldPlate: (() => void) | null = null;
  /** Seconds since the last word was said. */
  let quietFor = 0;
  events.on('dialogue.show', ({ speaker }) => {
    talk = true;
    if (running?.phase === 'run' && running.race) {
      const caught = speaker.startsWith('Wachtmeister');
      finish(running.race.abandon(caught ? 'Das Rennen zählt nicht.' : 'Angehalten – das Rennen ist vorbei.', caught));
    }
  });
  events.on('dialogue.hide', () => {
    talk = false;
    quietFor = 0;
  });
  /** The plate that had to wait: one talk may follow right after the other, it comes when all of them are over. */
  function showHeld(dt: number, quiet: boolean): void {
    if (!heldPlate) return;
    quietFor = talk || quiet || c.pursuit().arresting?.() ? 0 : quietFor + dt;
    if (quietFor < 0.6) return;
    const plate = heldPlate;
    heldPlate = null;
    plate();
  }

  /** The race whose plate is up, for "again". */
  let plated: RaceDef | null = null;
  let askedAgain = -Infinity;
  function again(): boolean {
    if (menu.id === 'race-result' && plated && player.mode === 'car') {
      const def = plated;
      menu.close();
      return begin(def);
    }
    const r = running;
    if (!r?.race || menu.open || talk || player.mode !== 'car') return false;
    if (r.phase === 'run' && r.race.time > AGAIN.start && r.race.time - askedAgain > AGAIN.twice) {
      askedAgain = r.race.time;
      toast(`Noch einmal ${prompt('again')}: das Rennen beginnt von vorn.`, AGAIN.twice);
      return true;
    }
    if (r.phase === 'run') restart();
    return true;
  }

  /** The running race once more from its start: same level and rivals, the car as it was at the start, no plate, no fee. */
  function restart(): void {
    const r = running;
    if (!r) return;
    finish(r.race ? r.race.abandon() : { of: 1, place: null, won: false, share: 0, score: 0, text: '' }, true);
    const mine = door?.current();
    if (r.asBefore) r.asBefore();
    else if (mine && healthOf(mine.id) < r.health) mend(mine.id);
    void begin(r.def);
  }

  /** After an arrest he is on foot somewhere else: his vehicle comes back, and both stand at the start. */
  function startAnew(def: RaceDef): void {
    const at = wayOf(def).corners[0];
    const mine = door?.current();
    if (!at || !door || !mine) return;
    const police = c.pursuit();
    const bar = startAnewBar({ arresting: police.arresting?.() ?? false, own: owned.some((kind) => ownedId(kind) === mine.id), freed: () => police.freeVehicle?.() ?? false });
    if (bar) return void toast(bar);
    player.placeCar(at.x, at.z, 0, at.y ?? undefined);
    door.enter(mine.id);
    if (!begin(def)) toast('Das Rennen kann gerade nicht starten.');
  }

  /** `silent`: no plate, no prize, no entry in the records (a restart). */
  function finish(result: Result, silent = false): void {
    const r = running;
    if (!r) return;
    running = null;
    events.emit('input.freeze', { frozen: false, reason: 'race' });
    events.emit('arcade.close', {});
    events.emit('map.course', { points: null });
    events.emit('race.field', { rivals: null });
    events.emit('map.legs', { legs: null });
    openStart();
    door?.setCourse(null);
    if (r.def.motorway) door?.setMotorway?.(null);
    c.police(null);
    ended++;
    door?.wear?.setSpared(false);
    kept?.release();
    kept = null;
    gate.set(null);
    gateAfter.set(null);
    gateThird.set(null);
    chevrons?.set([]);
    rivalCars.clear();
    door?.setRivals(null);
    for (const v of r.race?.rivals ?? []) player.body.moveBox(`street-${v.id}`, null, 0);
    if (silent) return;
    const { def } = r;
    const cents = Math.round((prizeOf(def) * result.share) / 100) * 100;
    const before = (def.random ? null : results[keyOf(def)]) ?? { wins: 0, best: null };
    const lower = def.type === 'sprint' || def.type === 'circuit' || def.type === 'checkpoint';
    const better = result.won && (before.best === null || (lower ? result.score < before.best : result.score > before.best));
    if (!def.random) results[keyOf(def)] = { wins: before.wins + (result.won ? 1 : 0), best: better ? result.score : before.best };
    if (!def.random) career?.ended(result.won);
    earn(cents, def.name);
    c.commit();
    // who came in when, the player among them
    const clock = (t: number): string => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0').replace('.', ',')}`;
    const field = r.race && result.place && def.type !== 'duel' && def.type !== 'speedtrap'
      ? [...r.race.rivals.map((v, i) => ({ name: kindOf(r.rivalKinds[i]!).name, t: v.finished })), { name: 'du', t: r.race.time as number | null }].sort((a, b) => (a.t ?? Infinity) - (b.t ?? Infinity))
      : [];
    const order = field.map((f, i) => `${i + 1}. ${f.name}  ${f.t === null ? 'nicht im Ziel' : clock(f.t)}`).join('\n');
    const title = result.medal ? { gold: 'Gold', silver: 'Silber', bronze: 'Bronze' }[result.medal] : result.place ? `${result.place}. Platz` : result.caught ? 'Rennen vorbei: Die Polizei hat dich' : 'Nicht gewertet';
    plated = def;
    const plate = (): void =>
      menu.show({
        id: 'race-result',
        title: result.caught ? title : `${title} – ${def.name}`,
        note: `${result.text.replace(/\.\s*$/, '')} · ${cents ? `Preisgeld ${formatEuro(cents)}` : 'kein Preisgeld'}${better ? (before.best !== null ? ' · neuer Rekord!' : ' · erste Bestzeit') : ''}${order ? `\n${order}` : ''}`,
        verb: 'wählen',
        back: 'weiter',
        rows: () => [
          { id: 'on', label: 'Weiterfahren', detail: '', enabled: true, run: () => menu.close() },
          result.caught && player.mode !== 'car'
            ? { id: 'again', label: 'Neustart', detail: 'zurück an den Start, mit deinem Wagen', enabled: !!c.pursuit().freeVehicle, ...(!c.pursuit().freeVehicle && { reason: 'Dein Wagen ist nicht hier.' }), run: () => (menu.close(), startAnew(def)) }
            : { id: 'again', label: result.caught ? 'Neustart' : 'Nochmal', detail: isOn('againKey') ? `zurück an den Start (Taste ${KEY_LABELS.again})` : 'zurück an den Start', enabled: player.mode === 'car', run: () => (menu.close(), void begin(def)) },
        ],
      });
    // somebody is talking to him (the officer who stopped him): the plate comes when he has finished, not on top of the talk
    if (talk) heldPlate = plate;
    else plate();
  }

  /**
   * A rival and the player's car touch like two cars of about the same weight. The rival runs on its line and has no
   * body of its own in the physics, so the touch is settled here: each takes a share of the speed they close with
   * (`SHARE`, races/contact.ts), never upwards; they are pushed apart gently; the rival is shoved off its line, loses
   * speed and lifts off the gas. The crash system makes it heard, seen and felt.
   */
  /** Per rival: what the player's car has taken from it in this touch (m/s), and seconds since they last overlapped. */
  const hits = new Map<string, { given: number; clear: number }>();
  /** Half the width and length of a kind's drawn body: a small car is touched where it is, not where a big one would be. */
  const sizeOf = (kind: string): { hw: number; hl: number } => {
    const half = frameOf(kindOf(kind).profile).half;
    return { hw: half.x, hl: half.z };
  };
  function touch(v: Rival, size: { hw: number; hl: number }, dt: number): void {
    const car = door?.body();
    const st = hits.get(v.id) ?? { given: 0, clear: 9 };
    hits.set(v.id, st);
    const box = { x: v.x, z: v.z, heading: v.heading, ...size };
    const hit = car && Math.abs(car.y - 0.8 - (v.y ?? car.y - 0.8)) <= 2.5 ? overlap(box, car) : null;
    if (!car || !hit) {
      if ((st.clear += dt) > 1) st.given = 0; // apart for a second: the next touch is a new one
      return;
    }
    st.clear = 0;
    const [rvx, rvz] = [-Math.sin(v.heading) * v.speed, -Math.cos(v.heading) * v.speed];
    const closing = (rvx - car.vx) * hit.nx + (rvz - car.vz) * hit.nz; // > 0: they come together along the normal (rival → player)
    // the player's share of the blow, bounded over the whole touch (it lasts several steps); the rival takes the rest, so that they close no more
    const give = shareOf(closing, st.given);
    st.given += give;
    // and they come apart, gently: a little speed away from each other while they overlap, no more each step than is missing
    const apart = Math.max(0, Math.min(APART.most, hit.depth * APART.perMetre) + Math.min(0, closing));
    car.push(hit.nx * (give + apart), hit.nz * (give + apart));
    if (isOn('rivalContact')) {
      const along = Math.abs((rvx - car.vx) * -hit.nz + (rvz - car.vz) * hit.nx);
      door?.wear?.touched?.({ ...between(box, car), y: car.y, nx: hit.nx, nz: hit.nz, closing, along, other: { body: rivalCars.bodyOf(v.id), ...box } });
    }
    const ahead = -Math.sin(v.heading) * hit.nx - Math.cos(v.heading) * hit.nz; // 1: the player is right in front of it
    const right = Math.cos(v.heading) * hit.nx - Math.sin(v.heading) * hit.nz; // 1: the player is at its right
    const rest = Math.max(0, closing - give);
    v.bumped(ahead > 0.2 ? rest / ahead : 0, -right * (Math.min(2, rest) + 0.6), ahead > -0.7);
  }

  function runRace(dt: number, me: Me): void {
    const r = running!;
    // the course stays drivable: what stands on it out of sight (a queue, a waiting bus) goes, once a second
    if ((cleared -= dt) <= 0) {
      cleared = 1;
      if (r.def.motorway?.traffic === 'off') door?.clearCourse(lane, me, r.phase === 'count' ? 0 : 150, 12); // nobody else on this carriageway
      else door?.clearCourse(lane, me, r.phase === 'count' ? 30 : 45); // a queue at a red light or a bus at its stop ahead is gone before he is in it
    }
    const { race } = r;
    // whoever could not stop before the start any more goes, seen or not: he would stand in front of the field
    if (start && cleared === 1) door?.clearCourse(r.phase === 'count' ? start.points : start.points.slice(0, 8), me, 0, start.half);
    if (start && r.phase === 'run' && ((start.for += dt) > FREE.most || [race, ...race.rivals].every((v) => v.s > FREE.metres))) openStart();
    if (r.phase === 'count') {
      // the course loads WHILE "3-2-1" runs; only if it is not there at "go" the start holds, 1.5 s at most
      r.count -= dt;
      if (r.count <= 0 && kept && !kept.ready() && keptWait < 1.5) keptWait += dt;
      else if (r.count <= 0) {
        r.phase = 'run';
        events.emit('input.freeze', { frozen: false, reason: 'race' });
      }
    } else {
      const near: Obstacle[] = door?.traffic(me.x, me.z, r.def.motorway ? 500 : 160) ?? [];
      // the player's car is a racer like the others: braked for and gone round, never driven through (one who parks across the road is waited out as before)
      if (me.riding) near.push({ x: me.x, z: me.z, speed: me.speed, halfWidth: 0.95, halfLength: 2.2, ...(me.speed > 3 && { firm: true }), heading: player.getHeading() });
      for (const v of race.rivals) v.grip = Math.max(0.3, Math.min(1, door?.weather(v.x, v.z, v.y ?? undefined).grip ?? 1));
      const over = race.update(dt, me, near);
      if (over) return finish(over);
      // a dead engine ends the race by itself
      const mine = door?.current();
      dead = !door?.wear && me.riding && mine && healthOf(mine.id) <= 0 ? dead + dt : 0;
      if (dead > 2.5) return finish(race.abandon('Motor hin. Hol den Wagen in deiner Garage wie neu (Tasche: zur Garage bringen lassen).'));
      if (race.legOver) {
        toast('Lauf 2: Jetzt bist du vorn. Lass ihn nicht ran.', 4);
        events.emit('screen.dip', {});
        grid(r, 2);
      }
    }
    for (const v of race.rivals) {
      const y = (v.y ?? floorAt(v.x, v.z) ?? 0) + 0.8;
      player.body.moveBox(`street-${v.id}`, { x: v.x, y, z: v.z, heading: v.heading, hx: 0.9, hy: 0.6, hz: 2.2, soft: true }, dt);
      touch(v, sizeOf(r.rivalKinds[race.rivals.indexOf(v)]!), dt);
    }
    rivalCars.update(race.rivals.map((v, i) => ({ id: v.id, kind: r.rivalKinds[i]!, look: r.rivalLooks[i]!, x: v.x, z: v.z, y: v.y, heading: v.heading, steer: v.steer, rolled: v.rolled, speed: v.speed })), player.getPosition());
    if (r.toldLegs !== race.leg * 1000 + race.next) {
      r.toldLegs = race.leg * 1000 + race.next;
      events.emit('map.legs', { legs: race.legs(3) });
    }
    r.dots ??= dotColours(race.rivals.map((v) => rivalCars.paintOf(v.id)));
    events.emit('race.field', { rivals: race.rivals.map((v, i) => ({ x: v.x, z: v.z, color: r.dots![i]! })) });
    const next = race.gate();
    // while he has to go back to a point he left out, that one alone is lit
    const after = race.missed ? null : race.gate(1);
    const ground = (g: NonNullable<typeof next>): Vec3 => ({ x: g.x, y: g.y ?? floorAt(g.x, g.z) ?? 0, z: g.z });
    if (next && (!gate.target || gate.target.x !== next.x || gate.target.z !== next.z)) gate.set(ground(next), next.across ? next.half : Math.max(next.last ? 6 : 4.5, Math.min(11, next.half + 0.5)), false, next.across); // as wide as the road
    if (!next) gate.set(null);
    if (after && (!gateAfter.target || gateAfter.target.x !== after.x || gateAfter.target.z !== after.z)) gateAfter.set(ground(after), after.across ? after.half : Math.max(3, Math.min(8, after.half * 0.7)), false, after.across);
    if (!after) gateAfter.set(null);
    const third = race.missed ? null : race.gate(2);
    if (third && (!gateThird.target || gateThird.target.x !== third.x || gateThird.target.z !== third.z)) gateThird.set(ground(third), third.across ? third.half : 2.5, false, third.across);
    if (!third) gateThird.set(null);
    // boards with arrows at the bends of the next 400 m
    const line = r.line;
    const lap = line.closed ? ((race.s % line.length) + line.length) % line.length : race.s;
    (chevrons ??= new Chevrons(c.scene, floorAt)).set(bends.filter((b) => { const d = line.closed ? (b.s - lap + line.length) % line.length : b.s - lap; const left = b.end - lap; return (d < 400 && d > -15) || (b.s < lap && left > -15); }).slice(0, 5));
    const b = race.board(me);
    events.emit('arcade.state', {
      countdown: r.phase === 'count' ? Math.max(1, Math.ceil(r.count - 0.2)) : null,
      score: 0, left: 0, total: 0, crosshair: false, cover: 0,
      bars: [...(b.place ? [{ id: 'place', label: 'Platz', value: 0, text: b.place }] : []), ...b.bars],
      note: r.phase === 'count' ? '' : b.note,
    });
  }

  // ---------------------------------------------------------------- wear
  function wear(dt: number, riding: boolean, speed: number): void {
    const mine = door?.current();
    crashed = false;
    quiet.blech -= dt;
    quiet.auffaellig -= dt;
    // far too fast for a town, or racing: counts when a patrol sees it
    if (riding && mine && (speed > 27 || (running?.phase === 'run' && speed > 16)) && quiet.auffaellig <= 0 && !jobs.excused('auffaellig')) {
      quiet.auffaellig = 6;
      events.emit('deed.done', { deed: 'auffaellig', x: mine.x, z: mine.z });
    }
    const drop = Math.min(lastSpeed, calm + 2) - speed;
    lastSpeed = riding ? speed : 0;
    calm = riding ? calm + (speed - calm) * Math.min(1, dt / 0.25) : 0;
    spared -= dt;
    if (!mine) return flame.update(dt, null);
    const counted = !!door?.wear; // the crash system counts, shows and weakens; here only what follows from it
    if (riding && !running?.moved) {
      const loss = counted ? 0 : spared > 0 ? 0 : impactLoss(drop, dt);
      if (loss > 0 || (counted && knock)) {
        spared = DAMAGE.spare;
        crashed = true;
        if ((counted || loss > 0.12) && quiet.blech <= 0 && (!running || hard)) { // in a race a scrape is part of it
          quiet.blech = 12;
          events.emit('deed.done', { deed: 'blech', x: mine.x, z: mine.z }); // somebody may have seen it
        }
        if (!counted) health.hit(mine.id, loss);
      }
    }
    knock = false;
    hard = false;
    if (running) running.moved = false;
    const h = healthOf(mine.id);
    if (riding && h <= 0 && toldDead !== mine.id) {
      toldDead = mine.id;
      toast(owned.some((k) => ownedId(k) === mine.id) ? 'Motor hin. In deiner Garage springt er wieder an (Tasche: zur Garage bringen lassen).' : 'Motor hin. Der fährt nicht mehr.', 8);
      c.commit();
    }
    const kind = kindOf(mine.kind);
    const smoking = kind.group === 'car' || kind.group === 'heavy' || kind.group === 'motorbike' ? (counted ? 'none' : smokeAt(h)) : 'none';
    // the engine: ahead of the middle, a little above the wheels
    const front = kind.profile.wheels[0]?.z ?? -1.3;
    smoke.update(dt, smoking, smoking === 'none' ? null : { x: mine.x + Math.sin(mine.heading) * front, y: mine.y + 0.35, z: mine.z + Math.cos(mine.heading) * front });
    // ---- what is fitted: engine stage and the nitro on the engine's pull
    const tune = tuneOf(mine.id, mine.kind);
    const size = bottle(tune);
    if (nitro.id !== mine.id) nitro = { id: mine.id, left: size, on: false };
    // the bottle fills slowly by itself and fast for daring driving
    const dared = riding && size > 0 && door && !quietAt(mine.x, mine.z)
      ? daring.update(dt, { x: mine.x, z: mine.z, heading: mine.heading, speed, slip: door.slip(), air: door.air(), hit: crashed }, [...door.traffic(mine.x, mine.z, 40), ...(running?.race?.rivals ?? [])])
      : { gain: dt / DARING.idle, deed: null };
    cheered -= dt;
    if (dared.deed && cheered <= 0 && nitro.left < size) {
      cheered = 4;
      toast(`${DEEDS[dared.deed]} – Nitro`, 1.6);
    }
    const blow = nitroStep(Math.min(nitro.left, size), size, riding && h > 0 && speed > 1 && running?.phase !== 'count' && !!door?.nitroHeld(), nitro.on, dt, dared.gain);
    nitro.left = blow.left;
    nitro.on = blow.on;
    door?.setRush(riding ? (nitro.on ? 2 : 1) : 0);
    door?.setPower(mine.id, (counted ? (h > 0 ? 1 : 0) : powerAt(h)) * engineFactor(tune) * (nitro.on ? NITRO.boost : 1));
    const pipes = flamesOf(exhaustOf(kind.profile.model), kind.profile.wheels.at(-1)?.z ?? 1.3, rearOf(kind.id));
    flame.update(dt, nitro.on ? { x: mine.x, y: mine.floor ?? mine.y, z: mine.z } : null, mine.heading, pipes);
    const shown = riding ? Math.round(h * 100) : -1;
    const bar = `${riding ? kind.name : ''}${riding && size > 0 ? `${Math.round((nitro.left / size) * 40)}${nitro.on ? '!' : ''}` : ''}`;
    if (shown !== shownHealth || bar !== shownNitro) {
      shownHealth = shown;
      shownNitro = bar;
      events.emit('street.vehicle', { health: riding ? h : null, name: riding ? kind.name : null, nitro: riding && size > 0 ? nitro.left / size : null, blowing: nitro.on });
    }
  }

  // ---------------------------------------------------------------- the parts Game calls
  const guard = <R>(run: () => R, otherwise: R): R => {
    if (broken) return otherwise;
    try {
      return run();
    } catch (err) {
      broken = true;
      console.error('street: switched off after an error', err);
      return otherwise;
    }
  };

  /** Any vehicle that is not his own: at its door on foot, one key takes it. A lock takes seconds, a driver gets out by himself. */
  function lootAction(e: string): { hint: string; run: () => void } | null {
    if (!door || running || picking || player.mode !== 'foot' || player.vehicleInReach()) return null;
    const p = player.getPosition();
    if (world.isBelow?.(p.x, p.z, p.y)) return null; // the vehicles there stand in the street above him
    const loot = door.takeable(p.x, p.z, 3.4)[0];
    if (!loot) return null;
    return {
      hint: `${e} – ${loot.manned ? 'Fahrzeug nehmen' : loot.from === 'rack' ? 'aufsteigen' : 'knacken'}`,
      run: () => {
        const total = loot.from === 'rack' ? (loot.locked ? 1.5 : 0.1) : loot.manned ? 0.4 : loot.old ? 1.6 : loot.alarm ? 4.5 : 3;
        picking = { loot, left: total, total, x: p.x, z: p.z };
        if (loot.alarm) events.emit('deed.done', { deed: 'krach', x: loot.x, z: loot.z });
        if (loot.from === 'rack') return void (loot.locked && toast('Billiges Schloss. Einmal kräftig drehen …', total));
        if (!loot.manned) toast(loot.alarm ? 'Die Alarmanlage jault. Schnell jetzt …' : 'Am Schloss … bleib stehen.', total);
      },
    };
  }

  const duty = new Duty();
  /** A line bus that has left its line, a taxi without a shift, counts as taken after all. */
  function offDuty(dt: number, riding: boolean, speed: number): void {
    const mine = door!.current();
    if (!mine || !duty.update(dt, riding ? mine.id : null, speed, jobs.onDuty(mine))) return;
    events.emit('deed.done', { deed: 'fahrzeugklau', x: mine.x, z: mine.z });
    toast(`${kindOf(mine.kind).name}: nicht mehr im Dienst. Jetzt gilt er als geklaut.`, 5);
  }

  /** This one is his now. */
  function takeOver(loot: Loot): void {
    const by = door!.seenBy(loot.x, loot.z);
    const got = door!.take(loot);
    if (!got) return toast('Der ist weg.', 2);
    if (loot.from !== 'traffic') events.emit('street.taken', { x: loot.x, z: loot.z, by });
    const now = door!.current();
    if (now?.id === got.id && jobs.duty(now)) {
      duty.take(got.id); // he does its work, drives the line on: nobody calls that a theft
      return c.commit();
    }
    if (loot.from === 'rack') {
      events.emit('deed.done', { deed: 'radklau', x: loot.x, z: loot.z });
      toast('Nicht dein Rad. Tritt in die Pedale.', 3);
      return c.commit();
    }
    events.emit('deed.done', { deed: 'fahrzeugklau', x: loot.x, z: loot.z }); // counts only if somebody saw it
    toast(`${kindOf(got.kind).name}: nicht deiner. Wer es sieht, ruft die Polizei.`, 4);
    c.commit();
  }

  function pick(dt: number): void {
    const k = picking;
    if (!k || !door) return;
    const p = player.getPosition();
    if (player.mode !== 'foot' || Math.hypot(p.x - k.x, p.z - k.z) > 1.5) {
      picking = null;
      return toast('Abgebrochen.', 1.5);
    }
    k.left -= dt;
    if (k.left > 0) return;
    picking = null;
    takeOver(k.loot);
  }

  /** Where the arrows lead a new player: the nearest race marked first, or the nearest sprint for the first car from the checked list (wide, no step, room at start and finish). */
  let firstSite: Site | null = null;
  function firstRace(): Site | null {
    if (firstSite || !sites) return firstSite;
    const from = door?.current() ?? player.getPosition();
    const near = (list: Site[]): Site | null => list.reduce<Site | null>((best, s) => (!best || Math.hypot(s.x - from.x, s.z - from.z) < Math.hypot(best.x - from.x, best.z - from.z) ? s : best), null);
    const races = sites.filter((s) => s.kind === 'race');
    return (firstSite = near(races.filter((s) => s.race!.first)) ?? near(races.filter((s) => s.id.startsWith('kurs-') && s.race!.type === 'sprint' && s.race!.tier === 1)) ?? near(races.filter((s) => s.race!.type === 'sprint')) ?? near(races));
  }

  let cab: Parameters<Street['setCab']>[0] | null = null;
  function action(e: string): { hint: string; run: () => void } | null {
    if (!door || running) return null;
    if (camp?.seated) return camp.action(e);
    if (cab?.driven()) return (jobs.running ? jobs.action(e) : null) ?? cab.action(e);
    const site = jobs.running ? null : siteNear(player.getPosition());
    if (!site) return jobs.action(e) ?? camp?.action(e) ?? camper?.action(e) ?? camp?.roofAction(e) ?? (player.mode === 'foot' && player.vehicleInReach() ? null : cab?.action(e)) ?? (jobs.running || player.vehicleInReach() ? null : streich?.action(e)) ?? lootAction(e);
    // at the door of a vehicle, getting in comes first
    if (player.mode === 'foot' && player.vehicleInReach()) return null;
    const slow = player.getSpeed() < 3;
    // seated in a car that just came out of it, the garage says nothing
    if (site.kind === 'garage') return player.mode === 'car' && fetched > 0 ? null : { hint: `${e} – Garage: Fahrzeug holen`, run: () => openGarage(site) };
    if (site.kind === 'tuner') return slow ? { hint: `${e} – ${site.name}: Tuning und Lack`, run: openTuner } : null;
    if (site.kind === 'dealer') return slow ? { hint: `${e} – ${site.name}`, run: () => openDealer(site) } : null;
    if (player.mode !== 'car') return (player.mode === 'foot' ? cab?.action(e) : null) ?? { hint: `${TYPE_NAMES[site.race!.type]} „${site.name}“: komm mit einem Fahrzeug`, run: () => toast('Zum Start fährt man. Hol dir ein Fahrzeug.') };
    return slow ? { hint: `${e} – ${TYPE_NAMES[site.race!.type]} „${site.name}“ · ${formatEuro(prizeOf(site.race!))}`, run: () => openRace(site.race!, site) } : null;
  }

  return {
    setCab: (c) => void (cab = c),
    inCab: () => cab?.driven() ?? false,
    aboard: () => {
      const kind = cab?.driven() ? cab.what?.() : null;
      return kind ? describeRide(kind) : null;
    },
    takeBus(id) {
      const loot = door && !running && !picking && player.mode === 'foot' ? door.takeable(player.getPosition().x, player.getPosition().z, 6).find((l) => l.from === 'traffic' && l.id === id) : null;
      if (loot) guard(() => takeOver(loot), undefined);
      else toast('Der ist weg.', 2);
    },
    connect(d) {
      door = d;
      tellSky();
    },
    course() {
      const r = running;
      if (!r?.race || r.phase === 'count' || r.race.missed || r.race.off > OFF_COURSE) return null;
      courseTrack ??= new RouteTrack(Array.from({ length: r.line.closed ? r.def.laps ?? 1 : 1 }, () => r.line.points).flat());
      const at = Math.max(0, r.race.s) / SPACING; // the points lie a little closer than that where the course was smoothed
      const i = Math.min(courseTrack.at.length - 1, Math.floor(at));
      return { track: courseTrack, progress: courseTrack.at[i]! + (at - Math.floor(at)) * SPACING, wide: !!r.def.motorway };
    },
    goal() {
      if (camp?.seated) return null; // no arrows across the fire
      // in a race: the next point, so that the arrows on the road and the line on the maps lead there
      if (running) {
        const g = running.phase === 'count' ? null : running.race?.gate();
        return g ? { x: g.x, y: g.y ?? floorAt(g.x, g.z) ?? 0, z: g.z, way: running.race.missed ? null : running.race.wayToGate() } : null;
      }
      const job = jobs.goal();
      if (job) return job;
      if (guided || !sites) return null;
      // on foot a new player is led to his car first
      const car = player.mode === 'foot' ? door?.current() : null;
      if (car && Math.hypot(car.x - player.getPosition().x, car.z - player.getPosition().z) > 15) return { x: car.x, y: world.standAt(car.x, car.z) ?? 0, z: car.z };
      const s = firstRace();
      return s ? { x: s.x, y: world.standAt(s.x, s.z) ?? 0, z: s.z } : null;
    },
    get racing() {
      return running !== null || jobs.running;
    },
    get holdsHour() {
      return running !== null;
    },
    again: () => guard(again, false),
    keep() {
      const r = running;
      if (!r?.race || r.phase !== 'run') return null;
      const back = r.race.keep();
      return () => {
        if (running !== r) return;
        back();
        r.moved = true; // put somewhere, not a crash
      };
    },
    raceMenu: () =>
      guard(() => {
        if (jobs.running) return jobs.openMenu();
        const r = running;
        if (!r) return;
        menu.show({
          id: 'race-menu',
          title: `Rennen – ${r.def.name}`,
          verb: 'wählen',
          back: 'weiterfahren',
          // closing a list lets the car go: not before the countdown is over
          onClose: () => running === r && r.phase === 'count' && events.emit('input.freeze', { frozen: true, reason: 'race' }),
          rows: () => [
            { id: 'go-on', label: 'Weiterfahren', detail: 'das Rennen steht, solange diese Karte offen ist', enabled: true, run: () => menu.close() },
            {
              id: 'restart', label: 'Neustart', detail: 'zurück an den Start, dieselben Gegner, der Wagen wie am Start', enabled: player.mode === 'car',
              run: () => {
                menu.close();
                restart();
              },
            },
            { id: 'race-quit', label: 'Rennen aufgeben', detail: 'kein Preisgeld', enabled: true, run: () => (menu.close(), running === r && r.race && finish(r.race.abandon())) },
          ],
        });
      }, undefined),
    update: (dt, quiet) =>
      guard(() => {
        if (!door) return;
        sites ??= build();
        showHeld(dt, quiet);
        settled += settling.update(dt);
        if (arrive && !quiet) {
          arrive = false;
          let car = door.current();
          const { besideRace } = c.content.config;
          // where the start asks for it, the Kombi waits on the road, nose towards the first race
          const first = firstRace();
          if (besideRace && car && first?.race && player.mode === 'foot') {
            // … at the kerb some fifty metres BEFORE its start, nose along the course: get in, roll along the arrows, stop in the ring.
            // (Never left where the list has it: that is a plaza no car road leads to.)
            const [c0, c1] = wayOf(first.race).corners;
            const along = c0 && c1 ? Math.atan2(-(c1.x - c0.x), -(c1.z - c0.z)) : first.heading;
            for (const back of [50, 40, 60, 30, 20, 8]) {
              const r = world.nearestRoad(first.x + Math.sin(along) * back, first.z + Math.cos(along) * back, { for: 'car', maxDistance: 12 });
              if (!r) continue;
              // the road's direction, turned the way the course goes
              const heading = Math.cos(r.heading - along) >= 0 ? r.heading : r.heading + Math.PI;
              if (Math.abs(Math.cos(r.heading - along)) < 0.8) continue; // a side road
              const out = Math.max(1.2, (r.width ?? 6) / 2 - 1.3);
              const at = { x: r.x + Math.cos(heading) * out, z: r.z - Math.sin(heading) * out, heading };
              if (!door.fits(at.x, at.z, heading, car.kind)) continue;
              if (door.put(car.id, car.kind, at)) {
                car = door.current();
                break;
              }
            }
          }
          if (besideRace && car && player.mode === 'foot') player.teleport(car.x + Math.cos(car.heading) * 2, car.z - Math.sin(car.heading) * 2, car.heading);
          greetIn = 1.5;
        }
        if (!quiet && (greetIn -= dt) <= 0) {
          greetIn = Infinity;
          const { welcome } = c.content.config;
          if (!running) events.emit('toast', { text: welcome ?? `Dein Kombi, 500 € in der Tasche. ${prompt('interact')} – einsteigen. Die Pfeile auf der Straße führen zum ersten Rennen; gewinn Geld für schnellere Wagen.`, seconds: 14, onFoot: true });
        }
        if (!quiet) pick(dt);
        camp?.update(dt, quiet);
        camper?.update(dt, quiet);
        hall?.update(dt);
        const hour = quiet ? null : (clock?.update(dt, running !== null) ?? null);
        if (clock) showTime((clock.hours() % 24) * 3600, clock.seconds);
        if (hour) {
          events.emit('look.preset', { preset: hour, clock: true });
          door.freeSky();
        }
        if (clock && !quiet) {
          const sun = clock.sun();
          // the light follows it evenly, also in a race (look.ts)
          if (hour || Math.abs(sun.bearing - sunTold.bearing) + Math.abs(sun.elevation - sunTold.elevation) > 0.004) events.emit('look.sun', (sunTold = sun));
        }
        if (fetched > 0 && !siteNear(player.getPosition())) fetched = 0;
        const p = player.getPosition();
        const riding = player.mode === 'car';
        const speed = player.getSpeed();
        // another vehicle under him, also while a card holds the game: the plate takes its name
        const mine = door.current();
        const under = riding && mine ? `${mine.id} ${mine.kind}` : '';
        if (!quiet || under !== ridden) wear(quiet ? 0 : dt, riding, speed);
        ridden = under;
        if ((dressed -= dt) <= 0) {
          dressed = 0.5;
          dress();
        }
        for (const s of sites) {
          if (s.rough && isSolid(s.x, s.z)) {
            s.rough = false;
            // the road itself, not a bridge over it
            s.mark.root.position.y = (world.standAt(s.x, s.z, world.groundAt(s.x, s.z) ?? undefined) ?? 0) + world.roadLiftAt(s.x, s.z);
          }
          s.mark.update(dt, p, !running && !jobs.running && shown(s));
        }
        jobs.update(dt, quiet, !running);
        stevie?.update(dt, !running && !jobs.running);
        streich?.update(dt, quiet, !running && !jobs.running && !camp?.seated);
        if (!quiet) offDuty(dt, riding, speed);
        career?.update(dt, !quiet && !running && !jobs.running, !quiet && (stevie?.riding ?? false));
        if (running && !quiet) runRace(dt, { x: p.x, z: p.z, speed, slip: door.slip(), riding, crashed });
        gate.update(dt, p);
        gateAfter.update(dt, p);
        gateThird.update(dt, p);
      }, undefined),
    action: (e) => guard(() => action(e), null),
    bagRows: () =>
      guard(() => {
        const rows: MenuItem[] = [];
        if (running) {
          const r = running;
          rows.push({ id: 'race-quit', label: `Rennen aufgeben: ${r.def.name}`, detail: 'kein Preisgeld', enabled: true, run: () => (menu.close(), finish(r.race.abandon())) });
        } else if (player.mode === 'car') {
          rows.push(...(camp?.bagRows() ?? []));
          rows.push({ id: 'race-random', label: 'Zufallsrennen von hier', detail: 'jedes Mal eine andere Strecke und Rennart', enabled: true, run: () => (menu.close(), offerRandom()) });
        } else if (sites?.some((s) => s.kind === 'garage')) {
          const g = sites.find((s) => s.kind === 'garage')!;
          rows.push({
            id: 'taxi', label: 'Zur Garage bringen lassen', detail: 'ein Bekannter mit Mofa und Sozius', price: TAXI, enabled: wallet.canPay(TAXI) && player.mode === 'foot',
            ...(player.mode !== 'foot' ? { reason: 'erst aussteigen' } : wallet.canPay(TAXI) ? {} : { reason: 'zu teuer' }),
            run: () => {
              if (!pay(TAXI, 'Mitfahrt')) return;
              menu.close();
              events.emit('screen.dip', {});
              if (settling.now(g.id)) settled++;
              // it may never have been near and stand on the road still: then he waits at the other side, where the garage does not look for its ground
              const road = g.beside ? null : world.nearestRoad(g.x, g.z, { for: 'car', maxDistance: 20 });
              const to = road ? offRoad(road, GARAGE) : { x: g.x + Math.cos(g.heading) * 2.5, z: g.z - Math.sin(g.heading) * 2.5 };
              player.teleport(to.x, to.z, g.heading);
              c.commit();
            },
          });
        }
        return rows;
      }, []),
    get stamp() {
      return (sites ? 1 : 0) + (running ? 1 : 0) + ended * 2 + settled * 1000 + jobs.stamp * 1e6 + ((career?.stamp ?? 0) + (stevie?.stamp ?? 0)) * 1e10;
    },
    marks: () => guard(() => (running || jobs.running ? [] : [...jobs.marks(), ...(stevie?.marks() ?? []), ...(camp?.marks() ?? []), ...(sites ?? []).filter(shown).map((s) => ({ id: s.id, kind: s.kind, name: s.kind === 'race' ? `${s.race!.star ? '★ ' : ''}${TYPE_NAMES[s.race!.type]}: ${s.name} ${levelMarks(taken(s.race!))} · ${formatEuro(prizeOf(s.race!))}` : s.name, x: s.x, z: s.z, ...(s.kind === 'race' && s.race!.type !== 'sprint' && { type: s.race!.type }), ...(s.race?.star && { star: true }) }))]), []),
    date: () => clock?.date() ?? null,
    clock,
    goTo(day, hour) {
      if (!clock) return;
      clock.goTo(day, hour);
      tellSky();
      door?.freeSky();
      door?.passHours?.(24); // the ground is as that day leaves it: no snow of January in July
    },
    later(hours) {
      if (!clock) return;
      clock.seconds = clock.secondsFor(clock.hours() + hours);
      tellSky();
      door?.passHours?.(hours);
    },
    owns: (id) => owned.some((kind) => ownedId(kind) === id),
    bound: () =>
      running ? 'Erst das Rennen zu Ende fahren.' : stevie?.riding ? 'Erst die Schicht zu Ende fahren.' : jobs.running ? 'Erst den Auftrag zu Ende bringen.' : camp?.seated ? 'Erst aufstehen.' : c.pursuit().state().stage > 0 ? 'Nicht, solange die Polizei hinter dir her ist.' : null,
    save: () => aside.over({ owned: [...owned], health: health.toJSON(), races: results, tune: Object.fromEntries(tunes), guided, ...(clock && { calendar: Math.round(clock.seconds), ...(clock.shift && { shift: clock.shift }) }), jobs: jobs.save(), ...(career && { career: career.save() }), ...(stevie && { stevie: stevie.save() }), ...(streich && { streich: streich.save() }), ...(camp && { camp: camp.save() }) }),
    restore(raw, fresh) {
      const s = (!fresh && raw && typeof raw === 'object' ? raw : {}) as Partial<StreetSave>;
      aside.take(s, { owns: ownable, race: (id) => RACES.some((d) => d.id === id) });
      owned.length = 0;
      owned.push(...new Set([START.vehicle, ...(Array.isArray(s.owned) ? s.owned.filter(ownable) : [])]));
      health.restore(s.health);
      guided = s.guided === true;
      if (clock) {
        clock.seconds = typeof s.calendar === 'number' && s.calendar >= 0 ? s.calendar : 0;
        clock.shift = Number.isInteger(s.shift) ? s.shift! : 0;
        clock.rate = 1;
        tellSky();
      }
      arrive = fresh;
      greetIn = Infinity;
      for (const id of Object.keys(results)) delete results[id];
      for (const [id, r] of Object.entries(s.races ?? {})) if (RACES.some((d) => d.id === id.split('@')[0]) && r && typeof r.wins === 'number') results[id] = { wins: r.wins, best: typeof r.best === 'number' ? r.best : null };
      career?.restore(s.career);
      stevie?.restore(s.stevie);
      streich?.restore(s.streich);
      camp?.restore(s.camp);
      jobs.restore(s.jobs);
      tunes.clear();
      for (const [kind, t] of readTunes(s.tune, (k) => owned.includes(k))) tunes.set(kind, t);
      nitro.id = '';
      dressed = 0;
      lastSpeed = 0;
      toldDead = '';
    },
    debugState: () => ({
      broken, owned: [...owned], health: health.toJSON(), results, tune: Object.fromEntries(tunes), nitro: { ...nitro },
      sites: (sites ?? []).map((s) => ({ id: s.id, kind: s.kind, x: s.x, z: s.z, heading: s.heading, beside: s.beside === true })),
      jobs: jobs.debugState(),
      career: career?.debugState() ?? null,
      stevie: stevie?.debugState() ?? null,
      streich: streich?.debugState() ?? null,
      camp: camp?.debugState() ?? null,
      race: running && {
        id: running.def.id, phase: running.phase, count: running.count, time: running.race.time, s: running.race.s, total: running.race.total, next: running.race.next, missed: running.race.missed, gates: running.race.gates.length, place: running.race.place(),
        points: running.race.points, series: running.race.series, trapped: running.race.trapped, camera: running.race.camera, top: running.race.top, left: running.race.left, leg: running.race.leg,
        aim: (({ x, z }) => ({ x, z }))(running.line.at(running.race.s + 14 + player.getSpeed() * 0.9)),
        /** The tightest bend within the next seconds, metres of radius: a test pilot brakes for it. */
        bend: Math.min(...Array.from({ length: 14 }, (_, i) => running!.line.point(running!.race.s + (i * (20 + player.getSpeed() * 3.2)) / 13).radius)),
        rivals: running.race.rivals.map((v) => ({ id: v.id, s: v.s, speed: v.speed, x: v.x, z: v.z, side: v.side, finished: v.finished })),
      },
    }),
    jobs,
    career,
    test: {
      homes: (x, z, r) => streich?.homes(x, z, r) ?? [],
      camps: () => (camp?.marks() ?? []).map(({ id, x, z }) => ({ id, x, z })),
      start: (id) => !!RACES.find((d) => d.id === id) && begin(RACES.find((d) => d.id === id)!),
      races: () => RACES.filter((d) => d.via.every(([x, z]) => inside(x, z))).map((d) => ({ id: d.id, x: wayOf(d).corners[0]?.x ?? 0, z: wayOf(d).corners[0]?.z ?? 0, length: lengthOf(d) })),
      quit() {
        if (running) finish(running.race.abandon());
      },
      level(id, level) {
        picked.set(id, level);
      },
      give(kind) {
        if (!owned.includes(kind)) owned.push(kind);
      },
      clock(seconds) {
        if (clock) clock.seconds = seconds;
      },
      hit(loss) {
        const mine = door?.current();
        if (!mine) return;
        if (loss < 0) mend(mine.id);
        door?.setPower(mine.id, powerAt(health.hit(mine.id, loss)));
      },
    },
    overview: () =>
      guard(() => {
        const parts = (t: Tune): string => [...PART_ORDER.filter((p) => t[p] > 0).map((p) => `${PARTS[p].name} ${t[p]}`), ...PAINTS.filter((p) => p.id === t.paint).map((p) => p.name), ...RIMS.filter((p) => p.id === t.rims).map((p) => `Felgen ${p.name}`)].join(' · ') || 'Serie';
        const best = (d: RaceDef, v: number): string => (d.type === 'drift' || d.type === 'duel' ? `${v} Punkte` : d.type === 'speedtrap' ? `${v} km/h` : `${Math.floor(v / 60)}:${(v % 60).toFixed(1).padStart(4, '0').replace('.', ',')}`);
        return {
          ...(running && { race: { name: running.def.name, restart, quit: () => void (running?.race && finish(running.race.abandon())) } }),
          vehicles: owned.map((kind) => ({ id: ownedId(kind), name: nameOf(kind), health: healthOf(ownedId(kind)), parts: parts(tuneOf(ownedId(kind), kind)), here: door?.has(ownedId(kind)) ?? false })),
          races: (sites ?? []).filter(shown).flatMap(({ race: d, x, z }) => (d ? [{ id: d.id, kind: TYPE_NAMES[d.type], name: d.name, prize: prizeOf(d) / 100, best: results[d.id]?.best == null ? null : best(d, results[d.id]!.best!), x, z, level: taken(d), ...(d.star && { star: true }), ...(d.narrow && { narrow: true }), ...(d.motorway && { motorway: true }) }] : [])),
        };
      }, { vehicles: [], races: [] }),
  };
}
