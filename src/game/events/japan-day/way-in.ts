// The way into the two events of the Japan day: a mark on the maps on every day of the year, the offer to go there, and the card
// that tells an arriving player what this is. The same for the drums and for the firing desk.
import { KEY_LABELS } from '../../../core/actions';
import { longDay } from '../../calendar/dates';
import type { EventRun } from '../../calendar';
import type { Action, EventContext } from '..';
import { ArrivalCard } from '../arrival';

export class WayIn {
  private card = new ArrivalCard();
  /** The day whose card has been shown. */
  private shown: EventRun['day'] | null = null;

  constructor(private c: EventContext, private event: string, private name: string, place: { x: number; z: number }) {
    c.marks.push(() => {
      const id = `event-${event}`;
      // on its day the calendar marks it itself
      return c.calendar()?.marks().some((m) => m.id === id) ? [] : [{ id, kind: 'event', name, x: place.x, z: place.z }];
    });
  }

  /** What E does here on any other day. */
  offer(key: string): Action {
    return { hint: `${key} – ${this.name}`, run: () => void this.c.calendar()?.offer(this.event) };
  }

  /** Begins, unless something else has the player: then he is told. */
  begin(start: () => void): void {
    const why = this.c.bound();
    if (why) return this.c.events.emit('toast', { text: why });
    this.card.remove();
    start();
  }

  /** `ready`: there is something to be seen; `what`: what E does at the place. The card comes once a day, when the player is there. */
  update(dt: number, run: EventRun, ready: boolean, what: string): void {
    this.card.update(dt);
    if (!ready || !run.here || run.phase === 'after' || this.shown === run.day) return;
    this.shown = run.day;
    const { title, text, hours } = run.event;
    this.card.show({ title, when: `${longDay(run.day)}, ab ${hours[0]} Uhr`, text, keys: [`${this.c.player.input.device === 'pad' ? 'Dreieck' : KEY_LABELS.interact} – ${what}`] });
  }

  end(): void {
    this.card.remove();
    this.shown = null;
  }

  get open(): boolean {
    return this.card.open;
  }
}
