// The people on the pavements (switch `walkers`): who is out, where they come from and go to, and
// what each of them does. The rules are in mix.ts, sight.ts, sense.ts and ways.ts.
import type * as THREE from 'three';
import type { BoxCollision, TileData, Vec3 } from '../core/types';
import type { Figure } from './figure';
import type { FigureLibrary } from './library';
import { isClosedToWalkers } from '../world/clearings';
import { VARIANT_COUNT } from './cloth';
import { wrapAngle } from './gait';
import { FACE } from './manner';
import { pickPerson, wantedCount, Zones, type Quality } from './mix';
import { BODY, dangerFrom, inBoxFrame, outOfBox, runsInto, stepAside, type Danger, type MovingBox, type Passing } from './sense';
import { halfView, inSight, type Eye } from './sight';
import { soaks, type Burst } from '../vehicles/puddles/rules';
import { onCarriageway, planWay, pointOnWay, reversed, type OnWay, type Way, type WayWorld } from './ways';

interface Player extends Vec3 {
  onFoot: boolean;
}

export interface WalkersContext {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  figures: FigureLibrary;
  world: WayWorld;
  roadLiftAt(x: number, z: number): number;
  tiles: readonly TileData[];
  quality(): Quality;
  /** The player: feet, and whether he is on foot. */
  player(): Player;
  /** The player's vehicles, driven or standing somewhere. */
  cars(): readonly MovingBox[];
  /** People who stand somewhere for good. */
  standing(): readonly { x: number; z: number }[];
  /** Solid for the car while somebody lies on the ground or cannot get out of the way. */
  solid(id: string, boxes: readonly BoxCollision[]): void;
  /** The player's car knocked somebody over there, or ran into him: once for each fall. */
  struck?(x: number, z: number): void;
  /** Somebody is wet through because of him: once for each time. */
  splashed?(x: number, z: number): void;
}

/** For other parts: where the walkers are. */
export interface WalkerSpot extends Vec3 {
  radius: number;
  /** m/s over ground and the way he goes. */
  vx: number;
  vz: number;
  /** Seconds he has been on the same spot beside the road, give or take a few steps; 0 on a crossing. */
  still: number;
}

type Mode = 'walk' | 'pause' | 'jump' | 'startled' | 'down' | 'rise' | 'back';

/** A driver who has just got out of his car. */
interface Driver {
  /** `out` = stands beside it and has no way yet, `going` = on his way off the road, `calm` = away. */
  phase: 'out' | 'going' | 'calm';
  /** Runs off; else he stops on the pavement and phones. */
  runs: boolean;
  /** Neither: he just walks on, as a cyclist without his bicycle does. */
  walks: boolean;
  pace: number;
  left: number;
  plan: Plan | null;
  tries: number;
  /** Which way round something in his way. */
  side: 1 | -1;
}

/** A place where somebody stands about: at a hut, at a table. */
interface Post {
  x: number;
  z: number;
  heading: number;
  who: Walker | null;
  /** Nobody is wanted here any more: he goes when nobody looks. */
  over: boolean;
  /** Seconds until he shifts his weight, looks round or says something. */
  next: number;
  /** Somebody else has a place within arm's reach: they talk. */
  company: boolean;
}

interface Walker extends Vec3 {
  id: number;
  figure: Figure;
  key: string;
  way: Way;
  s: number;
  on: OnWay;
  /** Place across the way he likes, and where he is: metres to the right. */
  lane: number;
  d: number;
  pace: number;
  v: number;
  heading: number;
  /** Real speed over ground. */
  vx: number;
  vz: number;
  mode: Mode;
  timer: number;
  /** Way out of the lane of a car. */
  jx: number;
  jz: number;
  jleft: number;
  /** Where he left his way. */
  hx: number;
  hz: number;
  /** The car he jumped away from. */
  fear: MovingBox | null;
  stuck: number;
  /** Seconds he has got no farther than a few steps from (ax, az), however busy his feet are; and whether he waits at the kerb. */
  idle: number;
  /** The same, but waiting for green does not count. */
  knot: number;
  ax: number;
  az: number;
  kerb: boolean;
  /** Seconds he gets nowhere on rails or a road; and whether he is stepping out of the way for that. */
  jam: number;
  yields: boolean;
  /** Stands about at one of these places (`stand`). */
  post: Post | null;
  solid: boolean;
  looked: number;
  rest: number;
  pair: number;
  driver: Driver | null;
  /** The clock's time from which another blow by the player's car counts again. */
  told: number;
  /** A splash on its way to him: seconds until it is there, how much, and its way. */
  coming: { after: number; much: number; ox: number; oz: number } | null;
  /** He tells the car what he thinks, for as long as he is `startled`. */
  scolds: boolean;
  /** Seconds until his clothes are dry. */
  dries: number;
}

/** Somebody splashed: metres he hops aside, seconds he looks after the car, seconds until he is dry, metres from the eye from which nobody sees it happen. */
const SPLASHED = { hop: 0.55, stares: [2.4, 1.8], dries: 80, unseen: 30, wets: 0.3 } as const;

/** Drawn up to here by quality; people exist a little farther, so that nobody pops up in the picture. */
const REACH: Record<Quality, number> = { low: 110, medium: 140, high: 170 };
const BEYOND = 12;
const NEAREST_SPAWN = 14;
/** Farthest somebody stands from the middle of his way. */
const ASIDE = 3;
/** Half the width of the box that stops a car before somebody who cannot get away. */
const FIRM = BODY - 0.02;
/** The view jumped (start, teleport): everybody is placed anew at once. */
const CUT = 60;
const LEAP = 4.4;
/** Metres up to which somebody minds a car: 5 s at 60 km/h. */
const SEES = 90;
/** Milliseconds per picture for planning new ways. */
const PLAN_MS = 1.2;
const POOL = 70;
/** Seconds somebody may be wedged in on rails or a road before he steps out of the way, and how long he then lets the traffic go. */
const JAM = 3;
/** Seconds without getting anywhere after which he squeezes past the others, and what counts as somewhere, metres. */
const KNOT = 6;
const ELSEWHERE = 4;
/** Share of the people that may stand about at places given by others. */
const STANDING = 0.6;
const LETS = 5;
/** Turns a driver on foot tries when something is in his way, radians. */
const ROUND = [0.5, 1, 1.4, 1.8, 2.3, -0.5, -1, -1.4, -1.8, -2.3];
/** Metres a driver walks over the road to a pavement before he looks for a nearer one. */
const FAR_PAVEMENT = 20;
/** A driver who has not reached the pavement yet: he keeps his goal, whatever makes him jump. */
const onTheRoad = (w: Walker): boolean => w.driver !== null && w.driver.phase !== 'calm';

const lies = (w: Walker): boolean => w.mode === 'down' || w.mode === 'rise';

/** Stands still for so many seconds, with this clip. */
function pause(w: Walker, seconds: number, clip: string, o: { fade?: number; at?: number }): void {
  w.mode = 'pause';
  w.timer = seconds;
  w.figure.gait = 'idle';
  w.figure.play(clip, o);
}

/** Where he goes back to. */
function goal(w: Walker, x: number, z: number): void {
  w.hx = x;
  w.hz = z;
}

function put(w: Walker, x: number, z: number): void {
  w.x = x;
  w.z = z;
}

/** The way of somebody who has none: a bit of ground before his feet. */
function hereOnly(x: number, y: number, z: number, heading: number, length: number, crossing: 0 | 1): Way {
  const f = Float32Array;
  return { n: 2, x: f.of(x, x - Math.sin(heading) * length), z: f.of(z, z - Math.cos(heading) * length), y: f.of(y, y), s: f.of(0, length), right: f.of(0, 0), left: f.of(0, 0), crossing: Uint8Array.of(crossing, crossing), length };
}

type Plan = Generator<undefined, Way | null, undefined>;

