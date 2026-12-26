import { describe, expect, it } from 'vitest';
import fireworks from '../../../regions/de-0211-duesseldorf/content/japan-day/fireworks.json';
import pieces from '../../../regions/de-0211-duesseldorf/content/japan-day/pieces.json';
import { medalOf, read, Score, WINDOW } from '../../../src/game/events/japan-day/beats';
import { PICTURE_NAMES } from '../../../src/game/events/japan-day/pictures';
import { fire, timeline, type ShowPlan } from '../../../src/game/events/japan-day/show';
import { MAKE } from '../../../src/game/events/japan-day/sounds';

describe('beats', () => {
  it('reads steps, rests and two at once', () => {
    const { notes, seconds } = read(['R.l.', '[RL]...'], 60);
    expect(notes).toEqual([{ at: 0, key: 'R' }, { at: 0.5, key: 'l' }, { at: 1, key: 'R' }, { at: 1, key: 'L' }]);
    expect(seconds).toBe(2);
    expect(() => read(['[RL'], 60)).toThrow();
  });
  it('judges by time and by key, and breaks the row on a miss', () => {
    const s = new Score([{ at: 1, key: 'L' }, { at: 1, key: 'R' }, { at: 2, key: 'L' }]);
    expect(s.strike('L', 1.03)?.grade).toBe('great');
    expect(s.strike('R', 0.9)?.grade).toBe('good');
    expect(s.streak).toBe(2);
    expect(s.strike('R', 2)).toBeNull();
    expect(s.streak).toBe(0);
    expect(s.lapse(2 + WINDOW.good)).toHaveLength(0);
    expect(s.lapse(2.2).map((x) => x.grade)).toEqual(['miss']);
    expect(s.left).toBe(0);
    expect(s.share).toBeCloseTo(1.6 / 3);
    expect(medalOf(1)).toBe('Gold');
  });
  it('gives full marks to who strikes every beat of every piece', () => {
    for (const p of pieces.pieces) {
      const { notes } = read(p.beats, p.bpm);
      const s = new Score(notes);
      for (const n of notes) expect(s.strike(n.key, n.at + 0.01), `${p.id} ${n.at}`).not.toBeNull();
      expect(s.share).toBe(1);
      expect(s.best).toBe(notes.length);
    }
  });
});

describe('the pieces', () => {
  it('have whole bars, as long for the group as for the player, and grow harder', () => {
    let before = 0;
    for (const p of pieces.pieces) {
      for (const bar of [...p.beats, ...p.group]) expect(read([bar], 60).seconds, `${p.id} ${bar}`).toBe(4);
      expect(p.group).toHaveLength(p.beats.length);
      const { notes, seconds } = read(p.beats, p.bpm);
      expect(notes.every((n) => 'LRlr'.includes(n.key))).toBe(true);
      expect(notes.length / seconds).toBeGreaterThan(before);
      before = notes.length / seconds;
      // no hand has to strike twice within a tenth of a second
      for (const hand of ['Ll', 'Rr']) {
        const at = notes.filter((n) => hand.includes(n.key)).map((n) => n.at);
        at.slice(1).forEach((t, i) => expect(t - at[i]!).toBeGreaterThan(0.1));
      }
    }
  });
});

describe('the fireworks', () => {
  const plan = fireworks as unknown as ShowPlan;
  const line = timeline(plan);
  it('fires shells for every cue, and smaller ones when fired badly', () => {
    for (const q of line.cues) {
      const g = { x: 0, y: 30, z: 0, right: [1, 0] as const };
      const [good, bad] = [fire(plan, q, q.at, g, PICTURE_NAMES), fire(plan, q, q.at, g, PICTURE_NAMES, 0.1)];
      expect(good.length).toBeGreaterThan(0);
      const big = (l: typeof good): number => Math.max(...l.map((s) => s.size));
      expect(big(bad)).toBeLessThanOrEqual(big(good));
    }
  });
  it('is in order and long enough to be a show', () => {
    expect(line.cues.every((q, i) => !i || q.at >= line.cues[i - 1]!.at)).toBe(true);
    expect(line.seconds).toBeGreaterThan(150);
  });
});

describe('the sounds', () => {
  it('are finite, not too loud, and end quietly', () => {
    for (const [name, make] of Object.entries(MAKE)) {
      const a = make(22050);
      let top = 0;
      for (const x of a) top = Math.max(top, Math.abs(x));
      expect(Number.isFinite(top), name).toBe(true);
      expect(top, name).toBeGreaterThan(0.05);
      expect(top, name).toBeLessThan(1.6);
      expect(Math.abs(a[a.length - 1]!), name).toBeLessThan(0.1);
    }
  });
});
