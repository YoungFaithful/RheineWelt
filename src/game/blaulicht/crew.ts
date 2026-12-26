// The police who are out: patrol cars with an officer each, the motorbike, road blocks and the
// helicopter. They get orders (`Orders`) and report what they see (`Report`); the rules decide what
// that means. No drawing and no physics here. Everybody comes from an entry road and leaves by it.
// Catching = stopping close by: a car always leaves room and never touches anybody.
import { apart, headingTo, type Pose, type XZ } from '../../core/coords';
import type { Bounds, PlayerBody, RoadApi, Vec3 } from '../../core/types';
import { CarMover, FootMover, OFFICER, type Free, type WayPoint } from './movers';
import { angle, Glimpse, inView, turned, type Conditions } from './sight';

interface CrewWorld {
  roads: RoadApi;
  body: Pick<PlayerBody, 'sees' | 'walks' | 'floorAt' | 'underRoof'>;
  bounds: Bounds;
  standAt(x: number, z: number): number | null;
  random(): number;
}

export interface Quarry extends Vec3 {
  heading: number;
  speed: number;
  inVehicle: boolean;
  lit: boolean;
  /** In a car that has been standing dark for a while. */
  parked: boolean;
  hidden: boolean;
  /** On a motorway or expressway: seen from further away. */
  open?: boolean;
}

export interface Orders {
  /** patrol = drive about; go = to `at`; watch = stop near him; leave = home. */
  mode: 'patrol' | 'go' | 'watch' | 'chase' | 'search' | 'leave';
  at: XZ;
  radius: number;
  cars: number;
  blocks: boolean;
  bike: boolean;
  sky: boolean;
}

/** A road end where they come into the built area, with the seconds of driving from the station. */
export interface Entry extends XZ {
  seconds: number;
}

/** A narrow spot of the road net. The barrier leaves `hole` free on one side. */
export interface Choke extends Pose {
  id: string;
}

export interface Unit {
  id: string;
  kind: 'car' | 'foot' | 'bike' | 'sky' | 'block';
  x: number;
  y: number;
  z: number;
  heading: number;
  speed: number;
  steer: number;
  rolled: number;
  sees: boolean;
  blue: boolean;
  look: 'young' | 'older';
  /** Helicopter: where its light is. */
  light?: Vec3 & { on: boolean };
  /** An officer: what he puts his right hand on (the one he arrests). */
  reach?: Vec3;
  /** An officer, or the one at the window of a car: what he aims at. */
  aim?: Vec3;
}

export interface Report {
  seen: boolean;
  /** Distance of the nearest eyes that see him. */
  distance: number;
  /** Seconds somebody has been right behind his vehicle. */
  behind: number;
  held: boolean;
  /** He touched one of their cars. */
  contact: boolean;
  there: boolean;
  coming: boolean;
}

/** Somebody who looks about: a car or an officer. */
interface Watcher<M> {
  id: string;
  mover: M;
  y: number;
  glimpse: Glimpse;
}
interface Car extends Watcher<CarMover> {
  plan: number;
  aim: XZ;
  look: 'young' | 'older';
  aboard: boolean;
  bike: boolean;
  home: Entry;
  block: Choke | null;
  /** Somebody else has it now. */
  stolen?: true;
}
interface Officer extends Watcher<FootMover> {
  car: Car;
  aim: XZ | null;
}
interface Sky extends Vec3 {
  heading: number;
  light: Vec3 & { on: boolean };
  glimpse: Glimpse;
  wait: number;
  aim: XZ;
  leaving: boolean;
}

export const LIMITS = { cars: 3, sight: 0.25, light: 8, lightSpeed: 9, hoverHeight: 65, hold: 2, box: 8.5, spawnFar: 200, tooFar: 700 } as const;
/** Height of the eyes, metres. */
const EYE = { car: 1.35, foot: 1.65 } as const;

