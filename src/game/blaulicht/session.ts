// Blaulicht in the running game: feeds the rules with what the crew sees and what the player does,
// tells crew, interface and sounds what follows, plays being caught, and is the door for jobs
// (`PursuitApi`, docs/dev/pursuit.md). Behind the switch `blaulicht`.
import { recordOf } from '../../core/check';
import type { Content } from '../../core/content';
import { apart, headingTo, type Pose, type XZ } from '../../core/coords';
import type { Events } from '../../core/events';
import { isOn } from '../../core/switches';
import type { ChaseOptions, Hideout, JobHook, Place, PlayerApi, PursuitApi, Vec3, WorldApi } from '../../core/types';
import type { Dialogue } from '../dialogue';
import type { MenuItem } from '../menu';
import type { Wallet } from '../wallet';
import type { Street } from '../street';
import stations from '@region/content/police/stations.json';
import { formatEuro } from '../../core/money';
import { punctured } from '../../crash/rules';
import { kindOf } from '../../vehicles/kinds';
import { Arrest, nearestStation, type Station } from './arrest';
import { Shooting, type Shot, type Target } from './shots';
import { Crew, type Entry, type Orders, type Quarry, type Report, type Unit } from './crew';
import { DAY, DEEDS, Note, Pursuit, RULES, STAGE_NAMES, WITNESS, consequences, hitSomething, isDeed, starOf, witnessOf, type DeedId, type Look, type Senses, type Stage, type Witness } from './rules';
import { poorSight, sightRange } from './sight';

/** Place ids. A place outside the built area is left out, and used by itself once its tile exists. */
const PLACES = {
  station: 'polizeiwache',
  entries: ['polizei-einfahrt-urdenbacher', 'polizei-einfahrt-paulistrasse'],
  chokes: ['sperre-rampe-sued', 'sperre-rampe-nord', 'sperre-unterfuehrung'],
  /** Towed cars stand in the yard of the station; until that is built, here. */
  yard: ['polizeiwache-hof', 'abschlepp-stellplatz'],
  home: 'siedlung-haustuer',
} as const;
const HIDEOUTS: Hideout[] = [
  { id: 'hochstrasse', place: 'versteck-hochstrasse', kind: 'foot', label: 'hinter dem Pfeiler verstecken' },
  { id: 'gruenhof', place: 'versteck-gruenhof', kind: 'foot', label: 'im Hinterhof verstecken' },
  { id: 'waschanlage', place: 'waschanlage', kind: 'car', label: 'in die Waschanlage fahren' },
];
const REDEEM = 1500;
/** Cents to get a car off the pound after an arrest, and the hours one sits at the station. */
const POUND = 7500;
const HOURS = 5;
const WHEEL_NAMES = ['vorne links', 'vorne rechts', 'hinten links', 'hinten rechts'];
const JACKETS = ['rote Jacke', 'blaue Jacke'] as const;

export interface SessionContext {
  events: Events;
  content: Content;
  world: WorldApi;
  player: PlayerApi;
  wallet: Wallet;
  dialogue: Dialogue;
  /** Tells the interface about money that has changed already. */
  money(delta: number, label: string): void;
  commit(): void;
  /** Closes list or dialogue, so that the officer can speak. */
  closeAll(): void;
  /** People standing about, for witnesses. */
  people(): (XZ & { id: string; shop: boolean })[];
  /** Ground off the road that is there to be driven on: no star for the lawn. */
  openGround?(x: number, z: number): boolean;
  /** Rain 0..1 and the metres at which things are lost in haze; without it the air is always clear. */
  weather?(): { rain: number; visibility: number };
  random?(): number;
  /** The free-roam game: which vehicles are his, and its clock. */
  street?(): Pick<Street, 'owns' | 'later' | 'date'> | null;
  /** The mark of the pound came or went. */
  tellMarks?(): void;
}

interface BlaulichtSave {
  akte: string[];
  /** Seconds until the towed car is back at the front door; null = not towed. */
  towed: number | null;
  jacket: number;
  note: ReturnType<Note['toJSON']> | null;
  day: number;
  caught: number;
  vehicle: { colour: string; plate: string } | null;
  /** He has been told once what helps with one star. */
  told: boolean;
  /** The vehicle on the pound since an arrest; `own` = he may buy it out. */
  impound?: { id: string; own: boolean } | null;
}

export interface Action {
  hint: string;
  run: () => void;
}

export class Session implements PursuitApi {
  readonly available = true;
  readonly rules = new Pursuit();
  readonly crew: Crew;
  akte: string[] = [];
  jacket = 0;
  /** What is painted on the vehicle; the paint shop changes it. */
  vehicle = { colour: 'dunkelblau', plate: 'D-BX 0815' };
  towed: number | null = null;
  caughtCount = 0;
  hidden: Hideout | null = null;
  units: Unit[] = [];
  /** People in the streets, for whom the patrol cars brake. */
  setPeople(people: readonly (XZ & { y?: number })[]): void {
    this.crew.people = people;
  }
  /** Somebody takes a patrol car that stands (src/traffic/taken.ts); the officer gets out at this place. */
  take(id: string, at: XZ): boolean {
    if (!this.crew.take(id, at)) return false;
    this.units = this.crew.units();
    this.boxes(0);
    return true;
  }
  private hideouts: Hideout[];
  arrest: Arrest | null = null;
  impound: { id: string; own: boolean } | null = null;
  private shooting: Shooting;
  /** The shot fired in this step, for the view and the sound. */
  shot: Shot | null = null;
  private warned = false;
  private report_: Report = { seen: false, distance: Infinity, behind: 0, held: false, contact: false, there: false, coming: false };
  private arranged: ChaseOptions | null = null;
  private job: JobHook | null = null;
  private pendingCaught: { stage: Stage; gaveUp: boolean } | null = null;
  private night = false;
  private day = 0;
  private patrolIn = 90;
  private patrolLeft = 0;
  private still = 0;
  private lawn = 0;
  private horns: number[] = [];
  private told = false;
  private pause = new Map<string, number>();
  private lastSpeed = 0;
  /** The crash system tells what was hit; without it a sudden loss of speed has to do. */
  private readonly crashTold = isOn('crash');
  private lastDistance = Infinity;
  private away = 0;
  private time = 0;
  private shown = '';
  private viewIn = 0;

