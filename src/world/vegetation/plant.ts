// Decides what stands where: every tree, bush and stretch of hedge from the tile layers becomes a
// placement for forest.ts, plus what the player bumps into and what the camera stays out of.
// Pure: no three.js objects, no loading.
import type { GardenPlant } from '../dressing/gardens/design';
import type { AreaShape, BarrierLine, BoxCollision, GroundAt, KeepOut, PostCollision, RoadLine } from '../../core/types';
import { TREE_CONIFER, type ShrubRecord, type TreeRecord } from '../layers';
import { RingIndex, RoadIndex } from '../lines';
import { onPlatform } from '../stations/plan';
import type { TreePlacement } from './forest';
import { alongLine, chainCells, fillArea, hedgeWidth, type HedgePiece } from './hedges';
import { pickTree, pruneForStreet, type Setting, type VegetationManifest } from './pick-tree';

/** Up to this height and trunk (radius, metres, as drawn) a tree counts as young and thin. */
const YOUNG = { height: 9, trunk: 0.18 };
/** `measured`: radius of the model's trunk with the 0.25 m the camera keeps from it. */
const young = (h: number, measured = 0.25, wide = 1): { young?: number } => (h <= YOUNG.height && (measured - 0.25) * wide <= YOUNG.trunk ? { young: h } : {});

const FOREST_FLOOR = 6;
const DRIVEN = /^(residential|tertiary|secondary|primary|unclassified|living_street)/;
/** Hedges mapped as an area carry no height. */
const AREA_HEDGE_HEIGHT = 1.2;
const HEDGE_MODEL = { height: 1.5, length: 2 };

export interface PlantTile {
  id: string;
  trees: TreeRecord[];
  species: { name: string }[];
  shrubs: ShrubRecord[];
  roads: RoadLine[];
  barriers: BarrierLine[];
  areas: AreaShape[];
  buildings: { ring: number[] }[];
}

export interface PlantedTile {
  id: string;
  posts: PostCollision[];
  boxes: BoxCollision[];
  keepOut: KeepOut[];
}

export interface PlantStats {
  trees: number;
  shrubs: number;
  hedgePieces: number;
  hedgeMetres: number;
  /** In the data but not drawn: the point lies inside a building outline. */
  treesInBuildings: number;
  species: Record<string, number>;
}

export interface Planted {
  placements: TreePlacement[];
  tiles: PlantedTile[];
  stats: PlantStats;
}

