// The frame of the start screen and the pause menu (docs/dev/menu.md): a fixed list on the left, the chosen
// page on the right, the keys that work now at the bottom. The focus of the browser is the highlight, so
// keyboard, controller and mouse share one way through it. What stands on the pages: menu-pages.ts.
import type { PadSymbol } from '../core/controller';
import { h, show } from './dom';
import { moveFocus, type Dir } from './navigate';
import type { Prompts } from './prompts';
import { symbol } from './symbols';

export interface Page {
  el: HTMLElement;
  /** Called every time the page is shown: read the data again, take in the parts it shares with the other menu. */
  open?(): void;
  /** What gets the focus when one goes into the page; default: its first control. */
  first?(): HTMLElement | null;
  /** To be read: up and down scroll it. */
  text?: boolean;
  /** What Enter does on the page, for the line of keys. */
  verb?: string;
}

export interface Entry {
  /** Id of its button. */
  id: string;
  label: string;
  /** Heading of the page; default: the label. */
  title?: string;
  page: Page;
  /** Enter does this instead of going into the page. */
  run?(): void;
  verb?: string;
  /** Left out of the list while this says no. */
  there?(): boolean;
}

export interface Shell {
  el: HTMLElement;
  /** Fresh from the top: the first entry is chosen. */
  open(): void;
  /** Goes to an entry, and into its page. */
  enter(id: string): void;
  move(dir: Dir): void;
  confirm(): void;
  /** L1 / R1: the next tab of the page, or the next entry of the list where the page has none. */
  tab(step: 1 | -1): void;
  /** One step back: out of the page. False when the list has the highlight already. */
  back(): boolean;
  scroll(px: number): void;
  /** Puts the highlight back after another screen lay over this one. */
  refocus(): void;
  /** The line below the page for what just happened. */
  say(text: string): void;
}

const NS = 'http://www.w3.org/2000/svg';
/** A stroke as drawn with a biro in an exercise book. */
export function scribble(kind: 'line' | 'tick'): SVGSVGElement {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', kind === 'line' ? '0 0 300 18' : '0 0 30 26');
  if (kind === 'line') svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('class', `pm-${kind}`);
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', kind === 'line' ? 'M3 9 C52 4 118 7 171 5 S262 3 297 6 C240 8 150 9 88 14 C130 11 188 12 232 13' : 'M3 14 C6 16 9 20 11 24 C14 15 20 7 28 2');
  path.setAttribute('pathLength', '1');
  svg.append(path);
  return svg;
}

/** Sub-pages with a row of tabs: left and right change them at once. */
export function tabbed(tabs: { id: string; label: string; el: HTMLElement; open?(): void }[]): Page {
  const buttons = tabs.map((t) => h('button', { id: t.id, class: 'pm-tab' }, h('span', {}, t.label)));
  const bodies = tabs.map((t) => h('div', { class: 'pm-body' }, t.el));
  let at = 0;
  const mark = (): void => {
    buttons.forEach((b, k) => b.classList.toggle('on', k === at));
    bodies.forEach((b, k) => show(b, k === at));
  };
  const choose = (i: number): void => {
    if (i === at) return;
    at = i;
    mark();
    tabs[i]!.open?.();
    slideIn(bodies[i]!);
  };
  buttons.forEach((b, i) => {
    b.addEventListener('click', () => choose(i));
    b.addEventListener('focusin', (e) => {
      if (i === at) return;
      // along the row the page follows; from anywhere else one comes back to the tab that is open
      if (buttons.includes(e.relatedTarget as HTMLButtonElement)) choose(i);
      else if (!b.matches(':active')) buttons[at]!.focus();
    });
  });
  mark();
  return {
    el: h('div', { class: 'pm-tabbed' }, h('div', { class: 'pm-tabs' }, ...buttons), ...bodies),
    open: () => {
      // a part shared by both menus is taken in by the one that is open
      tabs.forEach((t, i) => t.el.parentElement !== bodies[i] && bodies[i]!.append(t.el));
      tabs.forEach((t) => t.open?.());
    },
    first: () => buttons[at]!,
  };
}

