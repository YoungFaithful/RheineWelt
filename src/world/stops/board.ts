// The timetable that hangs in the case of a stop: departures of its lines (content/traffic/timetables.json of the region, made by
// tools/traffic/timetables.py) laid out like the sheets at German stops. Pure: no three.js, no canvas.
import { broken, operator, stopSign, type Text } from './plan';

/** The file: `times` = Wednesday, Friday ('=' as Wednesday), Saturday, Sunday; `stops` = line, destination, number in `times` by turns. */
export interface TimetableFile {
  times: readonly (readonly string[])[];
  stops: Readonly<Record<string, readonly (string | number)[]>>;
}
/** Hours with the same minutes: from, to, and the minutes, some with a letter for another end. */
export type Row = [from: number, to: number, minutes: string[]];
export interface Departures {
  ref: string;
  to: string;
  /** Ends of the trips marked a, b, … */
  others: string[];
  days: { name: string; rows: Row[] }[];
  /** A timetable of 2005 moved by driving time. For whoever reads the data; the sheet does not say so. */
  approximate: boolean;
}

export const rowsOf = (text: string): Row[] =>
  text.split(';').filter(Boolean).map((r) => {
    const [hours, minutes] = r.split(':') as [string, string];
    const [a, b] = hours.split('-').map(Number) as [number, number?];
    return [a, b ?? a, minutes.split(',')];
  });

/** What leaves at a stop; placement adds `@place` where one map id comes twice. */
export function departures(file: TimetableFile, id: string): Departures[] {
  const v = file.stops[id] ?? file.stops[id.replace(/@.*$/, '')] ?? [];
  const out: Departures[] = [];
  for (let i = 0; i + 2 < v.length; i += 3) {
    const n = v[i + 2] as number;
    const [w, f, s, u] = file.times[n < 0 ? -1 - n : n] as [string, string, string, string];
    const days = f === '=' ? [['Mo–Fr', w], ['Sa', s], ['So', u]] : [['Mo–Do', w], ['Fr', f], ['Sa', s], ['So', u]];
    const [to, ...others] = (v[i + 1] as string).split('|') as [string, ...string[]];
    out.push({ ref: v[i] as string, to, others, days: days.map(([name, text]) => ({ name: name!, rows: rowsOf(text!) })), approximate: n < 0 });
  }
  return out;
}

/** Pixels of one board; the paper in the case is 0.29 m by 0.44 m. */
export const BOARD = { w: 512, h: 776 } as const;
export interface Ink extends Text {
  colour: string;
}
export interface BoardSheet {
  w: number;
  h: number;
  texts: Ink[];
  /** x, y, width, height, colour. */
  fills: [number, number, number, number, string][];
  /** Height of the letters of the times. */
  size: number;
  /** True: first, last and the usual minutes instead of every hour, where many lines share the sheet. */
  short: boolean;
}

const INK = '#17181a';
const GREY = '#5c5f62';
const EDGE = 12;
const TOP = 66;
const FOOT = 26;
/** Smallest letters of the times. */
const LEAST = 10;
/** Letters that are large enough on the screen; below them a further column is opened. */
const CLEAR = 14;

const hour = (h: number): string => String(h % 24);
const hours = ([a, b]: Row): string => (a === b ? hour(a) : `${hour(a)}–${hour(b)}`);
const legend = (d: Departures): string => d.others.map((o, i) => `${String.fromCharCode(97 + i)} bis ${o}`).join(' · ');
const moment = (h: number, m: string): string => `${hour(h)}.${m.slice(0, 2)}`;

/** First, last and what holds for most hours of the day. */
function gist(rows: readonly Row[]): string {
  if (!rows.length) return '–';
  const all = rows.flatMap(([a, b, m]) => Array.from({ length: b - a + 1 }, (_, i) => m.map((q) => `${moment(a + i, q)}${q.slice(2)}`)).flat());
  if (all.length <= 6) return all.join('  ');
  const first = rows[0]!;
  const last = rows[rows.length - 1]!;
  const most = rows.reduce((x, r) => (r[1] - r[0] > x[1] - x[0] ? r : x));
  const span = `${moment(first[0], first[2][0]!)} – ${moment(last[1], last[2][last[2].length - 1]!)}`;
  return most[1] > most[0] ? `${span}, ${hours(most)} Uhr: ${most[2].join(' ')}` : span;
}

/** Rows of a line's block, in heights of a row: head, letters, days, times, gap. */
const tall = (d: Departures, short: boolean): number => 1.55 + (d.others.length ? 0.95 : 0) + (short ? d.days.length : 1.15 + Math.max(1, ...d.days.map((q) => q.rows.length))) + 0.45;

type Put = (text: string, x: number, y: number, size: number, room: number, align?: Text['align'], colour?: string) => void;