/** `only`: plants this tile alone; the others say what lies round it. */
export function plantWorld(tiles: readonly PlantTile[], manifest: VegetationManifest, groundAt: GroundAt, classAt: (x: number, z: number) => number, only?: string): Planted {
  const placements: TreePlacement[] = [];
  const stats: PlantStats = { trees: 0, shrubs: 0, hedgePieces: 0, hedgeMetres: 0, treesInBuildings: 0, species: {} };
  const areas = tiles.flatMap((t) => t.areas);
  const ways = new RoadIndex(tiles.flatMap((t) => t.roads));
  const streets = new RoadIndex(tiles.flatMap((t) => t.roads).filter((r) => DRIVEN.test(r.class)));
  const buildings = new RingIndex(tiles.flatMap((t) => t.buildings.map((b) => b.ring)));
  const parks = new RingIndex(areas.filter((a) => a.kind === 'park' || a.kind === 'garden').map((a) => a.rings[0]!));
  const woods = new RingIndex(areas.filter((a) => a.kind === 'forest').map((a) => a.rings[0]!));
  const rowTrees = tiles.flatMap((t) => t.trees.filter((r) => r.flags & 1));

  const out = (only === undefined ? tiles : tiles.filter((t) => t.id === only)).map((tile): PlantedTile => {
    const made: PlantedTile = { id: tile.id, posts: [], boxes: [], keepOut: [] };

    for (const t of tile.trees) {
      if (buildings.has(t.x, t.z) || onPlatform(t.x, t.z)) {
        stats.treesInBuildings++;
        continue;
      }
      const inRow = (t.flags & 1) === 1;
      const byStreet = streets.nearest(t.x, t.z, 7) !== null;
      const setting: Setting = inRow
        ? t.h < 14 && !byStreet
          ? 'clipped'
          : 'avenue'
        : classAt(t.x, t.z) === FOREST_FLOOR || woods.has(t.x, t.z)
          ? 'forest'
          : parks.has(t.x, t.z)
            ? 'park'
            : byStreet
              ? 'street'
              : 'garden';
      const species = t.species ? tile.species[t.species - 1]?.name : undefined;
      const p = pickTree(manifest, { id: `${t.x.toFixed(2)},${t.z.toFixed(2)},${t.seed}`, x: t.x, y: t.y, z: t.z, h: t.h, r: t.r, kind: t.kind === TREE_CONIFER ? 'conifer' : 'broadleaf', species }, setting);
      if (setting === 'clipped') p.rotation = rowDirection(t, rowTrees) ?? p.rotation;
      const variant = manifest.species[p.species]!.variants[p.variant]!;
      pruneForStreet(p, variant, t.h, t.room);
      placements.push(p);
      stats.trees++;
      stats.species[p.species] = (stats.species[p.species] ?? 0) + 1;
      const shape = variant.camera;
      const wide = p.scale * (p.spread ?? 1);
      // the measured trunk of the model, without the extra 0.25 m the camera keeps from it
      const radius = Math.min(0.5, Math.max(0.2, ((shape.trunkRadius ?? 0) - 0.25) * wide));
      made.posts.push({ x: t.x, z: t.z, y0: t.y - 0.5, y1: t.y + Math.min(4, t.h), radius, ...young(t.h, shape.trunkRadius, wide) });
      made.keepOut.push(crown(p, shape));
    }

    for (const s of tile.shrubs) {
      if (s.hedge || onPlatform(s.x, s.z)) continue;
      const r = (s.seed + 0.5) / 256;
      const q = (s.seed * 37 + Math.round(s.x * 10) * 11) % 256 / 256;
      const id = r < 0.5 ? 'shrub_dogwood' : 'shrub_laurel';
      const v = manifest.species[id]!.variants[0]!;
      const scale = Math.max(0.7, Math.min(s.h, 3.2)) / v.height;
      const x = s.x + (r - 0.5) * 0.6;
      const z = s.z + (q - 0.5) * 0.6;
      const p: TreePlacement = {
        species: id,
        variant: 0,
        x,
        y: groundAt(x, z) ?? 0,
        z,
        rotation: q * 6.283,
        scale,
        spread: Math.min(1.6, Math.max(0.6, 1.1 / (v.crownRadius * scale))),
        tint: [0.88 + 0.24 * r, 0.94 + 0.12 * q, 0.88],
      };
      placements.push(p);
      stats.shrubs++;
      made.keepOut.push(crown(p, v.camera));
    }

    const pieces: HedgePiece[] = [];
    // no hedge grows across a way: leave the gap the map leaves out
    const onWay = crossing(ways);
    for (const b of tile.barriers) {
      if (b.kind !== 'hedge') continue;
      const h = b.height ?? 1.6;
      pieces.push(...alongLine(b.line, h, b.width ?? hedgeWidth(h), onWay));
    }
    for (const chain of chainCells(tile.shrubs.filter((s) => s.hedge))) {
      const h = Math.max(0.8, chain.height);
      pieces.push(...alongLine(chain.line, h, hedgeWidth(h), onWay));
    }
    for (const a of tile.areas) if (a.kind === 'hedge_area') pieces.push(...fillArea(a.rings[0]!, a.height ?? AREA_HEDGE_HEIGHT));

    const hedges = growHedges(pieces, manifest, groundAt);
    placements.push(...hedges.placements);
    made.boxes.push(...hedges.boxes);
    made.keepOut.push(...hedges.keepOut);
    stats.hedgePieces += hedges.boxes.length;
    stats.hedgeMetres += hedges.metres;
    return made;
  });
  return { placements, tiles: out, stats };
}

export interface Hedges {
  placements: TreePlacement[];
  boxes: BoxCollision[];
  keepOut: KeepOut[];
  metres: number;
}

/** Hedges along lines, with a gap where a way crosses: for those that come with their tile. */
export function plantHedges(lines: readonly { line: readonly number[]; height: number; tint?: [number, number, number] }[], roads: readonly RoadLine[], manifest: VegetationManifest, groundAt: GroundAt): Hedges {
  const ways = new RoadIndex(roads);
  return growHedges(lines.flatMap((b) => alongLine(b.line, b.height, hedgeWidth(b.height), crossing(ways)).map((q) => (b.tint ? { ...q, tint: b.tint } : q))), manifest, groundAt);
}

