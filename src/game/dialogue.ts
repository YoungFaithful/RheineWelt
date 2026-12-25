// Dialogue flow: which line is shown and what E and Q do. Interface draws the box.
import type { DialogueOption, Events } from '../core/events';

interface Talk {
  speaker: string;
  lines: string[];
  /** With `onAccept` / `onDecline` the last line asks a question. */
  onAccept?: () => void;
  onDecline?: () => void;
  /** Words on the two answers; default "annehmen" / "später". */
  acceptLabel?: string;
  declineLabel?: string;
  /** After the last line of a talk without a question. */
  onEnd?: () => void;
}

const optionsOf = (t: Talk): DialogueOption[] => [
  { id: 'accept', label: t.acceptLabel ?? 'annehmen' },
  { id: 'decline', label: t.declineLabel ?? 'später' },
];

export class Dialogue {
  private talk: Talk | null = null;
  private index = 0;

  constructor(private events: Events) {}

  get open(): boolean {
    return this.talk !== null;
  }

  /** Opens a talk, or continues straight into it when called from a talk's callback. */
  start(talk: Talk): void {
    if (!talk.lines.length) {
      this.close();
      talk.onEnd?.();
      return;
    }
    if (!this.talk) this.events.emit('input.freeze', { frozen: true, reason: 'dialogue' });
    this.talk = talk;
    this.index = 0;
    this.show();
  }

  /** E */
  next(): void {
    const t = this.talk;
    if (!t) return;
    if (this.index < t.lines.length - 1) {
      this.index++;
      this.show();
    } else this.finish(t, t.onAccept ?? t.onEnd);
  }

  /** Q: only answers a question. */
  decline(): void {
    const t = this.talk;
    if (t?.onAccept && this.index === t.lines.length - 1) this.finish(t, t.onDecline);
  }

  private finish(t: Talk, then?: () => void): void {
    if (t.onAccept) {
      // the answer may lead straight into the next lines without the box closing
      then?.();
      if (this.talk === t) this.close();
    } else {
      this.close();
      then?.();
    }
  }

  private close(): void {
    if (!this.talk) return;
    this.talk = null;
    this.events.emit('dialogue.hide', {});
    this.events.emit('input.freeze', { frozen: false, reason: 'dialogue' });
  }

  private show(): void {
    const t = this.talk!;
    const last = this.index === t.lines.length - 1;
    this.events.emit('dialogue.show', {
      speaker: t.speaker,
      text: t.lines[this.index]!,
      index: this.index,
      count: t.lines.length,
      options: last && t.onAccept ? optionsOf(t) : [],
    });
  }
}
