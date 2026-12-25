// Feels every hard contact of the player's vehicle and says how hard it was, on which side and against
// what. From the change of speed over a few steps, not from counting contacts: a car that rubs along a
// wall makes one event or none. People are no obstacles here. No three.js in here.
import type { Car } from '../player/car';
import { G_BARRIER, G_BUILDING, G_CAR, G_OBJECT, G_WALKER, G_WALL, type Physics, RAPIER, groups } from '../player/physics';
import { Aircraft } from '../vehicles/air/aircraft';
import { CRASH, type Band, type What, type Zone, bandOf, strengthOf, whatIs, whatSort, zoneOf } from './rules';

export interface Blow {
  car: Car;
  strength: number;
  /** m/s, level, before the blow. */
  speed: number;
  band: Band;
  what: What;
  zone: Zone;
  x: number;
  z: number;
  /** Where it was hit (world, m), and which way it was pushed (level, length 1). */
  at: { x: number; y: number; z: number };
  way: { x: number; z: number };
  /** Metres between the outermost places of the contact; null = not known. */
  spread: number | null;
  /** Collider of what was hit, to find out whose it is; null when it gave way. */
  other: number | null;
  /** A body that the game moves was in it (a rival, a patrol car, a bus), even if a wall came next. */
  driven: boolean;
}

interface Contact {
  what: What;
  /** Kilograms of something that moves freely; null = it stands fast. */
  mass: number | null;
  collider: number | null;
  weight: number;
  /** Which way it pushes, level and of length 1; missing where it pushes from below or gave way. */
  way?: { x: number; z: number };
  at?: { x: number; y: number; z: number };
  /** The same way as the mean of all it touches (a house is many triangles), and how far apart those places are, metres. For the look only: `way` counts the strength. */
  push?: { x: number; z: number };
  spread?: number;
}
/** The vehicle slides along something. */
export interface Rub {
  what: What;
  at: { x: number; y: number; z: number };
  way: { x: number; z: number };
  /** m/s along it. */
  speed: number;
}
interface Open {
  left: number;
  x: number;
  y: number;
  z: number;
  speed: number;
  hit: Contact;
  atLeast: number;
  /** m/s lost straight against what it touched, step by step. */
  lost: number;
  driven: boolean;
}

/** The part of a level speed that goes straight against what pushes that way; all of it where no way is known. */
const against = (x: number, z: number, way: Contact['way']): number => (way ? Math.abs(x * way.x + z * way.z) : Math.hypot(x, z));

/** The place of a contact and the way it pushes the vehicle. Where none is known: the middle of the side it was pushed away from (`pushed`, any length). */
function placeOf(car: Car, hit: Pick<Contact, 'at' | 'way' | 'push'>, pushed: { x: number; z: number }): { at: { x: number; y: number; z: number }; way: { x: number; z: number } } {
  const p = car.body.translation();
  const length = Math.hypot(pushed.x, pushed.z) || 1;
  let way = hit.push ?? hit.way ?? { x: pushed.x / length, z: pushed.z / length };
  if (way.x * pushed.x + way.z * pushed.z < 0) way = { x: -way.x, z: -way.z };
  const { half } = car.frame;
  const h = car.heading();
  const [s, c] = [Math.sin(h), Math.cos(h)];
  // in the car's own axes, held to its box
  const inside = (x: number, z: number): [number, number] => [Math.max(-half.x, Math.min(half.x, x * c - z * s)), Math.max(-half.z, Math.min(half.z, x * s + z * c))];
  const [right, back] = hit.at ? inside(hit.at.x - p.x, hit.at.z - p.z) : inside(-way.x * 9, -way.z * 9).map((v, i) => (Math.abs(v) < [half.x, half.z][i]! ? v * 0.3 : v)) as [number, number];
  const y = Math.max(p.y - half.y * 0.8, Math.min(p.y + half.y * 0.6, hit.at?.y ?? p.y - half.y * 0.2));
  return { at: { x: p.x + right * c + back * s, y, z: p.z - right * s + back * c }, way };
}

export class Sense {
  private from = { x: 0, y: 0, z: 0, px: 0, pz: 0, recoveries: 0, landings: 0 };
  private open: Open | null = null;
  private pause = 0;
  /** Strength of the last blow: during the pause after it only a harder one counts. */
  private last = 0;
  private driving = false;
  /** What the vehicle slides along since the last step, or null. */
  rub: Rub | null = null;
  /** In this step a body that the game moves presses on the vehicle. */
  private pressed = false;

  constructor(private physics: Physics, private felt: (b: Blow) => void) {}

  before(car: Car, driving: boolean): void {
    const [v, p] = [car.body.linvel(), car.body.translation()];
    this.from = { x: v.x, y: v.y, z: v.z, px: p.x, pz: p.z, recoveries: car.recoveries, landings: car instanceof Aircraft ? car.hardLandings : 0 };
    this.driving = driving;
  }