/** Plans on for so many milliseconds; undefined = not done yet, null = no way of use. */
function planOn(plan: Plan, ms: number): Way | null | undefined {
  const until = performance.now() + ms;
  do {
    const step = plan.next();
    if (step.done) return step.value && step.value.length > 25 ? step.value : null;
  } while (performance.now() < until);
  return undefined;
}

export class Walkers {
  readonly list: Walker[] = [];
  /** Hour of the day (0 to 24) for the mix; the picture shows an afternoon. */
  hour = 15.5;
  /** Factor of the weather on everybody's walk. */
  private hurry = 1;
  /** Counted for tests. */
  readonly counts = { spawned: 0, gone: 0, jumps: 0, falls: 0, trapped: 0, cuts: 0, struck: 0, splashed: 0, soaked: 0 };
  /** Tests: called with every coming and going. */
  onChange: ((what: 'come' | 'gone', x: number, y: number, z: number, cut: boolean) => void) | null = null;

  private boxes: readonly MovingBox[] = [];
  private threats: MovingBox[] = [];
  private others: readonly { x: number; z: number }[] = [];
  /** Everybody who is no walker: `ctx.standing()` and `others`. */
  private strangers: { x: number; z: number }[] = [];
  private lights: ((x: number, z: number, dx: number, dz: number) => boolean | null) | null = null;
  /** Those that matter to the one whose turn it is: near, and not on the road under his bridge. */
  private close: MovingBox[] = [];
  private zones: Zones;
  private posts = new Map<string, Post[]>();
  private ways: Way[] = [];
  private work: Plan | null = null;
  private spare = new Map<string, Figure[]>();
  private spareCount = 0;
  private nextId = 1;
  private eye: Eye = { x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: -1, half: 1 };
  private seen = false;
  /** Seconds since the start. */
  private clock = 0;
  private passing: Passing = { ahead: 0, side: 0, along: 0 };
  private probe: OnWay = { i: 0, x: 0, z: 0, y: 0, dx: 0, dz: -1, right: 0, left: 0, crossing: false };
  private face = { x: 0, y: 0, z: 0 };

  constructor(private ctx: WalkersContext) {
    this.zones = new Zones(ctx.tiles);
  }

  /** The hour of the day, and how much faster than usual people walk in this weather (`Weather.people`). */
  setDay(hour: number, hurry: number): void {
    this.hour = hour;
    this.hurry = hurry;
  }

  /** Cars, buses and trams that move (or stand) in the streets. The list is kept and read every step. */
  setBoxes(boxes: readonly MovingBox[]): void {
    this.boxes = boxes;
  }

  /**
   * People stand about at these places while the player is near: idle, looking round, talking. They count in the
   * budget of the walkers, step aside for cars and come back. The same id again replaces the places.
   */
  stand(id: string, spots: readonly { x: number; z: number; heading: number }[]): void {
    this.standDown(id);
    this.posts.set(id, spots.map(({ x, z, heading }) => ({ x, z, heading, who: null, over: false, next: 0, company: spots.some((q) => (q.x !== x || q.z !== z) && Math.hypot(q.x - x, q.z - z) < 1.6) })));
  }

  /** Whoever is at such a place is gone at once, and no way leads there any more: the river has come. On a bridge he stays. */
  clear(test: (x: number, z: number) => boolean): void {
    for (let i = this.list.length - 1; i >= 0; i--) if (test(this.list[i]!.x, this.list[i]!.z) && !this.onDeck(this.list[i]!)) this.leave(i, true);
    const { world } = this.ctx;
    this.ways = this.ways.filter((q) => !q.x.some((x, i) => test(x, q.z[i]!) && q.y[i]! - (world.standAt(x, q.z[i]!) ?? q.y[i]!) < 0.5));
  }

  /** Nobody stands there any more; who is in the picture goes later. */
  standDown(id: string): void {
    for (const p of this.posts.get(id) ?? []) p.over = true;
    this.posts.delete(id);
  }

  /** Water from a wheel flies there: whoever it reaches is splashed when it arrives. */
  splash(b: Burst): void {
    for (const w of this.list) {
      if (w.coming || lies(w) || w.driver || Math.abs(w.x - b.x) > 9 || Math.abs(w.z - b.z) > 9) continue;
      const hit = soaks(b, w.x, w.z, w.y);
      if (hit) w.coming = { ...hit, ox: b.ox, oz: b.oz };
    }
  }

  /** It is there: a hop back, dark clothes, and a long look after the car. */
  private getWet(w: Walker, c: { much: number; ox: number; oz: number }): void {
    if (c.much > SPLASHED.wets) {
      if (!w.figure.isWet) this.counts.soaked++;
      w.figure.soak(true);
      w.dries = SPLASHED.dries;
    }
    if (w.scolds || w.mode === 'back') return;
    this.counts.splashed++;
    w.fear = this.close.find((b) => b.mine) ?? w.fear;
    if (c.much > SPLASHED.wets) this.ctx.splashed?.(w.x, w.z);
    if (w.mode === 'jump' || w.mode === 'startled') {
      // he was leaping from the car already: he says it when he stands again
      w.scolds = true;
      if (w.mode === 'startled') this.stare(w);
      return;
    }
    goal(w, w.x, w.z);
    w.pair = 0;
    w.v = 0;
    w.scolds = true;
    if (this.clearWay(w, c.ox, c.oz, SPLASHED.hop)) {
      w.mode = 'jump';
      [w.jx, w.jz, w.jleft] = [c.ox, c.oz, SPLASHED.hop];
      w.heading = Math.atan2(c.ox, c.oz); // backwards, his face to the road
    } else this.stare(w);
  }

  private stare(w: Walker): void {
    w.mode = 'startled';
    w.timer = SPLASHED.stares[0] + Math.random() * SPLASHED.stares[1];
    w.figure.gait = 'idle';
    w.figure.play('talk', { fade: 0.2, at: 2 + Math.random() * 20 }); // with both hands
  }

  /** Up to `most` of those who stand there, for somebody who moves and removes them from now on (they get into a bus); their places stay empty. */
  handOver(id: string, most: number): { figure: Figure; x: number; z: number; heading: number }[] {
    const posts = this.posts.get(id) ?? [];
    const go = posts.filter((p) => p.who?.mode === 'pause').slice(0, Math.max(0, most));
    this.posts.set(id, posts.filter((p) => !go.includes(p)));
    return go.map(({ who }) => {
      const w = who!;
      this.list.splice(this.list.indexOf(w), 1);
      this.unsolid(w);
      w.figure.soak(false);
      w.figure.lookAt(null);
      this.counts.gone++;
      return { figure: w.figure, x: w.x, z: w.z, heading: w.heading };
    });
  }

  /** People with rules of their own: riders off their bicycles, officers. Kept and read every step. */
  setOthers(people: readonly { x: number; z: number }[]): void {
    this.others = people;
  }

  /** Lights for people: may he cross the road here, going towards (dx, dz)? null = no lights there. */
  setLights(walk: (x: number, z: number, dx: number, dz: number) => boolean | null): void {
    this.lights = walk;
  }

  /** The walkers within `radius` metres of a point; for cars that must brake for them. */
  near(x: number, z: number, radius: number): WalkerSpot[] {
    const out: WalkerSpot[] = [];
    for (const w of this.list) if (Math.hypot(w.x - x, w.z - z) < radius) {
      // whoever lies there lies behind his feet
      const behind = lies(w) ? 0.55 : 0;
      out.push({ x: w.x + Math.sin(w.heading) * behind, y: w.y, z: w.z + Math.cos(w.heading) * behind, radius: behind ? 1 : BODY, vx: w.vx, vz: w.vz, still: behind || w.on.crossing || w.mode === 'jump' ? 0 : w.idle });
    }
    return out;
  }

