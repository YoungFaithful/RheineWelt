// Start screen and pause menu: which entries they have, and the pages both share (settings, credits).
// The frame is menu-shell.ts, the pages of the free-roam game and the cheats are menu-pages.ts,
// the look is screens-style.ts. docs/dev/menu.md
import { avatar, type Avatar } from '../avatar/choice';
import { avatarChoice } from '../avatar/page';
import { isOn } from '../core/switches';
import type { Events } from '../core/events';
import { REGION } from '../core/region';
import { ENGINE_TITLE, GAME_TITLE } from '../core/title';
import { loadingPictures } from './loading';
import { deviceTable, type KeyRow } from './controls';
import { datePanel } from './date-page';
import { h, show } from './dom';
import { cheatsPage, garagePage, phonePage, racesPage, standPage, textPage, type PageContext } from './menu-pages';
import { createShell, tabbed, type Page, type Shell } from './menu-shell';
import { partsPanel } from './parts-page';
import type { Prompts } from './prompts';
import { soundCredits } from './sound-credits';

// The line under the title on the start screen.
const DEDICATION = 'Frohes neues Jahr!';

export const KEYS: KeyRow[] = [
  ['W A S D', 'gehen / fahren'],
  ['Maus', 'umsehen (ins Bild klicken)'],
  ['Shift', 'rennen; im Auto: Nitro; Fahrrad und Boot: Sprint, tippen: hüpfen; Hubschrauber: sinken; Flugzeug: Nase runter'],
  ['Leertaste', 'springen / Handbremse, Rücktritt; Hubschrauber: steigen; Flugzeug: Nase hoch'],
  ['E', 'sprechen, aufheben, ein- und aussteigen'],
  ['Q', 'im Gespräch: später; Liste schließen'],
  ['Tab', 'Tasche: Dinge benutzen'],
  ['M', 'Karte'],
  ['X', 'Handy: Nachrichten'],
  ...(isOn('stuntJumps') ? [['G', `nochmal: zurück vor die Schanze${isOn('againKey') ? ' oder den verpatzten Drift; im Rennen: Neustart' : ''} (Controller: Dreieck halten)`] as [string, string]] : []),
  ['R', 'festgefahren: zurück auf die nächste Straße'],
  ['V', 'Ansicht wechseln: zu Fuß durch die Augen, im Fahrzeug zwei Abstände, über der Haube und vom Fahrersitz'],
  ['F G', 'Am Steuer: nach links und rechts sehen (halten)'],
  ['C', 'nach hinten sehen (halten)'],
  ['H', 'Hupe'],
  ['B  N  T', 'Autoradio: nächste Kassette / nächster Titel / an, aus'],
  ['+  −', 'Autoradio: lauter / leiser'],
  ...(isOn('photo') ? [['K', 'Kamera: ein Foto machen'] as [string, string]] : []),
  ['Esc', 'Pause (auch P)'],
];

const CREDITS = [
  'Gelände, Gebäude, Luftbilder: Geobasis NRW – Datenlizenz Deutschland – Zero – Version 2.0 (dl-de/zero-2-0, https://www.govdata.de/dl-de/zero-2-0)',
  'Felder: Landwirtschaftskammer NRW, Teilschläge – Datenlizenz Deutschland – Namensnennung – Version 2.0 (dl-de/by-2-0, https://www.govdata.de/dl-de/by-2-0), verändert',
  'Karte, Wege, Bäume, Ortsnamen: © OpenStreetMap contributors, Open Database License (ODbL) 1.0 (https://www.openstreetmap.org/copyright)',
  'Figuren und Bewegungen: Microsoft Rocketbox Avatar Library, Copyright (c) 2020 Microsoft (MIT); Mesh2Motion (CC0)',
  'Boden-, Wand- und Dachmaterialien: Poly Haven, ambientCG (CC0)',
  'Schrift: Barlow Semi Condensed, Copyright 2017 The Barlow Project Authors (SIL Open Font License 1.1)',
  'three.js (MIT), N8AO (CC0)',
  'Rapier (Apache-2.0)',
];

