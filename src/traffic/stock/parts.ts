// The bodies that trams, trains and buses are made of.
import type { Vec3 } from '../../core/types';

export type PartId =
  | 'low_head' | 'low_short' | 'low_mid' | 'low_long' | 'low_tail'
  | 'new_head' | 'new_short' | 'new_long'
  | 'old_front' | 'old_middle' | 'old_rear'
  | 'loco' | 'coach' | 'control'
  | 'bus' | 'bus_front' | 'bus_rear';

/** Metres each body takes up; between two bodies the drawn shape is a little shorter. */
export const LENGTH: Readonly<Record<PartId, number>> = {
  low_head: 8.3, low_short: 3.9, low_mid: 3.9, low_long: 5.9, low_tail: 8.3,
  new_head: 8.2, new_short: 3.8, new_long: 6.1,
  old_front: 9.6, old_middle: 6.6, old_rear: 9.6,
  loco: 16.75, coach: 26.4, control: 26.4,
  bus: 11.95, bus_front: 9.85, bus_rear: 8.09,
};

/** Placed by the middle of the body, on the rail or the road. */
export interface Part extends Vec3 {
  id: PartId;
  /** Drawn the other way round. */
  back: boolean;
  /** Of the direction of travel, also when the body is drawn the other way round. */
  heading: number;
  pitch: number;
  /** The ground under it is loaded: it is drawn and solid. */
  shown: boolean;
}

export const part = (id: PartId, back = false, shown = true): Part => ({ id, back, x: 0, y: 0, z: 0, heading: 0, pitch: 0, shown });

/** What `StockView` needs of a vehicle. */
export interface Stock {
  readonly id: number;
  readonly parts: readonly Part[];
  readonly braking: boolean;
  /** What its display says. */
  readonly display: string;
}
