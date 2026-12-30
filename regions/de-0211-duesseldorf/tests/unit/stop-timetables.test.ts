// The timetables in the cases of the stops: the file, its reading, and the layout of a sheet, by numbers.
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import data from '@region/content/traffic/timetables.json';
import { BOARD, boardFor, boardOf, departures, rowsOf, type TimetableFile } from '../../../../src/world/stops/board';
import { boxShape, caseShape, flagShape } from '../../../../src/world/stops/look';
import { operator, stopSign } from '../../../../src/world/stops/plan';

const file = data as unknown as TimetableFile;
const ids = Object.keys(file.stops);
const minutes = (id: string, ref: string, day: number): string[] => departures(file, id).find((d) => d.ref === ref)!.days[day]!.rows.flatMap(([a, b, m]) => Array.from({ length: b - a + 1 }, (_, i) => m.map((q) => `${a + i}:${q}`)).flat());

describe('timetables of the stops', () => {
  it('know the departures of a day at Orangerie, read off the feed of December 2026', () => {
    const sunday = minutes('stop:243_-546', '730', 2);
    expect(sunday.slice(0, 4)).toEqual(['5:26', '5:56', '6:26', '6:56']);
    expect(sunday.slice(-2)).toEqual(['24:56', '25:26']);
    expect(sunday).toHaveLength(41);
    expect(minutes('stop:243_-546', '779', 0)).toHaveLength(79);
    expect(departures(file, 'stop:243_-546').map((d) => [d.ref, d.approximate])).toEqual([['730', false], ['779', false], ['784', true], ['789', false]]);
    expect(departures(file, 'stop:243_-546@1_2')).toEqual(departures(file, 'stop:243_-546'));
    expect(departures(file, 'nowhere')).toEqual([]);
  });

  it('are whole: every line stands on the sign, every number has its times, hours rise', () => {
    const faults: string[] = [];
    expect(ids.length).toBeGreaterThan(1200);
    for (const id of ids) {
      const refs = new Set(stopSign(id).lines.map((l) => l.ref));
      for (const d of departures(file, id)) {
        if ((refs.size ? !refs.has(d.ref) : !/^\d{3}$/.test(d.ref)) || !d.to) faults.push(`${id} ${d.ref}`);
        if (d.days.every((q) => !q.rows.length)) faults.push(`${id} ${d.ref}: nothing leaves`);
        for (const { rows } of d.days) {
          rows.forEach(([a, b, m], i) => (a > b || (i && a <= rows[i - 1]![1]) || b > 30 || m.some((q) => !/^[0-5]\d[a-z]?$/.test(q) || (q[2] && q.charCodeAt(2) - 97 >= d.others.length))) && faults.push(`${id} ${d.ref}: ${a}-${b} ${m}`));
        }
      }
    }
    expect(faults).toEqual([]);
    expect(rowsOf('5-6:12,32a;24:05')).toEqual([[5, 6, ['12', '32a']], [24, 24, ['05']]]);
    expect(rowsOf('')).toEqual([]);
  });

  it('are small enough to load with a town', () => {
    expect(gzipSync(readFileSync('regions/de-0211-duesseldorf/content/traffic/timetables.json')).length).toBeLessThan(300_000);
  });

  it('keep every word on the sheet, row below row', () => {
    const faults: string[] = [];
    for (const id of ids) {
      const b = boardFor(file, id);
      if (b.size < 9.5) faults.push(`${id}: letters of ${b.size.toFixed(1)}`);
      for (const t of b.texts) {
        const left = t.align === 'left' ? t.x : t.align === 'right' ? t.x - t.room : t.x - t.room / 2;
        if (![t.x, t.y, t.size, t.room].every(Number.isFinite) || t.room <= 0 || left < 0 || left + t.room > BOARD.w || t.y - t.size / 2 < 0 || t.y + t.size / 2 > BOARD.h) faults.push(`${id}: ${t.text}`);
      }
      const last = Math.max(...b.texts.filter((t) => t.text !== operator()).map((t) => t.y));
      if (last > BOARD.h - 26) faults.push(`${id}: runs into the foot`);
    }
    expect(faults.slice(0, 5)).toEqual([]);
  });

  it('never call a timetable approximate on the sheet, and say so where none hangs', () => {
    expect(JSON.stringify(boardFor(file, 'stop:243_-546').texts)).not.toMatch(/2005|ungefähr|circa/i);
    expect(boardOf('Irgendwo', '', []).texts.map((t) => t.text).join(' ')).toContain('kein Fahrplan');
  });

  it('hang as a picture on the front of the post, without the grey bars', () => {
    for (const make of [flagShape, boxShape]) for (const near of [true, false]) {
      const g = make(near, true);
      const sheet = [...g.getAttribute('aSheet').array];
      expect(sheet.filter((s) => s === 3)).toHaveLength(6);
      expect(g.getAttribute('position').count).toBeLessThanOrEqual(make(near).getAttribute('position').count);
      expect([...make(near).getAttribute('aSheet').array].filter((s) => s === 3)).toEqual([]);
    }
    expect([...caseShape().getAttribute('aSheet').array]).toEqual(new Array(12).fill(3));
  });
});
