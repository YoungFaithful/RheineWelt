// The camping estate (switch `camperTent`): the player's estate with a roof tent that pops up. Shapes: shape.ts. Rules: state.ts.
// Key, hint and the ones that stand by the camps: src/game/street/camper.ts.
import type { Models } from '../../core/models';
import type { VehicleView } from '../view';
import { roofTent, type RoofTentShape } from './shape';
import { CAMPER_PROFILE, stepTent } from './state';

export { CAMPER, CAMPER_PROFILE, isCamper, popTent, solid, stands, tentShare, tentUp } from './state';

export function camperView(models: Models): VehicleView {
  const view = models.vehicle(CAMPER_PROFILE.model, 0xc8402f, CAMPER_PROFILE.wheelRadius) as VehicleView;
  let tent: RoofTentShape | null = null;
  view.animate = (car, dt) => {
    const k = stepTent(car, dt);
    // the stand-in goes when the file is there, and the tent with it
    if (!tent && view.fromFile) view.body.add((tent = roofTent()).group);
    tent?.set(k, car.look?.tent ?? 'black');
  };
  return view;
}
