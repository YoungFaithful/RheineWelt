// A racing car: the air presses it onto the road, so the tyres hold more the faster it goes. The lock the driver gets
// is worked out from the same grip (src/player/car.ts), so the steering keeps up with it.
import { Car, clamp, type CarControls } from '../player/car';
import type { CarProfile } from '../player/profiles';

export interface Air {
  /** Share of the grip that comes on top at `full` m/s; it grows with the square of the speed up to there. */
  more: number;
  full: number;
}
export const AIR = {
  proto_silver: { more: 0.85, full: 75 },
  flat_twelve: { more: 0.22, full: 80 },
  gt_sixties: { more: 0.12, full: 80 },
} as const satisfies Record<string, Air>;
/** Of a kind of vehicle; none for ordinary cars. */
export const airOf = (kind: string): Air | undefined => (AIR as Record<string, Air>)[kind];

export const gripAtSpeed = (grip: number, air: Air, speed: number): number => grip * (1 + air.more * clamp(speed / air.full, 0, 1) ** 2);

export class Racer extends Car {
  air: Air = { more: 0, full: 1 };
  private pressed = { ...this.profile };

  override fixedUpdate(controls: CarControls | null, dt: number): void {
    // the kind's own numbers stay as they are for everybody else: they are only exchanged while the step is worked out
    const self = this as { profile: CarProfile };
    const own = this.profile;
    this.pressed.grip = gripAtSpeed(own.grip, this.air, Math.abs(this.forwardSpeed()));
    self.profile = this.pressed;
    super.fixedUpdate(controls, dt);
    self.profile = own;
  }
}
