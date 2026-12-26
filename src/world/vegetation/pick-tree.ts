// Turns one real tree into a model, following the rule table in public/vegetation/manifest.json.
import type { TreePlacement } from './forest';
import { varied } from './variety';

export type Setting = 'clipped' | 'avenue' | 'forest' | 'park' | 'street' | 'garden';

export interface RealTree {
  id: string;
  x: number;
  y: number;
  z: number;
  h: number;
  r: number;
  kind: 'broadleaf' | 'conifer';
  /** Latin name, if known. */
  species?: string;
}

export interface VariantInfo {
  id: string;
  height: number;
  crownRadius: number;
  triangles: number[];
  nodes: string[];
  impostor?: { row: number; size: number };
  /** Model trees come in sizes, 0 = young; a tree takes the one nearest to its height. */
  size?: number;
  /** Space a camera stays out of, metres in model space. */
  camera: { shape: 'cylinder' | 'box'; trunkRadius?: number; crownFrom?: number; /** Height of the very lowest leaf. */ leafFrom?: number; crownTo?: number; crownRadius?: number; halfLength?: number; halfDepth?: number; top?: number };
}

/** The parts of public/vegetation/manifest.json the game reads. */
export interface VegetationManifest {
  species: Record<string, { file: string; scale: [number, number]; variants: VariantInfo[] }>;
  impostors: { color: string; normal: string; views: number; rows: number };
  treeRules: {
    latin: Record<string, string>;
    rules: { kind?: string; setting?: Setting[]; h: [number, number]; slim?: number; models: [string, number][] }[];
  };
}

/** 0 … 1, always the same for the same text. */
const hash = (s: string): number => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  h ^= h >>> 15;
  h = Math.imul(h, 2246822519);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
};

/** Any of them; of trees in several sizes any that needs the least stretching. */
function pickVariant(variants: readonly VariantInfo[], h: number, dice: number): number {
  if (variants[0]!.size === undefined) return Math.floor(dice * variants.length);
  const off = (v: VariantInfo): number => Math.abs(Math.log(h / v.height));
  const size = variants.reduce((a, b) => (off(b) < off(a) ? b : a)).size;
  const fit = variants.flatMap((v, i) => (v.size === size ? [i] : []));
  return fit[Math.floor(dice * fit.length)]!;
}

export function pickTree(manifest: VegetationManifest, t: RealTree, setting: Setting): TreePlacement {
  const { latin, rules } = manifest.treeRules;
  const slim = t.r / t.h;
  let id = t.species ? latin[t.species.split(' ')[0]!] : undefined;
  if (!id) {
    const rule = rules.find((r) => (r.kind ?? 'broadleaf') === t.kind && (!r.setting || r.setting.includes(setting)) && t.h >= r.h[0] && t.h < r.h[1] && (!r.slim || slim < r.slim));
    const models = rule?.models ?? [['lime', 1]];
    let d = hash(t.id) * models.reduce((s, m) => s + m[1], 0);
    id = models.find((m) => (d -= m[1]) <= 0)?.[0] ?? models[0]![0];
  }
  const variants = manifest.species[id]!.variants;
  const variant = pickVariant(variants, t.h, hash(`${t.id}v`));
  const v = variants[variant]!;
  const scale = t.h / v.height;
  const spread = Math.min(1.2, Math.max(0.8, t.r / (v.crownRadius * scale)));
  // lighter and darker, yellower and bluer trees
  const [light, hue] = varied() ? [0.17, 0.24] : [0.1, 0.12];
  const k = 1 - light + 2 * light * hash(`${t.id}k`);
  const w = hue * (hash(`${t.id}w`) - 0.5);
  return { species: id, variant, x: t.x, y: t.y, z: t.z, rotation: hash(`${t.id}a`) * 6.283, scale, spread, tint: [k * (1 + w), k, k * (1 - w)] };
}

/** Lorries and the bus pass below this. */
export const CLEAR_HEIGHT = 4.3;
/** Smaller trees cannot be pruned that high; they are kept slim instead. */
const PRUNED_FROM = 7;
/** The outermost leaves reach beyond the measured crown radius. */
const OUTER_LEAVES = 1.15;

/**
 * A street tree is pruned up over the carriageway: no leaf lower than CLEAR_HEIGHT where the crown
 * reaches over it. `room` = metres from the trunk to the carriageway. Changes `p`.
 */
export function pruneForStreet(p: TreePlacement, variant: VariantInfo, h: number, room: number): void {
  const c = variant.camera;
  const lowest = c.leafFrom ?? c.crownFrom ?? 0;
  const reach = (c.crownRadius ?? 0) * p.scale * OUTER_LEAVES;
  if (reach * (p.spread ?? 1) <= room || lowest * p.scale >= CLEAR_HEIGHT) return;
  if (h >= PRUNED_FROM) p.stem = CLEAR_HEIGHT;
  else p.spread = Math.max(0.2, room / reach);
}
