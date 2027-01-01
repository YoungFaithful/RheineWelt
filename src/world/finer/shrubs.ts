// Garden shrubs as plants (tools/assets/finer/shrubs.py): stems, branches and twigs with a few leaves on each card, four
// plants of each of eight kinds, a bed of earth at the foot. They stand where a shrub was planned; kind, plant, size, turn
// and tone come from the place. Kinds that lose their leaves show their wood in winter.
import * as THREE from 'three';
import { dataUrl } from '../../core/base';
import { isOn } from '../../core/switches';
import { barkMaterial, foliageMaterial, type Part, type Species } from '../vegetation/foliage';
import type { TreePlacement } from '../vegetation/forest';
import { leavesOnCore, twigsFromBothSides } from './closed';
import { shapes } from './load';

/** Height and half width of the four plants of a kind, as the script prints them. */
const KINDS: Record<string, { sizes: [number, number][]; bare?: true }> = {
  forsythia: { sizes: [[1.8, 1.1], [2.08, 0.97], [1.94, 1.16], [2.2, 1.03]], bare: true },
  lilac: { sizes: [[2.43, 1.1], [2.81, 0.97], [2.62, 1.16], [2.97, 1.03]], bare: true },
  dogwood: { sizes: [[1.71, 1.05], [1.98, 0.92], [1.84, 1.1], [2.09, 0.98]], bare: true },
  rhododendron: { sizes: [[1.4, 1.1], [1.61, 0.97], [1.5, 1.16], [1.71, 1.03]] },
  laurel: { sizes: [[1.71, 1.0], [1.98, 0.87], [1.84, 1.04], [2.09, 0.93]] },
  box: { sizes: [[0.85, 0.49], [0.99, 0.43], [0.92, 0.52], [1.04, 0.46]] },
  yew: { sizes: [[1.71, 0.89], [1.98, 0.78], [1.84, 0.94], [2.09, 0.83]] },
  thuja: { sizes: [[2.07, 0.48], [2.39, 0.42], [2.23, 0.51], [2.53, 0.45]] },
};
/** What a planned shrub may be, each with the share up to which it is chosen. */
const INSTEAD: Record<string, [string, number][]> = {
  shrub_laurel: [['laurel', 0.3], ['rhododendron', 0.56], ['yew', 0.76], ['thuja', 0.88], ['box', 1]],
  shrub_dogwood: [['forsythia', 0.36], ['lilac', 0.64], ['dogwood', 1]],
};
/** Young, grown, old. */
const AGES = [0.78, 1, 1.24];

/** 0 … 1 from a place, the same on every visit. */
const chance = (x: number, z: number, n: number): number => {
  const h = Math.sin(x * 127.1 + z * 311.7 + n * 74.7) * 43758.5453;
  return h - Math.floor(h);
};

const idOf = (kind: string): string => `shrub_of_${kind}`;
let heights: Record<string, number> | null = null;

/** Pale grain for wood and earth, made here: their colour stands in the points. */
function grain(): THREE.DataTexture {
  const n = 64;
  const d = new Uint8Array(n * n * 4);
  for (let i = 0; i < n * n; i++) {
    const v = 205 + 50 * chance(i % n, Math.floor(i / n / 5), 3) * chance(i % n, Math.floor(i / n), 4);
    d.set([v, v, v, 255], i * 4);
  }
  const t = new THREE.DataTexture(d, n, n);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}
/** For materials that look like one with a relief, so that they share its shader. */
function even(): THREE.DataTexture {
  const t = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1);
  t.needsUpdate = true;
  return t;
}

/** Nothing of a shrub is open from any side (closed.ts). */
function close(made: Awaited<ReturnType<typeof shapes>>): void {
  for (const [kind, k] of Object.entries(KINDS))
    for (let n = 0; n < k.sizes.length; n++) {
      const [boughs, name] = [made.get(`${kind}_${n}.1.leaf`)!, (level: number, part: string): string => `${kind}_${n}.${level}.${part}`];
      for (const level of [0, 1, 2]) {
        const wood = made.get(name(level, 'bark'))!;
        if (!k.bare) made.set(name(level, 'leaf'), leavesOnCore(made.get(name(level, 'leaf'))!, wood, boughs));
        made.set(name(level, 'bark'), twigsFromBothSides(wood));
      }
    }
}

