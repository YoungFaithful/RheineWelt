// The phone of the career: a buzz and a small plate at the left edge when a message comes, and the messages in the
// game's one list menu, drawn as a phone of 2005 (docs/dev/street.md). Key X, a tap on L3, or the bag.
// It decides nothing: which message comes when is src/game/street/career/story.ts.
import type { Events } from '../../core/events';
import { prompt } from '../../core/actions';
import type { MenuItem, MenuSpec } from '../../game/menu';
import type { Inbox } from '../../game/street/career';
import type { Calendar } from '../../game/calendar';
import { shortDate } from '../date-page';
import { h, show } from '../dom';
import type { Prompts } from '../prompts';
import { PHONE_CSS } from './style';

/** Milliseconds the plate is on the screen, with coming and going. */
const STAY = 7000;

export interface PhoneContext {
  events: Events;
  root: HTMLElement;
  prompts: Prompts;
  inbox: Inbox;
  desk(): { ctx: BaseAudioContext; effects: AudioNode } | null;
  openList(spec: MenuSpec): boolean;
  closeList(): void;
  /** Nobody may take it out now: a race runs, a list or a talk is open. */
  busy(): boolean;
  /** The date and the way to an event's day; null while they are off. */
  calendar(): Calendar | null;
}

export interface Phone {
  /** The key: takes it out, or puts it away again. */
  toggle(): void;
  /** For the bag. */
  row(): MenuItem;
}

export function createPhone(c: PhoneContext): Phone {
  const { events, inbox } = c;
  const style = document.createElement('style');
  style.textContent = PHONE_CSS;
  document.head.append(style);
  const who = h('div', { class: 'who' });
  const key = h('div', { class: 'key' });
  const plate = h('div', { id: 'phone-plate' }, h('i', { class: 'set' }), h('div', {}, h('div', { class: 'title' }, 'Neue Nachricht'), who, key));
  show(plate, false);
  c.root.append(plate);
  let moving: Animation | null = null;
  /** The phone lies in his hand. */
  let out = false;

  const hide = (): void => {
    moving?.cancel();
    moving = null;
    show(plate, false);
  };

  events.on('phone.message', ({ from }) => {
    hide();
    who.textContent = from;
    c.prompts.write(key, `${prompt('phone')} – lesen`, 'foot');
    show(plate, true);
    const off = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'none' : 'translateX(-320px)';
    moving = plate.animate(
      [{ transform: off, opacity: 0, easing: 'cubic-bezier(.2,.9,.3,1)' }, { transform: 'none', opacity: 1, offset: 0.05 }, { transform: 'none', opacity: 1, offset: 0.95 }, { transform: off, opacity: 0 }],
      { duration: STAY },
    );
    moving.onfinish = hide;
    const desk = c.desk();
    if (desk) buzz(desk.ctx, desk.effects);
  });
  for (const over of ['menu.show', 'dialogue.show', 'arcade.start'] as const) events.on(over, hide);
  events.on('game.paused', ({ paused }) => paused && hide());

  const list = (spec: MenuSpec): void => {
    // the open list closes first and says so to `onClose`
    if (c.openList({ ...spec, onClose: () => (out = false) })) out = true;
  };

  function read(id: string): void {
    const sms = inbox.all().find((m) => m.id === id);
    if (!sms) return;
    inbox.read(id);
    const next = (): string | undefined => inbox.all().filter((m) => !m.read).at(-1)?.id; // the oldest first, as they came
    list({
      id: 'phone-sms',
      title: sms.from,
      note: sms.text,
      verb: 'okay',
      back: 'weglegen',
      rows: () => [
        ...(sms.event && c.calendar()?.events().some((e) => e.id === sms.event) ? [{ id: 'phone-event', label: 'Da will ich hin', detail: 'zeigt den Tag', enabled: true, run: () => (c.closeList(), void c.calendar()!.offer(sms.event!)) }] : []),
        ...(next() ? [{ id: 'phone-next', label: 'Nächste ungelesene', detail: '', enabled: true, run: () => read(next()!) }] : []),
        { id: 'phone-list', label: 'Alle Nachrichten', detail: '', enabled: true, run: all },
        { id: 'phone-off', label: 'Weglegen', detail: '', enabled: true, run: c.closeList },
      ],
    });
  }

  /** The clock of the phone, and that there is nothing in it. */
  const note = (): { note?: string } => {
    const lines = [...(c.calendar() ? [shortDate(c.calendar()!.date())] : []), ...(inbox.all().length ? [] : ['Keine Nachrichten.'])];
    return lines.length ? { note: lines.join('. ') } : {};
  };

  function all(): void {
    const rows = (): MenuItem[] =>
      inbox.all().map((m) => ({ id: m.id, label: `${m.read ? '' : '● '}${m.from}`, detail: m.text.length > 34 ? `${m.text.slice(0, 32).trimEnd()} …` : m.text, enabled: true, run: () => read(m.id) }));
    list({ id: 'phone', title: 'Eingang', ...note(), verb: 'lesen', back: 'weglegen', rows });
  }

  function open(): void {
    const unread = inbox.all().filter((m) => !m.read).at(-1);
    if (unread) read(unread.id);
    else all();
  }

  return {
    toggle() {
      if (out) c.closeList();
      else if (!c.busy()) open();
    },
    row: () => ({ id: 'phone', label: 'Handy', detail: inbox.unread ? `${inbox.unread} ungelesen` : 'Nachrichten', enabled: true, run: open }),
  };
}

/** A phone on vibration, twice, with a short beep of its own: made here, no recording and no known ring tone. */
export function buzz(ctx: BaseAudioContext, to: AudioNode): void {
  const t0 = ctx.currentTime + 0.02;
  const tone = (type: OscillatorType, hz: number, at: number, length: number, gain: number, low: number): void => {
    const [o, g, f] = [ctx.createOscillator(), ctx.createGain(), ctx.createBiquadFilter()];
    o.type = type;
    o.frequency.value = hz;
    f.type = 'lowpass';
    f.frequency.value = low;
    g.gain.setValueAtTime(0, t0 + at);
    g.gain.linearRampToValueAtTime(gain, t0 + at + 0.015);
    g.gain.setValueAtTime(gain, t0 + at + length - 0.03);
    g.gain.linearRampToValueAtTime(0, t0 + at + length);
    o.connect(f).connect(g).connect(to);
    o.start(t0 + at);
    o.stop(t0 + at + length + 0.02);
    o.onended = () => g.disconnect();
  };
  for (const at of [0, 0.42]) {
    tone('sawtooth', 148, at, 0.28, 0.16, 700);
    tone('square', 74, at, 0.28, 0.1, 400);
  }
  tone('square', 1320, 0.86, 0.08, 0.05, 3200);
  tone('square', 990, 0.97, 0.12, 0.05, 3200);
}
