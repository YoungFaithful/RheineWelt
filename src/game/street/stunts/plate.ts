// The plate after a jump: distance large, air time and height, the best one of this place, and the key for "again".
import type { Events } from '../../../core/events';
import { h, show } from '../../../ui/dom';
import { FACE } from '../../../ui/hud-style';
import type { Prompts } from '../../../ui/prompts';

const CSS = `
#stunt-plate { position: absolute; left: 50%; top: 21%; translate: -50% 0; min-width: 300px; max-width: min(560px, 60vw); box-sizing: border-box; padding: 12px 50px 13px 58px; text-align: center; color: #fff; pointer-events: none;
  font-family: ${FACE}, 'Arial Narrow', sans-serif; background: linear-gradient(90deg, rgba(6,9,13,.9) 55%, rgba(6,9,13,.72)); clip-path: polygon(24px 0, 100% 0, calc(100% - 24px) 100%, 0 100%); }
#stunt-plate::before { content: ''; position: absolute; left: 0; top: 0; bottom: 0; width: 38px; background: #5ce1ff; clip-path: polygon(24px 0, 100% 0, 14px 100%, 0 100%); }
#stunt-plate .far { font-weight: 800; font-style: italic; font-size: 62px; line-height: .95; font-variant-numeric: tabular-nums; }
#stunt-plate .more { font-size: 24px; line-height: 1.2; margin-top: 2px; }
#stunt-plate .best { font-size: 21px; line-height: 1.2; margin-top: 4px; white-space: nowrap; color: #a9ecff; }
#stunt-plate .again { font-size: 19px; line-height: 1.2; margin-top: 7px; opacity: .92; }
#stunt-plate.record .far, #stunt-plate.record .best { color: #ffd23e; }
#stunt-plate.bad::before { background: #ff5a46; }
#stunt-plate.small .far { font-size: 34px; }
#stunt-plate.race { scale: .72; transform-origin: 50% 0; }
#ui:has(#pause:not([hidden])) #stunt-plate, #ui:has(#map:not([hidden])) #stunt-plate { visibility: hidden; }
`;

export interface PlateText {
  title: string;
  more?: string;
  best?: string;
  again?: string;
  look?: 'record' | 'bad' | '';
  small?: boolean;
}

export class StuntPlate {
  private el: HTMLElement;
  private parts = { far: h('div', { class: 'far' }), more: h('div', { class: 'more' }), best: h('div', { class: 'best' }), again: h('div', { class: 'again' }) };
  private left = 0;

  constructor(root: HTMLElement, private prompts: Prompts, events: Events) {
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.append(style);
    this.el = h('div', { id: 'stunt-plate' }, this.parts.far, this.parts.more, this.parts.best, this.parts.again);
    show(this.el, false);
    root.append(this.el);
    events.on('menu.show', () => this.hide());
    events.on('dialogue.show', () => this.hide());
  }

  put(t: PlateText, seconds: number, race: boolean): void {
    const { far, more, best, again } = this.parts;
    far.textContent = t.title;
    more.textContent = t.more ?? '';
    best.textContent = t.best ?? '';
    show(more, !!t.more);
    show(best, !!t.best);
    show(again, !!t.again);
    if (t.again) this.prompts.write(again, t.again, 'car');
    this.el.className = [t.look ?? '', t.small ? 'small' : '', race ? 'race' : ''].join(' ').trim();
    show(this.el, true);
    this.left = seconds;
  }

  hide(): void {
    this.left = 0;
    show(this.el, false);
  }

  update(dt: number): void {
    if (this.left > 0 && (this.left -= dt) <= 0) this.hide();
  }
}
