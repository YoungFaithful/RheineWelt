// For the warm-up at the end of loading (src/core/warm.ts): dealers, rivals, the police and the cheats put vehicles on the
// road while one plays. All kinds share a few materials, so these stand for every one of them. Whether that is still so says
// `tests/play/programs.spec.ts` ("every kind of vehicle"); a kind it names goes into this list.
import type { Mesh, Object3D } from 'three';
import type { Models } from '../core/models';
import { isOn } from '../core/switches';
import { kindOf } from './kinds';
import { cutAhead } from './models/heli/hull';
import { CarPaint } from './paint';

/** A car from a file, one made in code, and what has no closed body. */
const EXAMPLES = ['hatch', 'suv_turbo', 'bicycle'];

export async function vehicleExamples(models: Models): Promise<Object3D[]> {
  if (isOn('airModels')) cutAhead();
  const made = EXAMPLES.map((id) => kindOf(id).view(models).root);
  await models.settled(10_000); // two of them come from files
  // without its clear coat: how level "low" draws the paint (paint.ts)
  const plain = new Set<Object3D>();
  for (const root of made)
    root.traverse((o) => {
      const mesh = o as Mesh;
      if (!(mesh.material instanceof CarPaint)) return;
      const twin = mesh.clone(false);
      twin.material = mesh.material.clone();
      twin.material.userData = { ...mesh.material.userData, coat: 0 };
      plain.add(twin);
    });
  return [...made, ...plain];
}
