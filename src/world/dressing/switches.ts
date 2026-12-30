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
  /** Tracks cut kerbs out of their way (switch `trackBed`). */
  tracks?: boolean;
  /** Parked cars, and bicycles at stands and fences. */
  parked: boolean;
  /** Graves in the cemeteries (switch `graves`); not said = yes. */
  graves?: boolean;
  /** Weeds (switch `unkraut`). */
  weeds?: boolean;
  /** Fewer and smaller weeds beside paving, drawn leaf by leaf (switch `realPavements`). */
  fineWeeds?: boolean;
  /** Garden paths are paved like the yard and the drive (switches `realPavements`, `cleanGround`). */
  onePaving?: boolean;
  /** Paint on walls (switch `graffiti`). */
  graffiti?: boolean;
  /** Posters on pillars, shelters, lamp posts and walls (switch `posters`). */
  posters?: boolean;
  /** Stop signs as the town had them (switch `stopSigns`); not said = the bare traffic sign 224. */
  stops?: boolean;
  /** Houses with a front designed by hand have no front garden (switch `streetFronts`). */
  streetFronts?: boolean;
  /** Nor have houses with a row of shops (switch `shopRows`). */
  shopRows?: boolean;
  /** Houses with a model of their own lay out their front garden themselves (switch `houseModels`). */
  houseModels?: boolean;
  /** Gardens of the houses (switch `gaerten`). */
  gardens?: boolean;
  /** Garden fences in straight runs that end at something (switch `straightFences`). */
  straightFences?: boolean;
  /** Openings in the paving round street trees, with hoops (switch `treePits`). */
  pits?: boolean;
  /** Carports as models in place of the plain roofs on posts (switch `carports`). */
  carports?: boolean;
  /** Their beds in groups instead of rows (switch `gardenGroups`). */
  groups?: boolean;
  /** Street names on the post of a traffic sign beside them (switch `mouldedSigns`). */
  sharePosts?: boolean;
  /** Shelters with one poster case and a litter bin beside them (switch `mouldedShelters`). */
  shelters?: boolean;
  /** Overhead line of the trams (switch `tramWires`). */
  tramWires?: boolean;
}

export const DRESSING = {
  plots: true,
  wear: true,
  /** Light things fall over when a vehicle hits them. */
  knock: true,
};

/** What is asked for at the start of the game. */
export const dressingParts = (): DressingParts => ({ plots: DRESSING.plots, borders: !isOn('barriers'), wear: DRESSING.wear, tracks: isOn('trackBed'), parked: isOn('parkedCars'), graves: isOn('graves'), weeds: isOn('unkraut'), fineWeeds: isOn('realPavements'), onePaving: isOn('realPavements') && isOn('cleanGround'), graffiti: isOn('graffiti'), posters: isOn('posters'), stops: isOn('stopSigns'), gardens: isOn('gaerten'), streetFronts: isOn('streetFronts'), shopRows: isOn('shopRows'), houseModels: isOn('houseModels'), groups: isOn('gardenGroups'), straightFences: isOn('straightFences'), pits: isOn('treePits'), carports: isOn('carports'), sharePosts: isOn('mouldedSigns'), shelters: isOn('mouldedShelters'), tramWires: isOn('tramWires') });
