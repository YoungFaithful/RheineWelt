// The special delivery: one box, one address, a multiple of the money, and no questions. What is in it nobody
// says. Whoever is stopped with it loses the box and pays a multiple of the fine: taking the money is the
// police's business alone (`burden` of their JobHook), not this one's. Pure.
import { addressFrom, atStreet, type Address, type Roads } from './addresses';
import { FINES } from '../../blaulicht/rules';
import avoid from '@region/content/jobs/avoid.json';
import { limitOf, payOf, type Step } from './delivery';
import type { JobRow } from './kind';
import { clock, standsAt, type End, type Goal, type Me, type Out, type Work } from './work';

/** Ordinary rounds for the place before it asks. */
export const TRUST = 3;
const TRIP = { near: 900, far: 2200 };
/** Times what one order over the same way pays at his step. */
const FACTOR = 3.5;
/** For the police (JobHook): the usual fine times this, and so many times as fast they get suspicious. */
export const BURDEN = { fine: 5, keen: 2 };
/** Euros at the worst. */
export const WORST = Math.max(...FINES) * BURDEN.fine;
/** Metres it keeps away from schools, day nurseries, playgrounds and youth centres. */
export const CLEAR = 150;
const DOORS = ['Wohnungstür im dritten Stock', 'Garagenhof, letztes Tor', 'Parkplatz, neben dem Container', 'Gartentor, Laube mit dem blauen Dach', 'Hinterhof, zweimal klopfen'];

export const specialPay = (metres: number, step: Step = 1): number => Math.round((payOf(metres, step) * FACTOR) / 500) * 500;
export const clearOf = (at: { x: number; z: number }): boolean => {
  const { xz } = avoid;
  for (let i = 0; i < xz.length; i += 2) if (Math.hypot(xz[i]! - at.x, xz[i + 1]! - at.z) < CLEAR) return false;
  return true;
};

/** Somewhere ordinary, away from all children; null = the town gives none. */
export function specialAddress(world: Roads, from: { x: number; z: number; street?: string }, random: () => number): Address | null {
  const start = atStreet(world, from);
  for (let i = 0; i < 25; i++) {
    const a = addressFrom(world, start, TRIP.near, TRIP.far, random);
    if (a && clearOf(a)) return { ...a, label: `${a.street}, ${DOORS[Math.floor(random() * DOORS.length)]!}` };
  }
  return null;
}

export class Special implements Work {
  readonly rule = 'Eine Schachtel, eine Adresse. Nicht auffallen, nicht erwischen lassen.';
  end: End | null = null;
  earned = 0;
  left: number;
  private time = 0;

  constructor(
    readonly name: string,
    readonly to: Address,
    private out: Out,
    private step: Step = 1,
  ) {
    out.police?.({ burden: () => BURDEN });
    // no hurry: whoever races with it draws eyes
    this.left = Math.round(limitOf(to.metres, 1) * 1.6);
    out.say('„Frag nicht. Fahr einfach. Und fahr ordentlich.“', 5);
  }

  goal(): Goal | null {
    return this.end ? null : this.to;
  }

  dispose(): void {
    this.out.police?.(null);
  }

  update(dt: number, me: Me): void {
    if (this.end) return;
    this.time += dt;
    this.left -= dt;
    if (standsAt(me, this.to)) {
      const pay = specialPay(this.to.metres, this.step);
      this.earned = pay;
      this.out.pay(pay, 'Sonderlieferung');
      this.out.say('„Hab nichts gesehen. Du auch nicht.“', 4);
      this.finish('Abgeliefert', `${this.to.street}, ${clock(this.time)} unterwegs, keiner hat was gemerkt`, true);
    } else if (this.left <= 0) this.finish('Zu spät', 'Da macht keiner mehr auf. Die Schachtel geht zurück.', false);
  }

  /** The police have him. */
  caught(): void {
    if (!this.end) this.finish('Erwischt', 'Die Schachtel ist weg, das Geld auch.', false);
  }

  quit(why: string): void {
    if (!this.end) this.finish('Abgebrochen', why, false);
  }

  private finish(title: string, text: string, won: boolean): void {
    this.end = { title, text, won, time: won ? Math.round(this.time * 10) / 10 : null, lines: [] };
  }

  board(): ReturnType<Work['board']> {
    const left = Math.max(0, this.left);
    return {
      bars: [
        { id: 'job-time', label: 'Zeit', value: left / Math.round(limitOf(this.to.metres, 1) * 1.6), text: clock(Math.ceil(left)), alarm: left < 20 },
        { id: 'job-pay', label: 'Lohn', value: 0, text: `${specialPay(this.to.metres, this.step) / 100} €` },
        { id: 'job-fine', label: 'Strafe wenn erwischt', value: 0, text: `bis ${WORST} €` },
      ],
      note: this.to.label,
    };
  }
}

/** Its line on the plate of a place. */
export function specialRow(world: Roads, place: { id: string; name: string; x: number; z: number; street?: string }, step: Step): JobRow {
  return {
    id: 'special', label: 'Sonderlieferung – frag nicht', step: 1, keep: `${place.id}-sonder`,
    detail: `zahlt wie dreieinhalb Bestellungen · Strafe wenn erwischt: bis ${WORST} €`,
    make(out) {
      const to = specialAddress(world, place, Math.random);
      return to && new Special(place.name, to, out, step);
    },
  };
}
