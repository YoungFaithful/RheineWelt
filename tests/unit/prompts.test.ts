// Which button a hint shows: src/ui/prompts.ts, without a real page.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createEvents, type Events } from '../../src/core/events';
import { Prompts } from '../../src/ui/prompts';

class El {
  dataset: Record<string, string> = {};
  attrs: Record<string, string> = {};
  className = '';
  classList = { toggle: () => {} };
  textContent = '';
  constructor(readonly tag: string) {}
  setAttribute(k: string, v: string): void { this.attrs[k] = v; }
  append(...c: unknown[]): void { this.textContent += c.filter((x) => typeof x === 'string').join(''); }
}

let events: Events;
let prompts: Prompts;
beforeEach(() => {
  vi.stubGlobal('document', { createElement: (t: string) => new El(t), createElementNS: (_: string, t: string) => new El(t), documentElement: new El('html') });
  events = createEvents();
  prompts = new Prompts(events);
});
afterEach(() => vi.unstubAllGlobals());

/** The pad's button, or the key, of the first mark. */
const shown = (text: string, context: Parameters<Prompts['nodes']>[1] = 'foot') => {
  const el = prompts.nodes(text, context).find((n) => typeof n !== 'string') as unknown as El;
  return el.dataset.pad ?? el.textContent;
};

it('shows keys, then the pad, then keys again', () => {
  expect(shown('{interact} – einsteigen')).toBe('E');
  events.emit('input.device', { device: 'pad' });
  expect(shown('{interact} – einsteigen')).toBe('triangle');
  expect(shown('{phone} – lesen')).toBe('L3');
  events.emit('input.device', { device: 'keyboard' });
  expect(shown('{phone} – lesen')).toBe('X');
});

it('shows the button of where the player is, and of the car where a list speaks of it', () => {
  events.emit('input.device', { device: 'pad' });
  expect(shown('{bag} – Menü')).toBe('up');
  events.emit('player.entered_vehicle', { vehicle: 'a' });
  expect(shown('{bag} – Menü')).toBe('circle');
  events.emit('player.left_vehicle', { vehicle: 'a' });
  expect(shown('{bag} – Menü')).toBe('up');
  expect(shown('im Wagen {sprint} halten', 'dialogue')).toBe('cross');
});