export class Crew {
  private cars: Car[] = [];
  private officers: Officer[] = [];
  private sky: Sky | null = null;
  private queue: { left: number; bike: boolean; block: Choke | null }[] = [];
  private count = 0;
  private sinceSight = 0;
  private behind = 0;
  private before: Quarry | null = null;
  /** Somebody of this turnout has seen him or has reached the last known place. */
  private met = false;
  /** People in the streets, for the drivers. */
  people: readonly (XZ & { y?: number })[] = [];
  conditions: Conditions = { night: false, bad: false };
  /** How much faster than usual they notice somebody (JobHook). */
  keen = 1;

  constructor(
    private w: CrewWorld,
    private entries: readonly Entry[],
    private chokes: readonly Choke[] = [],
  ) {}

  get out(): number {
    return this.cars.length + this.queue.length;
  }

  /** Everybody away at once (new game, a scene of its own begins). */
  clear(): void {
    this.cars = [];
    this.officers = [];
    this.queue = [];
    this.sky = null;
    this.met = false;
    this.behind = 0;
  }

  /** A car that waits at a given place. */
  place(at: Pose): void {
    this.add(at, false, null, this.home(at), at.heading);
  }

  /** Somebody takes a car or the motorbike that stands: whoever sits in it gets out at this place. False = it drives, or is not there. */
  take(id: string, at: XZ): boolean {
    const c = this.cars.find((k) => k.id === id);
    if (!c || c.mover.speed > 0.3) return false;
    c.stolen = true;
    this.cars = this.cars.filter((k) => k !== c);
    if (c.aboard) this.getOut(c, at);
    return true;
  }

  units(): Unit[] {
    const out: Unit[] = this.cars.map((c) => ({
      id: c.id, kind: c.block ? 'block' : c.bike ? 'bike' : 'car', x: c.mover.x, y: c.y, z: c.mover.z, heading: c.mover.heading,
      speed: c.mover.speed * c.mover.gear, steer: c.mover.steer, rolled: c.mover.rolled, sees: c.glimpse.seen, blue: this.blue, look: c.look,
    }));
    for (const o of this.officers) out.push({ id: o.id, kind: 'foot', x: o.mover.x, y: o.y, z: o.mover.z, heading: o.mover.heading, speed: o.mover.speed, steer: 0, rolled: 0, sees: o.glimpse.seen, blue: false, look: o.car.look });
    const s = this.sky;
    if (s) out.push({ id: 'sky', kind: 'sky', x: s.x, y: s.y, z: s.z, heading: s.heading, speed: 0, steer: 0, rolled: 0, sees: s.glimpse.seen, blue: true, look: 'older', light: s.light });
    return out;
  }
  private blue = false;

  update(dt: number, q: Quarry, o: Orders): Report {
    this.blue = o.mode === 'chase' || o.mode === 'search';
    if (o.mode === 'leave' || o.mode === 'patrol') this.met = false;
    this.staff(dt, q, o);
    for (const c of this.cars) this.drive(dt, c, q, o);
    for (const f of this.officers) this.walk(dt, f, q, o);
    this.officers = this.officers.filter((f) => !f.car.aboard && !(f.car.stolen && this.walkedOff(f, q)));
    this.fly(dt, q, o);
    this.cars = this.cars.filter((c) => !this.gone(c, q, o));
    if ((this.sinceSight += dt) >= LIMITS.sight) {
      this.look(q);
      this.sinceSight %= LIMITS.sight;
    }
    return this.report(dt, q, o);
  }

  // ---------------------------------------------------------------- who is out
  private staff(dt: number, q: Quarry, o: Orders): void {
    if (o.mode === 'leave' || !this.entries.length) this.queue = []; // no way in: only cars placed by name
    else {
      const have = (f: (c: { bike: boolean; block: Choke | null }) => boolean): number => this.cars.filter(f).length + this.queue.filter(f).length;
      for (let n = have((c) => !c.bike && !c.block); n < Math.min(o.cars, LIMITS.cars); n++) this.call(q, false, null, n);
      if (o.bike && !have((c) => c.bike)) this.call(q, true, null, 0);
      if (o.blocks && !have((c) => !!c.block)) {
        const choke = this.chokeAhead(q);
        if (choke) this.call(q, false, choke, 0);
      }
    }
    for (const e of this.queue) e.left -= dt;
    this.queue = this.queue.filter((e) => {
      if (e.left > 0) return true;
      const entry = this.entryFor(q);
      this.add(entry, e.bike, e.block, entry);
      return false;
    });
  }

