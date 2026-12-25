// Driving the getaway van: get in, bring the crew there, keep still while they are inside, then away to a quiet
// house and the van to the scrapyard. The robbery is never shown and nobody is threatened or hurt. Pure: the van,
// the figures, the bell and the police come in as a `Stage`.
import { toCents } from '../../../core/money';
import type { Address } from '../jobs/addresses';
import { racePay } from '../jobs/pay';
import { RACES_WORTH } from './places';
import { clock, standsAt, type End, type Goal, type Me, type Out, type Work } from '../jobs/work';

export const TUNE = {
  /** Seconds standing until they get out of the van. */
  door: 1.5,
  /** … and until they are in it with the bags. */
  load: 3.2,
  /** The bell rings so long before they come out; after too much attention they come after `rush`. */
  bell: 12,
  rush: 4,
  /** Metres from the middle of the mark he may stand while they are inside. */
  stay: 10,
  /** Beyond this they come out and nobody is there. */
  gone: 90,
  /** Attention, 0 to 1, for: the horn; a second away from the mark; a second of moving about on it; a blow. */
  horn: 0.34,
  away: 0.07,
  move: 0.05,
  blow: 0.3,
  /** From here on somebody can tell what the van looks like. */
  known: 0.5,
  /** Seconds they wait at the kerb with the bags. */
  patience: 25,
  /** Seconds he may be out of the van. */
  onFoot: 40,
  /** Out of sight so long before they get out. */
  unseen: 6,
  /** Blows harder than this (m/s) count against a clean run; so many are allowed. */
  hard: 5,
  blows: 2,
  /** Share paid when they carry nothing, factor for a clean run. */
  least: 0.4,
  clean: 1.35,
} as const;

export interface PoliceView {
  stage: number;
  /** Somebody has eyes on him now. */
  seen: boolean;
  unseenFor: number;
}

/** What the job needs of the world. */
export interface Stage {
  /** He sits in the van. */
  inside(): boolean;
  /** Where the van stands; null = it is gone. */
  van(): { x: number; z: number } | null;
  /** The figures: beside the van, in it, walking in, running out with bags, going home. */
  crew(what: 'wait' | 'aboard' | 'in' | 'out' | 'home'): void;
  bell(on: boolean): void;
  /** Moves the figures and rings. */
  step(dt: number): void;
  police(): PoliceView;
  /** The bell has called them; `known` = somebody can tell what the van looks like. */
  call(known: boolean): void;
  /** The van goes into the press, his own car stands at the gate. */
  scrap(): void;
  dispose(): void;
}

export type Phase = 'van' | 'ride' | 'inside' | 'bell' | 'load' | 'flee' | 'yard';

export interface Way {
  target: Address;
  home: Address;
  yard: Address;
  victim: string;
  quarter: string;
  yardName: string;
  /** Seconds inside. */
  inside: number;
  /** Share of what the biggest job pays; that one: 1. */
  pay: number;
}

/** Cents, in steps of ten euros, the way included; never more than RACES_WORTH won races. `load` = share of what they could carry. */
export const payOf = (pay: number, load: number, clean: boolean): number =>
  toCents(Math.floor((racePay() * RACES_WORTH * pay * (TUNE.least + (1 - TUNE.least) * load) * (clean ? 1 : 1 / TUNE.clean)) / 10) * 10);

export class Getaway implements Work {
  readonly rule = 'Ruhig stehen, solange sie drin sind: keine Hupe, nicht wegfahren. Danach außer Sicht bleiben.';
  phase: Phase = 'van';
  end: End | null = null;
  earned = 0;
  /** What he has drawn while they were inside, 0 to 1. */
  attention = 0;
  /** Share of the load. */
  load = 0;
  /** Most stars on the way home. */
  worst = 0;
  private time = 0;
  private still = 0;
  private waited = 0;
  private bell = 0;
  private foot = 0;
  private wait = 0;
  private blows = 0;
  private said = -Infinity;
  private lines: string[] = [];

  constructor(
    readonly name: string,
    readonly way: Way,
    private stage: Stage,
    private out: Out,
  ) {
    stage.crew('wait');
    out.say('„Steig ein. Du fährst nur, mehr nicht.“', 5);
  }

  goal(): Goal | null {
    if (this.end) return null;
    const van = this.stage.van();
    if (van && (this.phase === 'van' || this.foot > 0)) return { ...van, radius: 3 };
    return this.phase === 'flee' ? this.way.home : this.phase === 'yard' ? this.way.yard : this.way.target;
  }

