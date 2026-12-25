// Nitro by driving style: the bottle fills slowly by itself and fast for daring driving. Counted here, as
// shares of a full bottle: a held slide, a close pass of another car without a touch, the slipstream behind
// one, and time in the air. A knock takes the running gains away. No three.js, no physics: numbers in, numbers out.

export interface DaringMe {
  x: number;
  z: number;
  /** Radians, the game's heading (0 = towards -z). */
  heading: number;
  /** m/s forwards. */
  speed: number;
  /** Radians between where the car points and where it goes. */
  slip: number;
  /** All wheels off the ground. */
  air: boolean;
  /** A knock that counts happened in this step. */
  hit: boolean;
}

export interface DaringOther {
  x: number;
  z: number;
  speed: number;
}

export type Deed = 'drift' | 'pass' | 'draft' | 'jump';

export const DARING = {
  /** Seconds until an empty bottle is full again with nothing but patience. */
  idle: 75,
  /** Sliding: from this angle and speed on, share of a bottle per second; a long slide pays more. */
  drift: { angle: 0.2, speed: 11, perSecond: 0.07, longer: 0.05, most: 0.16 },
  /** A close pass: this near beside another car, this much faster or against it, share per pass. */
  pass: { beside: 2.6, along: 3, faster: 7, share: 0.14 },
  /** Slipstream: this far behind a car going the same way, share per second. */
  draft: { from: 5, to: 26, beside: 1.3, speed: 16, perSecond: 0.06 },
  /** In the air: share per second off the ground, paid on landing; shorter hops are nothing. */
  jump: { least: 0.35, perSecond: 0.3, most: 0.35 },
  /** Seconds after a knock in which nothing is earned. */
  sulk: 1.5,
} as const;

export class Daring {
  private slide = 0;
  private air = 0;
  private sulk = 0;
  /** Cars it is level with right now, so that one pass pays once. */
  private level = new Map<number, number>();

  /** One step. Returns the share of a bottle earned in it and, when something was just earned for the first time or paid out, which deed (for a short word on screen). */
  update(dt: number, me: DaringMe, others: readonly DaringOther[]): { gain: number; deed: Deed | null } {
    let gain = dt / DARING.idle;
    let deed: Deed | null = null;
    if (me.hit) {
      this.sulk = DARING.sulk;
      this.slide = 0;
      this.air = 0;
      this.level.clear();
    }
    this.sulk = Math.max(0, this.sulk - dt);
    const earning = this.sulk <= 0;

    // ---- the slide
    const d = DARING.drift;
    if (!me.air && me.speed > d.speed && Math.abs(me.slip) > d.angle && Math.abs(me.slip) < 1.6) {
      if (this.slide === 0 && earning) deed = 'drift';
      this.slide += dt;
      if (earning) gain += Math.min(d.most, d.perSecond + d.longer * this.slide) * dt;
    } else this.slide = 0;

    // ---- the air
    const j = DARING.jump;
    if (me.air) this.air += dt;
    else {
      if (this.air >= j.least && earning && me.speed > 5) {
        gain += Math.min(j.most, this.air * j.perSecond);
        deed = 'jump';
      }
      this.air = 0;
    }

    // ---- the others: close passes and the slipstream
    const [fx, fz] = [-Math.sin(me.heading), -Math.cos(me.heading)];
    const seen = new Map<number, number>();
    let drafting = false;
    others.forEach((o, i) => {
      const [dx, dz] = [o.x - me.x, o.z - me.z];
      const along = dx * fx + dz * fz;
      const across = Math.abs(dx * -fz + dz * fx);
      const p = DARING.pass;
      if (Math.abs(along) < p.along && across < p.beside) {
        const before = this.level.get(i) ?? 0;
        seen.set(i, before + dt);
        // one pass, paid once: at the moment the two are level, if he is much faster than the other (who may come against him)
        if (before === 0 && earning && me.speed - o.speed > p.faster && me.speed > 12) {
          gain += p.share;
          deed = 'pass';
        }
      }
      const s = DARING.draft;
      if (along > s.from && along < s.to && across < s.beside && me.speed > s.speed && o.speed > s.speed * 0.7) drafting = true;
    });
    this.level = seen;
    if (drafting && earning && !me.air) {
      gain += DARING.draft.perSecond * dt;
      deed ??= null;
    }
    return { gain, deed };
  }
}
