// Statues of a landmark modelled with Blender (tools/assets/props/lion.py, figures.py) in the place of the simple ones that are part of its
// model; switches `statues` (lions) and `gardenFigures`. Which work stands where is content of the region: content/landmarks/statues.json. The simple ones are taken out by
// the boxes of the same switch in content/landmarks/finish.json. The world folder and the bodies for physics stay as they are.
import * as THREE from 'three';
import data from '@region/content/landmarks/statues.json';
import { dataUrl } from '../core/base';
import { isOn, type SwitchName } from '../core/switches';
import { InstanceLayer, type LayerItem, type LayerModel } from './dressing/layer';
import type { KitMaterials } from './dressing/materials';
import { mouldedModels } from './dressing/moulded';

export interface Statue {
  id: string;
  /** Its own switch; none = `statues`. */
  switch?: SwitchName;
  model: string;
  /** The left hand for the right one. */
  mirror?: boolean;
  at: [number, number, number];
  /** Compass degrees. */
  front: number;
  scale?: number;
}

const FILES: Record<string, string> = { lion: 'lion.glb', 'garland-plinth': 'garland-plinth.glb', pan: 'figure-pan.glb', flora: 'figure-flora.glb' };
/** Metres up to which each level is drawn. The last one is seen across the pond. */
export const STATUE_LEVELS = { near: 12, mid: 45, far: 700 } as const;

const all = (): Statue[] => Object.entries(data).flatMap(([k, v]) => (k === 'about' ? [] : (v as unknown as Statue[]).filter((s) => isOn(s.switch ?? 'statues'))));

/** The same shape for the other hand. */
export function mirrored(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const out = g.clone();
  for (const name of ['position', 'normal']) {
    const a = out.getAttribute(name);
    for (let i = 0; i < a.count; i++) a.setX(i, -a.getX(i));
  }
  const index = out.getIndex()!;
  for (let i = 0; i < index.count; i += 3) {
    const b = index.getX(i + 1);
    index.setX(i + 1, index.getX(i + 2));
    index.setX(i + 2, b);
  }
  out.computeBoundingSphere();
  return out;
}

export function statueItems(statues: readonly Statue[]): LayerItem[] {
  return statues.map(({ id, model, mirror, at, front, scale = 1 }) => ({
    id: `statue:${id}`,
    model: mirror ? `${model}-mirrored` : model,
    // front = −z at 0 degrees = north; the compass turns the other way round than y
    matrix: new THREE.Matrix4().makeRotationY(-THREE.MathUtils.degToRad(front)).scale(new THREE.Vector3(scale, scale, scale)).setPosition(...at),
  }));
}

/** All statues of the region, always there; null when there are none or a file is missing. They wear the street kit's shader with pictures
 *  of their own, one set of painted sandstone for all (tools/assets/props/stone_pictures.py). */
export async function statueLayer(kit: Pick<KitMaterials, 'repaint'>): Promise<InstanceLayer | null> {
  const statues = all();
  if (!statues.length) return null;
  const material = await kit.repaint(dataUrl('/models/props/stone'));
  const models = new Map<string, LayerModel>();
  for (const name of new Set(statues.map((s) => s.model))) {
    const found = (await mouldedModels(FILES[name]!, material, STATUE_LEVELS, 2.6))?.get(name);
    if (!found) return null;
    models.set(name, found);
    if (statues.some((s) => s.model === name && s.mirror)) models.set(`${name}-mirrored`, { ...found, levels: found.levels.map((l) => ({ ...l, parts: l.parts.map((q) => ({ ...q, geometry: mirrored(q.geometry) })) })) });
  }
  const layer = new InstanceLayer('statues', models);
  layer.add('statues', statueItems(statues));
  layer.reveal('statues');
  return layer;
}