  /** Metres up to which walkers are drawn now. */
  get reach(): number {
    return REACH[this.ctx.quality()];
  }

  wanted(): number {
    const p = this.ctx.player();
    return wantedCount(this.ctx.quality(), this.zones.at(p.x, p.z), this.hour);
  }

  update(dt: number): void {
    const player = this.ctx.player();
    const cut = this.look();
    this.strangers.length = 0;
    for (const list of [this.ctx.standing(), this.others]) for (const p of list) this.strangers.push(p);
    if (cut) this.placeAnew(player);
    else this.comeAndGo(player);

    this.clock += dt;
    this.threats.length = 0;
    for (const list of [this.ctx.cars(), this.boxes]) for (const b of list) if (Math.hypot(b.x - player.x, b.z - player.z) < 280) this.threats.push(b);

    for (const w of this.list) this.step(w, dt, player);
  }

  // ---------------------------------------------------------------- coming and going
  /** Reads the camera; true when the view has jumped. */
  private look(): boolean {
    const c = this.ctx.camera;
    const e = this.eye;
    const moved = Math.hypot(c.position.x - e.x, c.position.z - e.z);
    e.x = c.position.x;
    e.y = c.position.y;
    e.z = c.position.z;
    const m = c.quaternion;
    e.dx = -2 * (m.x * m.z + m.w * m.y);
    e.dy = -2 * (m.y * m.z - m.w * m.x);
    e.dz = -(1 - 2 * (m.x * m.x + m.y * m.y));
    e.half = halfView(c);
    const cut = !this.seen || moved > CUT;
    this.seen = true;
    return cut;
  }

  private placeAnew(player: { x: number; z: number }): void {
    this.counts.cuts++;
    for (let i = this.list.length - 1; i >= 0; i--) this.leave(i, true);
    this.ways = this.ways.filter((w) => this.wayNear(w, player.x, player.z));
    this.work = null;
    this.takePosts(player, true);
    const wanted = this.walking();
    const until = performance.now() + 400; // a cut is a black moment or the start: once, not per picture
    for (let tries = 0; this.onTheirWay() < wanted && tries < wanted * 4 && performance.now() < until; tries++) {
      // every way serves several people
      if (this.ways.length < Math.max(6, this.list.length / 2)) this.plan(Infinity, player);
      this.come(player, true);
    }
  }

  private comeAndGo(player: { x: number; z: number }): void {
    const keep = this.reach + BEYOND + 25;
    this.takePosts(player, false);
    const wanted = this.walking();
    let many = this.onTheirWay();
    for (let i = this.list.length - 1; i >= 0; i--) {
      const w = this.list[i]!;
      // a strip has been closed under his feet: gone at once, whoever looks. The event's own people stay, a driver walks off by himself
      if (!w.post && !w.driver && isClosedToWalkers(w)) {
        many--;
        this.leave(i, true);
        continue;
      }
      const far = Math.hypot(w.x - this.eye.x, w.z - this.eye.z) > keep;
      const spareOne = w.post ? w.post.over : (many > wanted && !w.driver) || w.stuck > 12 || (w.knot > 20 && !w.driver);
      if (!(far || spareOne) || inSight(this.eye, w.x, w.y, w.z, this.reach)) continue;
      if (!w.post) many--;
      this.leave(i, false);
    }
    // planning goes on a little in every picture until there are enough ways
    if (this.ways.length < POOL / 3 || many < wanted) this.plan(PLAN_MS, player);
    if (many < wanted) this.come(player, false);
    if (this.ways.length > POOL) this.ways = this.ways.filter((w) => this.wayNear(w, player.x, player.z)).slice(-POOL);
  }

  private onTheirWay(): number {
    let n = 0;
    for (const w of this.list) if (!w.post) n++;
    return n;
  }

  /** How many may walk about beside those who stand at their posts. */
  private walking(): number {
    const wanted = this.wanted();
    return this.posts.size ? wanted - Math.min(Math.floor(wanted * STANDING), this.list.length - this.onTheirWay()) : wanted;
  }

  private takePosts(player: { x: number; z: number }, cut: boolean): void {
    if (!this.posts.size) return;
    let room = Math.floor(this.wanted() * STANDING) - (this.list.length - this.onTheirWay());
    const reach = this.reach + BEYOND;
    for (const posts of this.posts.values()) {
      for (const p of posts) {
        if (room <= 0) return;
        if (p.who || Math.hypot(p.x - this.eye.x, p.z - this.eye.z) > reach || Math.hypot(p.x - player.x, p.z - player.z) < 1.5) continue;
        const y = this.ctx.world.standAt(p.x, p.z);
        if (y === null || (!cut && inSight(this.eye, p.x, y, p.z, this.reach)) || this.occupied(p.x, p.z, 0.45)) continue;
        const who = pickPerson('street', this.hour, Math.random);
        const w = this.add(hereOnly(p.x, y, p.z, p.heading, 0.1, 0), 0, 0, who.look, who.pace, cut);
        if (!w) continue;
        w.post = p;
        p.who = w;
        w.v = 0;
        goal(w, p.x, p.z);
        pause(w, Infinity, 'idle', { at: Math.random() * 4 });
        p.next = Math.random() * 6;
        room--;
        if (!cut) return; // one in a picture
      }
    }
  }

  /** Shifts his weight, looks round, talks with who stands beside him. */
  private standAbout(w: Walker, p: Post, dt: number): void {
    if ((p.next -= dt) > 0) return;
    p.next = 5 + Math.random() * 9;
    const f = w.figure;
    const k = Math.random();
    if (p.company && k < 0.4) f.play('talk', { fade: 0.4 });
    else if (k < 0.65) f.play('idle_look', { fade: 0.4, then: () => f.play('idle', { fade: 0.4 }) });
    else f.play(f.playing.clip === 'idle' ? 'idle_shift' : 'idle', { fade: 0.6 });
  }

  private wayNear(w: Way, x: number, z: number): boolean {
    const m = w.n >> 1;
    return [0, m, w.n - 1].some((i) => Math.hypot(w.x[i]! - x, w.z[i]! - z) < this.reach + BEYOND);
  }

  private plan(ms: number, player: { x: number; z: number }): void {
    if (!this.work) {
      const a = Math.random() * 2 * Math.PI;
      const r = 15 + Math.random() * (this.reach - 20);
      const from = this.ctx.world.nearestRoad(player.x + Math.cos(a) * r, player.z + Math.sin(a) * r, { for: 'foot', maxDistance: 40 });
      if (!from) return;
      const b = Math.random() * 2 * Math.PI;
      const q = 70 + Math.random() * 150;
      this.work = planWay(this.ctx.world, from, { x: from.x + Math.cos(b) * q, z: from.z + Math.sin(b) * q }, Math.random() < 0.5 ? 1 : -1);
    }
    const way = planOn(this.work, ms);
    if (way !== undefined) this.work = null;
    if (way) this.ways.push(way, reversed(way));
  }

