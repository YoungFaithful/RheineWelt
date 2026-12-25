// Van, lorries, bus: weight, braking distance, turning circle, body roll, the joint and clear heights.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics } from '../../../src/player/physics';
import { kindOf } from '../../../src/vehicles/kinds';
import { ArticulatedBus, REAR, type Tipper } from '../../../src/vehicles/truck';
import { worldDir } from '../helpers';
import { Ground, circle, kmh, push, stopsIn } from './ground';

beforeAll(initPhysics);

/** km/h, seconds to 50, metres to stop from 50, turning circle (middle of the body). */
const REAL: Record<string, { top: [number, number]; to50: [number, number]; stop: [number, number]; circle: [number, number] }> = {
  van: { top: [140, 155], to50: [3, 7], stop: [10, 17], circle: [7, 12] },
  lorry: { top: [93, 104], to50: [6, 13], stop: [16, 26], circle: [8, 16] },
  tipper: { top: [84, 94], to50: [6, 14], stop: [17, 28], circle: [8, 16] },
  bus: { top: [78, 88], to50: [8, 18], stop: [18, 32], circle: [9, 22] },
};

describe('heavy vehicles', () => {
  it.each(Object.keys(REAL))('%s: like a real one, and it does not fall over', (id) => {
    const g = new Ground();
    const c = g.make(id, 0, 5500);
    expect(c.wheelsOnGround()).toBe(4);
    expect(Math.abs(c.position().y - c.rideHeight), 'stands at its ride height').toBeLessThan(0.08);
    let to50 = 0;
    g.run(c, 150, { throttle: 1 }, (t) => void (kmh(c) >= 50 && !to50 && (to50 = t)));
    const top = kmh(c);
    let up = 1;
    let roll = 0;
    for (const steer of [1, -1]) {
      push(c, 60);
      g.run(c, 3, { throttle: 0.3, steer }, () => {
        up = Math.min(up, c.upY());
        roll = Math.max(roll, Math.abs(c.lean.roll));
      });
    }
    c.placeUpright(0, 0, 0);
    g.run(c, 1.5, null);
    const stop = stopsIn(g, c, 50);
    g.run(c, 2, { handbrake: true });
    const round = circle(g, c);
    console.log(`${id}: top ${top.toFixed(0)}, 0-50 ${to50.toFixed(1)} s, stops from 50 in ${stop.toFixed(1)} m, circle ${round.toFixed(1)} m, upright ${up.toFixed(3)}, body roll ${(roll * 57.3).toFixed(1)}°`);
    const r = REAL[id]!;
    for (const [v, [least, most]] of [[top, r.top], [to50, r.to50], [stop, r.stop], [round, r.circle]] as const) {
      expect(v).toBeGreaterThan(least);
      expect(v).toBeLessThan(most);
    }
    expect(up).toBeGreaterThan(0.95);
    expect(roll).toBeGreaterThan(0.02);
  });

  it('tipper: the bed goes up standing still only', () => {
    const g = new Ground();
    const c = g.make<Tipper>('tipper');
    g.run(c, 5, { extra: true });
    expect(c.bed).toBe(1);
    g.run(c, 6, { extra: true, throttle: 1 });
    expect(c.bed).toBeLessThan(0.3);
  });

  it('bus: the rear part follows, folds at most to its stop and comes straight again; reversing does not break it', () => {
    const g = new Ground();
    const c = g.make<ArticulatedBus>('bus', 0, 500);
    const gap = (): number => {
      const f = c.forward();
      const [p, r] = [c.position(), c.rear.translation()];
      const q = c.rear.rotation();
      const back = { x: 2 * (q.x * q.z + q.w * q.y), z: 1 - 2 * (q.x * q.x + q.y * q.y) };
      return Math.hypot(p.x - f.x * REAR.hitch - (r.x + back.x * REAR.joint), p.z - f.z * REAR.hitch - (r.z + back.z * REAR.joint));
    };
    let [fold, open] = [0, 0];
    const watch = (): void => {
      fold = Math.max(fold, Math.abs(c.folded()));
      open = Math.max(open, gap());
    };
    g.run(c, 14, { throttle: 0.5, steer: 1 }, watch);
    const inTurn = c.folded();
    g.run(c, 8, { throttle: 0.6 }, watch);
    expect(Math.abs(c.folded())).toBeLessThan(0.1);
    g.run(c, 5, { throttle: -1 }, watch);
    g.run(c, 12, { throttle: -1, steer: 0.8 }, watch);
    console.log(`bus: folded in the turn ${(inTurn * 57.3).toFixed(0)}°, at most ${(fold * 57.3).toFixed(0)}°, joint opens ${(open * 100).toFixed(1)} cm`);
    expect(Math.abs(inTurn)).toBeGreaterThan(0.2);
    expect(fold).toBeLessThan(REAR.fold + 0.15);
    expect(open).toBeLessThan(0.15);
    expect(c.upY()).toBeGreaterThan(0.97);
    expect(c.recoveries).toBe(0);
  });

  const file = join(worldDir(), 'bridges/crossings.json');
  it.skipIf(!existsSync(file))('the real clear heights decide who gets through', () => {
    const list = (JSON.parse(readFileSync(file, 'utf8')) as { crossings: { id: string; clearHeight?: number }[] }).crossings.filter((c) => typeof c.clearHeight === 'number');
    expect(list.length).toBeGreaterThan(3);
    const heights = [...new Set(list.map((c) => c.clearHeight!).filter((h) => h > 2.5 && h < 5))].sort((a, b) => a - b);
    const log: string[] = [];
    for (const id of ['van', 'lorry', 'tipper', 'bus']) {
      const need = kindOf(id).height;
      for (const h of heights) {
        if (Math.abs(h - need) < 0.08) continue; // a hand's breadth: the springs decide
        const g = new Ground();
        g.block(0, h + 1, 0, 8, 1, 3);
        const c = g.make(id, 0, 30);
        g.run(c, 14, { throttle: 0.6 }, () => c.position().z < -15);
        const through = c.position().z < -10;
        log.push(`${id} ${h} ${through ? 'ok' : 'stuck'}`);
        expect(through, `${id} (${need} m) under ${h} m`).toBe(h > need);
      }
    }
    console.log(log.join(', '));
  });
});
