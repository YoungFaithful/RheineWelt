// Somebody takes a vehicle out of the street — car, van, bus, bicycle or patrol car: which one can be
// taken, handing it over, the driver who gets out, and who saw it. Knows nothing of what happens to the car afterwards.
import type { Events } from '../core/events';
import type { Vec3 } from '../core/types';
import type { MovingBox } from '../people/sense';
import { kindOfModel, plateFor, type TakenCar } from '../player/parked';
import { G_BUILDING, type Physics } from '../player/physics';
import type { TrafficBodies } from './bodies';
import { patrolSize } from './street';
import { boxDistance, type Body, type TrafficSim, type Vehicle } from './sim';

export type DoorSide = 'left' | 'right';
/** What it is, for whoever speaks of it. */
export type Sort = 'car' | 'van' | 'lorry' | 'taxi' | 'bus' | 'patrol' | 'motorbike' | 'moped' | 'bicycle';
export type Witness = 'driver' | 'walker' | 'officer';

interface Placed extends Vec3 {
  heading: number;
}

/** Placed: middle of the car on the ground. */
export interface Takeable extends Placed {
  /** `traffic <n>`, n = `Vehicle.id`: the same name src/crash/ gives it (`crash.adopt`); `patrol <id of the unit>` for the police. */
  id: string;
  type: Sort;
  /** m/s. */
  speed: number;
  /** Where the driver gets out. */
  doorSide: DoorSide;
}

/** The walkers, as far as they are needed here. */
export interface Bystanders {
  list: readonly (Placed & { mode: string })[];
  /** Could somebody stand there, clear of everything? */
  room(x: number, z: number, y: number, boxes: readonly MovingBox[]): boolean;
  /** Somebody gets out of a car there. */
  getOut(at: Placed, who?: { look?: string; walks?: boolean }): void;
}

/** The cyclists (src/cyclists/): who sits on a bicycle, and taking it from him. */
export interface Riders {
  /** null = he lies or sits on the ground, or gets on just now: nobody takes it then. `at` = where he stands, if he is off it. */
  rider(id: number): { look: string; at: { x: number; z: number; heading: number } | null } | null;
  /** The bicycle is gone, and he is no longer a cyclist. */
  lose(id: number): void;
}

/** The police (src/game/blaulicht/). */
export interface Patrol {
  units: readonly (Placed & { id: string; kind: string; speed: number })[];
  /** Whoever sits in it gets out at this place and stays an officer. False = it drives, or is not there any more. */
  take(id: string, at: { x: number; z: number }): boolean;
}

/** Up to this speed a car can be taken, m/s. */
export const SLOW = 10 / 3.6;
const SIGHT = 40;
/** A patrol car only when it stands. */
const STANDS = 0.3;
/** Seconds the place of the car stays taken, until somebody has put another one there. */
const GHOST = 1;

/** Those that are always painted alike: ivory and white. */
const PAINTED: Readonly<Record<string, string>> = { car_taxi: '#e6dbb9', van_delivery: '#eeeeea', bus_12m: '#b9bcc0', bus_18m: '#b9bcc0', streifenwagen: '#eef0ec', polizeikrad: '#eef0ec' };
const SORTS: Readonly<Record<string, Sort>> = { car_van_a: 'van', van_delivery: 'van', car_taxi: 'taxi', bus_12m: 'bus', bus_18m: 'bus', lorry: 'lorry', moped: 'moped', motorbike: 'motorbike' };

const SWEARS: Readonly<Record<'car' | 'bus' | 'bicycle' | 'bike' | 'patrol', readonly string[]>> = {
  car: [
    'Ey! Das ist meiner!',
    'Geht’s noch?! Komm sofort zurück!',
    'Der ist nicht mal abbezahlt, du Penner!',
    'Da hinten liegt noch mein Mittagessen drin!',
    'Ich ruf die Polizei! Wo ist mein Handy? Im Auto!',
    'Bist du bekloppt? Ich steh hier an der Ampel!',
    'Dat gibt’s doch nich! Mein Auto!',
  ],
  bus: ['He! Das ist ein Linienbus!', 'Und wer fährt jetzt meine Linie?!', 'Fahrschein haste auch keinen, wa?', 'Komm zurück, ich hab Dienst bis acht!'],
  bicycle: ['Mein Rad! Halt den fest!', 'Das ist geliehen, du Vogel!', 'Ey! Da is noch mein Schloss dran!', 'Super. Dann lauf ich halt.'],
  bike: ['Runter da! Das ist meine Maschine!', 'Du hast ja nicht mal einen Helm auf!', 'Die ist noch nicht eingefahren, du Vogel!', 'Ey! Komm zurück mit der Kiste!'],
  patrol: ['Halt! Das ist ein Dienstfahrzeug!', 'Das glaubt mir auf der Wache keiner …', 'Stehen bleiben! Und zwar MIT dem Wagen!'],
};

interface Context {
  sim: TrafficSim;
  bodies: TrafficBodies;
  physics: Physics;
  groundAt(x: number, z: number): number | null;
  /** All other vehicles: the player's, the police, rivals. */
  others(): readonly Body[];
  player(): { x: number; z: number; onFoot: boolean };
}

