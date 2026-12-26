// The weather's rules: forecast by day and season, order and pace of a change, ground, grip, sight.
import { describe, expect, it } from 'vitest';
import { Forecast, dateOf, seasonOf, snowChance } from '../../src/world/weather/forecast';
import { fillHollows } from '../../src/world/weather/hollows';
import { WeatherSim, type WeatherValues } from '../../src/world/weather/sim';
import { STATES, WEATHER_STATES, gripFactor, type WeatherState } from '../../src/world/weather/states';
import { peopleHint, sightFactor, soundWish } from '../../src/world/weather/wishes';

const run = (s: WeatherSim, seconds: number, each?: (t: number) => void): void => {
  for (let t = 0; t < seconds; t += 0.25) {
    s.step(0.25);
    each?.(t);
  }
};
const settled = (state: WeatherState): WeatherSim => {
  const s = new WeatherSim(() => 0.5);
  s.set(state, true);
  return s;
};

describe('forecast', () => {
  const start = { month: 12, date: 20 };

  it('is the same for the same seed and different for another', () => {
    const days = (seed: number): string => JSON.stringify(Array.from({ length: 30 }, (_, n) => new Forecast(seed, start).day(n)));
    expect(days(4)).toBe(days(4));
    expect(days(4)).not.toBe(days(5));
  });

  it('counts dates over the end of the year', () => {
    expect(dateOf(start, 4)).toEqual({ month: 12, date: 24 });
    expect(dateOf(start, 12)).toEqual({ month: 1, date: 1 });
    expect(seasonOf(1)).toBe('winter');
    expect(seasonOf(10)).toBe('autumn');
  });

  it('begins clear, and snow is certain on Christmas Eve', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const f = new Forecast(seed, start);
      expect(f.stateAt(15)).toBe('clear');
      expect(f.day(4).spells.some((s) => s.state === 'snow'), `seed ${seed}`).toBe(true);
    }
    for (let d = 15; d < 24; d++) expect(snowChance(12, d + 1)).toBeGreaterThan(snowChance(12, d));
  });

  it('keeps to the season over whole years', () => {
    const count: Record<string, Record<string, number>> = {};
    for (let seed = 1; seed <= 6; seed++) {
      const f = new Forecast(seed, { month: 1, date: 1 });
      for (let n = 0; n < 365; n++) {
        const d = f.day(n);
        expect(d.spells[0]!.from).toBe(0);
        d.spells.forEach((s, i) => {
          if (i) expect(s.from).toBeGreaterThan(d.spells[i - 1]!.from);
          expect(s.from).toBeLessThan(24);
          if (s.state === 'fog') expect(s.from).toBeLessThan(7);
          (count[d.season] ??= {})[s.state] = (count[d.season]![s.state] ?? 0) + 1;
        });
        expect(d.high).toBeGreaterThan(d.low);
        if (d.spells.some((s) => s.state === 'snow')) expect(d.high).toBeLessThan(1);
        expect(f.text(n)).toMatch(/Grad\.$/);
      }
    }
    expect(count.winter!.snow).toBeGreaterThan(50);
    expect(count.winter!.storm ?? 0).toBe(0);
    for (const s of ['spring', 'summer', 'autumn']) expect(count[s]!.snow ?? 0).toBe(0);
    expect(count.summer!.storm).toBeGreaterThan(count.autumn!.storm ?? 0);
    expect(count.autumn!.fog).toBeGreaterThan(count.summer!.fog ?? 0);
  });

  it('never jumps from a blue sky into rain', () => {
    const wet = (s: WeatherState): boolean => STATES[s].rain + STATES[s].snow > 0;
    for (let seed = 1; seed <= 5; seed++) {
      const f = new Forecast(seed, start);
      let last: WeatherState = 'clear';
      for (let h = 0; h < 24 * 120; h += 0.25) {
        const s = f.stateAt(h);
        if (wet(s) && s !== last) expect(wet(last) || last === 'overcast', `${last} -> ${s} at hour ${h}`).toBe(true);
        last = s;
      }
    }
  });

  it('air is coldest in the early morning and warmest in the afternoon', () => {
    const f = new Forecast(3, start);
    expect(f.airAt(29)).toBeCloseTo(f.day(1).low, 5);
    expect(f.airAt(39)).toBeCloseTo(f.day(1).high, 5);
  });
});

