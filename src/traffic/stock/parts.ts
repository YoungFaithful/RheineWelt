// The bodies that trams, trains and buses are made of.
import type { Vec3 } from '../../core/types';

export type PartId =
  | 'low_head' | 'low_short' | 'low_mid' | 'low_long' | 'low_tail'
  | 'new_head' | 'new_short' | 'new_long'
  | 'old_front' | 'old_middle' | 'old_rear'
  | 'u_front' | 'u_rear'
  | 'loco' | 'coach' | 'control'
  | 'bus' | 'bus_front' | 'bus_rear';

/** Metres each body takes up; between two bodies the drawn shape is a little shorter. */
export const LENGTH: Readonly<Record<PartId, number>> = {
  low_head: 8.3, low_short: 3.9, low_mid: 3.9, low_long: 5.9, low_tail: 8.3,
  new_head: 8.2, new_short: 3.8, new_long: 6.1,
  old_front: 9.6, old_middle: 6.6, old_rear: 9.6,
  u_front: 14, u_rear: 14,
  loco: 16.64, coach: 24.5, control: 25.26,
  bus: 11.95, bus_front: 9.85, bus_rear: 8.09,
};

/** Where a body carries a current collector: metres behind its middle, as it is drawn. */
export const COLLECTOR: Partial<Record<PartId, number>> = { low_mid: 0.4, new_long: 0.4, old_front: -1.4, u_front: 3.4 };
/** Metres over the rail to a raised collector, just under the wire (src/world/tram-wires/plan.ts), and to a lowered one in the tubes. */
export const RAISED = 5.42;
export const LOWERED = 4.35;
/** It is down so long before the tunnel begins, and takes so long to come up again, metres. */
const [DOWN_BY, RISES] = [12, 24];
/** How high it is `s` metres along a line that runs under the ground between `under`. */
export function reachAt(under: readonly [number, number] | readonly number[] | undefined, s: number): number {
  if (!under) return RAISED;
  const away = Math.max(under[0]! - s, s - under[1]!);
  const f = Math.max(0, Math.min(1, (away - DOWN_BY) / RISES));
  return LOWERED + (RAISED - LOWERED) * f * f * (3 - 2 * f);
}

/** Placed by the middle of the body, on the rail or the road. */
export interface Part extends Vec3 {
  id: PartId;
  /** Drawn the other way round. */
  back: boolean;
  /** Of the direction of travel, also when the body is drawn the other way round. */
  heading: number;
  pitch: number;
  /** Metres over the rail to the top of its current collector, where that moves; else it is up at the wire. */
  reach?: number;
  /** The ground under it is loaded: it is drawn and solid. */
  shown: boolean;
  /** Somebody looks out of it (rails/ride/coach.ts draws the room): the body itself is not drawn, its paint is seen from both sides. */
  within?: boolean;
}

export const part = (id: PartId, back = false, shown = true): Part => ({ id, back, x: 0, y: 0, z: 0, heading: 0, pitch: 0, shown });

/** What `StockView` needs of a vehicle. */
export interface Stock {
  readonly id: number;
  readonly parts: readonly Part[];
  readonly braking: boolean;
  /** Which one of its kind it is: chooses the numbers it carries. Buses have none. */
  readonly fleet?: number;
  /** What its display says. */
  readonly display: string;
}
