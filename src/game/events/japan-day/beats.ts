// Beats as text, and how well they are struck. Pure: used by the drums and by the firing desk alike.
//
// A line of text is a row of steps of the same length (four to a beat): a letter is a strike, `.` a rest, `[ab]` two at once,
// `|` and blanks are only for the eye. Which letters there are is up to who reads it.

export interface Note {
  /** Seconds from the first step. */
  at: number;
  key: string;
}

export function read(lines: readonly string[], bpm: number, from = 0, perBeat = 4): { notes: Note[]; seconds: number } {
  const step = 60 / bpm / perBeat;
  const notes: Note[] = [];
  let n = 0;
  let open = false;
  for (const c of lines.join('')) {
    if (c === '|' || c === ' ') continue;
    if (c === '[') open = true;
    else {
      if (c === ']') open = false;
      else if (c !== '.') notes.push({ at: from + n * step, key: c });
      if (!open) n++;
    }
  }
  if (open) throw new Error('beats: "[" without "]"');
  return { notes, seconds: n * step };
}

export type Grade = 'great' | 'good' | 'miss';
/** Seconds to either side. */
export const WINDOW = { great: 0.05, good: 0.125 } as const;
export const POINTS_FOR = { great: 100, good: 50, miss: 0 } as const;

export interface Struck {
  note: Note;
  grade: Grade;
  /** Seconds too late, negative = too early. */
  off: number;
}

/** One go at a row of notes. Time comes from outside. */
export class Score {
  points = 0;
  streak = 0;
  best = 0;
  readonly count = { great: 0, good: 0, miss: 0 };
  /** Strikes where nothing was wanted. */
  stray = 0;
  private open: Note[];

  constructor(readonly notes: readonly Note[], private window: { great: number; good: number } = WINDOW) {
    this.open = [...notes].sort((a, b) => a.at - b.at);
  }

  get total(): number {
    return this.notes.length;
  }
  get left(): number {
    return this.open.length;
  }
  /** 1 to 4: every ten in a row one more. */
  get times(): number {
    return Math.min(4, 1 + Math.floor(this.streak / 10));
  }
  /** 0..1: how much of it was in time. */
  get share(): number {
    const done = this.total - this.left;
    return done ? (this.count.great + this.count.good * 0.6) / done : 1;
  }

  /** A strike at `t`: takes the nearest open note of this key, or null when none is due. */
  strike(key: string, t: number): Struck | null {
    let found: Note | null = null;
    for (const n of this.open) {
      if (n.at - t > this.window.good) break;
      if (n.key === key && Math.abs(n.at - t) <= this.window.good && (!found || Math.abs(n.at - t) < Math.abs(found.at - t))) found = n;
    }
    if (!found) {
      this.stray++;
      this.streak = 0;
      return null;
    }
    this.open.splice(this.open.indexOf(found), 1);
    const off = t - found.at;
    const grade: Grade = Math.abs(off) <= this.window.great ? 'great' : 'good';
    this.count[grade]++;
    this.points += POINTS_FOR[grade] * this.times;
    this.best = Math.max(this.best, ++this.streak);
    return { note: found, grade, off };
  }

  /** Notes that nobody struck in time by `t`. */
  lapse(t: number): Struck[] {
    const out: Struck[] = [];
    while (this.open.length && t - this.open[0]!.at > this.window.good) {
      const note = this.open.shift()!;
      this.count.miss++;
      this.streak = 0;
      out.push({ note, grade: 'miss', off: t - note.at });
    }
    return out;
  }
}

export type Medal = 'Gold' | 'Silber' | 'Bronze';
export const medalOf = (share: number): Medal | null => (share >= 0.93 ? 'Gold' : share >= 0.78 ? 'Silber' : share >= 0.55 ? 'Bronze' : null);
