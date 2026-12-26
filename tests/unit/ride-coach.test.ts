// The coach from inside: windows where the body outside has them, seats inside the walls, a free look from his seat.
import { describe, expect, it } from 'vitest';
import { roomOf } from '../../src/traffic/rails/ride/coach';
import { LENGTH, type PartId } from '../../src/traffic/stock/parts';

const BODIES: PartId[] = ['coach', 'control', 'low_short', 'low_mid', 'low_long', 'low_tail', 'new_short', 'new_long', 'old_front', 'old_middle', 'old_rear'];

describe('the inside of a coach', () => {
  it.each(BODIES)('%s has a seat by a window one can look out of', (id) => {
    const { geometry, seats, eye } = roomOf(id)!;
    const p = geometry.getAttribute('position');
    const n = geometry.getAttribute('normal');
    const wall = Math.max(...Array.from({ length: p.count }, (_, i) => p.getX(i)));
    expect(wall).toBeGreaterThan(1);
    expect(eye.x).toBeLessThan(wall - 0.2);
    for (const s of seats) {
      expect(Math.abs(s.x) + 0.2).toBeLessThan(wall);
      expect(Math.abs(s.z)).toBeLessThan(LENGTH[id] / 2);
    }
    // straight out to the right nothing is in the way, a metre lower the wall is, and it looks into the room
    const hit = (y: number, z = eye.z): number | null => {
      for (let i = 0; i < p.count; i += 3) {
        const [a, b, c] = [0, 1, 2].map((k) => [p.getZ(i + k), p.getY(i + k)] as const) as [readonly [number, number], readonly [number, number], readonly [number, number]];
        if (Math.min(p.getX(i), p.getX(i + 1), p.getX(i + 2)) < wall - 0.1) continue;
        const side = (q: readonly number[], r: readonly number[]): number => (r[0]! - q[0]!) * (y - q[1]!) - (r[1]! - q[1]!) * (z - q[0]!);
        const s = [side(a, b), side(b, c), side(c, a)];
        if ((s.every((v) => v > 1e-9) || s.every((v) => v < -1e-9)) && Math.abs(n.getX(i)) > 0.9) return n.getX(i);
      }
      return null;
    };
    expect(hit(eye.y)).toBeNull();
    // the window goes on before him
    for (const ahead of [0.2, 0.4]) expect(hit(eye.y, eye.z - ahead)).toBeNull();
    expect(hit(eye.y - 0.7)).toBeLessThan(0);
  });

  it('is no room in the engine', () => expect(roomOf('loco')).toBeNull());
});
