// How slow a vehicle has to be before the key lets him out (issue 42). Only the key asks: an arrest, a job or the garage
// may still take him out of a vehicle on their own.
import type { VehicleGroup } from '../vehicles/kinds';

/** Metres per second: 10 km/h, a run. Above it nobody steps out. */
export const LEAVES_BELOW = 10 / 3.6;

/** What he is told instead of getting out, or null when it is slow enough. An aircraft has a rule of its own (landed). */
export function tooFastToLeave(group: VehicleGroup, speed: number): string | null {
  if (group === 'air' || speed <= LEAVES_BELOW) return null;
  return group === 'cycle' || group === 'motorbike' ? 'Zu schnell zum Absteigen. Erst bremsen!' : 'Zu schnell zum Aussteigen. Erst bremsen!';
}
