// What the maps draw, and the one place that knows where it comes from. Today: the baked lists of
// the loaded tiles (`fromTiles`).
//
// Another source (the full-area file: streets with names, water, green, blocks, districts, points
// of interest of four districts) needs one more function that returns a `MapData`; the call
// in state.ts then uses it instead. Nothing that draws has to change:
//  - all positions are world metres (x east, z south), lines and rings are [x, z, x, z, …];
//  - `bounds` = everything there is something to draw for, `explored` = the parts that are built:
//    the rest is drawn dimmed and hatched, with "noch nicht erkundet";
//  - names of businesses only through src/core/names.ts, never the raw name.
import { businessName, placeName } from '../../core/names';
import type { Bounds, TileData } from '../../core/types';
import type { SymbolKind } from './symbols';

/** Three widths of streets, and paths. */
export type Tier = 'major' | 'minor' | 'small' | 'path';

export interface MapStreet {
  line: readonly number[];
  tier: Tier;
  /** Metres. */
  width: number;
  /** Real street name; it is written along the street. */
  name?: string;
  bridge?: boolean;
  /** Order in which names get their place: 0 first. */
  rank: number;
}
export type AreaLook = 'built' | 'paved' | 'sport' | 'park' | 'grass' | 'forest';
export interface MapPlace {
  name: string;
  x: number;
  z: number;
  /** Shown from this zoom (pixels per metre) on. */
  zoom: number;
  look: 'district' | 'green' | 'water' | 'building';
  /** Pixels lower than its point, because a symbol stands there. */
  below?: number;
}
/** A symbol with the text a player reads for it. */
export interface MapMark {
  id: string;
  kind: SymbolKind;
  x: number;
  z: number;
  label: string;
  /** A small star on it: a race on one of the region's featured streets, or a showpiece. */
  star?: boolean;
}

export interface MapData {
  bounds: Bounds;
  explored: Bounds[];
  streets: MapStreet[];
  /** Tunnels for cars: drawn dashed, and in full on the small map of somebody who is in one. */
  tunnels: MapStreet[];
  rails: (readonly number[])[];
  /** A surface has `rings` (outline, then holes), a stream has `line`. */
  water: { rings?: readonly (readonly number[])[]; line?: readonly number[]; width?: number }[];
  areas: { rings: readonly (readonly number[])[]; look: AreaLook }[];
  /** Outlines of buildings, or of whole blocks. */
  blocks: (readonly number[])[];
  /** The same for the squares of a large world: read when they are painted for the first time. */
  later: { square: Bounds; blocks: () => (readonly number[])[] }[];
  places: MapPlace[];
  marks: MapMark[];
}

const TIERS: Record<string, Tier> = {
  motorway: 'major', trunk: 'major', primary: 'major', secondary: 'major', tertiary: 'minor', residential: 'minor', unclassified: 'minor',
  living_street: 'minor', service: 'small', construction: 'small', road: 'small', pedestrian: 'path', footway: 'path', path: 'path', steps: 'path', cycleway: 'path', bridleway: 'path', track: 'path',
};
const RANKS = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'living_street'];

const AREAS: Record<string, AreaLook> = {
  residential: 'built', industrial: 'built', school_ground: 'built', construction: 'built', farmyard: 'built', railway_land: 'built',
  park: 'park', nature_reserve: 'park', garden: 'park', sports_ground: 'park', orchard: 'park', cemetery: 'park', allotments: 'park',
  grass: 'grass', meadow: 'grass', farmland: 'grass', wetland: 'grass', forest: 'forest', scrub: 'forest', hedge_area: 'forest',
  square: 'paved', platform: 'paved', parking: 'paved', road_area: 'paved', pitch: 'sport', sports_track: 'sport', playground: 'sport', sand: 'sport',
};
/** Bottom to top. */
const ORDER: AreaLook[] = ['built', 'park', 'grass', 'forest', 'paved', 'sport'];

const FOOD = ['cafe', 'restaurant', 'fast_food', 'biergarten', 'pub', 'bar', 'ice_cream', 'nightclub'];
const HEALTH = ['pharmacy', 'doctors', 'physician', 'dentist', 'physiotherapist', 'counselling', 'hospital', 'clinic', 'hearing_aids'];
const PUBLIC = ['school', 'kindergarten', 'childcare', 'library', 'social_facility', 'community_centre', 'sports_centre', 'townhall', 'police', 'fire_station', 'post_office'];
const SIGHT = ['castle', 'museum', 'place_of_worship', 'theatre', 'farm'];
/** Drawn as an area, a stop or part of something else. */
const LEFT_OUT = ['park', 'bus_station', 'sports_hall', 'taxi'];

