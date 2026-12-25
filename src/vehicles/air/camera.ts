// What the camera behind the helicopter does: farther back and wider when fast, and a look down at the place where it
// is about to land. Numbers only, no drawing; `Player` puts them into the picture. Behind the switch `heliCamera`.
import { clamp } from '../../player/car';
import type { Helicopter } from '../helicopter';

export const VIEW = {
  /** Metres further back and degrees wider at top speed. */
  back: 3.6,
  wide: 8,
  /** Radians the camera looks further down, coming in between these heights (m) and going out with the speed (m/s). */
  down: 0.42,
  from: 18,
  full: 9,
  slow: 7,
  fast: 13,
  /** m/s downwards from which it counts as coming down; upwards at which it is over. */
  sinks: 0.4,
  climbs: 0.6,
  /** Per second. */
  ease: 2.5,
};

export class AirCamera {
  back = 0;
  wide = 0;
  down = 0;
  private landing = false;

  update(c: Helicopter, dt: number, atOnce = false): void {
    const k = atOnce ? 1 : 1 - Math.exp(-VIEW.ease * dt);
    const v = c.body.linvel();
    const flat = Math.hypot(v.x, v.z);
    const fast = clamp(flat / c.profile.maxSpeed, 0, 1);
    if (c.wheelsOnGround() > 0 || v.y > VIEW.climbs || c.height > VIEW.from) this.landing = false;
    else if (v.y < -VIEW.sinks) this.landing = true;
    const down = this.landing ? VIEW.down * clamp((VIEW.from - c.height) / (VIEW.from - VIEW.full), 0, 1) * clamp((VIEW.fast - flat) / (VIEW.fast - VIEW.slow), 0, 1) : 0;
    this.back += (VIEW.back * fast - this.back) * k;
    this.wide += (VIEW.wide * fast - this.wide) * k;
    this.down += (down - this.down) * k;
  }

  reset(): void {
    this.back = this.wide = this.down = 0;
    this.landing = false;
  }
}
