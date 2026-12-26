// The key of the camping estate's roof tent, its hint, and the ones that stand ready by the camps for anybody to take
// (region's content/camp/campers.json). The tent as a camp with fire and sleep: camp/.
import campers from '@region/content/camp/campers.json';
import { prompt } from '../../core/actions';
import type { Events } from '../../core/events';
import type { PlayerApi, WorldApi } from '../../core/types';
import { CAMPER } from '../../vehicles/camper';
import type { Door } from './door';

interface CamperStand {
  id: string;
  name: string;
  x: number;
  z: number;
  /** Compass degrees. */
  nose: number;
  tent?: 'brown';
}
export const CAMPER_STANDS = campers.stands as readonly CamperStand[];

const COMES = 260;
const GOES = 420;
/** Seconds the car has to stand before the key counts. */
const REST = 0.5;

export interface Camper {
  update(dt: number, quiet: boolean): void;
  action(e: string): { hint: string; run: () => void } | null;
}

export function createCamper(c: { events: Events; player: PlayerApi; world: WorldApi; door(): Door | null; /** A race, a list, the seat by the fire: the key has another meaning. */ busy(): boolean }): Camper {
  const { player, events } = c;
  let rest = 0;
  let calm = 0;
  let look = 0;
  /** Stands whose car was put there; none comes again while the player is about. */
  const given = new Set<string>();
  const toast = (text: string): void => events.emit('toast', { text, seconds: 4 });
  const mine = (): { id: string; open: boolean } | null => (player.mode === 'car' && (rest < REST || player.flying) ? null : (c.door()?.camper?.() ?? null));

  function toggle(): void {
    if (c.busy() || calm < 0.2) return;
    const car = mine();
    if (!car) return;
    const no = c.door()!.popUp!(car.id, !car.open);
    if (no) return toast(no === 'low' ? 'Hier ist was drüber. Das Zelt braucht nach oben Platz.' : 'Erst anhalten.');
    events.emit('sound.play', { name: 'cloth', gain: 0.8 });
  }
  events.on('input.decline', toggle);

  function around(): void {
    const door = c.door();
    if (!door) return;
    const p = player.getPosition();
    for (const s of CAMPER_STANDS) {
      const id = `camper-${s.id}`;
      const d = Math.hypot(s.x - p.x, s.z - p.z);
      if (d > GOES) {
        if (given.delete(id) && door.has(id) && door.untouched?.(id, s)) door.remove(id);
      } else if (d < COMES && !given.has(id) && !door.has(id) && c.world.standAt(s.x, s.z) !== null && (c.world.isSolid?.(s.x, s.z) ?? true)) {
        // no room there yet, or the ground is still coming: asked again
        if (!door.put(id, CAMPER, { x: s.x, z: s.z, heading: (-s.nose * Math.PI) / 180 })) continue;
        given.add(id);
        if (s.tent) door.dress?.(id, { tent: s.tent });
      }
    }
  }

  return {
    update(dt, quiet) {
      rest = player.mode === 'car' && player.getSpeed() < 0.4 ? rest + dt : 0;
      calm = quiet || c.busy() ? 0 : calm + dt;
      if ((look -= dt) > 0) return;
      look = 0.5;
      around();
    },
    action(e) {
      if (c.busy()) return null;
      const car = mine();
      if (!car) return null;
      if (player.tooFastToLeave?.()) return null; // the ordinary answer of the key
      const words = player.vehicleWords?.();
      const tent = `${prompt('decline')} – Dachzelt ${car.open ? 'zuklappen' : 'aufklappen'}`;
      if (player.mode === 'foot') return player.vehicleInReach() ? { hint: `${e} – ${words?.enter ?? 'einsteigen'} · ${tent}`, run: () => void player.enterVehicle() } : null;
      return {
        hint: `${e} – ${words?.leave ?? 'aussteigen'} · ${tent}`,
        run: () => {
          if (!player.exitVehicle()) toast('Hier ist kein Platz zum Aussteigen.');
        },
      };
    },
  };
}
