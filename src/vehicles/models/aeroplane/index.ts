// A small single-engine plane with its wing on top, made here: hull and windows in hull.ts, what stands out in parts.ts, the inside in cabin.ts.
import { Sketch, paint } from '../../sketch';
import type { VehicleView } from '../../view';
import { cabin } from './cabin';
import { hull } from './hull';
import { pulled } from './moving';
import { outside, propeller } from './parts';

export function aeroplaneView(): VehicleView {
  const col = paint(0xf0ede2, 0.2);
  const s = new Sketch();
  hull(s, col);
  outside(s, col);
  cabin(s);
  return pulled(s.build('plane'), propeller());
}
