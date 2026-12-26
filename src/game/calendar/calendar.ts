// The calendar at work: moves the clock's days, begins and ends the events of the town, and offers the way to them.
// Interface and reasons: docs/contracts/calendar.md. Without three.js, so that a test can run whole days of it.
import type { Events, GameEvents } from '../../core/events';
import { uncoverAt } from '../../core/explored';
import type { SaveService } from '../../core/save';
import { isOn } from '../../core/switches';
import { dayNumber } from '../../world/sun';
import type { MenuSpec } from '../menu';
import type { Clock } from '../street/clock';
import { FIRST_DAY, SEASON_DAY, dayOf, lastDay, longDay, nextDay, numberOf, seasonOfDay } from './dates';
import { dayFor, loadEvents, runAt, skyOf, type Dated } from './events';
import type { Calendar, EventPart, EventRun } from './index';

/** Hours before the start at which a jump arrives, and minutes of play the clock waits for the player at most. */
const ARRIVE = 0.5;
const WAITS = 20;

export interface CalendarContext {
  events: Events;
  street: { readonly clock: Clock | null; goTo(day: number, hour: number): void; bound(): string | null };
  save: SaveService;
  position(): { x: number; z: number };
  openList(spec: MenuSpec): boolean;
  closeList(): void;
  /** Writes the save. */
  commit(): void;
  tellMarks(): void;
  /** The town's events; default: the files of the region. */
  list?: Dated[];
}

/** For the settings, the maps, main.ts and tests. */
export interface CalendarControl extends Calendar {
  update(dt: number): void;
  marks(): GameEvents['map.marks']['marks'];
  /** Tests: goes there at once, whatever runs, and no clock waits. */
  force(day: string, hour?: number): void;
  debugState(): Record<string, unknown>;
}

interface Going {
  run: EventRun;
  part: EventPart;
  number: number;
  /** The clock's speed while the player is there. */
  pace: number;
}

