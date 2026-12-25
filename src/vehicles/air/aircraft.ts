// What helicopter and plane share: how high they are, how hard they came down, what damage leaves of the engine,
// the soft edge of the built world, and turning the body towards a wanted attitude.
import { totalOf } from '../../crash/rules';
import { Car, clamp } from '../../player/car';
import { G_BUILDING, G_GROUND, G_KERB } from '../../player/physics';

export const AIR = {
  /** Metres above the ground: no higher. */
  ceiling: 400,
  /** Points of damage (0..100) from which the engine loses power, and what is left of it at 95. */
  hurt: 35,
  least: 0.12,
  /** A knock: from this change of speed (m/s in one step) on, points of damage per m/s, at most; and seconds the engine coughs. */
  knock: 5,
  points: 2.6,
  most: 45,
  cough: 3,
  /** Metres to look ahead for the end of the built world, in steps. */
  look: 1100,
  step: 50,
};

export abstract class Aircraft extends Car {
  /** Metres between the wheels or skids and whatever is below. */
  height = 0;
  hardLandings = 0;
  /** Metres left to the end of the built world the way it flies; Infinity = far away. */
  room = Infinity;
  /** Is there a square of the world at this place? */
  builtAt: (x: number, z: number) => boolean = () => true;
  protected override ceiling = 800;
  private lookIn = 0;
  private onFeet = true;
  private fall = 0;
  private last: { x: number; y: number; z: number } | null = null;
  private coughs = 0;
  private still = 0;

  override slipAngle(): number {
    return 0;
  }

  /** Off the ground, over people's heads and cars' roofs. */
  airborne(): boolean {
    return this.height > 2.5 && this.wheelsOnGround() === 0;
  }

  /** So high that the walls and floors below may still be missing: nothing is built in a hurry for it. Lower, or coming down fast, they are needed. */
  high(): boolean {
    return this.wheelsOnGround() === 0 && this.aboveGround() + Math.min(0, this.body.linvel().y) * 4 > 45;
  }

  /** It lies in water too deep to stand in (src/water/afloat.ts draws it lower): the engine is wet. */
  get ditched(): boolean {
    return this.sunk > 0.15;
  }

  /** Share of the engine's power that damage and water leave. */
  vigour(): number {
    if (this.ditched) return 0;
    const hurt = totalOf(this.damage);
    if (hurt >= 95 || this.power <= 0) return 0;
    return (1 - (1 - AIR.least) * clamp((hurt - AIR.hurt) / (95 - AIR.hurt), 0, 1)) * (this.coughs > 0 ? 0.35 : 1);
  }

  /** Radians the way goes up; 0 when slow. For the camera. */
  climbAngle(): number {
    const v = this.body.linvel();
    const flat = Math.hypot(v.x, v.z);
    return flat < 8 ? 0 : Math.atan2(v.y, flat);
  }

  /** Standing on something fairly flat (a sloping quay will do) and large enough to get out: ground, or a roof that carries. */
  landed(): boolean {
    if (this.rests()) return true; // it lies in a bush or leans on a kerb: nobody is locked in
    if (this.wheelsOnGround() < 3 || this.speed() > 0.6 || this.upY() < 0.93) return false;
    const p = this.body.translation();
    const floor = p.y - this.rideHeight;
    return ([[2.2, 0], [-2.2, 0], [0, 2.2], [0, -2.2]] as const).every(([dx, dz]) => {
      const d = this.physics.castRay(p.x + dx, floor + 1.2, p.z + dz, 0, -1, 0, 2.4, G_GROUND | G_BUILDING | G_KERB);
      return d !== null && Math.abs(d - 1.2) < 1.1;
    });
  }

  /** At the start of every step: height, and a landing that was too hard. `hard` = m/s downwards. */
  protected measure(hard: number, dt: number): void {
    const p = this.body.translation();
    const feet = this.wheelsOnGround();
    const below = this.physics.castRay(p.x, p.y - this.rideHeight + 0.3, p.z, 0, -1, 0, AIR.ceiling + 200, G_GROUND | G_BUILDING | G_KERB);
    // over a square whose solids are not there yet the terrain is known all the same
    this.height = Math.max(0, below === null ? this.aboveGround() : below - 0.3);
    if (!this.onFeet && feet >= 3) {
      this.onFeet = true;
      if (this.fall > hard) this.hardLandings++;
    }
    if (feet === 0) this.onFeet = false;
    this.fall = Math.max(0, -this.body.linvel().y);
    this.feelKnock(dt);
    this.still = this.speed() < 0.6 && (this.height < 0.7 || (this.height < 2.5 && this.touches())) ? this.still + dt : 0;
    if ((this.lookIn -= dt) <= 0) {
      this.lookIn = 0.15;
      const v = this.body.linvel();
      const flat = Math.hypot(v.x, v.z);
      this.room = flat < 0.5 ? (this.builtAt(p.x, p.z) ? Infinity : 0) : this.roomTowards(v.x / flat, v.z / flat);
    }
  }

