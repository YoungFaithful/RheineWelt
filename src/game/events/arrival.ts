// The card that comes when the player arrives at an event: what it is, which day, what to do. It fades in, waits to be read, and goes.
// For every event part; it takes no input and stops nothing.
import { ACCENT, FACE_CSS, HEADING, INK, LABEL, LAND, RIVER, SHEET, loadFace } from '../../ui/look';

export interface Arrival {
  title: string;
  /** "Samstag, 14. Januar 2006, 14 Uhr" */
  when: string;
  /** One or two sentences, German. */
  text: string;
  /** What to press, one entry each: "E – Startnummer holen". */
  keys: readonly string[];
}

const STYLE = `${FACE_CSS}
#arrival { position: fixed; left: 50%; top: 17vh; width: min(620px, 88vw); box-sizing: border-box; padding: 24px 32px 22px; transform: translateX(-50%); background: ${INK}; color: ${LAND}; border-radius: 6px; box-shadow: inset 0 0 0 2px ${RIVER}; pointer-events: none; z-index: 6; }
#arrival .when { ${LABEL} font-size: 17px; color: ${ACCENT}; }
#arrival h2 { ${HEADING} font-size: 40px; color: ${SHEET}; margin: 8px 0 12px; }
#arrival p { ${LABEL} font-weight: 500; font-size: 20px; line-height: 1.35; margin: 0; }
#arrival .keys { ${LABEL} font-size: 17px; color: ${SHEET}; margin-top: 16px; display: flex; flex-wrap: wrap; gap: 6px 24px; }`;
/** Seconds to come, and to go. */
const COMES = 0.7;
const GOES = 0.6;

export class ArrivalCard {
  private el: HTMLElement | null = null;
  private left = 0;

  /** `seconds`: how long it can be read. */
  show(a: Arrival, seconds = 9): void {
    this.remove();
    void loadFace();
    const el = document.createElement('section');
    el.id = 'arrival';
    const style = document.createElement('style');
    style.textContent = STYLE;
    const add = (tag: string, text: string, name = '', to: HTMLElement = el): HTMLElement => {
      const e = document.createElement(tag);
      e.className = name;
      e.textContent = text;
      to.append(e);
      return e;
    };
    el.append(style);
    add('div', a.when, 'when');
    add('h2', a.title);
    add('p', a.text);
    const keys = add('div', '', 'keys');
    for (const k of a.keys) add('span', k, '', keys);
    (document.getElementById('ui') ?? document.body).append(el);
    el.animate([{ opacity: 0, transform: 'translate(-50%, 14px)' }, { opacity: 1, transform: 'translate(-50%, 0)' }], { duration: COMES * 1000, easing: 'ease-out' });
    this.el = el;
    this.left = seconds;
  }

  get open(): boolean {
    return this.el !== null;
  }

  update(dt: number): void {
    if (this.el && (this.left -= dt) <= 0) this.hide();
  }

  /** Fades away. */
  hide(): void {
    const { el } = this;
    if (!el) return;
    this.el = null;
    el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: GOES * 1000, fill: 'forwards' }).onfinish = () => el.remove();
  }

  remove(): void {
    this.el?.remove();
    this.el = null;
  }
}