  constructor(private c: SessionContext) {
    const { content, world } = c;
    this.shooting = new Shooting(c.random);
    const at = (id: string): Place | null => content.places.get(id) ?? null;
    const b = world.bounds;
    const inside = <P extends XZ>(p: P | null): p is P => p !== null && p.x > b.x0 && p.x < b.x1 && p.z > b.z0 && p.z < b.z1;
    const station = at(PLACES.station);
    /** Real driving time from the station to the edge of the built area. */
    const drive = (p: XZ): number => (station ? (apart(p, station) * 1.3) / 13.9 : 20);
    const entries: Entry[] = inside(station)
      ? [{ x: station.x, z: station.z, seconds: 4 }]
      : PLACES.entries.map(at).filter(inside).map((p) => ({ x: p.x, z: p.z, seconds: drive(p) }));
    const chokes = PLACES.chokes.map(at).filter(inside);
    this.hideouts = HIDEOUTS.filter((h) => inside(at(h.place)));
    this.crew = new Crew({ roads: world, body: c.player.body, bounds: b, standAt: world.standAt, random: c.random ?? Math.random }, entries, chokes);
    c.events.on('deed.done', ({ deed, x, z }) => {
      // "far too fast" there is a fixed 97 km/h, meant for the town: out here the limit of the road decides (`deeds`)
      if (deed === 'auffaellig' && c.player.getSpeed() > 27 && this.fastLimit(c.player.getPosition()) !== null) return;
      this.report(deed, x === undefined || z === undefined ? undefined : { x, z });
    });
    if (this.crashTold) c.events.on('vehicle.crash', (e) => void (e.band === 'heavy' && hitSomething(e) && this.racket(c.player.getPosition())));
    c.events.on('look.preset', ({ preset }) => (this.night = preset === 'night'));
    c.events.on('player.horn', () => {
      const p = c.player.getPosition();
      this.rules.noise(p.x, p.z);
      this.horns = [...this.horns.filter((t) => this.time - t < 5), this.time];
      if (this.horns.length >= 3) this.report('krach');
    });
  }

  // ---------------------------------------------------------------- PursuitApi
  state(): ReturnType<PursuitApi['state']> {
    const { stage, searching } = this.rules.hud();
    return { stage, phase: this.rules.phase, searching, seen: this.report_.seen, unseenFor: this.rules.unseenFor, searchLeft: this.rules.search?.left ?? null };
  }
  seen(): boolean {
    return this.report_.seen;
  }
  report(deed: string, at?: XZ): boolean {
    if (!isDeed(deed) || this.job?.excused?.(deed) || (this.pause.get(deed) ?? 0) > this.time) return false;
    const spot = at ?? this.c.player.getPosition();
    const grave = deed === 'mensch';
    // the one who was run into has seen it himself
    const witness: Witness | null = grave ? { kind: this.report_.seen ? 'police' : 'passerby', id: 'betroffen', x: spot.x, z: spot.z } : this.witness(deed, spot);
    if (!this.rules.deed(deed, { x: spot.x, z: spot.z }, witness)) return false;
    this.pause.set(deed, this.time + (grave ? 4 : 12));
    if (grave) {
      this.rules.note.see(this.look(), 20);
      this.pause.set('blech', this.time + 3); // the bang of the same blow
      this.say(SHOUTS.mensch, 4);
    }
    if (!this.arranged) this.c.wallet.add('aerger', DEEDS[deed].aerger);
    return true;
  }
  addAerger(delta: number, reason: string): void {
    this.c.wallet.add('aerger', delta);
    if (delta > 0) this.akte.push(reason);
    this.c.commit();
  }
  chase(o: ChaseOptions): boolean {
    if (this.arranged || this.pendingCaught) return false;
    this.crew.clear();
    this.rules.begin(o.stage, o.maxStage ?? o.stage);
    this.rules.take();
    this.arranged = o;
    if (o.from) this.crew.place(this.c.content.place(o.from));
    this.tell();
    return true;
  }
  endChase(): void {
    if (this.arranged) this.finishArranged(null);
  }
  addHideout(h: Hideout): () => void {
    this.c.content.place(h.place); // throws when the place does not exist
    this.hideouts.push(h);
    return () => {
      this.hideouts = this.hideouts.filter((x) => x !== h);
      if (this.hidden === h) this.comeOut();
    };
  }

  alarm(at: XZ, known: boolean): boolean {
    if (!this.rules.ring(at, known)) return false;
    this.c.wallet.add('aerger', DEEDS.bruch.aerger);
    return true;
  }
  setJob(job: JobHook | null): void {
    this.job = job;
  }

  private finishArranged(result: 'escaped' | 'caught' | null): void {
    const m = this.arranged;
    this.arranged = null;
    this.rules.reset();
    this.rules.take();
    this.rules.note.clear();
    this.rules.maxStage = RULES.maxStage;
    this.tell();
    if (result) m?.onEnd(result);
  }

