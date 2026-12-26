// The plate of the Klingelstreich (docs/dev/street.md): the streak large, points and record under it, how long it lives,
// and one line about what goes on. What somebody shouts behind his back stands at the bottom of the picture.
import type { Events } from '../../../core/events';
import { h, show } from '../../../ui/dom';
import { FONT, GAIN, HEADING, LABEL, LAND, LOSS, NUMBER, PLATE, WARN, land, leaning } from '../../../ui/look';

const CSS = `
#streich { position: absolute; left: 0; top: 118px; min-width: 250px; box-sizing: border-box; padding: 10px 40px 12px 20px; pointer-events: none; font: 500 18px/1.3 ${FONT};
  ${PLATE} clip-path: polygon(0 0, 100% 0, calc(100% - 16px) 100%, 0 100%); }
#streich .title { ${HEADING} font-size: 24px; }
#streich .fold { ${NUMBER} font-size: 52px; color: ${LAND}; margin-left: 10px; }
#streich .head { display: flex; align-items: baseline; }
#streich .sum { font-size: 17px; line-height: 1.3; opacity: .9; }
#streich .bar { height: 6px; margin: 6px 0 4px; background: ${land(0.28)}; transform: skewX(-16deg); overflow: hidden; }
#streich .bar i { display: block; height: 100%; background: ${LAND}; transform-origin: 0 0; }
#streich .note { ${LABEL} font-size: 21px; min-height: 1.15em; }
#streich[data-tone="wait"] .note { color: ${WARN}; }
#streich[data-tone="good"] .note { color: ${GAIN}; }
#streich[data-tone="bad"] .note { color: ${LOSS}; }
#streich-said { position: absolute; left: 50%; bottom: 140px; transform: translateX(-50%); max-width: 62vw; padding: 7px 26px 9px; text-align: center; font: 600 23px/1.2 ${FONT}; ${PLATE} ${leaning(12)} pointer-events: none; }
#hud.arcade ~ #streich, #hud.arcade ~ #streich-said { display: none; }
`;

export function createStreichPlate(events: Events, root: HTMLElement): void {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.append(style);
  const fold = h('span', { class: 'fold' });
  const sum = h('div', { class: 'sum' });
  const fill = h('i');
  const bar = h('div', { class: 'bar' }, fill);
  const note = h('div', { class: 'note' });
  const plate = h('div', { id: 'streich' }, h('div', { class: 'head' }, h('span', { class: 'title' }, 'Klingelstreich'), fold), sum, bar, note);
  const said = h('div', { id: 'streich-said' });
  show(plate, false);
  show(said, false);
  root.append(plate, said);
  let streak = 0;
  events.on('streich.view', ({ view }) => {
    show(plate, view !== null);
    show(said, !!view?.said);
    if (!view) return void (streak = 0);
    fold.textContent = view.streak ? `×${view.streak}` : '';
    sum.textContent = `${view.points} Punkte${view.best ? ` · Rekord ×${view.best}` : ''}`;
    show(bar, view.streak > 0);
    fill.style.transform = `scaleX(${view.left})`;
    note.textContent = view.note;
    plate.dataset.tone = view.tone;
    said.textContent = view.said ? `„${view.said}“` : '';
    if (view.streak > streak && !matchMedia('(prefers-reduced-motion: reduce)').matches) fold.animate([{ transform: 'scale(1.8)' }, { transform: 'none' }], { duration: 220, easing: 'cubic-bezier(.2,.9,.3,1)' });
    streak = view.streak;
  });
}
