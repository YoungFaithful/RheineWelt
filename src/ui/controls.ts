// The controls page (both layouts, controller options) and the remap screen for pads whose
// layout the browser does not know. Both are opened from the pause menu.
import { REMAP_STEPS, type ControllerSettings, type PadMapping, type PadSymbol, type RawBinding } from '../core/controller';
import type { Events } from '../core/events';
import { readSettings, writeController, writeSettings } from '../core/settings';
import { h, show } from './dom';
import type { Prompts } from './prompts';
import { symbol } from './symbols';

export type KeyRow = [string, string];

/** What each control does, for the page and the short table in the pause menu. */
const PAD_FOOT: [PadSymbol[], string][] = [
  [['LS'], 'gehen, ganz gedrückt laufen'],
  [['RS'], 'umsehen'],
  [['cross'], 'rennen (halten)'],
  [['square'], 'springen'],
  [['triangle'], 'sprechen, aufheben, einsteigen'],
  [['circle'], 'zurück, im Gespräch: später'],
  [['R3'], 'nach hinten sehen (halten)'],
  [['up'], 'Tasche'],
];
const PAD_CAR: [PadSymbol[], string][] = [
  [['LS'], 'lenken'],
  [['R2'], 'Gas'],
  [['L2'], 'Bremse, rückwärts'],
  [['cross'], 'Nitro (halten)'],
  [['square', 'R1'], 'Handbremse'],
  [['cross'], 'Zweirad, Boot, Kipper: Sprint, hüpfen (tippen), Vorderrad oder Mulde hoch'],
  [['R2', 'L2'], 'Hubschrauber: steigen, sinken'],
  [['cross', 'square'], 'Flugzeug: Nase hoch, runter; oder linker Stick zurück, vor'],
  [['triangle'], 'aussteigen'],
  [['RS'], 'umsehen'],
  [['R3'], 'nach hinten sehen (halten)'],
  [['L1'], 'Hupe'],
  [['circle'], 'Tasche; im Rennen: Menü'],
  [['left', 'right'], 'Autoradio: Titel zurück / weiter'],
  [['up', 'down'], 'Autoradio: lauter / leiser'],
  [['right'], 'halten: nächste Kassette'],
  [['left'], 'halten: Radio an / aus'],
];
const PAD_ALWAYS: [PadSymbol[], string][] = [
  [['options'], 'Pause'],
  [['touch', 'share'], 'Karte'],
  [['L3'], 'antippen: Handy'],
  [['L3'], 'halten: Ansicht wechseln'],
  [['touch', 'share'], 'halten: zurück auf die nächste Straße'],
  [['cross', 'circle'], 'im Menü: öffnen / zurück'],
  [['L1', 'R1'], 'im Menü: Seite oder Reiter wechseln'],
];

export function keyTable(keys: KeyRow[]): HTMLElement {
  return h('table', {}, ...keys.map(([key, text]) => h('tr', {}, h('td', {}, h('kbd', {}, key)), h('td', {}, text))));
}

function padTable(rows: [PadSymbol[], string][], labels: ControllerSettings['labels']): HTMLElement {
  return h('table', { class: 'pad-table' }, ...rows.map(([s, text]) => h('tr', {}, h('td', {}, ...s.map((x) => symbol(x, labels))), h('td', {}, text))));
}

/** The table for the device in use; `short` for the start screen. */
export function deviceTable(prompts: Prompts, keys: KeyRow[], short = false): HTMLElement {
  const box = h('div', { class: 'device-table' });
  prompts.follow(() => {
    const l = prompts.settings.labels;
    if (prompts.device === 'keyboard') box.replaceChildren(keyTable(keys));
    else if (short) box.replaceChildren(padTable([...PAD_FOOT.slice(0, 3), PAD_FOOT[4]!, PAD_ALWAYS[0]!, PAD_ALWAYS[1]!], l));
    else box.replaceChildren(h('h4', {}, 'Zu Fuß'), padTable(PAD_FOOT, l), h('h4', {}, 'Im Auto'), padTable(PAD_CAR, l), h('h4', {}, 'Immer'), padTable(PAD_ALWAYS, l));
  });
  return box;
}

