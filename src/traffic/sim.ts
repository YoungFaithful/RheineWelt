// Moving traffic: vehicles that drive along the lanes, keep their distance, wait at junctions and
// for people. No three.js and no physics in here, so tests run it for minutes in a moment.
import type { GroundAt } from '../core/types';
import { gapBetween } from './bodies';
import { streetColour } from '../vehicles/palette';
import { FREE, HARD, accelerate, mustWait, slowFor, type Ahead, type AtJunction } from './drive';
import { CORNER, Path, type PathPoint, type Clear, type Crossing, type Edge, type Lanes } from './lanes';

export interface Kind {
  id: string;
  /** Share among the traffic. */
  share: number;
  length: number;
  width: number;
  height: number;
  /** Metres from the middle of the model to the axles: front (forward) and rear. */
  front: number;
  rear: number;
  /** Middle of the body, metres behind the middle of the model. */
  back: number;
  /** Acceleration, m/s². */
  pull: number;
  colours: readonly string[] | null;
  /** Runs on rails (src/traffic/rails/): it cannot swerve, and cars let it pass first. */
  rail?: 'tram' | 'sbahn';
  /** A bicycle: ways, coming and going are src/cyclists' business; it swerves, rings and stops at red. */
  bicycle?: true;
  /** A lorry: put on main roads, and it keeps to them where it can. */
  heavy?: true;
  /** Somebody sits on it in the open: he is off it when it is knocked over. */
  rider?: true;
}

/** Traffic lights: src/signals/ (switch `signals`) for everybody, else src/cyclists/signals.ts, which only bicycles ask. */
export interface Lights {
  /** What a light shows to somebody who comes along (ux, uz) to this node, or null where there is none. `group` = one crossroads. */
  at(node: number, ux: number, uz: number, time: number): { light: 'green' | 'yellow' | 'red'; group: number } | null;
  /** Metres before this node where cars and buses stop; null = nothing to stop for. Without it they know no lights. */
  lineBefore?(node: number, ux: number, uz: number): number | null;
}

/** A traffic light beside a track: where the front stops, and what it shows now (src/traffic/rails/lights.ts). */
export interface TrackLight {
  s: number;
  light(): 'green' | 'yellow' | 'red';
}

/** Where a road crosses the track of a tram: metres along the track. */
export interface Mouth {
  from: number;
  to: number;
}

/** Something solid on the road, as a box: another vehicle, the player's car. */
export interface Body {
  x: number;
  z: number;
  heading: number;
  halfLength: number;
  halfWidth: number;
  speed: number;
  /** Height of the road under it, where known: what passes on a bridge above or below is not in the way. */
  y?: number;
  /** A patrol car: it turns and stops where nobody expects it, so one backs away when it stands in front of one for long. */
  police?: boolean;
}

/** Where a bus has to go over the middle of the road: nobody can meet it there. From, to: metres along its path. */
export interface Narrow {
  from: number;
  to: number;
  /** Its line there, every few metres, with the direction. */
  line: readonly { x: number; z: number; ux: number; uz: number }[];
}

/** One solid piece of a vehicle: a car is one, a tram several. */
export interface Box extends Body {
  y: number;
  height: number;
  /** False where the ground is not loaded: nobody can touch it there. */
  solid: boolean;
  /** The drawn model, for its outline (outline.ts), and metres from its pivot back to the middle of the box. */
  model?: string;
  back?: number;
  /** The model is drawn the other way round. */
  turned?: boolean;
}

/** Somebody on foot. `vx`, `vz`: where to, m/s. */
export interface Person {
  x: number;
  z: number;
  /** Height of the feet: whoever is on a bridge above, or in the underpass below, does not count. */
  y?: number;
  radius: number;
  /** A rider off his bicycle: the vehicle that is his own. */
  rider?: number;
  vx?: number;
  vz?: number;
  /** Seconds he has been on the same spot: stepping to and fro there does not count as going. */
  still?: number;
}

export interface Surroundings {
  /** Around here traffic is kept up. */
  x: number;
  z: number;
  /** Vehicles wanted. */
  budget: number;
  people: readonly Person[];
  bodies: readonly Body[];
  /** Can the player see this place? Nothing appears or vanishes there. */
  sees(x: number, z: number): boolean;
}

/** Drives a fixed line with stops, not the roads as they come. */
export interface Service {
  line: string;
  /** Destination, for the display. */
  to?: string;
  /** Metres along the path where the front bumper stands, seconds of stay, and of a bus how far to the right it pulls in to the kerb. */
  stops: { s: number; stay: number; kerb?: number }[];
}

const NEAR = 45; // nothing appears or vanishes nearer than this, seen or not
const RING = 230;
const GONE = 300;
/** Free road before and behind a new vehicle, metres. */
const ROOM = 16;
/** Metres of way planned ahead. */
const PLAN = 90;
/** Seconds between two looks at the road ahead. */
const LOOK = 0.1;
/** Room at each side of the vehicle that must be free. */
const SIDE = 0.3;
/** Past people beside the lane nobody goes faster than this, m/s. */
const NEAR_PEOPLE = 6;
/** Seconds a vehicle stands after it was hit. */
const SHOCK = 4;
/** Seconds one waits for somebody who only stands at the crossing. */
const COURTESY = 8;
/** Seconds after which somebody beside the lane counts as standing there. */
const STANDS = 10;
/** Room a rail vehicle needs at each side: beside it another may stand on the next track. */
const RAIL_SIDE = 0.15;
/** Metres of height between two that pass over and under each other. */
const STOREY = 3.5;
/** Seconds before a rail vehicle comes across that cars wait for it. */
const RAIL_FIRST = 5;
/** Metres more for who has the tram coming towards him in his own lane. */
const FURTHER = 20;
/** Seconds after which one of two who block each other backs up, how far, metres, and how fast, m/s. */
const FACE_TO_FACE = 8;
/** Before that: seconds after which two who stand nose to nose creep past each other if there is any room, for how long, and how fast, m/s. */
const CREEPS = 5;
const CREEPING = 8;
const CREEP = 1.5;
/** Where lorries drive, and one in how many vehicles there is one. */
const MAIN = /^(trunk|primary|secondary|tertiary)/;
const HEAVY = 0.09;
/** One in how many vehicles is a moped or a motorbike. */
const ON_TWO = 0.05;
/** An ambulance on a call: cars so far ahead of it make way, by so much, at this pace (m/s), moving over so fast. */
const HEARS = 70;
const OVER = 1.3;
const LETTING = 5;
const OVER_AT = 0.7;
/** The same for a bicycle, which is only pushed back when no car can move. */
const PUSHES = 14;
/** The same for a bus before a tram, which cannot. */
const FOR_TRAM = 5;
const BACK_UP = 6;
const BACKWARDS = 1.3;
/** Seconds in which nobody backs up a second time: nobody shuffles to and fro. */
const BACK_AGAIN = 20;
/** And no third time in so many: then it waits. */
const BACK_THIRD = 120;
/** Metres before a narrow place at which a bus takes it, and seconds it waits for others in there at most. */
const TAKES = 25;
const PATIENCE = 40;
/** Middle of the bus to the middle of the oncoming tram's track: with less they touch. */
const TRAM_ROOM = 2.85;
/** Seconds behind something that stands in the lane until a car goes round it, and for the next in the queue. */
const GO_ROUND = 10;
const NEXT_ROUND = 1.5;
/** Metres sideways per metre driven, out and back; how fast it goes there, m/s; and the longest thing it goes round, metres. */
const OUT = 1;
const IN_AGAIN = 0.4;
const ROUND_SPEED = 5;
const LONGEST = 45;
/** Metres round a junction in which nobody else moves while a car overtakes across it. */
const QUIET = 30;
/** Half the width a rail vehicle and a car need to pass, metres. */
const RAIL_ROOM = 2.6;
/** Metres one stops before that place. */
const SHORT_OF_TRAM = 2.5;
/** A tram that is this many seconds behind a bus, or less, goes first where only one has room. */
const TRAM_NEAR = 4;
/** How hard one brakes for that, m/s2. */
const FIRM = 3.5;
/** The same for a bicycle, which needs less room: beside it, to people, and its pace past them. */
const BICYCLE = { side: 0.15, people: 0.15, careful: 0.35, pace: 4 };
/** Brakes one uses for a light that has just turned yellow, m/s². */
const AT_YELLOW = 3.2;
/** A tram's: it brakes more gently. */
const TRAM_AT_YELLOW = 1.8;
/** Seconds a cyclist stands behind somebody who does not move before it leaves its strip to get by. */
const SQUEEZES = 6;
/** … and seconds in which it has to be over the line, or it stops after all: yellow is not much longer. */
const TRAM_OVER = 2.7;
/** Metres ahead at which a cyclist rings, and seconds between two times. */
const RING_AT = 14;
const RING_PAUSE = 5;
/** A tram by hand: fastest, m/s, and how hard it brakes and slows down by itself, m/s². */
const HAND = { top: 21, brake: 1.3, emergency: 2.8, rolls: 0.05 };
/** Metres of height between somebody and a vehicle from which on they are on different levels. */
const LEVEL = 2.5;
/** Seconds without a way on after which one leaves when nobody looks; before that he turns round if there is room. */
const LOST = 6;
/** Seconds without moving, and nobody and no light to wait for, after which one takes another way; and until it tries again. */
const STUCK = 60;
const AGAIN = 20;
/** Turning round: how far the bend swings out ahead, metres, and its points. */
const SWING = 4;
const TURN_STEPS = 12;
/** Seconds until the brakes grip fully: the next look, and the pedal. */
const REACTS = 0.3;

type Spot = { x: number; z: number; y: number | null };
const spot = (): Spot => ({ x: 0, z: 0, y: null });

/** A point `side` metres to the right of the line. */
function besideAt(path: Path, s: number, side: number, out: Spot): void {
  path.at(s, out);
  if (!side) return;
  const back = s + 0.3 > path.length;
  const q = spot();
  path.at(back ? s - 0.3 : s + 0.3, q);
  const [dx, dz] = back ? [out.x - q.x, out.z - q.z] : [q.x - out.x, q.z - out.z];
  const len = Math.hypot(dx, dz) || 1;
  out.x -= (dz / len) * side;
  out.z += (dx / len) * side;
}

/** What is in the way along the line. */
interface Seen {
  ahead: Ahead;
  reason: string;
  behind: Vehicle | null;
  /** The box in the way. */
  body: Body | null;
  limit: number;
}
let lastId = 0;

