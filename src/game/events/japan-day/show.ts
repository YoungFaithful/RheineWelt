// The fireworks as a plan: acts, each with four racks of mortars and a line of beats that says which rack is fired when.
// The region's content writes it (content/japan-day/fireworks.json); the player at the desk fires it, or it fires itself. Pure.
import { read, type Note } from './beats';
import type { ColourName, Shell, SortName } from './shells';

/** What one rack sends up at one cue. */
export interface Rack {
  sort: SortName;
  a: ColourName;
  b?: ColourName;
  /** Second bloom in the middle of the first. */
  core?: ColourName;
  /** Metres above the ground, and metres sideways from the rack. */
  high?: number;
  /** So many at once, side by side. */
  n?: number;
  size?: number;
  picture?: string;
}
export interface Act {
  name: string;
  bpm: number;
  racks: [Rack, Rack, Rack, Rack];
  /** What `*` sends up; without it all four racks at once. */
  all?: Rack[];
  /** Two steps to a beat. `1` to `4` = a rack, `*` = all (only fired by itself, never asked of the player). */
  beats: string[];
}
export interface ShowPlan {
  acts: Act[];
  /** Seconds between two acts. */
  pause: number;
}
export interface Cue extends Note {
  act: number;
}
export interface Timeline {
  cues: Cue[];
  acts: { name: string; from: number; to: number }[];
  seconds: number;
}

/** Seconds from the switch to the burst. */
export const CLIMB = 1.7;
/** Metres between the racks. */
export const APART = 92;

export function timeline(plan: ShowPlan): Timeline {
  const cues: Cue[] = [];
  const acts: Timeline['acts'] = [];
  let t = 0;
  plan.acts.forEach((a, act) => {
    const { notes, seconds } = read(a.beats, a.bpm, t, 2);
    cues.push(...notes.map((n) => ({ ...n, act })));
    acts.push({ name: a.name, from: t, to: t + seconds });
    t += seconds + plan.pause;
  });
  return { cues, acts, seconds: t - plan.pause + CLIMB + 11 };
}

export interface Ground {
  x: number;
  y: number;
  z: number;
  /** To the right for who watches from the promenade. */
  right: readonly [number, number];
}

/** The shells of one cue. `good` 0..1: how well it was fired; below 1 they come smaller, thinner and late. */
export function fire(plan: ShowPlan, cue: Cue, at: number, g: Ground, pictures: readonly string[], good = 1): Shell[] {
  const act = plan.acts[cue.act]!;
  const row = cue.key === '*' && act.all ? act.all : act.racks;
  const out: Shell[] = [];
  for (const r of cue.key === '*' ? row.keys() : [Number(cue.key) - 1]) {
    const k = row[r];
    if (!k) throw new Error(`fireworks: no rack "${cue.key}" in "${act.name}"`);
    const n = k.n ?? 1;
    for (let i = 0; i < n; i++) {
      const seed = ((cue.at * 7.77 + r * 3.1 + i * 1.7 + cue.act) % 97) + 1;
      const wild = (m: number): number => Math.sin(seed * m) * 0.5;
      const along = (r - (row.length - 1) / 2) * APART + (i - (n - 1) / 2) * 120 + wild(12.9) * 34;
      const [x, z] = [g.x + g.right[0] * along, g.z + g.right[1] * along];
      const foot: [number, number, number] = [g.x + g.right[0] * (r - (row.length - 1) / 2) * APART * 0.6, g.y, g.z + g.right[1] * (r - (row.length - 1) / 2) * APART * 0.6];
      const size = (k.size ?? 1) * (0.35 + 0.65 * good);
      const full = 0.3 + 0.7 * good;
      const base = { a: k.a, b: k.b ?? k.a, size, full, seed, picture: k.picture ? pictures.indexOf(k.picture) : 0 };
      if (k.picture && base.picture < 0) throw new Error(`fireworks: no picture "${k.picture}"`);
      if (k.sort === 'fan') {
        out.push({ ...base, sort: 'fan', x: foot[0], y: g.y + 2, z: foot[2], at: at + i * 0.12 });
        continue;
      }
      const y = g.y + (k.high ?? 300) * (0.72 + 0.28 * good) + wild(7.3) * 40;
      const climb = CLIMB + (1 - good) * 0.35;
      out.push({ ...base, sort: 'rise', a: 'gold', b: 'gold', size: 1, full: 1, x, y, z, at: at + i * 0.09, from: foot, life: climb });
      out.push({ ...base, sort: k.sort, x, y, z, at: at + climb });
      if (k.core) out.push({ ...base, sort: 'core', a: k.core, b: k.core, x, y, z, at: at + climb });
    }
  }
  return out;
}
