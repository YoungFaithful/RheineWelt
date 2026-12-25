// Flying as a person: a mover for the figure (Player.mover). House walls, ground and bridges stop it,
// thin things (lamp posts, fences, trees, vehicles) do not. When it ends the figure glides down to
// the nearest free ground. Pure physics here; how the figure looks is in pose.ts.
import type * as THREE from 'three';
import { headingToDir } from '../core/coords';
import type { Vec3 } from '../core/types';
import { G_ALL, G_BUILDING, G_GROUND, G_KERB, G_KERB_FACE, G_WALKER, G_WALL, RAPIER, groups } from '../player/physics';
import type { Mover } from '../player/player';
import { FEET, WALKER, type Walker } from '../player/walker';
import { standHeight, standSpot, type Land } from './spots';

export const FLIGHT = {
  /** m/s forwards, and with "fast" held. */
  cruise: 16,
  fast: 62,
  climb: 9,
  climbFast: 32,
  /** How quickly the wanted speed is reached: share per second. */
  ease: 2.6,
  /** Metres above the ground. */
  ceiling: 350,
  /** The way down takes this long, seconds. */
  landMin: 0.7,
  landMax: 3.5,
};

/** What the player wants: ahead and right as seen by the camera, up; each −1..1. */
export interface FlightWish {
  ahead: number;
  right: number;
  up: number;
  fast: boolean;
  /** Heading the camera looks along. */
  view: number;
}

const SOLID = G_GROUND | G_BUILDING | G_KERB | G_KERB_FACE | G_WALL;

interface Way {
  points: Vec3[];
  length: number;
  seconds: number;
  time: number;
}

export class Flight implements Mover {
  readonly velocity = { x: 0, y: 0, z: 0 };
  /** Set while it glides down. */
  private way: Way | null = null;
  private controller: RAPIER.KinematicCharacterController;
  private over = false;

  constructor(
    private ground: Land,
    private walker: Walker,
    private wish: () => FlightWish,
    /** The figure is on the ground, or the flight was cut off. */
    private ended: () => void,
    private draw: ((figure: THREE.Group, dt: number, flight: Flight) => void) | null = null,
  ) {
    const c = ground.physics.world.createCharacterController(WALKER.skin);
    c.setUp({ x: 0, y: 1, z: 0 });
    c.setSlideEnabled(true);
    c.setMaxSlopeClimbAngle(Math.PI / 2);
    c.setMinSlopeSlideAngle(Math.PI / 2);
    c.setApplyImpulsesToDynamicBodies(false);
    this.controller = c;
    walker.collider.setCollisionGroups(groups(G_WALKER, 0)); // touches no vehicle on the way
    walker.grounded = false;
    this.velocity.y = 5; // off the ground
  }

  get landing(): boolean {
    return this.way !== null;
  }

  fixedUpdate(still: boolean, dt: number): void {
    if (this.over) return;
    if (this.way) return this.glide(this.way, dt);
    const { walker } = this;
    const w = this.wish();
    const f = headingToDir(w.view);
    const ahead = still ? 0 : w.ahead;
    const right = still ? 0 : w.right;
    const push = Math.min(1, Math.hypot(ahead, right));
    const len = Math.hypot(ahead, right) || 1;
    const pace = (push * (w.fast ? FLIGHT.fast : FLIGHT.cruise)) / len;
    const want = {
      x: (f.x * ahead - f.z * right) * pace,
      y: (still ? 0 : w.up) * (w.fast ? FLIGHT.climbFast : FLIGHT.climb),
      z: (f.z * ahead + f.x * right) * pace,
    };
    const v = this.velocity;
    const k = 1 - Math.exp(-FLIGHT.ease * dt);
    for (const a of ['x', 'y', 'z'] as const) v[a] += (want[a] - v[a]) * k;

    this.controller.computeColliderMovement(walker.collider, { x: v.x * dt, y: v.y * dt, z: v.z * dt }, undefined, groups(G_WALKER, SOLID));
    const m = this.controller.computedMovement();
    // a wall takes the speed away, so that the figure does not shoot off at its end
    for (const a of ['x', 'y', 'z'] as const) if (Math.abs(m[a]) < Math.abs(v[a] * dt) * 0.2) v[a] *= 0.8;

    const b = this.ground.bounds();
    const at = walker.curr;
    let x = Math.min(b.x1 - 2, Math.max(b.x0 + 2, at.x + m.x));
    let z = Math.min(b.z1 - 2, Math.max(b.z0 + 2, at.z + m.z));
    let floor = this.ground.groundAt(x, z);
    if (floor === null) {
      // not loaded yet: wait at the edge until it is there
      [x, z] = [at.x, at.z];
      floor = this.ground.groundAt(x, z) ?? at.y;
      v.x = v.z = 0;
    }
    const y = Math.min(floor + FLIGHT.ceiling, Math.max(floor, at.y + m.y));
    if (y !== at.y + m.y) v.y = 0;
    this.moveTo({ x, y, z });
    if (Math.hypot(v.x, v.z) > 1) walker.heading = Math.atan2(-v.x, -v.z);
  }