  // ---------------------------------------------------------------- saving
  save(): BlaulichtSave {
    return { akte: this.akte, towed: this.towed, jacket: this.jacket, note: this.arranged || this.rules.note.empty ? null : this.rules.note.toJSON(), day: Math.round(this.day), caught: this.caughtCount, vehicle: this.vehicle, told: this.told, impound: this.impound };
  }
  restore(raw: unknown): void {
    const s = recordOf(raw) as Partial<BlaulichtSave>;
    this.akte = Array.isArray(s.akte) ? s.akte.filter((t) => typeof t === 'string') : [];
    this.towed = typeof s.towed === 'number' ? s.towed : null;
    this.jacket = s.jacket === 1 ? 1 : 0;
    this.told = s.told === true;
    this.impound = s.impound && typeof s.impound.id === 'string' ? { id: s.impound.id, own: s.impound.own === true } : null;
    this.day = typeof s.day === 'number' ? s.day : 0;
    this.caughtCount = typeof s.caught === 'number' ? s.caught : 0;
    if (s.vehicle && typeof s.vehicle.colour === 'string' && typeof s.vehicle.plate === 'string') this.vehicle = { ...s.vehicle };
    if (s.note && typeof s.note.left === 'number') Object.assign(this.rules.note, s.note);
  }

  // ---------------------------------------------------------------- every frame
  update(dt: number): void {
    const { player, wallet } = this.c;
    this.time += dt;
    this.day += dt;
    this.shot = null;
    if (this.arrest) return this.runArrest(this.arrest, dt);
    if (this.day > DAY) {
      this.day = 0;
      this.rules.skyUsed = false;
    }
    if (this.towed !== null && (this.towed -= dt) <= 0) this.giveBack();
    if (this.pendingCaught) return this.playCaught();
    const p = player.getPosition();
    const speed = player.getSpeed();
    const inVehicle = player.mode === 'car';
    this.still = inVehicle && speed < 0.5 ? this.still + dt : 0;
    const q: Quarry = { ...p, heading: player.getHeading(), speed, inVehicle, lit: inVehicle && this.night && speed > 1, parked: this.still > 3 && (this.rules.phase === 'ruhe' || this.rules.phase === 'nachlauf'), hidden: this.hidden !== null || (inVehicle && player.flying) };
    q.open = inVehicle && this.crew.out > 0 && this.fastLimit(q) !== null;
    this.routine(dt);
    this.crew.keen = this.rules.keen = this.job?.burden?.().keen ?? 1;
    const air = this.c.weather?.();
    this.crew.conditions = { night: this.night, bad: !!air && poorSight(air) };
    const r = (this.report_ = this.crew.update(dt, q, this.orders(p)));
    this.units = this.crew.units();
    this.boxes(dt);
    this.shoot(dt, q);
    this.deeds(dt, q);
    if (r.contact) this.rules.contact();
    // with one star only whom they were told about: a stranger does not get on the note by driving past
    if (r.seen && this.rules.phase !== 'ruhe' && this.rules.phase !== 'nachlauf' && (this.rules.phase !== 'unterwegs' || this.rules.alarm?.known)) this.rules.note.see(this.look(), r.distance, r.behind);
    this.rules.aergerIsHot = wallet.get('aerger') >= RULES.hot;
    this.rules.update(dt, this.senses(dt, q, r));
    this.tell();
    if ((this.viewIn -= dt) <= 0) {
      this.viewIn = 0.1;
      this.tellView(q);
    }
  }

  /** Shots at the tyres of a car or a lorry (shots.ts). */
  private shoot(dt: number, q: Quarry): void {
    const { player } = this.c;
    if (!isOn('tyreShots') || !isOn('crash')) return;
    const kind = q.inVehicle && !player.flying ? kindOf(player.drawn().kind) : null;
    const t: Target | null = kind && (kind.group === 'car' || kind.group === 'heavy') ? { x: q.x, y: q.y, z: q.z, heading: q.heading, speed: q.speed, wheels: kind.profile.wheels, flat: player.vehicleDamage?.()?.flat ?? [] } : null;
    const before = this.shooting.aiming;
    const aimer = before && this.units.find((u) => u.id === before.id);
    const others = [...this.crew.people, ...this.units.filter((u) => u.kind === 'foot' && u !== aimer)];
    const s = this.shooting.update(dt, this.rules.stage, this.rules.phase === 'jagd', t, this.units, others, (a, b) => player.body.sees(a, b));
    const now = this.shooting.aiming;
    const u = now && this.units.find((k) => k.id === now.id);
    if (u && t) {
      u.aim = { x: t.x, y: t.y + 0.4, z: t.z };
      if (u.kind === 'foot') u.heading = headingTo(u, t);
      if (!this.warned) this.say('Die zielen auf deine Reifen! Schlenker fahren, Abstand halten.', 4);
      this.warned = true;
    }
    if (!s) return;
    this.shot = s;
    if (s.wheel === null) return;
    player.mendVehicle?.(punctured(player.vehicleDamage?.() ?? null, s.wheel));
    this.say(`Reifen platt, ${WHEEL_NAMES[s.wheel]}. Der Wagen zieht nach ${s.wheel % 2 ? 'rechts' : 'links'}.`, 4);
  }

  private routine(dt: number): void {
    if (this.arranged || this.rules.phase !== 'ruhe') return;
    if (this.patrolLeft > 0) this.patrolLeft -= dt;
    else if ((this.patrolIn -= dt) <= 0) {
      this.patrolLeft = 110;
      this.patrolIn = this.c.wallet.get('aerger') >= RULES.hot ? 120 : 240;
    }
  }

