// Knocking over light street furniture: wheelie bins, litter bins, small signs, bicycles.
//
// Until a vehicle comes near they are fixed bodies like every other post and cost nothing. Just before
// a step in which a car would reach one fast enough, the fixed body is exchanged for a loose one of its
// real weight; the blow itself, the tumbling and the speed the car loses are then plain physics.
// What has fallen stays where it lands. No three.js in here.
import type { ObjectCollision } from '../core/types';
import { FIXED_DT, G_ALL, G_BARRIER, G_BUILDING, G_CAR, G_GROUND, G_KERB, G_KERB_FACE, G_WALL, type Physics, RAPIER, groups, objectCollider, objectRotation, willMeet } from './physics';

/** So many things may move at once; beyond that the slowest is laid to rest. */
export const MOST_AWAKE = 30;
/** Speed from which things that only stand there (no foot in the ground) fall, m/s. */
const LOOSE_SPEED = 1.5;
/** A thing that does not come to rest by itself is laid to rest after so many seconds … */
const LONGEST = 12;
/** … once it is slower than this, m/s: a car that pushes it along would run into it as into a wall. */
const CREEPS = 2;
/** How far ahead of the car's body things come loose, in steps of its movement, and metres beside it. */
const AHEAD = 2;
const BESIDE = 0.06;
/** A loose car's centre of mass is never nearer to the floor than this, metres; and so far down the floor is looked for. */
const CLEAR = 0.35;
const DEEP = 100;
/** A corner of it may be this far under the ground, metres; from there on it is raised, so much in a step. */
const DIPS = 0.12;
const RAISE = 0.05;
/** What a loose car lies on or against and must not get through. */
const FIRM = G_GROUND | G_KERB | G_BUILDING;
const STILL = { x: 0, y: 0, z: 0 };

/**
 * Loose things belong to the group of the invisible barriers: the body of the car feels them, its
 * wheels (rays) do not climb them, and nobody on foot is shut in by a fallen bin.
 */
const LOOSE = groups(G_BARRIER, G_GROUND | G_KERB | G_KERB_FACE | G_BUILDING | G_WALL | G_CAR);

export interface Pose {
  position: { x: number; y: number; z: number };
  rotation: { x: number; y: number; z: number; w: number };
}

const halves = new WeakMap<RAPIER.Collider, { x: number; y: number; z: number }>();
const turned = (v: RAPIER.Vector, q: RAPIER.Rotation): RAPIER.Vector => {
  const [a, b, c] = [2 * (q.y * v.z - q.z * v.y), 2 * (q.z * v.x - q.x * v.z), 2 * (q.x * v.y - q.y * v.x)];
  return { x: v.x + q.w * a + q.y * c - q.z * b, y: v.y + q.w * b + q.z * a - q.x * c, z: v.z + q.w * c + q.x * b - q.y * a };
};

/** Half the size of the box round everything solid of a car: a plain box, or hulls cut to the metal (src/vehicles/solids.ts). */
function solidHalf(car: RAPIER.RigidBody): { x: number; y: number; z: number } {
  const first = car.collider(0);
  const box = first.halfExtents();
  if (box) return box;
  let half = halves.get(first);
  if (!half) {
    half = { x: 0, y: 0, z: 0 };
    for (let i = 0; i < car.numColliders(); i++) {
      const c = car.collider(i);
      const [v, round] = [c.vertices() ?? [], c.roundRadius() ?? 0];
      for (let k = 0; k + 2 < v.length; k += 3) half = { x: Math.max(half.x, Math.abs(v[k]!) + round), y: Math.max(half.y, Math.abs(v[k + 1]!) + round), z: Math.max(half.z, Math.abs(v[k + 2]!) + round) };
    }
    halves.set(first, half);
  }
  return half;
}

export class Knocks {
  private loose = new Map<string, { body: RAPIER.RigidBody; since: number; tile: string | null; half: RAPIER.Vector | null; /** Cars: their centre of mass after the last step. */ at: RAPIER.Vector | null }>();
  private time = 0;

  /** Asked for things that otherwise stand fast (lamps, fences): does this one give way? (src/crash/) */
  heavy: ((o: ObjectCollision, car: RAPIER.RigidBody, speed: number) => boolean) | null = null;
  /** Just before the blow: this came loose. */
  fell: ((o: ObjectCollision, car: RAPIER.RigidBody, speed: number) => void) | null = null;