/** One line's block with its left edge at x; returns its lower end. */
function block(d: Departures, x0: number, top: number, step: number, short: boolean, put: Put, fills: BoardSheet['fills']): number {
  const size = step / 1.16;
  const across = BOARD.w - 2 * EDGE;
  const head = step * 1.35;
  let y = top;
  fills.push([x0, y, across, head, '#dfe3e4'], [x0, y, 62, head, INK]);
  put(d.ref, x0 + 31, y + head / 2 + 1, size * 1.15, 54, 'center', '#ffffff');
  put(d.to, x0 + 72, y + head / 2 + 1, size * 1.1, across - 80);
  y += step * 1.55;
  if (d.others.length) {
    put(legend(d), x0 + 2, y + step * 0.42, size * 0.85, across - 4, 'left', GREY);
    y += step * 0.95;
  }
  if (short) {
    for (const q of d.days) {
      put(q.name, x0 + 2, y + step / 2, size, 56, 'left', GREY);
      put(gist(q.rows), x0 + 66, y + step / 2, size, across - 68);
      y += step;
    }
    return y + step * 0.45;
  }
  const wide = across / d.days.length;
  const rows = Math.max(1, ...d.days.map((q) => q.rows.length));
  const label = Math.min(size * 2.35, wide * 0.3);
  d.days.forEach((q, i) => {
    const x = x0 + wide * i;
    if (i) fills.push([x - 1, y, 1, step * (rows + 1.15), '#a9adaf']);
    put(q.name, x + 4, y + step / 2, size, wide - 8, 'left', GREY);
    q.rows.forEach((r, k) => {
      const mid = y + step * (k + 1.65);
      put(hours(r), x + 4, mid, size, label - 4);
      put(r[2].join(' '), x + 4 + label, mid, size, wide - label - 8);
    });
    if (!q.rows.length) put('–', x + 4, y + step * 1.65, size, wide - 8);
  });
  fills.push([x0, y + step, across, 1, '#a9adaf']);
  return y + step * (rows + 1.6);
}

/** The lines in so many columns, in their order, the tallest column as low as can be. */
export function inColumns(heights: readonly number[], columns: number): number[][] {
  const all = heights.map((_, i) => i);
  if (columns < 2 || heights.length < 2) return [all];
  const tallest = (parts: number[][]): number => Math.max(...parts.map((c) => c.reduce((n, i) => n + heights[i]!, 0)));
  let best = [all];
  for (let cut = 1; cut < heights.length; cut++) {
    const parts = [all.slice(0, cut), ...inColumns(heights.slice(cut), columns - 1).map((c) => c.map((i) => i + cut))];
    if (tallest(parts) < tallest(best)) best = parts;
  }
  return best;
}

/** `full`: for reading large on the screen, every hour of every line, in up to three columns side by side. */
export function boardOf(name: string, platform: string, lines: readonly Departures[], full = false): BoardSheet {
  const room = BOARD.h - TOP - FOOT;
  let [h, columns, step, short]: [number, number[][], number, boolean] = [BOARD.h, [], 27, false];
  if (full && lines.length) {
    const heights = lines.map((d) => tall(d, false));
    const most = (parts: number[][]): number => Math.max(...parts.map((c) => c.reduce((n, i) => n + heights[i]!, 0)));
    for (const n of [1, 2, 3]) {
      columns = inColumns(heights, n);
      step = Math.min(room / most(columns), 23);
      if (step / 1.16 >= CLEAR) break;
    }
    h = Math.ceil(TOP + most(columns) * step + FOOT);
  } else if (lines.length) {
    const pitch = (s: boolean): number => room / lines.reduce((n, d) => n + tall(d, s), 0);
    short = pitch(false) / 1.16 < LEAST;
    step = Math.min(pitch(short), 27);
    columns = [lines.map((_, i) => i)];
  } else if (full) h = 460;
  const w = BOARD.w * Math.max(1, columns.length);
  const texts: Ink[] = [];
  const fills: BoardSheet['fills'] = [];
  const put: Put = (text, x, y, size, most, align = 'left', colour = INK) => void texts.push({ text, x, y, size, room: most, align, colour });
  const title = broken(name, 26);
  title.forEach((t, i) => put(t, EDGE, title.length > 1 ? 19 + i * 27 : 31, title.length > 1 ? 24 : 32, w - 2 * EDGE - 110));
  put(platform ? `Steig ${platform}` : 'Abfahrt', w - EDGE, 31, 20, 100, 'right', GREY);
  fills.push([EDGE, TOP - 8, w - 2 * EDGE, 3, INK]);
  put(operator(), w - EDGE, h - FOOT / 2, 15, 200, 'right', GREY);
  if (!lines.length) {
    put('Für diese Haltestelle hängt', w / 2, h / 2 - 16, 24, w - 60, 'center', GREY);
    put('zurzeit kein Fahrplan aus.', w / 2, h / 2 + 16, 24, w - 60, 'center', GREY);
    return { w, h, texts, fills, size: 24, short: false };
  }
  columns.forEach((c, k) => c.reduce((y, i) => block(lines[i]!, EDGE + BOARD.w * k, y, step, short, put, fills), TOP));
  return { w, h, texts, fills, size: step / 1.16, short };
}

export const boardFor = (file: TimetableFile, id: string, full = false): BoardSheet => {
  const s = stopSign(id);
  return boardOf(s.name, s.platform, departures(file, id), full);
};
