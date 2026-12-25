// The gearbox one hears and the tyres in a slide (src/audio/world/rules.ts).
import { describe, expect, it } from 'vitest';
import { DrivenGearbox, SHIFT, slideSound } from '../../src/audio/world/rules';

const DT = 1 / 60;
const TOP = 54;
/** From 0 to `share` of the top speed in `seconds`; the speeds (share) at which it shifted up. */
function pullAway(gas: number, share = 1, seconds = 25): number[] {
  const box = new DrivenGearbox(1000, 4500);
  const at: number[] = [];
  for (let t = 0; t < seconds; t += DT) {
    const s = (t / seconds) * share;
    box.step(DT, s * TOP, TOP, gas);
    if (box.shifted > 0) at.push(s);
    expect(box.rpm).toBeGreaterThanOrEqual(999);
    expect(box.rpm).toBeLessThanOrEqual(4500);
  }
  return at;
}

describe('the gearbox one hears', () => {
  it('goes through all gears, later under full gas than with a light foot', () => {
    const [full, light] = [pullAway(1), pullAway(0.2)];
    expect(full.length).toBe(5);
    expect(light.length).toBe(5);
    full.forEach((s, i) => expect(s).toBeGreaterThan(light[i]!));
  });
  it('every change is a gap in the pull, and the revs drop', () => {
    const box = new DrivenGearbox(1000, 4500);
    let [gap, before, t] = [0, 0, 0];
    for (; box.gear === 0; t += DT) (before = box.rpm), box.step(DT, t * 4, TOP, 1);
    for (let i = 0; i < 30; i++) (gap += box.pull ? 0 : DT), box.step(DT, t * 4, TOP, 1);
    expect(gap).toBeCloseTo(SHIFT.cutUp, 1);
    expect(box.rpm).toBeLessThan(before - 700);
  });
  it('does not hunt: steady speeds hold their gear, and a tapped key does not shift at every tap', () => {
    for (let s = 0.05; s < 1; s += 0.05) {
      const box = new DrivenGearbox(1000, 4500);
      let late = 0;
      for (let t = 0; t < 20; t += DT) if ((box.step(DT, s * TOP, TOP, t % 0.6 < 0.3 ? 1 : 0), box.shifted) && t > 8) late++;
      expect(late, `at ${s}`).toBeLessThanOrEqual(1);
    }
  });
  it('comes back down to first when it stops', () => {
    const box = new DrivenGearbox(1000, 4500);
    for (let v = 40; v > 0; v -= 8 * DT) box.step(DT, v, TOP, 0);
    for (let t = 0; t < 4; t += DT) box.step(DT, 0, TOP, 0);
    expect(box.gear).toBe(0);
    expect(box.rpm).toBeCloseTo(1000, -1);
  });
});

it('tyres rub first and squeal later, and hardly squeal in the wet', () => {
  expect(slideSound(0, 20, 1, false)).toMatchObject({ scrub: 0, squeal: 0 });
  expect(slideSound(0.2, 20, 1, false).scrub).toBeGreaterThan(0.1);
  expect(slideSound(0.2, 20, 1, false).squeal).toBe(0);
  expect(slideSound(1, 20, 1, false).squeal).toBe(1);
  expect(slideSound(1, 20, 1, true).squeal).toBeLessThan(0.4);
  expect(slideSound(1, 40, 1, false).rate).toBeGreaterThan(slideSound(1, 5, 1, false).rate);
});
