// A small civil helicopter, made here: hull and windows in heli/hull.ts, what stands out in heli/parts.ts, the inside in heli/cockpit.ts.
import { isOn } from '../../core/switches';
import { Sketch, paint } from '../sketch';
import type { VehicleView } from '../view';
import { cockpit } from './heli/cockpit';
import { hull } from './heli/hull';
import { flying } from './heli/moving';
import { plainHelicopterView } from './heli/plain';
import { mainRotor, outside, tailRotor } from './heli/parts';

export function helicopterView(): VehicleView {
  if (!isOn('airModels')) return plainHelicopterView();
  const col = paint(0xb8321f, 0.2);
  const s = new Sketch();
  hull(s, col);
  outside(s, col);
  cockpit(s);
  const rotor = mainRotor();
  rotor.position.set(0, 2.75, 0.1);
  const tail = tailRotor();
  tail.position.set(-0.27, 1.58, 4.75);
  return flying(s.build('helicopter'), rotor, tail);
}
