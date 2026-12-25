// Bringing food: one to four orders, each with its own time. Pay per order, a tip that melts with the time
// and with every hard blow or landing (the pizza slides), a bonus when the whole round came in time. Pure.
import { toCents } from '../../../core/money';
import type { Address } from './addresses';
import { Care, type CareRule } from './care';
import { payFactor } from './pay';
import { clock, standsAt, type End, type Goal, type Me, type Out, type Work } from './work';

export type Ware = 'pizza' | 'doener' | 'asia' | 'burger' | 'essen';
export type Step = 1 | 2 | 3;

/** What each step of a place is like: orders, metres between two of them, average speed asked for (m/s), factor on the pay. */
export const STEPS: Record<Step, { orders: number; near: number; far: number; pace: number; factor: number }> = {
  1: { orders: 2, near: 350, far: 800, pace: 9, factor: 1 },
  2: { orders: 3, near: 500, far: 1100, pace: 10, factor: 1.1 },
  3: { orders: 4, near: 700, far: 1500, pace: 11, factor: 1.25 },
};
/** Rounds done for a place before the next step begins. */
const NEXT = [2, 5];
/** Seconds on top of the way: getting going, finding the door. */
const SLACK = 22;
const EUROS = { order: 30, km: 70 };
/** Of the pay: the most a tip can be, and the bonus for a round without a miss. */
export const TIP = 0.5;
export const BONUS = 0.25;
/** The full tip as long as this share of the time is left. */
const PROMPT = 0.5;
/** Below this the customer pays half and tips nothing. */
export const SPOILT = 0.25;
/** A blow of 12 m/s costs half the bar, a jump of a second a third. */
export const FOOD: CareRule = { hit: { free: 1.5, per: 0.048 }, landing: { free: 0.3, per: 0.5 }, brake: { free: 9, per: 0.03 }, corner: { free: 9, per: 0.03 }, time: 0 };

export const stepOf = (done: number): Step => (done < NEXT[0]! ? 1 : done < NEXT[1]! ? 2 : 3);
export const limitOf = (metres: number, step: Step): number => Math.round((SLACK + metres / STEPS[step].pace) / 5) * 5;
/** Cents for one order, in whole euros. */
export const payOf = (metres: number, step: Step): number => toCents(Math.round((EUROS.order + (EUROS.km * metres) / 1000) * STEPS[step].factor * payFactor()));
/** Cents: `left` = share of the time that is left, `care` = state of the ware. */
export function tipOf(pay: number, left: number, care: number): number {
  if (care < SPOILT) return 0;
  return Math.round((pay * TIP * Math.min(1, Math.max(0, left) / PROMPT) * care) / 100) * 100;
}
export const bonusOf = (pays: readonly number[]): number => Math.round((pays.reduce((a, b) => a + b, 0) * BONUS) / 100) * 100;

export const WARES: Record<Ware, { goods: string; good: string[]; bad: string[] }> = {
  pizza: { goods: 'Pizza', good: ['„Boah, noch heiß. Stimmt so.“', '„Endlich! Der Kleine kaut schon am Tisch.“', '„Genau in der Halbzeit. Perfekt.“'], bad: ['„Is dat Pizza oder Lasagne?“', '„Der Käse klebt am Deckel. Alles.“'] },
  doener: { goods: 'Döner', good: ['„Mit scharf? Mit scharf. Guter Mann.“', '„Noch warm, super. Rest is für dich.“'], bad: ['„Dat is Salat mit Papier.“', '„Hast du den geworfen?“'] },
  asia: { goods: 'Nudeln', good: ['„Riecht ja schon durchs Treppenhaus.“', '„Schneller als letztes Mal. Danke.“'], bad: ['„Die Soße is in der Tüte. Die ganze.“', '„Suppe hatte ich nicht bestellt.“'] },
  burger: { goods: 'Burger', good: ['„Sogar die Pommes sind noch knusprig.“', '„Top. Stimmt so.“'], bad: ['„Den kann ich ja faxen, so platt is der.“', '„Wo ist oben?“'] },
  essen: { goods: 'Essen', good: ['„Dat riecht ja wie bei Oma.“', '„Sauber. Stimmt so.“'], bad: ['„Die Knödel sind … überall.“', '„Früher kam dat auf Tellern.“'] },
};
const LATE = ['„Zu spät. Wir haben Stullen gemacht.“', '„Jetzt will ich auch nicht mehr.“', '„Vergiss es, die Sportschau is vorbei.“'];

export interface Drop {
  address: Address;
  limit: number;
  pay: number;
}