export interface Links {
  events?: Events;
  walkers?(): Bystanders | null;
  riders?(): Riders | null;
  patrol?(): Patrol | null;
  /** The bus of this line is away: another one has to come. */
  busGone?(v: Vehicle): void;
}

const idOf = (v: Vehicle): string => `traffic ${v.id}`;

/** One that can be taken, whoever moves it. */
interface Found extends Omit<Takeable, 'doorSide'> {
  /** Name in the vehicle pack. */
  model: string;
  colour: string | null;
  box: Body & { y: number };
  look?: string;
  /** Line and destination of a bus. */
  bus?: { line: string; to?: string };
  /** Where the driver stands already. */
  off?: { x: number; z: number; heading: number };
  away(at: { x: number; z: number }): boolean;
}

/** Where the driver may stand: metres ahead of the middle, best first, and metres from the side. */
const PLACES: Readonly<Record<'car' | 'lorry' | 'bus' | 'cycle', { ahead: readonly number[]; beside: number; least: number }>> = {
  car: { ahead: [0.2, -0.7, 1.1, -1.6], beside: 0.65, least: 0.97 }, // the player's catalogue has wider cars
  lorry: { ahead: [2.9, 2.2, 3.5, -0.5], beside: 0.7, least: 0 },
  bus: { ahead: [4.4, 3.4, 5.2, 0.4], beside: 0.7, least: 0 },
  cycle: { ahead: [0, -0.5, 0.5], beside: 0.5, least: 0 },
};

export class Taking {
  links: Links = {};
  /** Places of cars just taken, for people and traffic. */
  readonly ghosts: { body: Body & { y: number }; left: number }[] = [];
  private words = 0;
  private thrown = new WeakSet<Vehicle>();

  constructor(private c: Context) {}

  private found(v: Vehicle): Found | null {
    if (v.kind.rail || v.tipped || v.v > SLOW) return null; // trams and trains never
    const rider = v.kind.bicycle ? this.links.riders?.()?.rider(v.id) : undefined;
    if (v.kind.bicycle && !rider) return null;
    return {
      id: idOf(v), type: v.kind.bicycle ? 'bicycle' : (SORTS[v.kind.id] ?? 'car'), model: v.kind.bicycle ? 'bicycle_city' : v.kind.id, colour: v.colour,
      x: v.x, y: v.y, z: v.z, heading: v.heading, speed: v.v, box: { ...v.body(), y: v.y }, look: rider?.look, ...(v.service && { bus: { line: v.service.line, ...(v.service.to && { to: v.service.to }) } }), off: rider?.at ?? undefined,
      away: () => {
        this.c.bodies.drop(v);
        if (rider) this.links.riders!()!.lose(v.id);
        else this.c.sim.leave(v);
        if (v.service) this.links.busGone?.(v);
        return true;
      },
    };
  }

  private *all(): Generator<Found> {
    for (const v of this.c.sim.vehicles) {
      if (v.guided) continue; // on the motorway nobody gets out
      const f = this.found(v);
      if (f) yield f;
    }
    const patrol = this.links.patrol?.();
    for (const u of patrol?.units ?? []) {
      if (u.kind === 'foot' || u.kind === 'sky' || Math.abs(u.speed) > STANDS) continue;
      const bike = u.kind === 'bike';
      const { x, y, z, heading } = u;
      yield {
        id: `patrol ${u.id}`, type: bike ? 'motorbike' : 'patrol', model: bike ? 'polizeikrad' : 'streifenwagen', colour: null, x, y, z, heading, speed: 0,
        box: { x, y, z, heading, speed: 0, ...patrolSize(bike) }, away: (at) => patrol!.take(u.id, at),
      };
    }
  }

  takeable(x: number, z: number, r: number): Takeable[] {
    const list: (Takeable & { far: number })[] = [];
    for (const f of this.all()) {
      const far = boxDistance(f.box, x, z);
      if (far > r) continue;
      const out = this.door(f);
      if (out) list.push({ far, id: f.id, type: f.type, x: f.x, y: f.y, z: f.z, heading: f.heading, speed: f.speed, doorSide: out.side });
    }
    return list.sort((a, b) => a.far - b.far).map(({ far: _, ...k }) => k); // the nearest first: that is the one offered
  }