  /** One more person (or a pair), on a way where the player does not see it. */
  private come(player: { x: number; z: number }, cut: boolean): void {
    if (!this.ways.length) return;
    const way = this.ways[Math.floor(Math.random() * this.ways.length)]!;
    const s = 1 + Math.random() * Math.max(0, way.length - 8);
    const on = pointOnWay(way, s, 0, { ...this.probe });
    const fromEye = Math.hypot(on.x - this.eye.x, on.z - this.eye.z);
    if (Math.hypot(on.x - player.x, on.z - player.z) < NEAREST_SPAWN * (cut ? 0.6 : 1) || fromEye > this.reach + BEYOND + 15) return;
    if (!cut && inSight(this.eye, on.x, on.y, on.z, this.reach + ASIDE)) return; // he may stand beside the middle of the way
    if (on.crossing || this.occupied(on.x, on.z, 1.6)) return;
    const zone = this.zones.at(on.x, on.z);
    const who = pickPerson(zone, this.hour, Math.random);
    const lane = Math.max(-on.left, Math.min(on.right, (Math.random() - 0.3) * 0.8));
    // the way may be older than a closure, and on a deck it never asked
    const shut = (d: number): boolean => isClosedToWalkers({ x: on.x - on.dz * d, z: on.z + on.dx * d });
    if (shut(lane)) return;
    const first = this.add(way, s, lane, who.look, who.pace, cut);
    // some go in pairs, pupils often
    if (first && Math.random() < (who.group === 'pupil' ? 0.6 : 0.15) && on.right + on.left > 0.75 && this.onTheirWay() < this.walking()) {
      const mate = pickPerson(zone, this.hour, Math.random);
      if (mate.group !== who.group) return;
      const beside = lane - 0.72 > -on.left ? lane - 0.72 : lane + 0.72;
      if (beside > on.right || shut(beside)) return;
      const second = this.add(way, s, beside, mate.look, who.pace, cut);
      if (second) {
        second.pair = first.id;
        first.pair = second.id;
      }
    }
  }

  /** Could somebody stand there, clear of walls, people and these vehicles, and no car about to come? */
  room(x: number, z: number, y: number, boxes: readonly MovingBox[]): boolean {
    const { world } = this.ctx;
    const g = world.standAt(x, z);
    if (g === null || Math.abs(g - y) > 0.4 || world.forbidden(x, z, g) || !world.free(x, z, g)) return false;
    for (const b of boxes) if ((b.y === undefined || Math.abs(b.y - y) < 2.5) && (outOfBox(b, x, z, BODY + 0.1) || dangerFrom(b, x, z))) return false;
    for (const w of this.list) if (Math.hypot(w.x - x, w.z - z) < (lies(w) ? 1.6 : 0.65)) return false;
    return !this.strangers.some((p) => Math.hypot(p.x - x, p.z - z) < 0.65);
  }

  /** Somebody gets out of a car there (ask `room` first): stands a moment, then runs off, or phones on the pavement, or (`walks`) goes on foot. */
  getOut(at: { x: number; y: number; z: number; heading: number }, o: { look?: string; walks?: boolean } = {}): void {
    const { x, y, z, heading } = at;
    const here = hereOnly(x, y, z, heading, 1, 1);
    let who = pickPerson('street', this.hour, Math.random);
    while (who.group === 'pupil') who = pickPerson('street', this.hour, Math.random);
    const w = (o.look && this.add(here, 0, 0, o.look, 1, true)) || this.add(here, 0, 0, who.look, who.pace, true);
    if (!w) return;
    w.driver = { phase: 'out', runs: !o.walks && Math.random() < 0.5, walks: !!o.walks, pace: w.pace, left: 40, plan: null, tries: 0, side: Math.random() < 0.5 ? 1 : -1 };
    goal(w, x, z);
    w.v = 0;
    pause(w, 1.1 + Math.random() * 0.6, 'talk', { fade: 0.2 });
  }

  /** Finds the driver a way that begins on a pavement, a little in every picture, while he still swears. */
  private driverPlans(w: Walker, d: Driver, dt: number): void {
    if (d.phase === 'calm') {
      if ((d.left -= dt) > 0) return;
      w.pace = d.pace;
      w.driver = null;
      return;
    }
    if (d.phase !== 'out') return;
    const { world } = this.ctx;
    if (!d.plan) {
      const from = world.nearestRoad(w.x, w.z, { for: 'foot', maxDistance: 40 });
      if (!from) return;
      const a = Math.random() * 2 * Math.PI;
      const r = 70 + Math.random() * 80;
      d.plan = planWay(world, from, { x: from.x + Math.cos(a) * r, z: from.z + Math.sin(a) * r }, d.tries % 2 ? -1 : 1);
      d.tries++;
    }
    const planned = planOn(d.plan, PLAN_MS);
    if (planned !== undefined) d.plan = null;
    const way = planned || (d.tries > 6 && this.ways.find((q) => Math.hypot(q.x[0]! - w.x, q.z[0]! - w.z) < 40));
    if (!way) return;
    let i = 0;
    while (i < way.n - 2 && way.crossing[i]) i++;
    // a pavement at the far end of a wide crossing: another way, unless there is none
    if (Math.hypot(way.x[i]! - w.x, way.z[i]! - w.z) > FAR_PAVEMENT && d.tries < 12) return;
    w.way = way;
    w.s = way.s[i]!;
    w.on.i = i;
    pointOnWay(way, w.s, i, w.on);
    w.lane = 0;
    goal(w, w.on.x, w.on.z);
    d.phase = 'going';
    if (d.runs) w.pace = w.figure.natural.run;
  }

  /** He is on the pavement. */
  private driverIsOff(w: Walker, d: Driver): void {
    d.phase = 'calm';
    d.left = 14;
    if (d.runs || d.walks) return;
    w.v = 0;
    pause(w, 12, 'talk', { fade: 0.3 });
  }

  private occupied(x: number, z: number, room: number): boolean {
    for (const w of this.list) if (Math.hypot(w.x - x, w.z - z) < room) return true;
    for (const p of this.strangers) if (Math.hypot(p.x - x, p.z - z) < room) return true;
    for (const b of this.threats) if (outOfBox(b, x, z, room)) return true;
    return false;
  }

  private add(way: Way, s: number, lane: number, look: string, paceShare: number, cut: boolean): Walker | null {
    const variant = Math.floor(Math.random() * VARIANT_COUNT);
    const key = `${look}/${variant}`;
    let figure = this.spare.get(key)?.pop() ?? null;
    if (figure) this.spareCount--;
    else figure = this.ctx.figures.make(look, { variant, size: 0.96 + Math.random() * 0.08 });
    if (!figure) return null;
    const on = pointOnWay(way, s, 0, { ...this.probe });
    const x = on.x - on.dz * lane;
    const z = on.z + on.dx * lane;
    const pace = figure.natural.walk * paceShare;
    const w: Walker = {
      id: this.nextId++, figure, key, way, s, on, lane, d: lane, pace, v: pace, x, z, y: on.y, heading: Math.atan2(-on.dx, -on.dz), vx: 0, vz: 0,
      mode: 'walk', timer: 0, jx: 0, jz: 0, jleft: 0, hx: 0, hz: 0, fear: null, stuck: 0, idle: 0, knot: 0, ax: x, az: z, kerb: false, jam: 0, yields: false, post: null, solid: false, looked: 0, rest: 10 + Math.random() * 60, pair: 0, driver: null, told: 0, coming: null, scolds: false, dries: 0,
    };
    w.y = this.floor(w);
    figure.reach = this.reach;
    figure.root.position.set(x, w.y, z);
    figure.root.rotation.set(0, w.heading, 0);
    figure.lookAt(null);
    figure.move(pace);
    this.ctx.scene.add(figure.root);
    this.list.push(w);
    this.counts.spawned++;
    this.onChange?.('come', x, w.y, z, cut);
    return w;
  }

  private leave(i: number, cut: boolean): void {
    const w = this.list[i]!;
    this.list.splice(i, 1);
    if (w.post) w.post.who = null;
    this.unsolid(w);
    w.figure.soak(false);
    w.figure.root.removeFromParent();
    this.counts.gone++;
    this.onChange?.('gone', w.x, w.y, w.z, cut);
    if (this.spareCount < 60) {
      const same = this.spare.get(w.key);
      if (same) same.push(w.figure);
      else this.spare.set(w.key, [w.figure]);
      this.spareCount++;
    } else this.ctx.figures.remove(w.figure);
  }