interface Option<T> {
  name: string;
  value: T;
}

export interface ControlsPage {
  el: HTMLElement;
  open(): void;
  /** Circle / Escape. Returns true when it did something (closed the page). */
  back(): boolean;
}

export function controlsPage(events: Events, prompts: Prompts, keys: KeyRow[], remap: () => void, closed: () => void): ControlsPage {
  const change = (patch: Partial<ControllerSettings>): void => {
    const settings = { ...prompts.settings, ...patch };
    writeController(settings);
    events.emit('controller.changed', { settings });
  };
  /** One row of buttons, the chosen one marked. */
  function row<K extends 'sensitivity' | 'invertY' | 'rumble' | 'labels'>(key: K, title: string, options: Option<ControllerSettings[K]>[]): HTMLElement {
    const buttons = options.map((o, i) => {
      const b = h('button', { id: `pad-${key}-${i}`, class: 'second small' }, o.name);
      b.addEventListener('click', () => change({ [key]: o.value }));
      return b;
    });
    prompts.follow(() => buttons.forEach((b, i) => b.classList.toggle('on', options[i]!.value === prompts.settings[key])));
    return h('div', { class: 'option' }, h('span', {}, title), h('div', {}, ...buttons));
  }

  // read by Player whenever somebody gets into the helicopter
  const flight = [false, true].map((hard) => h('button', { id: `flight-${hard ? 'hard' : 'easy'}`, class: 'second small' }, hard ? 'Schwer' : 'Leicht'));
  const markFlight = (): void => flight.forEach((b, i) => b.classList.toggle('on', (readSettings().hardFlight === true) === (i === 1)));
  flight.forEach((b, i) =>
    b.addEventListener('click', () => {
      writeSettings({ hardFlight: i === 1 });
      markFlight();
    }),
  );
  markFlight();

  const close = h('button', { id: 'controls-close', class: 'second' }, 'Zurück');
  const remapButton = h('button', { id: 'pad-remap', class: 'second small' }, 'Tasten neu zuordnen');
  remapButton.addEventListener('click', remap);
  const pad = h('div', {});
  const state = h('p', { id: 'pad-state', class: 'note' }, 'Kein Controller erkannt. Anschließen und eine Taste drücken.');
  events.on('input.pad', (p) => {
    state.textContent = !p.connected
      ? 'Kein Controller erkannt. Anschließen und eine Taste drücken.'
      : p.usable
        ? 'Controller erkannt.'
        : 'Dieser Controller wird nicht erkannt: Der Browser kennt seine Tasten nicht. Ordne sie mit „Tasten neu zuordnen“ zu.';
  });
  prompts.follow(() => {
    const l = prompts.settings.labels;
    pad.replaceChildren(h('h4', {}, 'Zu Fuß'), padTable(PAD_FOOT, l), h('h4', {}, 'Im Auto'), padTable(PAD_CAR, l), h('h4', {}, 'Immer'), padTable(PAD_ALWAYS, l));
  });
  const foot = h('div', { class: 'pm-keys' });
  prompts.follow(() => {
    const pad = prompts.device === 'pad';
    const item = (key: string, sign: PadSymbol, text: string): HTMLElement => h('span', {}, pad ? symbol(sign, prompts.settings.labels) : h('kbd', {}, key), text);
    foot.replaceChildren(item('Mausrad', 'RS', 'blättern'), item('Esc', 'circle', 'zurück'));
  });
  const el = h(
    'div',
    { id: 'controls', class: 'screen' },
    h(
      'div',
      { class: 'card' },
      h('h2', {}, 'Steuerung'),
      close,
      h('div', { class: 'columns' }, h('div', {}, 
        h('h3', {}, 'Tastatur und Maus'),
        keyTable(keys),
        h('h3', {}, 'Controller einstellen'),
        state,
      row('sensitivity', 'Umsehen', [{ name: 'Langsam', value: 0.6 }, { name: 'Normal', value: 1 }, { name: 'Schnell', value: 1.5 }]),
      row('invertY', 'Hoch und runter', [{ name: 'Normal', value: false }, { name: 'Umgekehrt', value: true }]),
      row('rumble', 'Vibration', [{ name: 'An', value: true }, { name: 'Aus', value: false }]),
      row('labels', 'Tastennamen', [{ name: 'Formen', value: 'playstation' }, { name: 'A B X Y', value: 'letters' }]),
        remapButton,
        h('div', { class: 'option' }, h('span', {}, 'Hubschrauber'), h('div', {}, ...flight)),
      ), h('div', {}, h('h3', {}, 'Controller'), pad)),
    ),
    h('div', { class: 'pm-foot' }, foot),
  );
  show(el, false);
  const back = (): boolean => {
    if (el.hidden) return false;
    show(el, false);
    closed();
    return true;
  };
  close.addEventListener('click', back);
  return {
    el,
    open() {
      show(el, true);
      close.focus();
    },
    back,
  };
}

