// Published ground put right when a tile is loaded (switch `palaceGround`): points of the height grid that a bake left too high
// or too low beside a building, and path strips that were baked where there are none, over modelled steps or across a yard.
// What is mended where is content of the region (content/ground/mend.json). The files of the world stay as they are.
import mend from '@region/content/ground/mend.json';
import { isOn } from '../../core/switches';
import type * as THREE from 'three';
import type { HeightTile } from '../heightgrid';

type Rings = readonly (readonly number[])[];
interface BareRule {
  /** [x, z, ...] */
  ring?: number[];
  /** Id of an area in the tile's data.json. */
  area?: string;
  /** Kinds of surface as in roads.glb; all paths without it. */
  of?: string[];
}
interface TileMend {
  heights?: [number, number, number][];
  bare?: BareRule[];
  covered?: { ring: number[] }[];
}
interface Place {
  x0: number;
  z0: number;
  size: number;
}
/** Ground without the path strips that were baked on it. */
export interface Bare {
  rings: Rings;
  of: string[] | null;
}

const STEP = 2;
const mendOf = (tile: string): TileMend | undefined => (isOn('palaceGround') ? (mend.tiles as unknown as Record<string, TileMend | undefined>)[tile] : undefined);

/** Writes the mended points into a tile's grid. */
export function mendHeights(tile: string, h: HeightTile, points = mendOf(tile)?.heights ?? []): void {
  for (const [x, z, y] of points) h.heights[((z - h.z0) / STEP) * h.samples + (x - h.x0) / STEP] = y;
}

/** Outlines of ordinary houses that stand inside a model: their picture goes, the solid walls stay. */
export const coveredIn = (tile: string): number[][] => (mendOf(tile)?.covered ?? []).map((c) => c.ring);

/** The bare places of a tile. */
export function bareIn(tile: string, areas: readonly { id: string; rings?: number[][] }[]): Bare[] {
  return (mendOf(tile)?.bare ?? []).flatMap((b) => {
    const rings = b.ring ? [b.ring] : areas.filter((a) => a.id === b.area).flatMap((a) => a.rings ?? []);
    return rings.length ? [{ rings, of: b.of ?? null }] : [];
  });
}

/** Even-odd: a ring in a ring is a hole. */
function inside(rings: Rings, x: number, z: number): boolean {
  let is = false;
  for (const r of rings)
    for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2)
      if (r[i + 1]! > z !== r[j + 1]! > z && x < ((r[j]! - r[i]!) * (z - r[i + 1]!)) / (r[j + 1]! - r[i + 1]!) + r[i]!) is = !is;
  return is;
}

/** Takes the strips of one surface off the bare places: triangles whose middle lies there. */
export function stripPaths(geometry: THREE.BufferGeometry, kind: string, bare: readonly Bare[]): void {
  const here = kind.startsWith('path_') ? bare.filter((b) => !b.of || b.of.includes(kind.replace('_edge', ''))) : [];
  if (!here.length) return;
  const P = geometry.getAttribute('position');
  const I = geometry.index!;
  const keep: number[] = [];
  for (let k = 0; k < I.count; k += 3) {
    const t = [I.getX(k), I.getX(k + 1), I.getX(k + 2)];
    const x = t.reduce((s, i) => s + P.getX(i), 0) / 3;
    const z = t.reduce((s, i) => s + P.getZ(i), 0) / 3;
    if (!here.some((b) => inside(b.rings, x, z))) keep.push(...t);
  }
  if (keep.length < I.count) geometry.setIndex(keep);
}

/** Which ground the streets hide (a bit per triangle), without the bare places. */
export function showBare(hide: Uint8Array, at: Place, bare: readonly Bare[]): Uint8Array {
  if (!bare.length) return hide;
  const out = hide.slice();
  const n = at.size / STEP;
  for (let k = 0; k < n * n * 2; k++) {
    if (!((out[k >> 3]! >> (k & 7)) & 1)) continue;
    const far = k & 1 ? 2 / 3 : 1 / 3; // the second triangle of a cell is the south-eastern one
    const x = at.x0 + (((k >> 1) % n) + far) * STEP;
    const z = at.z0 + (Math.floor((k >> 1) / n) + far) * STEP;
    if (bare.some((b) => inside(b.rings, x, z))) out[k >> 3]! &= ~(1 << (k & 7));
  }
  return out;
}