  private orders(p: XZ): Orders {
    const { rules } = this;
    const o: Orders = { mode: 'leave', at: p, radius: 40, cars: 1, blocks: false, bike: false, sky: false };
    if (rules.phase === 'unterwegs' && rules.search) return { ...o, mode: 'go', at: rules.search, radius: rules.search.radius, cars: starOf(1).cars };
    if (rules.phase === 'gucken') return { ...o, mode: 'watch', at: rules.last ?? p };
    if (rules.hot) {
      const offRoad = !this.c.world.nearestRoad(p.x, p.z, { for: 'car', maxDistance: 22 });
      return {
        mode: rules.phase === 'jagd' ? 'chase' : 'search',
        at: rules.search ?? (this.report_.coming ? p : (rules.last ?? p)),
        radius: rules.search?.radius ?? 40,
        cars: starOf(rules.stage).cars,
        blocks: rules.stage >= 4 && this.c.player.mode === 'car',
        bike: rules.stage >= 4 || offRoad || this.units.some((u) => u.kind === 'bike'),
        sky: rules.stage === 5,
      };
    }
    const past = rules.phase === 'ruhe' ? this.job?.patrol?.() : null;
    if (past) return { ...o, mode: 'patrol', at: past, radius: 110 };
    return this.patrolLeft > 0 && rules.phase !== 'nachlauf' ? { ...o, mode: 'patrol', radius: 320 } : o;
  }

  private senses(dt: number, q: Quarry, r: Report): Senses {
    const w = this.rules.shouter;
    const eyes = { x: q.x, y: q.y + 1.4, z: q.z };
    const away = w ? apart(w, q) : Infinity;
    const ground = w ? (this.c.world.standAt(w.x, w.z) ?? q.y) : 0;
    const running = !q.inVehicle && q.speed > 3;
    const allowed = q.inVehicle && !!this.job?.excused?.('auffaellig');
    // as fast as the road allows is no flight; in town that is always below 16
    this.away = r.seen && r.distance > this.lastDistance && q.speed > (q.inVehicle ? Math.max(16, (this.limit(q) + 5) / 3.6) : 4) ? this.away + dt : Math.max(0, this.away - dt);
    this.lastDistance = r.distance;
    return {
      x: q.x, z: q.z, inVehicle: q.inVehicle, aerger: this.c.wallet.get('aerger'),
      witnessDistance: away,
      witnessSees: !!w && !q.hidden && away < 60 && (w.kind === 'police' ? r.seen : this.c.player.body.sees({ x: w.x, y: ground + 1.6, z: w.z }, eyes)),
      seen: r.seen, coming: r.coming, matches: this.rules.note.matches(this.look()),
      slip: allowed ? false : q.inVehicle ? !this.signs(q).every((s) => s.ok) : running, fleeing: !allowed && this.away > 1.5, held: r.held,
    };
  }

  /** "Ganz normal": what they look at in stage 2. */
  private signs(q: Quarry): { text: string; ok: boolean }[] {
    if (!q.inVehicle) return [{ text: 'nicht rennen', ok: q.speed <= 3 }, { text: 'nicht verstecken', ok: !this.hidden }, { text: 'in Sichtweite bleiben', ok: this.report_.seen }];
    const g = this.c.player.vehicleGauge();
    const limit = this.limit(q);
    return [
      { text: limit === Infinity ? 'hier gilt kein Tempolimit' : `höchstens ${limit} fahren`, ok: (g?.kmh ?? 0) <= limit + 5 },
      { text: 'keine Handbremse, keine Hupe', ok: !(g?.handbrake && q.speed > 3) && this.time - (this.horns[this.horns.length - 1] ?? -9) > 1 },
      { text: 'auf der Straße bleiben', ok: q.speed < 2 || this.c.world.gripAt(q.x, q.z) > 0.6 },
    ];
  }

  /**
   * km/h on a motorway or expressway and their slip roads, null on every other road. The baked roads carry only limits that are
   * a number: "none", "signals" and nothing mapped all arrive as missing, which on a motorway means no limit (Infinity).
   */
  private fastLimit(q: Vec3): number | null {
    const road = this.c.world.roadAt(q.x, q.y, q.z);
    if (!road || !/^(motorway|trunk)/.test(road.class)) return null;
    return road.maxspeed ?? (road.class.startsWith('motorway') ? Infinity : 100);
  }

  private limit(q: Vec3): number {
    const fast = this.fastLimit(q);
    if (fast !== null) return fast;
    const road = this.c.world.nearestRoad(q.x, q.z, { for: 'car', maxDistance: 15 });
    if (!road) return 50; // up on the flyover, or beside the road
    return /residential|living|service/.test(road.class) ? 30 : 50;
  }

  /** Metal on something, loud enough for the neighbours. */
  private racket(at: XZ): void {
    this.rules.noise(at.x, at.z);
    this.report('blech');
  }

  /** What the player does with his car that somebody could mind. */
  private deeds(dt: number, q: Quarry): void {
    const drop = this.lastSpeed - q.speed;
    this.lastSpeed = q.speed;
    if (!q.inVehicle || this.c.player.inAircraft) return; // it may roll on a meadow, and in the air no rule of the road holds
    if (!this.crashTold && drop > 4 && dt <= 0.11 && drop / Math.max(dt, 1 / 60) > 35) this.racket(q);
    const g = this.c.player.vehicleGauge();
    this.lawn = this.c.world.gripAt(q.x, q.z) < 0.6 && q.speed > 4 && !this.c.openGround?.(q.x, q.z) ? this.lawn + dt : 0;
    if (this.lawn > 1.2) this.report('rasen');
    if (this.report_.seen && (this.rules.phase === 'ruhe' || this.rules.phase === 'unterwegs') && g && (g.kmh > this.limit(q) + 25 || (g.handbrake && q.speed > 6))) this.report('auffaellig');
  }

  private witness(deed: DeedId, at: XZ): Witness | null {
    const { body } = this.c.player;
    const y = (this.c.world.standAt(at.x, at.z) ?? 0) + 1.4;
    const around: Witness[] = this.c.people().map((p) => ({ kind: p.shop ? 'shop' : 'passerby', id: p.id, x: p.x, z: p.z }));
    if (this.report_.seen) around.push({ kind: 'police', id: 'streife', x: at.x, z: at.z });
    const house = this.houseNear(at, WITNESS.window.reach);
    if (house) around.push({ kind: 'window', id: 'fenster', ...house }); // a neighbour
    return witnessOf(deed, at, around, (w) => w.kind === 'police' || body.sees({ x: w.x, y: (this.c.world.standAt(w.x, w.z) ?? 0) + 1.6, z: w.z }, { x: at.x, y, z: at.z }));
  }

