// Latitude/longitude (ETRS89 ≈ WGS84) -> world metres. Contract: docs/contracts/world.md.
// Transverse Mercator, UTM in the zone of the region (32: central meridian 9° E) on the GRS80 ellipsoid,
// Krüger series to n^4 (sub-millimetre inside the zone). Twin of bake.py `latlon_to_world`.

import { REGION } from './region';

const ORIGIN_E = REGION.origin.e;
const ORIGIN_N = REGION.origin.n;
/** "EPSG:25832" = ETRS89 / UTM zone 32N. */
const ZONE = Number(/^EPSG:258(\d\d)$/.exec(REGION.crs)?.[1]);
if (!ZONE) throw new Error(`region.json, "crs": ${REGION.crs} is not a UTM zone on ETRS89 (EPSG:258…)`);

const A_AXIS = 6378137.0;
const FLAT = 1 / 298.257222101;
const K0 = 0.9996;
const LON0 = ((ZONE * 6 - 183) * Math.PI) / 180;
const FALSE_E = 500000;

const N1 = FLAT / (2 - FLAT);
const N2 = N1 * N1;
const N3 = N2 * N1;
const N4 = N3 * N1;
const A_BAR = (A_AXIS / (1 + N1)) * (1 + N2 / 4 + N4 / 64);
const ALPHA = [
  N1 / 2 - (2 / 3) * N2 + (5 / 16) * N3 + (41 / 180) * N4,
  (13 / 48) * N2 - (3 / 5) * N3 + (557 / 1440) * N4,
  (61 / 240) * N3 - (103 / 140) * N4,
  (49561 / 161280) * N4,
];
const ECC = (2 * Math.sqrt(N1)) / (1 + N1);

/** Latitude/longitude in degrees -> UTM easting/northing in metres, in the zone of the region. */
function latLonToUtm32(lat: number, lon: number): { e: number; n: number } {
  const phi = (lat * Math.PI) / 180;
  const dLon = (lon * Math.PI) / 180 - LON0;
  const s = Math.sin(phi);
  const t = Math.sinh(Math.atanh(s) - ECC * Math.atanh(ECC * s));
  const xi = Math.atan2(t, Math.cos(dLon));
  const eta = Math.atanh(Math.sin(dLon) / Math.sqrt(1 + t * t));
  let e = eta;
  let n = xi;
  for (let j = 1; j <= 4; j++) {
    const a = ALPHA[j - 1]!;
    e += a * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta);
    n += a * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta);
  }
  return { e: FALSE_E + K0 * A_BAR * e, n: K0 * A_BAR * n };
}

/** Latitude/longitude in degrees -> world x (east) and z (south). North is −z. */
export function latLonToWorld(lat: number, lon: number): XZ {
  const { e, n } = latLonToUtm32(lat, lon);
  return { x: e - ORIGIN_E, z: -(n - ORIGIN_N) };
}

/** Compass bearing in degrees (0 = north, 90 = east) -> heading in radians (see runtime contract). */
export function compassToHeading(deg: number): number {
  return (-deg * Math.PI) / 180;
}

/** Unit vector on the ground for a heading: heading 0 looks north (−z), positive turns left (west). */
export function headingToDir(heading: number): XZ {
  return { x: -Math.sin(heading), z: -Math.cos(heading) };
}

/** A place on the ground in world metres. */
export interface XZ {
  x: number;
  z: number;
}
export interface Pose extends XZ {
  heading: number;
}

/** Metres between two places. */
export const apart = (a: XZ, b: XZ): number => Math.hypot(a.x - b.x, a.z - b.z);

/** The heading that looks from one place to the other. */
export const headingTo = (from: XZ, to: XZ): number => Math.atan2(-(to.x - from.x), -(to.z - from.z));

/** The nearest of them within `reach` metres; of two equally near the later one. */
export function nearest<T>(list: Iterable<T>, placeOf: (one: T) => XZ, at: XZ, reach: number): T | null {
  let best: T | null = null;
  for (const one of list) {
    const d = apart(placeOf(one), at);
    if (d > reach) continue;
    best = one;
    reach = d;
  }
  return best;
}
