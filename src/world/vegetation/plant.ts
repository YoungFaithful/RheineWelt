// Decides what stands where: every tree, bush and stretch of hedge from the tile layers becomes a
// placement for forest.ts, plus what the player bumps into and what the camera stays out of.
// Pure: no three.js objects, no loading.
import type { GardenPlant } from '../dressing/gardens/design';
import type { AreaShape, BarrierLine, BoxCollision, GroundAt, KeepOut, PostCollision, RoadLine } from '../../core/types';
import { TREE_CONIFER, type ShrubRecord, type TreeRecord } from '../layers';
import { RingIndex, RoadIndex } from '../lines';
import { leafCode } from '../autumn';
import { onPlatform } from '../stations/plan';
import { isOn } from '../../core/switches';
import type { TreePlacement } from './forest';
import { isDriven } from '../drives/driven';
import { alongLine, chainCells, fillArea, hedgeAt, hedgeLeaf, hedgeLook, hedgeWidth, type HedgePiece } from './hedges';
import { Neighbours, pickTree, pruneForStreet, shapesFor, type Setting, type VegetationManifest } from './pick-tree';

/** Up to this height and trunk (radius, metres, as drawn) a tree counts as young and thin. */
const YOUNG = { height: 9, trunk: 0.18 };
/** `measured`: radius of the model's trunk with the 0.25 m the camera keeps from it. */
const young = (h: number, measured = 0.25, wide = 1): { young?: number } => (h <= YOUNG.height && (measured - 0.25) * wide <= YOUNG.trunk ? { young: h } : {});

const FOREST_FLOOR = 6;
/** A bush brings a low bed of earth about its foot. On a slope that would stand out of the ground as a dark disc: it goes down to the lowest ground round it. */
function footOf(groundAt: GroundAt, x: number, z: number): number {
  const y = groundAt(x, z) ?? 0;
  const low = Math.min(...([[0.7, 0], [-0.7, 0], [0, 0.7], [0, -0.7]] as const).map(([a, b]) => groundAt(x + a, z + b) ?? y));
  return y - low > 0.1 ? Math.max(low, y - 0.5) : y;
}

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
  water?: readonly Stream[];
}

export interface Stream {
  line?: number[];
  width?: number;
  tunnel?: unknown;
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
  const byHouse = besideHouse(buildings);
  const streams = tiles.flatMap((t) => t.water ?? []);
  const rowTrees = tiles.flatMap((t) => t.trees.filter((r) => r.flags & 1));

  const out = (only === undefined ? tiles : tiles.filter((t) => t.id === only)).map((tile): PlantedTile => {
    const near = new Neighbours(); // tile by tile: the same trees whichever tiles are there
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
      const y = groundAt(t.x, t.z) ?? t.y; // a tree of an evened row stands beside its measured place
      const p = pickTree(manifest, { id: `${t.x.toFixed(2)},${t.z.toFixed(2)},${t.seed}`, x: t.x, y, z: t.z, h: t.h, r: t.r, kind: t.kind === TREE_CONIFER ? 'conifer' : 'broadleaf', species }, setting, near, shapesFor(t, setting, byHouse(t.x, t.z), t.room < BESIDE, fall(groundAt, t.x, t.z, STEEP.reach) > STEEP.fall));
      p.leaf = leafCode(p.species, t.x, t.z, species, inRow || setting === 'street');
      if (setting === 'clipped') p.rotation = rowDirection(t, rowTrees) ?? p.rotation;
      const variant = manifest.species[p.species]!.variants[p.variant]!;
      const wide = p.scale * (p.spread ?? 1);
      const bole = Math.max(0, (variant.camera.trunkRadius ?? 0) - 0.25) * wide;
      const off = offBank(t, Math.min(1.5, bole * 1.8 + 0.1), streams);
      // never out of the tile it is planted with
      if (off && Math.floor((t.x + off.x) / 500) === Math.floor(t.x / 500) && Math.floor((t.z + off.z) / 500) === Math.floor(t.z / 500)) {
        [p.x, p.z] = [t.x + off.x, t.z + off.z];
        p.y = groundAt(p.x, p.z) ?? p.y;
      }
      p.y -= sunk(fall(groundAt, p.x, p.z, bole * (variant.shape === 'old' ? ROOTS.old : ROOTS.reach)), p.scale);
      pruneForStreet(p, variant, t.h, t.room);
      placements.push(p);
      stats.trees++;
      stats.species[p.species] = (stats.species[p.species] ?? 0) + 1;
      const shape = variant.camera;
      // the measured trunk of the model, without the extra 0.25 m the camera keeps from it
      const radius = Math.min(0.5, Math.max(0.2, ((shape.trunkRadius ?? 0) - 0.25) * wide));
      made.posts.push({ x: p.x, z: p.z, y0: p.y - 0.5, y1: p.y + Math.min(4, t.h), radius, ...young(t.h, shape.trunkRadius, wide) });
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
        y: footOf(groundAt, x, z),
        z,
        rotation: q * 6.283,
        scale,
        spread: Math.min(1.6, Math.max(0.6, 1.1 / (v.crownRadius * scale))),
        tint: shrubTint(r, q),
      };
      placements.push(p);
      stats.shrubs++;
      made.keepOut.push(crown(p, v.camera));
    }