export const dropsOf = (addresses: readonly Address[], step: Step): Drop[] => addresses.map((address) => ({ address, limit: limitOf(address.metres, step), pay: payOf(address.metres, step) }));

export class Delivery implements Work {
  readonly rule = 'Anhalten im Ring genügt. Wer schnell und sanft fährt, kriegt Trinkgeld.';
  readonly care = new Care(FOOD);
  end: End | null = null;
  earned = 0;
  /** Order on its way. */
  at = 0;
  left: number;
  private time = 0;
  private lines: string[] = [];
  private missed = 0;
  private note = '';
  private noteFor = 0;

  constructor(
    readonly name: string,
    readonly ware: Ware,
    readonly drops: readonly Drop[],
    private out: Out,
  ) {
    this.left = drops[0]!.limit;
    this.tell(`Zuerst: ${drops[0]!.address.label}`, 6);
  }

  goal(): Goal | null {
    const d = this.end ? null : this.drops[this.at];
    return d ? d.address : null;
  }

  update(dt: number, me: Me): void {
    const d = this.drops[this.at];
    if (this.end || !d) return;
    this.time += dt;
    this.left -= dt;
    this.noteFor -= dt;
    if (this.care.update(dt, me) > 0.04) this.tell(this.care.rough === 'landing' ? 'Hopp! Hinten fliegt was.' : this.care.rough === 'hit' ? 'Autsch. Der Karton hat’s gemerkt.' : 'Da rutscht was.', 2.5);
    if (standsAt(me, d.address)) this.hand(d);
    else if (this.left <= 0) {
      this.missed++;
      this.lines.push(`${d.address.street}  zu spät`);
      this.out.say(`Anruf aus der ${d.address.street}: ${LATE[this.at % LATE.length]!}`, 4);
      this.next();
    }
  }

  private hand(d: Drop): void {
    const spoilt = this.care.value < SPOILT;
    const pay = spoilt ? Math.round(d.pay / 200) * 100 : d.pay;
    const tip = tipOf(d.pay, this.left / d.limit, this.care.value);
    this.earned += pay + tip;
    this.out.pay(pay + tip, tip ? 'Lieferung mit Trinkgeld' : 'Lieferung');
    this.out.sound?.('shop_door_bell', 0.7);
    const words = spoilt ? WARES[this.ware].bad : WARES[this.ware].good;
    this.out.say(words[this.at % words.length]!, 4);
    this.lines.push(`${d.address.street}  ${clock(d.limit - this.left)}  +${(pay + tip) / 100} €`);
    this.next();
  }

  private next(): void {
    this.at++;
    const d = this.drops[this.at];
    if (d) {
      this.left = d.limit;
      this.tell(`Weiter: ${d.address.label}`, 6);
      return;
    }
    const all = this.missed === 0;
    if (all) {
      const bonus = bonusOf(this.drops.map((o) => o.pay));
      this.earned += bonus;
      this.out.pay(bonus, 'Bonus');
      this.lines.push(`Alle pünktlich  +${bonus / 100} €`);
    }
    const n = this.drops.length;
    this.finish(all ? 'Alles warm' : this.missed === n ? 'Alles kalt' : 'Feierabend', `${n - this.missed} von ${n} geliefert in ${clock(this.time)}, Zustand der Ware ${Math.round(this.care.value * 100)} %`, all);
  }

  quit(why: string): void {
    if (!this.end) this.finish('Abgebrochen', why, false);
  }

  private finish(title: string, text: string, won: boolean): void {
    this.end = { title, text, won, time: won ? Math.round(this.time * 10) / 10 : null, lines: this.lines.map((l, i) => `${i + 1}. ${l}`) };
  }

  private tell(text: string, seconds: number): void {
    this.note = text;
    this.noteFor = seconds;
  }

  board(): ReturnType<Work['board']> {
    const d = this.drops[Math.min(this.at, this.drops.length - 1)]!;
    const left = Math.max(0, this.left);
    const open = this.drops.length - this.at;
    return {
      bars: [
        { id: 'job-time', label: 'Zeit', value: left / d.limit, text: clock(Math.ceil(left)), alarm: left < 15 },
        { id: 'job-ware', label: 'Zustand der Ware', value: this.care.value, text: `${Math.round(this.care.value * 100)} %`, alarm: this.care.value < SPOILT },
        { id: 'job-open', label: 'Noch offen', value: open / this.drops.length, text: `${open} / ${this.drops.length}` },
        { id: 'job-pay', label: 'Verdient', value: 0, text: `${this.earned / 100} €` },
      ],
      note: this.noteFor > 0 ? this.note : d.address.label,
    };
  }
}
