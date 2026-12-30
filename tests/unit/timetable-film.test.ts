// The worn film over the timetables: the same at every visit, sticker remains on some, never on something printed.
import { describe, expect, it } from 'vitest';
import file from '@region/content/traffic/timetables.json';
import { boardFor, type TimetableFile } from '../../src/world/stops/board';
import { printed, reach, wearOf } from '../../src/world/stops/film';

const times = file as unknown as TimetableFile;
const ids = Object.keys(times.stops);

describe('the film over the timetables', () => {
  it('belongs to the stop', () => {
    const b = boardFor(times, ids[0]!);
    expect(wearOf(ids[0]!, b)).toEqual(wearOf(ids[0]!, b));
    expect(new Set(ids.slice(0, 50).map((id) => wearOf(id, b).age)).size).toBe(50);
  });
  it('has remains of stickers on some, and none covers a word or a number', () => {
    let some = 0;
    for (const id of ids) {
      const b = boardFor(times, id);
      const { remains } = wearOf(id, b);
      if (remains.length) some++;
      expect(remains.length).toBeLessThanOrEqual(3);
      const words = printed(b);
      for (const s of remains) {
        const [rx, ry] = reach(s);
        expect(words.filter((q) => s.x + rx > q[0] && s.x - rx < q[2] && s.y + ry > q[1] && s.y - ry < q[3]), id).toEqual([]);
      }
    }
    expect(some / ids.length).toBeGreaterThan(0.2);
    expect(some / ids.length).toBeLessThan(0.45);
  });
});
