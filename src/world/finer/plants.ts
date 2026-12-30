// Hedges with an uneven top and two small street trees (tools/assets/finer/plants.py), added to the species
// that are there as further variants: they wear the leaves and the bark of those, follow the year with them and need no
// shader, list or picture of their own. Shrubs: shrubs.ts.
import * as THREE from 'three';
import { isOn } from '../../core/switches';
import type { Part, Species, Variant } from '../vegetation/foliage';
import type { TreePlacement } from '../vegetation/forest';
import type { VariantInfo, VegetationManifest } from '../vegetation/pick-tree';
import { shapes } from './load';
import { finerShrubs, shrubFor } from './shrubs';

const LEVELS = [0, 1, 2] as const;
const info = (id: string, height: number, crownRadius: number, triangles: number[], camera: VariantInfo['camera'], impostor?: VariantInfo['impostor']): VariantInfo => ({ id, height, crownRadius, triangles, nodes: [], camera, ...(impostor && { impostor }) });
const HEDGE = { shape: 'box', halfLength: 1, halfDepth: 0.57, top: 1.5 } as const;

/** The two trees, for the rules that choose one. From far the card of the small fruit tree stands for both: same height, same kind of crown. */
const TREES = [
  info('tree_globe', 6, 1.9, [3944, 1164, 408], { shape: 'cylinder', trunkRadius: 0.34, crownFrom: 2.4, crownTo: 6, crownRadius: 1.8, leafFrom: 2.1 }),
  info('tree_egg', 6, 1.6, [3976, 1148, 422], { shape: 'cylinder', trunkRadius: 0.33, crownFrom: 2.0, crownTo: 6, crownRadius: 1.5, leafFrom: 1.8 }),
];
/** Clipped ones (tools/assets/finer/hedges.py): two for any height, two whose leaves are right on a knee-high hedge. */
const CLIPPED = [0, 1, 2, 3].map((k) => info(`clipped_${k}`, 1.5, 0.35, [1010, 317, 28], HEDGE));
const HEDGES = [0, 1, 2].map((k) => info(`hedge_${k}`, 1.5, 0.35, [1084, 336, 60], HEDGE));

let hedges: 'none' | 'uneven' | 'clipped' = 'none';

export async function withFinerPlants(manifest: VegetationManifest, species: readonly Species[]): Promise<{ manifest: VegetationManifest; species: Species[] }> {
  const same = { manifest, species: [...species] };
  if (!isOn('finerProps')) return same;
  const made = await shapes('plants.glb', ['position', 'normal', 'uv', 'color', '_wind'], 3).catch((e) => (console.warn('vegetation: finer plants not loaded', e), null));
  const cut = isOn('clippedHedges') ? await shapes('hedges.glb', ['position', 'normal', 'uv', 'color', '_wind'], 3).catch((e) => (console.warn('vegetation: clipped hedges not loaded', e), null)) : null;
  const of = (id: string): Species | undefined => species.find((s) => s.id === id);
  const [hedge, laurel, fruit] = [of('hedge'), of('shrub_laurel'), of('fruit')];
  if (!made || !hedge || !laurel || !fruit) return same;
  /** The new shapes with the materials of a species: leaves, and what is not leaves. */
  const dress = (v: VariantInfo, like: Species): Variant => {
    const parts = like.variants[0]!.lods[0]!;
    const material = (leafy: boolean): THREE.MeshLambertMaterial => parts.find((p) => !!p.material.userData.foliage === leafy)!.material;
    return {
      ...v,
      lods: LEVELS.map((l) => (['face', 'bark', 'leaf'] as const).flatMap((what): Part[] => {
        const geometry = (made.get(`${v.id}.${l}.${what}`) ?? cut?.get(`${v.id}.${l}.${what}`));
        return geometry ? [{ geometry, material: material(what === 'leaf') }] : [];
      })),
    };
  };
  hedges = cut ? 'clipped' : 'uneven';
  const HEDGE_KINDS = cut ? CLIPPED : HEDGES;
  const fruits = manifest.species['fruit']!;
  // the model trees (vegetation/model-trees.ts) have a sheet of far cards of their own, with other rows
  const trees = TREES.map((v) => ({ ...v, impostor: fruits.variants[0]!.impostor! }));
  const shrubs = await finerShrubs(laurel, { shrub_laurel: manifest.species['shrub_laurel']!.variants[0]!.height, shrub_dogwood: manifest.species['shrub_dogwood']!.variants[0]!.height });
  const more: Record<string, Variant[]> = {
    hedge: HEDGE_KINDS.map((v) => dress(v, hedge)),
    fruit: [...fruit.variants, ...trees.map((v) => dress(v, fruit))],
  };
  return {
    manifest: { ...manifest, species: { ...manifest.species, hedge: { ...manifest.species['hedge']!, variants: HEDGE_KINDS }, fruit: { ...fruits, variants: [...fruits.variants, ...trees] } } },
    species: [...species.map((s) => (more[s.id] ? { ...s, variants: more[s.id]! } : s)), ...shrubs],
  };
}

/** 0 … 1 from a place, the same on every visit. */
const chance = (x: number, z: number, n: number): number => {
  const h = Math.sin(x * 127.1 + z * 311.7 + n * 74.7) * 43758.5453;
  return h - Math.floor(h);
};

/** Which clipped piece: below this height (0.5 = 0.75 m) the one drawn knee-high. `r` = 0 … 1 from its place. */
export const clippedVariant = (scale: number, r: number): number => (scale < 0.5 ? 2 : 0) + (r < 0.5 ? 0 : 1);

/** A planned hedge piece or shrub in one of the new shapes; everything else as it was planned. */
export function finerPlace(p: TreePlacement): TreePlacement {
  if (p.species !== 'hedge') return shrubFor(p) ?? p;
  if (hedges === 'none') return p;
  const r = chance(p.x, p.z, 1);
  const turned = chance(p.x, p.z, 2) < 0.5;
  return { ...p, variant: hedges === 'clipped' ? clippedVariant(p.scale, r) : r < 0.55 ? 0 : r < 0.82 ? 1 : 2, rotation: p.rotation + (turned ? Math.PI : 0), ...(p.rise && turned && { rise: -p.rise }) };
}
