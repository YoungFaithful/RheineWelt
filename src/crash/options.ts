// What another part of the game may take over from the crashes. Given to `createCrash`; claims.ts, which
// the game makes on its own, asks here.
export interface CrashOptions {
  /** Repair for money at the workshop and the two rows in the bag (tow, tape). */
  repair: boolean;
  /** Ärger, the deed for the police and the fine for breaking what belongs to others. */
  trouble: boolean;
  /** Factor on the points a blow costs a vehicle of the player, after `scratch` and `mostPerHit`; the limits for bumps and for rivals (`driven.most`) come after it, unscaled. */
  scale: number;
  /** A crash on the move leaves a vehicle of the player that could die at least `LIMP.health`: it smokes and pulls weakly. The next heavy blow after that crash kills it. */
  limp: boolean;
}
export const LIMP = {
  health: 0.05,
  /** m/s: faster than walking when the blow came. */
  speed: 1.7,
  /** Seconds from the blow that brought it to the floor in which further blows are still the same crash. */
  chain: 1.5,
  /** Factor on what is left of the engine's pull. */
  pull: 0.5,
} as const;
export const DEFAULTS: Readonly<CrashOptions> = { repair: true, trouble: true, scale: 1, limp: false };
export const options: CrashOptions = { ...DEFAULTS };