/** CC BY lines exactly as the licences ask: title, author, link, licence, changes. */
const MODEL_CREDITS = [
  '"Audi A4 B5.5 Avant" (https://sketchfab.com/3d-models/2f6aea1435bd4ad093146c019c8e0fb6) by Tomaso, licensed under CC BY 4.0 (http://creativecommons.org/licenses/by/4.0/) — modified: maker badges and plates removed; new wheels, plates, interior parts, dirt, lamps split; resized; reduced levels.',
  '"BMW 320i E90 Low Polly" (https://sketchfab.com/3d-models/28f0bc2f0083417a8e521150529034d6) by rifdanzz, licensed under CC BY 4.0 (http://creativecommons.org/licenses/by/4.0/) — modified: maker badges, lettering and grille removed and replaced, also in the lamp picture; new wheels, plates, dirt, lamps split; resized; reduced levels.',
  '"Ace \'11 - Low Poly model" (https://sketchfab.com/3d-models/055ff8a21b8d4d279debca089e2fafcd) by Daniel Zhabotinsky, licensed under CC BY 4.0 (http://creativecommons.org/licenses/by/4.0/) — modified: plates removed; new wheels, plates, dirt, lamps split; resized; reduced levels.',
  '"Generic passenger car pack" (https://sketchfab.com/3d-models/20f9af9b8a404d5cb022ac6fe87f21f5) by Comrade1280, licensed under CC BY 4.0 (http://creativecommons.org/licenses/by/4.0/) — modified: reshaped in proportion, repainted, windows opened, new wheels, interior, plates, dirt; reduced levels.',
  '"Milano \'95 - Low poly model" (https://sketchfab.com/3d-models/122a22d210234596ad23623588d0d166) by Daniel Zhabotinsky, licensed under CC BY 4.0 (http://creativecommons.org/licenses/by/4.0/) — modified: badges, plates and engine removed; new wheels, plates, dirt, lamps split; resized; reduced levels.',
  '"Generic USA/EU Station wagon" (https://sketchfab.com/3d-models/c14f271c9d414b8e8d25e7cec3bb44f5) by Anserkon, licensed under CC BY 4.0 (http://creativecommons.org/licenses/by/4.0/) — modified: inside-out parts turned; floor, new wheels, plates, dirt, taxi sign, lamps split; reduced levels.',
];
const MODEL_NOTE = 'Dieses Spiel steht in keiner Verbindung zu einem Fahrzeughersteller.';

export type QualityChoice = 'low' | 'medium' | 'high' | 'auto';

interface Panel {
  el: HTMLElement;
  open?(): void;
}

export interface SharedPages {
  graphics: Panel;
  sound: Panel;
  controls: Panel;
  credits: Panel;
  showQuality(level: 'low' | 'medium' | 'high', auto: boolean): void;
}

