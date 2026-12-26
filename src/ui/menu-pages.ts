// The pages of the start screen and the pause menu. They show what the game knows and call what it offers;
// no rule of the game is decided here. The frame around them: menu-shell.ts.
import courses from '@region/content/races/candidates.json';
import type { Cheats } from '../cheats';
import { uncovered } from '../core/explored';
import { formatEuro } from '../core/money';
import { isOn } from '../core/switches';
import type { WorldApi } from '../core/types';
import type { StreetOverview } from '../game/street';
import type { Career } from '../game/street/career';
import type { Calendar } from '../game/calendar';
import { clockTime } from './date-page';
import { longDay } from '../game/calendar/dates';
import { h, show } from './dom';
import { tabbed, type Page } from './menu-shell';

type Point = { x: number; z: number };

export interface PageContext {
  root: HTMLElement;
  world: WorldApi;
  /** The free-roam game's vehicles and races, or null when it is off. */
  street(): StreetOverview | null;
  /** Level and messages; null while the career is off. */
  career(): Career | null;
  cheats(): Cheats;
  /** The date and the town's events; null while they are off. */
  calendar(): Calendar | null;
  /** Where the player is. */
  me(): Point | null;
  /** Cents in the player's pocket. */
  money(): number;
  garage(): Point | null;
  waypoint(): Point | null;
  /** Sets the way-point of the map; false when the map does not take that place. */
  setWay(to: Point): boolean;
  /** Closes the menu, the game runs on. */
  resume(): void;
  /** A talk or a mini-game has the player. */
  busy(): boolean;
  say(text: string): void;
}

const away = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.z - b.z);
const metres = (m: number): string => (m < 950 ? `${Math.max(10, Math.round(m / 10) * 10)} m` : `${(m / 1000).toFixed(1).replace('.', ',')} km`);
/** Whole euros without the cents. */
const euros = (cents: number): string => formatEuro(cents).replace(',00', '');
const cell = (cls: string, ...what: (Node | string)[]): HTMLElement => h('span', { class: cls }, ...what);

/** Draws a list anew and leaves the highlight where it was. */
function redraw(list: HTMLElement, rows: HTMLElement[]): void {
  const id = list.contains(document.activeElement) ? document.activeElement!.id : '';
  list.replaceChildren(...rows);
  if (id) rows.find((r) => r.id === id)?.focus();
}

export function textPage(...lines: string[]): Page {
  return { el: h('div', { class: 'pm-text' }, ...lines.map((l) => h('p', {}, l))) };
}

/** "Weiter": how the player stands. */
export function standPage(c: PageContext): Page {
  const el = h('div', { class: 'pm-stand' });
  return {
    el,
    open() {
      const s = c.street();
      const day = c.calendar();
      const figure = (value: string, label: string): HTMLElement => h('div', {}, h('b', {}, value), h('span', {}, label));
      const k = c.career()?.stand();
      const goal = !k ? '' : k.champion ? 'Die Stadt gehört dir' : k.won >= k.need ? 'Das letzte Rennen steht auf der Karte' : `${k.won} von ${k.need} Siegen bis ${k.top ? 'zum letzten Rennen' : `Level ${k.level + 1}`}`;
      el.replaceChildren(
        ...(k ? [figure(`Level ${k.level}`, goal)] : []),
        figure(euros(c.money()), 'in der Tasche'),
        ...(day ? [figure(`${clockTime(day.date())} Uhr`, longDay(day.today()))] : []),
        ...(s ? [figure(String(s.vehicles.length), s.vehicles.length === 1 ? 'Fahrzeug' : 'Fahrzeuge'), figure(`${s.races.filter((r) => r.best !== null).length} / ${s.races.length}`, 'Rennen gewonnen')] : []),
      );
    },
  };
}

/** The messages of the career; one that has the highlight and is confirmed stands there in full and counts as read. */
export function phonePage(c: PageContext): Page {
  const list = h('div', { class: 'pm-list' });
  const draw = (): void => {
    const all = c.career()?.phone.all() ?? [];
    redraw(
      list,
      all.map((m) => {
        const row = h('button', { id: `pm-sms-${m.id}`, class: `pm-row pm-sms${m.read ? '' : ' on'}` }, cell('pm-main', h('b', {}, m.from), h('small', {}, m.read ? m.text : 'Neue Nachricht')));
        row.addEventListener('click', () => {
          c.career()?.phone.read(m.id);
          draw();
        });
        return row;
      }),
    );
    if (!all.length) list.append(h('p', { class: 'pm-hint' }, 'Noch keine Nachrichten.'));
  };
  return { el: list, verb: 'lesen', open: draw };
}