  /** Something the vehicle is about to run into gives way: `kg` as it weighs in the blow. */
  note(what: What, kg: number, speed: number, own: number, at?: { x: number; y: number; z: number }): void {
    if (!this.driving || (this.pause > 0 && !this.open)) return;
    const hit: Contact = { what, mass: kg, collider: null, weight: Infinity, ...(at && { at }) };
    const atLeast = Math.max(CRASH.bands.bump, strengthOf(0, speed, own, kg));
    if (!this.open) this.start(hit, atLeast);
    else if (atLeast > this.open.atLeast) Object.assign(this.open, { hit, atLeast });
  }

  after(car: Car): void {
    const { from } = this;
    const [v, p] = [car.body.linvel(), car.body.translation()];
    this.pause -= 1 / 60;
    // put somewhere else, or set upright again: not a crash
    if (car.recoveries !== from.recoveries || Math.hypot(p.x - from.px, p.z - from.pz) > Math.hypot(from.x, from.z) / 60 + 1) {
      this.open = null;
      return;
    }
    if (car instanceof Aircraft && car.hardLandings > from.landings && this.driving && !this.open) this.start({ what: 'ground', mass: null, collider: null, weight: 1 }, Math.abs(from.y));
    const flat = Math.hypot(v.x - from.x, v.z - from.z);
    this.rub = this.driving ? this.rubbing(car, v) : null;
    if (this.driving && !this.open && (this.pause <= 0 || flat > Math.max(this.last, CRASH.bands.crash)) && (flat > CRASH.sense.touch || v.y - from.y > CRASH.sense.down)) {
      const hit = this.touching(car);
      if (hit) this.start(hit, 0, against(v.x - from.x, v.z - from.z, hit.way));
    } else if (this.open) {
      const hit = this.touching(car);
      this.open.driven ||= this.pressed;
      if (hit) this.open.lost += against(v.x - from.x, v.z - from.z, hit.way);
      if (hit && hit.weight > this.open.hit.weight) this.open.hit = hit;
      else if (hit?.at && !this.open.hit.at) Object.assign(this.open.hit, { at: hit.at, way: hit.way, push: hit.push, spread: hit.spread });
    }
    if (this.open && --this.open.left <= 0) this.finish(car, this.open);
  }

  private start(hit: Contact, atLeast: number, lost = 0): void {
    const { x, y, z } = this.from;
    this.open = { left: CRASH.sense.window, x, y, z, speed: Math.hypot(x, z), hit, atLeast, lost, driven: hit.collider !== null && this.pressed };
  }

  private finish(car: Car, o: Open): void {
    this.open = null;
    const v = car.body.linvel();
    const [dx, dz] = [v.x - o.x, v.z - o.z];
    const fell = v.y - o.y > CRASH.sense.down ? v.y - o.y : 0;
    // only what goes straight against it counts: a scrape along a wall costs little, however fast
    const lost = Math.min(o.lost, Math.hypot(dx, dz));
    const strength = Math.max(o.atLeast, fell, strengthOf(lost, against(o.x, o.z, o.hit.way), car.body.mass(), o.hit.mass));
    const band = bandOf(strength);
    if (!band) return;
    this.pause = CRASH.sense.pause;
    this.last = strength;
    const h = car.heading();
    const [s, c] = [Math.sin(h), Math.cos(h)];
    // what gave way hardly changed the speed: then the way it went tells the side
    const [ax, az] = Math.hypot(dx, dz) > 0.3 ? [dx, dz] : [-o.x, -o.z];
    const p = car.body.translation();
    const { at, way } = placeOf(car, o.hit, Math.hypot(dx, dz) > 0.3 ? { x: dx, z: dz } : { x: -o.x, z: -o.z });
    this.felt({ car, at, way, spread: o.hit.spread ?? null, strength, speed: o.speed, band, what: o.hit.what, zone: zoneOf(ax * c - az * s, ax * s + az * c), x: p.x, z: p.z, other: o.hit.collider, driven: o.driven });
  }

  /** Faster than walking and pressed against something it does not only touch: it scrapes. */
  private rubbing(car: Car, v: { x: number; z: number }): Rub | null {
    if (Math.hypot(v.x, v.z) < CRASH.sense.rub) return null;
    const hit = this.touching(car);
    if (!hit?.at) return null;
    const { at, way } = placeOf(car, hit, { x: -v.x, z: -v.z });
    const speed = hit.push ? Math.abs(v.x * way.z - v.z * way.x) : Math.hypot(v.x, v.z);
    return speed < CRASH.sense.rub ? null : { what: hit.what, at, way, speed };
  }

