// The helicopter's winch: hooks a parked car or a container, carries it on a rope and sets it down (switch `winch`).
// The rope is reckoned here, once per physics step: it only pulls, and holds the load at its top. The rotor carries the
// weight (no tug of war between two bodies); what the pilot feels is a slower, lazier machine and a gentle pull aside.
// No drawing in here: rope and containers are src/vehicles/air/hoist.ts.
import type { Events } from '../../core/events';
import type { Car } from '../../player/car';
import { G_ALL, G_BUILDING, G_CAR, G_GROUND, G_KERB, RAPIER, groups, type Physics } from '../../player/physics';
import type { Helicopter } from '../helicopter';

export const WINCH = {
  /** The hook reaches a load whose top is this far (m) below the belly, and this far aside. */
  over: [0.8, 14] as const,
  aside: 3.2,
  /** Not while flying faster than this (m/s). */
  slow: 5,
  /** Metres of rope it reels in to, and m/s. */
  rope: 5,
  reel: 2,
  /** kg: heavier things stay where they are. */
  most: 2600,
  /** Rope stretched by this much (m): the load is stuck somewhere, the hook lets go. */
  tears: 2.5,
  /** The rope pulls at most this many times the load's weight. */
  pull: 4,
  /** Per second: how fast a swing dies while hovering calmly (below `calm` m/s), and in flight. */
  settle: 1.2,
  swing: 0.25,
  calm: 4,
  /** Share of the sideways pull that the helicopter feels. */
  felt: 0.3,
  /** Nobody may stand within this many metres below a load that is let go higher than `safe` m. */
  people: 3.5,
  safe: 0.7,
  /** Falls faster than this (m/s) dent a car: points on every side per m/s more. */
  hard: 4,
  dent: 3.5,
};

/** Something that can hang on the hook. */
export interface Load {
  id: string;
  /** 'container', or the id of a vehicle in src/vehicles/kinds.ts. */
  kind: string;
  name: string;
  mass: number;
  body: RAPIER.RigidBody;
  /** Metres from the middle of the body to its top and to its foot. */
  top: number;
  foot: number;
  /** It hangs or no longer does. */
  hang(on: boolean): void;
  /** Back to where it last stood. */
  back(): void;
  /** It fell on something at this speed (m/s). */
  fell(speed: number): void;
}

/** A load within reach that is not a body of its own yet (somebody's parked car): `take` makes it one. */
export interface Offer {
  id: string;
  name: string;
  x: number;
  z: number;
  /** Height of its top. */
  top: number;
  take(): Load | null;
}

export interface Place {
  x: number;
  z: number;
  r: number;
}

interface Options {
  events: Events;
  physics: Physics;
  /** What stands within `r` metres, not only the nearest. */
  offers(x: number, z: number, r: number): Offer[];
  people(x: number, z: number, r: number): number;
  isSolid(x: number, z: number): boolean;
  /** The pilot has read how it works; remembered in the save. */
  hinted(): boolean;
  setHinted(): void;
}

export class Winch {
  load: Load | null = null;
  /** Metres of rope that are out. */
  length = 0;
  private heli: Helicopter | null = null;
  private near: Offer | null = null;
  private look = 0;
  private places = new Map<string, Place>();
  /** Let go, and not at rest yet. */
  private falling: { load: Load; t: number; still: number; fastest: number; struck: boolean } | null = null;

  constructor(private o: Options) {}

  /** For a job: `winch.set_down` names this place when a load comes to rest in it. null takes it away. */
  place(id: string, at: Place | null): void {
    if (at) this.places.set(id, at);
    else this.places.delete(id);
  }

  /** What the E key does in the air, or null. */
  action(key: string): { hint: string; run: () => void } | null {
    if (this.load) return { hint: `${key} – absetzen`, run: () => void this.drop() };
    const n = this.near;
    return n && !this.falling ? { hint: `${key} – ${n.name} anhängen`, run: () => void this.hook() } : null;
  }