describe('a mild winter on the lower Rhine', () => {
  const start = { month: 12, date: 25, mild: true };
  const share: Record<string, number> = {};
  let wet = 0;
  let all = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const f = new Forecast(seed, start);
    const sim = new WeatherSim(() => 0.5);
    sim.set('fair', true);
    sim.now.wet = 0.45;
    sim.drying = 0.09; // MILD_DRYING
    for (let h = 14; h < 24 * 7; h += 0.25) {
      const s = f.stateAt(h);
      share[s] = (share[s] ?? 0) + 1;
      sim.airTarget = f.airAt(h);
      if (s !== sim.state) sim.set(s);
      for (let i = 0; i < 38; i++) sim.step(0.5); // a day is half an hour of play
      if (sim.now.wet > 0.15) wet++;
      all++;
    }
  }
  const of = (...s: string[]): number => s.reduce((sum, k) => sum + (share[k] ?? 0), 0) / all;

  it('is grey more often than not, with drizzle, rain, mist and few clear days, and has no snow and no thunder', () => {
    expect(of('snow', 'storm')).toBe(0);
    expect(of('overcast', 'fair', 'clearing')).toBeGreaterThan(0.5);
    expect(of('drizzle', 'rain')).toBeGreaterThan(0.15);
    expect(of('clear')).toBeGreaterThan(0.04);
    expect(of('clear')).toBeLessThan(0.15);
    expect(of('fog')).toBeGreaterThan(0.03);
    expect(new Forecast(3, start).stateAt(14)).toBe('fair');
  });
  it('leaves the roads wet more often than dry', () => expect(wet / all).toBeGreaterThan(0.52));
});

describe('puddles that grow (switch `puddlesGrow`)', () => {
  const after = (s: WeatherSim, seconds: number): number => {
    for (let i = 0; i < seconds * 2; i++) s.step(0.5);
    return s.now.puddles;
  };
  it('rise over minutes of rain and shrink slowly afterwards', () => {
    const s = settled('overcast');
    s.grows = true;
    s.set('rain');
    const [three, six, twelve] = [after(s, 180), after(s, 180), after(s, 360)];
    expect(three).toBeGreaterThan(0.1);
    expect(three).toBeLessThan(0.45);
    expect(six).toBeGreaterThan(three + 0.2);
    expect(twelve).toBe(1);
    s.set('overcast');
    expect(after(s, 300)).toBeGreaterThan(0.5);
    expect(after(s, 1500)).toBe(0);
  });
});

describe('change of weather', () => {
  it('goes wind, cloud, light, drops, wet ground, puddles', () => {
    const s = settled('clear');
    s.set('rain');
    const at: Record<string, number> = {};
    run(s, 400, (t) => {
      const v = s.now;
      if (v.grey > 0.3) at.cloud ??= t;
      if (v.sun < 0.5) at.light ??= t;
      if (v.rain > 0.1) at.drops ??= t;
      if (v.wet > 0.5) at.wet ??= t;
      if (v.puddles > 0.5) at.puddles ??= t;
    });
    expect(at.cloud).toBeLessThan(at.light!);
    expect(at.light).toBeLessThan(at.drops!);
    expect(at.drops).toBeLessThan(at.wet!);
    expect(at.wet).toBeLessThan(at.puddles!);
    expect(at.drops, 'minutes, not a switch').toBeGreaterThan(30);
  });

  it('puddles outlast the wet road, and everything dries in the end', () => {
    const s = settled('rain');
    s.set('clear');
    let dryRoad = 0;
    let dryAll = 0;
    run(s, 1500, (t) => {
      if (!dryRoad && s.now.wet < 0.02) dryRoad = t;
      if (!dryAll && s.now.puddles < 0.02) dryAll = t;
    });
    expect(dryRoad).toBeGreaterThan(60);
    expect(dryAll).toBeGreaterThan(dryRoad);
  });

  it('no value jumps within a picture', () => {
    const s = settled('clear');
    const span: Partial<Record<keyof WeatherValues, number>> = { cloud: 1, grey: 1, dense: 1, sun: 1, rain: 1, snow: 1, wet: 1, puddles: 1, snowCover: 1, mist: 1, wind: 15 };
    for (const state of [...WEATHER_STATES, 'clear'] as WeatherState[]) {
      s.set(state);
      for (let i = 0; i < 60 * 40; i++) {
        const before = { ...s.now };
        s.step(1 / 60);
        for (const [k, r] of Object.entries(span)) expect(Math.abs(s.now[k as 'wet'] - before[k as 'wet']) / r, `${state} ${k}`).toBeLessThan(0.01);
        expect(Math.abs(1 / s.now.visibility - 1 / before.visibility) * 520, `${state} visibility`).toBeLessThan(0.01);
      }
    }
  });

  it('snow settles in frost and thaws into wet ground', () => {
    const s = settled('overcast');
    s.airTarget = -4;
    s.set('snow');
    run(s, 900);
    expect(s.now.snowCover).toBeGreaterThan(0.6);
    s.set('fair');
    s.airTarget = 5;
    let wettest = 0;
    run(s, 900, () => (wettest = Math.max(wettest, s.now.wet)));
    expect(s.now.snowCover).toBeLessThan(0.02);
    expect(wettest).toBeGreaterThan(0.5);
  });

  it('thunder follows the lightning by its distance, only in a storm', () => {
    const s = settled('storm');
    let n = 0;
    run(s, 300, () => {
      for (const k of s.strikes) {
        n++;
        expect(k.distance).toBeGreaterThanOrEqual(800);
        expect(k.delay).toBeCloseTo(k.distance / 340, 5);
      }
    });
    expect(n).toBeGreaterThan(5);
    const calm = settled('rain');
    run(calm, 300, () => expect(calm.strikes.length).toBe(0));
  });

  it('is the same after saving and loading in the middle of a change', () => {
    const s = settled('fair');
    s.set('storm');
    run(s, 55);
    const other = new WeatherSim(() => 0.5);
    expect(other.load(JSON.parse(JSON.stringify(s.save())))).toBe(true);
    expect(other.now).toEqual(s.now);
    expect(other.state).toBe('storm');
    expect(other.load({ state: 'hail', now: {} })).toBe(false);
    expect(other.load(null)).toBe(false);
  });
});

