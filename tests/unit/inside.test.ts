import { describe, expect, it } from 'vitest';
import { HEAD, Head, seatFov, type LookInput } from '../../src/player/inside/head';
import { ViewMemory, nextView } from '../../src/player/inside/views';
import { angleAt } from '../../src/player/inside/dials';

const none: LookInput = { mouse: { left: 0, up: 0 }, stick: null, keys: 0, behind: false };
const straight = { speed: 20, steer: 0, slip: 0 };
const run = (h: Head, s: number, i: LookInput = none, m = straight): void => {
  for (let t = 0; t < s; t += 1 / 60) h.update(1 / 60, i, m);
};
const store = (): Storage => {
  const kept = new Map<string, string>();
  return { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) } as unknown as Storage;
};

describe('views of a vehicle', () => {
  it('go round, without the seat where there is none', () => {
    expect(nextView('chase', true)).toBe('near');
    expect(nextView('bonnet', true)).toBe('seat');
    expect(nextView('bonnet', false)).toBe('chase');
    expect(nextView('seat', true)).toBe('chase');
  });

  it('are remembered per kind, also by the next game', () => {
    const s = store();
    const m = new ViewMemory(s);
    m.set('hatch', 'seat');
    m.set('van', 'near');
    const later = new ViewMemory(s);
    expect([later.of('hatch', true), later.of('van', true), later.of('sport', true)]).toEqual(['seat', 'near', 'chase']);
    expect(later.of('hatch', false)).toBe('bonnet');
  });
});

describe('the head', () => {
  it('turns with the stick and the keys, left positive, and comes back', () => {
    const h = new Head();
    run(h, 1, { ...none, stick: { x: -1, y: 0 } });
    expect(h.yaw).toBeCloseTo(HEAD.stick.yaw, 1);
    run(h, 1.5);
    expect(Math.abs(h.yaw)).toBeLessThan(0.03);
    run(h, 1, { ...none, keys: -1 });
    expect(h.yaw).toBeCloseTo(-HEAD.keys, 1);
  });

  it('stays where the mouse put it while standing, not while driving', () => {
    const h = new Head();
    h.update(1 / 60, { ...none, mouse: { left: 0.8, up: 0 } }, straight);
    run(h, 3, none, { ...straight, speed: 0 });
    expect(h.yaw).toBeCloseTo(0.8, 2);
    run(h, 4);
    expect(Math.abs(h.yaw)).toBeLessThan(0.05);
  });

  it('comes back from behind and glances into a bend', () => {
    const h = new Head();
    run(h, 1, { ...none, behind: true });
    expect(h.yaw).toBeCloseTo(HEAD.back, 1);
    run(h, 2, none, { ...straight, steer: 1 });
    expect(h.yaw).toBeCloseTo(HEAD.bend, 1);
  });

  it('goes forwards under braking, stays put when calm pictures are asked for', () => {
    for (const still of [false, true]) {
      const h = new Head(still);
      for (let i = 0; i < 60; i++) {
        h.feel(-9, 0, 0, 1 / 60);
        h.update(1 / 60, none, straight);
      }
      if (still) expect([h.x, h.y, h.z, h.roll].every((v) => v === 0)).toBe(true);
      else expect(h.z).toBeLessThan(-0.03);
      expect(Math.abs(h.z)).toBeLessThanOrEqual(HEAD.way.along);
    }
  });
});

it('the picture gets wider with speed, the needle goes clockwise', () => {
  expect(seatFov(40, 0)).toBeGreaterThan(seatFov(0, 0));
  expect(angleAt(1)).toBeLessThan(angleAt(0));
});
