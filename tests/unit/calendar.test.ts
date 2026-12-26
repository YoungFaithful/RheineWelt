// Days, seasons and the region's dated events (src/game/calendar/).
import { describe, expect, it } from 'vitest';
import { dayOf, nextDay, numberOf, seasonOfDay } from '../../src/game/calendar/dates';
import { dayFor, filled, loadEvents, problemsOf, runAt, skyOf, type TownEvent } from '../../src/game/calendar/events';
import { Forecast } from '../../src/world/weather/forecast';
import { STATES } from '../../src/world/weather/states';

const n = (day: string): number => numberOf(day)!;
const evening: TownEvent = { id: 'abend', title: 'Abend', text: 'Musik.', days: ['2006-01-14'], hours: [20, 25], place: [0, 0], part: 'evening' };

describe('days', () => {
  it('are read and written, and wrong ones refused', () => {
    expect(dayOf(n('2006-02-27'))).toBe('2006-02-27');
    for (const bad of ['2006-02-30', '2006-2-3', '11-11', '']) expect(numberOf(bad)).toBeNull();
  });
  it('have a season by whole months', () => {
    expect(['2005-12-01', '2006-02-28', '2006-03-01', '2006-07-15', '2006-11-30'].map((d) => seasonOfDay(n(d)))).toEqual(['winter', 'winter', 'spring', 'summer', 'autumn']);
  });
  it('come again every year when written without one', () => {
    expect(dayOf(nextDay(['11-11'], n('2005-12-25'))!)).toBe('2006-11-11');
    expect(nextDay(['2005-11-11'], n('2005-12-25'))).toBeNull();
  });
});

describe('an event', () => {
  const e = filled(evening);
  it('is set up before it opens, and lasts past midnight', () => {
    const day = n('2006-01-14');
    expect(runAt(e, day, 17.9)).toBeNull();
    expect(runAt(e, day, 18)?.phase).toBe('before');
    expect(runAt(e, day, 20)?.phase).toBe('on');
    expect(runAt(e, day + 1, 0.5)).toEqual({ day, hour: 24.5, phase: 'on' });
    expect(runAt(e, day + 1, 1.5)?.phase).toBe('after');
    expect(runAt(e, day + 1, 20)).toBeNull();
  });
  it('that is over is found again from the start of the range', () => {
    expect(dayOf(dayFor(e, n('2006-05-01'), n('2005-11-01'))!)).toBe('2006-01-14');
  });
  it('with mistakes in its file is refused, each named', () => {
    expect(problemsOf('abend', evening)).toEqual([]);
    expect(problemsOf('anders', { ...evening, days: ['2006-13-01'], hours: [20, 19] })).toHaveLength(3);
    expect(() => loadEvents({ '/x/abend.json': { ...evening, part: '' } })).toThrow(/field "part"/);
  });
  it('the files of the region fit', () => {
    expect(() => loadEvents()).not.toThrow();
  });
});

describe('the weather an event asks for', () => {
  const start = { month: 5, date: 27 };
  const first = n('2005-05-27');

  it('is refused when there is no such weather', () => {
    expect(problemsOf('abend', { ...evening, weather: 'sunny' as never })[0]).toMatch(/field "weather"/);
    expect(problemsOf('abend', { ...evening, weather: 'fair' })).toEqual([]);
  });

  it('keeps the Japan day dry from midnight until the fireworks are over, whatever the forecast draws', () => {
    const list = loadEvents();
    let wouldRain = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const own = new Forecast(seed, start);
      const f = new Forecast(seed, start, (d) => skyOf(list, first + d));
      for (let h = 24; h < 48.25; h += 0.25) {
        expect(STATES[f.stateAt(h)]).toMatchObject({ rain: 0, snow: 0, mist: 0 });
        expect(['clear', 'fair']).toContain(f.stateAt(h));
        if (STATES[own.stateAt(h)].rain > 0) wouldRain++;
      }
      expect(f.text(1)).toMatch(/^(Klarer Himmel|Heiter bis wolkig)\./);
      // the days around it stay as they were
      expect(f.day(0)).toEqual(own.day(0));
      expect(f.stateAt(49)).toBe(own.stateAt(49));
      expect(f.day(3)).toEqual(own.day(3));
    }
    expect(wouldRain).toBeGreaterThan(100);
  });

  it('is asked for on no other day', () => {
    const japan = loadEvents().filter((e) => e.id.startsWith('japan-tag'));
    expect(skyOf(japan, n('2005-05-28'))).toEqual({ state: 'clear', until: 24.25 });
    for (const day of ['2005-05-27', '2005-05-29', '2006-05-28']) expect(skyOf(japan, n(day))).toBeNull();
  });
});