export class Vehicle {
  readonly id = ++lastId;
  v = 0;
  a = 0;
  /** Middle of the model on the ground. */
  x = 0;
  z = 0;
  y = 0;
  heading = 0;
  pitch = 0;
  /** Angle of the front wheels, positive = left. */
  steer = 0;
  /** Metres rolled, for the wheels. */
  rolled = 0;
  braking = false;
  /** Seconds of shock left after a hit. */
  shock = 0;
  /** What holds it up right now: '' | 'ahead' | 'person' | 'junction' | 'signal' | 'crossing' | 'rail' | 'narrow' | 'zip' | 'back' | 'lets' | 'stop' | 'end' | 'shock'. */
  reason = '';
  waited = 0;
  /** Knocked off its way: the physics move it (src/crash/); `hidden` = drawn there as well. */
  loose = false;
  /** Loose, and on its side or roof. */
  tipped = false;
  hidden = false;
  /** Indicators: −1 left, 1 right, 0 off. */
  turning = 0;
  /** The vehicle it waits behind, if it is one. */
  behind: Vehicle | null = null;
  /** The one it lets go first at a junction. */
  waitsFor: Vehicle | null = null;
  /** The patrol car right in front of it, if there is one. */
  police: Body | null = null;
  /** Seconds left at a stop. */
  staying = 0;
  ahead: Ahead = { ...FREE };
  limit = Infinity;
  /** Metres to where it has to stop. */
  hold = Infinity;
  courtesy = 0;
  look = 0;
  hint = 0;
  /** Of a tram: the lights along its track. */
  trackLights: readonly TrackLight[] = [];
  /** Metres to where it lets a tram of another track go first (src/traffic/rails/shared.ts). */
  gate: ((v: Vehicle, reach: number, others: readonly Vehicle[], now: number) => number) | null = null;
  /** … and the light it is stopping for. */
  stopsAt: TrackLight | null = null;
  /** Of a tram the player drives (src/traffic/rails/cab.ts): his hand on the lever, 1 = full power, −1 = full brake, below that the emergency brake; `shut` = no power. */
  hand: { lever: number; shut: boolean } | null = null;
  /** Of a tram: the roads across its track, and the one it was let into, though it was not free behind it. */
  mouths: readonly Mouth[] = [];
  entered: Mouth | null = null;
  /** Of a rail vehicle: where its front will be in the next seconds, with the direction. */
  sweep: { x: number; z: number; ux: number; uz: number; far: boolean }[] = [];
  /** Of a bus: metres along its way where its line ends; from there on it only drives out of sight. */
  lineEnd = Infinity;
  /** Of a tram: metres on its track where it goes no further, because the street behind is closed; null = nowhere. */
  cut: number | null = null;
  /** When it last looked for another way because it was stuck. */
  rerouted = -Infinity;
  /** Of a bus: narrow places ahead, and the one it is in or has taken for itself. */
  narrow: readonly Narrow[] = [];
  taken: Narrow | null = null;
  /** Metres it still backs up to let somebody by, seconds it then waits for him at most, who he is, and when it last began to. */
  backs = 0;
  /** Until when it creeps past somebody who stands nose to nose with it. */
  creeps = 0;
  lets = 0;
  gives: Vehicle | null = null;
  backed = -Infinity;
  /** The time before that. */
  backedBefore = -Infinity;
  /** Where it was then, metres along the path. */
  from = 0;
  /** Fastest this one ever goes, m/s. */
  cruise = Infinity;
  /** Metres to the right of the line now, and wanted: a bicycle that passes somebody, a car that goes round what stands in its lane. */
  side = 0;
  wish = 0;
  /** A car that goes round something: metres along its way where that ends. And: the one before it did, so it need not wait long itself. */
  round: number | null = null;
  shown = false;
  /** Driven by src/traffic/motorway: here it is only one more thing on the road. */
  readonly guided: boolean = false;
  /** Never comes loose in a crash: a lorry of the motorway, or half of a train. */
  readonly rigid: boolean = false;
  /** Bicycles: the rider is off it, it lies on the road (src/cyclists/fall.ts). */
  fallen = false;
  /** Bicycles: how often it has rung, and seconds until it may again. */
  rung = 0;
  quiet = 0;
  /** Bicycles: the crossroads whose light let it through, and where on the path that was. */
  through: { group: number; s: number } | null = null;
  private rx = 0;
  private rz = 0;

  constructor(
    readonly kind: Kind,
    public path: Path,
    /** Metres along the path, of the front axle. */
    public s: number,
    readonly colour: string | null,
    readonly service: Service | null = null,
  ) {
    const p = spot();
    path.at(Math.max(path.points[0]!.s, s - this.base), p);
    this.rx = p.x;
    this.rz = p.z;
  }

  get base(): number {
    return this.kind.front + this.kind.rear;
  }

  /** Metres from the front axle to the bumper. */
  get nose(): number {
    return this.kind.length / 2 - this.kind.back - this.kind.front;
  }

  /** Metres from the front axle to the back end. */
  get tail(): number {
    return this.kind.length - this.nose;
  }

  /** Puts the body where its axles are: the front one on the line, the rear one pulled along. */
  place(ds: number, groundAt: GroundAt): void {
    const p = spot();
    besideAt(this.path, this.s, this.side, p);
    if (ds < 0) {
      // backwards the rear axle leads, along the same line
      const r = spot();
      besideAt(this.path, Math.max(this.path.points[0]!.s, this.s - this.base), this.side, r);
      const off = Math.hypot(r.x - this.rx, r.z - this.rz);
      const k = off > 0 ? Math.min(1, (-2 * ds) / off) : 0;
      this.rx += (r.x - this.rx) * k;
      this.rz += (r.z - this.rz) * k;
    }
    const len = Math.hypot(p.x - this.rx, p.z - this.rz) || 1;
    const [dx, dz] = [(p.x - this.rx) / len, (p.z - this.rz) / len];
    this.rx = p.x - dx * this.base;
    this.rz = p.z - dz * this.base;
    this.x = p.x - dx * this.kind.front;
    this.z = p.z - dz * this.kind.front;
    this.heading = Math.atan2(-dx, -dz);
    const q = spot();
    if (ds > 0.001) {
      besideAt(this.path, this.s + 0.6, this.side, q);
      const way = Math.atan2(-(q.x - p.x), -(q.z - p.z)) - this.heading;
      const wish = Math.max(-0.6, Math.min(0.6, Math.atan2(Math.sin(way), Math.cos(way))));
      this.steer += (wish - this.steer) * Math.min(1, ds * 1.2);
    }
    const last = Math.max(this.path.points[0]!.s, this.s - this.base);
    this.path.at(last, q);
    const front = p.y ?? this.path.onGround(this.s, groundAt(p.x, p.z)) ?? this.y;
    const rear = q.y ?? this.path.onGround(last, groundAt(this.rx, this.rz)) ?? front;
    this.y = rear + ((front - rear) * this.kind.rear) / this.base;
    this.pitch = Math.atan2(front - rear, this.base);
    this.rolled += ds;
  }

  /** Everything `place` changes, to undo one step. */
  protected keep(): number[] {
    return [this.x, this.z, this.y, this.heading, this.pitch, this.steer, this.rolled, this.rx, this.rz, this.s, this.side];
  }

  protected restore(k: readonly number[], _groundAt: GroundAt): void {
    [this.x, this.z, this.y, this.heading, this.pitch, this.steer, this.rolled, this.rx, this.rz, this.s, this.side] = k as [number, number, number, number, number, number, number, number, number, number, number];
  }

  /** Rolls on by `ds` metres, but never into anybody: false = it stayed where it was. `side` = where it was across the line. */
  roll(ds: number, side: number, groundAt: GroundAt, people: readonly Person[]): boolean {
    const room = this.kind.length + 4; // a tram counts from its front body
    const near = people.filter((q) => Math.abs(q.x - this.x) < room && Math.abs(q.z - this.z) < room && q.rider !== this.id);
    if (!near.length) {
      this.s += ds;
      this.place(ds, groundAt);
      return true;
    }
    const was = this.keep();
    was[10] = side;
    const before = this.boxes();
    this.s += ds;
    this.place(ds, groundAt);
    const now = this.boxes();
    // every piece counts, also the tail in a bend; away from somebody it may always go
    const into = near.some((q) => {
      return now.some((b, i) => {
        if (!sameLevel(q, b)) return false;
        const d = boxDistance(b, q.x, q.z);
        return d < q.radius && (d === 0 || d < boxDistance(before[i]!, q.x, q.z) - 1e-4);
      });
    });
    if (into) this.restore(was, groundAt);
    return !into;
  }

  /** The same backwards, and not into another vehicle either, wherever the tail swings. */
  reverse(ds: number, side: number, groundAt: GroundAt, people: readonly Person[], others: readonly Body[]): boolean {
    const was = this.keep();
    was[10] = side;
    const before = this.body();
    if (!this.roll(-ds, side, groundAt, people)) return false;
    const now = this.body();
    const room = this.kind.length / 2 + 10;
    const into = others.some((b) => {
      if (Math.abs(b.x - now.x) > room || Math.abs(b.z - now.z) > room || !sameLevel(b, this)) return false;
      const d = gapBetween(now, b);
      return d < 0.05 && d < gapBetween(before, b);
    });
    if (into) this.restore(was, groundAt);
    return !into;
  }

  body(): Body {
    const { back, length, width } = this.kind;
    return { x: this.x + Math.sin(this.heading) * back, z: this.z + Math.cos(this.heading) * back, heading: this.heading, halfLength: length / 2, halfWidth: width / 2, speed: this.v };
  }

  boxes(): Box[] {
    return [{ ...this.body(), y: this.y, height: this.kind.height, solid: true, model: this.kind.id, back: this.kind.back }];
  }
}

/** Metres from a point to a box; 0 inside. */
export function boxDistance(b: Body, x: number, z: number): number {
  const [s, c] = [Math.sin(b.heading), Math.cos(b.heading)];
  const [dx, dz] = [x - b.x, z - b.z];
  return Math.hypot(Math.max(0, Math.abs(dx * s + dz * c) - b.halfLength), Math.max(0, Math.abs(dx * c - dz * s) - b.halfWidth));
}

const sameLevel = (q: { y?: number }, v: { y: number }): boolean => q.y === undefined || Math.abs(q.y - v.y) < LEVEL;

/** Metres along the path, between these two, where it first goes against a narrow place; null = nowhere. */
function meets(path: Path, from: number, to: number, n: Narrow): number | null {
  const [p, q] = [spot(), spot()];
  for (let s = Math.max(path.points[0]!.s, from); s <= Math.min(to, path.length - 1); s += 2) {
    path.at(s, p);
    path.at(s + 1, q);
    const len = Math.hypot(q.x - p.x, q.z - p.z) || 1;
    if (n.line.some((k) => Math.hypot(k.x - p.x, k.z - p.z) < 4 && (k.ux * (q.x - p.x) + k.uz * (q.z - p.z)) / len < -0.7)) return s;
  }
  return null;
}

/** Where a tram or a bus that comes along `track` would touch the bus on `path` in its narrow place, as metres along the track; null = nowhere. */
const reached = new WeakMap<Narrow, Map<Path, [number, number] | null>>();
function touches(path: Path, n: Narrow, track: Path): [number, number] | null {
  let known = reached.get(n);
  if (!known) reached.set(n, (known = new Map()));
  const had = known.get(track);
  if (had !== undefined) return had;
  const line: { x: number; z: number; ux: number; uz: number }[] = [];
  const [p, q] = [spot(), spot()];
  for (let s = n.from; s <= Math.min(n.to, path.length - 1); s += 2) {
    path.at(s, p);
    path.at(s + 1, q);
    const len = Math.hypot(q.x - p.x, q.z - p.z) || 1;
    line.push({ x: p.x, z: p.z, ux: (q.x - p.x) / len, uz: (q.z - p.z) / len });
  }
  let out: [number, number] | null = null;
  const long = n.to - n.from + 10;
  for (let s = track.points[0]!.s; s <= track.length - 1; s += 1) {
    track.at(s, p);
    const away = line.length ? Math.hypot(p.x - line[0]!.x, p.z - line[0]!.z) - long : Infinity;
    if (away > 2) {
      s += away - 1; // nowhere near before that
      continue;
    }
    if (!line.some((k) => Math.abs(k.x - p.x) < 5 && Math.abs(k.z - p.z) < 5 && Math.abs((p.x - k.x) * k.uz - (p.z - k.z) * k.ux) < TRAM_ROOM && Math.abs((p.x - k.x) * k.ux + (p.z - k.z) * k.uz) < 1.5)) continue;
    track.at(s + 1, q);
    if (!line.some((k) => Math.hypot(k.x - p.x, k.z - p.z) < 5 && k.ux * (q.x - p.x) + k.uz * (q.z - p.z) < -0.7)) continue;
    out = [out?.[0] ?? s, s];
  }
  known.set(track, out);
  return out;
}