  /** A patrol on its round may come past the place; it is on its way again before the bell rings, or every job would be a chase. */
  get calm(): boolean {
    return this.phase === 'ride' || (this.phase === 'inside' && this.waited < this.way.inside / 2);
  }

  /** The bags are in the van: being caught costs more, and they look closer. */
  get loaded(): boolean {
    return this.phase === 'flee';
  }

  horn(): void {
    if (this.phase === 'inside') this.draw(TUNE.horn, '„Bist du bescheuert? Nicht hupen!“');
  }

  private draw(much: number, words: string): void {
    const before = this.attention;
    this.attention = Math.min(1, before + much);
    if (before === 0 || Math.floor(before * 3) !== Math.floor(this.attention * 3)) this.out.say(words, 3);
  }

  update(dt: number, me: Me): void {
    if (this.end) return;
    this.time += dt;
    this.stage.step(dt);
    const inside = me.riding && this.stage.inside();
    if (!this.stage.van()) return this.finish('Van weg', 'Ohne Wagen keine Fahrt.', false);
    if (this.phase === 'van') {
      if (!inside) return;
      this.stage.crew('aboard');
      this.out.sound?.('car_door_close', 0.9);
      this.out.say(`„${this.way.target.street}. Ganz normal fahren.“`, 5);
      this.phase = 'ride';
      return;
    }
    this.foot = inside ? 0 : this.foot + dt;
    if (this.foot > TUNE.onFoot) return this.finish('Stehen gelassen', 'Du bist einfach gegangen. Die Jungs auch.', false);
    if (this.phase === 'ride') this.ride(dt, me, inside);
    else if (this.phase === 'flee' || this.phase === 'yard') this.flee(dt, me, inside);
    else this.atPlace(dt, me, inside);
  }

  private ride(dt: number, me: Me, inside: boolean): void {
    if (!this.stands(dt, inside, me, this.way.target)) return;
    if (this.stage.police().stage > 0) return this.once('„Nicht mit denen im Nacken! Erst loswerden.“');
    this.phase = 'inside';
    this.stage.crew('in');
    this.out.sound?.('car_door_open', 0.8);
    this.out.say('„Motor an, Schnauze halten. Wir sind gleich wieder da.“', 5);
  }

  /** They are in there, he sits outside. */
  private atPlace(dt: number, me: Me, inside: boolean): void {
    const { target } = this.way;
    const away = Math.hypot(me.x - target.x, me.z - target.z);
    if (away > TUNE.gone) return this.finish('Zu früh weg', 'Sie kamen raus, und da stand keiner.', false);
    if (this.phase === 'inside') {
      this.waited += dt;
      if (away > TUNE.stay || !inside) this.draw(TUNE.away * dt, 'Zurück auf die Marke! Da guckt schon einer.');
      else if (me.speed > 1) this.draw(TUNE.move * dt, 'Steh still. Da guckt schon einer.');
      if (me.hit > 1) this.draw(TUNE.blow, 'Drüben geht ein Rollladen hoch.');
      this.load = Math.min(1, this.waited / this.way.inside);
      const rushed = this.attention >= 1;
      if (!rushed && this.waited < this.way.inside - TUNE.bell) return;
      this.phase = 'bell';
      this.bell = rushed ? TUNE.rush : TUNE.bell;
      this.stage.bell(true);
      this.out.say(rushed ? 'Jemand hat was gemerkt. Die Alarmglocke!' : 'Die Alarmglocke! Ruhig bleiben, sie kommen gleich.', 5);
    } else if (this.phase === 'bell') {
      if (this.attention < 1) this.load = Math.min(1, (this.waited += dt) / this.way.inside);
      if ((this.bell -= dt) > 0) return;
      this.phase = 'load';
      this.stage.crew('out');
    } else {
      this.wait += dt;
      if (this.wait > TUNE.patience) return this.finish('Nicht da gewesen', 'Sie sind zu Fuß weg. Ohne dich.', false);
      if (!this.stands(dt, inside, me, target, TUNE.load)) return;
      const known = this.attention >= TUNE.known || this.stage.police().seen;
      this.phase = 'flee';
      this.stage.crew('aboard');
      this.out.sound?.('car_door_close', 1);
      this.stage.call(known);
      this.lines.push(`Beute ${Math.round(this.load * 100)} %, ${known ? 'jemand hat den Van gesehen' : 'keiner hat was gemerkt'}`);
      this.out.say(`„Fahr! Nach ${this.way.quarter}!“`, 5);
    }
  }

