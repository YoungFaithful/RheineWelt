// The walker: a capsule moved by Rapier's character controller, with our own gravity
// (Rapier's controller does not add any). Pure physics, no drawing.
import type { Bounds, GroundAt } from '../core/types';
import { floorNear } from './floor';
import { G_ALL, G_GROUND, G_WALKER, GRAVITY, Physics, RAPIER, groups } from './physics';

export const WALKER = {
  radius: 0.3,
  halfHeight: 0.55, // of the straight part: 1.7 m tall in total
  /** Gap the controller keeps to everything. */
  skin: 0.05,
  /** Normal pace is a jog, with Shift a sprint: the speeds of the figures' recorded run and sprint. */
  walkSpeed: 4.0,
  runSpeed: 5.8,
  jumpSpeed: 4.6,
  accel: 12,
};
/** From the capsule centre down to the soles. */
export const FEET = WALKER.halfHeight + WALKER.radius + WALKER.skin;

export interface WalkInput {
  /** Wanted direction on the ground in world axes, length 0..1. */
  x: number;
  z: number;
  run: boolean;
  /** Multiplies the running speed; default 1. */
  runFactor?: number;
  jump: boolean;
  /** Share of the usual speed that is left (wading, swimming). */
  pace?: number;
  /** Carried along at this speed, m/s, without a step of his own (the current). */
  drift?: { x: number; z: number };
  /** Swimming: the water carries him, so he slides over its surface and only walls, posts and steep banks stop him. */
  afloat?: boolean;
}

export class Walker {
  readonly body: RAPIER.RigidBody;
  readonly collider: RAPIER.Collider;
  private controller: RAPIER.KinematicCharacterController;
  private vx = 0;
  private vz = 0;
  private vy = 0;
  private airTime = 0;
  grounded = true;
  /** Metres per second upwards. */
  verticalSpeed(): number {
    return this.vy;
  }
  heading: number;
  /** Feet position after the last step and the one before, for drawing in between. */
  curr: { x: number; y: number; z: number };
  prev: { x: number; y: number; z: number };
  /** Last spot where the walker stood on the ground. */
  safe: { x: number; z: number; y?: number };
  private safeTimer = 0;
  private enabled = true;

