// Which far tiles are held, shown and loaded next. Pure functions, tested in
// tests/unit/overview.test.ts; overview.ts applies the result.

import { gap as tileDistance, type TileSpot } from '../tiles/rules';

export { tileDistance };

export interface FarSpec {
  /** Metres to the end of the far view; the haze closes before it. */
  far: number;
  /** At most this many tiles are held on the graphics card. */
  tiles: number;
  /** Photos of tiles nearer than this have 512 px a side, the others 256. */
  sharp: number;
  /** Tree shapes stand up to here; the photo shows the trees beyond. */
  trees: number;
}

export type FarQuality = 'low' | 'medium' | 'high';

export const FAR: Record<FarQuality, FarSpec> = {
  low: { far: 1800, tiles: 60, sharp: 400, trees: 350 },
  medium: { far: 2600, tiles: 90, sharp: 800, trees: 800 },
  high: { far: 3600, tiles: 130, sharp: 1200, trees: 1400 },
};

/** A tile stays until it is this much beyond the far distance, so that it is not fetched again and again. */
export const KEEP = 300;
/** A photo changes back to the small one only this far beyond `sharp`. */
export const SHARP_KEEP = 150;

/** Bytes on the graphics card of a square photo with its smaller levels. */
export const photoBytes = (px: number): number => Math.round((px * px * 4 * 4) / 3);

/** The most the photos can take with a quality level: the sharp ones that fit within the distance, the rest small. */
export function photoBudget(s: FarSpec, tileSize = 500): number {
  const reach = s.sharp + SHARP_KEEP;
  // tiles that a circle of this radius can touch
  const sharp = Math.min(s.tiles, Math.ceil((Math.PI * reach * reach + 4 * 2 * reach * tileSize) / tileSize ** 2 + 1));
  return sharp * photoBytes(512) + (s.tiles - sharp) * photoBytes(256);
}

export interface Eye {
  x: number;
  z: number;
}

/**
 * The tiles to hold for a place, the most urgent first: those in the picture by distance, then
 * those beside and behind it (they are needed as soon as one turns round). Never a tile that is
 * shown in detail, never more than the budget. `ahead`: where he will be soon, in the air.
 */
export function wantedTiles<T extends TileSpot>(tiles: readonly T[], eye: Eye, inView: (t: T) => boolean, spec: FarSpec, detailed: ReadonlySet<string>, ahead: Eye | null = null): T[] {
  const list: { t: T; rank: number }[] = [];
  for (const t of tiles) {
    if (detailed.has(t.id)) continue;
    const d = Math.min(tileDistance(t, eye.x, eye.z), ahead ? tileDistance(t, ahead.x, ahead.z) : Infinity);
    if (d < spec.far) list.push({ t, rank: d + (inView(t) ? 0 : spec.far) });
  }
  // the budget goes by distance alone, so that turning round does not swap tiles
  if (list.length > spec.tiles) {
    list.sort((a, b) => (a.rank % spec.far) - (b.rank % spec.far));
    list.length = spec.tiles;
  }
  return list.sort((a, b) => a.rank - b.rank).map((e) => e.t);
}

/**
 * In the air nothing hides the edge of the far view, and no detailed square stands in for a far one: the whole circle
 * is held, with what comes into it during the next seconds.
 */
export function aloft(s: FarSpec, size = 500): FarSpec {
  const r = s.far;
  return { ...s, tiles: Math.ceil((Math.PI * r * r + 4 * r * size) / size ** 2 + 1 + (2 * r) / size + 4) };
}

/** Whether a held tile goes: shown in detail now, beyond the far distance, or pushed out by nearer ones. */
export function dropTile(t: TileSpot, eye: Eye, spec: FarSpec, detailed: ReadonlySet<string>, held: number, wanted: ReadonlySet<string>): boolean {
  if (detailed.has(t.id)) return true;
  if (wanted.has(t.id)) return false;
  return held > spec.tiles || tileDistance(t, eye.x, eye.z) > spec.far + KEEP;
}

/** Side of the photo a tile should have, given the one it has now (0 = none yet). */
export function photoSize(distance: number, spec: FarSpec, now: number): 256 | 512 {
  if (now === 512) return distance > spec.sharp + SHARP_KEEP ? 256 : 512;
  return distance < spec.sharp ? 512 : 256;
}