  /** What presses hardest on the vehicle's body in this step. */
  private touching(car: Car): Contact | null {
    const { world } = this.physics;
    let best: Contact | null = null;
    let edge: Pick<Contact, 'weight' | 'way'> | null = null;
    this.pressed = false;
    for (let i = 0; i < car.body.numColliders(); i++) {
      const own = car.body.collider(i);
      world.contactPairsWith(own, (other) => {
        let weight = 0;
        let way: Contact['way'];
        let sum = 0;
        const at = { x: 0, y: 0, z: 0 };
        const push = { x: 0, z: 0 };
        const [low, high] = [{ x: Infinity, z: Infinity }, { x: -Infinity, z: -Infinity }];
        world.contactPair(own, other, (m) => {
          const n = m.normal();
          const level = Math.hypot(n.x, n.z);
          if (level > 0.5) way = { x: n.x / level, z: n.z / level };
          let press = 0;
          for (let k = 0; k < m.numContacts(); k++) press += Math.max(m.contactImpulse(k), m.contactDist(k) < 0.02 ? 1e-3 : 0);
          weight += press;
          if (level > 0.5) {
            push.x += n.x * press;
            push.z += n.z * press;
          }
          const n2 = m.numSolverContacts();
          for (let k = 0; k < n2 && press > 0; k++) {
            const p = m.solverContactPoint(k);
            if (!p) continue;
            const w = press / n2;
            at.x += p.x * w;
            at.y += p.y * w;
            at.z += p.z * w;
            sum += w;
            low.x = Math.min(low.x, p.x);
            low.z = Math.min(low.z, p.z);
            high.x = Math.max(high.x, p.x);
            high.z = Math.max(high.z, p.z);
          }
        });
        if (weight <= 0) return;
        const what = this.classify(other);
        if (what && other.parent()?.isKinematic()) this.pressed = true;
        if ((other.collisionGroups() >>> 16) & G_BARRIER && weight > (edge?.weight ?? 0)) edge = { weight, way };
        if (weight <= (best?.weight ?? 0)) return;
        const far = Math.hypot(push.x, push.z);
        if (what) best = { ...what, collider: other.handle, weight, way, ...(far > 0 && { push: { x: push.x / far, z: push.z / far } }), ...(sum > 0 && { at: { x: at.x / sum, y: at.y / sum, z: at.z / sum }, spread: Math.hypot(high.x - low.x, high.z - low.z) }) };
      });
    }
    const { weight, way } = (edge ?? { weight: 0 }) as Pick<Contact, 'weight' | 'way'>;
    if (weight <= ((best as Contact | null)?.weight ?? 0)) return best;
    const seen = this.behind(car);
    return seen ? { ...seen, weight, way } : best;
  }

  /** An invisible edge stopped the vehicle: the tree, wall or fence that stands in it or close behind is what the driver sees. */
  private behind(car: Car): Omit<Contact, 'weight' | 'way'> | null {
    const { x, z } = this.from;
    const speed = Math.hypot(x, z);
    if (speed < CRASH.sense.touch) return null;
    const { half } = car.frame;
    const shape = new RAPIER.Cuboid(half.x * 0.95, half.y * 0.6, half.z);
    const hit = this.physics.world.castShape(car.body.translation(), car.body.rotation(), { x: x / speed, y: 0, z: z / speed }, shape, 0, CRASH.sense.behind, true, undefined, groups(G_CAR, G_OBJECT | G_BUILDING | G_WALL), undefined, car.body);
    const what = hit && this.classify(hit.collider);
    return what ? { ...what, collider: hit.collider.handle } : null;
  }

  /** null = does not count: people, the invisible edges of the world, things that lie about. */
  private classify(c: RAPIER.Collider): Pick<Contact, 'what' | 'mass'> | null {
    const member = c.collisionGroups() >>> 16;
    if (member & (G_WALKER | G_BARRIER)) return null;
    const body = c.parent();
    // somebody on a bicycle, or beside it on the ground
    const { object, box } = this.physics.belongsTo(c.handle);
    if (body?.userData === 'person' || box?.sort === 'person') return null;
    if (member & G_CAR) return { what: 'car', mass: body?.isDynamic() ? body.mass() : null };
    if (member & G_BUILDING) return { what: 'house', mass: null };
    if (member & G_WALL) return { what: 'wall', mass: null };
    if (!(member & G_OBJECT)) return { what: 'ground', mass: null };
    if (body?.isKinematic()) return { what: 'car', mass: null };
    if (object?.model) return { what: whatIs(object.model), mass: null };
    if (box?.sort) return { what: whatSort(box.sort), mass: null };
    return { what: c.shapeType() === RAPIER.ShapeType.Cylinder ? 'tree' : 'thing', mass: null };
  }
}
