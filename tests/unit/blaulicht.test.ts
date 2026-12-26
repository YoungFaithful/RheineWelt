// The rules of being chased, without a world.
import { describe, expect, it } from 'vitest';
import { consequences, DEEDS, FINES, hitSomething, Pursuit, RULES, STARS, witnessOf, type Look, type PursuitEvent, type Senses, type Stage, type Witness } from '../../src/game/blaulicht/rules';
import { Glimpse, inView, poorSight, sightRange } from '../../src/game/blaulicht/sight';
import { WeatherSim } from '../../src/world/weather/sim';
import { WEATHER_STATES, type WeatherState } from '../../src/world/weather/states';

const cop: Witness = { kind: 'police', id: 'streife', x: 0, z: 0 };
const window: Witness = { kind: 'window', id: 'fenster', x: 0, z: 0 };
const nobody: Senses = { x: 0, z: 0, inVehicle: false, aerger: 0, witnessDistance: 5, witnessSees: false, seen: false, coming: false, matches: false, slip: false, fleeing: false, held: false };

/** Runs `seconds` with the same senses, in steps of a tenth. */
function run(p: Pursuit, seconds: number, s: Partial<Senses> = {}): PursuitEvent[] {
  const out: PursuitEvent[] = [];
  for (let i = 0; i < Math.round(seconds * 10); i++) {
    p.update(0.1, { ...nobody, ...s });
    out.push(...p.take());
  }
  return out;
}
const chased = (stage: Stage): Pursuit => {
  const p = new Pursuit();
  p.deed('fahrzeugklau', nobody, cop);
  while (p.stage < stage) run(p, 1, { seen: true });
  p.take();
  return p;
};

