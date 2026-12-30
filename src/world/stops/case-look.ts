// The timetable cases on the posts of the stops, modelled with Blender (tools/assets/props/stop_case.py); switch `mouldedCases`. A box of
// sheet steel on two bands, a door with a stepped frame, hinges and lock, a pane. The sheet in it is drawn by look.ts. Farther
// off, and in mirrors, the plain box of the sign (look.ts) stands for it.
import type * as THREE from 'three';
import type { Placed } from '../dressing/catalogue';
import type { LayerItem, LayerModel } from '../dressing/layer';
import { mouldedShapes } from '../dressing/moulded';
import { stopSign } from './plan';

/** Metres up to which each level is drawn; at the last one the sign changes to its far shape, which has a box. */
export const CASE_LEVELS = { near: 9, mid: 22 } as const;

/** Drawn with the materials of the parked cars; null when the file is missing. */
export async function caseModels(opaque: THREE.Material, glass: THREE.Material): Promise<Map<string, LayerModel> | null> {
  const shapes = await mouldedShapes('stop-case.glb');
  if (!shapes) return null;
  return new Map((['flag', 'box'] as const).map((look) => [look, {
    levels: Object.entries(CASE_LEVELS).map(([level, to]) => ({
      parts: ([['opaque', opaque], ['glass', glass]] as const).flatMap(([stuff, material]) => {
        const geometry = shapes.get(`${look}.${level}.${stuff}`);
        return geometry ? [{ geometry, material }] : [];
      }),
      to, shadow: 'receive' as const, // the frame's shadow would lie across the print; the sheet itself throws one
    })),
    radius: 1.8,
  }]));
}

/** `other`: stops whose post has a case of its own. */
export function* caseItems(objects: readonly Placed[], matrixOf: (o: Placed) => THREE.Matrix4, other: (o: Placed) => boolean): Generator<LayerItem> {
  for (const o of objects) if (o.stop && !other(o)) yield { id: `${o.id}#case`, model: stopSign(o.id).kind, matrix: matrixOf(o), data: [1, 1, 1, 0] };
}
