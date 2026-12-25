// The solid side of the traffic: boxes for the vehicles near the player. They push but are not pushed
// (kinematic), and they notice when the player's car runs into them. No three.js in here.
import { G_CAR, G_OBJECT, G_WALKER, RAPIER, groups, prism, type Physics } from '../player/physics';
import { wrapAngle } from '../people/gait';
import { outlineOf } from './outline';
import { boxDistance, type Body, type Box, type TrafficSim, type Vehicle } from './sim';

/** Farther from the player than this a vehicle has no body. */
const NEAR = 60;
/** Metres under the body where another car's bumper still fits. */
const CLEARANCE = 0.25;
/** Touching: metres between the two solids. */
const TOUCH = 0.03;
/** Farther from the player's box than this it is somebody else who touches it. */
const NEXT_TO = 0.5;

const corners = (b: Body): [number, number][] => {
  const [s, c] = [Math.sin(b.heading), Math.cos(b.heading)];
  return [[1, 1], [1, 0], [1, -1], [0, 1], [0, -1], [-1, 1], [-1, 0], [-1, -1]].map(([l, w]) => [b.x - s * b.halfLength * l! + c * b.halfWidth * w!, b.z - c * b.halfLength * l! - s * b.halfWidth * w!]);
};

/** Metres between two boxes, by their corners and the middles of their sides; good enough near contact. */
export const gapBetween = (a: Body, b: Body): number => Math.min(...corners(a).map(([x, z]) => boxDistance(b, x, z)), ...corners(b).map(([x, z]) => boxDistance(a, x, z)));

interface Solid {
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  /** Where the vehicle was the last time, and seconds from then to the next. */
  x: number;
  z: number;
  heading: number;
  dt: number;
}

export class TrafficBodies {
  /** By vehicle and number of its piece. */
  private made = new Map<string, Solid>();

  /** The player's speed a moment ago: the crash itself has already stopped him when it is noticed. */
  private was = 0;

  constructor(private physics: Physics) {}

  get size(): number {
    return this.made.size;
  }

  /** After the simulation moved: `dt` = seconds until the next call. */
  update(sim: TrafficSim, at: { x: number; z: number }, player: Body | readonly Body[] | null, dt: number): void {
    const { world } = this.physics;
    const own: readonly Body[] = player ? ([player].flat() as Body[]) : [];
    dt = Math.min(Math.max(dt, 1 / 60), 0.1);
    const speed = Math.max(this.was, Math.abs(own[0]?.speed ?? 0));
    this.was = Math.abs(own[0]?.speed ?? 0);
    const wanted = new Map<string, { v: Vehicle; b: Box }>();
    for (const v of sim.vehicles) {
      if (v.loose || v.fallen) continue;
      v.boxes().forEach((b, i) => b.solid && Math.hypot(b.x - at.x, b.z - at.z) < NEAR && wanted.set(`${v.id} ${i}`, { v, b }));
    }
    for (const [key, m] of this.made) {
      if (wanted.has(key)) continue;
      world.removeRigidBody(m.body);
      this.made.delete(key);
    }
    for (const [key, { v, b }] of wanted) {
      const half = (b.height - CLEARANCE) / 2;
      const y = b.y + CLEARANCE + half;
      const q = { x: 0, y: Math.sin(b.heading / 2), z: 0, w: Math.cos(b.heading / 2) };
      const m = this.made.get(key);
      if (!m) {
        const body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicVelocityBased().setTranslation(b.x, y, b.z).setRotation(q));
        if (v.kind.bicycle) body.userData = 'person'; // no crash with somebody in the saddle (src/crash/sense.ts)
        const plan = b.model ? outlineOf(b.model) : null;
        const desc = plan ? prism(b.turned ? plan.map((n) => -n) : plan, half, 0, b.back ?? 0) : RAPIER.ColliderDesc.cuboid(b.halfWidth, half, b.halfLength);
        const collider = world.createCollider(desc.setFriction(0.3).setCollisionGroups(groups(G_OBJECT, G_WALKER | G_CAR)), body);
        this.made.set(key, { body, collider, x: b.x, z: b.z, heading: b.heading, dt });
        continue;
      }
      // It rolls to where the vehicle will be drawn the next time, going on as it does now: aimed at where it
      // is now, the solid would always be one picture behind, and whoever follows would hit the air.
      const p = m.body.translation();
      const k = 1 / dt;
      const [mx, mz, turn] = [(b.x - m.x) / m.dt, (b.z - m.z) / m.dt, wrapAngle(b.heading - m.heading) / m.dt];
      Object.assign(m, { x: b.x, z: b.z, heading: b.heading, dt });
      if (Math.hypot(b.x - p.x, b.z - p.z) > 3 || Math.hypot(mx, mz) > 60) {
        m.body.setTranslation({ x: b.x, y, z: b.z }, true);
        m.body.setRotation(q, true);
        m.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
        m.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
        continue;
      }
      if (speed + v.v > 1 && own.some((p) => gapBetween(p, b) < NEXT_TO) && this.touched(m.collider)) sim.hit(v);
      m.body.setLinvel({ x: (b.x - p.x) * k + mx, y: (y - p.y) * k, z: (b.z - p.z) * k + mz }, true);
      const r = m.body.rotation();
      m.body.setAngvel({ x: 0, y: wrapAngle(b.heading - 2 * Math.atan2(r.y, r.w)) * k + turn, z: 0 }, true);
    }
  }

  /** A vehicle's body lies against this solid. */
  private touched(solid: RAPIER.Collider): boolean {
    let yes = false;
    this.physics.world.contactPairsWith(solid, (other) => {
      if (!yes && (other.collisionGroups() >>> 16) & G_CAR) {
        this.physics.world.contactPair(solid, other, (c) => {
          for (let i = 0; i < c.numContacts(); i++) yes ||= c.contactDist(i) < TOUCH;
        });
      }
    });
    return yes;
  }

  /** The solid of its first piece, or null: nothing to run into there. */
  solid(v: Vehicle): RAPIER.Collider | null {
    return this.made.get(`${v.id} 0`)?.collider ?? null;
  }

  /** This one is loose now (src/crash/): its solid box goes at once. */
  drop(v: Vehicle): void {
    v.boxes().forEach((_, i) => {
      const m = this.made.get(`${v.id} ${i}`);
      if (m) this.physics.world.removeRigidBody(m.body);
      this.made.delete(`${v.id} ${i}`);
    });
  }

  dispose(): void {
    for (const m of this.made.values()) this.physics.world.removeRigidBody(m.body);
    this.made.clear();
  }
}
