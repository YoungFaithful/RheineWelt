// Grip of one axle. Nothing in here knows how many wheels the vehicle has, so a moped's rear wheel
// uses the same lock as a car's rear axle.

/** Seconds until a pulled handbrake has locked the wheels, and until they hold again after letting go. */
const LOCK_TIME = 0.05;
const RELEASE_TIME = 0.3;

/** The wheels of an axle locked by a handbrake (or by a hard back-pedal): they slide, and take hold again gradually. */
export class AxleLock {
  /** 0 = rolling, 1 = locked. */
  amount = 0;
  private slidingGrip = 1;

  /** Once per physics step. `slidingGrip` = share of the grip that locked wheels keep. Returns the share the axle has now. */
  step(pulled: boolean, slidingGrip: number, dt: number): number {
    if (pulled) {
      this.amount = Math.min(1, this.amount + dt / LOCK_TIME);
      this.slidingGrip = slidingGrip;
    } else {
      this.amount = Math.max(0, this.amount - dt / RELEASE_TIME);
    }
    return this.grip;
  }

  /** Share of its full grip the axle has now. */
  get grip(): number {
    return 1 - (1 - this.slidingGrip) * this.amount;
  }

  reset(): void {
    this.amount = 0;
  }
}
