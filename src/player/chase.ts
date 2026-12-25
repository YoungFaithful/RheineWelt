// What the camera behind the car does with speed, gas and brake: the picture opens evenly with the speed, the camera
// falls back when the car pulls and closes up when it brakes, and rides lower when fast. Numbers only, no drawing
// (tests/unit/chase.test.ts); `Player` puts them into the picture. Behind the switch `liveCamera`.
const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

export const CHASE = {
  /** Degrees the picture opens at `wideAt` m/s; it goes on growing in step up to `wideMost` times that speed. */
  wide: 14,
  wideAt: 40,
  wideMost: 1.3,
  /** Degrees more while nitro blows, and never more than this altogether. */
  nitro: 5,
  widest: 20,
  /** Metres back per m/s² the car gains, and at most. */
  back: 0.09,
  backMost: 0.7,
  /** Metres the camera sits lower, coming in between these two speeds (m/s). */
  low: 0.3,
  lowFrom: 10,
  lowFull: 32,
  /** m/s² beyond this is a crash or a kerb, not the engine or the brakes. */
  hardest: 14,
  /** Metres the picture trembles at full speed without a race. */
  tremble: 0.01,
  /** Share of the slide angle the camera looks along with. */
  slide: 0.6,
  /** Per second: how fast each follows. */
  ease: { wide: 4, back: 3, low: 3, accel: 8 },
};

export class Chase {
  /** Degrees the picture is wider, metres the camera is further back (negative: closer) and lower. */
  wide = 0;
  back = 0;
  low = 0;
  private accel = 0;
  private last: number | null = null;

  /** Every physics step. `moved` = the car was put somewhere else: no acceleration. */
  feel(forward: number, dt: number, moved = false): void {
    const a = this.last === null || moved ? 0 : clamp((forward - this.last) / dt, -CHASE.hardest, CHASE.hardest);
    this.last = forward;
    this.accel += (a - this.accel) * (1 - Math.exp(-CHASE.ease.accel * dt));
  }

  /** Every picture. `nitro` 0..1; `at once` after a jump to another place. */
  update(speed: number, nitro: number, dt: number, atOnce = false): void {
    const k = (rate: number): number => (atOnce ? 1 : 1 - Math.exp(-rate * dt));
    const wide = Math.min(CHASE.widest, CHASE.wide * Math.min(speed / CHASE.wideAt, CHASE.wideMost) + CHASE.nitro * nitro);
    this.wide += (wide - this.wide) * k(CHASE.ease.wide);
    // only while it goes forward: reversing out of a parking space is no reason to swing about
    const back = (this.last ?? 0) > 0.5 ? clamp(this.accel * CHASE.back, -CHASE.backMost, CHASE.backMost) : 0;
    this.back += (back - this.back) * k(CHASE.ease.back);
    const low = CHASE.low * clamp((speed - CHASE.lowFrom) / (CHASE.lowFull - CHASE.lowFrom), 0, 1);
    this.low += (low - this.low) * k(CHASE.ease.low);
  }

  /** Out of the car: the next ride starts at rest. */
  reset(): void {
    this.wide = this.back = this.low = this.accel = 0;
    this.last = null;
  }
}
