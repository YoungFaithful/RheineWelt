// Driving the ambulance: to the patient, load, back to the hospital. A bar falls with time and with every
// hard brake, bump and corner. If it runs out the run is lost, said in one sober line and shown nowhere. Pure.
import { toCents } from '../../../core/money';
import type { Address } from './addresses';
import { Care, type CareRule } from './care';
import { payFactor } from './pay';
import { clock, standsAt, type End, type Goal, type Me, type Out, type Work } from './work';

export interface Call {
  /** Where the patient waits. */
  pick: Address;
  /** The bay of the hospital, by the way from there. */
  bay: Address;
}

/** Patients in one shift, metres to them, speed asked for on the way out (m/s), factor on the pay. */
export const SHIFTS: Record<1 | 2 | 3, { patients: number; near: number; far: number; pace: number; factor: number }> = {
  1: { patients: 1, near: 500, far: 1000, pace: 10, factor: 1 },
  2: { patients: 2, near: 700, far: 1400, pace: 11, factor: 1.2 },
  3: { patients: 3, near: 900, far: 1900, pace: 12, factor: 1.3 },
};
export const shiftOf = (done: number): 1 | 2 | 3 => (done < 2 ? 1 : done < 5 ? 2 : 3);
/** Seconds standing still to load or hand over. */
const LOAD = 3;
export const outLimit = (metres: number, shift: 1 | 2 | 3): number => Math.round((20 + metres / SHIFTS[shift].pace) / 5) * 5;
/** Cents for a patient brought in, by the way and by how he is. */
export const callPay = (metres: number, shift: 1 | 2 | 3, state: number): number => toCents(Math.round((60 + (110 * metres) / 1000) * SHIFTS[shift].factor * payFactor() * (0.5 + 0.5 * state)));
/** `metres`: behind ordinary traffic (27 km/h with its stops) the way back takes less than half the bar. */
export const patientRule = (metres: number): CareRule => ({ hit: { free: 1, per: 0.05 }, landing: { free: 0.2, per: 0.7 }, brake: { free: 5, per: 0.05 }, corner: { free: 5, per: 0.06 }, time: 0.5 / (1.15 * (25 + metres / 7.5)) });

export class Ambulance implements Work {
  readonly rule = 'Schnell hin, sanft zurück: Bremsen, Bordsteine und Kurven gehen auf den Zustand des Patienten.';
  end: End | null = null;
  earned = 0;
  at = 0;
  phase: 'out' | 'load' | 'back' | 'hand' = 'out';
  private care = new Care(patientRule(1000));
  private left: number;
  private limit: number;
  private still = 0;
  private time = 0;
  private states: number[] = [];
  private lines: string[] = [];

  constructor(
    readonly name: string,
    readonly calls: readonly Call[],
    private shift: 1 | 2 | 3,
    private out: Out,
    /** He sits in the vehicle the job is done with. */
    private inside: () => boolean = () => true,
  ) {
    this.left = this.limit = outLimit(calls[0]!.pick.metres, shift);
    this.out.police?.({ excused: (deed) => deed === 'auffaellig' });
    this.out.say(`Einsatz: ${calls[0]!.pick.street}.`, 5);
  }

  /** Where somebody waits to be fetched. */
  waiting(): Address | null {
    return this.end || this.phase === 'back' || this.phase === 'hand' ? null : this.calls[this.at]!.pick;
  }

  goal(): Goal | null {
    const c = this.calls[this.at];
    return this.end || !c ? null : this.phase === 'out' || this.phase === 'load' ? c.pick : c.bay;
  }

  update(dt: number, me: Me): void {
    const c = this.calls[this.at];
    if (this.end || !c) return;
    this.time += dt;
    const stands = me.riding && this.inside() && me.speed < 0.6 && standsAt(me, this.goal()!);
    if (this.phase === 'out' || this.phase === 'load') {
      this.left -= dt;
      if (this.left <= 0 && !stands) return this.finish('Zu spät', `Ein anderer Wagen war schneller da: ${c.pick.street}.`, false);
      this.phase = stands ? 'load' : 'out';
      this.still = stands ? this.still + dt : 0;
      if (this.still < LOAD) return;
      this.still = 0;
      this.phase = 'back';
      this.care = new Care(patientRule(c.bay.metres));
      this.out.sound?.('car_door_close', 0.9);
      this.out.say('Patient ist drin. Zurück, und sanft.', 4);
      return;
    }
    this.care.update(dt, me);
    if (this.care.value <= 0) return this.finish('Einsatz beendet', 'Der Patient hat es nicht geschafft.', false);
    this.phase = stands ? 'hand' : 'back';
    this.still = stands ? this.still + dt : 0;
    if (this.still < LOAD) return;
    this.still = 0;
    const cents = callPay(c.pick.metres + c.bay.metres, this.shift, this.care.value);
    this.earned += cents;
    this.out.pay(cents, 'Einsatz');
    this.states.push(this.care.value);
    this.lines.push(`${c.pick.street}  ${Math.round(this.care.value * 100)} %  +${cents / 100} €`);
    const next = this.calls[++this.at];
    if (!next) return this.finish('Alle da', `${this.calls.length === 1 ? 'Der Patient ist' : 'Alle Patienten sind'} versorgt, ${clock(this.time)} unterwegs, Zustand im Schnitt ${this.mean()} %`, true);
    this.phase = 'out';
    this.left = this.limit = outLimit(next.pick.metres, this.shift);
    this.out.say(`Nächster Einsatz: ${next.pick.street}.`, 5);
  }

  dispose(): void {
    this.out.police?.(null);
  }

  /** Per cent, over all brought in. */
  private mean(): number {
    return Math.round((this.states.reduce((a, b) => a + b, 0) / Math.max(1, this.states.length)) * 100);
  }

  quit(why: string): void {
    if (!this.end) this.finish('Abgebrochen', why, false);
  }

  private finish(title: string, text: string, won: boolean): void {
    this.end = { title, text, won, time: null, ...(won && { points: this.mean() }), lines: this.lines.map((l, i) => `${i + 1}. ${l}`) };
  }

  board(): ReturnType<Work['board']> {
    const c = this.calls[Math.min(this.at, this.calls.length - 1)]!;
    const loaded = this.phase === 'back' || this.phase === 'hand';
    const left = Math.max(0, this.left);
    return {
      bars: [
        loaded
          ? { id: 'job-care', label: 'Zustand des Patienten', value: this.care.value, text: `${Math.round(this.care.value * 100)} %`, alarm: this.care.value < 0.3 }
          : { id: 'job-time', label: 'Zeit', value: left / this.limit, text: clock(Math.ceil(left)), alarm: left < 12 },
        ...(this.calls.length > 1 ? [{ id: 'job-open', label: 'Patient', value: 0, text: `${this.at + 1} / ${this.calls.length}` }] : []),
        { id: 'job-pay', label: 'Verdient', value: 0, text: `${this.earned / 100} €` },
      ],
      note: this.still > 0 ? (loaded ? 'Übergabe … stehen bleiben' : 'Einladen … stehen bleiben') : loaded ? 'Zurück zum Krankenhaus' : `Zum Patienten: ${c.pick.label}`,
    };
  }
}
