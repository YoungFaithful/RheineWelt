// Two electric street lamps in the place of the kit's plain ones (tools/assets/finer/lamps.py): the tall mast of the main
// roads and the low post of parks and paths. Same names and places, other shape. The gas lamps stay as they are.
import { isOn } from '../../core/switches';
import type { KitModel, StreetCatalogue } from '../dressing/catalogue';
import { shapes, type Shapes } from './load';

const LOOKS: Record<string, Pick<KitModel, 'size' | 'min' | 'light' | 'tris'>> = {
  'lamp-led-street': { size: [0.31, 8.52, 2.26], min: [-0.16, -0.12, -2.12], light: [0, 8.28, -1.82], tris: { near: 1422, far: 110 } },
  'lamp-park': { size: [0.54, 3.99, 0.54], min: [-0.27, -0.1, -0.27], light: [0, 3.55, 0], tris: { near: 1212, far: 80 } },
};

export function withFinerLamps(kit: StreetCatalogue): StreetCatalogue {
  if (!isOn('finerProps')) return kit;
  const models = { ...kit.models };
  for (const [id, look] of Object.entries(LOOKS)) if (models[id]) models[id] = { ...models[id], ...look };
  return { ...kit, models };
}

/** Meshes named as in kit.glb, to be laid over them; none when the switch is off. If the file is missing, the kit's own lamps are drawn. */
export const finerLampShapes = (): Promise<Shapes> =>
  isOn('finerProps')
    ? shapes('lamps.glb', ['position', 'normal', 'uv', 'color'], 4).catch((e) => {
        console.warn('world: finer lamps not loaded, the simple ones are drawn', e);
        return new Map();
      })
    : Promise.resolve(new Map());
