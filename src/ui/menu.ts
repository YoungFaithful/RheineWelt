// The list menu: shop, bag, garage, the end of a race. Keyboard first; a click works
// too whenever the mouse is not captured.
import type { Events, MenuRow } from '../core/events';
import { formatDelta, formatEuro } from '../core/money';
import { h, show } from './dom';
import type { Prompts } from './prompts';

export function createMenu(events: Events, prompts: Prompts): HTMLElement {
  const title = h('div', { class: 'title' });
  const balance = h('div', { class: 'balance' });
  const note = h('div', { class: 'note' });
  const list = h('div', { class: 'rows' });
  const keys = h('div', { class: 'keys' });
  const el = h('div', { id: 'menu', class: 'panel' }, h('div', { class: 'head' }, title, balance), note, list, keys);
  show(el, false);

  events.on('menu.show', (m) => {
    const fresh = el.hidden || el.dataset.menu !== m.id;
    el.dataset.menu = m.id;
    // the end of a race: the place stands large, the race's name small below it
    const [place, race] = m.id === 'race-result' ? m.title.split(/ – (.*)/) : [m.title];
    title.replaceChildren(...(race ? [h('b', {}, place!), h('i', { class: 'dash' }, ' – '), h('small', {}, race)] : [m.title]));
    balance.textContent = formatEuro(m.balance);
    // a note of several lines: the first is the text, the rest a list (the order of arrival, the player's line marked)
    const [lead = '', ...lines] = (m.note ?? '').split('\n');
    note.replaceChildren(lead, ...(lines.length ? [h('ol', {}, ...lines.map((l) => h('li', { class: /^\d+\. du\b/.test(l) ? 'me' : '' }, l.replace(/^\d+\. /, ''))))] : []));
    show(note, !!m.note);
    list.replaceChildren(...m.rows.map((r, i) => row(r, i === m.selected, prompts, () => events.emit('input.menu_pick', { index: i }))));
    show(list, m.rows.length > 0);
    keys.replaceChildren(...m.keys.map(() => h('span')));
    m.keys.forEach((k, i) => prompts.write(keys.children[i] as HTMLElement, k, 'dialogue'));
    show(el, true);
    if (fresh) el.animate([{ transform: 'translate(calc(-50% - 60px), -50%)', opacity: 0 }, { transform: 'translate(-50%, -50%)', opacity: 1 }], { duration: 180, easing: 'ease-out' });
    (list.children[m.selected] as HTMLElement | undefined)?.scrollIntoView({ block: 'nearest' });
  });
  events.on('menu.hide', () => show(el, false));
  return el;
}

function row(r: MenuRow, selected: boolean, prompts: Prompts, pick: () => void): HTMLElement {
  const label = h('div', { class: 'label' }, r.label);
  if (r.owned) label.append(h('span', { class: 'owned' }, `× ${r.owned}`));
  const text = h('div', { class: 'what' }, label);
  if (r.detail) {
    const detail = h('div', { class: 'detail' });
    prompts.write(detail, r.detail, 'dialogue');
    text.append(detail);
  }
  const right = h('div', { class: 'right' });
  if (r.price !== undefined) right.append(h('div', { class: r.price < 0 ? 'price gain' : 'price' }, r.price < 0 ? formatDelta(-r.price) : formatEuro(r.price)));
  if (r.reason) right.append(h('div', { class: 'reason' }, r.reason));
  const el = h('div', { class: `row${selected ? ' on' : ''}${!r.enabled && r.reason ? ' off' : ''}` }, text, right);
  el.dataset.id = r.id;
  el.addEventListener('mousedown', (e) => {
    e.stopPropagation();
    pick();
  });
  return el;
}