  private call(q: Quarry, bike: boolean, block: Choke | null, nth: number): void {
    const entry = this.entryFor(q);
    this.queue.push({ left: this.cars.length || nth ? 6 * (nth + 1) : entry.seconds, bike, block });
  }

  /** The nearest way in that is not in front of the player's eyes. */
  private entryFor(q: XZ): Entry {
    const d = (e: Entry): number => apart(e, q);
    const far = this.entries.filter((e) => d(e) >= LIMITS.spawnFar);
    const best = [...(far.length ? far : this.entries)].sort((a, b) => (far.length ? d(a) - d(b) : d(b) - d(a)))[0]!;
    return (d(best) > LIMITS.tooFar && this.around(q)) || best;
  }

  /** The station is far away: a car that was out in the quarter anyway comes along a road some streets off. */
  private around(q: XZ): Entry | null {
    for (let i = 0; i < 16; i++) {
      const p = this.somewhere(q, (u) => 300 + u * 120);
      const spot = this.w.roads.nearestRoad(p.x, p.z, { for: 'car', maxDistance: 60 });
      if (!spot || apart(spot, q) < LIMITS.spawnFar || this.w.standAt(spot.x, spot.z) === null) continue;
      const way = this.w.roads.route(spot, q, { for: 'car' });
      if (way.points.length > 1 && way.startGap < 14) return { x: spot.x, z: spot.z, seconds: 12 };
    }
    return null;
  }

  /** Any place round the point; `far` makes the metres out of a random number. */
  private somewhere(at: XZ, far: (u: number) => number): XZ {
    const a = this.w.random() * Math.PI * 2;
    const r = far(this.w.random());
    return { x: at.x + Math.cos(a) * r, z: at.z + Math.sin(a) * r };
  }

  private home(at: XZ): Entry {
    return this.entries.length ? this.entryFor(at) : { x: at.x, z: at.z, seconds: 0 };
  }

  private add(at: XZ, bike: boolean, block: Choke | null, home: Entry, heading?: number): void {
    const size = bike ? { radius: 2.2, side: 0.6 } : undefined;
    const middle = { x: (this.w.bounds.x0 + this.w.bounds.x1) / 2, z: (this.w.bounds.z0 + this.w.bounds.z1) / 2 };
    const mover = new CarMover(at.x, at.z, heading ?? headingTo(at, middle), size);
    this.cars.push({
      id: `${bike ? 'krad' : 'streife'}-${++this.count}`, mover, y: this.w.standAt(at.x, at.z) ?? 0, glimpse: new Glimpse(),
      plan: 0, aim: { x: Infinity, z: Infinity }, look: this.count % 2 ? 'young' : 'older', aboard: true, bike, home, block,
    });
  }

  private gone(c: Car, q: Quarry, o: Orders): boolean {
    const d = apart(c.mover, q);
    const home = apart(c.mover, c.home);
    return o.mode === 'leave' && c.aboard && ((home < 15 && d > 40) || (d > 180 && !c.glimpse.seen && home < 60));
  }

  /** The choke point he is heading for: 60 to 300 m ahead, nearest first. */
  private chokeAhead(q: Quarry): Choke | null {
    let best: Choke | null = null;
    let bestD = 300;
    for (const c of this.chokes) {
      const d = apart(c, q);
      const off = Math.abs(angle(headingTo(q, c) - q.heading));
      if (d > 60 && d < bestD && off < 1.2) {
        best = c;
        bestD = d;
      }
    }
    return best;
  }