  /** Cars come loose as cars, with a body down to the ground; null = an ordinary thing. */
  shaped: ((o: ObjectCollision) => ObjectCollision | null) | null = null;

  constructor(
    private physics: Physics,
    /** Called after each step for everything that moved. The pose is that of the object's foot. */
    private moved: (id: string, pose: Pose) => void,
  ) {}

  /** Ids of all that has been knocked over, and how many of them are moving. */
  state(): { fallen: string[]; awake: number } {
    return { fallen: [...this.loose.keys()], awake: [...this.loose.values()].filter((l) => !l.body.isSleeping()).length };
  }

  before(): void {
    const cars: RAPIER.RigidBody[] = [];
    this.physics.world.forEachRigidBody((b) => {
      if (b.isDynamic() && b.numColliders() > 0 && (b.collider(0).collisionGroups() >>> 16) & G_CAR) cars.push(b);
    });
    for (const car of cars) {
      const v = car.linvel();
      const speed = Math.hypot(v.x, v.z);
      if (speed < LOOSE_SPEED) continue;
      const body = car.collider(0);
      const half = this.halfOf(car.handle) ?? solidHalf(car);
      const [p, ahead] = [body.translation(), (AHEAD * FIXED_DT) / 2];
      // the car's box, drawn out over the way it goes
      const reach = { x: half.x + BESIDE, y: half.y, z: half.z + speed * ahead + BESIDE };
      const at = { x: p.x + v.x * ahead, y: p.y, z: p.z + v.z * ahead };
      for (const o of this.physics.objectsIn(at, body.rotation(), reach)) {
        const towards = (o.x - p.x) * v.x + (o.z - p.z) * v.z > 0;
        if (!towards || !((o.light && speed >= (o.breakSpeed ?? LOOSE_SPEED)) || this.heavy?.(o, car, speed))) continue;
        const solid = this.physics.colliderOf(o.id);
        if (solid && !this.meets(car, v, solid)) continue;
        const whole = this.shaped?.(o);
        this.release(whole ?? o, !!whole);
        this.fell?.(o, car, speed);
      }
    }
  }

  /** Half the size of a loose car: its solid is no box. */
  private halfOf(handle: number): RAPIER.Vector | null {
    for (const l of this.loose.values()) if (l.body.handle === handle) return l.half;
    return null;
  }

  /** What a vehicle only just passes stays where it is. */
  private meets(car: RAPIER.RigidBody, v: RAPIER.Vector, solid: RAPIER.Collider): boolean {
    for (let i = 0; i < car.numColliders(); i++) if (willMeet(car.collider(i), v, solid, STILL, AHEAD * FIXED_DT)) return true;
    return false;
  }

  has(id: string): boolean {
    return this.loose.has(id);
  }

  bodyOf(id: string): RAPIER.RigidBody | null {
    return this.loose.get(id)?.body ?? null;
  }

  /** Where a loose thing is now (its foot); null when it is not loose. */
  pose(id: string): Pose | null {
    const body = this.bodyOf(id);
    return body && { position: body.translation(), rotation: body.rotation() };
  }

  /** `forget` took this away. */
  went: ((id: string) => void) | null = null;

  /** Takes a loose thing away for good. */
  forget(id: string): void {
    const l = this.loose.get(id);
    if (!l) return;
    this.physics.world.removeRigidBody(l.body);
    this.loose.delete(id);
    this.went?.(id);
  }

  after(): void {
    this.time += FIXED_DT;
    const awake: { body: RAPIER.RigidBody; speed: number }[] = [];
    for (const [id, l] of this.loose) {
      if (l.body.isSleeping()) {
        l.since = this.time; // hit again later, it counts from then
        continue;
      }
      if (l.at) this.keepOut(l.body, l.at);
      if (l.at && l.half) this.raise(l.body, l.at, l.half);
      const v = l.body.linvel();
      const speed = Math.hypot(v.x, v.y, v.z);
      if (this.time - l.since > LONGEST && speed < CREEPS) l.body.sleep();
      else awake.push({ body: l.body, speed });
      this.moved(id, { position: l.body.translation(), rotation: l.body.rotation() });
    }
    awake.sort((a, b) => a.speed - b.speed);
    for (const l of awake.slice(0, Math.max(0, awake.length - MOST_AWAKE))) l.body.sleep();
  }