  /** The nearest corner or wall of a mapped building within reach. */
  private houseNear(at: XZ, reach: number): XZ | null {
    let best: XZ | null = null;
    let bestD = reach;
    for (const tile of this.c.world.mapTiles) {
      const q = tile.square;
      if (q && (at.x < q.x0 - 650 || at.x > q.x1 + 650 || at.z < q.z0 - 650 || at.z > q.z1 + 650)) continue;
      for (const { ring } of tile.buildings) {
        if (Math.abs(ring[0]! - at.x) > 150 || Math.abs(ring[1]! - at.z) > 150) continue;
        for (let i = 0; i + 3 < ring.length; i += 2) {
          const [ax, az, bx, bz] = [ring[i]!, ring[i + 1]!, ring[i + 2]!, ring[i + 3]!];
          const len = (bx - ax) ** 2 + (bz - az) ** 2 || 1;
          const k = Math.min(1, Math.max(0, ((at.x - ax) * (bx - ax) + (at.z - az) * (bz - az)) / len));
          const p = { x: ax + (bx - ax) * k, z: az + (bz - az) * k };
          const d = apart(p, at);
          if (d < bestD) [best, bestD] = [p, d];
        }
      }
    }
    return best;
  }

  look(): Look {
    const car = this.c.player.mode === 'car';
    const job = car ? this.job?.vehicle?.() : null;
    return { clothes: JACKETS[this.jacket]!, vehicle: job || (car ? `Kombi, ${this.vehicle.colour}` : null), plate: car && !job ? this.vehicle.plate : null };
  }

  /** Solid boxes for the cars, so that nobody drives through them. */
  private solid = new Set<string>();
  private boxes(dt: number): void {
    const now = new Set<string>();
    for (const u of this.units) {
      if (u.kind !== 'car' && u.kind !== 'block') continue;
      now.add(u.id);
      this.c.player.body.moveBox(`blaulicht-${u.id}`, { x: u.x, y: u.y + 0.8, z: u.z, heading: u.heading, hx: 0.9, hy: 0.6, hz: 2.25 }, dt);
    }
    for (const id of this.solid) if (!now.has(id)) this.c.player.body.moveBox(`blaulicht-${id}`, null, dt);
    this.solid = now;
  }

  // ---------------------------------------------------------------- telling
  private say(text: string, seconds: number): void {
    this.c.events.emit('toast', { text, seconds });
  }

  private tell(): void {
    for (const e of this.rules.take()) {
      if (e.type === 'shout') this.say(SHOUTS[e.deed], 4);
      else if (e.type === 'call') this.say('Da greift jemand zum Telefon.', 4);
      else if (e.type === 'dispatch') {
        if (this.rules.alarm?.known) this.rules.note.see(this.look(), 20);
        if (this.rules.phase === 'unterwegs' && !this.told) {
          this.told = true;
          this.say('Außer Sicht bleiben – in einem Hinterhof warten.', 7);
        }
      }
      else if (e.type === 'stage' && e.stage >= 2 && e.phase !== 'suche' && e.phase !== 'nachlauf') this.say(STAGE_NAMES[e.stage], 3);
      else if (e.type === 'lost') this.say('Sie haben dich verloren. Bleib weg.', 4);
      else if (e.type === 'gone') {
        if (this.arranged) this.finishArranged('escaped');
        else this.say('Sie geben auf. Erst mal ruhig bleiben.', 5);
      } else if (e.type === 'escaped') {
        this.say('Die sind weg.', 4);
        this.c.commit();
      } else if (e.type === 'caught') {
        if (this.arranged && !this.arranged.consequences) this.finishArranged('caught');
        else this.pendingCaught = { stage: e.stage, gaveUp: e.gaveUp };
      }
    }
    const h = this.rules.hud();
    const key = `${h.stage}|${h.searching}`;
    if (key === this.shown) return;
    this.shown = key;
    this.c.events.emit('pursuit.changed', h);
  }

  private tellView(q: Quarry): void {
    const { rules } = this;
    // a car that stands dark is hardly noticed, but the radar does not give that away
    const reach = (kind: Unit['kind']): number => sightRange(kind === 'foot' ? 'foot' : 'car', this.crew.conditions, { lit: q.lit, parked: false });
    const quiet = rules.phase === 'ruhe' && !this.units.length;
    if (quiet) {
      if (!this.blank) this.c.events.emit('pursuit.view', { view: null });
      this.blank = true;
      return;
    }
    this.blank = false;
    const s = rules.search;
    const [title, progress] = ((): [string, number | null] => {
      if (rules.phase === 'gucken') return ['Ganz normal', rules.calm / RULES.calmSeconds];
      if (s) return [rules.spotted ? 'Sie haben dich gesehen' : 'Sie suchen dich', s.left / s.total];
      if (rules.phase === 'nachlauf') return [`Noch ${Math.ceil(rules.cooldown)} s ruhig bleiben`, rules.cooldown / RULES.cooldown];
      if (rules.phase === 'zuruf') return ['Da ruft jemand', rules.call ? rules.call.left / rules.call.total : null];
      return rules.phase === 'jagd' ? [STAGE_NAMES[rules.stage], null] : ['', null];
    })();
    this.c.events.emit('pursuit.view', {
      view: {
        title, progress,
        signs: rules.phase === 'gucken' ? this.signs(q) : [],
        note: rules.note.lines(),
        units: this.units.map((u) => ({ kind: u.kind, x: u.light?.on ? u.light.x : u.x, z: u.light?.on ? u.light.z : u.z, heading: u.heading, reach: reach(u.kind), sees: u.sees, blue: u.blue })),
        search: s && { x: s.x, z: s.z, radius: s.radius },
        last: s && { x: s.x, z: s.z },
      },
    });
  }
  private blank = true;