  /** Before every physics step. `heli` = the one the player flies, or null. */
  step(heli: Helicopter | null, dt: number): void {
    if (this.load && !this.load.body.isValid()) this.load = null; // a new game, or the car was taken away
    if (this.falling && !this.falling.load.body.isValid()) this.falling = null;
    if (this.load && (heli !== this.heli || !heli)) this.release(true); // he got out, or was put somewhere else
    this.heli = heli;
    this.watch(dt);
    if (!heli) return void (this.near = null);
    const { load } = this;
    if (!load) {
      heli.cargo = 0;
      if ((this.look -= dt) <= 0) {
        this.look = 0.25;
        this.near = this.nearest(heli);
        if (this.near && !this.o.hinted()) {
          this.o.setHinted();
          this.o.events.emit('toast', { text: 'Unter dir steht was für den Haken. {interact}: anhängen. Ruhig schweben, dann pendelt es weniger. Nochmal {interact}: absetzen.', seconds: 8, context: 'air' });
        }
      }
      return;
    }
    this.near = null;
    if (heli.wheelsOnGround() > 0 || heli.ditched) return void this.release();
    this.pullAt(heli, load, dt);
  }

  hook(): boolean {
    const { heli, near } = this;
    if (!heli || !near || this.load) return false;
    const load = near.take();
    this.near = null;
    if (!load) return false;
    this.load = load;
    load.hang(true);
    this.length = Math.max(WINCH.rope, this.distance(heli, load));
    heli.cargo = Math.min(1, load.mass / 1500);
    this.o.events.emit('winch.hooked', { load: load.id, kind: load.kind });
    return true;
  }

  /** The pilot lets go. False where that is not on: people below, or nothing solid yet. */
  drop(): boolean {
    const { load } = this;
    if (!load) return false;
    const p = load.body.translation();
    const say = (text: string): false => (this.o.events.emit('toast', { text, seconds: 3, context: 'air' }), false);
    if (!this.o.isSolid(p.x, p.z)) return say('Hier geht das nicht. Flieg tiefer.');
    if (this.heightOf(load) > WINCH.safe && this.o.people(p.x, p.z, WINCH.people) > 0) return say('Halt, da steht wer drunter!');
    this.release();
    return true;
  }

  /** The hook opens. `lost`: the helicopter is gone, so the load goes back to where it stood. */
  private release(lost = false): void {
    const { load } = this;
    if (!load) return;
    this.load = null;
    if (this.heli) this.heli.cargo = 0;
    load.hang(false);
    if (lost && this.heightOf(load) > WINCH.safe) return load.back();
    this.falling = { load, t: 0, still: 0, fastest: 0, struck: false };
  }

  /** Until it lies still: how hard it fell, and whether that was where a job wants it. */
  private watch(dt: number): void {
    const f = this.falling;
    if (!f) return;
    const v = f.load.body.linvel();
    const speed = Math.hypot(v.x, v.y, v.z);
    f.t += dt;
    if (!f.struck && f.fastest > 1 && -v.y < f.fastest * 0.5) {
      f.struck = true;
      if (f.fastest > WINCH.hard) f.load.fell(f.fastest);
    }
    f.fastest = Math.max(f.fastest, -v.y);
    f.still = speed < 0.3 ? f.still + dt : 0;
    if (f.still < 0.6 && f.t < 20) return;
    this.falling = null;
    const p = f.load.body.translation();
    let place: string | null = null;
    for (const [id, at] of this.places) if (Math.hypot(at.x - p.x, at.z - p.z) <= at.r) place = id;
    this.o.events.emit('winch.set_down', { load: f.load.id, kind: f.load.kind, x: p.x, y: p.y - f.load.foot, z: p.z, fell: f.fastest, place });
  }

  /** Metres of air under the load. */
  private heightOf(load: Load): number {
    const p = load.body.translation();
    return this.o.physics.castRay(p.x, p.y - load.foot + 0.3, p.z, 0, -1, 0, 500, G_GROUND | G_BUILDING | G_KERB) ?? 500;
  }

