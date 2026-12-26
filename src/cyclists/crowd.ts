// The cyclists round the player: who comes, who goes, and what happens when the player's car gets too
// close. They ride in the simulation of the traffic (src/traffic/sim.ts). No three.js in here.
import type { BoxCollision, GroundAt } from '../core/types';
import type { Quality, Zone } from '../people/mix';
import { TrafficSim, Vehicle, boxDistance, type Body, type Person, type Surroundings } from '../traffic/sim';
import { Fall } from './fall';
import { fullness, pickRider, type RiderKind } from './kinds';
import { comesAt, quiet, threatFrom, type Threat } from './threat';
import type { CycleWays } from './ways';

/** Never more than this, whatever the place and the hour. */
export const MOST: Record<Quality, number> = { low: 5, medium: 8, high: 12 };
/** Metres: nobody appears nearer, farther, or stays beyond. */
const NEAR = 35;
const RING = 140;
const GONE = 175;
/** Free way round a new one, metres. */
const ROOM = 9;
/** The player was moved this far at once: everybody anew. */
const JUMP = 60;

const WORDS = [
  'Ey, Augen auf im Straßenverkehr!',
  'Sag mal, hast du den Lappen im Lotto gewonnen?',
  'Hallo?! Ich hab hier auch ’ne Spur!',
  'Bist du bekloppt? Mein schönes Rad!',
  'Junge, die Bremse ist das in der Mitte!',
  'Dat gibt’s doch nich! Pass doch auf!',
];

export interface Rider {
  id: number;
  v: Vehicle;
  kind: RiderKind;
  /** Figure and its other clothes. */
  look: string;
  variant: number;
  fall: Fall | null;
  /** Bells heard so far. */
  heard: number;
  solid: boolean;
}

export interface CrowdContext {
  sim: TrafficSim;
  ways: CycleWays;
  groundAt: GroundAt;
  quality(): Quality;
  zoneAt(x: number, z: number): Zone;
  /** Is the detailed world there? */
  isLoaded(x: number, z: number): boolean;
  /** Is it known what stands on the ways there? Before that nobody is put on them at once. */
  settled?(x: number, z: number): boolean;
  sees(x: number, z: number): boolean;
  /** Can somebody stand there? */
  open(x: number, z: number): boolean;
  solid(id: string, boxes: readonly BoxCollision[]): void;
  onRing?(r: Rider): void;
  /** He is off his bicycle because of a car, once per fall; `own` = the player's, not a rival's. */
  onFall?(r: Rider, own: boolean): void;
  onScold?(r: Rider, words: string): void;
  random?: () => number;
  /** Is somebody on foot, other than a rider, this near to a place? */
  walkerAt?(x: number, z: number, radius: number): boolean;
}

export class Crowd {
  readonly riders: Rider[] = [];
  readonly count = { falls: 0, back: 0, stood: 0 };
  /** Hour of the day, 0 to 24. The picture shows an afternoon. */
  hour = 15.5;
  /** Share of the usual riders that the weather lets out, 0 to 1. */
  share = 1;
  /** The streets round the player have been filled at once. */
  private filled = false;
  private wait = 0;
  private at: { x: number; z: number } | null = null;
  private random: () => number;
  private words = 0;

  constructor(private c: CrowdContext) {
    this.random = c.random ?? Math.random;
  }

  wanted(x: number, z: number): number {
    return Math.min(MOST[this.c.quality()], Math.round(MOST[this.c.quality()] * fullness(this.c.zoneAt(x, z), this.hour) * this.share));
  }

  /** People beside their bicycles, for others to brake for. */
  near(x: number, z: number, radius: number): Person[] {
    return this.riders.filter((r) => r.fall && Math.hypot(r.fall.x - x, r.fall.z - z) < radius).map((r) => ({ x: r.fall!.x, y: r.v.y, z: r.fall!.z, radius: r.fall!.still ? 0.9 : 0.35, rider: r.v.id }));
  }

  /** Whose bicycle this is, for somebody who wants to take it (src/traffic/taken.ts). `at` = he stands beside it; null = not now. */
  rider(id: number): { look: string; at: { x: number; z: number; heading: number } | null } | null {
    const r = this.riders.find((k) => k.id === id);
    if (!r || (r.fall && r.fall.phase !== 'scold' && r.fall.phase !== 'walk')) return null;
    return { look: r.look, at: r.fall && { x: r.fall.x, z: r.fall.z, heading: r.fall.heading } };
  }

  /** His bicycle is gone: he is no cyclist any more. */
  lose(id: number): void {
    const r = this.riders.find((k) => k.id === id);
    if (r) this.leave(r);
  }