/** Pages that exist once and stand in whichever of the two menus is open. */
export function sharedPages(root: HTMLElement, events: Events, prompts: Prompts, openControls: () => void, openRemap: () => void): SharedPages {
  // ---- picture
  const names: Record<QualityChoice, string> = { auto: 'Automatisch', low: 'Niedrig', medium: 'Mittel', high: 'Hoch' };
  const buttons = (['auto', 'low', 'medium', 'high'] as const).map((level) => {
    const b = h('button', { id: `quality-${level}`, class: 'pm-choice' }, h('span', {}, names[level]));
    b.addEventListener('click', () => events.emit('quality.set', { level }));
    return b;
  });
  const note = h('p', { id: 'quality-note', class: 'pm-hint' }, '');
  const graphics = h('div', {}, h('h3', {}, 'Bildqualität'), h('div', { id: 'quality', class: 'pm-choices' }, ...buttons), note);

  // ---- sound: the car radio brings its own section (src/audio/panel.ts)
  const sound = h('div', { class: 'pm-sound' });
  const music = h('div', { id: 'credits-music' });
  const takeRadio = (): void => {
    const radio = root.querySelector<HTMLElement>('#radio-menu');
    if (!radio || radio.parentElement === sound) return;
    sound.append(radio);
    // its list of artists and licences belongs to the credits
    const list = radio.querySelector('details');
    if (list) {
      list.open = true;
      music.append(list);
    }
  };

  // ---- controls
  const button = (id: string, text: string, run: () => void): HTMLElement => {
    const b = h('button', { id, class: 'pm-choice' }, h('span', {}, text));
    b.addEventListener('click', run);
    return b;
  };
  const controls = h('div', {}, h('div', { class: 'pm-choices' }, button('controls-open', 'Alle Tasten und Einstellungen', openControls), button('remap-open', 'Controller neu zuordnen', openRemap)), deviceTable(prompts, KEYS));

  // ---- credits: the licences ask for these lines, all of them always show
  const sounds = soundCredits();
  sounds.load();
  const credits = h(
    'div', { class: 'pm-credits' },
    h('h3', {}, `${GAME_TITLE} — Quellen und Dank`),
    h('ul', { id: 'credits' }, ...CREDITS.map((c) => h('li', {}, c))),
    h('h3', {}, '3D-Modelle (bearbeitet)'),
    h('ul', { id: 'credits-models' }, ...MODEL_CREDITS.map((c) => h('li', {}, c))),
    h('p', {}, MODEL_NOTE),
    music,
    sounds.el,
  );
  return {
    graphics: { el: graphics },
    sound: { el: sound, open: takeRadio },
    controls: { el: controls },
    credits: { el: credits, open: takeRadio },
    showQuality(level, auto) {
      buttons.forEach((b) => b.classList.toggle('on', b.id === `quality-${auto ? 'auto' : level}`));
      note.textContent = auto ? `Automatisch gewählt: ${names[level]}. Ruckelt das Bild, nimm eine Stufe darunter.` : `Fest eingestellt: ${names[level]}.`;
    },
  };
}

/** A page around a shared part: takes it in when it is opened. */
function hold(part: Panel, text = false): Page {
  const el = h('div', {}, part.el);
  return {
    el,
    text,
    open() {
      if (part.el.parentElement !== el) el.append(part.el);
      part.open?.();
    },
  };
}

const WHO = 'Wen spielst du?';
const ALIKE = 'Alle drei können dasselbe.';
const LATER = 'Ändern geht jederzeit: Pause, Einstellungen, Figur.';

export interface StartScreen {
  el: HTMLElement;
  shell: Shell;
  progress(loaded: number, total: number): void;
  error(message: string): void;
  ready(): void;
}