describe('deeds and witnesses', () => {
  it('a hard landing hits nothing, a wall or a lamp is hit, a scrape is no matter', () => {
    expect((['crash', 'heavy'] as const).map((band) => hitSomething({ band, what: 'ground' }))).toEqual([false, false]);
    expect(['house', 'wall', 'lamp', 'car', 'tree'].every((what) => hitSomething({ band: 'crash', what }))).toBe(true);
    expect(hitSomething({ band: 'bump', what: 'car' })).toBe(false);
  });
  it('running into somebody: three stars at once, four before a patrol; a dented car brings none yet', () => {
    const victim: Witness = { kind: 'passerby', id: 'betroffen', x: 0, z: 0 };
    const [a, b, c] = [new Pursuit(), new Pursuit(), new Pursuit()];
    a.deed('mensch', nobody, victim);
    expect([a.phase, a.stage]).toEqual(['jagd', 3]);
    b.deed('mensch', nobody, cop);
    expect([b.phase, b.stage]).toEqual(['jagd', 4]);
    c.deed('blech', nobody, victim);
    expect(c.hud().stage).toBe(1);
  });
  it('running into somebody while they are after him: two more stars, five at most; another dent unseen adds none', () => {
    const victim: Witness = { kind: 'passerby', id: 'betroffen', x: 0, z: 0 };
    const p = chased(3);
    p.deed('blech', nobody, victim);
    expect(p.stage).toBe(3);
    p.deed('mensch', nobody, victim);
    expect(p.stage).toBe(5);
    p.deed('mensch', nobody, victim);
    expect(p.stage).toBe(5);
    const q = new Pursuit(3); // an arranged chase keeps its own limit
    q.deed('mensch', nobody, cop);
    expect(q.stage).toBe(3);
  });
  it('nobody saw it: nothing happens', () => {
    const p = new Pursuit();
    expect(p.deed('fahrzeugklau', nobody, null)).toBe(false);
    run(p, 60);
    expect([p.phase, p.stage]).toEqual(['ruhe', 0]);
  });

  it('takes the police first, then whoever phones soonest; behind a wall only noise counts', () => {
    const shop: Witness = { kind: 'shop', id: 's', x: 10, z: 0 };
    expect(witnessOf('blech', nobody, [window, shop, { ...cop, x: 50 }], () => true)?.kind).toBe('police');
    expect(witnessOf('blech', nobody, [window, shop], () => true)?.kind).toBe('shop');
    expect(witnessOf('blech', nobody, [window, shop, cop], () => false)?.kind, 'heard').toBe('shop');
    expect(witnessOf('schmiererei', nobody, [window, shop, cop], () => false)).toBeNull();
    expect(witnessOf('blech', nobody, [{ ...shop, x: 16 }], () => true), 'too far').toBeNull();
  });

  it('a neighbour phones after 20 s; the patrol goes to the place of the deed', () => {
    const p = new Pursuit();
    p.deed('blech', { x: 7, z: 9 }, window);
    expect(p.phase).toBe('zuruf');
    expect(run(p, 19.8, { witnessSees: true }).some((e) => e.type === 'dispatch')).toBe(false);
    const e = run(p, 0.4, { witnessSees: true, x: 300, z: 300 }).find((x) => x.type === 'dispatch');
    expect(e).toEqual({ type: 'dispatch', x: 7, z: 9 });
    expect(p.hud()).toEqual({ stage: 1, searching: true });
  });

  it('sorry within the time: no call, over at once', () => {
    const p = new Pursuit();
    p.deed('blech', nobody, window);
    run(p, 5, { witnessSees: true });
    expect(p.sorry()).toBe(true);
    expect(run(p, 60).some((e) => e.type === 'dispatch')).toBe(false);
    expect(p.phase).toBe('ruhe');
  });

  it('out of sight before the call is through: they look for somebody and find nobody', () => {
    const p = new Pursuit();
    p.deed('blech', nobody, window);
    run(p, 21, { x: 100, witnessDistance: 100 });
    expect(p.alarm?.known).toBe(false);
    run(p, 5, { x: 100, seen: true });
    expect(p.phase, 'a stranger 100 m away is nobody').toBe('unterwegs');
    expect(p.search!.x, 'and they look where it happened').toBe(0);
    run(p, STARS[1].search, { x: 100 });
    expect(p.phase).toBe('ruhe');
  });

  it('a shout ends 25 m away or after 10 s out of sight', () => {
    for (const s of [{ witnessDistance: 26, witnessSees: true }, { witnessDistance: 5 }]) {
      const p = new Pursuit();
      p.deed('krach', nobody, window);
      run(p, s.witnessDistance > 25 ? 0.2 : 10.3, s);
      expect(p.phase).toBe('ruhe');
    }
  });
});

describe('stage 2: quite normal', () => {
  const looked = (): Pursuit => {
    const p = new Pursuit();
    p.deed('auffaellig', nobody, cop);
    expect(p.hud().stage).toBe(2);
    return p;
  };
  it('15 s without a slip: they drive on, and do not come back at once', () => {
    const p = looked();
    p.note.see({ clothes: 'rot', vehicle: null, plate: null }, 10);
    run(p, 14.8, { seen: true });
    expect(p.phase).toBe('gucken');
    run(p, 0.4, { seen: true });
    expect(p.phase).toBe('ruhe');
    run(p, 5, { seen: true, matches: true });
    expect(p.phase).toBe('ruhe');
  });
  it('a slip costs 5 s, the third one means a chase', () => {
    const p = looked();
    run(p, 10, { seen: true });
    run(p, 0.1, { seen: true, slip: true });
    expect(p.calm).toBeCloseTo(5, 1);
    run(p, 1.6, { seen: true });
    run(p, 0.1, { seen: true, slip: true });
    expect(p.phase).toBe('gucken');
    run(p, 1.6, { seen: true });
    run(p, 0.1, { seen: true, slip: true });
    expect([p.phase, p.stage]).toEqual(['jagd', 3]);
  });
  it('running away: stage 3 at once', () => {
    const p = looked();
    run(p, 0.1, { seen: true, fleeing: true });
    expect([p.phase, p.stage]).toEqual(['jagd', 3]);
  });
  it('8 s out of sight: they search, longer than with one star; found again it is a look, not a chase', () => {
    const p = looked();
    run(p, 0.1, { seen: true });
    run(p, 8.2);
    expect([p.phase, p.stage, p.search!.total]).toEqual(['suche', 2, STARS[2].search]);
    run(p, 1, { seen: true });
    expect([p.phase, p.stage, p.search]).toEqual(['gucken', 2, null]);
    run(p, 8.2 + STARS[2].search);
    expect(p.phase).toBe('nachlauf');
  });
});

