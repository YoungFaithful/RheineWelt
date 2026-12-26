// Hedges with an uneven top, three shrubs and two small street trees (tools/assets/finer/plants.py), added to the species
// that are there as further variants: they wear the leaves and the bark of those, follow the year with them and need no
// shader, list or picture of their own.
import * as THREE from 'three';
import { isOn } from '../../core/switches';
import type { Part, Species, Variant } from '../vegetation/foliage';
import type { TreePlacement } from '../vegetation/forest';
import type { VariantInfo, VegetationManifest } from '../vegetation/pick-tree';
import { shapes } from './load';

const LEVELS = [0, 1, 2] as const;
const info = (id: string, height: number, crownRadius: number, triangles: number[], camera: VariantInfo['camera'], impostor?: VariantInfo['impostor']): VariantInfo => ({ id, height, crownRadius, triangles, nodes: [], camera, ...(impostor && { impostor }) });
/** The far card of the small fruit tree stands for both small street trees: same height, same kind of crown. */
const CARD = { row: 14, size: 6.521 };
const HEDGE = { shape: 'box', halfLength: 1, halfDepth: 0.57, top: 1.5 } as const;
const shrub = (top: number, radius: number) => ({ shape: 'cylinder', trunkRadius: 0, crownFrom: 0, crownTo: top, crownRadius: radius }) as const;

/** What the rules that choose a tree may know of the new shapes; the shrubs are handed out by `finerPlace`. */
const TREES = [
  info('tree_globe', 6, 1.9, [3944, 1164, 408], { shape: 'cylinder', trunkRadius: 0.34, crownFrom: 2.4, crownTo: 6, crownRadius: 1.8, leafFrom: 2.1 }, CARD),
  info('tree_egg', 6, 1.6, [3976, 1148, 422], { shape: 'cylinder', trunkRadius: 0.33, crownFrom: 2.0, crownTo: 6, crownRadius: 1.5, leafFrom: 1.8 }, CARD),
];
const HEDGES = [0, 1, 2].map((k) => info(`hedge_${k}`, 1.5, 0.35, [1084, 336, 60], HEDGE));
const LAURELS = [info('laurel_round', 1.7, 1.05, [1996, 596, 212], shrub(1.7, 1)), info('laurel_low', 0.85, 1.35, [1700, 584, 224], shrub(0.85, 1.25))];
const RODS = info('rods', 2.3, 1.25, [2568, 644, 272], shrub(2.3, 1.15));

/** Places of the new shapes in their species' lists; null = switch off or file missing. */
let at: { laurel: number; rods: number } | null = null;

export async function withFinerPlants(manifest: VegetationManifest, species: readonly Species[]): Promise<{ manifest: VegetationManifest; species: Species[] }> {
  const same = { manifest, species: [...species] };
  if (!isOn('finerProps')) return same;
  const made = await shapes('plants.glb', ['position', 'normal', 'uv', 'color', '_wind'], 3).catch((e) => (console.warn('vegetation: finer plants not loaded', e), null));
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
        const geometry = made.get(`${v.id}.${l}.${what}`);
        return geometry ? [{ geometry, material: material(what === 'leaf') }] : [];
      })),
    };
  };
  at = { laurel: laurel.variants.length, rods: fruit.variants.length + TREES.length };
  const [fruits, laurels] = [manifest.species['fruit']!, manifest.species['shrub_laurel']!];
  const more: Record<string, Variant[]> = {
    hedge: HEDGES.map((v) => dress(v, hedge)),
    shrub_laurel: [...laurel.variants, ...LAURELS.map((v) => dress(v, laurel))],
    fruit: [...fruit.variants, ...TREES.map((v) => dress(v, fruit)), dress(RODS, fruit)],
  };
  return {
    manifest: { ...manifest, species: { ...manifest.species, hedge: { ...manifest.species['hedge']!, variants: HEDGES }, fruit: { ...fruits, variants: [...fruits.variants, ...TREES] }, shrub_laurel: { ...laurels, variants: [...laurels.variants, ...LAURELS] } } },
    species: species.map((s) => (more[s.id] ? { ...s, variants: more[s.id]! } : s)),
  };
}

/** 0 … 1 from a place, the same on every visit. */
const chance = (x: number, z: number, n: number): number => {
  const h = Math.sin(x * 127.1 + z * 311.7 + n * 74.7) * 43758.5453;
  return h - Math.floor(h);
};

/** A planned hedge piece or shrub in one of the new shapes; everything else as it was planned. */
export function finerPlace(p: TreePlacement): TreePlacement {
  if (!at) return p;
  const r = chance(p.x, p.z, 1);
  if (p.species === 'hedge') return { ...p, variant: r < 0.55 ? 0 : r < 0.82 ? 1 : 2, rotation: p.rotation + (chance(p.x, p.z, 2) < 0.5 ? Math.PI : 0) };
  if (p.species === 'shrub_laurel') return r < 0.35 ? p : { ...p, variant: at.laurel + (r > 0.7 && p.scale < 0.9 ? 1 : 0) };
  // half of the dogwoods become rods that stand bare in winter
  if (p.species === 'shrub_dogwood' && r < 0.5) return { ...p, species: 'fruit', variant: at.rods, scale: (p.scale * 2.4) / RODS.height };
  return p;
}