/** `fetchFigures`: called when the choice of the figure is about to come. */
export function startScreen(hasSave: boolean, start: (fresh: boolean, who?: Avatar) => void, prompts: Prompts, shared: SharedPages, intro: () => string, fetchFigures: () => void): StartScreen {
  const choosing = isOn('chooseFigure');
  /** A saved game from before there was a choice: asked once, before it goes on. */
  const asked = choosing && hasSave && !avatar();
  const whose = (id: string, fresh: boolean, note: string): ReturnType<typeof avatarChoice> => avatarChoice(id, note, (who) => start(fresh, who));
  const words = h('p', {}, intro());
  // where the game begins is only known once the world's list of tiles is there
  // on the page of a new game, or behind the question whether the old one may go: one of the two is shown
  const fresh = choosing ? whose('play', true, `${ALIKE} ${LATER}`) : null;
  const begin: Page = { el: h('div', fresh ? {} : { class: 'pm-text' }, words, ...(fresh && !hasSave ? [fresh.el] : [])), open: () => void (words.textContent = intro()), first: () => fresh?.first() ?? null, verb: 'losfahren' };
  const fill = h('i');
  const percent = h('b', {}, '0');
  const status = h('div', { class: 'status' }, REGION.texts.loading);
  const loading = h('div', { class: 'pm-loading' }, h('div', { class: 'pm-percent' }, percent, ' %'), h('div', { class: 'pm-load' }, fill));
  const no = h('button', { id: 'play-no', class: 'pm-choice' }, h('span', {}, 'Nein, alles lassen'));
  const yes = h('button', { id: 'play-yes', class: 'pm-choice' }, h('span', {}, 'Ja, von vorn anfangen'));
  no.addEventListener('click', () => shell.back());
  const sure = h('div', { class: 'pm-text' }, h('p', {}, 'Dein Spielstand wird dabei überschrieben: Geld, Fahrzeuge, Bestwerte. Zurückholen geht nicht.'), h('div', { class: 'pm-choices' }, no, yes));
  const then = h('div', {}, h('h3', {}, WHO), ...(fresh && hasSave ? [fresh.el] : []));
  yes.addEventListener('click', () => {
    if (!fresh) return start(true);
    fetchFigures();
    show(sure, false);
    show(then, true);
    fresh.first().focus();
  });
  const again = (): void => (show(sure, true), show(then, false));
  const ask: Page = { el: h('div', {}, sure, then), open: again, first: () => (again(), no) };
  const old = asked ? whose('continue', false, `Dein Spielstand bleibt, wie er ist. ${LATER}`) : null;
  const shell = createShell(
    'start',
    [GAME_TITLE.startsWith(ENGINE_TITLE) ? h('h1', { class: 'marked' }, h('span', { class: 'brand' }), GAME_TITLE.slice(ENGINE_TITLE.length)) : h('h1', {}, GAME_TITLE), h('p', { class: 'dedication' }, DEDICATION), loading, status],
    [
      ...(old ? [{ id: 'continue', label: 'Weiterfahren', title: WHO, page: { ...old, verb: 'losfahren' } }] : []),
      ...(hasSave && !old ? [{ id: 'continue', label: 'Weiterfahren', verb: 'losfahren', page: textPage('Dein Wagen steht noch da, wo du ihn gelassen hast.'), run: () => start(false) }] : []),
      hasSave
        ? { id: 'play', label: 'Neues Spiel', title: 'Alles auf Anfang?', page: ask }
        : fresh ? { id: 'play', label: 'Neues Spiel', title: WHO, page: begin } : { id: 'play', label: 'Neues Spiel', verb: 'losfahren', page: begin, run: () => start(true) },
      { id: 'start-settings', label: 'Einstellungen', page: tabbed([{ id: 'start-tab-graphics', label: 'Grafik', ...shared.graphics }, { id: 'start-tab-sound', label: 'Ton', ...shared.sound }, { id: 'start-tab-parts', label: 'Bausteine', ...partsPanel() }]) },
      { id: 'start-controls', label: 'Steuerung', page: hold(shared.controls) },
      { id: 'start-credits', label: 'Mitwirkende', verb: 'lesen', page: hold(shared.credits, true) },
    ],
    prompts,
    null,
  );
  shell.el.classList.add('loading');
  const pictures = isOn('loadingPictures') ? loadingPictures() : null;
  if (pictures) shell.el.querySelector('.pm-back')!.after(pictures.el);
  return {
    el: shell.el,
    shell,
    progress(loaded, total) {
      const share = total > 0 ? Math.min(1, loaded / total) : 0;
      fill.style.transform = `scaleX(${share})`;
      percent.textContent = String(Math.round(share * 100));
    },
    error(message) {
      pictures?.stop();
      show(loading, false);
      status.classList.add('error');
      status.textContent = `Das Spiel konnte nicht geladen werden: ${message} – Bitte die Seite neu laden.`;
    },
    ready() {
      pictures?.stop();
      show(loading, false);
      show(status, false);
      shell.el.classList.remove('loading');
      words.textContent = intro();
      if (asked || (choosing && !hasSave)) fetchFigures();
      shell.open();
    },
  };
}