  private nearest(heli: Helicopter): Offer | null {
    if (!heli.airborne() || heli.height > WINCH.over[1] + 4 || heli.speed() > WINCH.slow) return null;
    const p = heli.position();
    const belly = p.y - heli.rideHeight + 0.4;
    let best: Offer | null = null;
    let least: number = WINCH.aside;
    for (const c of this.o.offers(p.x, p.z, WINCH.aside)) {
      const d = Math.hypot(c.x - p.x, c.z - p.z);
      const gap = belly - c.top;
      if (d >= least || gap < WINCH.over[0] || gap > WINCH.over[1]) continue;
      [best, least] = [c, d];
    }
    return best;
  }

  private ends(heli: Helicopter, load: Load): { from: RAPIER.Vector; to: RAPIER.Vector } {
    const h = heli.body.translation();
    const p = load.body.translation();
    const q = load.body.rotation();
    // the load's own upright axis
    const up = { x: 2 * (q.x * q.y - q.w * q.z), y: 1 - 2 * (q.x * q.x + q.z * q.z), z: 2 * (q.y * q.z + q.w * q.x) };
    return { from: { x: h.x, y: h.y - heli.rideHeight + 0.4, z: h.z }, to: { x: p.x + up.x * load.top, y: p.y + up.y * load.top, z: p.z + up.z * load.top } };
  }

  private distance(heli: Helicopter, load: Load): number {
    const { from, to } = this.ends(heli, load);
    return Math.hypot(from.x - to.x, from.y - to.y, from.z - to.z);
  }

  private pullAt(heli: Helicopter, load: Load, dt: number): void {
    const { from, to } = this.ends(heli, load);
    const [dx, dy, dz] = [from.x - to.x, from.y - to.y, from.z - to.z];
    const d = Math.hypot(dx, dy, dz) || 1e-6;
    const over = d - this.length;
    if (d > this.length + 30) return this.release(true); // the helicopter was put somewhere else
    if (over > WINCH.tears) {
      this.o.events.emit('toast', { text: 'Hängt fest. Der Haken ist aufgegangen.', seconds: 3, context: 'air' });
      return this.release();
    }
    if (over < 0.5) this.length = Math.max(WINCH.rope, this.length - WINCH.reel * dt);
    const n = { x: dx / d, y: dy / d, z: dz / d };
    const { body, mass } = load;
    const [v, w, h] = [body.linvel(), body.angvel(), heli.body.linvel()];
    const p = body.translation();
    const [rx, ry, rz] = [to.x - p.x, to.y - p.y, to.z - p.z];
    const at = { x: v.x + w.y * rz - w.z * ry, y: v.y + w.z * rx - w.x * rz, z: v.z + w.x * ry - w.y * rx };
    // m/s at which the ends would part in this step, and what brings back a rope that is already too long
    const part = (h.x - at.x) * n.x + (h.y - at.y) * n.y + (h.z - at.z) * n.z + 9.81 * dt * n.y;
    const need = part + (over > 0 ? over * 8 : over / dt);
    const j = Math.min(WINCH.pull * mass * 9.81 * dt, Math.max(0, need * mass));
    if (j > 0) {
      body.applyImpulseAtPoint({ x: n.x * j, y: n.y * j, z: n.z * j }, to, true);
      const back = Math.min(j * WINCH.felt, heli.profile.mass * 4 * dt);
      heli.body.applyImpulse({ x: -n.x * back, y: 0, z: -n.z * back }, true);
    }
    // the swing: the air and a patient pilot calm it
    const rate = (Math.hypot(h.x, h.z) < WINCH.calm ? WINCH.settle : WINCH.swing) * dt * mass;
    body.applyImpulse({ x: (h.x - v.x) * rate, y: 0, z: (h.z - v.z) * rate }, true);
    const calm = Math.exp(-2.5 * dt);
    body.setAngvel({ x: w.x * calm, y: w.y * calm, z: w.z * calm }, true);
  }

  /** Where the rope runs now, for the picture. */
  ropeEnds(): { from: RAPIER.Vector; to: RAPIER.Vector; vFrom: RAPIER.Vector; vTo: RAPIER.Vector } | null {
    const { heli, load } = this;
    return load?.body.isValid() && heli?.body.isValid() ? { ...this.ends(heli, load), vFrom: heli.body.linvel(), vTo: load.body.linvel() } : null;
  }