  // ---------------------------------------------------------------- one person, one step
  private step(w: Walker, dt: number, player: Player): void {
    const ox = w.x;
    const oz = w.z;
    this.close.length = 0;
    for (const b of this.threats) if (Math.abs(b.x - w.x) < SEES && Math.abs(b.z - w.z) < SEES && (b.y === undefined || Math.abs(b.y - w.y) < 2.5)) this.close.push(b);
    if (w.driver) this.driverPlans(w, w.driver, dt);
    const hit = lies(w) ? undefined : this.close.find((b) => b.mine && runsInto(b, w.x, w.z, dt, w.solid ? FIRM + 0.1 : BODY));
    if (hit) this.knock(w, hit);
    if (w.coming && (w.coming.after -= dt) <= 0) {
      const c = w.coming;
      w.coming = null;
      if (!lies(w)) this.getWet(w, c);
    }
    if (w.dries > 0 && (w.dries -= dt) <= 0) {
      // clothes do not turn dry before one's eyes
      if (Math.hypot(w.x - this.eye.x, w.z - this.eye.z) < SPLASHED.unseen && inSight(this.eye, w.x, w.y, w.z, this.reach)) w.dries = 2;
      else w.figure.soak(false);
    }
    const danger = lies(w) ? null : this.danger(w);
    if (danger) this.escape(w, danger);
    else if (!lies(w)) {
      if (this.pinned(w)) this.standFirm(w);
      else this.unsolid(w);
    }

    switch (w.mode) {
      case 'walk':
        this.walk(w, dt, player);
        break;
      case 'pause':
        w.timer -= dt;
        w.v = 0;
        if (w.post) this.standAbout(w, w.post, dt);
        if (w.timer < 0 && !w.figure.isTurning && w.driver?.phase !== 'out') w.mode = w.driver?.phase === 'going' ? 'back' : 'walk';
        break;
      case 'jump':
        this.jump(w, dt);
        break;
      case 'startled':
        w.timer -= dt;
        if (w.scolds && w.fear) w.heading = Math.atan2(w.x - w.fear.x, w.z - w.fear.z);
        if (w.timer < 0) {
          w.scolds = false;
          w.mode = 'back';
          w.stuck = 0;
        }
        break;
      case 'down':
      case 'rise':
        this.shield(w); // the clips lead on
        break;
      case 'back':
        this.goBack(w, dt);
        break;
    }
    this.keepApart(w, dt, player);

    w.vx = (w.x - ox) / dt;
    w.vz = (w.z - oz) / dt;
    w.idle += dt;
    w.knot += dt;
    if (Math.hypot(w.x - w.ax, w.z - w.az) > ELSEWHERE) {
      w.ax = w.x;
      w.az = w.z;
      w.idle = w.knot = 0;
    }
    this.unwedge(w, dt);
    const y = this.floor(w);
    w.y += (y - w.y) * Math.min(1, dt * 14);
    if (w.y < y - 0.12) w.y = y - 0.12; // up a step in a jump: never into the ground
    if (Math.abs(y - w.y) > 0.4) w.y = y;

    const f = w.figure;
    f.root.position.set(w.x, w.y, w.z);
    if (!lies(w)) {
      if (!f.isTurning) {
        const k = 1 - Math.exp(-dt * (w.mode === 'jump' ? 22 : 7));
        f.root.rotation.y += wrapAngle(w.heading - f.root.rotation.y) * k;
        if (w.mode !== 'pause' && !(w.scolds && w.mode === 'startled')) f.move(Math.hypot(w.vx, w.vz));
      }
      this.lookAbout(w, dt, player);
    }
    f.reach = this.reach;
    f.update(dt);
  }

  /** Between a bus that waits for him and somebody behind him, turning round does not help: out of the way of both. */
  private unwedge(w: Walker, dt: number): void {
    // a vehicle waits for people who get nowhere on a pavement as well
    const knot = this.squeezes(w);
    const waits = knot ? w.mode === 'pause' || w.mode === 'startled' || w.mode === 'walk' || (w.mode === 'back' && w.stuck > 2) : w.mode === 'pause' || ((w.mode === 'walk' || w.mode === 'back') && w.stuck > 0);
    // in a knot he steps to and fro, and yet gets nowhere
    if (!waits || w.driver || (!knot && Math.hypot(w.vx, w.vz) > 0.1)) {
      w.jam = Math.max(0, w.jam - dt);
      return;
    }
    // only where a vehicle wants to go
    if ((!knot && !w.on.crossing && !this.ctx.world.onTrack(w.x, w.z)) || !this.close.some((b) => before(b, w.x, w.z))) return void (w.jam = 0);
    if ((w.jam += dt) < JAM) return;
    w.jam = JAM - 1; // no room anywhere: he looks again in a second
    for (let m = 0.6; m <= 6; m += 0.6) {
      for (let i = 0; i < 16; i++) {
        const [dx, dz] = [Math.sin((i * Math.PI) / 8), Math.cos((i * Math.PI) / 8)];
        const [x, z] = [w.x + dx * m, w.z + dz * m];
        if (this.ctx.world.onTrack(x, z) || this.close.some((b) => before(b, x, z, knot ? 2 : 0.7))) continue;
        // out of a knot he goes well aside, for the vehicle may turn there; but not out onto the road
        if (knot && !w.on.crossing && onCarriageway(this.ctx.world, x, z)) continue;
        w.fear = null;
        if (!this.clearWay(w, dx, dz, m) || this.blockedBy(w, w.x + dx * 0.1, w.z + dz * 0.1) || this.list.some((o) => o !== w && Math.hypot(o.x - x, o.z - z) < 2 * BODY)) continue;
        goal(w, x, z);
        w.mode = 'back';
        w.yields = true;
        w.stuck = w.jam = 0;
        return;
      }
    }
  }

  private floor(w: Walker): number {
    const { world } = this.ctx;
    const ground = world.standAt(w.x, w.z) ?? w.on.y;
    // on a bridge the way knows the height of the deck
    return this.onDeck(w) ? w.on.y : ground + this.ctx.roadLiftAt(w.x, w.z);
  }

  /** Drivers out of their cars have a pace of their own. */
  private hurryOf(w: Walker): number {
    return w.driver ? 1 : this.hurry;
  }

