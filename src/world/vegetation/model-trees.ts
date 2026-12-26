// Switch `modelTrees`: broadleaf trees grown in Blender (tools/assets/trees) in place of the older models. Trunk, boughs and
// branches are geometry; only the sprays at the tips are pictures: twigs in winter, leaves in summer, on the same cards.
// They have a manifest of their own that is laid over the common one, so nothing of this is loaded while the switch is off.
import * as THREE from 'three';
import { isOn } from '../../core/switches';
import { barkMaterial, foliageMaterial, loadGeometry, twigsMaterial, type Part, type Species } from './foliage';
import type { VegetationManifest } from './pick-tree';

export const modelled = (): boolean => isOn('modelTrees');

interface ModelManifest {
  species: Record<string, VegetationManifest['species'][string] & { twigs: string }>;
  far: { color: string; normal: string; views: number; rows: number; blocks: number; /** Rows of the older species in this sheet. */ kept: Record<string, number> };
}

export interface ModelTrees {
  manifest: VegetationManifest;
  /** Kinds that come from here. */
  ids: ReadonlySet<string>;
  far: ModelManifest['far'];
  load(id: string): Promise<{ bare: () => Promise<Species>; leafy: () => Promise<Species> }>;
}

/** Trees the register or the map names, and where a tree without a name may be a Norway maple. */
const LATIN: Record<string, string> = { Acer: 'maple' };
const MAPLES: Record<string, number> = { street: 2, park: 2, garden: 1 };

/** The common manifest with these trees in it. */
export async function loadModelTrees(base: string, common: VegetationManifest): Promise<ModelTrees> {
  const r = await fetch(`${base}trees/manifest.json`);
  if (!r.ok) throw new Error('trees/manifest.json: not found');
  const own = (await r.json()) as ModelManifest;
  const species = { ...common.species };
  for (const [id, s] of Object.entries(species)) species[id] = { ...s, variants: s.variants.map((v) => (v.impostor ? { ...v, impostor: { ...v.impostor, row: own.far.kept[v.id] ?? 0 } } : v)) };
  Object.assign(species, own.species);
  const { latin, rules } = common.treeRules;
  const known = own.species['maple'] !== undefined;
  const manifest: VegetationManifest = {
    ...common,
    species,
    treeRules: {
      latin: known ? { ...latin, ...LATIN } : latin,
      rules: rules.map((q) => {
        const n = known && (q.kind ?? 'broadleaf') === 'broadleaf' && q.h[0] >= 7.5 && !q.slim ? (q.setting ? Math.max(0, ...q.setting.map((s) => MAPLES[s] ?? 0)) : MAPLES['garden']!) : 0;
        return n ? { ...q, models: [...q.models, ['maple', n] as [string, number]] } : q;
      }),
    },
  };
  const picture = pictures(`${base}trees/textures/`);
  const load = async (id: string): ReturnType<ModelTrees['load']> => {
    const m = own.species[id]!;
    const [parts, bark, barkN] = await Promise.all([loadGeometry(base + m.file), picture.plain(`bark_${id}`, true), picture.plain(`bark_${id}_n`, false)]);
    for (const t of [bark, barkN]) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    const like = (o: object): THREE.MeshStandardMaterial => o as THREE.MeshStandardMaterial;
    const wood = barkMaterial(like({ name: `wood_${id}`, map: bark, normalMap: barkN, normalScale: new THREE.Vector2(1, 1), userData: {} }));
    const made = (cards: THREE.MeshLambertMaterial): Species => ({
      id,
      variants: m.variants.map((v) => ({ ...v, lods: v.nodes.map((n) => parts.get(n)!.map((geometry, k): Part => ({ geometry, material: k ? cards : wood }))) })),
    });
    let [bare, leafy]: (Promise<Species> | null)[] = [null, null];
    return {
      bare: () =>
        (bare ??= Promise.all([picture.levelled(`twig_${m.twigs}`), picture.levelled(`twig_${m.twigs}_cut`)]).then(([map, shadowMap]) =>
          made(twigsMaterial(like({ name: `twigs_${id}`, map, normalMap: picture.flat, normalScale: new THREE.Vector2(1, 1), userData: { translucency: 0, shadowCut: 0.45, shadowMap } }))),
        )),
      leafy: () =>
        (leafy ??= Promise.all([picture.levelled(`leaf_${id}`), picture.plain(`leaf_${id}_n`, false)]).then(([map, normalMap]) =>
          made(foliageMaterial(like({ name: `leaves_${id}`, map, normalMap, normalScale: new THREE.Vector2(0.6, 0.6), userData: { foliage: true, turns: true } }))),
        )),
    };
  };
  return { manifest, ids: new Set(Object.keys(own.species)), far: own.far, load };
}

/** Loads each picture once. */
function pictures(base: string) {
  const got = new Map<string, Promise<THREE.Texture>>();
  const once = (name: string, make: () => Promise<THREE.Texture>): Promise<THREE.Texture> => {
    let t = got.get(name);
    if (!t) got.set(name, (t = make()));
    return t;
  };
  const asIs = { premultiplyAlpha: 'none', colorSpaceConversion: 'none' } as const;
  const decode = async (name: string): Promise<ImageBitmap> => {
    const r = await fetch(`${base}${name}.webp`);
    if (!r.ok) throw new Error(`${name}.webp: not found`);
    return createImageBitmap(await r.blob(), asIs);
  };
  const texture = (image: ImageBitmap, srgb: boolean): THREE.Texture => {
    const t = new THREE.Texture(image as unknown as HTMLImageElement);
    t.flipY = false;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  };
  const flat = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1);
  flat.needsUpdate = true;
  return {
    flat,
    plain: (name: string, srgb: boolean) => once(name, async () => texture(await decode(name), srgb)),
    /** A sheet that brings its own small levels: the picture at the left, the levels stacked at its right side. */
    levelled: (name: string) =>
      once(name, async () => {
        const all = await decode(name);
        const [w, h] = [(all.width * 2) / 3, all.height];
        const levels = [createImageBitmap(all, 0, 0, w, h, asIs)];
        for (let y = 0, a = w / 2, b = h / 2; b >= 1; y += b, a /= 2, b /= 2) levels.push(createImageBitmap(all, w, y, a, b, asIs));
        const made = await Promise.all(levels);
        all.close();
        const t = texture(made[0]!, true);
        t.mipmaps = made as unknown as typeof t.mipmaps;
        t.generateMipmaps = false;
        return t;
      }),
  };
}
