// What lies over the picture while playing: hint, dialogue box, messages, and the parts made elsewhere.
import type { DialogueOption, Events } from '../core/events';
import { createArcade } from './arcade';
import { createDial } from './dial';
import { h, show } from './dom';
import { createMenu } from './menu';
import { createWallet } from './wallet';
import { createWear } from './wear';
import type { Prompts } from './prompts';
import { createPursuitPanel } from './pursuit';

export function createHud(events: Events, prompts: Prompts): HTMLElement {
  // ---- hint, dialogue, messages
  const hint = h('div', { id: 'hint', class: 'panel' });
  const speaker = h('div', { class: 'speaker' });
  const text = h('div', { class: 'text' });
  const keys = h('div', { class: 'keys' });
  const dialogue = h('div', { id: 'dialogue', class: 'panel' }, speaker, text, keys);
  const toasts = h('div', { id: 'toasts' });
  for (const el of [hint, dialogue]) show(el, false);

  events.on('hint.show', (e) => {
    prompts.write(hint, e.text ?? '', 'foot');
    show(hint, e.text !== null);
  });
  events.on('dialogue.show', (d) => {
    speaker.textContent = d.speaker;
    prompts.write(text, d.text, 'foot');
    options = d.options;
    drawOptions();
    show(dialogue, true);
  });
  let options: DialogueOption[] = [];
  const drawOptions = (): void => {
    const lines = options.length
      ? options.map((o) => (o.id === 'accept' ? prompts.line('E', 'interact', 'dialogue', o.label) : prompts.line('Q', 'decline', 'dialogue', o.label)))
      : [prompts.line('E', 'interact', 'dialogue', 'weiter')];
    keys.replaceChildren(...lines.map((l) => h('span', {}, ...l)));
  };
  prompts.follow(drawOptions);
  events.on('dialogue.hide', () => show(dialogue, false));
  let driving = false;
  events.on('toast', (t) => {
    if (t.onFoot && driving) return;
    const el = h('div', { class: t.onFoot ? 'panel toast on-foot' : 'panel toast' });
    prompts.write(el, t.text, t.context ?? 'foot');
    el.style.setProperty('--stay', `${t.seconds ?? 4}s`); // slides out just before it goes
    toasts.append(el);
    setTimeout(() => el.remove(), (t.seconds ?? 4) * 1000);
  });

  const hud = h('div', { id: 'hud' }, createArcade(events, prompts), createWallet(events), toasts, hint, dialogue, createMenu(events, prompts), createWear(events), createDial(events), createPursuitPanel(events));
  events.on('arcade.start', (a) => {
    hud.classList.add('arcade');
    hud.classList.toggle('in-world', a.world === true);
  });
  events.on('arcade.gauge', ({ gauge }) => hud.classList.toggle('with-dial', gauge !== null));
  events.on('arcade.close', () => hud.classList.remove('arcade', 'in-world'));
  events.on('hud.quiet', ({ on }) => hud.classList.toggle('quiet', on));
  events.on('vehicle.gauge', ({ gauge }) => {
    hud.classList.toggle('from-seat', !!gauge?.dash); // the dashboard in the picture has the middle
    if (!driving && gauge) toasts.querySelectorAll('.on-foot').forEach((el) => el.remove());
    driving = gauge !== null;
  });
  return hud;
}
