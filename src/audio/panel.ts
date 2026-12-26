// What the radio shows: the display of the car stereo while driving, and a section in the pause menu.
import type { InputDevice } from '../core/controller';
import { ACCENT, FONT } from '../ui/look';
import type { TrackEntry } from './library';
import type { RadioSettings } from './settings';

const CSS = `
#radio { position: absolute; right: 22px; bottom: 208px; width: 330px; box-sizing: border-box; padding: 9px 11px 8px; border-radius: 7px; background: linear-gradient(#33363b, #191b1e 40%, #101113); box-shadow: 0 0 0 1px #000, inset 0 1px 0 #63676e, 0 6px 18px rgba(0,0,0,.45); opacity: 0; transition: opacity .35s; }
#radio.on { opacity: 1; }
#radio .lcd { background: #0a1a2b; border-radius: 3px; padding: 6px 10px 7px; box-shadow: inset 0 0 9px #000; color: #6fd0ff; font: 700 15px/1.35 ui-monospace, Menlo, Consolas, monospace; letter-spacing: .06em; text-shadow: 0 0 7px rgba(80,180,255,.75); text-transform: uppercase; white-space: nowrap; overflow: hidden; }
#radio .station { font-size: 12px; opacity: .85; overflow: hidden; text-overflow: ellipsis; }
#radio .track { display: inline-block; padding-right: 40px; }
#radio .track.long { animation: radio-scroll 9s linear 1.2s infinite; }
@keyframes radio-scroll { to { transform: translateX(var(--shift)); } }
#radio .bars { display: flex; gap: 3px; margin-top: 4px; align-items: center; font-size: 10px; }
#radio .bars i { width: 14px; height: 5px; background: #6fd0ff; opacity: .16; }
#radio .bars i.lit { opacity: 1; box-shadow: 0 0 6px rgba(80,180,255,.8); }
#radio .foot { display: flex; justify-content: space-between; color: #aeb4bd; font: 600 11px/1 ${FONT}; letter-spacing: .05em; margin-top: 7px; }
#radio-menu label { display: inline-flex; align-items: center; gap: 7px; margin: 4px 10px; font-size: 15px; pointer-events: auto; }
#radio-menu input { accent-color: ${ACCENT}; pointer-events: auto; }
#radio-menu details { font-size: 13px; opacity: .85; pointer-events: auto; }
#radio-menu summary { cursor: pointer; }
#radio-menu a { color: inherit; }
`;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (className) e.className = className;
  e.append(...children);
  return e;
}

/** Below the display: what the keys, or the arrows of the controller's d-pad, do. */
const FOOT: Record<InputDevice, string[]> = {
  keyboard: ['B  BAND', 'N  TITEL', '+ −  LAUT', 'T  AUS'],
  pad: ['◀ ▶  TITEL', '▲ ▼  LAUT', '▶ HALTEN  BAND', '◀ HALTEN  AUS'],
};
const HELP: Record<InputDevice, string> = {
  keyboard: 'Im Auto: B nächstes Band, N nächster Titel, + und − Lautstärke, T an und aus',
  pad: 'Im Auto mit dem Steuerkreuz: links und rechts Titel, oben und unten Lautstärke, rechts halten nächstes Band, links halten an und aus',
};

export function createDisplay(root: HTMLElement): { show(station: string, track: string, volume: number): void; hide(): void; device(d: InputDevice): void } {
  const style = el('style');
  style.textContent = CSS;
  document.head.append(style);
  const station = el('div', 'station');
  const track = el('div', 'track');
  const lights = Array.from({ length: 10 }, () => el('i'));
  const foot = el('div', 'foot');
  const device = (d: InputDevice): void => foot.replaceChildren(...FOOT[d].map((t) => el('span', '', t)));
  device('keyboard');
  const box = el(
    'div',
    '',
    el('div', 'lcd', station, track, el('div', 'bars', 'VOL', ...lights)),
    foot,
  );
  box.id = 'radio';
  root.append(box);
  let timer = 0;
  const hide = (): void => {
    clearTimeout(timer);
    box.classList.remove('on');
  };
  return {
    show(s, t, volume) {
      station.textContent = s;
      if (track.textContent !== t) {
        track.textContent = t;
        track.classList.remove('long');
        const over = track.scrollWidth - 40 - (track.parentElement as HTMLElement).clientWidth + 20;
        track.style.setProperty('--shift', `${-over}px`);
        track.classList.toggle('long', over > 0);
      }
      lights.forEach((l, i) => l.classList.toggle('lit', i < Math.round(volume * 10)));
      box.classList.add('on');
      clearTimeout(timer);
      timer = window.setTimeout(hide, 6000);
    },
    hide,
    device,
  };
}