export interface PauseMenu {
  el: HTMLElement;
  shell: Shell;
  message(text: string): void;
}

export function pauseMenu(c: PageContext, openMap: () => void, prompts: Prompts, shared: SharedPages): PauseMenu {
  const message = h('p', { id: 'pause-note' }, '');
  show(message, false);
  // Radio and cheats hang their sections into the first `.card` here when the game is put together; the pages fetch them.
  const inbox = h('div', { class: 'card' });
  inbox.hidden = true;
  const racing = (): boolean => c.street() !== null;
  const figure = isOn('chooseFigure') ? avatarChoice('pm-avatar', ALIKE, c.play, true) : null;
  const shell = createShell(
    'pause',
    [h('h1', {}, 'Pause'), message],
    [
      { id: 'resume', label: 'Weiter', title: 'Dein Stand', verb: 'weiterfahren', page: standPage(c), run: c.resume },
      // while a race runs: start it again or give it up from here too (the race's own list on the bag key has the same)
      {
        id: 'pm-restart', label: 'Neustart', verb: 'neu starten', there: () => !!c.street()?.race,
        page: textPage('Das Rennen noch einmal von vorn: zurück an den Start, dieselben Gegner, dieselbe Schwierigkeit, der Wagen wie am Start. Kostet nichts.'),
        run: () => (c.street()?.race?.restart(), c.resume()),
      },
      {
        id: 'pm-quit-race', label: 'Rennen aufgeben', verb: 'aufgeben', there: () => !!c.street()?.race,
        page: textPage('Das Rennen ist vorbei, kein Preisgeld. Du fährst frei weiter.'),
        run: () => (c.street()?.race?.quit(), c.resume()),
      },
      { id: 'pm-map', label: 'Karte', page: textPage('Straßen, Rennen, Händler und deine Garage. Auf der Karte setzt du auch den Wegpunkt, zu dem dich die Pfeile führen.'), run: openMap },
      { id: 'pm-photo', label: 'Foto', verb: 'Kamera nehmen', page: textPage('Nimm die Kamera und mach ein Foto. Das Spiel steht so lange still, und das Bild landet bei deinen Downloads.'), there: () => isOn('photo'), run: () => (c.busy() ? c.say('Gerade nicht. Erst fertig machen.') : c.photo()) },
      { id: 'pm-garage', label: 'Garage', page: garagePage(c), there: racing },
      { id: 'pm-races', label: 'Rennen', page: racesPage(c), there: racing },
      { id: 'pm-phone', label: 'Handy', page: phonePage(c), there: () => c.career() !== null },
      {
        id: 'pm-settings', label: 'Einstellungen',
        page: tabbed([{ id: 'pm-tab-graphics', label: 'Grafik', ...shared.graphics }, { id: 'pm-tab-sound', label: 'Ton', ...shared.sound }, { id: 'pm-tab-controls', label: 'Steuerung', ...shared.controls }, ...(figure ? [{ id: 'pm-tab-avatar', label: 'Figur', ...figure }] : []), ...(c.calendar() ? [{ id: 'pm-tab-date', label: 'Datum', ...datePanel(c.calendar, c.say) }] : [])]),
      },
      { id: 'pm-cheats', label: 'Schummeln', page: cheatsPage(c) },
      { id: 'pm-credits', label: 'Mitwirkende', verb: 'lesen', page: hold(shared.credits, true) },
    ],
    prompts,
    'weiterfahren',
  );
  shell.el.append(inbox);
  show(shell.el, false);
  return {
    el: shell.el,
    shell,
    message(text) {
      message.textContent = text;
      show(message, text !== '');
    },
  };
}