  // ---------------------------------------------------------------- the E key and the bag
  action(e: string): Action | null {
    const { player, content, wallet } = this.c;
    const { rules } = this;
    const p = player.getPosition();
    const near = (id: string, r: number): boolean => {
      const a = content.places.get(id);
      return !!a && apart(a, p) < r;
    };
    if (this.arrest) return { hint: '', run: () => {} };
    if (this.hidden) return { hint: `${e} – wieder rauskommen`, run: () => this.comeOut() };
    if (rules.phase === 'zuruf') return { hint: `${e} – sich entschuldigen`, run: () => void (rules.sorry() && this.say('„Tschuldigung! Kommt nicht wieder vor.“ – „Will ich hoffen.“', 4)) };
    if (this.impound && player.mode === 'foot' && apart(this.yard(), p) < 6) {
      if (!this.impound.own) return player.vehicleInReach() ? { hint: `${e} – Der gehört dir nicht.`, run: () => this.say('„Finger weg. Der geht an den Besitzer zurück.“', 4) } : null;
      return { hint: `${e} – Auto auslösen (${formatEuro(POUND)})`, run: () => this.redeem() };
    }
    if (this.towed !== null && player.mode === 'foot' && player.vehicleInReach()) {
      return {
        hint: `${e} – Auto auslösen (15 €)`,
        run: () => {
          const pay = Math.min(REDEEM, wallet.get('money'));
          wallet.pay(pay);
          this.c.money(-pay, 'Auto ausgelöst');
          this.towed = null;
          this.say(pay < REDEEM ? '„Mehr hast du nicht? … Dann verschwinde, bevor ich es mir überlege.“' : '„Und fahr vernünftig.“', 5);
          this.c.commit();
        },
      };
    }
    if (player.getSpeed() < 2) {
      const inCar = player.mode === 'car';
      if (rules.phase !== 'ruhe') for (const h of this.hideouts) if ((h.kind === 'car') === inCar && near(h.place, inCar ? 5 : 3)) return { hint: `${e} – ${h.label}`, run: () => this.hide(h) };
      if ((rules.phase === 'gucken' || rules.phase === 'jagd') && this.report_.seen && this.report_.distance < 12) return { hint: `${e} – „Schon gut.“ (aufgeben)`, run: () => void rules.giveUp() };
      if (!inCar && rules.phase !== 'ruhe' && near(PLACES.home, 3)) return { hint: `${e} – reingehen und ruhig bleiben`, run: () => this.goHome() };
    }
    return null;
  }

  private hide(h: Hideout): void {
    const { player } = this.c;
    if (this.report_.seen) return void this.say('Die gucken gerade genau hierher.', 3);
    this.hidden = h;
    player.drawn().figure.visible = h.kind === 'car';
    player.setInputMode('arcade');
  }
  private comeOut(): void {
    this.hidden = null;
    this.c.player.drawn().figure.visible = this.c.player.mode === 'foot';
    this.c.player.setInputMode('normal');
  }
  private goHome(): void {
    if (this.report_.seen) this.say('Sie sehen dich reingehen. Dann klingeln sie eben.', 4);
    else if (this.rules.vanish('zu Hause')) this.say('Tür zu, Licht aus, Füße still. Draußen fahren sie vorbei.', 5);
    else this.say('Noch sind sie zu nah dran.', 3);
  }

  bagRows(): MenuItem[] {
    const other = JACKETS[1 - this.jacket]!;
    const rows: MenuItem[] = [
      {
        id: 'jacket', label: 'Jacke wenden', detail: this.report_.seen ? 'Nicht, solange die gucken' : `innen ist sie anders: dann ${other}`, enabled: !this.report_.seen,
        run: () => {
          const wanted = this.rules.note.clothes === JACKETS[this.jacket];
          this.jacket = 1 - this.jacket;
          if (this.c.player.mode === 'foot' && wanted) this.rules.vanish('andere Jacke');
          this.c.commit();
        },
      },
    ];
    if (this.akte.length) rows.push({ id: 'akte', label: 'Die Akte', detail: `${this.akte.length} ${this.akte.length === 1 ? 'Seite' : 'Seiten'}. Zuletzt: ${this.akte[this.akte.length - 1]}`, enabled: false, run: () => {} });
    return rows;
  }

  /** The paint shop is done with the car and nobody was watching. */
  repainted(colour: string, plate: string): void {
    this.vehicle = { colour, plate };
    this.rules.vanish('neue Farbe');
    this.c.commit();
  }