  take(id: string): TakenCar | null {
    let f: Found | null = null;
    for (const k of this.all()) if (k.id === id) f = k;
    const out = f && this.door(f);
    if (!f || !out || !f.away(out)) return null;
    this.ghosts.push({ body: { ...f.box, speed: 0 }, left: GHOST });
    const { events, walkers } = this.links;
    const people = walkers?.();
    const police = f.id.startsWith('patrol');
    // the officer stays with the police
    if (people && !police) people.getOut({ x: out.x, y: f.y, z: out.z, heading: f.off?.heading ?? Math.atan2(-(f.x - out.x), -(f.z - out.z)) }, { look: f.look, walks: f.type === 'bicycle' });
    // whoever takes a bus of a line over drives the line on, and a taxi its shift (street/jobs/duty.ts)
    if ((people || police) && !f.bus && f.type !== 'taxi') {
      const words = SWEARS[police ? 'patrol' : f.type === 'bus' || f.type === 'bicycle' ? f.type : f.type === 'moped' || f.type === 'motorbike' ? 'bike' : 'car'];
      events?.emit('toast', { text: `„${words[this.words++ % words.length]!}“`, seconds: 4 });
    }
    events?.emit('street.taken', { x: f.x, z: f.z, by: police ? 'officer' : 'driver' });
    const colour = f.colour ?? PAINTED[f.model] ?? '#8e9296';
    return { kind: kindOfModel(f.model), colour, look: { colour, ...f.bus }, plate: f.type === 'bicycle' ? '' : plateFor(id), x: f.x, y: f.y, z: f.z, heading: f.heading };
  }

  /** Before every step of the traffic. */
  update(dt: number): void {
    // a moped that is knocked over: whoever rode it is off it and walks away
    for (const v of this.c.sim.vehicles) if (v.kind.rider && v.loose && !this.thrown.has(v)) {
      this.thrown.add(v);
      const [rx, rz] = [Math.cos(v.heading) * 1.4, -Math.sin(v.heading) * 1.4];
      const people = this.links.walkers?.();
      const side = people && ([1, -1] as const).find((k) => people.room(v.x + rx * k, v.z + rz * k, v.y, this.c.sim.near(v.x, v.z, 40)));
      if (side) people.getOut({ x: v.x + rx * side, y: v.y, z: v.z + rz * side, heading: v.heading });
    }
    if (!this.ghosts.length) return;
    const cars = this.c.others();
    for (let i = this.ghosts.length - 1; i >= 0; i--) {
      const g = this.ghosts[i]!;
      if ((g.left -= dt) < 0 || cars.some((b) => Math.hypot(b.x - g.body.x, b.z - g.body.z) < 1.5)) this.ghosts.splice(i, 1);
    }
  }

  /** A place beside it where the driver can stand: his own side first, in a bus the doors on the right. Null = he cannot get out. */
  private door(f: Found): { x: number; z: number; side: DoorSide } | null {
    if (f.off) return { x: f.off.x, z: f.off.z, side: 'left' };
    const people = this.links.walkers?.();
    const [s, c] = [Math.sin(f.heading), Math.cos(f.heading)];
    const me = this.c.player();
    const boxes: Body[] = [...this.c.sim.near(f.x, f.z, 40), ...this.c.others()];
    const p = PLACES[f.type === 'bus' || f.type === 'lorry' ? f.type : f.type === 'bicycle' || f.type === 'motorbike' || f.type === 'moped' ? 'cycle' : 'car'];
    const beside = Math.max(f.box.halfWidth, p.least) + p.beside;
    // on a bridge the ground is far below
    if (people && Math.abs((this.c.groundAt(f.x, f.z) ?? f.y) - f.y) > 0.5) return null;
    for (const side of f.type === 'bus' ? (['right', 'left'] as const) : (['left', 'right'] as const)) {
      for (const ahead of p.ahead) {
        const out = side === 'left' ? -beside : beside;
        const [x, z] = [f.x + c * out - s * ahead, f.z - s * out - c * ahead];
        if (!people) return { x, z, side };
        if (me.onFoot && Math.hypot(me.x - x, me.z - z) < 0.75) continue;
        if (people.room(x, z, f.y, boxes)) return { x, z, side };
      }
    }
    return null;
  }

  // ---------------------------------------------------------------- who saw it
  /** The one who sees this place best placed to tell: an officer, a driver, somebody on foot; null = nobody. */
  seenBy(x: number, z: number): Witness | null {
    const y = (this.c.groundAt(x, z) ?? 0) + 1.2;
    /** `cos` = how far beside his way he still sees, `close` = metres up to which he notices anyway. */
    const sees = (o: Placed, cos: number, close: number): boolean => {
      const [dx, dz] = [x - o.x, z - o.z];
      const d = Math.hypot(dx, dz);
      if (d > SIGHT || (d > close && (-Math.sin(o.heading) * dx - Math.cos(o.heading) * dz) / d < cos)) return false;
      if (d < 1) return true;
      const h = y - (o.y + 1.5);
      const far = Math.hypot(d, h);
      return this.c.physics.castRay(o.x, o.y + 1.5, o.z, dx / far, h / far, dz / far, far - 0.3, G_BUILDING) === null;
    };
    if (this.links.patrol?.()?.units.some((u) => u.kind !== 'sky' && sees(u, u.kind === 'foot' ? -0.2 : 0.2, 8))) return 'officer';
    if (this.c.sim.vehicles.some((v) => !v.kind.bicycle && !v.loose && sees(v, 0.2, 8))) return 'driver';
    if (this.links.walkers?.()?.list.some((w) => w.mode !== 'down' && w.mode !== 'rise' && sees(w, -0.2, 5))) return 'walker';
    return null;
  }
}
