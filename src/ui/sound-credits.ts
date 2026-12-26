// The credit lines of the world's sounds for the credits page. They are read from the list that
// ships with the sounds (public/audio/world/CREDITS-audio.md), so that the two cannot drift apart.
import { h } from './dom';
import { dataUrl } from '../core/base';

/** A list that fills itself the first time it is asked to. Shows nothing when the sounds are not there. */
export function soundCredits(base = dataUrl('/audio/world/')): { el: HTMLElement; load(): void } {
  const list = h('ul', { id: 'credits-sounds' });
  const el = h('div', { id: 'credits-sounds-box' }, h('h3', {}, 'Geräusche (bearbeitet)'), list);
  el.hidden = true;
  let asked = false;
  return {
    el,
    load(): void {
      if (asked) return;
      asked = true;
      fetch(`${base}CREDITS-audio.md`)
        .then((r) => (r.ok ? r.text() : ''))
        .then((text) => {
          const lines = creditLines(text);
          list.replaceChildren(...lines.map((l) => h('li', {}, l)));
          el.hidden = lines.length === 0;
        })
        .catch(() => {});
    },
  };
}

/** The bullet lines of the list, without the markdown around them. */
export function creditLines(markdown: string): string[] {
  return markdown
    .split('\n')
    .filter((l) => l.startsWith('- '))
    .map((l) => l.slice(2).replace(/\( (https?:\/\/\S+) \)/g, '($1)').trim());
}
