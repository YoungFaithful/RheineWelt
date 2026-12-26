// Driving a taxi: somebody waves at the kerb, gets in by himself, says where to, the meter runs. Pay by distance, a tip
// that melts with time and comfort, and fares in a row raise a factor. Goes on until one gets out of the car. Pure:
// the people one sees are `Riders` (passengers/cabin.ts); without them somebody is in as soon as the taxi stops.
import { formatEuro, toCents } from '../../../core/money';
import { spoken } from '../../../core/names';
import type { Address } from './addresses';
import { Care, type CareRule, type Rough } from './care';
import { payFactor } from './pay';
import type { Fare } from './trips';
import { clock, type End, type Goal, type Me, type Out, type Waiting, type Work } from './work';

/** The people of a fare as one sees them. */
export interface Riders {
  /** So many people wait there and wave. */
  call(at: Waiting, people: number): void;
  /** They walk to the car and get in; called again and again while they do. */
  board(): void;
  /** They stay where they are: the car has gone. */
  stay(): void;
  /** How many of them sit. */
  seated(): number;
  /** Whoever sits gets out; whoever waited is forgotten. */
  alight(): void;
}

const euro = (cents: number): string => formatEuro(cents).replace(',00', '');
const EUROS = { start: 12, km: 64 };
const PACE = 10;
const SLACK = 25;
/** Seconds a fare waits at the kerb before somebody else takes him. */
const waits = (metres: number): number => Math.round(45 + metres / 6);
/** The factor for fares in a row; it stays under what racing brings (tools/career/economy.mjs). */
export const factorOf = (row: number): number => Math.min(1.5, 1 + row * 0.15);
export const fareLimit = (metres: number): number => Math.round((SLACK + metres / PACE) / 5) * 5;
export const meter = (metres: number): number => toCents(Math.round((EUROS.start + (EUROS.km * metres) / 1000) * payFactor()));
/** Cents of tip: up to six tenths of the meter. */
export const fareTip = (cents: number, left: number, comfort: number): number => Math.round((cents * 0.6 * Math.min(1, Math.max(0, left) / 0.4) * comfort) / 100) * 100;
/** Somebody sits in the back: hard braking and quick corners count as well as blows. */
export const COMFORT: CareRule = { hit: { free: 1.5, per: 0.04 }, landing: { free: 0.25, per: 0.6 }, brake: { free: 6, per: 0.05 }, corner: { free: 6, per: 0.06 }, time: 0 };
/** Seconds beside the taxi before the shift counts as over. */
const OUT = 1.5;
/** Nearly standing, m/s, and so near, metres: they come to the car. */
const STANDS = 1.5;
const NEAR = 11;
/** Metres from the kerb of the destination that count. */
const THERE = 9;
/** The one who waits is this far away: somebody nearer is looked for. */
const LOST = 900;
/** Seconds until the town is asked again when nobody wants a taxi. */
const AGAIN = 3;
/** Driven more than so many times the way, and metres beside: he notices, and once more every so many metres. */
const DETOUR = { share: 1.35, metres: 250, again: 500, cost: 0.12 };
/** Seconds between two remarks. */
const QUIET = 6;

const pickOf = (list: readonly string[], n: number): string => list[n % list.length]!;
const SAYS: Record<Rough | 'detour' | 'late' | 'half', readonly string[]> = {
  hit: ['„Hallo?! Ich sitz hier hinten!“', '„Zahlt das deine Versicherung oder meine?“', '„Das war keine Parklücke!“'],
  landing: ['„Ich hab Taxi bestellt, nicht Hubschrauber!“', '„Mein Magen ist noch da oben.“'],
  brake: ['„Uff. Sachte!“', '„Jetzt weiß ich, was es heut Mittag gab.“'],
  corner: ['„Wir sind nicht am Nürburgring!“', '„Kurve! KURVE!“', '„Ich kleb hier an der Scheibe.“'],
  detour: ['„Ich wohn hier, ja? Das ist ein Umweg.“', '„Stadtrundfahrt hab ich nicht bestellt.“', '„Wat machen wir denn hier? Der Zähler lacht sich kaputt.“'],
  late: ['„Zu Fuß wär ich jetzt da.“', '„Meine Oma fährt schneller. Mit Rollator.“'],
  half: ['„Läuft doch. Weiter so.“', '„Schöner Wagen. Riecht nur komisch.“', '„Mach ma lauter, dat Lied is gut.“'],
};
const FINE = ['„Dat ging ja fix. Stimmt so.“', '„Besser als die Bahn. Danke!“', '„Sauber gefahren. Rest is für Sie.“', spoken('„Schumi kann einpacken. Hier, für dich.“', '„Die Formel 1 kann einpacken. Hier, für dich.“')];
const POOR = ['„Mir is schlecht.“', '„Führerschein im Lotto gewonnen?“', '„Ich hab meinen Kaffee jetzt an.“'];
const LATE = ['„Zu spät. Danke für nix.“', '„Trinkgeld? Der war gut.“'];

