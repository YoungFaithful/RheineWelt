// Rowing boat and motor boat. The baked terrain is the water's surface where there is water, so four
// frictionless supports of the car's running gear carry the hull; thrust, drag, current and banks are added here.
import { Car, clamp, type CarControls } from '../player/car';
import { G_ALL, G_BARRIER, G_CAR, G_KERB_FACE, G_WALKER, groups } from '../player/physics';
import { Water } from './water';

export interface BoatTraits {
  oars: boolean;
}

/** Seconds of one stroke, rowing calmly and hard; the first part of it pulls. */
const STROKE = { calm: 2.3, hard: 1.65, pull: 0.45 };

/** A change of speed within one step, m/s, that comes from the surface and not from a knock. */
const UNEVEN = 0.08;

export class Boat extends Car {
  protected override unhooks = false;
  traits: BoatTraits = { oars: true };
  water: Water = new Water([]);
  /** 0..1 through the stroke; below STROKE.pull the blades are in the water. */
  stroke = 0;
  /** −1..1: engine or oars at work, for picture and sound. */
  effort = 0;
  private clock = 0;
  /** Speed through the water, m/s, for the wake. */
  wash = 0;
  private ridden = false;
  /** Seconds an empty boat still drifts beside whoever went over the side, before its anchor holds. */
  private adrift = 0;
  private flow = { x: 0, z: 0 };
  /** The way it was given in the last step. The baked surface is a little uneven, and must not push the hull along. */
  private way: { x: number; z: number } | null = null;

  /** Radians the oars are swept, positive = the handles towards the bow (blades aft), and are the blades in the water? */
  oars(): { sweep: number; dipped: boolean } {
    const s = this.stroke;
    const p = STROKE.pull;
    return s < p ? { sweep: 0.6 - (1.2 * s) / p, dipped: true } : { sweep: -0.6 + (1.2 * (s - p)) / (1 - p), dipped: false };
  }

  override fixedUpdate(controls: CarControls | null, dt: number): void {
    this.ridden = controls !== null;
    this.clock += dt;
    const p = this.profile;
    const at = this.body.translation();
    const t = controls ? clamp(controls.throttle, -1, 1) : 0;
    const steer = controls ? clamp(controls.steer, -1, 1) : 0;
    const f = this.forward();
    const len = Math.hypot(f.x, f.z) || 1;
    const [fx, fz] = [f.x / len, f.z / len];
    const flow = (this.flow = this.water.current(at.x, at.z));
    const v = this.body.linvel();
    if (this.way && Math.hypot(v.x - this.way.x, v.z - this.way.z) < UNEVEN) [v.x, v.z] = [this.way.x, this.way.z];
    const [rx, rz] = [v.x - flow.x, v.z - flow.z];
    let along = rx * fx + rz * fz;
    let left = rx * fz - rz * fx;
    this.handbrake = !!controls?.handbrake && this.traits.oars; // blades held in the water; a motor boat has no brakes
    this.braking = false;
    this.throttle = t;
    this.reversing = !!controls && (along < -0.3 || (t < 0 && along < 0.3));

    // thrust
    let push = 0;
    if (this.traits.oars) {
      const hard = !!controls?.extra;
      const working = Math.abs(t) > 0.1 || Math.abs(steer) > 0.1;
      if (working) this.stroke = (this.stroke + (dt / (hard ? STROKE.hard : STROKE.calm)) * (t < -0.1 ? -1 : 1) + 1) % 1;
      this.effort = working ? 1 : 0;
      const pulling = this.stroke < STROKE.pull;
      if (pulling) push = t * p.pull * (hard ? 3.6 : 2.6) * Math.sin((this.stroke / STROKE.pull) * Math.PI) * (t < 0 ? 0.6 : 1);
    } else {
      this.effort += (t - this.effort) * Math.min(1, dt * 3);
      push = this.effort * Math.min(p.pull, p.power / Math.max(1, Math.abs(along))) * (this.effort < 0 ? 0.35 : 1);
    }
    // drag: along the hull it lets the boat reach its top speed, across it hardly slides
    const top = p.maxSpeed;
    const k = (Math.min(p.pull, p.power / top) / top ** 2) * (this.handbrake ? 7 : 1);
    along += ((push - k * along * Math.abs(along) - (this.handbrake ? 40 : 6) * along) / p.mass) * dt;
    if (!this.traits.oars) along -= ((0.2 * along) / (1 + along * along)) * dt; // slow, the water soon takes the hull along
    left *= Math.exp((this.traits.oars ? -2.2 : -1.1) * dt); // a planing hull slides on through the turn
    this.way = { x: flow.x + fx * along + fz * left, z: flow.z + fz * along - fx * left };
    this.body.setLinvel({ x: this.way.x, y: v.y, z: this.way.z }, true);

    // turning: the oars also on the spot, the propeller only when it pushes or the boat runs
    const bite = this.traits.oars ? 0.55 : clamp(Math.abs(along) / 3 + Math.abs(this.effort) * 0.35, 0, 1) * 0.95 * (along < -0.4 ? -1 : 1);
    this.turnTowards(steer * bite, (this.traits.oars ? 0.9 : 1.5) * dt);
    this.steer += (steer * p.steerLock - this.steer) * Math.min(1, dt * 6);

    for (let i = 0; i < 4; i++) this.vehicle.setWheelFrictionSlip(i, 0);
    this.vehicle.updateVehicle(dt, undefined, groups(G_ALL, G_ALL & ~G_WALKER & ~G_CAR & ~G_BARRIER & ~G_KERB_FACE));
    this.wash = along;
    this.adrift = this.ridden ? 30 : Math.max(0, this.adrift - dt);
    if (!this.ridden && this.adrift === 0) {
      this.way = { x: v.x * Math.exp(-0.6 * dt), z: v.z * Math.exp(-0.6 * dt) };
      this.body.setLinvel({ x: this.way.x, y: v.y, z: this.way.z }, true);
    }
    this.hold(!this.ridden); // moored
  }