  // ---------------------------------------------------------------- caught
  private playCaught(): void {
    const { player, wallet, dialogue, content, events } = this.c;
    const { stage, gaveUp } = this.pendingCaught!;
    this.pendingCaught = null;
    if (this.hidden) this.comeOut();
    this.c.closeAll();
    if (isOn('arrest') && stage >= 3 && !gaveUp && player.stage) return this.beginArrest(stage);
    const inVehicle = player.mode === 'car';
    const c = consequences({ stage, balance: wallet.get('money'), inVehicle, gaveUp, fine: this.job?.burden?.().fine });
    const arranged = this.arranged;
    const n = ++this.caughtCount;
    const officer = 'Wachtmeister Krings';
    const lines = stage < 3 ? ['So. Papiere, Name, und dann erklärst du mir das mal in Ruhe.', 'Diesmal bleibt es bei einem Gespräch. Diesmal.'] : gaveUp ? ['Na also. Geht doch auch ohne Rennen.', 'Deine Eltern ruf ich trotzdem an.'] : [CAUGHT[(n - 1) % CAUGHT.length]!, c.towed ? 'Der Wagen kommt mit. Und du auch. Börchemstraße, kennst du ja vielleicht.' : 'Ab auf die Wache. Börchemstraße. Da kannst du dich ausruhen.'];
    if (c.fine) lines.push(`Das macht ${(c.fine / 100).toLocaleString('de-DE', { minimumFractionDigits: 2 })} €.`);
    dialogue.start({
      speaker: officer, lines,
      onEnd: () => {
        if (c.fine) {
          wallet.pay(c.fine);
          this.c.money(-c.fine, 'Bußgeld');
        }
        wallet.add('aerger', c.aerger);
        this.akte.push(c.page ? `Führerschein: Stufe ${stage}, ${STAGE_NAMES[stage]}` : `Stufe ${stage}, ${STAGE_NAMES[stage]}`);
        this.dismiss();
        if (c.parents === 'collect') {
          events.emit('screen.dip', {});
          if (inVehicle) {
            // the car goes to the yard with him in it, and he gets out there: always enough room
            const yard = this.yard();
            player.teleport(yard.x, yard.z, yard.heading);
            player.exitVehicle();
            this.towed = DAY;
          }
          const home = content.place(PLACES.home);
          player.teleport(home.x, home.z, home.heading);
          dialogue.start({ speaker: 'Mama', lines: MOTHER[Math.min(n, MOTHER.length) - 1]! });
        }
        this.c.commit();
        if (arranged) this.finishArranged('caught');
      },
    });
  }

  // ---------------------------------------------------------------- arrested (arrest.ts)
  private beginArrest(stage: Stage): void {
    const { player, wallet, dialogue, events } = this.c;
    const inVehicle = player.mode === 'car';
    const price = consequences({ stage, balance: wallet.get('money'), inVehicle, gaveUp: false, fine: this.job?.burden?.().fine });
    const now = inVehicle ? (player.vehicleNow?.() ?? null) : null;
    // the vehicle of a job is given back for money too: the job goes on with it
    const own = !!now && (!!this.job?.vehicle?.() || (this.c.street?.()?.owns(now.id) ?? true));
    const n = ++this.caughtCount;
    this.arrest = new Arrest({
      player, world: this.c.world, units: this.units,
      say: (text, seconds) => this.say(text, seconds),
      talk: (done) => {
        const lines = [CAUGHT[(n - 1) % CAUGHT.length]!, !inVehicle ? 'Umdrehen, Hände auf den Rücken. Ab auf die Wache.' : own ? 'Der Wagen geht auf den Abschlepphof. Und du kommst mit auf die Wache.' : 'Und der Wagen gehört dir nicht mal. Den siehst du nicht wieder. Ab auf die Wache.'];
        dialogue.start({ speaker: 'Wachtmeister Krings', lines, onEnd: done });
      },
      black: (on) => events.emit('screen.black', on ? { on, text: '' } : { on }),
      settle: () => this.settleArrest(stage, price, now && { id: now.id, own }),
    });
    this.units = [...this.units, this.arrest.officer];
  }

  private runArrest(a: Arrest, dt: number): void {
    a.update(dt);
    if (a.phase !== 'over') return;
    this.arrest = null;
    this.dismiss();
    this.tell();
    this.tellView({} as Quarry);
    if (this.released) this.say(this.released, 9);
    this.released = '';
    this.c.commit();
    if (this.arranged) this.finishArranged('caught');
  }
  private released = '';

  private settleArrest(stage: Stage, price: ReturnType<typeof consequences>, car: { id: string; own: boolean } | null): void {
    const { player, wallet, content, world, events } = this.c;
    if (price.fine) {
      wallet.pay(price.fine);
      this.c.money(-price.fine, 'Bußgeld');
    }
    wallet.add('aerger', price.aerger);
    this.akte.push(price.page ? `Festnahme, Führerschein: Stufe ${stage}` : `Festnahme: Stufe ${stage}`);
    const at = player.getPosition();
    if (car) {
      const yard = this.yard();
      if (player.mode === 'car') {
        // there was no room to get out: he does it on the pound
        player.teleport(yard.x, yard.z, yard.heading);
        player.exitVehicle();
      }
      if (car.own || !player.loseVehicle?.()) {
        player.placeCar(yard.x, yard.z, yard.heading);
        this.impound = car;
      }
    }
    this.dismiss();
    this.rules.reset();
    this.rules.note.clear();
    this.report_ = { ...this.report_, seen: false, held: false };
    const inside = (s: XZ): boolean => world.standAt(s.x, s.z) !== null;
    const own = content.places.get(PLACES.station);
    const all: Station[] = [...stations, ...(own ? [{ id: 'benrath', name: own.name, x: own.x, z: own.z, facing: (-own.heading * 180) / Math.PI }] : [])].filter(inside);
    const home = content.place(PLACES.home);
    const out = all.length ? nearestStation(all, at) : null;
    if (out) player.teleport(out.x, out.z, (-out.facing * Math.PI) / 180);
    else player.teleport(home.x, home.z, home.heading);
    const street = this.c.street?.() ?? null;
    street?.later(HOURS);
    const d = street?.date();
    const clock = d ? `${d.hour}:${String(d.minute).padStart(2, '0')}` : '';
    if (clock) events.emit('screen.black', { on: true, text: clock });
    this.released = [
      `${out?.name ?? 'Zu Hause'}${clock ? `, ${clock} Uhr` : ''}. Du bist wieder draußen, zu Fuß.`,
      price.fine ? `${formatEuro(price.fine)} Bußgeld.` : '',
      !car ? '' : car.own ? `Dein Wagen steht auf dem Abschlepphof in Benrath (Karte). Auslösen: ${formatEuro(POUND)}.` : 'Der geklaute Wagen ist weg.',
    ].filter(Boolean).join(' ');
    this.c.tellMarks?.();
  }