  private walk(w: Walker, dt: number, player: Player): void {
    const on = pointOnWay(w.way, w.s, w.on.i, w.on);
    // right of the way is (−dz, dx)
    const rx = -on.dz;
    const rz = on.dx;
    let shift = 0;
    let tight = false;
    const consider = (x: number, z: number, vx: number, vz: number): void => {
      const dx = x - w.x;
      const dz = z - w.z;
      if (dx * dx + dz * dz > 64) return;
      const p = this.passing;
      p.ahead = dx * on.dx + dz * on.dz;
      p.side = dx * rx + dz * rz;
      p.along = vx * on.dx + vz * on.dz;
      const a = stepAside(p, w.v);
      if (Math.abs(a) > Math.abs(shift)) shift = a;
      if (a !== 0 && p.ahead > 0 && p.ahead < 1.1 && Math.abs(p.side) < 2 * BODY) tight = true;
    };
    const squeezes = this.squeezes(w);
    for (const o of this.list) if (o !== w && o.id !== w.pair && !(squeezes && !o.kerb)) consider(o.x, o.z, o.vx, o.vz);
    for (const p of this.strangers) consider(p.x, p.z, 0, 0);
    if (player.onFoot && Math.abs(player.y - w.y) < 2) consider(player.x, player.z, 0, 0);

    const right = Math.max(0, on.right - 0.05);
    const left = Math.max(0, on.left - 0.05);
    const fit = (d: number): number => Math.max(-left, Math.min(right, d));
    let want = shift ? fit(w.d + shift) : fit(w.lane);
    // no room on that side: try the other
    if (shift && Math.abs(want - w.d) < Math.abs(shift) * 0.5) {
      const other = fit(w.d - Math.sign(shift) * (4 * BODY + 0.2 - Math.abs(shift)));
      if (Math.abs(other - w.d) > Math.abs(want - w.d)) want = other;
    }
    const hurry = this.hurryOf(w);
    let pace = w.pace * hurry;
    const past = this.pastCars(w, want, left, right);
    if (past === null) pace = 0;
    else want = past;
    if (tight) pace *= 0.35;
    let red = false;
    w.kerb = false;
    if (!on.crossing) {
      const wait = this.mustWait(w);
      if (wait) pace = 0;
      w.kerb = wait !== null;
      red = wait === 'red';
    }

    w.v += (pace - w.v) * Math.min(1, dt * 5);
    if (w.v < 0.05 && pace === 0) w.v = 0;
    let side = Math.max(-0.8, Math.min(0.8, (want - w.d) * 3)) * dt;
    w.d += side;
    w.s += w.v * dt;
    pointOnWay(w.way, w.s, on.i, on);
    let [nx, nz, mx, mz, far, k] = [0, 0, 0, 0, 0, 1];
    const aim = (): void => {
      nx = on.x - on.dz * w.d;
      nz = on.z + on.dx * w.d;
      // at a sharp corner or the start of a new way the line is some steps away: he walks there
      mx = nx - w.x;
      mz = nz - w.z;
      far = Math.hypot(mx, mz);
      // no faster in the rain than in the dry: more would be a run
      const most = (Math.max(w.v / hurry, 0.4) + 0.5) * dt;
      k = far > most ? most / far : 1;
    };
    aim();
    let blocked = this.blockedBy(w, w.x + mx * k, w.z + mz * k);
    if (blocked && side) {
      // the step aside is what is in the way: straight on
      w.d -= side;
      side = 0;
      aim();
      blocked = this.blockedBy(w, w.x + mx * k, w.z + mz * k);
    }
    if (blocked) {
      w.s -= w.v * dt;
      w.d -= side;
      w.v = 0;
      w.stuck += dt;
    } else {
      if (w.v > 0.2) w.stuck = Math.max(0, w.stuck - dt);
      else w.stuck += dt;
      if (this.open(w, w.x + mx * k, w.z + mz * k) || !this.open(w, w.x, w.z)) {
        w.x += mx * k;
        w.z += mz * k;
        if (far > 0.3) {
          w.s -= w.v * dt;
          w.heading = Math.atan2(-mx, -mz);
        }
      } else {
        // something stands there: back towards the middle of the way, which is free
        w.s -= w.v * dt;
        w.v = 0;
        w.d -= Math.sign(w.d) * Math.min(Math.abs(w.d), 0.8 * dt);
        w.lane = w.d;
        w.stuck += dt;
        const bx = w.x + (on.x - on.dz * w.d - nx) * k;
        const bz = w.z + (on.z + on.dx * w.d - nz) * k;
        if (this.open(w, bx, bz)) put(w, bx, bz);
      }
      if (far <= 0.3 && far > 1e-4 && w.v > 0.15) w.heading = Math.atan2(-(on.dx * w.v - on.dz * (side / dt) * 0.6), -(on.dz * w.v + on.dx * (side / dt) * 0.6));
    }
    if (red) w.stuck = w.knot = 0; // he waits for green, however long it takes
    // on the rails nobody waits: a tram that stands before him is waiting for him
    const onRails = w.stuck > 1.5 && this.ctx.world.onTrack(w.x, w.z);
    if (w.s >= w.way.length - 0.4 || onRails || (w.stuck > 3 + (w.id % 5) && !on.crossing)) return this.nextWay(w);
    w.rest -= dt;
    if (w.rest < 0 && !on.crossing && on.right + on.left > 0.8 && !w.pair && !this.ctx.world.onTrack(w.x, w.z)) {
      w.rest = 40 + Math.random() * 80;
      pause(w, 4.4, 'idle_look', { fade: 0.35 });
    }
  }

  /** At the end of the way (or when nothing goes on): a way that begins here, else back. */
  private nextWay(w: Walker): void {
    w.stuck = 0;
    let best: Way | null = null;
    if (w.s >= w.way.length - 0.4) {
      for (const c of this.ways) {
        if (c === w.way || Math.hypot(c.x[0]! - w.x, c.z[0]! - w.z) > 1.4) continue;
        best = c;
        break;
      }
    }
    const to = best ?? reversed(w.way);
    w.s = best ? 0 : w.way.length - Math.min(w.s, w.way.length);
    w.way = to;
    w.on.i = best ? 0 : to.n - 2;
    pointOnWay(to, w.s, w.on.i, w.on);
    w.lane = -w.lane;
    w.d = (w.x - w.on.x) * -w.on.dz + (w.z - w.on.z) * w.on.dx;
    w.heading = Math.atan2(-w.on.dx, -w.on.dz);
    w.v = 0;
    w.pair = 0;
    pause(w, 0.4, 'idle', { fade: 0.3 });
    w.figure.turnTo(w.heading);
  }

  /** Free of walls, posts and hedges there? On a bridge only the way knows, but a strip closed for an event counts there too. */
  private open(w: Walker, x: number, z: number): boolean {
    const { world } = this.ctx;
    const y = world.standAt(x, z);
    if (y === null) return false;
    if (this.onDeck(w)) return !isClosedToWalkers({ x, z });
    return Math.abs(y - w.y) < 0.6 && world.free(x, z, y) && !world.forbidden(x, z, y);
  }

  /** On a bridge: the way itself runs well above the ground. */
  private onDeck(w: Walker): boolean {
    return w.on.y - (this.ctx.world.standAt(w.on.x, w.on.z) ?? w.on.y) > 0.5;
  }

  /** Stuck in a knot of people who all wait for each other: he goes through them, only not into those who stand at the kerb. */
  private squeezes(w: Walker): boolean {
    return w.knot > KNOT && !w.post && !w.driver;
  }

  /** Would he bump into somebody by going there? Moving apart is always allowed. */
  private blockedBy(w: Walker, x: number, z: number): boolean {
    // two groups that meet on the rails wedge each other in: there they squeeze past, shoulder to shoulder
    const least = (w.stuck > 0.7 && this.ctx.world.onTrack(w.x, w.z) ? 1.4 : 1.7) * BODY;
    const bumps = (ox: number, oz: number): boolean => {
      const now = Math.hypot(ox - w.x, oz - w.z);
      const then = Math.hypot(ox - x, oz - z);
      return then < least && then < now;
    };
    const squeezes = this.squeezes(w);
    for (const o of this.list) if (o !== w && !(squeezes && !o.kerb) && Math.abs(o.x - x) < 1 && Math.abs(o.z - z) < 1 && bumps(o.x, o.z)) return true;
    for (const p of this.strangers) if (Math.abs(p.x - x) < 1 && Math.abs(p.z - z) < 1 && bumps(p.x, p.z)) return true;
    const p = this.ctx.player();
    if (p.onFoot && Math.abs(p.y - w.y) < 2 && bumps(p.x, p.z)) return true;
    for (const b of this.close) if (outOfBox(b, x, z)) return true;
    return false;
  }

  /** Deeper into any car by going there? */
  private intoCar(w: Walker, x: number, z: number): boolean {
    for (const b of this.close) {
      const there = outOfBox(b, x, z);
      const here = there && outOfBox(b, w.x, w.z);
      if (there && (!here || Math.hypot(there.x - x, there.z - z) > Math.hypot(here.x - w.x, here.z - w.z))) return true;
    }
    return false;
  }

