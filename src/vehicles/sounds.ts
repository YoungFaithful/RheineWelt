// What a vehicle sounds like beside (or instead of) an engine: loops that follow its own work. Played by src/audio/world.
import { isOn } from '../core/switches';
import type { VehicleSound } from '../core/types';
import type { Car } from '../player/car';
import { Boat } from './boat';
import { Plane } from './air/plane';
import { Helicopter } from './helicopter';
import type { VehicleKind } from './kinds';
import { TwoWheeler } from './two-wheeler';

const ROTOR = isOn('heliRotor');

const share = (v: number): number => Math.max(0, Math.min(1, v));

export function soundOf(k: VehicleKind, c: Car): VehicleSound {
  const { engine, loop, idle, horn, pitch, whistle } = k.sounds;
  const loops: VehicleSound['loops'] = [];
  const speed = Math.abs(c.forwardSpeed());
  if (c instanceof TwoWheeler && c.traits.pedals) {
    const legs = c.cadence;
    if (loop) loops.push({ id: loop, gain: share(legs / 4), rate: 0.7 + share(legs / 13) * 0.7 });
    if (idle) loops.push({ id: idle, gain: legs < 0.5 && !c.handbrake ? share((speed - 0.7) / 3) : 0, rate: 0.7 + share(speed / 11) * 0.7 });
  } else if (c instanceof Boat) {
    if (loop) loops.push({ id: loop, gain: share(c.effort), rate: 1 });
    if (idle) loops.push({ id: idle, gain: 0.15 + 0.85 * share(speed / (c.traits.oars ? 1.8 : 6)), rate: 0.9 + share(speed / 9) * 0.3 });
  } else if (c instanceof Helicopter && loop) {
    const rate = 0.55 + 0.45 * c.rotor;
    if (!ROTOR) loops.push({ id: loop, gain: c.rotor, rate });
    else {
      // harder work: louder and a little faster; the slap keeps the same beat
      const pace = rate * (0.985 + 0.045 * c.work);
      loops.push({ id: loop, gain: c.rotor * (0.72 + 0.28 * c.work), rate: pace }, { id: 'rotor_slap', gain: c.rotor * c.slap, rate: pace });
    }
  }
  else if (c instanceof Plane && loop) loops.push({ id: loop, gain: c.prop * (0.45 + 0.55 * c.lever), rate: c.prop * (0.6 + 0.5 * c.lever + 0.1 * share(speed / 60)) });
  return { engine: engine ?? null, pitch: pitch ?? 1, whistle, horn: horn ?? 'horn_twin', loops, rolls: k.group !== 'boat' && k.group !== 'air' };
}
