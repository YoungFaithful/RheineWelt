// A vehicle somebody takes over to do its work (a line bus, `JobKind.duty`) is not stolen as long as he does it. Pure.

/** Driven so far, metres, or away from the line for so long, seconds, it is one from then on. */
export const LEAVE = { metres: 300, seconds: 60 };
/** Slower than this, m/s, it merely stands. */
const ROLLS = 3;

export class Duty {
  private id = '';
  private metres = 0;
  private seconds = 0;

  /** He has taken this one. */
  take(id: string): void {
    this.id = id;
    this.metres = this.seconds = 0;
  }

  /** `seat`: the vehicle he drives; `serving`: its job runs. True once: from now on it counts as taken. */
  update(dt: number, seat: string | null, speed: number, serving: boolean): boolean {
    if (!this.id) return false;
    const inside = seat === this.id;
    if (inside && serving) this.metres = this.seconds = 0;
    else this.seconds += dt;
    if (!inside || serving) return false;
    this.metres += Math.abs(speed) * dt;
    if (Math.abs(speed) < ROLLS || (this.metres < LEAVE.metres && this.seconds < LEAVE.seconds)) return false;
    this.id = '';
    return true;
  }
}
