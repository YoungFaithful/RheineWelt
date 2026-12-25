// The rules of the world's sounds: steps by ground and pace, the pretended gearbox, the engine's mix.
import { describe, expect, it } from 'vitest';
import { Gearbox, Stride, Variants, crashKind, engineFamily, engineMix, slide, squeals, stepFamily, tyreLoop } from '../../src/audio/world/rules';

const PACK = new Set(['step_asphalt_walk', 'step_asphalt_run', 'step_paving_walk', 'step_paving_run', 'step_gravel_walk', 'step_gravel_run', 'step_grass_walk', 'step_grass_run', 'step_forest_floor_walk', 'step_wood_walk', 'step_wood_run']);
const has = (f: string): boolean => PACK.has(f);

describe('steps', () => {
  it('follow the ground and the pace', () => {
    expect(stepFamily('asphalt', 1.4, has)).toBe('step_asphalt_walk');
    expect(stepFamily('paved', 5.8, has)).toBe('step_paving_run');
    expect(stepFamily('lawn', 1.4, has)).toBe('step_grass_walk');
    expect(stepFamily('meadow', 4, has)).toBe('step_grass_run');
    expect(stepFamily('ballast', 1, has)).toBe('step_gravel_walk');
    expect(stepFamily('building', 1, has)).toBe('step_wood_walk');
    expect(stepFamily('something new', 1, has)).toBe('step_asphalt_walk');
  });

  it('fall back to walking steps where the pack has no running ones, and are silent in water', () => {
    expect(stepFamily('forest_floor', 5, has)).toBe('step_forest_floor_walk');
    expect(stepFamily('water', 1, has)).toBeNull();
  });

  it('fall every 0.75 m walking and every 1.1 m running, and not in the air or standing', () => {
    const count = (speed: number, seconds: number, grounded = true): number => {
      const s = new Stride();
      let n = 0;
      for (let t = 0; t < seconds; t += 1 / 60) n += s.step(speed / 60, speed, grounded);
      return n;
    };
    expect(count(1.4, 10)).toBeGreaterThanOrEqual(18);
    expect(count(1.4, 10)).toBeLessThanOrEqual(20);
    expect(count(5.8, 10)).toBeGreaterThanOrEqual(52);
    expect(count(5.8, 10)).toBeLessThanOrEqual(54);
    expect(count(5.8, 10) / 10, 'never more than 12 steps a second').toBeLessThan(12);
    expect(count(1.4, 10, false)).toBe(0);
    expect(count(0.1, 10)).toBe(0);
  });

  it('the first step comes soon after setting off', () => {
    const s = new Stride();
    s.step(0, 0, true);
    let way = 0;
    while (!s.step(1.4 / 60, 1.4, true)) way += 1.4 / 60;
    expect(way).toBeLessThan(0.4);
  });

  it('never play the same variant twice running', () => {
    let seed = 7;
    const v = new Variants(() => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646);
    let last = -1;
    const seen = new Set<number>();
    for (let i = 0; i < 300; i++) {
      const n = v.pick('step', 7);
      expect(n).not.toBe(last);
      expect(n).toBeGreaterThanOrEqual(0);
      expect(n).toBeLessThan(7);
      seen.add(n);
      last = n;
    }
    expect(seen.size).toBe(7);
    expect(v.pick('single', 1)).toBe(0);
  });
});