export interface PanelActions {
  canRemember: boolean;
  onSwitch(on: boolean): void;
  onVolume(v: number): void;
  onCarSound(on: boolean): void;
  onFolder(): void;
  onFiles(): void;
  onReopen(): void;
}

export function createPausePanel(
  root: HTMLElement,
  act: PanelActions,
): {
  show(s: RadioSettings): void;
  credits(tracks: TrackEntry[]): void;
  own(name: string, count: number, needsClick: boolean): void;
  ownError(): void;
  device(d: InputDevice): void;
} {
  const check = (text: string, id: string, on: (v: boolean) => void): { input: HTMLInputElement; label: HTMLElement } => {
    const input = el('input');
    input.type = 'checkbox';
    input.id = id;
    input.addEventListener('change', () => on(input.checked));
    return { input, label: el('label', '', input, text) };
  };
  const button = (text: string, id: string, on: () => void): HTMLButtonElement => {
    const b = el('button', 'second small', text);
    b.id = id;
    b.addEventListener('click', on);
    return b;
  };
  const power = check('Radio an', 'radio-on', act.onSwitch);
  const sound = check('Klang wie im Auto', 'radio-carsound', act.onCarSound);
  const volume = el('input');
  volume.type = 'range';
  volume.id = 'radio-volume';
  volume.min = '0';
  volume.max = '1';
  volume.step = '0.05';
  volume.addEventListener('input', () => act.onVolume(Number(volume.value)));

  const reopen = button('Kassette wieder einlegen', 'radio-reopen', act.onReopen);
  reopen.hidden = true;
  const note = el('p', 'note', 'Eigene Kassette: Wähle einen Ordner mit Musik auf deinem Computer. Die Dateien bleiben bei dir, nichts wird hochgeladen.');
  note.id = 'radio-note';
  const list = el('ul');
  const credits = el('details', '', el('summary', '', 'Musik auf den Kassetten: Künstler und Lizenzen'),
    el('p', '', 'Alle Titel sind bearbeitet: Stille am Anfang und Ende gekürzt, auf gleiche Lautstärke gebracht, neu als MP3 komprimiert.'), list);
  credits.hidden = true;
  const help = el('p', 'note', HELP.keyboard);
  const box = el(
    'div',
    '',
    el('h3', '', 'Autoradio'),
    el('div', '', power.label, sound.label),
    el('div', '', el('label', '', 'Lautstärke', volume)), // a row of its own: left and right move the slider
    help,
    el('div', '', reopen, button('Ordner wählen …', 'radio-folder', act.onFolder), button('Dateien wählen …', 'radio-files', act.onFiles)),
    note,
    credits,
  );
  box.id = 'radio-menu';
  // in the pause menu, above the list of keys; without a pause menu there is simply no section
  const card = root.querySelector('#pause .card');
  card?.insertBefore(box, card.querySelector('.device-table')?.previousElementSibling ?? null);

  return {
    device: (d) => void (help.textContent = HELP[d]),
    show(s) {
      power.input.checked = s.on;
      sound.input.checked = s.carSound;
      volume.value = String(s.volume);
    },
    credits(tracks) {
      credits.hidden = tracks.length === 0;
      list.replaceChildren(
        ...tracks.map((t) => {
          const link = (text: string, href = ''): HTMLElement => {
            const a = el('a', '', text);
            a.href = href;
            a.target = '_blank';
            a.rel = 'noopener noreferrer';
            return a;
          };
          return el('li', '', link(`${t.artist} – ${t.title}`, t.source), ' (', link(t.licence ?? '', t.licenceUrl), ')', ...(t.uses ? [` – enthält ${t.uses}`] : []));
        }),
      );
    },
    own(name, count, needsClick) {
      reopen.hidden = !needsClick;
      if (needsClick) note.textContent = `Eigene Kassette „${name}“: Der Browser fragt nach jedem Neustart einmal nach. Klick auf „Kassette wieder einlegen“.`;
      else if (count === 0) note.textContent = `In „${name}“ ist keine Musik, die dieser Browser abspielen kann.`;
      else note.textContent = `Eigene Kassette „${name}“: ${count} Titel.${act.canRemember ? '' : ' Dieser Browser merkt sich die Auswahl nicht: beim nächsten Besuch bitte neu wählen.'}`;
    },
    ownError() {
      note.textContent = 'Der Ordner ließ sich nicht öffnen. Bitte noch einmal wählen.';
    },
  };
}