  // ---------------------------------------------------------------- driving
  private drive(dt: number, c: Car, q: Quarry, o: Orders): void {
    const m = c.mover;
    c.plan -= dt;
    const d = apart(q, m);
    const goal = this.goalOf(c, q, o, d);
    const standing = !c.aboard; // the officer is out: the car waits for him
    if (goal && !standing && c.plan <= 0 && apart(goal, c.aim) > (d < 60 ? 3 : 10)) {
      c.plan = d < 60 ? 0.7 : 1.5;
      const straight = goal.direct && d < 45 && this.sees(m, c.y + EYE.car, q, 1.1);
      const way = straight ? null : this.w.roads.route({ x: m.x, z: m.z }, goal, { for: c.bike ? 'foot' : 'car' });
      // noted only when there is a way, or it would never ask again
      const took = (): void => void (c.aim = { x: goal.x, z: goal.z });
      if (straight) took(), m.follow([{ x: m.x, z: m.z, y: m.y }, { x: goal.x, z: goal.z, y: m.y }], 0);
      // a way that begins somewhere else would lead across the gardens: keep the old one
      else if (way && way.points.length > 1 && (way.startGap < 14 || !m.remaining)) took(), m.follow(way.points);
    }
    const fast = o.mode === 'chase' ? Math.min(33, Math.max(c.bike ? 12 : 19, q.speed * 1.15 + 2)) : o.mode === 'search' || o.mode === 'go' ? 14 : 11;
    const room = Math.min(this.room(c, q), this.roomToPeople(c));
    m.update(dt, { cruise: standing ? 0 : fast, room: standing ? 0 : room, wide: c.look === 'young' && !c.bike });
    c.y = m.y ?? this.w.body.floorAt(m.x, m.z, c.y) ?? this.w.standAt(m.x, m.z) ?? c.y;
    if (c.aboard && !c.bike && this.steps(c, q, o, d)) this.getOut(c);
  }

  /** An officer without a car goes home on foot, and is out of the game when nobody can see him. */
  private walkedOff(f: Officer, q: Quarry): boolean {
    const m = f.mover;
    const d = apart(m, q);
    return d > 120 || (d > 45 && !this.sees(m, f.y + EYE.foot, q, 1.4));
  }

  private goalOf(c: Car, q: Quarry, o: Orders, d: number): XZ & { direct?: boolean } | null {
    if (o.mode === 'leave') return c.home;
    if (c.block) return c.block;
    if (o.mode === 'chase' || o.mode === 'watch') {
      if (!c.glimpse.seen && this.met && !this.anyoneSees()) return o.at;
      if (!q.inVehicle || o.mode === 'watch') {
        if (d < 14) return c.mover.speed > 0.3 ? { x: c.mover.x, z: c.mover.z } : null;
        return { x: q.x, z: q.z, direct: true };
      }
      // the first stays behind him, the next one stops in front of his nose
      const front = this.cars.filter((k) => !k.bike && !k.block).indexOf(c) % 2 === 1 && q.speed < 8;
      const s = front ? 7 : -6;
      return { x: q.x - Math.sin(q.heading) * s, z: q.z - Math.cos(q.heading) * s, direct: true };
    }
    if (o.mode === 'go' && !c.mover.arrived) return o.at;
    // search and patrol: from one road spot to the next
    if (c.mover.remaining > 6 && c.aim.x < Infinity) return c.aim;
    const p = this.somewhere(o.at, (u) => o.radius * Math.sqrt(u));
    const spot = this.w.roads.nearestRoad(p.x, p.z, { for: c.bike ? 'foot' : 'car', maxDistance: 120 });
    return spot && { x: spot.x, z: spot.z };
  }

