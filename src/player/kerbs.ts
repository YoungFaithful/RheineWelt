// Kerbs and other steps under the wheels: found where a wheel's contact point jumps by more than the slope explains,
// and turned into one thump per axle and a knock of the camera (switch `kerbs`; tests/unit/kerbs.test.ts).
// Wheels are single rays that step from gutter to pavement (G_KERB_FACE in physics.ts), so the jump is clean.
type V = { x: number; y: number; z: number };

export const KERB = {
  /** Metres a step must have at least; more than `most` is a wall or a fall, not a kerb. */
  least: 0.03,
  most: 0.35,
  /** A step of this height at `fast` m/s is a full thump. */
  full: 0.12,
  fast: 12,
  /** Slower than this (m/s) nothing is felt. */
  slowest: 1.5,
  /** Seconds in which both wheels of an axle make one thump. */
  together: 0.12,
  /** The camera's spring: radians per second, damping, metres at most. */
  spring: 26,
  damping: 0.35,
  way: 0.06,
};

/** Metres between two contact points of one wheel that neither slope explains; 0 for a ramp or a bend in the ground. */
export function stepBetween(a: V, an: V, b: V, bn: V): number {
  const [dx, dy, dz] = [b.x - a.x, b.y - a.y, b.z - a.z];
  const off = (n: V): number => dy + (n.x * dx + n.z * dz) / Math.max(0.3, n.y);
  const [p, q] = [off(an), off(bn)];
  return p * q <= 0 ? 0 : Math.abs(p) < Math.abs(q) ? p : q;
}

/** 0..1: how hard a step is felt. */
export const hardness = (step: number, speed: number): number =>
  Math.abs(step) < KERB.least || Math.abs(step) > KERB.most || speed < KERB.slowest ? 0 : Math.min(1, Math.abs(step) / KERB.full) * Math.min(1, speed / KERB.fast);

export class KerbFeel {
  /** Metres the camera is knocked up (+) or down. */
  knock = 0;
  private rate = 0;
  private last: ({ at: V; n: V } | null)[] = [null, null, null, null];
  private since = [1, 1];

  /** Every physics step. `contact(i)` = where wheel i stands and the ground's normal, null in the air. Returns the hardest new thump, 0 = none. */
  step(contact: (i: number) => { at: V; n: V } | null, speed: number, dt: number): number {
    let felt = 0;
    this.since[0]! += dt;
    this.since[1]! += dt;
    for (let i = 0; i < 4; i++) {
      const now = contact(i);
      const was = this.last[i];
      this.last[i] = now;
      if (!now || !was) continue;
      // put somewhere else, not driven there
      if (Math.hypot(now.at.x - was.at.x, now.at.z - was.at.z) > speed * dt * 3 + 0.3) continue;
      const step = stepBetween(was.at, was.n, now.at, now.n);
      const hard = hardness(step, speed);
      const axle = i < 2 ? 0 : 1;
      if (!hard || this.since[axle]! < KERB.together) continue;
      this.since[axle] = 0;
      felt = Math.max(felt, hard);
      this.rate += Math.sign(step) * hard * KERB.way * KERB.spring * 1.6;
    }
    this.rate += (-this.knock * KERB.spring ** 2 - this.rate * 2 * KERB.damping * KERB.spring) * dt;
    this.knock = Math.max(-KERB.way, Math.min(KERB.way, this.knock + this.rate * dt));
    return felt;
  }

  reset(): void {
    this.knock = this.rate = 0;
    this.last.fill(null);
  }
}
