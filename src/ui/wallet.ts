// Always at the top right: the money (it counts to its new value when it changes), below it the
// five lamps of the chase (Blaulicht, docs/design/side-systems.md: they fill with its stage and
// blink while the police have lost sight of the player), a note per change of the money, and the
// effect that is running (coffee). The lamps are our own sign: a small beacon on its foot.
import type { Events } from '../core/events';
import { formatDelta, formatEuro } from '../core/money';
import { isOn } from '../core/switches';
import { h, show } from './dom';

const NOTE_MS = 5000;
const COUNT_MS = 700;
export const PURSUIT_STAGES = 5;

const BEACON = '<svg viewBox="0 0 20 20" aria-hidden="true"><path class="dome" d="M5.2 13.2V9.4a4.8 4.8 0 0 1 9.6 0v3.8z"/><rect class="foot" x="3.4" y="13.6" width="13.2" height="3.2" rx="1"/><path class="rays" d="M10 1v2.2M3 4.4l1.7 1.5M17 4.4l-1.7 1.5"/></svg>';

/** In the free-roam game the stages of the chase are stars, there only while somebody is after the player (hud-style.ts). */
const STAR = '<svg viewBox="0 0 20 20" aria-hidden="true"><path class="dome star" d="M10 1.6l2.5 5.4 5.9.7-4.4 4 1.2 5.8L10 14.6 4.8 17.5 6 11.7l-4.4-4 5.9-.7z"/></svg>';

export function createWallet(events: Events): HTMLElement {
  const balance = h('div', { id: 'wallet', class: 'panel' });
  const lamps = h('div', { id: 'pursuit', class: 'panel' });
  lamps.setAttribute('role', 'img');
  const notes = h('div', { id: 'money-notes' });
  const effect = h('div', { id: 'effect', class: 'panel' });
  for (let i = 0; i < PURSUIT_STAGES; i++) {
    const lamp = h('span', { class: 'lamp' });
    lamp.innerHTML = isOn('street') ? STAR : BEACON;
    lamps.append(lamp);
  }
  show(balance, false); // until the game says what there is
  show(effect, false);
  if (isOn('street')) lamps.classList.add('stars');
  // ---- money: counts from what is shown to the new balance
  let shown: number | null = null;
  let from = 0;
  let to = 0;
  let since = 0;
  let frame = 0;
  const write = (cents: number): void => {
    shown = cents;
    balance.textContent = formatEuro(cents);
  };
  const count = (now: number): void => {
    const t = Math.min(1, (now - since) / COUNT_MS);
    write(Math.round(from + (to - from) * (1 - (1 - t) ** 3)));
    frame = t < 1 ? requestAnimationFrame(count) : 0;
    if (!frame) balance.classList.remove('gain', 'loss');
  };
  events.on('money.changed', (m) => {
    show(balance, true);
    cancelAnimationFrame(frame);
    frame = 0;
    balance.classList.remove('gain', 'loss');
    if (shown === null || !m.delta) write(m.balance);
    else {
      from = shown;
      to = m.balance;
      since = performance.now();
      balance.classList.add(m.delta > 0 ? 'gain' : 'loss');
      frame = requestAnimationFrame(count);
    }
    balance.dataset.balance = String(m.balance); // where the counting ends
    if (!m.delta) return;
    const note = h('div', { class: `panel note ${m.delta > 0 ? 'gain' : 'loss'}` }, h('b', {}, formatDelta(m.delta)), ` ${m.label}`);
    notes.append(note);
    while (notes.children.length > 4) notes.firstChild!.remove();
    setTimeout(() => note.remove(), NOTE_MS);
  });

  // ---- the chase: empty lamps until somebody is after the player
  const pursuit = (stage: number, searching: boolean): void => {
    const n = Math.max(0, Math.min(PURSUIT_STAGES, Math.round(stage)));
    [...lamps.children].forEach((lamp, i) => lamp.classList.toggle('on', i < n));
    lamps.classList.toggle('searching', searching && n > 0);
    lamps.dataset.stage = String(n);
    lamps.setAttribute('aria-label', n ? `${isOn('street') ? 'Sterne' : 'Blaulicht'}, Stufe ${n} von ${PURSUIT_STAGES}${searching ? ', sie suchen dich' : ''}` : 'Niemand ist hinter dir her');
  };
  pursuit(0, false);
  events.on('pursuit.changed', (p) => pursuit(p.stage, p.searching));
  events.on('game.start', () => pursuit(0, false));

  events.on('effect.changed', (e) => {
    if (e.name !== null) effect.textContent = `Schwung: ${e.name}, noch ${e.seconds} s`;
    show(effect, e.name !== null);
  });
  return h('div', { id: 'purse' }, balance, lamps, effect, notes);
}