/** How near somebody comes to a point within `t` seconds, metres. */
function passes(q: Person, t: number, x: number, z: number): number {
  const [mx, mz] = [(q.vx ?? 0) * t, (q.vz ?? 0) * t];
  const [dx, dz] = [x - q.x, z - q.z];
  const long = mx * mx + mz * mz;
  const k = long > 1e-6 ? Math.max(0, Math.min(1, (dx * mx + dz * mz) / long)) : 0;
  return Math.hypot(dx - mx * k, dz - mz * k);
}

const P = spot();
const Q = spot();

/** Metres to each side of the line of a race course that stay free: the lane it runs in. */
const COURSE = 4.5;

/** Is this spot within `metres` of a line of points? */
function beside(line: readonly { x: number; z: number }[], x: number, z: number, metres: number): boolean {
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1]!, line[i]!];
    const [dx, dz] = [b.x - a.x, b.z - a.z];
    const k = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
    if (Math.hypot(x - a.x - dx * k, z - a.z - dz * k) < metres) return true;
  }
  return false;
}

export class TrafficSim {
  readonly vehicles: Vehicle[] = [];
  /** For tests and the debug hook. */
  /** `stopped`: held at the last moment before somebody, brakes or not. */
  readonly count = { made: 0, gone: 0, hits: 0, stopped: 0 };
  /** Traffic lights, and seconds since the start for their phases. */
  lights: Lights | null = null;
  time = 0;
  /** A driver had to stop dead for somebody: he hoots. Trams ring by themselves (rails/sounds.ts). */
  onFright: ((v: Vehicle) => void) | null = null;
  /** Bicycles: is this strip free of posts and walls? Asked before leaving the line. */
  freeForBicycle: Clear = () => true;
  /** Lorries, and how many of the vehicles on main roads are some. */
  heavies: readonly Kind[] = [];
  /** Mopeds and motorbikes, in every street, by their shares. */
  bikes: readonly Kind[] = [];
  /** The same for a car that goes round something or pulls over, with what is parked on the other side. */
  freeForCar: Clear = () => true;
  /** Somebody with a siren behind whom the cars make way. */
  giveWay: (() => { x: number; z: number; heading: number } | null) | null = null;
  /** A race is on: the course from its leader on, as a line of points. Nobody new is put onto it. */
  course: (() => readonly { x: number; z: number }[]) | null = null;
  /** The start of a race: nobody drives in, nobody is put there, until the field has left it. A line of points and metres to each side of it. */
  shut: { points: readonly { x: number; z: number }[]; half: number } | null = null;
  /** Streets closed for a while (closure.ts), at this height; null = none. Whoever's way leads there stops before it. */
  closed: ((x: number, z: number, y: number | null) => boolean) | null = null;
  private wait = 0;
  private bodies: { b: Body; of: Vehicle | null }[] = [];

  constructor(
    readonly lanes: Lanes,
    private kinds: readonly Kind[],
    private groundAt: GroundAt,
    /** Nodes of the road graph where people cross. */
    private crossings: ReadonlySet<number> = new Set(),
    private random: () => number = Math.random,
  ) {}

  /** Fills the streets at once, seen or not: before the first picture. */
  fill(env: Surroundings): void {
    for (let i = 0; i < env.budget * 12 && this.driving() < env.budget; i++) this.add({ ...env, sees: () => false }, 25);
  }

  /** One vehicle somewhere out of sight; false when no place was found. */
  private add(env: Surroundings, near = NEAR): boolean {
    const pool = this.lanes.edges.filter((e) => !e.unsure && Math.hypot((e.ax + e.bx) / 2 - env.x, (e.az + e.bz) / 2 - env.z) < RING + e.len / 2);
    const sum = pool.reduce((n, e) => n + e.len * e.traffic, 0);
    for (let tries = 0; tries < 4 && pool.length; tries++) {
      let pick = this.random() * sum;
      const e = pool.find((k) => (pick -= k.len * k.traffic) <= 0) ?? pool[0]!;
      let kind = this.pick();
      const path = new Path(e, this.random() * e.len * 0.9, this.random() < 0.3, CORNER, this.lanes.junction);
      const p = path.points[0]!;
      const d = Math.hypot(p.x - env.x, p.z - env.z);
      const [x, z] = [p.x + e.ux * 5, p.z + e.uz * 5];
      if (d < near || d > RING || e.exit || env.sees(p.x, p.z) || env.sees(x, z)) continue;
      if (this.onCourse(p.x, p.z) || this.onCourse(x, z)) continue;
      if (this.vehicles.some((v) => v.boxes().some((b) => boxDistance(b, x, z) < ROOM)) || env.bodies.some((b) => boxDistance(b, x, z) < ROOM) || env.people.some((q) => Math.hypot(q.x - x, q.z - z) < 10)) continue;
      this.plan({ path, s: 0, service: null }, env);
      if (!path.last.exit && path.length < PLAN) continue; // the way on is not loaded yet
      if (this.vehicles.some((v) => v.taken && meets(path, 0, 30, v.taken) !== null)) continue;
      // no more of them towards an end of the world that is in view: they would queue there
      if (path.last.exit && env.sees(path.last.bx, path.last.bz)) continue;
      if (kind.colours) this.random(); // the colour was drawn here once; without this draw all traffic would run differently
      const lorry = this.heavies.length && MAIN.test(e.road.class) && e.road.width >= 6 && this.random() < HEAVY ? this.heavies[Math.floor(this.random() * this.heavies.length)]! : null;
      if (lorry) kind = lorry;
      else if (this.bikes.length && this.random() < ON_TWO) kind = this.pick(this.bikes);
      const v = new Vehicle(kind, path, Math.min(kind.front + kind.rear, path.length - 1), kind.colours ? streetColour(`traffic ${lastId + 1}`).hex : null);
      v.v = Math.min(e.speed, this.speedLimit(v)) * 0.8; // it has been driving for a while
      if (this.lights?.lineBefore) {
        // close before a red light it is already braking
        this.atSignal(v, v.s + v.nose, 60);
        v.v = Math.min(v.v, Math.sqrt(4 * Math.max(0, v.hold - 0.5)));
      }
      v.place(0, this.groundAt);
      this.enter(v);
      return true;
    }
    return false;
  }

  /** Is this spot in a lane of the course that is still to be raced? */
  onCourse(x: number, z: number): boolean {
    return beside(this.course?.() ?? [], x, z, COURSE) || this.isShut(x, z) || !!this.closed?.(x, z, null);
  }

  private isShut(x: number, z: number): boolean {
    return !!this.shut && beside(this.shut.points, x, z, this.shut.half);
  }

  /** Metres his nose may still go before a place he must not enter; whoever is in there already drives out of it. */
  private before(v: Vehicle, front: number, reach: number, no: (x: number, z: number, y: number | null) => boolean): number {
    const p = spot();
    v.path.at(front, p);
    if (no(p.x, p.z, p.y)) return Infinity;
    for (let d = 1.5; d < reach; d += 1.5) {
      v.path.at(front + d, p);
      if (no(p.x, p.z, p.y)) return Math.max(0, d - 2.5);
    }
    return Infinity;
  }

  /** Everybody gone at once, for a jump to another place. */
  clear(): void {
    this.count.gone += this.vehicles.length;
    this.vehicles.length = 0;
  }

  enter(v: Vehicle): void {
    this.vehicles.push(v);
    this.count.made++;
  }

  private pick(kinds = this.kinds): Kind {
    let pick = this.random() * kinds.reduce((n, k) => n + k.share, 0);
    return kinds.find((k) => (pick -= k.share) <= 0) ?? kinds[0]!;
  }

  /**
   * Another way than the one it has, at a junction still ahead: the last one possible when only the end of the way has
   * been closed, the first one when it stands for good. false = there is none.
   */
  private otherWay(v: Vehicle, first: boolean): boolean {
    const { path } = v;
    // far enough ahead to brake for a bend there
    const from = v.s + v.nose + 1 + v.v ** 2 / 4;
    const others = (i: number): Edge[] => path.edges[i]!.next.filter((n) => n !== path.edges[i + 1] && !n.unsure && !n.exit && n.next.length > 0);
    let at = -1;
    for (let i = 0; i + 1 < path.edges.length; i++) {
      if (path.leaves(i) < from || !others(i).length) continue;
      at = i;
      if (first) break;
    }
    if (at < 0) return false;
    const ways = others(at);
    path.back(at, v.s + 0.1);
    path.extend(ways[Math.floor(this.random() * ways.length)] ?? ways[0]!);
    return true;
  }

  /** Nothing moves here and nobody is to blame: no light, no stop, no one in front. */
  private isStuck(v: Vehicle): boolean {
    return v.waited > STUCK && !v.service && !v.kind.rail && !v.kind.bicycle && v.staying <= 0 && !v.loose && !['signal', 'person', 'crossing', 'rail', 'stop'].includes(v.reason);
  }

  /** Chooses the way on at the junctions ahead. */
  plan(v: { path: Path; s: number; service: Service | null; kind?: Kind }, env: Surroundings): void {
    if (v.service) return;
    while (v.path.length < v.s + PLAN && !v.path.last.exit) {
      const e = v.path.last;
      // not out of the world where the player would see it
      const sure = e.next.filter((n) => !n.unsure);
      const inside = sure.filter((n) => !n.exit || !env.sees(n.bx, n.bz));
      const open = inside.length ? inside : sure;
      const main = v.kind?.heavy ? open.filter((n) => MAIN.test(n.road.class)) : [];
      const next = main.length ? main : open;
      if (!next.length) {
        // closed behind the next junction since it chose it: another way there, or else on along this one
        if (e.next.length || !(v instanceof Vehicle) || v.kind.bicycle) return;
        if (this.otherWay(v, false)) continue;
        const on = this.lanes.onFrom(e)[0];
        if (!on) {
          if (!this.lanes.isShut(e)) v.path.finish(); // to where it is shut
          return;
        }
        v.path.extend(on);
        if (on.exit) v.path.finish();
        continue;
      }
      const weights = next.map((n) => (n.road.name && n.road.name === e.road.name ? 3 : 1) * (0.25 + n.traffic));
      let pick = this.random() * weights.reduce((a, b) => a + b, 0);
      v.path.extend(next[weights.findIndex((w) => (pick -= w) <= 0)] ?? next[0]!);
      if (v.path.last.exit) v.path.finish();
    }
  }

  /** What the road allows from here on: limits and bends, seen early enough. */
  private speedLimit(v: Vehicle): number {
    const pts = v.path.points;
    let limit = pts[(v.hint = v.path.index(v.s, v.hint))]!.speed;
    const far = v.s + 6 + (v.v * v.v) / 3;
    for (let i = v.hint + 1; i < pts.length && pts[i]!.s < far; i++) limit = Math.min(limit, slowFor(pts[i]!.speed, pts[i]!.s - v.s));
    return Math.min(limit, v.cruise);
  }

