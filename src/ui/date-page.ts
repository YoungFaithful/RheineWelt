// Settings, "Datum": a season, any day of the calendar sheet, or one of the town's events (docs/contracts/calendar.md).
import type { Calendar } from '../game/calendar';
import { FIRST_DAY, SEASON_DAY, SEASON_NAMES, WEEKDAYS, dayOf, lastDay, longDay, monthName, numberOf, weekday, type Season } from '../game/calendar/dates';
import type { GameDate } from '../game/street/clock';
import { dayNumber } from '../world/sun';
import { h, show } from './dom';

/** "14:05". */
export const clockTime = (d: GameDate): string => `${d.hour}:${String(d.minute).padStart(2, '0')}`;
/** "25.12.2005, 14:05". */
export const shortDate = (d: GameDate): string => `${d.day}.${d.month}.${d.year}, ${clockTime(d)}`;

export function datePanel(calendar: () => Calendar | null, say: (text: string) => void): { el: HTMLElement; open(): void } {
  const today = h('p', { id: 'date-today', class: 'pm-hint' });
  const seasons = h('div', { id: 'date-seasons', class: 'pm-choices' });
  const title = h('b', { id: 'date-month' });
  const back = h('button', { id: 'date-back', class: 'pm-choice' }, h('span', {}, 'Monat zurück'));
  const on = h('button', { id: 'date-on', class: 'pm-choice' }, h('span', {}, 'Monat vor'));
  const sheet = h('div', { id: 'date-sheet', class: 'pm-sheet' });
  const dates = h('h3', {}, 'Was in der Stadt los ist');
  const list = h('div', { class: 'pm-list' });
  const el = h('div', { class: 'pm-date' }, today, h('h3', {}, 'Jahreszeit'), seasons, h('h3', {}, 'Tag'), h('div', { class: 'pm-month' }, back, title, on), sheet, dates, list);
  const first = numberOf(FIRST_DAY)!;
  /** The month on the sheet; null = that of the game's day. */
  let month: { year: number; month: number } | null = null;

  /** Done, or why not. The highlight stays on the same button. */
  function done(why: string | null): void {
    const c = calendar();
    if (c && !why) month = null;
    draw();
    if (c) say(why ?? `Jetzt ist ${longDay(c.today())}.`);
  }

  function draw(): void {
    const c = calendar();
    if (!c) return;
    const focus = el.contains(document.activeElement) ? document.activeElement!.id : '';
    const now = c.date();
    const last = lastDay(numberOf(c.today())!);
    const season = c.season();
    today.textContent = `${longDay(c.today())}, ${clockTime(now)} Uhr. Die Tage gehen von hier an weiter, Geld und Fahrzeuge bleiben.`;
    seasons.replaceChildren(...(Object.keys(SEASON_DAY) as Season[]).map((s) => {
      const b = h('button', { id: `season-${s}`, class: `pm-choice${s === season ? ' on' : ''}` }, h('span', {}, SEASON_NAMES[s]));
      b.addEventListener('click', () => (s === c.season() ? say(`Es ist schon ${SEASON_NAMES[s]}.`) : done(c.goToSeason(s))));
      return b;
    }));

    const m = month ?? { year: now.year, month: now.month };
    title.textContent = `${monthName(m.month)} ${m.year}`;
    const from = dayNumber(m.year, m.month, 1);
    const to = dayNumber(m.month === 12 ? m.year + 1 : m.year, m.month === 12 ? 1 : m.month + 1, 1);
    back.toggleAttribute('disabled', from <= first);
    on.toggleAttribute('disabled', to > last);
    const events = c.events();
    const cells: HTMLElement[] = WEEKDAYS.map((d) => h('small', {}, d.slice(0, 2)));
    for (let i = 0; i < weekday(from); i++) cells.push(h('span'));
    for (let n = from; n < to; n++) {
      const day = dayOf(n);
      const what = events.filter((e) => e.days.some((d) => (d.length === 5 ? day.endsWith(`-${d}`) : d === day)));
      const b = h('button', { id: `day-${day}`, class: `pm-day${day === c.today() ? ' on' : ''}${what.length ? ' event' : ''}` }, String(n - from + 1));
      b.setAttribute('aria-label', [longDay(day), ...what.map((e) => e.title)].join(', '));
      b.disabled = n < first || n > last;
      b.addEventListener('click', () => done(c.goTo(day)));
      cells.push(b);
    }
    sheet.replaceChildren(...cells);

    show(dates, events.length > 0);
    list.replaceChildren(...events.map((e) => {
      const b = h('button', { id: `event-${e.id}`, class: 'pm-row' }, h('span', { class: 'pm-main' }, h('b', {}, e.title), h('small', {}, `${longDay(e.next)} · ${e.text}`)));
      b.addEventListener('click', () => {
        const why = c.visit(e.id);
        done(why);
        if (!why) say(`${longDay(c.today())}. Der Wegpunkt führt dich hin, die Uhr wartet auf dich.`);
      });
      return b;
    }));
    if (focus) document.getElementById(focus)?.focus();
  }

  const turn = (step: 1 | -1): void => {
    const now = calendar()?.date();
    if (!now) return;
    const m = month ?? { year: now.year, month: now.month };
    const n = m.year * 12 + m.month - 1 + step;
    month = { year: Math.floor(n / 12), month: (n % 12) + 1 };
    draw();
  };
  back.addEventListener('click', () => turn(-1));
  on.addEventListener('click', () => turn(1));
  return { el, open: () => ((month = null), draw()) };
}