  /** At rest on whatever it came down on, for a moment already. */
  protected rests(): boolean {
    return this.still > 1.5;
  }

  /** Lies on or against something: a hedge, a parked car, a bicycle stand. */
  private touches(): boolean {
    let yes = this.wheelsOnGround() > 0; // the skids are rays, not bodies
    const world = this.physics.world;
    for (let i = 0; i < this.body.numColliders() && !yes; i++) {
      const own = this.body.collider(i);
      world.contactPairsWith(own, (other) => world.contactPair(own, other, (m) => void (yes ||= m.numContacts() > 0)));
    }
    return yes;
  }

  /** Whatever it ran into: the frame is bent and the engine coughs for a moment. */
  private feelKnock(dt: number): void {
    const v = this.body.linvel();
    const by = this.last ? Math.hypot(v.x - this.last.x, v.y - this.last.y, v.z - this.last.z) : 0;
    this.last = { x: v.x, y: v.y, z: v.z };
    this.coughs -= dt;
    if (by < AIR.knock) return;
    const more = Math.min(AIR.most, (by - AIR.knock) * AIR.points);
    const d = this.damage ?? { front: 0, rear: 0, left: 0, right: 0 };
    this.damage = { ...d, front: Math.min(100, d.front + more) }; // one side only: the engine goes by the sum
    this.coughs = AIR.cough;
  }

  /** Metres above the terrain, whatever stands on it. */
  protected aboveGround(): number {
    const p = this.body.translation();
    const feet = p.y - this.rideHeight;
    const g = this.groundAt(p.x, p.z, feet);
    return g === null ? 0 : feet - g;
  }

  /** Metres to the first missing square in this direction; Infinity when there is none within `AIR.look`. */
  protected roomTowards(dx: number, dz: number): number {
    const p = this.body.translation();
    for (let d = 0; d <= AIR.look; d += AIR.step) if (!this.builtAt(p.x + dx * d, p.z + dz * d)) return d;
    return Infinity;
  }

  /** Turns the body: `pitch` positive = nose up, `bank` positive = right side down, `yaw` rad/s to the left. */
  protected attitude(pitch: number, bank: number, yaw: number, rate: number, dt: number): void {
    const f = this.forward();
    const len = Math.hypot(f.x, f.z) || 1;
    const [fx, fz] = [f.x / len, f.z / len];
    const nose = Math.asin(clamp(f.y, -1, 1));
    const pitchRate = clamp((pitch - nose) * rate, -1.2, 1.2);
    const rollRate = clamp((bank - this.rollAngle()) * rate, -1.6, 1.6);
    const w = this.body.angvel();
    // right axis (level) lifts the nose, forward axis lowers the right side
    const target = { x: -fz * pitchRate + fx * rollRate, y: yaw, z: fx * pitchRate + fz * rollRate };
    const s = Math.min(1, dt * 7);
    this.body.setAngvel({ x: w.x + (target.x - w.x) * s, y: w.y + (target.y - w.y) * s, z: w.z + (target.z - w.z) * s }, true);
  }

  /** Radians the right side is down. */
  protected rollAngle(): number {
    const q = this.body.rotation();
    return -Math.asin(clamp(2 * (q.x * q.y + q.w * q.z), -1, 1));
  }

  /** The middle of the body where it last stood. */
  rest(): { x: number; y: number; z: number } {
    const { x, z, y } = this.safe;
    return { x, z, y: (y ?? this.groundAt(x, z) ?? 0) + this.rideHeight };
  }

  protected override updateLean(): void {
    /* the body itself tilts */
  }

  override placeUpright(x: number, z: number, heading: number, nearY?: number): void {
    super.placeUpright(x, z, heading, nearY);
    this.onFeet = true;
    this.fall = 0;
    this.last = null;
    this.still = 0;
    this.room = Infinity;
  }
}

/** Where a vehicle is put back after loading: one in the air stands where it last stood on the ground. */
export const restOf = (car: Car): { x: number; y: number; z: number } => (car instanceof Aircraft && car.airborne() ? car.rest() : car.position());