  /** Free metres in front of the bumper: the player, his car, the colleagues. Nobody is ever run into. */
  private room(c: Car, q: Quarry): number {
    const m = c.mover;
    const nose = c.bike ? 1.1 : 2.35;
    const [fx, fz] = [-Math.sin(m.heading) * m.gear, -Math.cos(m.heading) * m.gear];
    let room = 100;
    const check = (x: number, z: number, along: number, side: number, gap: number, ahead: number): void => {
      const f = (x - m.x) * fx + (z - m.z) * fz;
      const s = Math.abs((x - m.x) * -fz + (z - m.z) * fx);
      if (s > side || f < -nose - 0.3) return;
      room = Math.min(room, Math.max(0, f - nose - along - gap) + ahead);
    };
    if (Math.abs(q.y - c.y) < 3) {
      const away = -Math.sin(q.heading) * fx - Math.cos(q.heading) * fz;
      const ahead = away > 0.5 ? (q.speed * away) ** 2 / 14 : 0;
      if (q.inVehicle) check(q.x, q.z, 1 + 1.3 * Math.abs(away), 2.6, 0.9, ahead);
      else check(q.x, q.z, 0.4, 2, 2.2, 0);
    }
    for (const k of this.cars) if (k !== c && Math.abs(k.y - c.y) < 3) check(k.mover.x, k.mover.z, 2.2, 2.2, 1.2, k.mover.speed ** 2 / 14);
    for (const f of this.officers) if (Math.abs(f.y - c.y) < 3) check(f.mover.x, f.mover.z, 0.4, 1.6, 1.2, 0);
    return room;
  }

  /** The same to people in the streets. Too near for the brakes: he stands at once. */
  private roomToPeople(c: Car): number {
    const m = c.mover;
    const [nose, side] = c.bike ? [1.1, 0.75] : [2.35, 1.3];
    const [fx, fz] = [-Math.sin(m.heading) * m.gear, -Math.cos(m.heading) * m.gear];
    let room = 100;
    for (const p of this.people) {
      const [dx, dz] = [p.x - m.x, p.z - m.z];
      const f = dx * fx + dz * fz;
      if (f < -nose || f > 60 || Math.abs(dz * fx - dx * fz) > side || (p.y !== undefined && Math.abs(p.y - c.y) > 2.5)) continue;
      room = Math.min(room, Math.max(0, f - nose - 0.4));
      if (f - nose - 0.4 < m.speed * 0.05) m.speed = 0;
    }
    return Math.max(0, room - 0.8);
  }

  private steps(c: Car, q: Quarry, o: Orders, d: number): boolean {
    if (c.mover.speed > 0.5) return false;
    if (c.block) return apart(c.mover, c.block) < 8 && o.mode !== 'leave';
    if (o.mode === 'chase') return !q.inVehicle && this.anyoneSees() && (d < 35 || c.mover.arrived);
    if (o.mode === 'watch') return !q.inVehicle && d < 20;
    return (o.mode === 'search' || o.mode === 'go') && c.mover.arrived && this.officers.length < 2 && apart(c.mover, o.at) < o.radius + 30;
  }

  private getOut(c: Car, at?: XZ): void {
    c.aboard = false;
    const h = c.mover.heading;
    const mover = new FootMover(at?.x ?? c.mover.x - Math.cos(h) * 1.6, at?.z ?? c.mover.z + Math.sin(h) * 1.6, h, c.look);
    this.officers.push({ id: `${c.id}-zu-fuss`, mover, y: c.y, glimpse: new Glimpse(), car: c, aim: null });
  }

  // ---------------------------------------------------------------- on foot
  private walk(dt: number, f: Officer, q: Quarry, o: Orders): void {
    const m = f.mover;
    const d = apart(q, m);
    const toCar = apart(f.car.mover, m);
    let goal: XZ | null = null;
    let speed: number = OFFICER.walk;
    let near = 0.6;
    const back = (): void => {
      if (f.car.stolen) {
        [goal, speed, near] = [f.car.home, 2.2, 2];
        return;
      }
      goal = f.car.mover;
      near = 1.9;
      speed = this.blue ? m.running : 2.2;
      if (toCar < 2.3) f.car.aboard = true;
    };
    if (f.car.block && !f.car.stolen && o.mode !== 'leave') return m.update(dt, null, 0, 1, this.free(f), () => null);
    if (o.mode === 'leave' || o.mode === 'patrol') back();
    else if (o.mode === 'watch') {
      if (q.inVehicle || d > 45) back();
      else [goal, near] = [q, 5];
    } else if (o.mode === 'chase') {
      if ((q.inVehicle && !(q.speed < 2 && d < 12)) || d > 70) back();
      else if (this.anyoneSees()) [goal, speed, near] = [q, m.running, q.inVehicle ? 2.6 : 1.1];
      else [goal, speed] = [o.at, m.running];
    } else if (apart(f.car.mover, o.at) > o.radius + 60) back(); // seen somewhere else: drive there
    else {
      // search: on foot round the last known place, back when they leave
      if (!f.aim || apart(f.aim, m) < 2) f.aim = this.somewhere(o.at, (u) => Math.min(o.radius, 25) * u);
      goal = f.aim;
      speed = 2.6;
    }
    m.update(dt, goal, speed, near, this.free(f), (a, b) => this.footWay(a, b));
    f.y = this.w.body.floorAt(m.x, m.z, f.y) ?? this.w.standAt(m.x, m.z) ?? f.y;
  }