/** The new kinds beside the old ones; an empty list if the files are missing. `like`: a shrub whose shaders they share. */
export async function finerShrubs(like: Species, planned: Record<string, number>): Promise<Species[]> {
  const load = async (): Promise<[Awaited<ReturnType<typeof shapes>>, THREE.Texture]> =>
    Promise.all([shapes('shrubs.glb', ['position', 'normal', 'uv', 'color', '_wind'], 3), new THREE.TextureLoader().loadAsync(dataUrl('/models/finer/shrub_leaves.webp'))]);
  const got = await load().catch((e) => (console.warn('vegetation: finer shrubs not loaded', e), null));
  if (!got) return [];
  const [made, sheet] = got;
  sheet.flipY = false;
  sheet.colorSpace = THREE.SRGBColorSpace;
  const parts = like.variants[0]!.lods[0]!.map((p) => p.material);
  const [oldLeaf, oldBark] = [parts.find((m) => m.userData.foliage), parts.find((m) => !m.userData.foliage)];
  const plain = (map: THREE.Texture, old: THREE.MeshLambertMaterial | undefined, name: string): THREE.MeshStandardMaterial =>
    new THREE.MeshStandardMaterial({ name, map, normalMap: old?.normalMap ? even() : null });
  const leaves = (turns: boolean): THREE.MeshLambertMaterial => {
    const m = foliageMaterial(plain(sheet, oldLeaf, 'shrub leaves'));
    m.userData.turns = turns;
    m.userData.low = true;
    return m;
  };
  const [stays, falls, wood] = [leaves(false), leaves(true), barkMaterial(plain(grain(), oldBark, 'shrub wood'))];
  heights = planned;
  if (isOn('closedBushes')) close(made);
  return Object.entries(KINDS).map(([kind, k]) => ({
    id: idOf(kind),
    variants: k.sizes.map(([height, wide], n) => {
      const lods = [0, 1, 2].map((level): Part[] => [
        { geometry: made.get(`${kind}_${n}.${level}.bark`)!, material: wood },
        { geometry: made.get(`${kind}_${n}.${level}.leaf`)!, material: k.bare ? falls : stays },
      ]);
      return {
        id: `${kind}_${n}`, height, crownRadius: wide, nodes: [], lods,
        triangles: lods.map((l) => l.reduce((sum, p) => sum + p.geometry.index!.count / 3, 0)),
        camera: { shape: 'cylinder' as const, trunkRadius: 0, crownFrom: 0, crownTo: height, crownRadius: wide },
      };
    }),
  }));
}

/** A new shrub as it stands in winter: the same lists, without its leaves where it loses them. Null for anything else. */
export function bareShrub(s: Species): Species | null {
  const kind = Object.keys(KINDS).find((k) => idOf(k) === s.id);
  if (!kind) return null;
  if (!KINDS[kind]!.bare) return s;
  const none = (p: Part): Part => {
    const geometry = p.geometry.clone();
    geometry.setDrawRange(0, 0);
    return { ...p, geometry };
  };
  return { ...s, variants: s.variants.map((v) => ({ ...v, lods: v.lods.map((l) => l.map((p) => (p.material.userData.foliage ? none(p) : p))) })) };
}

/** The plant that stands for a planned shrub; null = none of ours. */
export function shrubFor(p: TreePlacement): TreePlacement | null {
  const list = INSTEAD[p.species];
  if (!heights || !list) return null;
  const tall = p.scale * heights[p.species]!; // as planned
  const r = chance(p.x, p.z, 1);
  let kind = list.find(([, to]) => r < to)![0];
  if (kind === 'box' && tall > 1.5) kind = 'yew';
  const variant = Math.floor(chance(p.x, p.z, 5) * 4);
  const [high] = KINDS[kind]!.sizes[variant]!;
  // the leaves keep about their size: a plant is not made much larger or smaller than it was drawn
  const scale = Math.min(1.3, Math.max(0.55, (tall * AGES[Math.floor(chance(p.x, p.z, 6) * 3)]!) / high));
  const tone = 0.86 + 0.26 * chance(p.x, p.z, 7);
  return {
    ...p, species: idOf(kind), variant, scale, spread: 0.9 + 0.22 * chance(p.x, p.z, 8), rotation: chance(p.x, p.z, 9) * Math.PI * 2,
    tint: [tone * (0.93 + 0.16 * chance(p.x, p.z, 10)), tone, tone * (0.88 + 0.16 * chance(p.x, p.z, 11))],
  };
}