  step(dt: number, env: Surroundings): void {
    this.time += dt;
    this.bodies = [...this.vehicles.flatMap((v) => v.boxes().map((b) => ({ b, of: v }))), ...env.bodies.map((b) => ({ b, of: null }))];
    this.vehicles.forEach((v) => {
      if (v.guided) return;
      v.path.forget(v.s - 25);
      this.plan(v, env);
      v.look -= dt;
      if (v.look <= 0 && !v.fallen) {
        v.look = LOOK;
        this.watch(v, env);
      }
      this.move(v, dt, env.people);
    });
    for (const v of this.vehicles) if (v.v < 0.1 && v.waited > 2 && !v.kind.bicycle && !v.guided) this.backUp(v, env.people);
    for (const v of this.vehicles) if (v.v < 0.1 && !v.guided && this.time - v.rerouted > AGAIN && this.isStuck(v)) {
      v.rerouted = this.time;
      if (this.otherWay(v, true)) v.look = 0;
    }
    this.remove(env);
    this.wait -= dt;
    if (this.wait <= 0 && this.driving() < env.budget) {
      this.wait = 0.25;
      this.add(env);
    }
  }

  private driving(): number {
    return this.vehicles.reduce((n, v) => n + (v.service || v.kind.bicycle || v.guided ? 0 : 1), 0);
  }

