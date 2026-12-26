// Cutting the course: the points count only in their order and only when driven through; a skipped one has to be driven back to.
import { describe, expect, it } from 'vitest';
import { Line } from '../../../src/game/street/races/line';
import { Race, type RaceDef } from '../../../src/game/street/races/rules';

const def = (over: Partial<RaceDef> = {}): RaceDef => ({ id: 't', type: 'sprint', name: 'T', tier: 1, via: [], prize: 100, ...over });
/** Drives straight from corner to corner, 25 m/s, wherever the course is. */
function go(race: Race, way: readonly (readonly [number, number])[]) {
  const dt = 0.05;
  for (let i = 0; i + 1 < way.length; i++) {
    const [[ax, az], [bx, bz]] = [way[i]!, way[i + 1]!];
    const n = Math.ceil(Math.hypot(bx - ax, bz - az) / (25 * dt));
    for (let k = 1; k <= n; k++) {
      const over = race.update(dt, { x: ax + ((bx - ax) * k) / n, z: az + ((bz - az) * k) / n, speed: 25, slip: 0, riding: true, crashed: false }, []);
      if (over) return over;
    }
  }
  return null;
}
/** 1120 m northwards: points at 280, 560, 840 and the finish. */
const straight = (): Race => new Race(def(), new Line([{ x: 0, z: 0 }, { x: 0, z: -1120 }], false), []);

describe('cutting the course', () => {
  it('a point passed beside the road does not count when one comes back to the course behind it', () => {
    const race = straight();
    expect(go(race, [[0, 0], [0, -200], [40, -230], [40, -350], [0, -380], [0, -500]])).toBeNull();
    expect(race.next).toBe(0);
    expect(race.board({ x: 0, z: -500, speed: 25, slip: 0, riding: true, crashed: false }).note).toContain('ausgelassen');
  });
  it('the finish does not count while a point is missing', () => {
    const race = straight();
    expect(go(race, [[0, 0], [0, -200], [40, -230], [40, -350], [0, -380], [0, -1200]])).toBeNull();
    expect(race.next).toBe(0);
    expect(race.over).toBeNull();
  });
  it('driven back to, the point counts, and the race goes on from there', () => {
    const race = straight();
    go(race, [[0, 0], [0, -200], [40, -230], [40, -350], [0, -380], [0, -700], [0, -270]]);
    expect(race.next).toBe(1);
    expect(race.board({ x: 0, z: -270, speed: 25, slip: 0, riding: true, crashed: false }).note).toBe('');
    expect(go(race, [[0, -270], [0, -1130]])).toMatchObject({ place: 1, won: true });
  });
  it('between two points any way may be taken, also one far from the road', () => {
    const race = straight();
    expect(go(race, [[0, 0], [0, -285], [150, -300], [150, -540], [0, -550], [0, -1130]])).toMatchObject({ won: true });
  });
  it('on a lap a later point does not count before the next one, and the start line alone makes no lap', () => {
    const line = new Line([{ x: 0, z: 0 }, { x: 300, z: 0 }, { x: 300, z: 300 }, { x: 0, z: 300 }], true);
    const race = new Race(def({ type: 'circuit', laps: 2 }), line, []);
    // to and fro over the start line
    go(race, [[20, 0], [60, 0], [-10, 20], [60, 0], [-10, 20], [60, 0]]);
    expect([race.next, race.lap]).toEqual([0, 1]);
    // the lap the wrong way round: only the first point can count
    go(race, [[60, 0], [0, 0], [0, 300], [300, 300], [300, 0], [60, 0]]);
    expect(race.next).toBeLessThanOrEqual(1);
  });
  it('a cutter does not lead: his place on the course stays at the point he skipped', () => {
    const race = straight();
    go(race, [[0, 0], [0, -200], [40, -230], [40, -350], [0, -380], [0, -1000]]);
    expect(race.s).toBeLessThan(300);
  });
});