describe('engine', () => {
  const drive = (box: Gearbox, v: number, seconds: number, throttle = 1, max = 54): void => {
    for (let t = 0; t < seconds; t += 1 / 60) box.step(1 / 60, v, max, throttle);
  };

  it('idles when standing and stays within the recorded revs at any speed', () => {
    const box = new Gearbox(1030, 4500);
    drive(box, 0, 2, 0);
    expect(box.rpm).toBeCloseTo(1030, -1);
    for (let v = 0; v <= 70; v += 0.5) {
      drive(box, v, 0.5);
      expect(box.rpm).toBeGreaterThanOrEqual(1000);
      expect(box.rpm).toBeLessThanOrEqual(4500);
    }
    expect(box.gear).toBe(4);
  });

  it('revs climb within a gear and drop at the shift', () => {
    const box = new Gearbox(1030, 4500);
    const max = 54;
    let shifts = 0;
    let drops = 0;
    let gear = 0;
    let before = box.rpm;
    let peak = 0;
    for (let v = 0; v < max; v += max / (60 * 25)) {
      box.step(1 / 60, v, max, 1); // 25 s from 0 to top
      if (box.gear !== gear) {
        shifts++;
        gear = box.gear;
        peak = before;
      }
      if (peak && box.rpm < peak - 500) {
        drops++;
        peak = 0;
      }
      before = box.rpm;
    }
    expect(shifts).toBe(4);
    expect(drops).toBe(4);
  });

  it('does not hunt between two gears at a shift point', () => {
    const box = new Gearbox(1030, 4500);
    drive(box, 54 * 0.2, 3);
    let shifts = 0;
    let gear = box.gear;
    for (let t = 0; t < 20; t += 1 / 60) {
      box.step(1 / 60, 54 * (0.26 + 0.01 * Math.sin(t * 5)), 54, 0.5);
      if (box.gear !== gear) shifts++;
      gear = box.gear;
    }
    expect(shifts).toBeLessThanOrEqual(1);
  });

  it('throttle raises the revs at the same speed', () => {
    const a = new Gearbox(1030, 4500);
    const b = new Gearbox(1030, 4500);
    drive(a, 20, 4, 0);
    drive(b, 20, 4, 1);
    expect(b.rpm - a.rpm).toBeCloseTo(450, -1);
  });

  it('mixes the two loops around the revs at equal power and pitches every loop to the revs', () => {
    const recorded = [1030, 1500, 2640, 4500];
    for (const rpm of [800, 1030, 1200, 1500, 2000, 2640, 3500, 4500, 5000]) {
      const mix = engineMix(rpm, recorded);
      expect(mix.reduce((s, m) => s + m.gain ** 2, 0)).toBeCloseTo(1, 5);
      expect(mix.filter((m) => m.gain > 0.001).length).toBeLessThanOrEqual(2);
    }
    const mix = engineMix(2000, recorded);
    expect(mix[0]!.gain).toBe(0);
    expect(mix[3]!.gain).toBe(0);
    expect(mix[1]!.rate).toBeCloseTo(2000 / 1500, 5);
    expect(mix[2]!.rate).toBeCloseTo(2000 / 2640, 5);
    expect(engineMix(1500, recorded)[1]!.gain).toBeCloseTo(1, 5);
  });

  it('knows the engine of each car', () => {
    expect(engineFamily('hatch')).toBe('engine_small_petrol');
    expect(engineFamily('estate')).toBe('engine_large_petrol');
    expect(engineFamily('sport')).toBe('engine_large_petrol');
  });
});

describe('tyres', () => {
  it('have a loop for every ground a car can be on, and squeal only on hard ground', () => {
    expect(tyreLoop('asphalt')?.loop).toBe('tyre_asphalt');
    expect(tyreLoop('gravel')?.loop).toBe('tyre_gravel');
    expect(tyreLoop('lawn')?.loop).toBe('tyre_grass');
    expect(tyreLoop('soil')).toEqual({ loop: 'tyre_gravel', gain: 0.5 });
    expect(tyreLoop('water')).toBeNull();
    expect(squeals('asphalt')).toBe(true);
    expect(squeals('paved')).toBe(true);
    expect(squeals('gravel')).toBe(false);
    expect(squeals('lawn')).toBe(false);
  });

  it('slide with the handbrake at speed, with the tail out, and with spinning wheels — not when rolling or standing', () => {
    expect(slide(20, 0, 0, 0)).toBe(0);
    expect(slide(20, 0, 0.1, 1)).toBe(0);
    expect(slide(0.5, 1, 0, 0)).toBe(0); // handbrake when parked
    expect(slide(15, 1, 0, 0)).toBe(1);
    expect(slide(4, 1, 0, 0)).toBeCloseTo(0.5, 5);
    expect(slide(15, 0, 0.3, 0)).toBeGreaterThan(0.5);
    expect(slide(3, 0, 0, 5)).toBeGreaterThan(0.6);
  });

  it('crashes are sorted by the speed lost', () => {
    expect(crashKind(1)).toBeNull();
    expect(crashKind(3)).toBe('crash_light');
    expect(crashKind(6)).toBe('crash_medium');
    expect(crashKind(12)).toBe('crash_hard');
  });
});

describe('credits', () => {
  it('takes the credit lines out of the list that ships with the sounds', async () => {
    const { creditLines } = await import('../../src/ui/sound-credits');
    const lines = creditLines(
      '# Sound credits\n\nText.\n\n## Freesound\n\n- "Horn.wav" by somebody ( https://freesound.org/s/54187/ ) licensed under CCBY 3.0 ( https://creativecommons.org/licenses/by/3.0/ ), modified\n- "A (b).opus" by X ( https://commons.wikimedia.org/wiki/File:A_(b).opus ) licensed under CC BY 4.0 ( https://creativecommons.org/licenses/by/4.0/ ), modified\n\n## Own work\n\nSynthesised.\n',
    );
    expect(lines).toEqual([
      '"Horn.wav" by somebody (https://freesound.org/s/54187/) licensed under CCBY 3.0 (https://creativecommons.org/licenses/by/3.0/), modified',
      '"A (b).opus" by X (https://commons.wikimedia.org/wiki/File:A_(b).opus) licensed under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/), modified',
    ]);
  });
});
