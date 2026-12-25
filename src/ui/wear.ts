// Free-roam game: the state of the vehicle in use, beside the speed: its name, how much of it is
// left, and the nitro bottle when one is fitted. Fed by `street.vehicle`.
import type { Events } from '../core/events';
import { h, show } from './dom';

export function createWear(events: Events): HTMLElement {
  const name = h('span', { class: 'name' });
  const health = h('i');
  const gas = h('i');
  const nitro = h('span', { class: 'bar nitro' }, gas);
  const wear = h('div', { id: 'wear', class: 'panel' }, name, h('span', { class: 'bar' }, health), nitro);
  show(wear, false);
  let last = '';
  events.on('street.vehicle', (v) => {
    const now = v.health === null ? '' : `${v.name}|${Math.round(v.health * 100)}|${v.nitro === null || v.nitro === undefined ? '' : Math.round(v.nitro * 100)}|${v.blowing ? 1 : 0}`;
    if (now === last) return;
    last = now;
    show(wear, v.health !== null);
    if (v.health === null) return;
    const [, left, bottle] = now.split('|') as [string, string, string];
    name.textContent = v.health <= 0 ? `${v.name ?? ''}: Motor hin` : (v.name ?? '');
    health.style.transform = `scaleX(${v.health.toFixed(2)})`;
    wear.dataset.health = left;
    wear.classList.toggle('low', v.health < 0.5);
    wear.classList.toggle('dead', v.health < 0.22);
    show(nitro, bottle !== '');
    gas.style.transform = `scaleX(${(v.nitro ?? 0).toFixed(2)})`;
    wear.classList.toggle('blowing', !!v.blowing);
    wear.dataset.nitro = bottle;
  });
  return wear;
}