  private moveTo(p: Vec3): void {
    const { walker } = this;
    walker.grounded = false;
    walker.prev = walker.curr;
    walker.curr = p;
    const middle = { x: p.x, y: p.y + FEET, z: p.z };
    walker.body.setTranslation(middle, true);
    walker.body.setNextKinematicTranslation(middle);
  }

  /** Where the way down would end now: right below on what the feet nearly touch, else the nearest free ground. */
  landingSpot(): Vec3 {
    const { x, y, z } = this.walker.curr;
    const here = standHeight(this.ground, x, z, y);
    if (here !== null) return { x, y: here, z };
    const safe = this.walker.safe;
    return standSpot(this.ground, x, z) ?? { x: safe.x, y: this.ground.groundAt(safe.x, safe.z) ?? y, z: safe.z };
  }

  land(): void {
    if (this.way || this.over) return;
    const from = { ...this.walker.curr };
    const to = this.landingSpot();
    const points = [from];
    const aside = Math.hypot(to.x - from.x, to.z - from.z);
    if (aside > 0.5) {
      // over whatever stands in between, not through it
      let top = Math.max(from.y, to.y + 1);
      const { physics } = this.ground;
      const high = top + 200;
      for (let i = 0; i <= Math.ceil(aside / 2); i++) {
        const t = Math.min(1, (i * 2) / aside);
        const d = physics.castRay(from.x + (to.x - from.x) * t, high, from.z + (to.z - from.z) * t, 0, -1, 0, 400, G_GROUND | G_BUILDING);
        if (d !== null) top = Math.max(top, high - d + 1);
      }
      if (top > from.y + 0.1) points.push({ ...from, y: top });
      points.push({ x: to.x, y: top, z: to.z });
      this.walker.heading = Math.atan2(-(to.x - from.x), -(to.z - from.z));
    }
    points.push(to);
    const length = points.slice(1).reduce((sum, p, i) => sum + dist(points[i]!, p), 0);
    this.way = { points, length, seconds: Math.min(FLIGHT.landMax, Math.max(FLIGHT.landMin, length / 14)), time: 0 };
    this.velocity.x = this.velocity.y = this.velocity.z = 0;
  }

  private glide(way: Way, dt: number): void {
    way.time += dt;
    const t = Math.min(1, way.time / way.seconds);
    this.moveTo(pointAt(way.points, way.length * (1 - (1 - t) ** 2.2))); // slower and slower
    if (t < 1) return;
    const to = way.points[way.points.length - 1]!;
    this.finish(standHeight(this.ground, to.x, to.z, to.y) === null ? this.landingSpot() : to); // null: somebody parked there meanwhile
  }

  private finish(at: Vec3): void {
    this.stop();
    this.walker.place(at.x, at.z, undefined, at.y);
  }

  /** Down at once, without the glide. */
  landNow(): void {
    if (!this.over) this.finish(this.landingSpot());
  }

  stop(): void {
    if (this.over) return;
    this.over = true;
    this.way = null;
    this.walker.collider.setCollisionGroups(groups(G_WALKER, G_ALL & ~G_WALKER));
    this.ground.physics.world.removeCharacterController(this.controller);
    this.walker.grounded = true;
    this.ended();
  }

  saveSpot(): { x: number; z: number } {
    const { x, z } = this.landingSpot();
    return { x, z };
  }

  speed(): number {
    return Math.hypot(this.velocity.x, this.velocity.z);
  }

  pace(): number {
    return Math.min(1, this.speed() / FLIGHT.fast);
  }

  render(figure: THREE.Group, dt: number): void {
    this.draw?.(figure, dt, this);
  }
}

function pointAt(points: readonly Vec3[], along: number): Vec3 {
  let left = along;
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1]!, points[i]!];
    const d = dist(a, b);
    if (left <= d && d > 0) return { x: a.x + ((b.x - a.x) * left) / d, y: a.y + ((b.y - a.y) * left) / d, z: a.z + ((b.z - a.z) * left) / d };
    left -= d;
  }
  return { ...points[points.length - 1]! };
}

const dist = (a: Vec3, b: Vec3): number => Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
