// The ticket: who gets in at the gate, for how much. Pure.
import { formatEuro } from '../../../core/money';

export interface Asks {
  phase: 'before' | 'on' | 'after';
  /** The day of the evening, and the day the last ticket was for. */
  day: string;
  ticket: string | null;
  cents: number;
  /** The police are after him. */
  wanted: boolean;
}
export interface Offer {
  hint: string;
  /** To be paid now; 0 = he has a ticket for tonight. */
  cents: number;
  /** Why not, in German. */
  no: string | null;
}

/** What the gate says; null = it is closed and there is nothing to do. */
export function atGate(key: string, a: Asks): Offer | null {
  if (a.phase === 'after') return null;
  const cents = a.ticket === a.day ? 0 : a.cents;
  return {
    hint: cents ? `${key} – Karte kaufen und reingehen (${formatEuro(cents)})` : `${key} – reingehen`,
    cents,
    no: a.wanted ? 'Mit der Polizei im Nacken lässt dich hier keiner rein.' : null,
  };
}
