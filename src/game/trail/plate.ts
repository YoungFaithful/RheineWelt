// What the trail tells: a card where it begins, the running points while one rides, a word after every jump, and the table
// at the end.
import type { Events } from '../../core/events';
import { h, show } from '../../ui/dom';
import { ACCENT, FONT, GAIN, HEADING, LABEL, LOSS, NUMBER, PLATE, STAR, land } from '../../ui/look';
import type { Prompts } from '../../ui/prompts';
import { clock, type Entry } from './rules';

const CSS = `
#trail-ride { position: absolute; left: 50%; top: 24px; translate: -50% 0; min-width: 330px; box-sizing: border-box; padding: 10px 24px 12px; text-align: center; pointer-events: none; font: 500 19px/1.2 ${FONT}; ${PLATE} }
#trail-ride .points { ${NUMBER} font-size: 54px; }
#trail-ride .more { margin-top: 4px; }
#trail-word { position: absolute; left: 50%; top: 168px; translate: -50% 0; padding: 7px 20px 8px; text-align: center; pointer-events: none; ${LABEL} font-size: 25px; ${PLATE} }
#trail-word.clean { color: ${GAIN}; }
#trail-word.fall { color: ${LOSS}; }
#trail-word.count { ${NUMBER} font-size: 74px; }
#trail-card { position: absolute; left: 50%; bottom: 130px; translate: -50% 0; width: min(560px, 70vw); box-sizing: border-box; padding: 16px 26px 18px; pointer-events: none; font: 500 19px/1.35 ${FONT}; ${PLATE} transition: opacity .5s; }
#trail-card.away { opacity: 0; }
#trail-card .name, #trail-end .name { ${HEADING} font-size: 32px; margin-bottom: 7px; }
#trail-card .keys { margin-top: 10px; opacity: .92; }
#trail-end { position: absolute; left: 50%; top: 50%; translate: -50% -50%; width: min(600px, 76vw); box-sizing: border-box; padding: 20px 30px 22px; pointer-events: none; font: 500 20px/1.3 ${FONT}; ${PLATE} }
#trail-end .sum { ${NUMBER} font-size: 66px; margin: 4px 0 8px; }
#trail-end.record .sum { color: ${STAR}; }
#trail-end table { width: 100%; margin-top: 12px; border-collapse: collapse; }
#trail-end td { padding: 4px 6px; border-top: 1px solid ${land(0.2)}; }
#trail-end td + td + td { text-align: right; font-variant-numeric: tabular-nums; }
#trail-end tr.mine td { color: ${ACCENT}; font-weight: 600; }
#trail-end .keys { margin-top: 12px; }
#ui:has(#pause:not([hidden])) :is(#trail-ride, #trail-word, #trail-card, #trail-end), #ui:has(#map:not([hidden])) :is(#trail-ride, #trail-word, #trail-card, #trail-end) { visibility: hidden; }
`;

export interface Result {
  title: string;
  points: number;
  lines: string[];
  record: boolean;
  table: readonly Entry[];
  keys: string;
}

export class TrailPlate {
  private points = h('div', { class: 'points' });
  private more = h('div', { class: 'more' });
  private ride = h('div', { id: 'trail-ride' }, this.points, this.more);
  private word = h('div', { id: 'trail-word' });
  private card = h('div', { id: 'trail-card', class: 'away' });
  private end = h('div', { id: 'trail-end' });
  private left = 0;

  constructor(root: HTMLElement, private prompts: Prompts, events: Events) {
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.append(style);
    for (const el of [this.ride, this.word, this.end]) show(el, false);
    root.append(this.ride, this.word, this.card, this.end);
    events.on('menu.show', () => this.result(null));
  }

  /** The card at the start fades in and out. */
  tell(card: { name: string; text: readonly string[]; keys: string } | null): void {
    this.card.classList.toggle('away', !card);
    if (!card) return;
    const keys = h('div', { class: 'keys' });
    this.prompts.write(keys, card.keys, 'car');
    this.card.replaceChildren(h('div', { class: 'name' }, card.name), ...card.text.map((t) => h('div', {}, t)), keys);
  }

  running(r: { points: number; extra: number; time: number; factor: number } | null): void {
    show(this.ride, r !== null);
    if (!r) return;
    this.points.textContent = `${r.points}${r.extra ? ` + ${r.extra}` : ''}`;
    this.more.textContent = `${clock(r.time)}${r.factor > 1 ? ` · Kette ×${String(r.factor).replace('.', ',')}` : ''}`;
  }

  say(text: string, look: 'clean' | 'rough' | 'fall' | 'count', seconds: number): void {
    this.word.textContent = text;
    this.word.className = look;
    show(this.word, true);
    this.left = seconds;
  }

  result(r: Result | null): void {
    show(this.end, r !== null);
    if (!r) return;
    const keys = h('div', { class: 'keys' });
    this.prompts.write(keys, r.keys, 'car');
    const rows = r.table.map((e, i) => h('tr', { class: e.mine ? 'mine' : '' }, h('td', {}, `${i + 1}.`), h('td', {}, e.name), h('td', {}, `${e.points}`), h('td', {}, clock(e.time))));
    this.end.className = r.record ? 'record' : '';
    this.end.replaceChildren(h('div', { class: 'name' }, r.title), h('div', { class: 'sum' }, `${r.points} Punkte`), ...r.lines.map((l) => h('div', {}, l)), h('table', {}, ...rows), keys);
  }

  update(dt: number): void {
    if (this.left > 0 && (this.left -= dt) <= 0) show(this.word, false);
  }
}