  private free(f: { y: number }): Free {
    return (ax, az, bx, bz) => {
      if (Math.hypot(bx - ax, bz - az) > 60) return false;
      const y1 = this.w.body.floorAt(bx, bz, f.y);
      return y1 !== null && Math.abs(y1 - f.y) < Math.max(1.2, Math.hypot(bx - ax, bz - az) * 0.6) && this.w.body.walks({ x: ax, y: f.y + 0.9, z: az }, { x: bx, y: y1 + 0.9, z: bz });
    };
  }

  private footWay(a: XZ, b: XZ): readonly WayPoint[] | null {
    return this.w.roads.route(a, b, { for: 'foot' })?.points ?? null;
  }

  // ---------------------------------------------------------------- the helicopter: it only shows where he is
  private fly(dt: number, q: Quarry, o: Orders): void {
    if (o.sky && !this.sky && this.entries.length) {
      const e = this.entryFor(q);
      const y = (this.w.standAt(q.x, q.z) ?? q.y) + LIMITS.hoverHeight;
      this.sky = { x: e.x, y, z: e.z, heading: 0, light: { x: e.x, y: q.y, z: e.z, on: false }, glimpse: new Glimpse(), wait: 10, aim: o.at, leaving: false };
    }
    const s = this.sky;
    if (!s) return;
    s.leaving = !o.sky;
    s.wait -= dt; // heard before it is there
    if (!s.leaving && s.wait > 0) return;
    const over = s.leaving ? (this.entries[0] ?? { x: s.x, z: s.z }) : s.glimpse.seen ? q : o.at;
    const far = apart(over, s);
    const v = Math.min(22, Math.max(0, far - 18));
    s.heading = turned(s.heading, headingTo(s, over), Math.min(1, dt));
    if (far > 1) {
      s.x += ((over.x - s.x) / far) * v * dt;
      s.z += ((over.z - s.z) / far) * v * dt;
    }
    if (s.leaving && far < 40) this.sky = null;
    const l = s.light;
    l.on = !s.leaving && apart(s, o.at) < 120;
    if (!l.on) {
      [l.x, l.z] = [s.x, s.z];
      return;
    }
    if (apart(s.aim, l) < 2) s.aim = this.somewhere(o.at, (u) => o.radius * 0.6 * u);
    const to = s.glimpse.seen ? q : s.aim;
    const dl = apart(to, l);
    const step = Math.min(dl, LIMITS.lightSpeed * dt);
    if (dl > 0.01) {
      l.x += ((to.x - l.x) / dl) * step;
      l.z += ((to.z - l.z) / dl) * step;
    }
    l.y = this.w.standAt(l.x, l.z) ?? l.y;
  }

  // ---------------------------------------------------------------- eyes
  /** Nothing solid between eyes at this height and him, so many metres above his feet. */
  private sees(eye: XZ, y: number, q: Quarry, up: number): boolean {
    return this.w.body.sees({ x: eye.x, y, z: eye.z }, { x: q.x, y: q.y + up, z: q.z });
  }

