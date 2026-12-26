// Nobody in an event's crowd ever stretches an arm out: it would look like a Nazi salute. Every movement, every picture.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { MOVES, stretched, wrongMoments, type Move } from '../../../src/game/events/shared/crowd/moves';

describe('arms of the crowd', () => {
  it.each(Object.entries(MOVES))('%s: no raised arm is straight, at any moment', (_name, move) => expect(wrongMoments(move)).toEqual([]));

  it('knows such an arm: forwards, slanting up, upright, to the side; right and left', () => {
    for (const k of [-1, 1]) for (const way of [[0, 0, -1], [0, 0.6, -0.8], [k * 0.3, 0.8, -0.5], [0, 1, 0], [k, 0.1, 0]] as const) expect(stretched(way, way)).toBe(true);
    // a little bent is not enough
    expect(stretched([0.2, 0.4, -0.9], [0.1, 0.9, -0.5])).toBe(true);
  });

  it('lets arms hang, swing, and bend', () => {
    expect(stretched([0.1, -1, 0], [0, -1, -0.2])).toBe(false);
    expect(stretched([0.1, -1, -0.55], [0, -1, -0.8])).toBe(false);
    expect(stretched([0.7, -0.5, -0.3], [0, 1, -0.2])).toBe(false);
  });

  it.each(['clap', 'sitClap'] as const)('%s: elbows at the ribs, hands before the chest, no arm reaching out to any side', (name) => {
    const [UPPER, FORE] = [0.28, 0.34]; // metres, the hand with it
    let near = 1;
    for (let i = 0; i < 240; i++) {
      const ways: Record<string, THREE.Vector3> = {};
      MOVES[name].arms!((joint, x, y, z) => void (ways[joint] = new THREE.Vector3(x, y, z).normalize()), i / 240);
      const hands = (['L', 'R'] as const).map((k) => {
        const [u, f] = [ways[`${k}_UpperArm`]!, ways[`${k}_Forearm`]!];
        expect(u.y).toBeLessThan(-0.9);
        expect(u.angleTo(f)).toBeGreaterThan(Math.PI / 2);
        const hand = u.clone().multiplyScalar(UPPER).addScaledVector(f, FORE);
        // from the shoulder, forwards and sideways: less than half an arm; under the shoulder
        expect(Math.hypot(hand.x, hand.z)).toBeLessThan((UPPER + FORE) / 2);
        expect(hand.y).toBeLessThan(0);
        return hand.x + (k === 'L' ? -0.18 : 0.18);
      });
      near = Math.min(near, hands[1]! - hands[0]!);
    }
    expect(Math.abs(near)).toBeLessThan(0.05); // they meet
  });

  it('leaves performers alone, and none of the common movements is one', () => {
    const drummer: Move = { clip: 'idle', seconds: 1, arms: (aim) => (aim('R_UpperArm', 0.1, 1, -0.2), aim('R_Forearm', 0.1, 1, -0.2)) };
    expect(wrongMoments(drummer).length).toBeGreaterThan(0);
    expect(wrongMoments({ ...drummer, stage: true })).toEqual([]);
    expect(Object.values(MOVES).some((m: Move) => m.stage)).toBe(false);
  });

  it('finds it in a movement that is wrong for a moment only', () => {
    const bad: Move = { clip: 'idle', seconds: 1, arms: (aim, t) => (aim('R_UpperArm', 0.2, t > 0.5 && t < 0.55 ? 0.8 : -0.9, -0.4), aim('R_Forearm', 0.1, 1, -0.4)) };
    const at = wrongMoments(bad);
    expect(at.length).toBeGreaterThan(5);
    expect(Math.min(...at)).toBeGreaterThan(0.49);
  });
});
