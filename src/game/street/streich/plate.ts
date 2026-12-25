// The plate of the Klingelstreich (docs/dev/street.md): the streak large, points and record under it, how long it lives,
// and one line about what goes on. What somebody shouts behind his back stands at the bottom of the picture.
import type { Events } from '../../../core/events';
import { h, show } from '../../../ui/dom';
import { FACE } from '../../../ui/hud-style';

const HEAVY = `font-family: ${FACE}, 'Arial Narrow', sans-serif; font-weight: 800; font-style: italic;`;
const CSS = `
#streich { position: absolute; left: 0; top: 118px; min-width: 250px; box-sizing: border-box; padding: 10px 40px 12px 20px; color: #fff; pointer-events: none; font-family: ${FACE}, 'Arial Narrow', sans-serif;
  background: linear-gradient(90deg, rgba(6,9,13,.88) 50%, rgba(6,9,13,.45)); clip-path: polygon(0 0, 100% 0, calc(100% - 16px) 100%, 0 100%); }
#streich .title { ${HEAVY} font-size: 22px; line-height: 1; }
#streich .fold { ${HEAVY} font-size: 52px; line-height: .9; color: #ffd08a; margin-left: 10px; }
#streich .head { display: flex; align-items: baseline; }
#streich .sum { font-size: 17px; line-height: 1.3; opacity: .9; }
#streich .bar { height: 6px; margin: 6px 0 4px; background: rgba(255,255,255,.22); transform: skewX(-16deg); overflow: hidden; }
#streich .bar i { display: block; height: 100%; background: #ffd08a; transform-origin: 0 0; }
#streich .note { ${HEAVY} font-size: 21px; line-height: 1.15; min-height: 1.15em; }
#streich[data-tone="wait"] .note { color: #ffc14a; }
#streich[data-tone="good"] .note { color: #9fe08a; }
#streich[data-tone="bad"] .note { color: #ff8a72; }
#streich-said { position: absolute; left: 50%; bottom: 140px; transform: translateX(-50%); max-width: 62vw; padding: 7px 26px 9px; text-align: center; color: #fff; font: 600 23px/1.2 ${FACE}, 'Arial Narrow', sans-serif; background: rgba(6,9,13,.74); clip-path: polygon(12px 0, 100% 0, calc(100% - 12px) 100%, 0 100%); pointer-events: none; }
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
