// Beside the radar while the police are out: what they want to see, how long it takes, and the
// note with what they are looking for. Fed by `pursuit.view`.
import type { Events } from '../core/events';
import { h, show } from './dom';

export function createPursuitPanel(events: Events): HTMLElement {
  const title = h('div', { class: 'title' });
  const bar = h('i');
  const track = h('div', { class: 'bar' }, bar);
  const signs = h('div', { class: 'signs' });
  const note = h('div', { class: 'note' });
  const el = h('div', { id: 'pursuit-panel', class: 'panel' }, title, track, signs, note);
  show(el, false);
  let last = '';
  events.on('pursuit.view', ({ view }) => {
    const visible = !!view && (!!view.title || view.note.length > 0);
    show(el, visible);
    if (!view || !visible) return;
    show(track, view.progress !== null);
    const share = `scaleX(${(view.progress ?? 0).toFixed(2)})`;
    if (bar.style.transform !== share) bar.style.transform = share;
    const now = JSON.stringify([view.title, view.signs, view.note]);
    if (now === last) return;
    last = now;
    title.textContent = view.title;
    show(title, !!view.title);
    signs.replaceChildren(...view.signs.map((s) => h('div', { class: s.ok ? 'ok' : 'bad' }, `${s.ok ? '✓' : '✗'} ${s.text}`)));
    note.replaceChildren(...(view.note.length ? [h('b', {}, 'Gesucht: '), view.note.join(' · ')] : []));
    show(note, view.note.length > 0);
  });
  return el;
}
