// Lorries and the articulated bus: the car's running gear with their own weight.
import { Car, clamp, type CarControls, type Pose } from '../player/car';
import type { GroundAt } from '../core/types';
import { G_ALL, G_BARRIER, G_CAR, G_KERB_FACE, G_WALKER, Physics, RAPIER, groups } from '../player/physics';
import type { CarProfile } from '../player/profiles';

/** The tipper: `extra` held at a standstill raises the bed, letting go lowers it. */
export class Tipper extends Car {
  /** 0 = flat, 1 = fully up. */
  bed = 0;

  override fixedUpdate(controls: CarControls | null, dt: number): void {
    const up = !!controls?.extra && this.speed() < 1.5;
    this.bed = clamp(this.bed + dt / (up ? 4 : -3), 0, 1);
    super.fixedUpdate(controls, dt);
  }
}

/** The bus's rear part. Its own frame: origin on the ground below its axle. */
export const REAR = {
  mass: 6000,
  half: { x: 1.25, y: 1.36, z: 3.5 },
  /** Middle of the box above the ground and ahead of (−) the axle. */
  centre: { y: 1.74, z: -0.55 },
  radius: 0.478,
  track: 2.12,
  /** The joint, ahead of the axle. */
  joint: -4.55,
  /** The joint behind the middle of the front part. */
  hitch: 5.65,
  /** Radians the bus may fold; then the joint is at its stop. */
  fold: 0.9,
};
const JOINT_HEIGHT = 0.75;

export class ArticulatedBus extends Car {
  protected override unhooks = false;
  readonly rear: RAPIER.RigidBody;
  private axle: RAPIER.DynamicRayCastVehicleController;
  private joint: RAPIER.ImpulseJoint;
  private rearNow: Pose;
  private rearBefore: Pose;

  constructor(physics: Physics, groundAt: GroundAt, x: number, z: number, heading: number, profile: CarProfile) {
    super(physics, groundAt, x, z, heading, profile);
    const { mass, half, centre } = REAR;
    const k = mass / 3;
    this.rear = physics.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setAngularDamping(0.8).setCcdEnabled(true).setCanSleep(false));
    physics.world.createCollider(
      RAPIER.ColliderDesc.cuboid(half.x, half.y, half.z)
        .setTranslation(0, centre.y - this.rideHeight, centre.z)
        .setMassProperties(mass, { x: 0, y: 0.85 - centre.y, z: 0.2 }, { x: k * (half.y ** 2 + half.z ** 2), y: k * (half.x ** 2 + half.z ** 2), z: k * (half.x ** 2 + half.y ** 2) }, { x: 0, y: 0, z: 0, w: 1 })
        .setFriction(0.4)
        .setCollisionGroups(groups(G_CAR, G_ALL)),
      this.rear,
    );
    const s = profile.suspension;
    this.axle = physics.world.createVehicleController(this.rear);
    this.axle.indexUpAxis = 1;
    this.axle.setIndexForwardAxis = 2;
    for (const [i, side] of [-1, 1].entries()) {
      // two wheels carry about nine tenths of the part's weight
      this.axle.addWheel({ x: (side * REAR.track) / 2, y: REAR.radius + s.rest - 0.11 - this.rideHeight, z: 0 }, { x: 0, y: -1, z: 0 }, { x: 1, y: 0, z: 0 }, s.rest, REAR.radius);
      this.axle.setWheelSuspensionStiffness(i, 40);
      this.axle.setWheelSuspensionCompression(i, 4);
      this.axle.setWheelSuspensionRelaxation(i, 6);
      this.axle.setWheelMaxSuspensionForce(i, s.maxForce);
      this.axle.setWheelFrictionSlip(i, profile.grip);
    }
    this.lineUp();
    const at = JOINT_HEIGHT - this.rideHeight;
    this.joint = physics.world.createImpulseJoint(RAPIER.JointData.spherical({ x: 0, y: at, z: REAR.hitch }, { x: 0, y: at, z: REAR.joint }), this.body, this.rear, true);
    this.joint.setContactsEnabled(false);
    this.rearNow = this.rearPose();
    this.rearBefore = this.rearNow;
  }

  /** Puts the rear part straight behind the front part. */
  private lineUp(): void {
    const p = this.body.translation();
    const f = this.forward();
    const back = REAR.hitch - REAR.joint;
    this.rear.setTranslation({ x: p.x - f.x * back, y: p.y - f.y * back, z: p.z - f.z * back }, true);
    this.rear.setRotation(this.body.rotation(), true);
    this.rear.setLinvel(this.body.linvel(), true);
    this.rear.setAngvel({ x: 0, y: 0, z: 0 }, true);
  }

  private rearPose(): Pose {
    const t = this.rear.translation();
    const q = this.rear.rotation();
    return { x: t.x, y: t.y, z: t.z, qx: q.x, qy: q.y, qz: q.z, qw: q.w };
  }

  rearPoses(): { prev: Pose; curr: Pose } {
    return { prev: this.rearBefore, curr: this.rearNow };
  }

  /** Radians the bus is folded, positive = the rear part points to the left. */
  folded(): number {
    const q = this.rear.rotation();
    const h = Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y));
    const d = h - this.heading();
    return Math.atan2(Math.sin(d), Math.cos(d));
  }

  rearWheel(i: number): { length: number; turned: number } {
    return { length: this.axle.wheelSuspensionLength(i) ?? 0.3, turned: this.axle.wheelRotation(i) ?? 0 };
  }

  override fixedUpdate(controls: CarControls | null, dt: number): void {
    super.fixedUpdate(controls, dt);
    const p = this.profile;
    const parked = !controls || this.handbrake || (!controls.throttle && this.speed() < 0.8);
    const brake = parked ? p.brakes!.hand : this.braking ? p.brake * this.sky * Math.abs(controls.throttle) : p.brakes!.rolling;
    for (const i of [0, 1]) {
      this.axle.setWheelBrake(i, brake);
      const at = this.axle.wheelContactPoint(i);
      this.axle.setWheelFrictionSlip(i, p.grip * (at ? this.gripAt(at.x, at.z) * this.skyAt(at.x, at.z) : 1));
    }
    this.axle.updateVehicle(dt, undefined, groups(G_ALL, G_ALL & ~G_WALKER & ~G_CAR & ~G_BARRIER & ~G_KERB_FACE));
    // the turntable's stop, and its damping
    const over = Math.abs(this.folded()) - REAR.fold;
    const [a, b] = [this.body.angvel(), this.rear.angvel()];
    let twist = (a.y - b.y) * 0.02;
    if (over > 0) twist = clamp(-Math.sign(this.folded()) * over * 6 + (a.y - b.y) * 0.5, -0.4, 0.4);
    this.rear.setAngvel({ x: b.x, y: b.y + twist, z: b.z }, true);
  }

  override afterStep(dt: number): boolean {
    const righted = super.afterStep(dt);
    this.rearBefore = this.rearNow;
    this.rearNow = this.rearPose();
    return righted;
  }

  override placeUpright(x: number, z: number, heading: number, nearY?: number): void {
    super.placeUpright(x, z, heading, nearY);
    this.lineUp();
    this.rearNow = this.rearBefore = this.rearPose();
  }

  override dispose(): void {
    this.physics.world.removeVehicleController(this.axle);
    this.physics.world.removeRigidBody(this.rear);
    super.dispose();
  }
}
