// What the cheats show in the picture: height, speed and keys while flying, and the frame time.
import type { Events } from '../core/events';
import { h, show } from '../ui/dom';
import { Prompts } from '../ui/prompts';
import { symbol } from '../ui/symbols';

const CSS = `
#flight { position: absolute; right: 18px; bottom: 18px; width: 230px; box-sizing: border-box; pointer-events: none; }
#flight .up { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; }
#flight .up b { font-size: 34px; line-height: 1.1; font-variant-numeric: tabular-nums; }
#flight .speed { opacity: .8; font-size: 14px; font-variant-numeric: tabular-nums; }
#flight .help { margin-top: 6px; font-size: 14px; display: grid; grid-template-columns: auto 1fr; gap: 3px 10px; align-items: center; }
#flight .help > :nth-child(odd) { text-align: right; }
#flight .pad-key { margin: 0; }
#frame-time { position: absolute; left: 18px; bottom: 236px; font-size: 13px; font-variant-numeric: tabular-nums; pointer-events: none; }
#hud.arcade #flight { display: none; }
`;

export type CheatHud = ReturnType<typeof createCheatHud>;

export function createCheatHud(root: HTMLElement, events: Events) {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.append(style);
  const prompts = new Prompts(events);
  const hud = root.querySelector<HTMLElement>('#hud') ?? root;

  // ---- while flying
  const height = h('b');
  const speed = h('span', { class: 'speed' });
  const help = h('div', { class: 'help' });
  const flight = h('div', { id: 'flight', class: 'panel' }, h('div', { class: 'up' }, h('span', {}, 'Höhe'), height), speed, help);
  show(flight, false);
  hud.append(flight);
  prompts.follow(() => {
    const l = prompts.settings.labels;
    const rows: [(Node | string)[], string][] =
      prompts.device === 'pad'
        ? [[[symbol('LS', l)], 'fliegen'], [[symbol('R2', l)], 'steigen'], [[symbol('L2', l)], 'sinken'], [[symbol('cross', l)], 'schnell']]
        : [[[h('kbd', {}, 'W A S D')], 'fliegen'], [[h('kbd', {}, 'Leertaste')], 'steigen'], [[h('kbd', {}, 'Q')], 'sinken'], [[h('kbd', {}, 'Shift')], 'schnell']];
    rows.push(prompts.device === 'pad' ? [[symbol('touch', l)], 'halten: landen'] : [[h('kbd', {}, 'R')], 'landen']);
    help.replaceChildren(...rows.flatMap(([keys, text]) => [h('span', {}, ...keys), h('span', {}, text)]));
  });
  const write = (el: HTMLElement, text: string): void => {
    if (el.textContent !== text) el.textContent = text;
  };

  // ---- frame time
  const frames = h('div', { id: 'frame-time', class: 'panel' });
  show(frames, false);
  hud.append(frames);
  let loop = 0;
  const measure = (): void => {
    let last = performance.now();
    let from = last;
    let times: number[] = [];
    const tick = (now: number): void => {
      times.push(now - last);
      last = now;
      if (now - from > 500) {
        const mean = times.reduce((a, b) => a + b, 0) / times.length;
        write(frames, `${mean.toFixed(1)} ms je Bild · ${Math.round(1000 / mean)} Bilder/s · längstes ${Math.max(...times).toFixed(0)} ms`);
        times = [];
        from = now;
      }
      loop = requestAnimationFrame(tick);
    };
    loop = requestAnimationFrame(tick);
  };

  return {
    flying: (on: boolean): void => show(flight, on),
    height(metres: number, kmh: number): void {
      write(height, `${Math.round(metres)} m`);
      write(speed, `${Math.round(kmh)} km/h über Grund`);
    },
    showFrames(on: boolean): boolean {
      cancelAnimationFrame(loop);
      show(frames, on);
      if (on) {
        frames.textContent = 'misst …';
        measure();
      }
      return on;
    },
    framesShown: (): boolean => !frames.hidden,
  };
}
