// Where jobs are offered (places.json, made by tools/jobs/places.py from the open map).
import { businessName } from '../../../core/names';
import type { Ware } from './delivery';
import data from '@region/content/jobs/places.json';

export interface Kitchen {
  /** Id in the map data. */
  id: string;
  /** Kind in the map data: `restaurant`, `fast_food` … */
  type: string;
  ware: Ware;
  /** The name in the map data. Missing where `special` is set: no real business is shown in that role. */
  name?: string;
  invented: string;
  /** Offers the special delivery too. */
  special?: boolean;
  district?: string;
  street?: string;
  x: number;
  z: number;
}

export const KITCHENS = data.kitchens as readonly Kitchen[];

export interface Spot {
  id: string;
  name: string;
  invented?: string;
  /** Where its mark stands. */
  street?: string;
  x: number;
  z: number;
}
/** Taxi ranks, named after the station or street beside them: no business, the name stays in every build. */
export const RANKS: readonly Spot[] = data.ranks;
/** Hospitals with an ambulance bay. */
export const HOSPITALS: readonly Spot[] = data.hospitals;
export const hospitalName = (h: Spot): string => businessName({ id: h.id, type: 'hospital', name: h.name, ...(h.invented && { invented: h.invented }) });

/** Where taxis are sent: stations, sights, theatres, markets, hotels, pubs. */
export interface Destination extends Spot {
  type: string;
  /** A hotel, pub, cinema, private stage or museum, club: its name follows the names switch. */
  business?: boolean;
}
export const DESTINATIONS = data.goals as readonly Destination[];
export const destinationName = (d: Destination): string => (d.business ? businessName({ id: d.id, type: d.type, name: d.name }) : d.name);

/** The invented name, or the real one in a build with real names (src/core/names.ts); a kitchen of the special delivery always shows the invented one. */
export const kitchenName = (k: Kitchen): string => (k.special ? k.invented : businessName(k));