describe('one star: out of sight is enough', () => {
  /** A neighbour has phoned: they know the man and the place (0, 0). */
  const wanted = (deed: 'blech' | 'fahrzeugklau' = 'blech'): Pursuit => {
    const p = new Pursuit();
    p.deed(deed, nobody, window);
    run(p, 20.1, { witnessSees: true });
    expect([p.phase, p.stage, p.alarm!.known]).toEqual(['unterwegs', 1, true]);
    return p;
  };

  it('stands unseen in a yard near by: the time runs down, the star goes, nothing is left', () => {
    const p = wanted();
    p.note.see({ clothes: 'rot', vehicle: null, plate: null }, 10);
    run(p, STARS[1].search - 2, { x: 30 });
    expect([p.phase, p.hud().stage]).toEqual(['unterwegs', 1]);
    const e = run(p, 3, { x: 30 });
    expect([p.phase, p.hud().stage, p.search, p.note.empty]).toEqual(['ruhe', 0, null, true]);
    expect(e).toContainEqual({ type: 'escaped', from: 1, how: 'abgehängt' });
  });

  it('they know only where he was last seen, wherever he goes', () => {
    const p = wanted();
    run(p, 20, { x: 40, z: 25 });
    expect([p.search!.x, p.search!.z, p.search!.radius]).toEqual([0, 0, STARS[1].radius]);
  });

  it('a glimpse starts the search again from the new place', () => {
    const p = wanted();
    run(p, 60, { x: 50 });
    expect(p.search!.left).toBeCloseTo(STARS[1].search - 60, 0);
    run(p, 1, { x: 50, seen: true });
    expect([p.phase, p.search!.x, p.search!.left]).toEqual(['unterwegs', 50, STARS[1].search]);
    expect(p.hud().searching).toBe(false);
    run(p, 2, { x: 90 });
    expect([p.search!.x, p.hud().searching]).toEqual([50, true]);
  });

  it('three seconds in view: two stars, after a stolen car a chase; two glimpses are not added up', () => {
    const p = wanted();
    for (let i = 0; i < 4; i++) {
      run(p, 2, { seen: true });
      run(p, 1.5);
    }
    expect(p.phase).toBe('unterwegs');
    run(p, 3.1, { seen: true });
    expect([p.phase, p.stage, p.search]).toEqual(['gucken', 2, null]);
    const q = wanted('fahrzeugklau');
    run(q, 3.1, { seen: true });
    expect([q.phase, q.stage]).toEqual(['jagd', 3]);
  });

  it('a stranger who races past a patrol is somebody they look at from then on', () => {
    const p = wanted();
    p.alarm!.known = false;
    run(p, 1, { x: 100, seen: true });
    expect(p.search!.x).toBe(0);
    p.deed('auffaellig', { x: 100, z: 0 }, cop);
    run(p, 1, { x: 100, seen: true });
    expect([p.phase, p.search!.x]).toEqual(['unterwegs', 100]);
  });

  it('with a job they mind more: recognised in half the time, and two slips are enough', () => {
    const p = wanted();
    p.keen = 2;
    run(p, 1.7, { seen: true });
    expect(p.phase).toBe('gucken');
    run(p, 0.1, { seen: true, slip: true });
    run(p, 1.7, { seen: true });
    run(p, 0.1, { seen: true, slip: true });
    expect(p.phase).toBe('jagd');
    const [usual, fast] = [new Glimpse(), new Glimpse()];
    for (let i = 0; i < 6; i++) [usual.update(0.1, 1), fast.update(0.1, 1, 2)];
    expect([usual.seen, fast.seen]).toEqual([false, true]);
  });

  it('every star is harder than the one before', () => {
    const steps = [STARS[1], STARS[2], STARS[3], STARS[4], STARS[5]];
    for (const [i, s] of steps.slice(1).entries()) {
      const before = steps[i]!;
      expect(s.search).toBeGreaterThan(before.search);
      expect(s.radius).toBeGreaterThan(before.radius);
      expect(s.maxRadius).toBeGreaterThan(before.maxRadius);
      expect(s.cars).toBeGreaterThanOrEqual(before.cars);
    }
  });
});