export function garagePage(c: PageContext): Page {
  const list = h('div', { class: 'pm-list' });
  const el = h('div', {}, list, h('p', { class: 'pm-hint' }, `${isOn('garageAsItIs') ? 'In der Garage springt jeder Wagen wieder an, repariert wird beim Händler.' : 'Aus der Garage kommt jeder Wagen wie neu.'} Wähl einen aus, dann zeigt dir die Karte den Weg dorthin.`));
  const draw = (): void => {
    redraw(
      list,
      (c.street()?.vehicles ?? []).map((v) => {
        const fill = h('i');
        fill.style.transform = `scaleX(${v.health})`;
        const row = h(
          'button', { id: `pm-car-${v.id}`, class: 'pm-row pm-car' },
          cell('pm-main', h('b', {}, v.name), h('small', {}, v.parts)),
          cell('pm-where', v.here ? 'steht draußen' : 'in der Garage'),
          cell(`pm-health${v.health <= 0 ? ' dead' : v.health < 0.5 ? ' low' : ''}`, h('span', {}, v.health <= 0 ? 'Motor hin' : `Zustand ${Math.round(v.health * 100)} %`), h('em', {}, fill)),
        );
        row.addEventListener('click', () => {
          const g = c.garage();
          c.say(g && c.setWay(g) ? 'Wegpunkt gesetzt: deine Garage.' : 'Zur Garage führt gerade kein Weg.');
        });
        return row;
      }),
    );
  };
  return { el, verb: 'Weg zur Garage', open: draw };
}

export function racesPage(c: PageContext): Page {
  const KINDS = ['Alle', 'Sprint', 'Rundkurs', 'Drift', 'Blitzer', 'Checkpoint', 'Duell', ...(isOn('motorwayRaces') ? ['Autobahn'] : [])];
  const where = new Map<string, string>();
  /** Street and part of the town at the start; the world does not change, so it is looked up once. */
  const placeOf = (r: StreetOverview['races'][number]): string => {
    let text = where.get(r.id);
    if (text === undefined) {
      const street = c.world.nearestRoad(r.x, r.z, { for: 'car', maxDistance: 40 })?.name ?? '';
      // the list of checked courses knows the part of the town each one starts in; the nearest start tells it for every race
      let near = { district: '', d: Infinity };
      for (const k of courses as { district: string; via: number[][] }[]) {
        const d = away({ x: k.via[0]![0]!, z: k.via[0]![1]! }, r);
        if (d < near.d) near = { district: k.district, d };
      }
      text = [near.district, r.name.startsWith(street) ? '' : street].filter(Boolean).join(', ');
      where.set(r.id, text);
    }
    return text;
  };
  const lists = KINDS.map(() => h('div', { class: 'pm-list' }));
  /** Above each list: how many races the map does not know yet. */
  const hints = KINDS.map(() => h('p', { class: 'pm-hint' }));
  const fill = (k: number): void => {
    const me = c.me();
    const way = c.waypoint();
    const kind = (c.street()?.races ?? []).filter((r) => k === 0 || (r.motorway ? KINDS[k] === 'Autobahn' : r.kind === KINDS[k])); // those on the motorway have a list of their own
    const known = kind.filter((r) => uncovered(r.x, r.z));
    const hidden = kind.length - known.length;
    hints[k]!.textContent = hidden ? `Mehr Rennen: Stadt erkunden. ${hidden} ${hidden === 1 ? 'liegt' : 'liegen'}, wo du noch nicht warst.` : '';
    if (KINDS[k] === 'Autobahn' && !kind.length) hints[k]!.textContent = 'Rennen auf der Autobahn kommen später in der Karriere.'; // from the level in content/career.json on
    show(hints[k]!, !!hints[k]!.textContent);
    const races = known.map((r) => ({ r, far: me ? away(me, r) : 0 }));
    races.sort((a, b) => Number(!!b.r.star) - Number(!!a.r.star) || Number(!!a.r.narrow) - Number(!!b.r.narrow) || a.far - b.far); // the ★ races first, then the wide roads, the narrow specials last; each by distance
    redraw(
      lists[k]!,
      races.map(({ r, far }) => {
        const chosen = way !== null && away(way, r) < 6;
        const row = h(
          'button', { id: `pm-race-${k}-${r.id}`, class: `pm-row pm-race${chosen ? ' on' : ''}` },
          cell('pm-kind', r.kind),
          cell('pm-main', h('b', {}, `${r.star ? '★ ' : ''}${r.name}  ${'●'.repeat(r.level)}${'○'.repeat(3 - r.level)}`), h('small', {}, placeOf(r))),
          cell('pm-far', h('small', {}, chosen ? 'Wegpunkt' : 'Entfernung'), metres(far)),
          cell('pm-best', h('small', {}, 'Bestwert'), r.best ?? '–'),
          cell('pm-prize', h('small', {}, 'Preisgeld'), euros(r.prize * 100)),
        );
        row.addEventListener('click', () => {
          const done = c.setWay(r);
          fill(k);
          c.say(done ? `Wegpunkt gesetzt: ${r.name}, ${metres(far)} Luftlinie.` : 'Dahin zeigt die Karte keinen Weg.');
        });
        return row;
      }),
    );
  };
  const tabs = tabbed(KINDS.map((label, k) => ({ id: `pm-races-${k}`, label, el: h('div', {}, hints[k]!, lists[k]!), open: () => !lists[k]!.closest('[hidden]') && fill(k) })));
  return { ...tabs, verb: 'Wegpunkt setzen' };
}