  constructor(
    private physics: Physics,
    private groundAt: GroundAt,
    private bounds: () => Bounds,
    x: number,
    z: number,
    heading: number,
  ) {
    const y = (groundAt(x, z) ?? 0) + FEET;
    this.body = physics.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(x, y, z));
    this.collider = physics.world.createCollider(
      RAPIER.ColliderDesc.capsule(WALKER.halfHeight, WALKER.radius).setCollisionGroups(groups(G_WALKER, G_ALL & ~G_WALKER)),
      this.body,
    );
    const c = physics.world.createCharacterController(WALKER.skin);
    c.setUp({ x: 0, y: 1, z: 0 });
    c.enableSnapToGround(0.35);
    // with the library's own 0.1 mm he stuck on level floors now and then, with nothing in his way
    c.setNormalNudgeFactor(0.001);
    c.enableAutostep(0.4, 0.2, false);
    c.setMaxSlopeClimbAngle((55 * Math.PI) / 180);
    c.setMinSlopeSlideAngle((45 * Math.PI) / 180);
    c.setApplyImpulsesToDynamicBodies(false);
    this.controller = c;
    this.heading = heading;
    this.curr = { x, y: y - FEET, z };
    this.prev = { ...this.curr };
    this.safe = { x, z };
  }

  /** Call once per fixed step, BEFORE the physics step. */
  fixedUpdate(input: WalkInput, dt: number): void {
    if (!this.enabled) return;
    const len = Math.hypot(input.x, input.z);
    const speed = (input.run ? WALKER.runSpeed * (input.runFactor ?? 1) : WALKER.walkSpeed) * (input.pace ?? 1);
    const tx = len > 1e-3 ? (input.x / Math.max(1, len)) * speed : 0;
    const tz = len > 1e-3 ? (input.z / Math.max(1, len)) * speed : 0;
    const k = Math.min(1, WALKER.accel * dt * (this.grounded ? 1 : 0.35));
    this.vx += (tx - this.vx) * k;
    this.vz += (tz - this.vz) * k;

    if (this.grounded) {
      this.vy = input.jump ? WALKER.jumpSpeed : -1.5; // a little push down keeps the feet on slopes
    } else {
      this.vy = Math.max(-50, this.vy - GRAVITY * dt);
    }

    this.controller.computeColliderMovement(this.collider, { x: (this.vx + (input.drift?.x ?? 0)) * dt, y: this.vy * dt, z: (this.vz + (input.drift?.z ?? 0)) * dt }, undefined, groups(G_WALKER, G_ALL & ~G_WALKER & (input.afloat ? ~G_GROUND : G_ALL)));
    const m = this.controller.computedMovement();
    const t = this.body.translation();
    let x = t.x + m.x;
    let y = t.y + m.y;
    let z = t.z + m.z;
    const wasGrounded = this.grounded;
    this.grounded = this.controller.computedGrounded();
    if (this.vy > 0 && Math.abs(m.y) < 1e-5 && !this.grounded) this.vy = 0; // bumped the head
    if (this.grounded && !wasGrounded) this.vy = 0;
    this.airTime = this.grounded ? 0 : this.airTime + dt;

    if (input.afloat) [x, y, z] = this.float(t.x, t.z, x, z) ?? [x, y, z];
    // The height grid is the ground truth: never below it, never outside the loaded area.
    const b = this.bounds();
    x = Math.min(b.x1 - 0.5, Math.max(b.x0 + 0.5, x));
    z = Math.min(b.z1 - 0.5, Math.max(b.z0 + 0.5, z));
    const g = this.groundAt(x, z, y - FEET);
    if (g !== null && y - FEET < g - 0.05) {
      y = g + FEET;
      this.vy = 0;
      this.grounded = true;
    }
    this.body.setNextKinematicTranslation({ x, y, z });

    if (len > 1e-3) this.heading = Math.atan2(-input.x, -input.z);

    this.prev = this.curr;
    this.curr = { x, y: y - FEET, z };

    this.safeTimer += dt;
    if (this.grounded && this.safeTimer > 0.5) {
      this.safeTimer = 0;
      this.safe = { x, z, y: y - FEET };
    }
  }

  /** On the water's surface: the way to x, z, or as much of it as no steep bank stands in. */
  private float(x0: number, z0: number, x: number, z: number): [number, number, number] | null {
    const level = this.groundAt(x0, z0);
    if (level === null) return null;
    this.vy = 0;
    this.airTime = 0;
    this.grounded = true;
    for (const [px, pz] of [[x, z], [x, z0], [x0, z]] as const) {
      const g = this.groundAt(px, pz);
      if (g !== null && g - level <= Math.hypot(px - x0, pz - z0) * 1.2 + 1e-4) return [px, g + FEET, pz];
    }
    return [x0, level + FEET, z0];
  }

  /** Seconds since the feet last touched the ground. */
  falling(): number {
    return this.airTime;
  }

  horizontalSpeed(): number {
    return Math.hypot(this.vx, this.vz);
  }

  /** Speed really made in the last step: a wall stops the feet, not only the body. */
  coveredSpeed(dt: number): number {
    return Math.hypot(this.curr.x - this.prev.x, this.curr.z - this.prev.z) / dt;
  }

  /** Put the walker on the ground at x, z; with `nearY` on the floor nearest to that height (a deck, a stair). */
  place(x: number, z: number, heading?: number, nearY?: number): void {
    let g = this.groundAt(x, z, nearY);
    if (g === null) return;
    if (nearY !== undefined) g = Math.max(g, floorNear(this.physics, x, z, nearY) ?? g);
    const y = g + FEET + 0.02;
    this.body.setTranslation({ x, y, z }, true);
    this.body.setNextKinematicTranslation({ x, y, z });
    this.vx = this.vz = this.vy = 0;
    this.airTime = 0;
    this.grounded = true;
    if (heading !== undefined) this.heading = heading;
    this.curr = { x, y: g, z };
    this.prev = { ...this.curr };
  }

  /** Moved by hand along a way of its own (up the rungs of a quay wall): feet at `p`, no collisions. */
  carry(p: { x: number; y: number; z: number }): void {
    this.prev = this.curr;
    this.curr = { ...p };
    this.vx = this.vz = this.vy = 0;
    this.airTime = 0;
    this.grounded = true;
    this.body.setTranslation({ x: p.x, y: p.y + FEET, z: p.z }, true);
    this.body.setNextKinematicTranslation({ x: p.x, y: p.y + FEET, z: p.z });
  }

  /** R key: back to the last spot on solid ground. */
  recover(): void {
    this.place(this.safe.x, this.safe.z, undefined, this.safe.y);
  }

  /** Carried along at this speed (m/s): rolling after a fall. */
  push(vx: number, vz: number): void {
    this.vx = vx;
    this.vz = vz;
  }

  /** Off while sitting in the car: no collisions, no movement. */
  setEnabled(on: boolean): void {
    this.enabled = on;
    this.collider.setEnabled(on);
  }

  /** True when a capsule standing at x, z would not touch a car or a wall; with `nearY` on the floor nearest to that height. */
  fits(x: number, z: number, nearY?: number): boolean {
    let g = this.groundAt(x, z, nearY);
    if (g === null) return false;
    if (nearY !== undefined) g = Math.max(g, floorNear(this.physics, x, z, nearY) ?? g);
    const b = this.bounds();
    if (x < b.x0 + 2 || x > b.x1 - 2 || z < b.z0 + 2 || z > b.z1 - 2) return false;
    const shape = new RAPIER.Capsule(WALKER.halfHeight, WALKER.radius);
    const hit = this.physics.world.intersectionWithShape(
      { x, y: g + FEET + 0.25, z },
      { x: 0, y: 0, z: 0, w: 1 },
      shape,
      undefined,
      groups(G_WALKER, G_ALL & ~G_WALKER),
    );
    return hit === null;
  }
}