describe('what others read', () => {
  it('grip: dry > drizzle > rain > storm > snow', () => {
    const g = Object.fromEntries(WEATHER_STATES.map((s) => [s, gripFactor('asphalt', settled(s).now)])) as Record<WeatherState, number>;
    expect(g.clear).toBe(1);
    expect(g.drizzle).toBeLessThan(0.95);
    expect(g.rain).toBeLessThan(g.drizzle);
    expect(g.rain).toBeGreaterThan(0.68);
    expect(g.rain).toBeLessThan(0.82);
    expect(g.storm).toBeLessThan(g.rain);
    expect(g.snow).toBeLessThan(g.storm);
    expect(g.snow).toBeGreaterThan(0.35);
    expect(gripFactor('paved', settled('rain').now)).toBeLessThan(g.rain);
  });

  it('sight: fog halves it, a clear day takes nothing', () => {
    const at = (s: WeatherState, seen: number): number => sightFactor(settled(s).now, seen, 90);
    expect(at('clear', 13600)).toBe(1);
    expect(at('fog', 120)).toBeGreaterThan(0.35);
    expect(at('fog', 120)).toBeLessThan(0.6);
    expect(at('storm', 520)).toBeLessThan(at('rain', 1200));
  });

  it('people and sounds follow rain and snow', () => {
    const dry = peopleHint(settled('clear').now);
    const rain = peopleHint(settled('rain').now);
    expect(dry.umbrellas).toBe(0);
    expect(rain.umbrellas).toBeGreaterThan(0.4);
    expect(rain.hurry).toBeGreaterThan(1.1);
    const at = { roof: false, trees: false, inCar: false, season: 'winter' as const };
    expect(soundWish(settled('clear').now, at).beds).toEqual([]);
    expect(soundWish(settled('rain').now, at).beds.map((b) => b.id)).toContain('bed_rain_light');
    expect(soundWish(settled('snow').now, at).steps).toBe('step_snow');
    expect(soundWish(settled('rain').now, { ...at, roof: true }).beds[0]!.gain).toBeLessThan(soundWish(settled('rain').now, at).beds[0]!.gain);
  });
});

describe('hollows of the terrain', () => {
  const fill = (h: Float32Array, n: number): Float32Array => {
    const g = fillHollows(h, n);
    for (;;) {
      const r = g.next();
      if (r.done) return r.value;
    }
  };

  it('fills a pit to its lowest rim and leaves a slope dry', () => {
    const n = 40;
    const h = new Float32Array(n * n);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) h[y * n + x] = 40 + x * 0.02;
    expect(Math.max(...fill(h, n))).toBeLessThan(1e-4);
    h[20 * n + 20]! -= 0.1;
    const w = fill(h, n);
    expect(w[20 * n + 20]).toBeCloseTo(0.08, 4); // runs over to the lower side, 2 cm down
    expect(w[20 * n + 25]).toBeLessThan(1e-4);
  });
});

describe('the switch', () => {
  it('address first, then the switch; nonsense changes nothing', async () => {
    const { wantedWeather } = await import('../../src/world/weather');
    expect(wantedWeather('', false)).toBe('off');
    expect(wantedWeather('', true)).toBe('auto');
    expect(wantedWeather('?weather=snow', false)).toBe('snow');
    expect(wantedWeather('?weather=hagel', false)).toBe('off');
  });
});
