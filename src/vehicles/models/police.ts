// The patrol car as the player drives it: the livery and the light bar of the ones that chase him.
import * as THREE from 'three';
import type { Models } from '../../core/models';
import { lightBar, paintLivery, paintedParts } from '../../game/blaulicht/view';
import type { CarProfile } from '../../player/profiles';
import { streetView } from '../street';
import type { VehicleView } from '../view';

export const policeView = (models: Models, p: CarProfile): VehicleView =>
  streetView(models, p, '#ffffff', (view) => {
    const height = paintLivery(view);
    // no paint shop colours over the livery
    for (const { material } of paintedParts(view)) (material as THREE.Material).name = 'livery';
    const bar = lightBar();
    bar.group.position.set(0, height, 0.05);
    view.body.add(bar.group);
    let time = 0;
    return (car, dt) => bar.blink(car.beacon, (time += dt));
  });