    const pieces: Grown[] = [];
    const grow = (own: number, some: HedgePiece[]): void => void pieces.push(...some.map((q) => ({ ...q, own })));
    // no hedge grows across a way: leave the gap the map leaves out
    const onWay = crossing(ways);
    for (const b of tile.barriers) {
      if (b.kind !== 'hedge') continue;
      const h = b.height ?? 1.6;
      grow(b.own ?? hedgeAt(b.line[0]!, b.line[1]!), alongLine(b.line, h, b.width ?? hedgeWidth(h), onWay));
    }
    for (const chain of chainCells(tile.shrubs.filter((s) => s.hedge))) {
      const h = Math.max(0.8, chain.height);
      grow(hedgeAt(chain.first.x, chain.first.z), alongLine(chain.line, h, hedgeWidth(h), onWay));
    }
    for (const a of tile.areas) if (a.kind === 'hedge_area') grow(hedgeAt(a.rings[0]![0]!, a.rings[0]![1]!), fillArea(a.rings[0]!, a.height ?? AREA_HEDGE_HEIGHT));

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
export function plantHedges(lines: readonly { line: readonly number[]; height: number; own?: number }[], roads: readonly RoadLine[], manifest: VegetationManifest, groundAt: GroundAt): Hedges {
  const ways = new RoadIndex(roads);
  return growHedges(lines.flatMap((b) => alongLine(b.line, b.height, hedgeWidth(b.height), crossing(ways)).map((q) => ({ ...q, own: b.own ?? hedgeAt(b.line[0]!, b.line[1]!) }))), manifest, groundAt);
}

/** Trees and shrubs that a garden's plan asks for (src/world/dressing/gardens/design.ts). */
export function plantGardens(plants: readonly GardenPlant[], manifest: VegetationManifest, groundAt: GroundAt, near = new Neighbours()): Pick<Hedges, 'placements' | 'keepOut'> & { posts: PostCollision[] } {
  const out: ReturnType<typeof plantGardens> = { placements: [], keepOut: [], posts: [] };
  for (const g of plants) {
    const y = groundAt(g.x, g.z);
    if (y === null) continue;
    const id = `${g.x.toFixed(2)},${g.z.toFixed(2)},${g.seed}`;
    const q = (g.seed % 997) / 997;
    if (g.species === 'shrub_laurel' || g.species === 'shrub_dogwood') {
      const v = manifest.species[g.species]!.variants[0]!;
      const scale = g.h / v.height;
      const p: TreePlacement = { species: g.species, variant: 0, x: g.x, y, z: g.z, rotation: q * 6.283, scale, spread: Math.min(1.6, Math.max(0.6, g.r / (v.crownRadius * scale))), tint: isOn('greenFamily') ? shrubTint((q * 7.3) % 1, q) : [0.9 + 0.2 * q, 0.96, 0.88] };
      out.placements.push(p);
      out.keepOut.push(crown(p, v.camera));
      continue;
    }
    const p = pickTree(manifest, { id, x: g.x, y, z: g.z, h: g.h, r: g.r, kind: g.species === 'spruce' ? 'conifer' : 'broadleaf' }, 'garden', near, shapesFor(g, 'garden', true, false));
    const { camera } = manifest.species[p.species]!.variants[p.variant]!;
    const radius = Math.min(0.4, Math.max(0.1, ((camera.trunkRadius ?? 0) - 0.25) * p.scale * (p.spread ?? 1)));
    out.placements.push(p);
    out.posts.push({ x: g.x, z: g.z, y0: y - 0.5, y1: y + Math.min(4, g.h), radius, ...young(g.h, camera.trunkRadius, p.scale * (p.spread ?? 1)) });
    out.keepOut.push(crown(p, camera));
  }
  return out;
}

/** The ground is steep where it falls so far within so many metres of a foot. */
const STEEP = { reach: 2, fall: 0.5 };
/** Roots of the models: how far they reach in trunk radii, and how deep under the foot they go at scale 1, less what has to stay covered. */
const ROOTS = { reach: 2.4, old: 3.9, deep: 0.6, most: 0.7 };

/** How far the ground falls from a foot to its lowest place round it, metres. */
export function fall(groundAt: GroundAt, x: number, z: number, reach: number): number {
  const y = groundAt(x, z);
  if (y === null || reach < 0.3) return 0; // a young tree has no roots to show
  let low = y;
  for (let k = 0; k < 8; k++) low = Math.min(low, groundAt(x + Math.sin((k * Math.PI) / 4) * reach, z + Math.cos((k * Math.PI) / 4) * reach) ?? y);
  return y - low;
}
/** How much lower a tree stands on a slope, so that no root hangs in the air on the lower side. */
export const sunk = (falls: number, scale: number): number => Math.min(ROOTS.most, Math.max(0, falls - ROOTS.deep * scale));

/** Wall or stones along a stream, metres. */
const BANK = 0.4;

/** How far a trunk stands back from a stream so that its roots do not look out of the bank wall. Null where it is far enough, or has no room behind it. */
export function offBank(t: { x: number; z: number; room: number }, reach: number, streams: readonly Stream[]): { x: number; z: number } | null {
  let [short, x, z] = [0.05, 0, 0];
  for (const { line, width = 2, tunnel } of streams) {
    if (!line || tunnel) continue;
    for (let i = 0; i + 3 < line.length; i += 2) {
      const [ax, az, dx, dz] = [line[i]!, line[i + 1]!, line[i + 2]! - line[i]!, line[i + 3]! - line[i + 1]!];
      const f = Math.min(1, Math.max(0, ((t.x - ax) * dx + (t.z - az) * dz) / (dx * dx + dz * dz || 1)));
      const [ox, oz] = [t.x - ax - f * dx, t.z - az - f * dz];
      const d = Math.hypot(ox, oz);
      const lacks = width / 2 + BANK + reach - d;
      if (d > 0.1 && lacks > short) [short, x, z] = [lacks, ox / d, oz / d];
    }
  }
  const step = Math.min(short, 2, Math.max(0, t.room - 1.3));
  return (x || z) && step > 0.05 ? { x: x * step, z: z * step } : null;
}

/** A crown this near to a house front or a carriageway has no room there, metres. */
const BESIDE = 8;
const AROUND = [0, 1, 2, 3, 4, 5, 6, 7].flatMap((k) => [BESIDE / 2, BESIDE].map((d) => [Math.cos((k * Math.PI) / 4) * d, Math.sin((k * Math.PI) / 4) * d] as const));
const besideHouse = (buildings: RingIndex) => (x: number, z: number): boolean => AROUND.some(([a, b]) => buildings.has(x + a, z + b));

/** Bushes differ in brightness more than in hue: beside each other a green that leans to red or blue looks like another camera. */
const shrubTint = (r: number, q: number): [number, number, number] => {
  if (!isOn('greenFamily')) return [0.88 + 0.24 * r, 0.94 + 0.12 * q, 0.88];
  const [k, w] = [0.86 + 0.24 * r, 0.07 * (q - 0.5)];
  return [k * (1 + w), k, k * (1 - w)];
};
const crossing = (ways: RoadIndex) => (x: number, z: number): boolean => {
  if (isDriven(x, z)) return true;
  const w = ways.nearest(x, z, 6);
  return w !== null && w.distance < w.road.width / 2 - 0.3;
};

/** Steeper than this no hedge is cut along the ground, metres per metre. */
const TOO_STEEP = 0.8;
/**
 * How a hedge piece stands on the ground between its two ends. Neighbours share the height of their joint, so the top runs on without
 * steps and no gap opens under the foot.
 */
export function onSlope(h: Pick<HedgePiece, 'x' | 'z' | 'length' | 'rotation'>, middle: number, groundAt: GroundAt): { y: number; rise: number } {
  const [dx, dz] = [(Math.cos(h.rotation) * h.length) / 2, (-Math.sin(h.rotation) * h.length) / 2];
  const [a, b] = [groundAt(h.x - dx, h.z - dz) ?? middle, groundAt(h.x + dx, h.z + dz) ?? middle];
  const rise = (b - a) / h.length;
  return Math.abs(rise) > TOO_STEEP ? { y: Math.min(a, b, middle), rise: 0 } : { y: (a + b) / 2, rise };
}
type Grown = HedgePiece & { own: number };

function growHedges(pieces: readonly Grown[], manifest: VegetationManifest, groundAt: GroundAt): Hedges {
  const out: Hedges = { placements: [], boxes: [], keepOut: [], metres: 0 };
  const depth = 2 * manifest.species['hedge']!.variants[0]!.camera.halfDepth!;
  for (const h of pieces) {
    const middle = groundAt(h.x, h.z);
    if (middle === null) continue;
    const { y, rise } = isOn('clippedHedges') ? onSlope(h, middle, groundAt) : { y: middle, rise: 0 };
    const scale = h.height / HEDGE_MODEL.height;
    // 3 % longer than its share, so that neighbours overlap instead of showing a slit
    out.placements.push({ species: 'hedge', variant: 0, x: h.x, y, z: h.z, rotation: h.rotation, scale, spread: h.width / (depth * scale), along: (h.length / HEDGE_MODEL.length) * 1.03, tint: hedgeLook(h.own).tint, leaf: hedgeLeaf(h.own), ...(rise && { rise }) });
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