describe('chase and search', () => {
  it('every 60 s in view one stage more, the helicopter for 120 s and once a day', () => {
    const p = chased(3);
    run(p, 58, { seen: true });
    expect(p.stage).toBe(3);
    run(p, 3, { seen: true });
    expect(p.stage).toBe(4);
    run(p, 61, { seen: true });
    expect(p.stage).toBe(5);
    run(p, 117, { seen: true });
    expect(p.stage).toBe(5);
    run(p, 4, { seen: true });
    expect(p.stage).toBe(4);
    run(p, 200, { seen: true });
    expect(p.stage, 'not twice').toBe(4);
  });

  it.each([[3, 0, 190], [3, 60, 210], [4, 0, 240], [5, 0, 300]] as const)('stage %i, Ärger %i: 5 s unseen, then a search of %i s', (stage, aerger, seconds) => {
    const p = chased(stage);
    p.aergerIsHot = aerger >= RULES.hot;
    run(p, 0.1, { seen: true });
    run(p, 4.7);
    expect(p.phase).toBe('jagd');
    expect(p.hud().searching, 'the lamps blink').toBe(true);
    run(p, 0.4);
    expect(p.phase).toBe('suche');
    expect(p.search!.total).toBe(seconds);
    run(p, seconds - 1);
    expect(p.phase).toBe('suche');
    run(p, 2);
    expect(p.phase).toBe('nachlauf');
    expect(p.hud().stage).toBe(0);
    const e = run(p, 31);
    expect(p.phase).toBe('ruhe');
    expect(e).toContainEqual({ type: 'escaped', from: stage, how: 'abgehängt' });
  });

  it('nobody loses the player while the first car is still on its way', () => {
    const p = new Pursuit();
    p.begin(3, 4);
    run(p, 40, { coming: true });
    expect([p.phase, p.hud().searching]).toEqual(['jagd', false]);
    run(p, 5.2);
    expect(p.phase).toBe('suche');
  });

  it('an arranged chase sets how bad it can get', () => {
    const p = new Pursuit();
    p.begin(3, 3);
    run(p, 200, { seen: true });
    expect(p.stage).toBe(3);
  });

  it('outside the circle the time runs a quarter faster; a noise inside moves the circle', () => {
    const p = chased(3);
    run(p, 5.2);
    run(p, 5, { x: 500 });
    expect(p.search!.total - p.search!.left).toBeCloseTo(5 * RULES.outsideFactor, 0);
    p.noise(500, 0);
    expect(p.search!.x, 'too far away to be heard').toBe(0);
    p.noise(20, 0);
    expect(p.search!.x).toBe(20);
  });

  it('seen again: the old stage; a second deed while they search: one more', () => {
    const p = chased(4);
    run(p, 5.2);
    run(p, 0.1, { seen: true });
    expect([p.phase, p.stage]).toEqual(['jagd', 4]);
    const q = chased(3);
    run(q, 5.2);
    q.deed('blech', { x: 90, z: 0 }, window);
    expect([q.phase, q.stage, q.search!.x]).toEqual(['suche', 4, 90]);
  });

  it('touching their car: one stage more, but not every moment', () => {
    const p = chased(3);
    p.contact();
    p.contact();
    expect(p.stage).toBe(4);
  });

  it('a new look only helps when they have lost you, and a deed in the 30 s after brings it back', () => {
    const p = chased(4);
    expect(p.vanish('neue Farbe')).toBe(false);
    run(p, 5.2);
    expect(p.vanish('neue Farbe')).toBe(true);
    expect(p.phase).toBe('nachlauf');
    p.deed('krach', nobody, window);
    expect([p.phase, p.stage]).toEqual(['suche', 4]);
  });

  it('is caught on foot after 1.5 s, in a vehicle after 3 s; a short grip is not enough', () => {
    for (const [inVehicle, seconds] of [[false, RULES.holdFoot], [true, RULES.holdCar]] as const) {
      const p = chased(3);
      expect(run(p, seconds - 0.2, { seen: true, held: true, inVehicle }).some((e) => e.type === 'caught')).toBe(false);
      expect(run(p, 0.4, { seen: true, held: true, inVehicle })).toContainEqual({ type: 'caught', stage: 3, gaveUp: false });
      expect(p.phase).toBe('ruhe');
      expect(p.note.empty).toBe(true);
    }
  });
});