  state(): Record<string, unknown> {
    const p = this.load?.body.isValid() ? this.load.body.translation() : null;
    return { load: this.load?.id ?? null, kind: this.load?.kind ?? null, near: this.near?.name ?? null, rope: +this.length.toFixed(2), at: p ? [+p.x.toFixed(1), +p.y.toFixed(1), +p.z.toFixed(1)] : null, falling: !!this.falling };
  }
}

/** A vehicle of the player's as a load. */
export function carLoad(id: string, kind: { id: string; name: string; height: number }, car: Car): Load {
  return {
    id, kind: kind.id, name: kind.name, mass: car.profile.mass, body: car.body, top: kind.height - car.rideHeight, foot: car.rideHeight,
    hang: (on) => void (car.hangs = on),
    back: () => car.recover(),
    fell: (speed) => {
      const more = (speed - WINCH.hard) * WINCH.dent;
      const d = car.damage ?? { front: 0, rear: 0, left: 0, right: 0 };
      const plus = (x: number): number => Math.min(100, x + more);
      car.damage = { front: plus(d.front), rear: plus(d.rear), left: plus(d.left), right: plus(d.right) };
    },
  };
}

/** Metres: half the sides of the light container. */
export const BOX = { x: 1.1, y: 1.15, z: 1.6, mass: 1100 };

/** A container: a plain box that stands, hangs or falls. */
export class Box implements Load {
  readonly kind = 'container';
  readonly name = 'Container';
  readonly mass = BOX.mass;
  readonly top = BOX.y;
  readonly foot = BOX.y;
  readonly body: RAPIER.RigidBody;
  prev = { x: 0, y: 0, z: 0, q: { x: 0, y: 0, z: 0, w: 1 } };
  curr = this.prev;
  private hanging = false;
  private rest: { x: number; y: number; z: number; heading: number };

  constructor(readonly id: string, private physics: Physics, at: { x: number; y: number; z: number; heading: number }) {
    this.rest = at;
    this.body = physics.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setLinearDamping(0.05).setAngularDamping(0.4));
    physics.world.createCollider(RAPIER.ColliderDesc.cuboid(BOX.x, BOX.y, BOX.z).setMass(BOX.mass).setFriction(0.8).setRestitution(0.02).setCollisionGroups(groups(G_CAR, G_ALL)), this.body);
    this.back();
  }

  hang(on: boolean): void {
    this.hanging = on;
  }

  /** `at.y` = where its foot stands. */
  back(): void {
    const { x, y, z, heading } = this.rest;
    this.body.setTranslation({ x, y: y + BOX.y + 0.02, z }, true);
    this.body.setRotation({ x: 0, y: Math.sin(heading / 2), z: 0, w: Math.cos(heading / 2) }, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.read();
    this.prev = this.curr;
  }

  fell(): void {
    /* a container does not mind */
  }

  /** After every physics step. `there` = the ground below it is solid; without it the box waits where it is. */
  after(there: boolean): void {
    const live = there || this.hanging;
    if (this.body.isEnabled() !== live) this.body.setEnabled(live);
    this.prev = this.curr;
    this.read();
    const v = this.body.linvel();
    const { y, q } = this.curr;
    if (y < this.rest.y - 60) return this.back();
    if (live && !this.hanging && Math.hypot(v.x, v.y, v.z) < 0.05 && 1 - 2 * (q.x * q.x + q.z * q.z) > 0.95) this.rest = this.stands();
  }

  /** Where it stands, or stood before it was lifted: for the save. */
  resting(): { x: number; y: number; z: number; heading: number } {
    return this.rest;
  }

  dispose(): void {
    this.physics.world.removeRigidBody(this.body);
  }

  private stands(): { x: number; y: number; z: number; heading: number } {
    const { x, y, z, q } = this.curr;
    return { x, y: y - BOX.y, z, heading: Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y)) };
  }

  private read(): void {
    const p = this.body.translation();
    const q = this.body.rotation();
    this.curr = { x: p.x, y: p.y, z: p.z, q: { x: q.x, y: q.y, z: q.z, w: q.w } };
  }
}