export interface RemapScreen {
  el: HTMLElement;
  open(id: string | null): void;
  cancel(): boolean;
}

/** Seconds after which a control the pad does not have is skipped. */
const SKIP_AFTER = 12;

export function remapScreen(events: Events, prompts: Prompts, closed: () => void): RemapScreen {
  const count = h('p', { class: 'note' });
  const ask = h('p', { class: 'ask' });
  const skip = h('button', { id: 'remap-skip', class: 'second small' }, 'Überspringen');
  const cancelButton = h('button', { id: 'remap-cancel', class: 'second small' }, 'Abbrechen');
  const reset = h('button', { id: 'remap-reset', class: 'second small' }, 'Standard wiederherstellen');
  const el = h('div', { id: 'remap', class: 'screen' }, h('div', { class: 'card' }, h('h2', {}, 'Controller zuordnen'), count, ask, h('p', { class: 'note' }, `Hat dein Controller diese Taste nicht, warte ${SKIP_AFTER} Sekunden oder klicke auf „Überspringen“.`), skip, cancelButton, reset));
  show(el, false);

  let id = '';
  let step = 0;
  let mapping: PadMapping = {};
  let timer = 0;
  const taken = (): RawBinding[] => Object.values(mapping);

  const store = (next: PadMapping | null): void => {
    const mappings = { ...prompts.settings.mappings };
    if (next) mappings[id] = next;
    else delete mappings[id];
    const settings = { ...prompts.settings, mappings };
    writeController(settings);
    events.emit('controller.changed', { settings });
  };
  const close = (): void => {
    clearTimeout(timer);
    show(el, false);
    events.emit('controller.capture', { active: false, taken: [] });
    closed();
  };
  const next = (): void => {
    clearTimeout(timer);
    const s = REMAP_STEPS[step];
    if (!s) {
      if (taken().length) store(mapping);
      close();
      return;
    }
    count.textContent = id ? `${step + 1} von ${REMAP_STEPS.length}` : 'Kein Controller verbunden. Schließe ihn an und drücke eine Taste.';
    ask.replaceChildren(h('span', {}, s.target.length === 2 && /[XY]$/.test(s.target) ? '' : 'Drück die Taste für: '), h('b', {}, s.text), ' ', symbol(s.symbol, prompts.settings.labels));
    events.emit('controller.capture', { active: true, taken: taken() });
    if (id) timer = window.setTimeout(advance, SKIP_AFTER * 1000);
  };
  const advance = (): void => {
    step++;
    next();
  };
  skip.addEventListener('click', advance);
  cancelButton.addEventListener('click', close);
  reset.addEventListener('click', () => {
    if (id) store(null);
    close();
  });
  events.on('controller.captured', ({ binding }) => {
    if (el.hidden) return;
    mapping[REMAP_STEPS[step]!.target] = binding;
    advance();
  });
  events.on('input.pad', (p) => {
    if (el.hidden) return;
    if (!p.connected) return close(); // unplugged in the middle: nothing is stored
    id = p.id;
    step = 0;
    mapping = {};
    next();
  });
  return {
    el,
    open(padId) {
      if (!el.hidden) return;
      id = padId ?? '';
      step = 0;
      mapping = {};
      show(el, true);
      next();
      cancelButton.focus();
    },
    cancel() {
      if (el.hidden) return false;
      close();
      return true;
    },
  };
}
