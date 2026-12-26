import { existsSync, readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { REGION } from '../../src/core/region';
import { pictureList, startAt } from '../../src/ui/loading/list';

const FOLDER = `public/loading/${REGION.id}/`;

describe('pictures while the town loads', () => {
  it('come in the order of the list, and nothing but files of the folder', () => {
    expect(pictureList([{ file: 'b.webp', caption: 'B', order: 2 }, { file: 'a.webp', caption: 'A', order: 1 }]).map((p) => p.file)).toEqual(['a.webp', 'b.webp']);
    expect(pictureList([{ file: '../a.webp' }, { file: 'https://x/a.webp' }, null, {}])).toEqual([]);
    expect(pictureList({})).toEqual([]);
  });

  it('go on where the last start stopped', () => {
    const list = ['a', 'b', 'c'].map((n) => ({ file: `${n}.webp`, caption: n }));
    expect([null, 'a.webp', 'b.webp', 'c.webp', 'gone.webp'].map((last) => startAt(list, last))).toEqual([0, 1, 2, 0, 0]);
    expect(startAt([], 'a.webp')).toBe(0);
  });

  it.skipIf(!existsSync(`${FOLDER}list.json`))('are there, small, and have a caption', () => {
    const raw = JSON.parse(readFileSync(`${FOLDER}list.json`, 'utf8')) as unknown[];
    const list = pictureList(raw);
    expect(list).toHaveLength(raw.length);
    for (const p of list) {
      expect(statSync(FOLDER + p.file).size, p.file).toBeLessThan(200_000);
      expect(p.caption.length, p.file).toBeGreaterThan(0);
      expect(p.caption.length, p.file).toBeLessThan(50);
    }
  });
});
