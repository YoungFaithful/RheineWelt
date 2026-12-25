// Off the bicycle and on again: the rider jumps clear of the car, sits down hard, gets up, says what
// he thinks of it, goes back to his bicycle and rides on. Nobody is ever hit. No three.js in here.

export type FallPhase = 'jump' | 'down' | 'rise' | 'scold' | 'walk' | 'mount' | 'riding';

/** Metres per second sideways, off the saddle. */
export const LEAP = 4.4;
const PACE = 1.3;
/** Seconds: as long as the movements of the figures take. */
export const SECONDS = { down: 2, rise: 1.5, scold: 2.4, mount: 0.7 } as const;
/** Metres beside the bicycle from where he gets on. */
const BESIDE = 0.45;

type Spot = { x: number; z: number };

export class Fall {
  phase: FallPhase = 'jump';
  /** Seconds in this phase. */
  t = 0;
  heading: number;
  /** 0 = the bicycle stands, 1 = it lies. */
  lay = 0;
  /** Set for one step when he begins to scold. */
  scolds = false;
  private left: number;

  constructor(
    public x: number,
    public z: number,
    /** Unit vector of the jump, and metres. */
    private dx: number,
    private dz: number,
    metres: number,
    /** Which side the bicycle falls to: 1 = its right. */
    readonly side: number,
  ) {
    this.left = metres;
    this.heading = Math.atan2(dx, dz); // backwards, eyes on the car
  }

  /** Lies or sits there: somebody has to keep the car away. */
  get still(): boolean {
    return this.phase === 'down' || this.phase === 'rise' || this.phase === 'scold';
  }

  /** Out of the way once more, on his way back to the bicycle; he has said his piece already. */
  dodge(dx: number, dz: number, metres: number): void {
    Object.assign(this, { dx, dz, left: metres, phase: 'jump', t: 0, again: true });
    this.heading = Math.atan2(dx, dz);
  }
  private again = false;

  private to(phase: FallPhase): void {
    this.phase = phase;
    this.t = 0;
  }

  /** `bike` = where it lies, `safe` = no car comes or stands on it, `open` = he can stand there. */
  update(dt: number, bike: Spot, safe: boolean, open: (x: number, z: number) => boolean): void {
    this.t += dt;
    this.scolds = false;
    const lying = this.phase !== 'mount' && this.phase !== 'riding';
    this.lay = Math.max(0, Math.min(1, this.lay + (lying ? dt / 0.45 : -dt / SECONDS.mount)));
    switch (this.phase) {
      case 'jump': {
        const m = Math.min(this.left, LEAP * dt);
        const [x, z] = [this.x + this.dx * m, this.z + this.dz * m];
        if (open(x, z)) [this.x, this.z] = [x, z];
        else this.left = 0;
        this.left -= m;
        if (this.left <= 1e-3) this.to(this.again ? 'walk' : 'down');
        break;
      }
      case 'down':
        if (this.t >= SECONDS.down) this.to('rise');
        break;
      case 'rise':
        if (this.t < SECONDS.rise) break;
        this.to('scold');
        this.scolds = true;
        break;
      case 'scold':
        if (this.t >= SECONDS.scold && safe) this.to('walk');
        break;
      case 'walk': {
        const [dx, dz] = [bike.x - this.x, bike.z - this.z];
        const d = Math.hypot(dx, dz);
        if (d <= BESIDE) this.to('mount');
        else if (safe) {
          const m = Math.min(PACE * dt, d - BESIDE + 0.01);
          this.heading = Math.atan2(-dx, -dz);
          this.x += (dx / d) * m;
          this.z += (dz / d) * m;
        }
        break;
      }
      case 'mount':
        if (this.t >= SECONDS.mount && safe) this.to('riding');
        break;
      case 'riding':
        break;
    }
  }

  /** m/s over ground, for the legs. */
  get speed(): number {
    return this.phase === 'walk' ? PACE : 0;
  }
}