  private hullPoints(): { x: number; z: number }[] {
    const p = this.body.translation();
    const h = this.heading();
    const [fx, fz] = [-Math.sin(h), -Math.cos(h)];
    const { x: w, z: l } = this.frame.half;
    return ([[0, 1], [0, -1], [0.8, 0.45], [-0.8, 0.45], [0.9, -0.5], [-0.9, -0.5], [0, 0]] as const).map(([a, b]) => ({ x: p.x + fx * l * b - fz * w * a, z: p.z + fz * l * b + fx * w * a }));
  }

  /** Banks: a point of the hull that got onto land is put back, and the way there is stopped. */
  private keepAfloat(): void {
    for (const q of this.hullPoints()) {
      if (this.water.at(q.x, q.z)) continue;
      this.way = null;
      const b = this.water.bank(q.x, q.z);
      if (!b || b.distance < 1e-4) continue;
      const [nx, nz] = [(b.x - q.x) / b.distance, (b.z - q.z) / b.distance];
      const p = this.body.translation();
      const d = Math.min(b.distance, 0.25);
      this.body.setTranslation({ x: p.x + nx * d, y: p.y, z: p.z + nz * d }, true);
      const v = this.body.linvel();
      const out = v.x * nx + v.z * nz;
      if (out < 0) this.body.setLinvel({ x: v.x - nx * out * 1.15, y: v.y, z: v.z - nz * out * 1.15 }, true);
      const w = this.body.angvel();
      this.body.setAngvel({ x: w.x * 0.9, y: w.y * 0.9, z: w.z * 0.9 }, true);
    }
  }

  override afterStep(dt: number): boolean {
    this.keepAfloat();
    return super.afterStep(dt);
  }

  override onSafeGround(): boolean {
    const p = this.body.translation();
    return this.upY() > 0.95 && this.water.at(p.x, p.z);
  }

  override placeUpright(x: number, z: number, heading: number, nearY?: number): void {
    const spot = this.water.nearestOpen(x, z, this.frame.half.x + 0.4) ?? { x, z };
    super.placeUpright(spot.x, spot.z, heading, nearY);
  }

  protected override updateLean(dt: number): void {
    const v = this.forwardSpeed();
    const sway = Math.sin(this.clock * 1.3) * 0.018 + Math.sin(this.clock * 2.1 + 1) * 0.01;
    const turn = this.traits.oars ? 0 : clamp(-v * this.body.angvel().y * 0.045, -0.3, 0.3);
    const swell = Math.min(1, Math.hypot(this.flow.x, this.flow.z)); // the river is never quite smooth
    const nose = this.traits.oars ? 0 : clamp((v - 2) / 5, 0, 1) * 0.1;
    this.sunk = Math.sin(this.clock * 1.6) * 0.02 * (1 + swell); // up and down with the water
    this.lean.roll += (sway * (1 + swell) + turn - this.lean.roll) * Math.min(1, dt * 4);
    this.lean.pitch += (nose + Math.sin(this.clock * 1.7) * 0.012 * (1 + 1.5 * swell) - this.lean.pitch) * Math.min(1, dt * 3);
  }

  /** Where one can step ashore: rings round the hull, nearest first. */
  shore(): { x: number; z: number }[] {
    const p = this.body.translation();
    const h = this.heading();
    const [fx, fz] = [-Math.sin(h), -Math.cos(h)];
    const { x: w, z: l } = this.frame.half;
    const out: { x: number; z: number }[] = [];
    for (const d of [0.8, 1.3, 1.9, 2.6, 3.3]) {
      for (const [a, b] of [[-1, 0], [1, 0], [0, 1], [0, -1], [-1, 0.7], [1, 0.7], [-1, -0.7], [1, -0.7]] as const) {
        const [s, u] = [a * (w + d), Math.abs(b) === 1 ? b * (l + d) : b * l];
        out.push({ x: p.x + fx * u - fz * s, z: p.z + fz * u + fx * s });
      }
    }
    return out;
  }
}