function slideIn(el: HTMLElement): void {
  el.animate([{ transform: 'translateX(34px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 170, easing: 'cubic-bezier(.2,.8,.3,1)' });
}

export function createShell(id: 'start' | 'pause', head: HTMLElement[], entries: Entry[], prompts: Prompts, leave: string | null): Shell {
  const buttons = entries.map((e) => h('button', { id: e.id, class: 'pm-entry' }, h('span', {}, e.label), scribble('tick')));
  const bar = h('div', { class: 'pm-bar' });
  const nav = h('div', { class: 'pm-nav' }, bar, ...buttons);
  const title = h('span');
  const heading = h('h2', { class: 'pm-title' }, title, scribble('line'));
  // all pages are in the document all the time, one of them is seen
  const pages = [...new Set(entries.map((e) => e.page.el))];
  const host = h('div', { class: 'pm-host' }, ...pages);
  host.tabIndex = -1;
  const said = h('div', { class: 'pm-said' });
  const page = h('div', { class: 'pm-page' }, heading, host, said);
  const keys = h('div', { class: 'pm-keys' });
  const el = h('div', { id, class: 'pm' }, h('div', { class: 'pm-back' }), h('div', { class: 'pm-side' }, ...head, nav), page, keys);
  let at = -1;
  let timer = 0;

  const tabsNow = (): HTMLElement[] => [...host.querySelectorAll<HTMLElement>('.pm-tab')].filter((t) => t.offsetParent !== null);
  const inPage = (): boolean => page.contains(document.activeElement);
  const current = (): Entry => entries[at]!;
  const usable = (): number[] => entries.flatMap((_, i) => (buttons[i]!.hidden ? [] : [i]));

  function choose(i: number): void {
    const b = buttons[i]!;
    // only transform moves the bar; the first time it is there at once
    bar.style.transition = at < 0 ? 'none' : '';
    bar.style.transform = `translateY(${b.offsetTop}px)`;
    if (i === at) return;
    at = i;
    buttons.forEach((o, k) => o.classList.toggle('on', k === i));
    const e = entries[i]!;
    title.textContent = e.title ?? e.label;
    said.textContent = '';
    pages.forEach((p) => show(p, p === e.page.el));
    host.scrollTop = 0;
    e.page.open?.();
    slideIn(heading);
    slideIn(host);
    drawKeys();
  }

  /** Where the highlight is: the list or the page. */
  function mark(): void {
    el.classList.toggle('in-page', inPage());
    drawKeys();
  }

  function goIn(): void {
    const e = current();
    if (e.run) return;
    const to = e.page.text ? null : (e.page.first?.() ?? e.page.el.querySelector<HTMLElement>('button:not([disabled]), input'));
    (to && to.offsetParent !== null ? to : host).focus();
    host.scrollTop = 0;
  }

  function activate(i: number): void {
    choose(i);
    if (entries[i]!.run) entries[i]!.run!();
    else goIn();
  }

  buttons.forEach((b, i) => {
    b.addEventListener('focus', () => choose(i));
    b.addEventListener('click', () => activate(i));
  });
  el.addEventListener('focusin', mark);

  function drawKeys(): void {
    const pad = prompts.device === 'pad';
    const item = (key: string, signs: PadSymbol[], text: string): HTMLElement => h('span', {}, ...(pad ? signs.map((s) => symbol(s, prompts.settings.labels)) : [h('kbd', {}, key)]), text);
    const inside = inPage();
    const e = entries[at];
    const verb = inside ? (e?.page.verb ?? 'OK') : (e?.verb ?? 'öffnen');
    keys.replaceChildren(
      ...(inside ? [e?.page.text ? item('↑ ↓', ['up', 'down'], 'blättern') : item('↑ ↓ ← →', ['up', 'down', 'left', 'right'], 'wählen')] : [item('↑ ↓', ['up', 'down'], 'wählen')]),
      ...(pad ? [item('', ['L1', 'R1'], tabsNow().length ? 'Reiter' : 'Seite')] : []),
      ...(inside && e?.page.text ? [] : [item('Enter', ['cross'], verb)]),
      ...(inside ? [item('Esc', ['circle'], 'zurück')] : leave ? [item('Esc', ['circle'], leave)] : []),
    );
  }
  prompts.follow(drawKeys);

  return {
    el,
    open() {
      entries.forEach((e, i) => show(buttons[i]!, e.there?.() ?? true));
      at = -1;
      buttons[usable()[0]!]!.focus();
      // the pages other parts look into are complete from the start, not only once they are opened
      for (const e of entries) if (e.page !== current().page) e.page.open?.();
    },
    enter(entry) {
      const i = entries.findIndex((e) => e.id === entry);
      buttons[i]!.focus();
      goIn();
    },
    move(dir) {
      const a = document.activeElement as HTMLElement | null;
      if (!inPage()) {
        const list = usable();
        const k = list.indexOf(at);
        if (dir === 'right') return goIn();
        if (dir === 'left') return;
        return buttons[list[(k + (dir === 'down' ? 1 : -1) + list.length) % list.length]!]!.focus();
      }
      const slider = a instanceof HTMLInputElement && a.type === 'range';
      if (!current().page.text) moveFocus(host, dir);
      if (document.activeElement !== a) return;
      if (dir === 'left' && !slider) buttons[at]!.focus();
      else if (dir === 'up' || dir === 'down') host.scrollBy(0, dir === 'down' ? 110 : -110); // text without controls
    },
    tab(step) {
      const tabs = tabsNow();
      const list = tabs.length ? tabs : usable().map((i) => buttons[i]!);
      const k = list.findIndex((b) => b.classList.contains('on'));
      const to = list[(k + step + list.length) % list.length]!;
      if (tabs.length) to.click();
      to.focus();
    },
    confirm() {
      const a = document.activeElement as HTMLElement | null;
      if (a && el.contains(a) && a !== host) a.click();
      else if (!a || !el.contains(a)) buttons[at]?.focus();
    },
    back() {
      if (!inPage()) return false;
      buttons[at]!.focus();
      return true;
    },
    scroll: (px) => host.scrollBy(0, px),
    refocus() {
      const a = document.activeElement;
      if (a && a !== document.body && el.contains(a)) return;
      buttons[Math.max(0, at)]?.focus();
    },
    say(text) {
      said.textContent = text;
      if (!text) return;
      slideIn(said);
      clearTimeout(timer);
      timer = window.setTimeout(() => (said.textContent = ''), 6000);
    },
  };
}