/** Trees and shrubs that a garden's plan asks for (src/world/dressing/gardens/design.ts). */
export function plantGardens(plants: readonly GardenPlant[], manifest: VegetationManifest, groundAt: GroundAt): Pick<Hedges, 'placements' | 'keepOut'> & { posts: PostCollision[] } {
  const out: ReturnType<typeof plantGardens> = { placements: [], keepOut: [], posts: [] };
  for (const g of plants) {
    const y = groundAt(g.x, g.z);
    if (y === null) continue;
    const id = `${g.x.toFixed(2)},${g.z.toFixed(2)},${g.seed}`;
    const q = (g.seed % 997) / 997;
    if (g.species === 'shrub_laurel' || g.species === 'shrub_dogwood') {
      const v = manifest.species[g.species]!.variants[0]!;
      const scale = g.h / v.height;
      const p: TreePlacement = { species: g.species, variant: 0, x: g.x, y, z: g.z, rotation: q * 6.283, scale, spread: Math.min(1.6, Math.max(0.6, g.r / (v.crownRadius * scale))), tint: [0.9 + 0.2 * q, 0.96, 0.88] };
      out.placements.push(p);
      out.keepOut.push(crown(p, v.camera));
      continue;
    }
    const p = pickTree(manifest, { id, x: g.x, y, z: g.z, h: g.h, r: g.r, kind: g.species === 'spruce' ? 'conifer' : 'broadleaf' }, 'garden');
    const { camera } = manifest.species[p.species]!.variants[p.variant]!;
    const radius = Math.min(0.4, Math.max(0.1, ((camera.trunkRadius ?? 0) - 0.25) * p.scale * (p.spread ?? 1)));
    out.placements.push(p);
    out.posts.push({ x: g.x, z: g.z, y0: y - 0.5, y1: y + Math.min(4, g.h), radius, ...young(g.h, camera.trunkRadius, p.scale * (p.spread ?? 1)) });
    out.keepOut.push(crown(p, camera));
  }
  return out;
}

const crossing = (ways: RoadIndex) => (x: number, z: number): boolean => {
  const w = ways.nearest(x, z, 6);
  return w !== null && w.distance < w.road.width / 2 - 0.3;
};

function growHedges(pieces: readonly (HedgePiece & { tint?: [number, number, number] })[], manifest: VegetationManifest, groundAt: GroundAt): Hedges {
  const out: Hedges = { placements: [], boxes: [], keepOut: [], metres: 0 };
  const depth = 2 * manifest.species['hedge']!.variants[0]!.camera.halfDepth!;
  for (const h of pieces) {
    const y = groundAt(h.x, h.z);
    if (y === null) continue;
    const scale = h.height / HEDGE_MODEL.height;
    // 3 % longer than its share, so that neighbours overlap instead of showing a slit
    out.placements.push({ species: 'hedge', variant: 0, x: h.x, y, z: h.z, rotation: h.rotation, scale, spread: h.width / (depth * scale), along: (h.length / HEDGE_MODEL.length) * 1.03, tint: h.tint ?? [1, 1, 1] });
    out.metres += h.length;
    const hx = h.length / 2;
    const hz = h.width / 2;
    out.boxes.push({ x: h.x, z: h.z, y0: y - 0.5, y1: y + h.height, hx, hz, rotation: h.rotation, sort: 'hedge' });
    out.keepOut.push({ shape: 'box', x: h.x, z: h.z, y0: y, y1: y + h.height + 0.15, hx, hz: hz + 0.1, rotation: h.rotation });
  }
  return out;
}

function crown(p: TreePlacement, c: VegetationManifest['species'][string]['variants'][number]['camera']): KeepOut {
  const wide = p.scale * (p.spread ?? 1);
  return { shape: 'cylinder', x: p.x, z: p.z, y0: p.y + Math.max((c.crownFrom ?? 0) * p.scale, p.stem ?? 0), y1: p.y + (c.crownTo ?? 0) * p.scale, radius: (c.crownRadius ?? 0) * wide, trunk: (c.trunkRadius ?? 0) * wide, foot: p.y };
}

/** Heading that puts a model's x axis along the row a tree stands in; null without a neighbour. */
function rowDirection(t: TreeRecord, row: readonly TreeRecord[]): number | null {
  let best: TreeRecord | null = null;
  let d = 14;
  for (const o of row) {
    const e = Math.hypot(o.x - t.x, o.z - t.z);
    if (o !== t && e > 0.5 && e < d) {
      d = e;
      best = o;
    }
  }
  return best && Math.atan2(-(best.z - t.z), best.x - t.x);
}
