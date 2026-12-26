// Parts of the street kit, for finding out what costs or disturbs. Whether the kit and the parked cars
// are in the game at all is decided in src/core/switches.ts: `streetKit`, `parkedCars` and `graves`.
import { isOn } from '../../core/switches';

export interface DressingParts {
  /** Invented things on house plots: garden fences and walls, hedges, wheelie bins. */
  plots: boolean;
  /** Garden borders among them; off when the baked `barriers/` bring their own (switch `barriers`). */
  borders?: boolean;
  /** Covers, drains, cracks, patches and leaves on the carriageways. */
  wear: boolean;
  /** Parked cars, and bicycles at stands and fences. */
  parked: boolean;
  /** Graves in the cemeteries (switch `graves`); not said = yes. */
  graves?: boolean;
  /** Weeds (switch `unkraut`). */
  weeds?: boolean;
  /** Paint on walls (switch `graffiti`). */
  graffiti?: boolean;
  /** Posters on pillars, shelters, lamp posts and walls (switch `posters`). */
  posters?: boolean;
  /** Gardens of the houses (switch `gaerten`). */
  gardens?: boolean;
}

export const DRESSING = {
  plots: true,
  wear: true,
  /** Light things fall over when a vehicle hits them. */
  knock: true,
};

/** What is asked for at the start of the game. */
export const dressingParts = (): DressingParts => ({ plots: DRESSING.plots, borders: !isOn('barriers'), wear: DRESSING.wear, parked: isOn('parkedCars'), graves: isOn('graves'), weeds: isOn('unkraut'), graffiti: isOn('graffiti'), posters: isOn('posters'), gardens: isOn('gaerten') });