export function cheatsPage(c: PageContext): Page {
  const lists = [0, 1, 2].map(() => h('div', { class: 'pm-list two' }));
  const mark = h('div', { class: 'pm-mark' });

  /** `stay`: seen from the menu; everything else needs the game to run. */
  const use = (stay: boolean, run: () => unknown): void => {
    if (c.busy()) return c.say('Gerade nicht. Erst fertig machen.');
    const cheats = c.cheats();
    if (!stay) {
      c.resume();
      cheats.ctx.game.closeList();
      run();
      return;
    }
    let text = '';
    const off = cheats.ctx.events.on('toast', (t) => (text = t.text));
    run();
    off();
    draw();
    c.say(text);
  };
  const row = (id: string, name: string, detail: string, on: boolean | undefined, act: () => void): HTMLElement => {
    const b = h('button', { id, class: `pm-row pm-cheat${on ? ' on' : ''}` }, cell('pm-main', h('b', {}, name), ...(detail ? [h('small', {}, detail)] : [])), ...(on === undefined ? [] : [cell('pm-state', on ? 'an' : 'aus')]));
    b.addEventListener('click', act);
    return b;
  };
  function draw(): void {
    const cheats = c.cheats();
    // the save's mark comes from the cheats themselves (src/cheats/index.ts)
    const section = c.root.querySelector('#cheats');
    if (section && section.parentElement !== mark) mark.append(section);
    const all = cheats.entries();
    const rows = (vehicles: boolean): HTMLElement[] => all.filter((e) => e.id.startsWith('vehicle:') === vehicles).map((e) => row(`cheat-${e.id.replace(':', '-')}`, e.name, e.detail, e.on, () => use(e.stay, () => cheats.run(e.id))));
    redraw(lists[0]!, rows(false));
    redraw(lists[1]!, rows(true));
    redraw(lists[2]!, cheats.extras.places().map((p) => row(`cheat-place-${p.id.replace(/\W/g, '-')}`, p.name, '', undefined, () => use(false, () => cheats.extras.jumpTo(p.id)))));
  }
  const tabs = tabbed(['Allgemein', 'Fahrzeug hinstellen', 'Hinspringen'].map((label, i) => ({ id: `pm-cheats-${i}`, label, el: lists[i]! })));
  const el = h('div', {}, tabs.el, h('p', { class: 'pm-hint' }, 'Geht auch beim Fahren: einfach das Wort tippen. Wie es heißt, steht hier, sobald du es einmal benutzt hast.'), mark);
  return { el, first: tabs.first!, verb: 'schummeln', open: () => (tabs.open?.(), draw()) };
}
