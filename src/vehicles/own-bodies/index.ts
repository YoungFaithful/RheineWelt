// Car bodies drawn for this game (switch `ownBodies`), in the place of files of the vehicle pack. The car keeps its name in the
// loader (`vehicles/<id>.near.glb`), so the wheels, the cabin and the driving values made for it stay; only the file is another.
// Three levels: `near`, `far` for the traffic and the parked cars, and `fine` for the one or two cars right before the eye
// (`FineBodies` in ../bodies). Shapes: tools/assets/vehicles/cars/. docs/dev/car-bodies.md
import { isOn } from '../../core/switches';
import type { Level } from '../bodies';

/** The patrol car is a `car_estate_a` in its livery. */
export const OWN: ReadonlySet<string> = new Set(['car_player', 'car_estate_a', 'car_estate_box']);

const partsOf = (path: string): RegExpExecArray | null => {
  const m = /^vehicles\/(\w+)\.(fine|near|far)\.glb$/.exec(path);
  return m && OWN.has(m[1]!) && isOn('ownBodies') ? m : null;
};

/** The file to fetch for this one of the pack; the same when there is no body of our own, or it is switched off. */
export function ownFile(path: string): string {
  const m = partsOf(path);
  return m ? `vehicles/own/${m[1]}.${m[2]}.glb` : path;
}

/** The name in the loader of another level of a body of our own; null = it is none. */
export function ownLevel(path: string, level: Level): string | null {
  const m = partsOf(path);
  return m && `vehicles/${m[1]}.${level}.glb`;
}