  /** Looks at the road ahead: others, people, junctions, crossings. Sets `ahead`, `limit` and `hold`. */
  private watch(v: Vehicle, env: Surroundings): void {
    const { path } = v;
    const { rail } = v.kind;
    const reach = 10 + v.v * 1.5 + (v.v * v.v) / 5;
    const front = v.s + v.nose;
    v.limit = this.speedLimit(v);
    v.hold = Infinity;
    const mx = v.x - Math.sin(v.heading) * reach * 0.5;
    const mz = v.z - Math.cos(v.heading) * reach * 0.5;
    // a rival's height is not known: on the railway there is none, but on the road below its bridges
    const close = this.bodies.filter(({ b, of }) => of !== v && sameLevel(b, v) && (rail !== 'sbahn' || b.y !== undefined) && Math.hypot(b.x - mx, b.z - mz) < reach + b.halfLength + 4);
    const people = env.people.filter((p) => Math.hypot(p.x - v.x, p.z - v.z) < reach + 8 && sameLevel(p, v));
    let seen = this.scan(v, v.side, 0, reach, close, people);
    if (v.kind.bicycle) {
      v.quiet -= LOOK;
      if (seen.reason === 'person' && seen.ahead.gap < RING_AT && v.v > 0.8 && v.quiet <= 0) {
        v.rung++;
        v.quiet = RING_PAUSE;
      }
      seen = this.swerve(v, seen, (side, from) => this.scan(v, side, from, reach, close, people));
    }
    if (!rail && !v.kind.bicycle && !v.service) seen = this.goRound(v, seen, reach, env.people);
    v.ahead = seen.ahead;
    v.reason = seen.reason;
    v.behind = seen.behind;
    v.police = seen.body?.police && seen.ahead.gap < 4 ? seen.body : null;
    v.waitsFor = null;
    v.limit = Math.min(v.limit, seen.limit);
    const p = spot();
    // pedestrian crossings with somebody at the kerb
    let waits = false;
    for (const c of path.passed) {
      const d = c.s - front;
      if (d < 1 || d > reach || !this.crossings.has(c.node)) continue;
      path.at(c.s, p);
      if (!env.people.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 6.5)) continue;
      waits = true;
      if (v.courtesy >= COURTESY || d - 3 > v.hold) continue;
      v.hold = Math.max(0, d - 3);
      v.reason ||= 'crossing';
    }
    if (!waits) v.courtesy = 0;
    else if (v.v < 0.3) v.courtesy += LOOK;
    // junctions
    const c = path.crossings.find((k) => k.out > v.s - v.tail);
    if (c && v.kind.bicycle) this.atLight(v, c, front, reach);
    else if (rail) {
      this.atTrackLight(v, front, reach);
      this.atMouth(v, front, reach);
      const d = v.gate?.(v, reach, this.vehicles, this.time) ?? Infinity;
      if (d < v.hold) {
        v.hold = d;
        v.reason ||= 'junction';
      }
    } else if (!v.kind.bicycle && this.lights?.lineBefore) this.atSignal(v, front, reach);
    if (c && front <= c.in + 1.5 && c.in - front < reach && (v.waitsFor = this.taken(v, c) ?? this.noRoom(v, c))) {
      v.hold = Math.min(v.hold, Math.max(0, c.in - front));
      v.reason ||= 'junction';
    }
    // who goes round something is beside it on purpose
    if (!v.kind.bicycle && !rail && v.round === null) this.zip(v, reach);
    if (v.service && !rail) this.letTramBy(v, front, reach);
    if (!v.kind.bicycle && !rail && !v.service && v.round === null && (this.giveWay || v.side)) this.pullOver(v);
    v.turning = c && c.in - front < 30 && Math.abs(c.turn) > 0.5 ? Math.sign(c.turn) : 0;
    if (v.round !== null) v.turning = Math.sign(v.wish - v.side);
    if (rail) {
      this.atNarrow(v, front, reach);
      this.sweep(v, front);
    } else {
      this.letRailsPass(v, front, reach);
      if (!v.kind.bicycle) this.atNarrow(v, front, reach);
    }
    if (this.shut && !rail) {
      const d = this.before(v, front, reach, (x, z) => this.isShut(x, z)); // the start of a race
      if (d < v.hold) {
        v.hold = d;
        v.reason ||= 'signal'; // like a red light: nobody goes round him, nobody turns back
      }
    }
    if (this.closed && !rail) {
      const d = this.before(v, front, reach, this.closed);
      if (d < v.hold) {
        v.hold = d;
        v.reason ||= 'end'; // he turns back like in a dead end
      }
    }
    if (v.cut !== null && v.cut - front < Math.min(reach, v.hold)) {
      v.hold = Math.max(0, v.cut - front);
      v.reason ||= 'end';
    }
    // the end of the world, or of the line, or of what is loaded
    const d = path.length - front - 1.5;
    if ((path.last.exit || v.service || !path.last.next.some((n) => !n.unsure)) && d < Math.min(reach, v.hold)) {
      v.hold = Math.max(0, d);
      v.reason ||= 'end';
    }
    // after every reason is known, or one at the end of his way would never have waited
    if (v.v < 0.3 && v.reason && (v.reason !== 'signal' || v.kind.bicycle)) v.waited += LOOK;
    else if (v.v > 1) v.waited = 0;
  }

  private atTrackLight(v: Vehicle, front: number, reach: number): void {
    const held = v.stopsAt;
    v.stopsAt = null;
    // not only the next one: behind it another may stand so close that it could not stop there any more
    for (const l of v.trackLights) {
      if (l.s <= front - 0.3) continue;
      const d = l.s - front;
      if (d >= reach) return;
      const now = l.light();
      // whoever has begun to brake for it does not go on after all
      if (now === 'green' || (now === 'yellow' && l !== held && d < Math.min((v.v * v.v) / (2 * TRAM_AT_YELLOW), v.v * TRAM_OVER))) continue;
      v.stopsAt = l;
      v.hold = Math.max(0, d);
      v.reason ||= 'signal';
      return;
    }
  }

  /** A tram does not go onto a road across its track while somebody stands so close behind it that it would stop there. */
  private atMouth(v: Vehicle, front: number, reach: number): void {
    const m = v.mouths.find((k) => k.from > front - 0.3);
    if (!m || m.from - front > reach || m === v.entered) return;
    if (v.waited > PATIENCE) return void (v.entered = m);
    const stand = this.vehicles.filter((o) => o !== v && o.v < 1 && Math.hypot(o.x - v.x, o.z - v.z) < reach + 2 * v.kind.length + 20);
    if (!stand.length) return;
    const boxes = stand.flatMap((o) => o.boxes()).filter((b) => sameLevel(b, v));
    const p = spot();
    for (let s = m.to; s < m.to + v.kind.length + 1; s += 1.5) {
      v.path.at(s, p);
      if (!boxes.some((b) => boxDistance(b, p.x, p.z) < v.kind.width / 2 + RAIL_SIDE)) continue;
      v.hold = Math.min(v.hold, Math.max(0, m.from - front));
      v.reason ||= 'junction';
      return;
    }
  }

  private sweep(v: Vehicle, front: number): void {
    v.sweep.length = 0;
    if (v.staying > 2 || v.shock > 0) return;
    const [p, q] = [spot(), spot()];
    const far = Math.min(6 + v.v * RAIL_FIRST, v.hold); // not beyond a red light
    // where it comes towards somebody in his own lane he has to know sooner: it may just have left its stop
    const more = v.kind.rail === 'tram' ? Math.min(far + FURTHER, v.hold) : far;
    for (let d = 0; d <= more; d += 2.5) {
      v.path.at(front + d, p);
      v.path.at(front + d + 1, q);
      const len = Math.hypot(q.x - p.x, q.z - p.z) || 1;
      v.sweep.push({ x: p.x, z: p.z, ux: (q.x - p.x) / len, uz: (q.z - p.z) / len, far: d > far });
    }
  }

  /** Where a track crosses the lane, the tram and the train go first. */
  private letRailsPass(v: Vehicle, front: number, reach: number): void {
    const comes = this.vehicles.filter((o) => o.kind.rail && o.sweep.length && Math.abs(o.y - v.y) < STOREY && Math.hypot(o.x - v.x, o.z - v.z) < reach + 30 + o.v * RAIL_FIRST);
    if (!comes.length) return;
    const [p, q] = [spot(), spot()];
    /** 1 = a track lies across the lane there, 2 = one comes towards it too near to pass, 0 = neither. `more` = metres of room beyond bare touching for that. */
    const crosses = (d: number, more: number): 0 | 1 | 2 => {
      v.path.at(front + d, p);
      v.path.at(front + d + 1, q);
      const len = Math.hypot(q.x - p.x, q.z - p.z) || 1;
      let towards = false;
      for (const o of comes) {
        const near = (o.kind.width + v.kind.width) / 2 + more;
        for (const k of o.sweep) {
          // the same way it follows the tram; towards it only where the lane lies in the track: where a tram swings out of a side street
          const same = (k.ux * (q.x - p.x) + k.uz * (q.z - p.z)) / len;
          if (same >= 0.85 || (k.far && same > -0.85)) continue;
          const away = Math.hypot(k.x - p.x, k.z - p.z);
          if (same > -0.85 ? away < RAIL_ROOM : away < near) {
            if (same > -0.85) return 1;
            towards = true;
          }
        }
      }
      return towards ? 2 : 0;
    };
    // already on the track: away from it. Who only stands close to where a tram comes towards him stays there
    const here = crosses(0, v.v > 0.5 ? RAIL_SIDE + 0.1 : 0);
    if (here) return;
    for (let d = 0; d <= Math.min(reach, v.path.length - front - 1); d += 1) {
      const what = crosses(d, RAIL_SIDE + 0.1);
      if (!what) continue;
      // where the tram goes on in this lane, towards this one, the place begins sooner
      let from = d;
      for (const o of comes) if (o.kind.rail === 'tram') from = Math.min(from, this.swings(o, v, front, from));
      const swings = what === 2 || from < d;
      // the ends of a tram swing out in a bend: a little further back than where the lines meet
      const hold = Math.max(0, from - (swings ? SHORT_OF_TRAM : 1));
      // too late to stop before the bend: through it, the tram is still seconds away
      if (swings && v.v > 3 && hold < (v.v * v.v) / (2 * FIRM)) return;
      if (hold < v.hold) {
        v.hold = hold;
        v.reason ||= 'rail';
      }
      return;
    }
  }

  /** From where on, metres before the front end and at most `d`, the lane lies in the way the tram takes behind the place at `d`. */
  private swings(o: Vehicle, v: Vehicle, front: number, d: number): number {
    const near = (o.kind.width + v.kind.width) / 2 + RAIL_SIDE + 0.1;
    v.path.at(front + d, P);
    const start = o.s + o.nose + Math.max(0, o.sweep.length - 1) * 2.5;
    for (let s = Math.max(o.s, start - 15 - FURTHER); s < Math.min(o.path.length, start + 40) && d > 0; s += 1) {
      o.path.at(s, Q);
      // towards the car, step by step, as long as the track stays in its lane
      while (d > 0) {
        v.path.at(front + d - 1, P);
        if (Math.hypot(P.x - Q.x, P.z - Q.z) >= near) break;
        d -= 1;
      }
    }
    return d;
  }

  /** Two lanes become one and somebody drives beside: whose nose is further back lets the other go first, and holds before that place. */
  private zip(v: Vehicle, reach: number): void {
    const [fx, fz] = [-Math.sin(v.heading), -Math.cos(v.heading)];
    for (const o of this.vehicles) {
      if (o === v || o.kind.bicycle || o.kind.rail || o.loose || Math.abs(o.x - v.x) > 30 || Math.abs(o.z - v.z) > 30 || Math.abs(o.y - v.y) > LEVEL || Math.cos(o.heading - v.heading) < 0.9) continue;
      const along = (o.x - v.x) * fx + (o.z - v.z) * fz;
      const axle = along + o.kind.front - v.kind.front;
      const lead = axle + o.nose - v.nose; // metres its nose is ahead of mine
      if (lead < 0 || (lead === 0 && o.id > v.id) || lead > o.kind.length + 1) continue;
      const near = (o.kind.width + v.kind.width) / 2 + 0.3;
      for (let d = 0; d < reach; d += 1.5) {
        v.path.at(v.s + d, P);
        o.path.at(o.s + d - axle, Q);
        if (Math.hypot(P.x - Q.x, P.z - Q.z) >= near) continue;
        const hold = Math.max(0, d - v.nose - 3);
        if (hold < v.hold) {
          v.hold = hold;
          v.waitsFor = o;
          v.reason ||= 'zip';
        }
        break;
      }
    }
  }

  /** Where the lane of a bus closes in on the track there is room for one: with a tram beside it or close behind, the bus waits before that place. Side by side in there both would stand for good. */
  private letTramBy(v: Vehicle, front: number, reach: number): void {
    const [fx, fz] = [-Math.sin(v.heading), -Math.cos(v.heading)];
    v.path.at(front, P);
    const [nx, nz] = [P.x, P.z];
    for (const o of this.vehicles) {
      if (o.kind.rail !== 'tram' || Math.abs(o.y - v.y) > LEVEL || Math.hypot(o.x - v.x, o.z - v.z) > 90) continue;
      if (-Math.sin(o.heading) * fx - Math.cos(o.heading) * fz < 0.9) continue;
      const nose = o.s + o.nose;
      o.path.at(nose, Q);
      const lead = (Q.x - nx) * fx + (Q.z - nz) * fz; // metres its nose is ahead of mine
      // it is through, or stands behind the bus, or is still far
      if (lead > o.kind.length + 1 || (lead < 0 && (o.v < 0.5 || -lead > o.v * TRAM_NEAR))) continue;
      const touch = (o.kind.width + v.kind.width) / 2 + RAIL_SIDE;
      for (let d = 0; d <= reach; d += 1) {
        v.path.at(front + d, P);
        o.path.at(nose - lead + d, Q);
        const away = Math.hypot(P.x - Q.x, P.z - Q.z);
        if (away > touch + 0.1) continue;
        // in there already, or too fast to stop before it: then the tram stays behind the bus
        if ((d === 0 && away < touch) || (lead < 0 && Math.max(0, d - 1) < (v.v * v.v) / (2 * FIRM))) break;
        if (Math.max(0, d - 1) < v.hold) {
          v.hold = Math.max(0, d - 1);
          v.waitsFor = o;
          v.reason ||= 'zip';
        }
        break;
      }
    }
  }

  /** An oncoming tram or bus is where the bus has to swing out, or is there before the bus is through; or a bus swings out towards it itself. */
  private lineIn(v: Vehicle, n: Narrow, front: number): boolean {
    const seconds = (n.to - front + v.kind.length) / 6;
    return this.vehicles.some((o) => {
      if (o === v || (o.kind.rail !== 'tram' && (o.kind.rail || !o.service)) || Math.hypot(o.x - v.x, o.z - v.z) > 300) return false;
      const mine = o.taken && o.s - o.tail < o.taken.to ? touches(o.path, o.taken, v.path) : null;
      if (mine && mine[1] > front && mine[0] < n.to + v.kind.length) return true;
      const at = touches(v.path, n, o.path);
      if (!at || o.s - o.tail > at[1]) return false;
      const far = at[0] - o.s - o.nose;
      if (!o.kind.rail && !o.taken && (o.reason === 'narrow' || (o.reason === 'junction' && o.waitsFor === v)) && o.v < 0.3) {
        // both wait: whoever stands where the other swings out goes, else the one that was there first
        const his = o.narrow.find((k) => k.to > o.s - o.tail);
        const there = his ? touches(o.path, his, v.path) : null;
        const inside = there !== null && front > there[0] && v.s - v.tail < there[1];
        return far < 0 !== inside ? far < 0 : o.id < v.id;
      }
      return far < 0 || (!(o.reason === 'signal' && o.v < 0.3) && far / 10 + Math.max(0, o.staying) < seconds);
    });
  }

  /** One at a time where a bus needs the middle of the road: whoever is in there comes out first. */
  private atNarrow(v: Vehicle, front: number, reach: number): void {
    const wait = (d: number): void => {
      // not on a junction before it, where the bus may have to come out
      const c = v.path.crossings.find((k) => k.in > front - 1.5 && k.in < front + d && k.out + v.kind.length > front + d);
      if (c) d = c.in - front;
      if (d > v.hold) return;
      v.hold = Math.max(0, d);
      if (!v.reason || v.reason === 'junction') v.reason = 'narrow'; // so that nobody waits for him at the junction
    };
    if (v.kind.rail || v.service) {
      const far = Math.max(reach, v.kind.rail ? 6 + v.v * RAIL_FIRST : 0) + 5; // before its way counts as taken (sweep)
      for (const o of this.vehicles) {
        const at = o !== v && o.taken && o.s - o.tail < o.taken.to && Math.hypot(o.x - v.x, o.z - v.z) < 250 ? touches(o.path, o.taken, v.path) : null;
        if (at && at[0] > front && at[0] - front < far) wait(at[0] - front - 3);
      }
      if (v.kind.rail) return;
    }
    if (v.service) {
      const n = v.narrow.find((k) => k.to > v.s - v.tail);
      if (!n || n.from - front > Math.max(reach, TAKES) + LONGEST) return void (v.taken = null);
      // where an oncoming bus swings out just before that, both places are one: it waits before the first
      let { from } = n;
      for (const o of this.vehicles) {
        if (o === v || !o.service || o.kind.rail || Math.hypot(o.x - v.x, o.z - v.z) > 250) continue;
        const his = o.narrow.find((k) => k.to > o.s - o.tail);
        const at = his ? touches(o.path, his, v.path) : null;
        if (at && at[1] > n.from - 3 && at[0] - 3 < from && at[0] > front) from = at[0] - 3;
      }
      if (from - front > Math.max(reach, TAKES)) return void (v.taken = null);
      const inside = this.vehicles.some((o) => o !== v && !o.kind.bicycle && !o.kind.rail && Math.hypot(o.x - v.x, o.z - v.z) < 250 && (o.reason !== 'narrow' || o.v > 0.3) && meets(o.path, o.s - o.tail, o.s + o.nose + 8, n) !== null);
      if (front > n.from + 1 || v.taken?.from === n.from || (from - front < TAKES && (!inside || v.waited > PATIENCE) && !this.lineIn(v, n, front))) v.taken = n;
      else wait(from - front);
      return;
    }
    const buses = this.vehicles.filter((o) => o.taken && Math.hypot(o.x - v.x, o.z - v.z) < 250);
    if (!buses.length) return;
    for (const o of buses) {
      const s = meets(v.path, v.s - v.tail, front + reach, o.taken!);
      if (s !== null && s > front) wait(s - front - 2); // else he is in there already: out
    }
  }

  /** The way ahead, `side` metres to the right of the line, from `from` metres before the front end on. */
  private scan(v: Vehicle, side: number | ((d: number) => number), from: number, reach: number, close: readonly { b: Body; of: Vehicle | null }[], people: readonly Person[]): Seen {
    const seen: Seen = { ahead: { ...FREE }, reason: '', behind: null, body: null, limit: Infinity };
    if (!close.length && !people.length) return seen;
    const { path } = v;
    const bicycle = v.kind.bicycle === true;
    const { rail } = v.kind;
    const half = v.kind.width / 2 + (bicycle ? BICYCLE.side : rail ? RAIL_SIDE : SIDE);
    // at the platform's edge people walk up to the train: only who is really in its way counts
    const [keep, careful, pace] = rail === 'sbahn' ? [half, half, Infinity] : bicycle ? [half + BICYCLE.people, half + BICYCLE.careful, BICYCLE.pace] : [half + (rail ? 0.1 : 0.25), half + 1.5, NEAR_PEOPLE];
    const front = v.s + v.nose;
    const p = spot();
    const sideAt = typeof side === 'number' ? (): number => side : side;
    besideAt(path, front + from - 0.5, sideAt(from), p);
    let [px, pz] = [p.x, p.z];
    for (let d = from; d <= reach && seen.ahead.gap === Infinity; d += d < 12 ? 0.5 : 1) {
      if (front + d > path.length) break;
      besideAt(path, front + d, sideAt(d), p);
      const len = Math.hypot(p.x - px, p.z - pz) || 1;
      const [ux, uz] = [(p.x - px) / len, (p.z - pz) / len];
      [px, pz] = [p.x, p.z];
      for (const { b, of } of close) {
        const beside = boxDistance(b, p.x, p.z);
        if (beside > half) continue;
        const same = -b.speed * (Math.sin(b.heading) * ux + Math.cos(b.heading) * uz);
        // somebody coming the other way passes beside: only what really is in the lane counts
        // and when both have stopped for each other, the same: they creep past if there is any room
        if (beside > v.kind.width / 2 + 0.05) {
          if (same < -0.5) continue;
          if (!rail && !bicycle && Math.cos(b.heading - v.heading) < -0.8) {
            if (v.waited > CREEPS && d < 4) v.creeps = this.time + CREEPING;
            if (this.time < v.creeps) {
              seen.limit = Math.min(seen.limit, CREEP);
              continue;
            }
          }
        }
        seen.ahead = { gap: Math.max(0, d), speed: Math.max(-1, same) };
        seen.reason = 'ahead';
        seen.behind = of;
        seen.body = b;
      }
      for (const q of people) {
        // anywhere between where he is and where he will be when the car gets there; to the S-Bahn people walk up at the platform
        const t = rail === 'sbahn' ? 0 : Math.min(1.6, Math.max(0, d) / Math.max(v.v, 1.5));
        // who has stood beside the lane for long is not about to step out, nor who stands there when one has waited: past him, slowly
        const stands = !bicycle && !rail && ((q.still ?? 0) > STANDS || (v.waited > COURTESY && Math.hypot(q.vx ?? 0, q.vz ?? 0) < 0.3));
        const dist = passes(q, stands ? 0 : t, p.x, p.z) - q.radius;
        if (dist < (stands ? v.kind.width / 2 - 0.02 : keep)) {
          seen.ahead = { gap: Math.max(0, d), speed: 0 };
          seen.reason = 'person';
          seen.behind = seen.body = null;
        } else if (dist < careful) seen.limit = Math.min(seen.limit, slowFor(pace, d - 3));
      }
    }
    return seen;
  }

  /** Something stands in the lane and will for a while: a bus at its stop, a car left there or crashed. Not a queue at a light, nor a tram. */
  private staysThere({ ahead, reason, behind: o }: Seen): boolean {
    if (reason !== 'ahead' || Math.abs(ahead.speed) > 0.3) return false;
    if (!o) return true;
    return !o.kind.rail && !o.kind.bicycle && (o.staying > 0 || o.loose || o.shock > 0 || (!!o.service && o.waited > GO_ROUND && o.reason !== 'signal' && !(o.reason === 'ahead' && o.behind && o.behind.staying <= 0))); // nor a bus in a queue
  }

  /** A car goes round what stands in its lane, over the middle of the road if nobody comes there. */
  private goRound(v: Vehicle, seen: Seen, reach: number, everybody: readonly Person[]): Seen {
    const { path } = v;
    const front = v.s + v.nose;
    if (v.behind?.round != null) v.shown = true;
    if (v.round === null) {
      if (v.v > 3) v.shown = false;
      if (v.waited < (v.shown ? NEXT_ROUND : GO_ROUND) || v.v > 0.1 || !this.staysThere(seen)) return seen;
    }
    const far = v.round === null ? LONGEST + 3 * v.kind.length : reach;
    const close = this.bodies.filter(({ b, of }) => of !== v && sameLevel(b, v) && Math.hypot(b.x - v.x, b.z - v.z) < far + b.halfLength + 6);
    const people = everybody.filter((q) => Math.hypot(q.x - v.x, q.z - v.z) < far + 6 && sameLevel(q, v));
    if (v.round !== null) {
      if (v.s - v.tail > v.round) v.wish = 0;
      if (v.wish === 0 && Math.abs(v.side) < 0.02) {
        v.side = 0;
        v.round = null;
        return seen;
      }
      const slope = v.wish === 0 ? IN_AGAIN : OUT;
      const s = this.scan(v, (d) => v.side + Math.max(-slope * d, Math.min(slope * d, v.wish - v.side)), 0, reach, close, people);
      return { ...s, limit: Math.min(s.limit, ROUND_SPEED) };
    }
    const e = this.edgeOf(v);
    if (!e) return seen;
    // where it ends, with room behind it for a car
    const p = spot();
    const half = v.kind.width / 2 + SIDE;
    const [need, still] = [v.kind.length + 4, close.filter(({ b }) => Math.abs(b.speed) < 0.5)];
    let end = seen.ahead.gap;
    for (let d = end; d < end + need; d += 1) {
      if (d > LONGEST || front + d > path.length) return seen;
      path.at(front + d, p);
      if (still.some(({ b }) => boxDistance(b, p.x, p.z) < half)) end = d;
    }
    const whole = end + need + v.kind.length;
    if (front + whole > path.length || path.crossings.some((c) => c.in > front - 1 && c.in < front + whole && !this.quiet(v, c))) return seen;
    if (this.comes(v, whole)) return seen;
    const edge = v.kind.width / 2 + 0.15;
    const [left, right] = [Math.max(0, e.road.width / 2 + e.right - edge), Math.max(0, e.road.width / 2 - e.right - edge)];
    const [a, b] = [spot(), spot()];
    const free = (m: number): boolean => {
      if (m < -left || m > right) return false;
      const side = (d: number): number => (d < end + v.kind.length ? Math.sign(m) * Math.min(Math.abs(m), OUT * d) : Math.sign(m) * Math.max(0, Math.abs(m) - IN_AGAIN * (d - end - v.kind.length)));
      const there = this.scan(v, side, 0, whole, close, people);
      if (there.reason && !(there.reason === 'ahead' && there.ahead.speed > 1)) return false;
      for (let d = 0; d < whole; d += 4) {
        besideAt(path, front + d, side(d), a);
        besideAt(path, front + d + 4, side(d + 4), b);
        if (!this.freeForCar(a.x, a.z, b.x, b.z)) return false;
      }
      return true;
    };
    const least = [0.6, 0.9, 1.2, 1.5, 1.8, 2.1, 2.4, 2.7, 3, 3.4, 3.8].flatMap((m) => [-m, m]).find(free);
    if (least === undefined) return seen;
    // a little farther away where there is room
    const way = [0.6, 0.3, 0].map((m) => least + Math.sign(least) * m).find(free)!;
    v.round = front + end;
    v.wish = way;
    v.waited = 0;
    return { ahead: { ...FREE }, reason: '', behind: null, body: null, limit: ROUND_SPEED };
  }

  /** A junction past which one may overtake: straight on, no light, and nobody moves there who does not go the same way. */
  private quiet(v: Vehicle, c: Crossing): boolean {
    if (Math.abs(c.turn) > 0.5 || (this.lights?.lineBefore?.(c.node, c.ux, c.uz) ?? null) !== null) return false;
    const p = spot();
    v.path.at((c.in + c.out) / 2, p);
    return this.bodies.every(({ b, of }) => of === v || Math.abs(b.speed) < 0.3 || !sameLevel(b, v) || Math.hypot(b.x - p.x, b.z - p.z) > QUIET + b.halfLength || (-Math.sin(b.heading) * c.ux - Math.cos(b.heading) * c.uz) * Math.sign(b.speed) > 0.7);
  }

  /** Does somebody come towards this one on the next metres before it is through, or up from behind to pass it? */
  private comes(v: Vehicle, metres: number): boolean {
    const seconds = metres / (ROUND_SPEED * 0.6);
    const front = v.s + v.nose;
    const way = Array.from({ length: Math.ceil(PLAN / 4) }, (_, i) => {
      const p = spot();
      v.path.at(Math.min(v.path.length, front + i * 4), p);
      return p;
    });
    const [fx, fz] = [-Math.sin(v.heading), -Math.cos(v.heading)];
    return this.bodies.some(({ b, of }) => {
      if (of === v || Math.abs(b.speed) < 0.5 || !sameLevel(b, v)) return false;
      const [ux, uz] = [-Math.sin(b.heading) * Math.sign(b.speed), -Math.cos(b.heading) * Math.sign(b.speed)];
      const [dx, dz] = [b.x - v.x, b.z - v.z];
      const along = dx * fx + dz * fz;
      if (along < 0) return along > -30 && Math.abs(-dx * fz + dz * fx) < 5 && ux * fx + uz * fz > 0.8 && Math.abs(b.speed) > 4;
      const i = way.findIndex((q) => Math.hypot(q.x - b.x, q.z - b.z) < 5 + b.halfLength);
      if (i < 0 || i * 4 > metres + Math.abs(b.speed) * seconds) return false;
      const [q, n] = [way[Math.max(0, i - 1)]!, way[Math.min(way.length - 1, i + 1)]!];
      return ux * (n.x - q.x) + uz * (n.z - q.z) < 0;
    });
  }

  /** A bicycle goes round somebody, or round something that stands there, if there is room on its own side of the road. */
  private swerve(v: Vehicle, seen: Seen, look: (side: number, from: number) => Seen): Seen {
    const stands = (s: Seen): boolean => s.ahead.gap < 16 && (s.reason === 'person' || (s.reason === 'ahead' && !s.behind && Math.abs(s.ahead.speed) < 0.5));
    if (!stands(seen) && v.side === 0 && v.wish === 0) return seen;
    // who has stood for a while gets round by the kerb or by the middle line
    const more = v.waited > SQUEEZES ? 1.6 : 0;
    const edge = this.edgeOf(v)?.room;
    const room = { left: (edge?.left ?? 0) + more, right: (edge?.right ?? 0) + more };
    const from = -v.tail - 0.5;
    const ways = [0, ...[0.6, 0.9, 1.2, 1.6, 2].flatMap((m) => [-m, m]).filter((m) => m >= -room.left && m <= room.right)];
    const [a, b] = [spot(), spot()];
    const best = ways.find((side) => {
      const there = look(side, from);
      if (stands(there) || (there.reason === 'ahead' && there.ahead.gap < 3)) return false;
      if (side === 0) return true;
      besideAt(v.path, v.s, side, a);
      besideAt(v.path, Math.min(v.path.length, v.s + 6), side, b);
      return this.freeForBicycle(a.x, a.z, b.x, b.z);
    });
    if (best === undefined) {
      v.wish = v.side;
      return seen;
    }
    v.wish = best;
    const over = Math.abs(best - v.side);
    if (over < 0.1 || !stands(seen)) return seen;
    // so slow that he is beside the line before he is there; right before somebody he first steps aside
    if (seen.ahead.gap < 1.2) return seen;
    return { ahead: { ...FREE }, reason: '', behind: null, body: null, limit: Math.min(seen.limit, Math.max(0.9, (0.6 * seen.ahead.gap) / (over / 0.8 + 0.3))) };
  }

  /** The edge of its path the vehicle is on. */
  /** Something with a siren comes up from behind in its lane: to the right as far as there is room, and slowly on. Nobody stops for it. */
  private pullOver(v: Vehicle): void {
    const a = this.giveWay?.() ?? null;
    v.wish = 0;
    if (!a || Math.cos(a.heading - v.heading) < 0.6) return;
    const [fx, fz] = [-Math.sin(a.heading), -Math.cos(a.heading)];
    const [dx, dz] = [v.x - a.x, v.z - a.z];
    const ahead = dx * fx + dz * fz;
    if (ahead < -4 || ahead > HEARS || Math.abs(dx * fz - dz * fx) > 5) return;
    const e = this.edgeOf(v);
    if (!e) return;
    const most = Math.min(OVER, e.road.width / 2 - e.right - v.kind.width / 2 - 0.1);
    const [p, q] = [spot(), spot()];
    for (const m of [most, most / 2]) {
      if (m < 0.2) break;
      besideAt(v.path, v.s - v.tail, m, p);
      besideAt(v.path, Math.min(v.path.length, v.s + v.nose + 6), m, q);
      if (!this.freeForCar(p.x, p.z, q.x, q.z)) continue;
      v.wish = m;
      break;
    }
    // who cannot move aside drives on, or he would only be in the way
    if (v.wish) v.limit = Math.min(v.limit, LETTING);
  }

  private edgeOf(v: Vehicle): Edge | null {
    let best: Edge | null = null;
    let least = Infinity;
    for (const e of v.path.edges) {
      const along = Math.max(0, Math.min(e.len, (v.x - e.ax) * e.ux + (v.z - e.az) * e.uz));
      const d = Math.hypot(e.ax + e.ux * along - v.x, e.az + e.uz * along - v.z);
      if (d < least) [best, least] = [e, d];
    }
    return best;
  }

  /** Red ahead: the bicycle stops at the line. */
  private atLight(v: Vehicle, c: Crossing, front: number, reach: number): void {
    if (v.through && v.s > v.through.s + 45) v.through = null;
    const l = this.lights?.at(c.node, c.ux, c.uz, this.time);
    if (!l || v.through?.group === l.group) return;
    const d = c.in - front;
    if (d < -0.3 && v.v > 0.3) v.through = { group: l.group, s: v.s };
    else if (l.light !== 'green' && d < reach && (l.light === 'red' || d > (v.v * v.v) / (2 * AT_YELLOW))) {
      v.hold = Math.min(v.hold, Math.max(0, d));
      v.reason ||= 'signal';
    }
  }

  /** Red ahead: cars and buses stop at the line, and who stands between line and junction when it turns red stays there. */
  private atSignal(v: Vehicle, front: number, reach: number): void {
    for (const q of v.path.passed) {
      if (q.s < front) continue;
      if (q.s - front > reach + 40) break;
      const e = v.path.edges.find((k) => k.to === q.node);
      const before = e ? this.lights!.lineBefore!(q.node, e.ux, e.uz) : null;
      if (!e || before === null) continue;
      const light = this.lights!.at(q.node, e.ux, e.uz, this.time)?.light ?? 'green';
      if (light === 'green') continue;
      const c = v.path.crossings.find((k) => k.node === q.node);
      let d = q.s - before - front;
      if (d > reach) continue;
      if (d < -0.3) {
        // over the line
        d = (c?.in ?? -Infinity) - front;
        if (light !== 'red' || v.v > 0.5 || d < -0.3) continue;
      } else if (light === 'yellow' && (d <= (v.v * v.v) / (2 * AT_YELLOW) || (v.v < 0.5 && d < 1.5 && (c?.turn ?? 0) < -0.35))) continue; // too late to stop, or let the others pass before turning left
      v.hold = Math.min(v.hold, Math.max(0, d));
      v.reason ||= 'signal';
      return;
    }
  }

  /** Does a red light keep this one from coming to the junction? */
  private atRed(o: Vehicle, k: Crossing): boolean {
    const before = this.lights?.lineBefore?.(k.node, k.ux, k.uz) ?? null;
    const l = before === null ? null : this.lights!.at(k.node, k.ux, k.uz, this.time);
    if (l?.light !== 'red') return false;
    const front = o.s + o.nose;
    if (o.kind.bicycle) return o.through?.group !== l.group && front < k.in + 0.3;
    return front < (k.in + k.out) / 2 - before! + 0.3 || (o.v < 0.5 && front < k.in + 0.3);
  }

  /** A node on the way of a car that is no junction for cars, as a cyclist who crosses there has to see it. */
  private passing(path: Path, node: number): Crossing | undefined {
    const at = path.passed.find((q) => q.node === node);
    const e = at && path.edges.find((k) => k.to === node);
    return e && { node, in: at.s - 3, out: at.s + 3, ux: e.ux, uz: e.uz, rank: e.rank, turn: 0, edge: e.id, from: e.from };
  }

  /** What one at a junction shows to the others. */
  private atJunction(v: Vehicle, c: Crossing): AtJunction {
    const d = c.in - v.s - v.nose;
    return { id: v.id, ux: c.ux, uz: c.uz, rank: c.rank, turn: c.turn, inside: d < -1.5, eta: d <= 1 ? 0 : d / Math.max(v.v, 2), waited: v.waited };
  }

  /** Has another one, whose way crosses this one's, the right to go first? */
  private taken(v: Vehicle, c: Crossing): Vehicle | null {
    const me = this.atJunction(v, c);
    return this.vehicles.find((o) => {
      if (o === v || Math.hypot(o.x - v.x, o.z - v.z) > 90) return false;
      const k = o.path.crossings.find((q) => q.node === c.node) ?? (v.kind.bicycle && !o.kind.bicycle ? this.passing(o.path, c.node) : undefined);
      if (!k || o.s - o.tail > k.out) return false;
      if (k.from === c.from) {
        // the same road: only a cyclist who turns left looks back for a car that is about to pass him
        const d = k.in - o.s;
        return !!v.kind.bicycle && !o.kind.bicycle && c.turn < -0.35 && o.v > 1 && o.behind !== v && d > c.in - v.s && d < o.v * 5;
      }
      if (this.inHisWay(v, o)) return false;
      const other = this.atJunction(o, k);
      // one that stands somewhere before the junction for another reason is not coming
      if (!other.inside && this.atRed(o, k)) return false;
      if (!other.inside && (other.eta > 9 || (o.v < 0.3 && o.reason !== 'junction'))) return false;
      return mustWait(me, other) && this.meet(v.path, c, o.path, k, (v.kind.width + o.kind.width) / 2 + 0.5);
    }) ?? null;
  }

  /** Stands `v` where the bus `o` has to swing out behind the junction? Then the bus gets nowhere before `v` is gone. */
  private inHisWay(v: Vehicle, o: Vehicle): boolean {
    if (!o.service || o.kind.rail) return false;
    const n = o.taken ?? o.narrow.find((k) => k.to > o.s - o.tail);
    return !!n && o.s + o.nose < n.to && meets(v.path, v.s - v.tail, v.s + v.nose, n) !== null;
  }

  private meet(a: Path, ca: Crossing, b: Path, cb: Crossing, room: number): boolean {
    const [p, q] = [spot(), spot()];
    for (let s = ca.in; s <= ca.out; s += 1.5) {
      a.at(s, p);
      for (let t = cb.in; t <= cb.out; t += 1.5) {
        b.at(t, q);
        if (Math.hypot(p.x - q.x, p.z - q.z) < room) return true;
      }
    }
    return false;
  }

  /** Is somebody standing just behind the junction, so that one would have to stop on it? */
  private noRoom(v: Vehicle, c: Crossing): Vehicle | null {
    const p = spot();
    for (let s = c.out; s < Math.min(v.path.length, c.out + v.kind.length + 1); s += 1.5) {
      v.path.at(s, p);
      const o = this.vehicles.find((k) => k !== v && k.v < 1 && k.boxes().some((b) => boxDistance(b, p.x, p.z) < 0.8));
      if (o) return o;
    }
    return null;
  }

  /** Who keeps this one standing right now? */
  private holds(v: Vehicle): Vehicle | null {
    if (v.waitsFor && v.hold < v.ahead.gap && v.reason !== 'narrow' && v.reason !== 'rail' && v.reason !== 'signal') return v.waitsFor;
    return v.reason === 'ahead' && v.ahead.gap < 6 ? v.behind : null;
  }

  /**
   * The one rule for going backwards. Two or more who stand in each other's way for good, face to face or at a
   * junction: the youngest car with room behind it backs up and lets the next one pass; never a tram or a train, a
   * bicycle only when no car can, and a bus only before a tram or an older bus. And who has no way on turns round.
   */
  private backUp(v: Vehicle, people: readonly Person[]): void {
    if (v.kind.rail || v.backs > 0 || v.lets > 0 || v.loose || v.shock > 0 || v.staying > 0) return;
    if (v.reason === 'end' && !v.service && !v.path.last.exit && !v.path.last.next.length) return this.turnRound(v, people);
    // at a junction only one of the two may see the other in its lane, and the other one waits for its turn
    const o = this.holds(v) ?? v.behind;
    const mutual = !!o && o.v < 0.1 && (v.reason === 'ahead' || v.reason === 'junction') && (o.behind === v || this.holds(o) === v);
    if (mutual && v.service && v.waited > FOR_TRAM && (o.reason === 'ahead' || o.reason === 'junction') && (o.kind.rail || (o.service && o.id < v.id)) && this.goBack(v, o, people, true)) return;
    // a bus has the way in a narrow place, but not for ever: with a queue behind the other one nobody else can make room
    if (mutual && v.service && v.waited > STUCK && (this.goBack(v, o, people, true) || this.makeRoom(v, [v, o], people))) return;
    if (v.waited < FACE_TO_FACE) return;
    if (v.police && Math.abs(v.police.speed) < 0.3) return void this.goBack(v, null, people);
    const ring = [v];
    let n = this.holds(v);
    while (n && !ring.includes(n) && ring.length < 8) {
      if (n.v > 0.1 || n.backs > 0 || n.lets > 0) return;
      ring.push(n);
      n = this.holds(n);
    }
    if (n !== v) return;
    // each one waits for the next in the list, so the one before it gets by
    const waits = ring.map((k, i) => ({ k, to: ring[(i || ring.length) - 1]! })).sort((a, b) => b.k.id - a.k.id);
    if (this.vehicles.some((o) => o.backs > 0 && o.behind && ring.includes(o.behind))) return; // room is being made: all of it
    if (waits.some(({ k, to }) => !k.kind.bicycle && this.goBack(k, to, people))) return;
    // nobody has room: whoever stands close behind one of them makes some, the last of the queue first
    for (const { k } of waits) if (!k.service && !k.kind.rail && !k.kind.bicycle && this.makeRoom(k, ring, people)) return;
    // a rider with a car across his way pushes his bicycle back, if really nobody else can
    if (v.waited > PUSHES) waits.some(({ k, to }) => k.kind.bicycle && this.goBack(k, to, people));
  }

  /** `ring` = those who block each other: they wait for `v` too, but do not stand behind it. */
  private makeRoom(v: Vehicle, ring: readonly Vehicle[], people: readonly Person[]): boolean {
    const queue: Vehicle[] = [];
    let last: Vehicle | undefined = v;
    while (queue.length < 6 && (last = this.vehicles.find((o) => o.behind === last && !ring.includes(o) && o.reason === 'ahead' && o.v < 0.1 && o.ahead.gap < 4 && !queue.includes(o)))) queue.push(last);
    return queue.reverse().some((o) => o.backs <= 0 && o.lets <= 0 && this.goBack(o, null, people));
  }

  private goBack(v: Vehicle, to: Vehicle | null, people: readonly Person[], bus = false): boolean {
    if (v.kind.rail || v.fallen || v.loose || this.time - v.backed < BACK_AGAIN) return false;
    if (!bus && (v.service || v.boxes().length > 1 || this.time - v.backedBefore < BACK_THIRD)) return false;
    const room = this.behindFree(v, BACK_UP, people);
    if (room < 2) return false;
    v.backs = room;
    v.gives = to;
    v.lets = to ? 12 : 5;
    v.backedBefore = v.backed;
    v.backed = this.time;
    v.from = v.s;
    v.waited = 0;
    return true;
  }

  /** Metres it can go backwards, up to `most`. */
  private behindFree(v: Vehicle, most: number, people: readonly Person[]): number {
    const p = spot();
    const half = v.kind.width / 2;
    let free = 0;
    for (let m = 0.5; m <= most + 0.5; m += 0.5) {
      const s = v.s - v.tail - m;
      if (s < v.path.points[0]!.s) break;
      besideAt(v.path, s, v.side, p);
      // beside what it goes round it is closer
      if (this.bodies.some(({ b, of }) => of !== v && sameLevel(b, v) && boxDistance(b, p.x, p.z) < half + (v.side ? 0.1 : 0.2))) break;
      if (people.some((q) => sameLevel(q, v) && Math.hypot(q.x - p.x, q.z - p.z) < half + q.radius + 0.5)) break;
      free = m;
    }
    return Math.max(0, free - 0.5);
  }

  /** The way ends here: round to the other lane, in one go, if all is free; else a little back first. */
  private turnRound(v: Vehicle, people: readonly Person[]): void {
    const f = spot();
    v.path.at(v.s, f);
    // the lane back along the last road; if that is shut as well, along the one before
    let [e, o, along]: [Edge | null, Edge | null, number] = [null, null, 0];
    for (const k of v.path.edges.slice(-3).reverse()) {
      const back = this.lanes.edges.find((q) => q.from === k.to && q.to === k.from && !q.unsure);
      if (!back) continue;
      const at = (f.x - back.ax) * back.ux + (f.z - back.az) * back.uz;
      if (at < -5 || at > back.len - 1) continue;
      [e, o, along] = [k, back, Math.max(0, at)];
      break;
    }
    if (!e || !o) return;
    const path = new Path(o, along, false, CORNER, this.lanes.junction);
    const t = path.points[0]!;
    const [px, pz] = [f.x + e.ux * SWING, f.z + e.uz * SWING];
    const [qx, qz] = [t.x + e.ux * SWING, t.z + e.uz * SWING];
    const clear = this.freeForBicycle(f.x, f.z, px, pz) && this.freeForBicycle(t.x, t.z, qx, qz) && this.freeForBicycle(px, pz, qx, qz);
    const [mx, mz] = [(f.x + t.x) / 2, (f.z + t.z) / 2];
    if (!clear || this.bodies.some(({ b, of }) => of !== v && sameLevel(b, v) && boxDistance(b, mx, mz) < 5) || people.some((q) => sameLevel(q, v) && Math.hypot(q.x - mx, q.z - mz) < 6)) {
      if (!clear && v.waited < LOST) this.goBack(v, null, people);
      return;
    }
    const bend: PathPoint[] = [];
    let s = 0;
    for (let i = 0; i < TURN_STEPS; i++) {
      const k = i / TURN_STEPS;
      const [a, b, c, d] = [(1 - k) ** 3, 3 * k * (1 - k) ** 2, 3 * k * k * (1 - k), k ** 3];
      const [x, z] = [a * f.x + b * px + c * qx + d * t.x, a * f.z + b * pz + c * qz + d * t.z];
      const last = bend[i - 1];
      if (last) s += Math.hypot(x - last.x, z - last.z);
      bend.push({ x, z, y: t.y, s, speed: 2 });
    }
    const end = bend[TURN_STEPS - 1]!;
    t.s = s + Math.hypot(t.x - end.x, t.z - end.z);
    t.speed = 2;
    path.points.unshift(...bend);
    v.path = path;
    v.round = null;
    v.side = v.wish = 0;
    v.s = v.hint = v.waited = 0;
    v.look = 0;
  }

  /** The player drives: only his lever counts, no light and no stop. It never goes into anything all the same: it stands at once. */
  private byHand(v: Vehicle, { lever, shut }: NonNullable<Vehicle['hand']>, dt: number, people: readonly Person[]): void {
    const power = shut ? Math.min(0, lever) : lever;
    let a = power > 0 ? v.kind.pull * power * Math.max(0, 1 - v.v / HAND.top) ** 0.5 : power < -1 ? -HAND.emergency : -HAND.rolls + power * HAND.brake;
    // something is on the track: the brakes of the tram itself, or it would stop dead
    if (v.v * v.v - v.ahead.speed ** 2 > 2 * HAND.emergency * Math.max(0.1, v.ahead.gap - 1)) a = Math.min(a, -HAND.emergency * 1.3);
    if (v.v === 0 && power <= 0) a = 0;
    v.a = a < v.a ? Math.max(a, v.a - (a < -2 ? 20 : 2.5) * dt) : Math.min(a, v.a + (a <= 0 ? 6 : 1.2) * dt); // no jolt
    const before = v.v;
    v.v = Math.max(0, v.v + v.a * dt);
    if (v.v < 0.05 && power <= 0) v.v = 0;
    v.reason = '';
    v.waited = v.staying = 0;
    const end = v.path.length - v.s - v.nose - 0.5;
    const ds = Math.min(((before + v.v) / 2) * dt, Math.max(0, end));
    if (end <= 0 || v.ahead.gap < 0.3 || !v.roll(ds, 0, this.groundAt, people)) {
      if (before > 0.5) this.count.stopped++;
      v.v = v.a = 0;
      v.reason = end <= 0 ? 'end' : v.ahead.gap < 0.3 ? 'ahead' : 'person';
    }
    v.braking = v.v === 0 || power < 0;
  }

  private move(v: Vehicle, dt: number, people: readonly Person[]): void {
    const side = v.side;
    if (v.loose) {
      v.v = v.a = 0;
      v.waited += dt;
      return;
    }
    v.ahead.gap -= (v.v - v.ahead.speed) * dt;
    v.hold -= v.v * dt;
    if (v.kind.bicycle) {
      const over = v.wish - v.side;
      const most = (v.fallen ? 2.5 : Math.min(0.9, 0.3 + v.v * 0.35)) * dt;
      v.side += Math.max(-most, Math.min(most, over));
      if (v.fallen) {
        v.reason = 'fallen';
        v.v = v.a = 0;
        v.roll(0, side, this.groundAt, people); // it falls over, but on nobody
        return;
      }
    }
    else if (v.side !== v.wish && !v.kind.rail && v.round === null && v.v > 0.3) v.side += Math.max(-OVER_AT * dt, Math.min(OVER_AT * dt, v.wish - v.side));
    if (v.backs > 0) {
      const ds = Math.min(v.backs, BACKWARDS * dt);
      const others = this.bodies.filter(({ of }) => of !== v).map(({ b }) => b);
      const free = (this.behindFree(v, 0.5, people) > 0 || v.backs < 0.3) && v.reverse(ds, side, this.groundAt, people, others);
      v.backs = free ? v.backs - ds : 0;
      if (!free && v.from - v.s < 1) v.lets = 0; // hardly moved: that lets nobody by, another one has to
      v.v = v.a = v.waited = 0;
      v.reason = 'back';
      v.braking = false;
      return;
    }
    if (v.lets > 0) {
      const to = v.gives;
      v.lets = to && (!this.vehicles.includes(to) || Math.hypot(to.x - v.x, to.z - v.z) > 18) ? 0 : v.lets - dt;
      v.reason = 'lets';
      v.v = v.a = v.waited = 0;
      v.braking = true;
      return v.place(0, this.groundAt);
    }
    if (v.round !== null) v.side += Math.max(-1, Math.min(1, (v.wish - v.side) / Math.max(1e-6, v.v * dt * (v.wish === 0 ? IN_AGAIN : OUT)))) * v.v * dt * (v.wish === 0 ? IN_AGAIN : OUT);
    if (v.hand) return this.byHand(v, v.hand, dt, people);
    if (v.shock > 0 || v.staying > 0) {
      v.reason = v.shock > 0 ? 'shock' : 'stop';
      v.shock -= dt;
      if (v.staying > 0 && (v.staying -= dt) <= 0) v.service?.stops.shift();
      v.v = v.a = 0;
      v.braking = true;
      return v.place(0, this.groundAt);
    }
    const stop = v.service?.stops[0];
    if (stop) {
      const d = stop.s - v.s - v.nose;
      if (d < 0.8 && v.v < 0.6) v.staying = stop.stay;
      v.hold = Math.min(v.hold, Math.max(0, d));
    }
    let a = accelerate(v.v, v.limit, v.ahead, v.kind.pull);
    if (v.hold < Infinity) a = Math.min(a, accelerate(v.v, v.limit, { gap: v.hold + 0.4, speed: 0 }, v.kind.pull, 0.4));
    if (v.hold < 0.3 || v.ahead.gap < 0.6) a = Math.min(a, -4);
    // the pedal does not jump, except when the brakes are needed
    v.a = a < v.a ? Math.max(a, v.a - (a < -4 ? 60 : 9) * dt) : Math.min(a, v.a + 4 * dt);
    const before = v.v;
    v.v = Math.max(0, v.v + v.a * dt);
    if (v.v < 0.05 && v.a <= 0) v.v = 0;
    let ds = ((before + v.v) / 2) * dt;
    if (v.ahead.gap < 0.3) ds = v.v = 0; // never into anything
    ds = Math.min(ds, Math.max(0, v.path.length - v.s));
    if (!v.roll(ds, side, this.groundAt, people)) {
      if (before > 0.5) this.count.stopped++;
      v.v = v.a = 0;
      v.reason = 'person';
      v.look = 0;
    }
    if (before > 2 && v.v === 0 && v.reason === 'person' && !v.kind.bicycle && !v.kind.rail) this.onFright?.(v);
    v.braking = v.v === 0 ? v.reason !== '' : v.a < -0.8;
  }

  /** The player's car ran into it. */
  hit(v: Vehicle): void {
    if (v.kind.bicycle) return; // src/cyclists looks after those
    if (v.shock <= 0) this.count.hits++;
    v.shock = SHOCK;
  }

  private remove(env: Surroundings): void {
    let extra = this.driving() - env.budget;
    for (let i = this.vehicles.length - 1; i >= 0; i--) {
      const v = this.vehicles[i]!;
      if (v.kind.rail || v.kind.bicycle || v.guided) continue; // src/traffic/rails/runs.ts, src/cyclists/ and src/traffic/motorway take them out
      const d = Math.hypot(v.x - env.x, v.z - env.z);
      const atEnd = v.s > v.lineEnd || ((v.path.last.exit || !!v.service) && v.path.length - v.s - v.nose < 3);
      // one that is stuck for long is not left standing for ever
      if (!atEnd && !(d > GONE && !v.service) && !(extra > 0 && !v.service) && v.waited < (v.reason === 'end' && !v.service ? LOST : 60)) continue;
      if (d < NEAR || env.sees(v.x, v.z)) continue;
      if (!v.service) extra--;
      this.vehicles.splice(i, 1);
      this.count.gone++;
    }
  }

  /** Out of a street that has just been closed: whoever is in it with any part, or can no longer stop before it, is gone, except on rails. */
  clearClosed(): void {
    const { closed } = this;
    if (!closed) return;
    const p = spot();
    const reaches = (v: Vehicle): boolean => {
      // `before` lets a nose that is over the edge drive on, so none may be left there
      const to = v.s + v.nose + v.v * REACTS + (v.v * v.v) / (2 * HARD);
      for (let s = v.s - v.tail; s < to + 1; s += 1) {
        v.path.at(Math.min(s, to), p);
        if (closed(p.x, p.z, p.y)) return true;
      }
      return false;
    };
    for (const v of [...this.vehicles]) if (!v.kind.rail && !v.guided && (v.boxes().some((b) => closed(b.x, b.z, v.y)) || reaches(v))) this.leave(v);
  }

  /** Takes one away. */
  leave(v: Vehicle): void {
    const i = this.vehicles.indexOf(v);
    if (i < 0) return;
    this.vehicles.splice(i, 1);
    this.count.gone++;
  }

  /** The moving vehicles near a point: for people who want to cross, and for the physics. */
  near(x: number, z: number, radius: number): (Box & { id: number; bicycle: boolean })[] {
    return this.vehicles.flatMap((v) => v.boxes().filter((b) => Math.hypot(b.x - x, b.z - z) < radius + b.halfLength).map((b) => ({ ...b, id: v.id, bicycle: v.kind.bicycle === true })));
  }
}
