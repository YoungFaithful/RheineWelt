// The lanes of a motorway along a race: how many there are at each place, and which one somebody takes who drives there. Pure.

/** From `s` metres on: `count` lanes `width` wide, the left edge of the leftmost one `left` metres right of the line. Ordered by `s`. */
export type Lanes = readonly { s: number; left: number; count: number; width: number }[];

/** Somebody else on the road, seen from the one who chooses: metres right of the line, bumper to bumper ahead (negative: behind), m/s, half his width. */
export interface Seen {
  side: number;
  gap: number;
  /** Bumper to bumper to the rear: what lies between his nose and one's own tail, when he is behind. */
  behind: number;
  speed: number;
  halfWidth: number;
}

export function lanesAt(lanes: Lanes, s: number): Lanes[number] {
  let [a, b] = [0, lanes.length - 1];
  while (a < b) {
    const m = (a + b + 1) >> 1;
    if (lanes[m]!.s <= s) a = m;
    else b = m - 1;
  }
  return lanes[a]!;
}

/** Middle of lane `k` (0 = the leftmost), metres right of the line. */
export const laneSide = (l: Lanes[number], k: number): number => l.left + (Math.max(0, Math.min(l.count - 1, k)) + 0.5) * l.width;

/** The lane that lies nearest to `side`. */
export const laneOf = (l: Lanes[number], side: number): number => Math.max(0, Math.min(l.count - 1, Math.round((side - l.left) / l.width - 0.5)));

/** Metres a lane has to be free to the side of one's middle. */
const CLEAR = 1.35;

/** How fast one could go in a lane, m/s: as fast as `want`, or held up by whoever is in it ahead. */
function pace(seen: readonly Seen[], side: number, want: number, brake: number): number {
  let v = want;
  for (const o of seen) if (o.gap > -1 && Math.abs(o.side - side) < CLEAR + o.halfWidth) v = Math.min(v, Math.sqrt(o.speed * o.speed + 2 * brake * 0.6 * Math.max(0, o.gap - 4)));
  return v;
}

/** Is there room to move over at `speed`: nobody beside, nobody close ahead, nobody coming from behind who would have to brake hard. */
function room(seen: readonly Seen[], side: number, speed: number): boolean {
  return !seen.some((o) => {
    if (Math.abs(o.side - side) >= CLEAR + o.halfWidth) return false;
    if (o.gap > 0) return o.gap < 6 + Math.max(0, speed - o.speed) * 1.6;
    if (o.behind > 0) return o.behind < 5 + Math.max(0, o.speed - speed) * 2;
    return true; // level with one another
  });
}

/**
 * The lane somebody racing takes: his own as long as he gets on in it; held up, the next one where he gets on faster, the left one
 * first. `pick` = his lane now.
 */
export function chooseLane(l: Lanes[number], pick: number, seen: readonly Seen[], speed: number, want: number, brake: number): number {
  const own = pace(seen, laneSide(l, pick), want, brake);
  if (own >= Math.min(want, speed + 12) * 0.985) return pick;
  let best = pick;
  let fast = own + 1.5; // not for next to nothing
  for (const k of [pick - 1, pick + 1]) {
    if (k < 0 || k >= l.count || !room(seen, laneSide(l, k), speed)) continue;
    const v = pace(seen, laneSide(l, k), want, brake);
    if (v > fast) [best, fast] = [k, v];
  }
  return best;
}