  /**
   * The ground is a skin without thickness: a car thrown or pressed at it hard enough came out underneath and fell for
   * ever. Whoever's centre went through ground, deck or wall in this step goes back to where it was, clear of the floor.
   * With no floor at all below (its tile was taken away) it stays where it is. `was` is brought up to date.
   */
  private keepOut(body: RAPIER.RigidBody, was: RAPIER.Vector): void {
    const c = body.worldCom();
    const [dx, dy, dz] = [c.x - was.x, c.y - was.y, c.z - was.z];
    const way = Math.hypot(dx, dy, dz);
    const through = way > 1e-4 && this.physics.castRay(was.x, was.y, was.z, dx / way, dy / way, dz / way, way, FIRM) !== null;
    const from = through ? was : c;
    const floor = this.physics.castRay(from.x, from.y, from.z, 0, -1, 0, DEEP, FIRM);
    if (!through && floor !== null) return void Object.assign(was, { x: c.x, y: c.y, z: c.z });
    const lift = floor === null ? 0 : Math.max(0, CLEAR - floor);
    const [t, v, w] = [body.translation(), body.linvel(), body.angvel()];
    body.setTranslation({ x: t.x - dx, y: t.y - dy + lift, z: t.z - dz }, true);
    body.setLinvel({ x: v.x * 0.3, y: Math.max(0, v.y * 0.3), z: v.z * 0.3 }, true);
    body.setAngvel({ x: w.x * 0.5, y: w.y * 0.5, z: w.z * 0.5 }, true);
    was.y += lift;
    if (floor === null) body.sleep();
  }

  /** Wedged with a corner through the ground, its middle still above: out again, a little in every step. */
  private raise(body: RAPIER.RigidBody, at: RAPIER.Vector, half: RAPIER.Vector): void {
    const turn = body.rotation();
    let most = 0;
    for (let i = 0; i < 8; i++) {
      // a little inside the box: the outline of a car is rounder than that
      const c = turned({ x: (i & 1 ? 0.8 : -0.8) * half.x, y: (i & 2 ? 0.95 : -0.95) * half.y, z: (i & 4 ? 0.8 : -0.8) * half.z }, turn);
      const far = Math.hypot(c.x, c.y, c.z);
      if (this.physics.castRay(at.x, at.y, at.z, c.x / far, c.y / far, c.z / far, far, G_GROUND) === null) continue;
      most = Math.max(most, this.physics.castRay(at.x + c.x, at.y + c.y, at.z + c.z, 0, 1, 0, 2 * far, G_GROUND) ?? 0);
    }
    if (most < DIPS) return;
    const [t, v] = [body.translation(), body.linvel()];
    body.setTranslation({ x: t.x, y: t.y + RAISE, z: t.z }, true);
    body.setLinvel({ x: v.x, y: Math.max(0, v.y), z: v.z }, true);
    at.y += RAISE;
  }

  /** A tile is dropped: what fell in it goes too. When it comes back, everything stands again. */
  dropped(tile: string): void {
    for (const [id, l] of this.loose) {
      if (l.tile !== tile) continue;
      this.physics.world.removeRigidBody(l.body);
      this.loose.delete(id);
    }
  }

  /** `car`: it is one, people cannot walk through it and other vehicles are pushed by it. */
  release(o: ObjectCollision, car = false): RAPIER.RigidBody {
    const { world } = this.physics;
    const tile = this.physics.tileOf(o.id);
    this.physics.removeObject(o.id);
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(o.x, o.y + 0.02, o.z).setRotation(objectRotation(o)).setLinearDamping(0.3).setAngularDamping(0.9).setCcdEnabled(true));
    world.createCollider(objectCollider(o, null).setMass(o.mass).setFriction(0.6).setRestitution(0.1).setCollisionGroups(car ? groups(G_CAR, G_ALL) : LOOSE), body);
    this.loose.set(o.id, { body, since: this.time, tile, half: o.shape.kind === 'box' ? { x: o.shape.half[0], y: o.shape.half[1], z: o.shape.half[2] } : null, at: car ? { x: o.x, y: o.y + 0.02 + (o.shape.kind === 'box' ? o.shape.centre[1] : 0.6), z: o.z } : null });
    return body;
  }
}
