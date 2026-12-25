// Labels on screen for the device used last: key names or controller symbols. Whatever is drawn
// through follow() is drawn again when the device or the kind of labels changes.
import { KEY_LABELS, splitPrompts, type ActionName } from '../core/actions';
import { padButtonFor, type ControllerSettings, type InputDevice, type PadAction, type PadContext, type PadSymbol } from '../core/controller';
import type { Events } from '../core/events';
import { readController } from '../core/settings';
import { h } from './dom';
import { symbol } from './symbols';

/** In a list the pad answers with the buttons of a dialogue; directions and sticks have no binding of their own. */
const SAME: Partial<Record<ActionName, ActionName>> = { menuConfirm: 'interact', menuBack: 'decline' };
const FIXED: Partial<Record<ActionName, PadSymbol>> = { menuUp: 'up', menuDown: 'down', menuLeft: 'left', menuRight: 'right', look: 'RS', move: 'LS', steer: 'LS' };

export class Prompts {
  device: InputDevice = 'keyboard';
  settings: ControllerSettings = readController();
  /** Sits in a vehicle: a hint written for "on foot" then shows the vehicle's buttons. */
  private riding = false;
  private redraw = new Set<() => void>();
  private put = new Map<HTMLElement, { text: string; context: PadContext }>();

  constructor(events: Events) {
    events.on('input.device', ({ device }) => {
      this.device = device;
      document.documentElement.classList.toggle('pad-in-use', device === 'pad');
      this.refresh();
    });
    const ride = (on: boolean) => (): void => {
      this.riding = on;
      this.refresh();
    };
    events.on('player.entered_vehicle', ride(true));
    events.on('player.left_vehicle', ride(false));
    events.on('controller.changed', ({ settings }) => {
      this.settings = settings;
      this.refresh();
    });
  }

  /**
   * The one place that turns an action into the pad's button; null = draw the key. A text can speak of another
   * situation (the garage list of the nitro in the car): then the button it has there.
   */
  private button(action: ActionName, context: PadContext): PadSymbol | null {
    if (this.device !== 'pad') return null;
    const a = (SAME[action] ?? action) as PadAction;
    const here = context === 'foot' && this.riding ? 'car' : context;
    for (const c of [here, 'car', 'foot', 'air', 'menu'] as const) {
      const b = FIXED[action] ?? padButtonFor(a, c);
      if (b) return b;
    }
    return null;
  }

  /** Runs `draw` now and whenever the labels change. */
  follow(draw: () => void): void {
    this.redraw.add(draw);
    draw();
  }

  refresh(): void {
    for (const d of this.redraw) d();
    for (const [el, { text, context }] of this.put) {
      if (el.isConnected) el.replaceChildren(...this.nodes(text, context));
      else this.put.delete(el);
    }
  }

  /** A text from Game with {action} marks, as nodes for the device in use. */
  nodes(text: string, context: PadContext): (Node | string)[] {
    const out: (Node | string)[] = [];
    let after = false;
    let onPad = false;
    /** The sign needs no dash behind it; beside a key it stays in the text but is not drawn. */
    const dash = (): string | Node => (onPad ? '' : h('i', { class: 'dash' }, ' – '));
    for (const part of splitPrompts(text)) {
      if (typeof part === 'string') {
        if (after && part.startsWith(' – ')) out.push(dash(), part.slice(3));
        else out.push(part);
        after = false;
        continue;
      }
      const button = this.button(part.action, context);
      out.push(button ? symbol(button, this.settings.labels) : h('kbd', {}, KEY_LABELS[part.action]));
      after = true;
      onPad = button !== null;
    }
    return out;
  }

  /** Writes such a text into the element and keeps it right when the device changes. */
  write(el: HTMLElement, text: string, context: PadContext): void {
    const was = this.put.get(el);
    if (was?.text === text && was.context === context && el.isConnected) return;
    for (const old of this.put.keys()) if (!old.isConnected) this.put.delete(old); // lines of a list that was drawn anew
    this.put.set(el, { text, context });
    el.replaceChildren(...this.nodes(text, context));
  }

  /** "E – einsteigen": the key as a cap, or the pad's symbol in its place. */
  line(key: string, action: PadAction, context: PadContext, text: string): (Node | string)[] {
    const button = this.button(action, context);
    return button ? [symbol(button, this.settings.labels), h('span', {}, text)] : [h('kbd', {}, key), h('i', { class: 'dash' }, ' – '), text];
  }
}