  /** After the simulation moved. `car` = the vehicle the player drives; `others` = whatever else stands about; `rivals` = cars that race. */
  update(dt: number, me: { x: number; z: number }, car: Body | null, others: Pick<Surroundings, 'bodies' | 'people'> = { bodies: [], people: [] }, rivals: readonly Body[] = []): void {
    const cars = car ? [car, ...rivals] : rivals;
    const { sim } = this.c;
    const jumped = this.at !== null && Math.hypot(me.x - this.at.x, me.z - this.at.z) > JUMP;
    if (jumped) this.filled = false;
    this.at = { x: me.x, z: me.z };
    for (const r of [...this.riders]) if (jumped || !sim.vehicles.includes(r.v)) this.leave(r);
    for (const r of this.riders) {
      this.step(r, dt, cars, car);
      if (r.v.rung === r.heard) continue;
      r.heard = r.v.rung;
      this.c.onRing?.(r);
    }
    const wanted = this.wanted(me.x, me.z);
    this.remove(me, wanted);
    if (!this.filled && (this.c.settled?.(me.x, me.z) ?? true)) {
      this.filled = true;
      for (let i = 0; i < wanted * 12 && this.riders.length < wanted; i++) this.come(me, others, true);
    }
    this.wait -= dt;
    if (this.wait <= 0 && this.riders.length < wanted) {
      this.wait = 0.4;
      this.come(me, others, false);
    }
  }