  private flee(dt: number, me: Me, inside: boolean): void {
    const { home, yard, quarter, yardName, pay } = this.way;
    const police = this.stage.police();
    this.worst = Math.max(this.worst, police.stage);
    if (me.hit > TUNE.hard) this.blows++;
    // one or two stars and out of sight for a while: they do not know this street
    const shaken = police.stage === 0 || (police.stage < 3 && !police.seen && police.unseenFor > TUNE.unseen);
    if (this.phase === 'flee') {
      if (!this.stands(dt, inside, me, home)) return;
      if (!shaken) return this.once('„Bist du irre? Nicht vor meiner Tür! Erst abhängen.“');
      this.phase = 'yard';
      this.stage.crew('home');
      this.out.sound?.('car_door_open', 0.8);
      this.lines.push(`${quarter}, ${home.street}  ${clock(this.time)}`);
      this.out.say(`„Sauber. Und jetzt weg mit der Kiste: ${yardName}.“`, 6);
      return;
    }
    if (!this.stands(dt, inside, me, yard)) return;
    if (!shaken) return this.once('„Mit Polizei im Schlepptau? Runter vom Hof!“');
    const clean = this.worst <= 1 && this.attention < TUNE.known && this.blows <= TUNE.blows;
    this.earned = payOf(pay, this.load, clean);
    this.out.pay(this.earned, 'Fahrerlohn');
    this.stage.scrap();
    this.out.sound?.('crash', 0.7);
    this.lines.push(clean ? 'Saubere Fahrt: ein Drittel mehr' : `Höchstens ${this.worst} ${this.worst === 1 ? 'Stern' : 'Sterne'}, ${this.blows} harte Stöße`);
    this.finish(clean ? 'Nie gesehen' : 'Abgeliefert', `Vom Van ist noch ein Würfel übrig, ${clock(this.time)} unterwegs`, true);
  }

  /** A sentence that would otherwise be said at every try. */
  private once(text: string): void {
    if (this.time - this.said < 6) return;
    this.said = this.time;
    this.out.say(text, 4);
  }

  private stands(dt: number, inside: boolean, me: Me, at: Goal, seconds: number = TUNE.door): boolean {
    this.still = inside && me.speed < 0.8 && standsAt(me, at) ? this.still + dt : 0;
    if (this.still < seconds) return false;
    this.still = 0;
    return true;
  }

  quit(why: string): void {
    if (this.end) return;
    this.finish('Abgebrochen', why, false);
  }

  /** The police have him. */
  caught(): void {
    if (!this.end) this.finish('Geschnappt', 'Die Jungs sind über den Zaun. Du nicht.', false);
  }

  private finish(title: string, text: string, won: boolean): void {
    this.stage.bell(false);
    this.end = { title, text, won, time: null, ...(won && { points: this.earned / 100 }), lines: this.lines.map((l, i) => `${i + 1}. ${l}`) };
  }

  dispose(): void {
    this.stage.dispose();
  }

  board(): ReturnType<Work['board']> {
    const { quarter, target, home, yardName, victim, inside } = this.way;
    const { phase } = this;
    const bars: ReturnType<Work['board']>['bars'] = [];
    if (phase === 'inside' || phase === 'bell' || phase === 'load') {
      const [label, left, whole] = phase === 'inside' ? ['Sie sind drin', inside - this.waited, inside] : phase === 'bell' ? ['Alarm! Sie kommen', this.bell, TUNE.bell] : ['Einladen', TUNE.patience - this.wait, TUNE.patience];
      bars.push(
        { id: 'job-time', label, value: Math.max(0, left / whole), text: clock(Math.ceil(Math.max(0, left))), alarm: phase !== 'inside' },
        { id: 'job-nerve', label: 'Aufsehen', value: this.attention, text: `${Math.round(this.attention * 100)} %`, alarm: this.attention >= TUNE.known },
      );
    }
    if (phase !== 'van' && phase !== 'ride') bars.push({ id: 'job-load', label: 'Beute', value: this.load, text: `${Math.round(this.load * 100)} %` });
    const notes: Record<Phase, string> = {
      van: 'Steig in den Van',
      ride: `Zum Ziel: ${victim}, ${target.street}`,
      inside: 'Auf der Marke bleiben, nicht hupen',
      bell: 'Stehen bleiben',
      load: 'Halt auf der Marke, sie steigen ein',
      flee: `Nach ${quarter}: ${home.street}`,
      yard: `Van loswerden: ${yardName}`,
    };
    return { bars, note: this.foot > 0 ? `Zurück in den Van! Noch ${Math.max(1, Math.ceil(TUNE.onFoot - this.foot))} s` : notes[phase] };
  }
}