describe('the note', () => {
  const blue: Look = { clothes: 'rote Jacke', vehicle: 'Kombi, nachtblau', plate: 'D-XY 1' };
  it('a car that was seen is known; another colour is not; the plate still is once they read it', () => {
    const p = new Pursuit();
    p.note.see(blue, 30);
    expect(p.note.matches(blue)).toBe(true);
    const green = { ...blue, vehicle: 'Kombi, tannengrün' };
    expect(p.note.matches(green)).toBe(false);
    p.note.see(blue, 10, 2.5);
    expect(p.note.matches(green)).toBe(true);
    expect(p.note.matches({ ...green, plate: 'D-AB 2' })).toBe(false);
  });
  it('clothes: seen within 25 m, struck by another jacket', () => {
    const p = new Pursuit();
    const foot = { ...blue, vehicle: null, plate: null };
    p.note.see(foot, 30);
    expect(p.note.matches(foot)).toBe(false);
    p.note.see(foot, 20);
    expect(p.note.matches(foot)).toBe(true);
    expect(p.note.matches({ ...foot, clothes: 'blaue Jacke' })).toBe(false);
  });
  it('who is on the note gets a look from every patrol; after half a day it is forgotten', () => {
    const p = new Pursuit();
    p.note.see(blue, 20);
    run(p, 0.1, { seen: true, matches: true });
    expect(p.phase).toBe('gucken');
    p.note.update(RULES.noteSeconds + 1);
    expect(p.note.empty).toBe(true);
  });
});

describe('caught', () => {
  it.each([[1, 0, 5], [2, 0, 5], [3, 1000, 20], [4, 2500, 20], [5, 5000, 20]] as const)('stage %i: %i cents, Ärger %i', (stage, fine, aerger) => {
    const c = consequences({ stage, balance: 100_000, inVehicle: false, gaveUp: false });
    expect([c.fine, c.aerger, c.towed, c.page]).toEqual([fine, aerger, false, null]);
  });
  it('never more than a fifth of the money, half for giving up', () => {
    expect(consequences({ stage: 4, balance: 3000, inVehicle: false, gaveUp: false }).fine).toBe(600);
    expect(consequences({ stage: 5, balance: 0, inVehicle: true, gaveUp: false }).fine).toBe(0);
    expect(consequences({ stage: 3, balance: 100_000, inVehicle: true, gaveUp: true })).toEqual({ fine: 500, aerger: 10, towed: false, page: 'Führerschein', parents: 'phone' });
  });
  it('in a vehicle: towed, a page, collected by the parents, and nothing else', () => {
    expect(consequences({ stage: 3, balance: 100_000, inVehicle: true, gaveUp: false })).toEqual({ fine: 1000, aerger: 25, towed: true, page: 'Führerschein', parents: 'collect' });
    expect(FINES).toEqual([0, 0, 0, 10, 25, 50]);
  });
  it('a job can cost more: a factor on the fine, and up to half of the money', () => {
    const o = { stage: 3 as const, inVehicle: true, gaveUp: false };
    expect(consequences({ ...o, balance: 100_000, fine: 4 }).fine).toBe(4000);
    expect(consequences({ ...o, balance: 5000, fine: 4 }).fine).toBe(2500);
    expect(consequences({ ...o, balance: 100_000, fine: 1 })).toEqual(consequences({ ...o, balance: 100_000 }));
  });
  it('no deed starts above stage 3', () => expect(Math.max(...Object.values(DEEDS).map((d) => d.stage))).toBe(3));
});

