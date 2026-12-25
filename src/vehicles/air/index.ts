// Flying, for the Player: the machines that stand ready, and what the pilot says when something is up.
import type { Events } from '../../core/events';
import type { Harbour } from '../../water/moorings';
import { Aircraft } from './aircraft';
import { Plane } from './plane';
import { Stands } from './stands';

const GRUMBLE = ['Aua. Das war kein Landen, das war Ankommen.', 'Au, mein Steiß! Nix passiert.', 'Na bravo. Die Kufen waren vorher gerader.'];

export class Flying {
  private stands: Stands;
  private quiet = 0;
  private was = { landings: 0, ditched: false, car: null as Aircraft | null };
  private groaned = 0;

  constructor(yard: Harbour, private events: Events) {
    this.stands = new Stands(yard);
  }

  /** Every fixed step; `car` = what the player sits in, or null. */
  update(me: { x: number; z: number }, car: unknown, dt: number): void {
    this.stands.update(me, dt);
    this.quiet -= dt;
    const c = car instanceof Aircraft ? car : null;
    const { was } = this;
    if (!c || c !== was.car) {
      this.was = { car: c, landings: c?.hardLandings ?? 0, ditched: c?.ditched ?? false };
      return;
    }
    if (c.hardLandings > was.landings) this.say(GRUMBLE[this.groaned++ % GRUMBLE.length]!, 3, true);
    else if (c.ditched && !was.ditched) this.say('Nass. {interact}: raus und ans Ufer schwimmen, die Kiste säuft ab.', 6, true);
    else if (c.airborne()) {
      if (c instanceof Plane ? c.turningBack : c.room < 260) this.say('Da vorn hört die Welt auf. Hier wird umgedreht.', 4);
      else if (c.vigour() === 0) this.say('Motor aus! Such dir was Flaches.', 4);
      else if (c instanceof Plane && c.stalling && c.height > 6) this.say('Zu langsam! Nase runter, Gas rein.', 3);
    }
    was.landings = c.hardLandings;
    was.ditched = c.ditched;
  }

  private say(text: string, seconds: number, now = false): void {
    if (!now && this.quiet > 0) return;
    this.quiet = 9;
    this.events.emit('toast', { text, seconds, context: 'air' });
  }
}
