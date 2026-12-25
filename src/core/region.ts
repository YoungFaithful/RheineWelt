// The region this build is for: regions/<REGION>/region.json (regions/README.md). `@region` is an alias set in
// vite.config.ts; TypeScript always checks the default region.
import data from '@region/region.json';

export interface Region {
  id: string;
  /** The game's title as players see it. */
  title: string;
  /** The town or area. */
  name: string;
  country: string;
  /** Coordinate system of the world: UTM on ETRS89, "EPSG:258" and the zone. */
  crs: string;
  /** What is 0, 0 in the world: easting and northing in metres. */
  origin: { e: number; n: number };
  /** Where the save lies in localStorage; without it a key made from the id. */
  saveKey?: string;
  texts: { loading: string; intro: string };
  /** The baked world that belongs to the region; null = none is published. */
  world: { version: string; manifest: string; sha256: string } | null;
}

export const REGION: Region = data;