export class Taxi implements Work {
  readonly rule = 'Neben dem Winkenden anhalten, er steigt von allein ein. Schnell und sanft gibt Trinkgeld. Aussteigen beendet die Schicht.';
  end: End | null = null;
  earned = 0;
  row = 0;
  carried = 0;
  phase: 'look' | 'pick' | 'board' | 'drive' | 'throw' = 'look';
  /** Seconds until the town is asked again. */
  private pause = 0;
  private fare: Fare | null = null;
  private left = 0;
  private limit = 1;
  /** Metres driven with this fare. */
  private driven = 0;
  private toured = 0;
  private halfway = false;
  private care = new Care(COMFORT);
  private time = 0;
  private beside = 0;
  private turn = 0;
  private quietFor = 0;
  private flash = { text: '', left: 0 };

  constructor(
    readonly name: string,
    /** The next fare near this point, or null when the town gives none. */
    private next: (from: { x: number; z: number }) => Fare | null,
    from: { x: number; z: number },
    private out: Out,
    private riders: Riders | null = null,
  ) {
    this.look(from);
    const { fare } = this;
    if (fare) out.say(`Schicht läuft. Da winkt ${(fare.people ?? 1) > 1 ? 'eine Gruppe' : 'einer'}: ${fare.pick.street}.`, 5);
  }

  /** Where somebody stands and waves; `riders` are drawn elsewhere. */
  waiting(): Address | null {
    return this.end || this.riders || this.phase !== 'pick' ? null : (this.fare?.pick ?? null);
  }

  goal(): Goal | null {
    if (this.end || !this.fare || this.phase === 'look' || this.phase === 'throw') return null;
    const at = this.phase === 'drive' ? this.fare.to : this.fare.pick;
    return { x: at.x, z: at.z, radius: 6 };
  }

  private look(from: { x: number; z: number }): void {
    this.fare = this.next(from);
    if (!this.fare) {
      this.phase = 'look';
      this.pause = AGAIN;
      return;
    }
    this.phase = 'pick';
    this.left = this.limit = waits(this.fare.pick.metres);
    this.riders?.call(this.fare.pick, this.fare.people ?? 1);
  }

  private at(me: Me, g: { x: number; z: number }, metres: number): boolean {
    return me.riding && me.speed < STANDS && Math.hypot(me.x - g.x, me.z - g.z) < metres;
  }

  update(dt: number, me: Me): void {
    if (this.end) return;
    this.time += dt;
    this.flash.left -= dt;
    this.quietFor -= dt;
    this.beside = me.riding ? 0 : this.beside + dt;
    if (this.beside > OUT) return this.finish('Schicht zu Ende');
    const { fare } = this;
    if (this.phase === 'look' || !fare) {
      if ((this.pause -= dt) <= 0) this.look(me);
    } else if (this.phase === 'drive') this.ride(dt, me, fare);
    else if (this.phase === 'throw') {
      // he wants out: as soon as it stands
      if (me.speed >= STANDS) return;
      this.riders?.alight();
      this.look(me);
    } else this.fetch(dt, me, fare);
  }

  private fetch(dt: number, me: Me, fare: Fare): void {
    const near = this.at(me, fare.pick, NEAR);
    if (near) {
      this.phase = 'board';
      this.riders?.board();
    } else if (this.phase === 'board' && me.speed > 3 && !this.riders?.seated()) {
      this.riders?.stay();
      this.phase = 'pick';
      this.out.say('„Ey! Stehen bleiben!“', 3);
    }
    if (this.phase === 'board') {
      if (!this.riders || this.riders.seated() >= (fare.people ?? 1)) this.start(fare);
      return;
    }
    this.left -= dt;
    if (this.left <= 0) {
      this.out.say('Der hat ein anderes Taxi genommen.', 3);
      this.row = 0;
      this.look(me);
    } else if (Math.hypot(me.x - fare.pick.x, me.z - fare.pick.z) > LOST) this.look(me);
  }