export function createCalendar(c: CalendarContext): CalendarControl | null {
  const { events, street } = c;
  const { clock } = street;
  if (!isOn('calendar') || !clock) return null;
  const all = c.list ?? loadEvents();
  const asking = all.filter((e) => e.weather);
  const parts = new Map<string, EventPart>();
  /** By part: it shows one event at a time. */
  const going = new Map<string, Going>();
  const first = numberOf(FIRST_DAY)!;
  /** The clock stands until he is at this event, or so many seconds of play are over. */
  let waiting: { event: Dated; left: number } | null = null;
  let told = '';
  let shown = '';

  const now = (): { day: number; hour: number } => {
    const d = clock.date();
    return { day: dayNumber(d.year, d.month, d.day), hour: d.hour + d.minute / 60 };
  };
  const find = (id: string): Dated | null => all.find((e) => e.id === id && parts.has(e.part)) ?? null;
  const near = (e: Dated): boolean => {
    const p = c.position();
    return Math.hypot(p.x - e.place[0], p.z - e.place[1]) < e.radius;
  };

  function guard(part: string, what: () => void): void {
    try {
      what();
    } catch (err) {
      console.error(`event part "${part}" failed and is off`, err);
      parts.delete(part);
      going.delete(part);
    }
  }

  function endAll(): void {
    for (const [part, g] of [...going]) {
      going.delete(part);
      guard(part, () => g.part.end());
    }
  }

  /** How fast the clock goes so that the event lasts its `minutes`; never faster than always. */
  function paceOf(e: Dated, day: number): number {
    const from = (day - clock!.first) * 24;
    const usual = clock!.secondsFor(from + e.hours[1]) - clock!.secondsFor(from + e.hours[0]);
    return Math.min(1, usual / Math.max(1, e.minutes * 60));
  }

  function look(dt: number): void {
    const { day, hour } = now();
    for (const [name, part] of [...parts]) {
      let [event, at] = [null as Dated | null, null as ReturnType<typeof runAt>];
      for (const e of all) {
        const r = e.part === name ? runAt(e, day, hour) : null;
        // of two that overlap the one that is open counts
        if (r && (!at || (r.phase === 'on' && at.phase !== 'on'))) [event, at] = [e, r];
      }
      const was = going.get(name);
      if (was && (!event || was.run.event !== event || was.number !== at!.day)) {
        going.delete(name);
        guard(name, () => was.part.end());
      }
      if (!event || !at || !parts.has(name)) continue;
      let g = going.get(name);
      const fresh = !g;
      if (!g) going.set(name, (g = { part, number: at.day, pace: paceOf(event, at.day), run: { event, day: dayOf(at.day), hour: at.hour, phase: at.phase, share: 0, here: false } }));
      const { run } = g;
      run.hour = at.hour;
      run.phase = at.phase;
      run.share = Math.max(0, Math.min(1, (at.hour - event.hours[0]) / (event.hours[1] - event.hours[0])));
      run.here = near(event);
      if (fresh) guard(name, () => part.begin(run));
      guard(name, () => going.has(name) && part.update?.(dt, run));
    }
  }

  function say(): void {
    const today = now().day;
    const day = dayOf(today);
    if (day !== told) {
      told = day;
      events.emit('calendar.day', { day, season: seasonOfDay(today), jumped: false });
    }
    const stamp = marks().map((m) => m.id).join();
    if (stamp !== shown) {
      shown = stamp;
      c.tellMarks();
    }
  }

  const marks = (): GameEvents['map.marks']['marks'] => {
    const { day, hour } = now();
    return all.filter((e) => parts.has(e.part) && (e.days.length > 0 && (runAt(e, day, hour) !== null || (nextDay(e.days, day) === day && hour < e.hours[1]))))
      .map((e) => ({ id: `event-${e.id}`, kind: 'event' as const, name: `${e.title}, ${clockHour(e.hours[0])} Uhr`, x: e.place[0], z: e.place[1] }));
  };

  function move(day: number, hour?: number): void {
    endAll();
    waiting = null;
    clock!.rate = 1;
    street.goTo(day, hour ?? now().hour);
    told = dayOf(day);
    events.emit('calendar.day', { day: told, season: seasonOfDay(day), jumped: true });
    c.commit();
  }

  const calendar: CalendarControl = {
    date: () => clock.date(),
    today: () => dayOf(now().day),
    season: () => seasonOfDay(now().day),
    events: () =>
      all.filter((e) => parts.has(e.part)).flatMap((e) => {
        const next = dayFor(e, now().day, first);
        return next === null ? [] : [{ ...e, next: dayOf(next) }];
      }).sort((a, b) => a.next.localeCompare(b.next)),
    run: (id) => [...going.values()].find((g) => g.run.event.id === id)?.run ?? null,
    isOn: (id) => calendar.run(id)?.phase === 'on',
    isToday(id) {
      const e = find(id);
      const { day } = now();
      return !!e && nextDay(e.days, day) === day;
    },
    // an event that cannot be shown changes no weather
    sky: (n) => skyOf(asking.filter((e) => parts.has(e.part)), clock.first + n),
    goTo(day, hour) {
      const n = numberOf(day);
      if (n === null || n < first || n > lastDay(now().day)) return 'Diesen Tag kennt der Kalender nicht.';
      const why = street.bound();
      if (why) return why;
      move(n, hour);
      return null;
    },
    goToSeason: (season) => calendar.goTo(dayOf(nextDay([SEASON_DAY[season]], now().day + 1)!)),
    visit(id) {
      const e = find(id);
      const today = now();
      // today's is gone when it has ended: then the next one
      const over = !!e && nextDay(e.days, today.day) === today.day && today.hour >= e.hours[1];
      const day = e ? dayFor(e, today.day + (over ? 1 : 0), first) : null;
      if (!e || day === null) return 'Davon weiß gerade niemand etwas.';
      const why = street.bound();
      if (why) return why;
      const hour = e.hours[0] - ARRIVE;
      move(hour < 0 ? day - 1 : day, (hour + 24) % 24);
      if (!near(e)) waiting = { event: e, left: WAITS * 60 };
      uncoverAt(e.place[0], e.place[1], c.save);
      events.emit('waypoint.ask', { x: e.place[0], z: e.place[1] });
      return null;
    },
    offer(id) {
      const e = calendar.events().find((o) => o.id === id);
      if (!e) return false;
      if (calendar.run(id)) {
        events.emit('waypoint.ask', { x: e.place[0], z: e.place[1] });
        events.emit('toast', { text: `${e.title}: Das ist heute. Der Wegpunkt ist gesetzt.` });
        return true;
      }
      return c.openList({
        id: 'event-offer', title: e.title, note: `${longDay(e.next)}, ${clockHour(e.hours[0])} Uhr. ${e.text}`,
        rows: () => [
          {
            id: 'event-go', label: 'Zu diesem Tag springen', detail: 'Datum ändern und Wegpunkt setzen; angefangen wird erst, wenn du da bist', enabled: street.bound() === null, ...(street.bound() && { reason: street.bound()! }),
            run() {
              c.closeList();
              events.emit('screen.dip', {});
              const why = calendar.visit(id);
              events.emit('toast', { text: why ?? `${longDay(calendar.today())}. Der Wegpunkt führt dich hin.` });
            },
          },
          { id: 'event-later', label: 'Später', detail: '', enabled: true, run: c.closeList },
        ],
      });
    },
    register(name, part) {
      parts.set(name, part);
      return () => {
        const g = going.get(name);
        going.delete(name);
        parts.delete(name);
        g?.part.end();
      };
    },
    update(dt) {
      if (waiting && (near(waiting.event) || (waiting.left -= dt) <= 0)) waiting = null;
      look(dt);
      const pace = [...going.values()].filter((g) => g.run.phase === 'on' && g.run.here).map((g) => g.pace);
      clock.rate = waiting ? 0 : Math.min(1, ...pace);
      say();
    },
    draw() {
      for (const [name, g] of [...going]) guard(name, () => g.part.draw?.());
    },
    marks,
    force: (day, hour) => {
      const n = numberOf(day);
      if (n !== null) move(n, hour);
    },
    debugState: () => ({ today: calendar.today(), season: calendar.season(), shift: clock.shift, rate: clock.rate, waiting: waiting?.event.id ?? null, parts: [...parts.keys()], events: calendar.events().map((e) => [e.id, e.next]), going: [...going.values()].map(({ run }) => ({ id: run.event.id, day: run.day, hour: run.hour, phase: run.phase, share: run.share, here: run.here })) }),
  };
  return calendar;
}

/** 20 → "20", 11.183 → "11:11". */
function clockHour(h: number): string {
  const m = Math.round((h % 24) * 60);
  return m % 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}` : String(m / 60);
}
