// The panel of a race or a job: rule, tries, bars, crosshair, countdown.
import type { Events } from '../core/events';
import { isOn } from '../core/switches';
import { h, show } from './dom';
import { ACCENT } from './look';
import type { Prompts } from './prompts';

export function createArcade(events: Events, prompts: Prompts): HTMLElement {
  const name = h('div', { class: 'title' });
  const rule = h('div', { class: 'rule' });
  const tries = h('div', { class: 'tries' });
  const head = h('div', { id: 'arcade-head', class: 'panel' }, name, rule, tries);
  const bars = h('div', { id: 'arcade-bars', class: 'panel' });
  const cover = h('div', { class: 'cover' });
  const cross = h('div', { class: 'cross' });
  const count = h('div', { class: 'count' });
  const note = h('div', { id: 'arcade-note', class: 'panel' });
  const keys = h('div', { id: 'arcade-keys', class: 'panel' });
  const el = h('div', { id: 'arcade', class: isOn('street') ? 'race' : '' }, cover, cross, h('div', { id: 'arcade-info' }, head, bars, note), count, keys);
  show(el, false);

  // ---- countdown: every number comes down hard; in a race "Los!" flies off after the last one
  let counting: number | string | null = null;
  let world = false;
  let started = false; // it was a start that was counted, not hops
  const countdown = (n: number | string | null, start = true): void => {
    if (n === counting) return;
    const go = n === null && counting !== null && world && started;
    started = start;
    counting = n;
    el.classList.toggle('counting', n !== null && start);
    for (const a of count.getAnimations()) a.cancel();
    count.textContent = n === null ? (go ? 'Los!' : '') : String(n);
    show(count, n !== null || go);
    if (n !== null) count.animate([{ transform: 'scale(1.9)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 180, easing: 'cubic-bezier(.2,.9,.3,1)' });
    else if (go) count.animate([{ transform: 'scale(1.3)', opacity: 1 }, { transform: 'none', opacity: 1, offset: 0.2 }, { transform: 'none', opacity: 1, offset: 0.7 }, { transform: 'translateX(120px)', opacity: 0 }], { duration: 900 }).onfinish = () => show(count, false);
  };

  events.on('arcade.start', (a) => {
    world = a.world === true;
    countdown(null, false);
    show(count, false);
    name.textContent = a.name;
    rule.textContent = a.rule;
    keys.replaceChildren(...a.keys.map(() => h('span')));
    a.keys.forEach((k, i) => prompts.write(keys.children[i] as HTMLElement, k, world ? (isOn('street') ? 'car' : 'foot') : 'arcade'));
    for (const p of [head, bars, keys, cross]) show(p, true);
    show(count, false);
    show(note, false);
    show(el, true);
  });

  events.on('arcade.state', (s) => {
    if (s.countdown === null && s.big !== undefined) countdown(s.big, false);
    else countdown(s.countdown);
    const dark = s.cover.toFixed(3);
    if (cover.style.opacity !== dark) cover.style.opacity = dark;
    show(cross, s.crosshair && s.countdown === null);
    if (tries.children.length !== s.total) tries.replaceChildren(...Array.from({ length: s.total }, () => h('i')));
    [...tries.children].forEach((t, i) => t.classList.toggle('used', i >= s.left));
    // rebuilt when the bars change, not only their number: old labels must not stay beside new values
    const labels = s.bars.map((b) => `${b.id}|${b.label}|${b.signed ? 1 : 0}`).join('\n');
    if (bars.dataset.labels !== labels) {
      bars.dataset.labels = labels;
      bars.replaceChildren(...s.bars.map((b) => h('div', { class: `bar-row${b.signed ? ' signed' : ''}` }, h('span', {}, b.label), h('div', { class: 'track' }, h('div')), h('em'))));
      s.bars.forEach((b, i) => ((bars.children[i] as HTMLElement).dataset.bar = b.id));
    }
    s.bars.forEach((b, i) => {
      const row = bars.children[i] as HTMLElement;
      const fill = row.querySelector<HTMLElement>('.track div')!;
      row.classList.toggle('alarm', !!b.alarm);
      const share = Math.min(1, Math.abs(b.value)) * (b.signed ? 0.5 : 1);
      // moved and stretched, never laid out anew
      const at = `translateX(${b.signed ? (b.value < 0 ? 50 - share * 100 : 50).toFixed(1) : 0}%) scaleX(${share.toFixed(3)})`;
      if (fill.dataset.at !== at) fill.style.transform = fill.dataset.at = at;
      row.classList.toggle('bare', b.id === 'time' && b.value === 0); // a clock that only runs has nothing to fill
      const arrow = b.signed && Math.abs(b.value) >= 0.1 ? (b.value < 0 ? '← ' : '→ ') : '';
      const words = `${arrow}${b.text ?? ''}`;
      const em = row.querySelector('em')!;
      if (em.textContent === words) return;
      const place = b.id === 'place' ? /^(\d+)( \/ \d+)$/.exec(words) : null;
      if (!place) return void (em.textContent = words);
      const before = em.querySelector('b')?.textContent;
      em.replaceChildren(h('b', {}, place[1]!), h('small', {}, place[2]!));
      if (before && before !== place[1]) em.animate([{ transform: 'scale(1.45)', color: ACCENT }, { transform: 'none', color: ACCENT, offset: 0.4 }, { transform: 'none' }], { duration: 700, easing: 'ease-out' });
    });
    prompts.write(note, s.note, world ? 'foot' : 'arcade');
    show(note, s.note !== '');
  });

  events.on('arcade.close', () => show(el, false));
  return el;
}