  private start(fare: Fare): void {
    this.phase = 'drive';
    this.out.sound?.('car_door_close', 0.8);
    this.care = new Care(COMFORT);
    this.left = this.limit = fareLimit(fare.to.metres);
    this.driven = this.toured = 0;
    this.halfway = false;
    this.quietFor = QUIET;
    this.out.say(fare.hello ?? `„Einmal ${fare.to.label}, bitte.“`, 7);
  }

  private ride(dt: number, me: Me, fare: Fare): void {
    const { to } = fare;
    const was = this.left;
    this.left -= dt;
    this.driven += me.speed * dt;
    if (this.care.update(dt, me) > 0.02 && this.care.rough) this.remark(this.care.rough);
    if (this.driven - to.metres * DETOUR.share - DETOUR.metres > this.toured * DETOUR.again) {
      this.toured++;
      this.care.value = Math.max(0, this.care.value - DETOUR.cost);
      this.remark('detour', true);
    } else if (was > 0 && this.left <= 0) this.remark('late', true);
    else if (!this.halfway && this.driven > to.metres / 2) {
      this.halfway = true;
      if (this.care.value > 0.85 && this.left > this.limit * 0.3) this.remark('half');
    }
    if (this.care.value <= 0) {
      this.out.say('„Halten Sie an! Ich lauf.“ Der zahlt keinen Cent.', 5);
      this.row = 0;
      this.phase = 'throw';
    } else if (this.at(me, to, THERE)) this.arrive(me, fare);
  }

  private remark(what: keyof typeof SAYS, now = false): void {
    if (this.quietFor > 0 && !now) return;
    this.quietFor = QUIET;
    this.flash = { text: pickOf(SAYS[what], this.turn++), left: 3 };
    this.out.say(this.flash.text, 3);
  }

  private arrive(me: Me, { to }: Fare): void {
    const base = Math.round((meter(to.metres) * factorOf(this.row)) / 100) * 100;
    const good = this.left > 0 && this.care.value >= 0.5;
    const tip = this.left > 0 ? fareTip(base, this.left / this.limit, this.care.value) : 0;
    this.earned += base + tip;
    this.carried++;
    this.out.sound?.('car_door_close', 0.8);
    this.riders?.alight();
    this.out.pay(base + tip, tip ? `Taxi, davon ${euro(tip)} Trinkgeld` : 'Taxi, kein Trinkgeld');
    this.out.say(pickOf(this.left > 0 ? (good ? FINE : POOR) : LATE, this.carried), 5);
    this.row = good ? this.row + 1 : 0;
    this.look(me);
  }

  quit(): void {
    if (!this.end) this.finish('Feierabend');
  }

  dispose(): void {
    this.riders?.alight();
  }

  /** No plate: what was earned is his already. */
  private finish(title: string): void {
    this.end = { title, text: '', won: this.carried > 0, time: null, lines: [], quiet: true };
    this.out.say(`${title}. ${this.carried ? `${this.carried} ${this.carried === 1 ? 'Fahrt' : 'Fahrten'} in ${clock(this.time)}, ${euro(this.earned)}.` : 'Keine Fahrt, kein Geld.'}`, 6);
  }

  board(): ReturnType<Work['board']> {
    const { fare, phase } = this;
    const earned = { id: 'job-pay', label: 'Verdient', value: 0, text: euro(this.earned) };
    if (phase === 'look' || !fare) return { bars: [earned], note: 'Gerade winkt keiner. Fahr ein Stück weiter.' };
    const left = Math.max(0, this.left);
    const drive = phase === 'drive';
    return {
      bars: [
        ...(phase === 'throw' ? [] : [{ id: 'job-time', label: drive ? 'Geduld' : 'Wartet noch', value: left / this.limit, text: this.left < 0 ? 'zu spät' : clock(Math.ceil(left)), alarm: left < 12 }]),
        ...(drive ? [
          { id: 'job-care', label: 'Laune', value: this.care.value, text: `${Math.round(this.care.value * 100)} %`, alarm: this.care.value < 0.3 },
          // a detour is not paid
          { id: 'job-load', label: 'Taxameter', value: 0, text: euro(Math.round((meter(Math.min(this.driven, fare.to.metres)) * factorOf(this.row)) / 100) * 100) },
        ] : []),
        earned,
      ],
      note: this.flash.left > 0 ? this.flash.text
        : phase === 'throw' ? 'Anhalten! Er will raus.'
        : phase === 'board' ? 'Steigt ein …'
        : drive ? `Ziel: ${fare.to.label}`
        : `Da winkt ${(fare.people ?? 1) > 1 ? 'eine Gruppe' : 'einer'}: ${fare.pick.street}`,
    };
  }
}