  private redeem(): void {
    const { wallet } = this.c;
    const pay = Math.min(POUND, wallet.get('money'));
    wallet.pay(pay);
    this.c.money(-pay, 'Auto ausgelöst');
    this.impound = null;
    this.say(pay < POUND ? '„Mehr hast du nicht? … Dann nimm ihn mit, bevor ich es mir überlege.“' : '„Schlüssel steckt. Und fahr vernünftig.“', 5);
    this.c.commit();
    this.c.tellMarks?.();
  }

  arresting(): boolean {
    return !!this.arrest;
  }

  /** For nothing, for whoever starts a race again. It stays where it stands; he who asks fetches it. */
  freeVehicle(): boolean {
    if (this.arrest || (this.impound ? !this.impound.own : this.towed === null)) return false;
    this.impound = null;
    this.towed = null;
    this.c.commit();
    this.c.tellMarks?.();
    return true;
  }

  /** Where his car waits, for the maps. */
  pound(): (XZ & { name: string }) | null {
    return this.impound?.own ? { ...this.yard(), name: `Abschlepphof: dein Wagen, ${formatEuro(POUND)}` } : null;
  }

  private yard(): Pose {
    const { places, place } = this.c.content;
    return PLACES.yard.map((id) => places.get(id)).find((p) => p && this.c.world.standAt(p.x, p.z) !== null) ?? place(PLACES.home);
  }

  private giveBack(): void {
    this.towed = null;
    const home = this.c.content.place(PLACES.home);
    const spot = this.c.world.nearestRoad(home.x, home.z, { for: 'car' });
    if (spot) this.c.player.placeCar(spot.x + Math.cos(spot.heading) * (spot.width / 2 - 1), spot.z - Math.sin(spot.heading) * (spot.width / 2 - 1), spot.heading);
    this.say('Papa hat das Auto geholt. Es steht vor der Tür. Frag nicht, was er gesagt hat.', 6);
  }

  /** Everybody away at once. */
  private dismiss(): void {
    this.crew.clear();
    this.units = [];
    this.boxes(0);
  }

  /** A scene of its own begins: nobody is out meanwhile. */
  suspend(): void {
    if (this.arrest) {
      this.arrest.abort();
      this.arrest = null;
    }
    if (!this.units.length && this.rules.phase === 'ruhe') return;
    this.dismiss();
    this.rules.reset();
    this.tell();
    this.tellView({} as Quarry);
  }

  debugState(): Record<string, unknown> {
    const { rules } = this;
    return {
      ...this.state(), units: this.units.map((u) => ({ id: u.id, kind: u.kind, x: u.x, y: u.y, z: u.z, speed: u.speed, sees: u.sees, light: u.light })), report: { ...this.report_ },
      note: rules.note.lines(), search: rules.search, calm: rules.calm, slips: rules.slips, akte: this.akte, towed: this.towed, jacket: this.jacket, vehicle: this.vehicle, hidden: this.hidden?.id ?? null, caught: this.caughtCount, arrest: this.arrest?.phase ?? null, impound: this.impound, aiming: this.shooting.aiming,
    };
  }

  /** Tests only: a patrol car at a spot, and nobody on routine rounds. */
  readonly test = {
    patrol: (x: number, z: number, heading: number): void => {
      this.crew.place({ x, z, heading });
      this.patrolLeft = 600;
    },
    /** Nor does anybody remember a car from before. */
    calm: (): void => {
      this.rules.note.clear();
      this.pause.clear(); // the same deed counts again at once
      this.patrolIn = Infinity;
      this.patrolLeft = 0;
    },
    begin: (stage: Stage): void => this.rules.begin(stage, 5),
    caught: (stage: Stage): void => void (this.pendingCaught = { stage, gaveUp: false }),
    puncture: (wheel: number): void => this.c.player.mendVehicle?.(punctured(this.c.player.vehicleDamage?.() ?? null, wheel)),
  };
}

const SHOUTS: Record<DeedId, string> = {
  krach: '„Sag mal, geht’s noch lauter?!“',
  rasen: '„Das ist ein Rasen und keine Rennstrecke!“',
  streich: '„Ich hab dich genau gesehen!“',
  blech: '„Hallo?! Das hab ich gehört!“',
  schmiererei: '„Mach das weg! Sofort!“',
  klettern: '„Komm da runter!“',
  auffaellig: '„Wie fährst du denn?!“',
  fahrzeugklau: '„He! Das ist nicht deiner!“',
  mensch: '„Sag mal, hast du keine Augen im Kopf?! Hier laufen Leute!“',
  bruch: '„Was machst du da?!“',
};
const CAUGHT = ['So, Feierabend. Schön stehen bleiben und durchatmen.', 'Du schon wieder. Wir sollten uns duzen.', 'Weißt du, was ich heute noch vorhatte? Nichts. Es war so schön ruhig.'];
const MOTHER = [
  ['Die Polizei hat angerufen. Die POLIZEI.', 'Sag nichts. Iss was. Und dann sag was.'],
  ['Der Wachtmeister Krings kennt inzwischen unsere Nummer auswendig.', 'Ich will gar nicht wissen, was es diesmal war. Doch. Will ich.'],
  ['Weißt du, was Frau Sommerfeld gesagt hat? Nichts. Sie hat nur geguckt.', 'Geh hoch.'],
];

/** The police are switched off: every question has the harmless answer. */
export const NO_POLICE: PursuitApi = {
  available: false,
  state: () => ({ stage: 0, phase: 'ruhe', searching: false, seen: false, unseenFor: Infinity, searchLeft: null }),
  seen: () => false,
  report: () => false,
  addAerger: () => {},
  chase: () => false,
  endChase: () => {},
  addHideout: () => () => {},
  alarm: () => false,
  setJob: () => {},
};