  // ---------------------------------------------------------------- coming and going
  private come(me: { x: number; z: number }, others: Pick<Surroundings, 'bodies' | 'people'>, atOnce: boolean): void {
    const { sim, ways, sees, isLoaded, groundAt, zoneAt } = this.c;
    const weight = (e: { len: number; traffic: number; ax: number; az: number }): number => e.len * e.traffic * (zoneAt(e.ax, e.az) === 'school' ? 1 + 2 * fullness('school', this.hour) : 1);
    const pool = ways.edges.filter((e) => !e.exit && !e.unsure && Math.hypot((e.ax + e.bx) / 2 - me.x, (e.az + e.bz) / 2 - me.z) < RING + e.len / 2);
    if (!pool.length) return;
    let pick = this.random() * pool.reduce((n, e) => n + weight(e), 0);
    const e = pool.find((k) => (pick -= weight(k)) <= 0) ?? pool[0]!;
    const path = ways.path(e, this.random() * e.len * 0.9);
    const p = path.points[0]!;
    const d = Math.hypot(p.x - me.x, p.z - me.z);
    if (d < (atOnce ? 15 : NEAR) || d > RING || !isLoaded(p.x, p.z) || (!atOnce && sees(p.x, p.z))) return;
    const busy = [...sim.vehicles.flatMap((v) => v.boxes()), ...others.bodies];
    if (busy.some((b) => boxDistance(b, p.x, p.z) < ROOM) || others.people.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 6)) return;
    const env: Surroundings = { x: me.x, z: me.z, budget: 0, people: [], bodies: [], sees: atOnce ? () => false : sees };
    sim.plan({ path, s: 0, service: null }, env);
    if (path.length < 6 || !(path.last.exit || path.last.next.some((n) => !n.unsure))) return; // the way on is not loaded yet
    const kind = pickRider(zoneAt(p.x, p.z), this.hour, this.random);
    const any = <T>(list: readonly T[]): T => list[Math.min(list.length - 1, Math.floor(this.random() * list.length))]!;
    const v = new Vehicle(kind, path, kind.front + kind.rear, any(kind.colours));
    v.cruise = kind.pace[0] + (kind.pace[1] - kind.pace[0]) * this.random();
    v.place(0, groundAt);
    if (!isLoaded(v.x, v.z)) return;
    v.v = Math.min(v.cruise, path.points[0]!.speed, path.points[1]!.speed) * 0.8;
    sim.enter(v);
    this.riders.push({ id: v.id, v, kind, look: any(kind.looks), variant: Math.floor(this.random() * 4), fall: null, heard: 0, solid: false });
  }

  private remove(me: { x: number; z: number }, wanted: number): void {
    const { isLoaded, sees } = this.c;
    for (let i = this.riders.length - 1; i >= 0; i--) {
      const r = this.riders[i]!;
      const { v } = r;
      const d = Math.hypot(v.x - me.x, v.z - me.z);
      if (!isLoaded(v.x, v.z) || d > GONE + 60) {
        this.leave(r);
        continue;
      }
      const over = this.riders.length > MOST[this.c.quality()];
      const atEnd = v.path.last.exit && v.path.length - v.s - v.nose < 3;
      if (!over && (r.fall || d < 25 || sees(v.x, v.z))) continue;
      if (over || atEnd || d > GONE || v.waited > 60 || this.riders.length > wanted) this.leave(r);
    }
  }

  private leave(r: Rider): void {
    this.firm(r, []);
    this.c.sim.leave(r.v);
    const i = this.riders.indexOf(r);
    if (i >= 0) this.riders.splice(i, 1);
  }

  // ---------------------------------------------------------------- the player's car, and rivals
  private step(r: Rider, dt: number, cars: readonly Body[], own: Body | null): void {
    const { v } = r;
    if (!r.fall) {
      const bike = v.body();
      for (const car of cars) {
        const threat = threatFrom(car, bike);
        if (threat) this.jump(r, threat, car, car === own);
        if (r.fall) break;
      }
      if (!r.fall) return;
    }
    const f = r.fall;
    for (const car of cars) {
      if (f.phase !== 'walk' && f.phase !== 'mount') break;
      const t = comesAt(car, f.x, f.z);
      const way = t && this.wayOut(v, f.x, f.z, t);
      if (way) f.dodge(way.dx, way.dz, way.metres);
    }
    f.update(dt, v, cars.every((car) => quiet(car, f.x, f.z) && quiet(car, v.x, v.z)) && !this.walkerAhead(f, v), this.c.open);
    this.firm(r, f.still ? cars : []);
    if (f.scolds) this.c.onScold?.(r, WORDS[this.words++ % WORDS.length]!);
    if (f.phase !== 'riding') return;
    this.firm(r, []);
    r.fall = null;
    v.fallen = false;
    v.wish = 0;
    v.waited = 0;
    this.count.back++;
  }

  /** On his way back to the bicycle: somebody in front of him? */
  private walkerAhead(f: Fall, v: Vehicle): boolean {
    if (f.phase !== 'walk' || !this.c.walkerAt) return false;
    const d = Math.hypot(v.x - f.x, v.z - f.z) || 1;
    return this.c.walkerAt(f.x + ((v.x - f.x) / d) * 0.4, f.z + ((v.z - f.z) / d) * 0.4, 0.5);
  }

  private jump(r: Rider, t: Threat, car: Body, own: boolean): void {
    const { v } = r;
    const way = this.wayOut(v, v.x, v.z, t);
    if (!way) {
      // walls on both sides: he stays, and the car meets something solid and stops
      this.count.stood++;
      return;
    }
    this.count.falls++;
    // to the right of the bicycle, or to its left
    const side = way.dx * Math.cos(v.heading) - way.dz * Math.sin(v.heading) >= 0 ? 1 : -1;
    // already touched: he starts beside the car, not under it
    const out = Math.max(0, 0.35 - boxDistance(car, v.x, v.z));
    r.fall = new Fall(v.x + way.dx * out, v.z + way.dz * out, way.dx, way.dz, way.metres, side);
    v.fallen = true;
    v.v = 0;
    v.wish = v.side + side * 0.9;
    this.c.onFall?.(r, own);
  }

  /** To the nearer side if there is free ground, else to the other. */
  private wayOut(own: Vehicle, x: number, z: number, t: Threat): { dx: number; dz: number; metres: number } | null {
    const free = (dx: number, dz: number, metres: number): boolean => {
      for (let m = 0.4; m < metres + 0.4; m += 0.4) {
        const [px, pz] = [x + dx * Math.min(m, metres), z + dz * Math.min(m, metres)];
        if (!this.c.open(px, pz) || this.c.sim.vehicles.some((o) => o !== own && o.boxes().some((b) => boxDistance(b, px, pz) < 0.4))) return false;
      }
      return true;
    };
    if (free(t.dx, t.dz, t.metres)) return t;
    return free(-t.dx, -t.dz, t.otherMetres) ? { dx: -t.dx, dz: -t.dz, metres: t.otherMetres } : null;
  }

  /** While he sits on the ground no car gets at him. Never inside the car: that would throw it into the air. */
  private firm(r: Rider, cars: readonly Body[]): void {
    const f = r.fall;
    if (!cars.length || f === null) {
      if (r.solid) this.c.solid(`cyclist ${r.id}`, []);
      r.solid = false;
      return;
    }
    if (r.solid || cars.some((car) => boxDistance(car, f.x, f.z) < 0.6)) return;
    r.solid = true;
    const y = this.c.groundAt(f.x, f.z) ?? r.v.y;
    this.c.solid(`cyclist ${r.id}`, [{ x: f.x, z: f.z, y0: y - 0.3, y1: y + 1.6, hx: 0.4, hz: 0.4, rotation: f.heading, sort: 'person' }]);
  }
}