  /** A place across the way that leads past standing cars; null = no way through. */
  private pastCars(w: Walker, want: number, left: number, right: number): number | null {
    let any = false;
    for (const b of this.close) if (Math.hypot(b.x - w.x, b.z - w.z) < 8) any = true;
    if (!any) return want;
    const clear = (d: number): boolean => {
      for (let a = 0.4; a <= 5; a += 0.6) {
        const p = pointOnWay(w.way, w.s + a, w.on.i, this.probe);
        const x = p.x - p.dz * d;
        const z = p.z + p.dx * d;
        for (const b of this.close) if (Math.abs(b.speed) < 3 && outOfBox(b, x, z, BODY + 0.08)) return false;
      }
      return true;
    };
    if (clear(want)) return want;
    for (let o = 0.25; o <= left + right; o += 0.25) {
      if (want + o <= right && clear(want + o)) return want + o;
      if (want - o >= -left && clear(want - o)) return want - o;
    }
    return null;
  }

  /** Before a carriageway: red, or a car that would be there at the same time? */
  private mustWait(w: Walker): 'red' | 'car' | null {
    let green: boolean | null = null;
    if (this.lights) {
      const { way } = w;
      // some roads are so narrow that one look ahead would fall behind them
      let i = pointOnWay(way, w.s + 0.5, w.on.i, this.probe).i;
      if (!this.probe.crossing) i = pointOnWay(way, w.s + 1.4, w.on.i, this.probe).i;
      if (this.probe.crossing) {
        // the way often turns at the kerb: the whole crossing counts, from the first point on the road to the last
        if (!way.crossing[i]) i++;
        let k = i;
        while (k + 1 < way.n && way.crossing[k + 1]) k++;
        const [ax, az, bx, bz] = [way.x[Math.max(0, i - 1)]!, way.z[Math.max(0, i - 1)]!, way.x[Math.min(way.n - 1, k + 1)]!, way.z[Math.min(way.n - 1, k + 1)]!];
        const d = Math.hypot(bx - ax, bz - az) || 1;
        green = this.lights((ax + bx) / 2, (az + bz) / 2, (bx - ax) / d, (bz - az) / d);
        if (green === false) return 'red';
      }
    }
    const p = pointOnWay(w.way, w.s + 1, w.on.i, this.probe);
    if (!p.crossing) return null;
    for (const b of this.close) {
      const v = Math.abs(b.speed);
      if (v < CROSS_SAFE) continue;
      const { ahead, side } = inBoxFrame(b, p.x + p.dx * 2, p.z + p.dz * 2);
      // at green the cars are about to stop: only one that is too near for it counts
      const reach = green ? v * 1.5 + 3 : b.bicycle ? v * 3 + 2 : v * 5 + 4;
      if (ahead > -3 && ahead < reach && Math.abs(side) < 7) return 'car';
    }
    return null;
  }

  // ---------------------------------------------------------------- cars
  private danger(w: Walker): Danger | null {
    let worst: Danger | null = null;
    for (const b of this.close) {
      if (Math.abs(b.x - w.x) > 60 || Math.abs(b.z - w.z) > 60) continue;
      const d = dangerFrom(b, w.x, w.z);
      if (d && (!worst || d.seconds < worst.seconds)) {
        worst = d;
        w.fear = b;
      }
    }
    return worst;
  }

  private escape(w: Walker, d: Danger): void {
    if (w.mode === 'jump' && w.jleft > 0.15) return; // already on the way out
    const from = w.mode === 'walk' || w.mode === 'pause';
    const near = this.clearWay(w, d.dx, d.dz, d.metres);
    const s = near ? 1 : -1;
    const metres = near ? d.metres : d.otherMetres;
    if (!near && !this.clearWay(w, -d.dx, -d.dz, metres)) {
      // a wall on one side, another on the other: the car meets a solid person and stops
      if (!w.solid) this.counts.trapped++;
      this.standFirm(w);
      return;
    }
    if (from && !onTheRoad(w)) goal(w, w.x, w.z);
    if (w.mode !== 'jump') this.counts.jumps++;
    w.mode = 'jump';
    w.scolds = false;
    w.pair = 0;
    w.jx = d.dx * s;
    w.jz = d.dz * s;
    w.jleft = metres;
    w.v = LEAP;
    w.heading = Math.atan2(-w.jx, -w.jz);
  }

  /** A car is right beside him and there is no room to step back: then he must stop it. */
  private pinned(w: Walker): boolean {
    for (const b of this.close) if (Math.abs(b.speed) > 0.2 && outOfBox(b, w.x, w.z, BODY + 0.5) && !this.wayOut(w, b, BODY + 0.5)) return true;
    return false;
  }

  /** The nearest free place beside the car, or null. */
  private wayOut(w: Walker, b: MovingBox, room: number): { x: number; z: number } | null {
    const first = outOfBox(b, w.x, w.z, room);
    if (!first || this.open(w, first.x, first.z)) return first;
    const { side, fx, fz } = inBoxFrame(b, w.x, w.z);
    // the shortest way is walled up: to the nearer side, then to the other
    for (const s of side >= 0 ? [1, -1] : [-1, 1]) {
      const by = s * (b.halfWidth + room) - side;
      const x = w.x - fz * by;
      const z = w.z + fx * by;
      if (this.open(w, x, z)) return { x, z };
    }
    return null;
  }

  /** Free ground all the way out? */
  private clearWay(w: Walker, dx: number, dz: number, metres: number): boolean {
    const { world } = this.ctx;
    let y = w.y;
    for (let m = 0.3; m < metres + 0.3; m += 0.3) {
      const x = w.x + dx * Math.min(m, metres);
      const z = w.z + dz * Math.min(m, metres);
      const g = world.standAt(x, z);
      if (g === null || Math.abs(g - y) > 0.45 || world.forbidden(x, z, g) || !world.free(x, z, g)) return false;
      for (const b of this.close) if (b !== w.fear && outOfBox(b, x, z)) return false;
      y = g;
    }
    return true;
  }

  private jump(w: Walker, dt: number): void {
    const m = Math.min(w.jleft, LEAP * dt);
    // the car may have pushed him since he jumped: then something else can be in the way
    if (this.open(w, w.x + w.jx * m, w.z + w.jz * m) && !this.intoCar(w, w.x + w.jx * m, w.z + w.jz * m)) {
      w.x += w.jx * m;
      w.z += w.jz * m;
      w.jleft -= m;
    } else w.jleft = 0;
    const b = w.fear;
    if (w.jleft > 1e-3) return;
    w.v = 0;
    if (w.scolds) return this.stare(w); // nobody falls over from a splash
    // turn round to the car that has just rushed past; now and then somebody loses his footing
    const fast = b ? Math.abs(b.speed) : 0;
    const room = this.clearWay(w, w.jx, w.jz, 1.4);
    if (fast > 7 && room && Math.random() < 0.4) {
      if (b?.mine) this.tell(w);
      return this.fall(w);
    }
    w.mode = 'startled';
    w.timer = 1.4 + Math.random();
    w.heading = Math.atan2(w.jx, w.jz);
  }

  /** The player's car has got him: out of its way with a push, down on the ground, unhurt. Between walls he stays on his feet. */
  private knock(w: Walker, b: MovingBox): void {
    this.tell(w);
    w.fear = b;
    const { side, fx, fz } = inBoxFrame(b, w.x, w.z);
    const first = side >= 0 ? 1 : -1;
    for (const s of [first, -first]) {
      const [dx, dz] = [-fz * s, fx * s];
      const by = Math.max(0, b.halfWidth + BODY + 0.1 - side * s);
      const [x, z] = [w.x + dx * by, w.z + dz * by];
      if (!this.open(w, x, z) || !this.clearWay(w, dx, dz, by + 1.4)) continue;
      this.unsolid(w);
      put(w, x, z);
      w.pair = 0;
      w.jx = dx;
      w.jz = dz;
      w.v = w.jleft = 0;
      return this.fall(w);
    }
  }

  /** One who stands between car and wall is hit in every step: said once. */
  private tell(w: Walker): void {
    if (this.clock < w.told) return;
    w.told = this.clock + 4;
    this.counts.struck++;
    this.ctx.struck?.(w.x, w.z);
  }