describe('sight', () => {
  const day = { night: false, bad: false };
  const at = (x: number, z: number) => ({ x, z, lit: false, parked: false });
  const eye = { x: 0, z: 0, heading: 0 }; // looks north
  it('a cone to the front, all round close up', () => {
    expect(inView(eye, 'car', at(0, -59), day)).toBeCloseTo(59 / 60);
    expect(inView(eye, 'car', at(0, -61), day)).toBeNull();
    expect(inView(eye, 'car', at(0, 20), day)).toBeNull();
    expect(inView(eye, 'car', at(0, 7), day)).not.toBeNull();
    expect(inView(eye, 'car', at(20, -20), day), '45° to the side').not.toBeNull();
    expect(inView(eye, 'car', at(20, -10), day), '63° to the side').toBeNull();
  });
  it('night, lights, fog and a parked car', () => {
    expect(sightRange('car', { night: true, bad: false }, at(0, 0))).toBe(35);
    expect(sightRange('car', { night: true, bad: false }, { lit: true, parked: false })).toBe(60);
    expect(sightRange('foot', { night: false, bad: true }, at(0, 0))).toBe(15);
    expect(sightRange('car', day, { lit: false, parked: true })).toBe(6);
  });
  /** What the weather reports (`getWeather`): rain, and haze and ground fog together. */
  const air = ({ now: v }: WeatherSim) => ({ rain: v.rain, visibility: 3 / (3 / v.visibility + (v.mist * v.mist * 3) / 130) });
  /** How often the answer changes while the weather runs on for so many seconds. */
  const changes = (sim: WeatherSim, seconds: number): number => {
    let [n, was] = [0, poorSight(air(sim))];
    for (let t = 0; t < seconds; t += 0.1) {
      sim.step(0.1);
      if (poorSight(air(sim)) !== was) [n, was] = [n + 1, !was];
    }
    return n;
  };
  it('fog and a downpour are poor sight, common rain and snow are not, however long they last', () => {
    const poor = WEATHER_STATES.filter((state) => {
      const sim = new WeatherSim();
      sim.set(state, true);
      expect(changes(sim, 1800), state).toBe(0);
      return poorSight(air(sim));
    });
    expect(poor).toEqual(['storm', 'fog']);
  });
  it('weather that turns by itself changes the sight once, without flicker', () => {
    // begun at other moments, because the rain swells and eases
    for (let start = 0; start < 60; start += 2.5) {
      for (const [from, to] of [['overcast', 'storm'], ['rain', 'storm'], ['clear', 'fog'], ['clear', 'storm']] as [WeatherState, WeatherState][]) {
        const sim = new WeatherSim();
        sim.set(from, true);
        changes(sim, start);
        sim.set(to);
        expect(changes(sim, 420), `${from} -> ${to} after ${start} s`).toBe(1);
        sim.set(from);
        expect(changes(sim, 420), `${to} -> ${from} after ${start} s`).toBe(1);
      }
    }
  });
  it('a glimpse is not a sighting: 0.4 s near, 1 s far', () => {
    for (const [share, t] of [[0, 0.4], [1, 1]] as const) {
      const g = new Glimpse();
      let s = 0;
      while (!g.update(0.05, share)) s += 0.05;
      expect(s + 0.05).toBeCloseTo(t, 1);
    }
  });
});