function poiKind(type: string): SymbolKind | null {
  if (LEFT_OUT.includes(type)) return null;
  return FOOD.includes(type) ? 'food' : HEALTH.includes(type) ? 'health' : PUBLIC.includes(type) ? 'public' : SIGHT.includes(type) ? 'sight' : 'store';
}

function placeZoom(kind: string, type: string | undefined, name: string): number {
  if (kind === 'building') return name === 'Schloss Benrath' || type === 'train_station' ? 0 : 1.6;
  if (type === 'park') return name === 'Schlosspark Benrath' ? 0 : 1.6;
  return type === 'water' ? 1.1 : 2;
}

/** The points of interest of a tile as the bake writes them. */
interface Poi {
  id: string;
  type: string;
  name?: string;
  x: number;
  z: number;
}

export function fromTiles(tiles: readonly TileData[], bounds: Bounds): MapData {
  const d: MapData = { bounds, explored: [bounds], streets: [], tunnels: [], rails: [], water: [], areas: [], blocks: [], later: [], places: [], marks: [] };
  const named = new Set<string>();
  const stops = new Map<string, { x: number; z: number }[]>();
  for (const t of tiles) {
    for (const r of t.roads) {
      if (r.footway === 'sidewalk') continue;
      const base = r.class.replace('_link', '');
      const tier = TIERS[base];
      if (!tier) continue;
      const rank = RANKS.indexOf(base);
      if (r.tunnel && (tier === 'path' || tier === 'small')) continue; // passages and the ramps of garages
      (r.tunnel ? d.tunnels : d.streets).push({ line: r.line, tier, width: r.width, name: r.name, bridge: r.bridge, rank: rank < 0 ? RANKS.length : rank });
    }
    for (const r of t.rails ?? []) if (!r.tunnel) d.rails.push(r.line);
    for (const w of t.water) if (!w.tunnel) d.water.push({ rings: w.rings, line: w.line, width: w.width });
    for (const a of t.areas ?? []) if (AREAS[a.kind]) d.areas.push({ rings: a.rings, look: AREAS[a.kind]! });
    // 53001 and 51009 are bridges and their walls: the road on the bridge shows them
    const blocks = (): number[][] => t.buildings.filter((b) => !/^(53001|51009)/.test(b.fn)).map((b) => b.ring);
    if (t.square) d.later.push({ square: t.square, blocks });
    else for (const b of blocks()) d.blocks.push(b);
    for (const n of t.names ?? []) {
      const name = placeName(n);
      if (!name || n.name === 'Innenhof' || named.has(name)) continue; // cut at a tile border: once is enough
      named.add(name);
      const look = n.kind === 'district' ? 'district' : n.kind === 'building' ? 'building' : n.type === 'water' ? 'water' : 'green';
      d.places.push({ name, x: n.x, z: n.z, zoom: placeZoom(n.kind, n.type, n.name!), look });
    }
    for (const p of t.points ?? []) {
      if (p.kind !== 'tram_stop' && p.kind !== 'bus_stop') continue;
      const label = `Haltestelle ${p.name ?? ''}`.trim();
      // one symbol for both directions
      const same = stops.get(label) ?? [];
      if (same.some((o) => Math.hypot(o.x - p.x, o.z - p.z) < 60)) continue;
      stops.set(label, [...same, p]);
      d.marks.push({ id: p.id, kind: 'stop', x: p.x, z: p.z, label });
    }
    for (const p of (t as { pois?: Poi[] }).pois ?? []) {
      const kind = poiKind(p.type);
      if (kind) d.marks.push({ id: p.id, kind, x: p.x, z: p.z, label: businessName({ id: p.id, type: p.type, name: p.name }) });
    }
  }
  d.areas.sort((a, b) => ORDER.indexOf(a.look) - ORDER.indexOf(b.look));
  const sights = d.marks.filter((m) => m.kind === 'sight');
  for (const p of d.places) if (sights.some((m) => Math.hypot(m.x - p.x, m.z - p.z) < 25)) p.below = p.name.length > 15 ? 26 : 19;
  d.places.sort((a, b) => a.zoom - b.zoom);
  return d;
}
