// Which detailed tiles are loaded and dropped, and in which order. Pure functions, tested in
// tests/unit/tile-loading.test.ts; stream.ts applies the result.

export interface Reach {
  /** A tile this near (metres to its edge) is loaded … */
  load: number;
  /** … and dropped when everybody is farther than this. */
  drop: number;
}

/** More than the 707 m between opposite tiles of a 2 x 2 world, so that such a world stays whole. */
export const REACH: Reach = { load: 400, drop: 750 };
/** By picture quality: near, normal, far. */
export const REACHES: Record<'low' | 'medium' | 'high', Reach> = { low: { load: 200, drop: 450 }, medium: REACH, high: REACH };
/** Seconds the look ahead covers: whoever drives fast gets the tiles on his way first. */
const AHEAD = [0, 2, 4, 6];
/** On the way ahead a tile is wanted when the path comes this near. */
const AHEAD_REACH = 200;

export interface TileSpot {
  id: string;
  x0: number;
  z0: number;
}

/** Something that must have ground under it: the player, the parked car. Speeds in m/s. */
export interface Anchor {
  x: number;
  z: number;
  vx: number;
  vz: number;
}

/** Metres on the map from a point to the tile; 0 inside. */
export const gap = (t: TileSpot, x: number, z: number, size = 500): number =>
  Math.hypot(Math.max(t.x0 - x, 0, x - t.x0 - size), Math.max(t.z0 - z, 0, z - t.z0 - size));

/** Those with a finite rank, the lowest first. Asked while driving: notes are made only of those. */
export function ranked<T>(list: readonly T[], rank: (t: T) => number): T[] {
  const out: { t: T; r: number }[] = [];
  for (const t of list) {
    const r = rank(t);
    if (r < Infinity) out.push({ t, r });
  }
  return out.sort((a, b) => a.r - b.r).map((e) => e.t);
}

/** Seconds-weighted urgency of a tile; Infinity = not wanted. */
export function urgency(t: TileSpot, anchors: readonly Anchor[], reach: Reach, size: number): number {
  let best = Infinity;
  for (const a of anchors) {
    for (const s of AHEAD) {
      const d = gap(t, a.x + a.vx * s, a.z + a.vz * s, size);
      if (d < (s === 0 ? reach.load : Math.min(AHEAD_REACH, reach.load))) best = Math.min(best, d + s * 40);
    }
  }
  return best;
}

/** Whoever is in the air. Heights over the terrain, metres; speeds in m/s, `sinking` positive downwards. */
export const AIR = {
  /** From here on he is in the air, not on a roof's edge or a bridge: the way ahead gets its solids before anything is drawn. */
  aloft: 20,
  /** Higher than this in `SOON` seconds, and faster than `slow`: the far view is enough, nothing comes in, nothing is read. */
  low: 90,
  slow: 15,
};
const SOON = 12;
/** The solids are made for so many seconds of the way ahead, and this far beside it. */
const FOOTING = [0, 1, 2, 3, 4, 5, 6, 7, 8];
const BESIDE = 60;

export type Flight = 'ground' | 'low' | 'high';

/** `was`: what it was a moment ago; near the limit it stays that. */
export function flightOf(height: number, sinking: number, speed: number, was: Flight = 'high'): Flight {
  if (height < AIR.aloft) return 'ground';
  return speed > AIR.slow && height - Math.max(0, sinking) * SOON > AIR.low + (was === 'low' ? 25 : 0) ? 'high' : 'low';
}

/** Squares below and ahead of somebody in the air that need their solids, the first he reaches first. */
export function footing<T extends TileSpot>(tiles: readonly T[], a: Anchor, size = 500): T[] {
  return ranked(tiles, (t) => FOOTING.find((s) => gap(t, a.x + a.vx * s, a.z + a.vz * s, size) < BESIDE) ?? Infinity);
}

/** Tiles to load, the most urgent first. */
export function toLoad<T extends TileSpot>(tiles: readonly T[], anchors: readonly Anchor[], loaded: ReadonlySet<string>, reach: Reach, size = 500): T[] {
  return ranked(tiles, (t) => (loaded.has(t.id) ? Infinity : urgency(t, anchors, reach, size)));
}

/** Loaded tiles to drop, the farthest first. Nothing goes that would be wanted again at once. */
export function toDrop<T extends TileSpot>(tiles: readonly T[], anchors: readonly Anchor[], loaded: ReadonlySet<string>, reach: Reach, size = 500): T[] {
  if (!anchors.length) return [];
  return ranked(tiles, (t) => {
    const d = loaded.has(t.id) && urgency(t, anchors, reach, size) === Infinity ? Math.min(...anchors.map((a) => gap(t, a.x, a.z, size))) : 0;
    return d > reach.drop ? -d : Infinity;
  });
}

/** At the start: the tiles under somebody's feet with their eight neighbours. */
export function atStart<T extends TileSpot>(tiles: readonly T[], anchors: readonly Anchor[], size = 500): T[] {
  return tiles.filter((t) => anchors.some((a) => Math.abs(Math.floor(a.x / size) - Math.round(t.x0 / size)) <= 1 && Math.abs(Math.floor(a.z / size) - Math.round(t.z0 / size)) <= 1));
}