  private look(q: Quarry): void {
    const eyes = (e: Car | Officer, kind: 'car' | 'foot'): void => {
      const share = q.hidden ? null : inView(e.mover, kind, q, this.conditions);
      e.glimpse.update(LIMITS.sight, share !== null && this.sees(e.mover, e.y + EYE[kind], q, q.inVehicle ? 1.1 : 1.4) ? share : null, this.keen);
    };
    for (const c of this.cars) {
      if (c.aboard) eyes(c, 'car');
      else c.glimpse.update(LIMITS.sight, null);
    }
    for (const f of this.officers) eyes(f, 'foot');
    const s = this.sky;
    if (s) {
      const inLight = s.light.on && !q.hidden && apart(q, s.light) < LIMITS.light && !this.w.body.underRoof({ x: q.x, y: q.y + 1.8, z: q.z });
      s.glimpse.update(LIMITS.sight, inLight ? 0.3 : null);
    }
  }

  private anyoneSees(): boolean {
    return this.cars.some((c) => c.glimpse.seen) || this.officers.some((f) => f.glimpse.seen) || !!this.sky?.glimpse.seen;
  }

  // ---------------------------------------------------------------- what it adds up to
  private report(dt: number, q: Quarry, o: Orders): Report {
    let distance = Infinity;
    let boxed = false;
    let contact = false;
    let there = false;
    let tail = false;
    for (const c of this.cars) {
      const m = c.mover;
      const d = apart(m, q);
      if (c.glimpse.seen) distance = Math.min(distance, d);
      const away = apart(m, o.at);
      // or as near as a road leads: he may be in a yard or a park
      if (away < 25 || (away < 150 && m.arrived && c.aim.x < Infinity)) there = true;
      const level = Math.abs(c.y - q.y) < 2.5;
      if (level && d < LIMITS.box && m.speed < 3 && (c.glimpse.seen || !c.aboard)) boxed = true;
      if (level && c.glimpse.seen && d < 15 && q.speed < 11 && Math.abs(angle(headingTo(m, q) - q.heading)) < 0.5) tail = true;
      if (level && q.inVehicle && !c.bike && this.before && touches(q, m) && this.before.speed > 1.5) contact = true;
    }
    let grabbed = false;
    for (const f of this.officers) {
      const d = apart(f.mover, q);
      if (f.glimpse.seen) distance = Math.min(distance, d);
      if (apart(f.mover, o.at) < 25) there = true;
      if (Math.abs(f.y - q.y) < 1.5 && f.glimpse.seen) {
        if (d < LIMITS.hold) grabbed = true;
        if (d < 4) boxed = true;
      }
    }
    for (const c of this.cars) if (c.bike && c.glimpse.seen && !q.inVehicle && apart(c.mover, q) < 3.4) grabbed = true;
    const seen = this.anyoneSees();
    if (seen || there) this.met = true;
    this.behind = tail ? this.behind + dt : 0;
    this.before = { ...q };
    return {
      seen, distance, behind: this.behind, contact, there,
      held: o.mode === 'chase' && !q.hidden && (q.inVehicle ? boxed && q.speed < 2 : grabbed),
      coming: o.mode === 'chase' && !this.met && this.out > 0,
    };
  }
}

/** Do two cars (4.5 × 1.9 m) touch? Corners of one in the other, a hand's breadth of play. */
export function touches(a: Pose, b: Pose): boolean {
  const [hx, hz] = [1.0, 2.35];
  const inside = (p: Pose, o: Pose): boolean => {
    const [s, c] = [Math.sin(p.heading), Math.cos(p.heading)];
    const [os, oc] = [Math.sin(o.heading), Math.cos(o.heading)];
    for (const [u, v] of [[hx, hz], [hx, -hz], [-hx, hz], [-hx, -hz], [hx, 0], [-hx, 0]] as const) {
      const x = p.x + c * u + s * v - o.x;
      const z = p.z - s * u + c * v - o.z;
      if (Math.abs(x * oc - z * os) < hx && Math.abs(x * os + z * oc) < hz) return true;
    }
    return false;
  };
  return apart(a, b) < 5.2 && (inside(a, b) || inside(b, a));
}