  /** Backwards, away from the car's way: sits down hard, lies, gets up again unhurt. */
  private fall(w: Walker): void {
    this.counts.falls++;
    w.scolds = false;
    w.mode = 'down';
    w.heading = Math.atan2(w.jx, w.jz);
    const f = w.figure;
    f.root.rotation.y = w.heading;
    f.gait = 'idle';
    f.lookAt(null);
    this.shield(w);
    f.play('stagger_fall', { fade: 0.12, then: () => {
      w.mode = 'rise';
      f.play('get_up', { fade: 0.1, then: () => {
        // the clip ends a little behind its origin
        const back = 0.33 * f.info.speedScale * f.size;
        const x = w.x + Math.sin(w.heading) * back;
        const z = w.z + Math.cos(w.heading) * back;
        this.unsolid(w); // first, or his own box would be in his way
        if (this.open(w, x, z)) put(w, x, z);
        f.play('idle', { fade: 0 });
        w.mode = 'startled';
        w.timer = 1.5;
      } });
    } });
  }

  /** The car must stop: a box as wide as he is, laid along the nearest car so that it fits beside it. */
  private standFirm(w: Walker): void {
    if (w.solid) return;
    let near: MovingBox | null = null;
    let least = Infinity;
    for (const b of this.close) {
      const { ahead, side } = inBoxFrame(b, w.x, w.z);
      const gap = Math.max(Math.abs(ahead) - b.halfLength, Math.abs(side) - b.halfWidth);
      if (gap < least) {
        least = gap;
        near = b;
      }
    }
    if (!near || least < FIRM) return; // never inside the car: that would throw it into the air
    w.solid = true;
    this.ctx.solid(`walker ${w.id}`, [{ x: w.x, z: w.z, y0: w.y - 0.3, y1: w.y + 1.6, hx: FIRM, hz: FIRM, rotation: near.heading }]);
  }

  /** While he lies there no car gets at him: a box round him that stops it; `behind`: metres from his feet to its middle. */
  private shield(w: Walker): void {
    if (w.solid) return;
    const [halfWidth, halfLength, behind] = [0.4, 1, 0.55];
    const x = w.x + Math.sin(w.heading) * behind;
    const z = w.z + Math.cos(w.heading) * behind;
    // never inside the car: that would throw it into the air
    const round = halfWidth * Math.SQRT2 + 0.05;
    for (const o of [halfWidth - halfLength, 0, halfLength - halfWidth]) {
      for (const b of this.close) if (outOfBox(b, x + Math.sin(w.heading) * o, z + Math.cos(w.heading) * o, round)) return;
    }
    w.solid = true;
    this.ctx.solid(`walker ${w.id}`, [{ x, z, y0: w.y - 0.3, y1: w.y + 1.6, hx: halfWidth, hz: halfLength, rotation: w.heading }]);
  }

  private unsolid(w: Walker): void {
    if (!w.solid) return;
    w.solid = false;
    this.ctx.solid(`walker ${w.id}`, []);
  }

  /** From where he jumped to, on foot to where he left his way. */
  private onWay(w: Walker): void {
    pointOnWay(w.way, w.s, w.on.i, w.on);
    w.d = (w.x - w.on.x) * -w.on.dz + (w.z - w.on.z) * w.on.dx;
    w.mode = 'walk';
    w.stuck = 0;
    this.unsolid(w);
    if (w.post) {
      w.yields = false;
      w.v = 0;
      w.heading = w.post.heading;
      pause(w, Infinity, 'idle', { fade: 0.4 });
    } else if (w.yields) {
      w.yields = false;
      w.mode = 'pause';
      w.timer = this.squeezes(w) ? 3 * LETS : LETS;
    }
    if (w.driver?.phase === 'out') w.mode = 'pause';
    else if (w.driver?.phase === 'going') this.driverIsOff(w, w.driver);
  }

  private goBack(w: Walker, dt: number): void {
    const dx = w.hx - w.x;
    const dz = w.hz - w.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.12) return this.onWay(w);
    const v = Math.min(w.pace * this.hurryOf(w), d / dt);
    let x = w.x + (dx / d) * v * dt;
    let z = w.z + (dz / d) * v * dt;
    w.heading = Math.atan2(-dx, -dz);
    const shut = (): boolean => this.blockedBy(w, x, z) || (this.open(w, w.x, w.z) && !this.open(w, x, z));
    let closed = shut();
    if (closed && w.driver) {
      // round his car and the others, always the same way unless that is shut
      const straight = w.heading;
      for (const turn of ROUND) {
        const h = straight + turn * w.driver.side;
        x = w.x - Math.sin(h) * v * dt;
        z = w.z - Math.cos(h) * v * dt;
        if (shut()) continue;
        if (turn < 0) w.driver.side = -w.driver.side as 1 | -1;
        w.heading = h;
        closed = false;
        break;
      }
    }
    if (closed) {
      w.v = 0;
      w.stuck += dt; // the car stands there: he waits; out of sight he is taken away
      if (w.stuck > 1.5 && !onTheRoad(w) && this.ctx.world.onTrack(w.x, w.z)) this.onWay(w); // but not on the rails
      return;
    }
    w.v = v;
    put(w, x, z);
  }

  /** Whatever happened: nobody stands in a car or in the player. */
  private keepApart(w: Walker, dt: number, player: Player): void {
    for (const b of this.close) {
      if (!outOfBox(b, w.x, w.z)) continue;
      const out = this.wayOut(w, b, BODY);
      if (!out) continue;
      if (w.mode === 'walk' || w.mode === 'pause') {
        if (!onTheRoad(w)) goal(w, w.x, w.z);
        w.mode = 'startled';
        w.timer = 1;
      }
      put(w, out.x, out.z);
    }
    if (!player.onFoot || Math.abs(player.y - w.y) > 2 || lies(w)) return;
    const dx = w.x - player.x;
    const dz = w.z - player.z;
    const d = Math.hypot(dx, dz);
    if (d > 0.62 || d < 1e-3) return;
    const m = Math.min(0.62 - d, dt * 3.5);
    const x = w.x + (dx / d) * m;
    const z = w.z + (dz / d) * m;
    const y = this.ctx.world.standAt(x, z);
    if (y === null || Math.abs(y - w.y) > 0.4 || this.ctx.world.forbidden(x, z, y) || !this.ctx.world.free(x, z, y)) return;
    put(w, x, z);
    if (w.mode === 'walk') w.d = (x - w.on.x) * -w.on.dz + (z - w.on.z) * w.on.dx;
  }

  /** A short look at the player who comes close, and at a car that frightened him. */
  private lookAbout(w: Walker, dt: number, player: Player): void {
    const f = w.figure;
    if ((w.mode === 'startled' || w.mode === 'back') && w.fear) {
      this.face.x = w.fear.x;
      this.face.y = w.y + 1.2;
      this.face.z = w.fear.z;
      f.lookAt(this.face);
      return;
    }
    const near = player.onFoot && Math.abs(player.y - w.y) < 3 && Math.hypot(player.x - w.x, player.z - w.z) < 4;
    // positive: seconds left of the look; negative: seconds until he looks again
    if (w.looked > 0) {
      w.looked -= dt;
      if (w.looked <= 0) w.looked = -9;
    } else if (w.looked < 0) w.looked = Math.min(0, w.looked + dt);
    else if (near) w.looked = 1.8 + Math.random() * 1.4;
    f.lookAt(w.looked > 0 && near ? player : null, FACE);
  }
}

/** Slower than this (m/s) a car lets people cross. */
const CROSS_SAFE = 1.5;
/** In the way a vehicle would take next? */
const before = (b: MovingBox, x: number, z: number, room = 0.7): boolean => {
  const { ahead, side } = inBoxFrame(b, x, z);
  return Math.abs(side) < b.halfWidth + room && ahead > -b.halfLength && ahead < b.halfLength + 12;
};
