// Where a track crosses roads, which the tram keeps free, and those with traffic lights, and what it sees there:
// the same clock as the lamps and the cars (src/signals/plan.ts, switch `signals`).
import { Grid } from '../../core/grid';
import type { RoadLine } from '../../core/types';
import { AMBER, phaseAt, type ArmAt, type Junction, type SignalPlan } from '../../signals/plan';
import type { RoadGraph } from '../lanes';
import type { Mouth, TrackLight } from '../sim';
import type { RailPath } from './path';

/** Metres before the edge of the first road it crosses where the tram stops. */
const BEFORE = 2.5;
/** Farther along the track than this it is the same junction for a second time. */
const AGAIN = 80;
/** Behind a line so close before another the tram, up to 40 m long, would stand on the first road: it goes there only when
 * it finds the second one green too, or as soon as can be. */
const JOIN = 45;
/** From a standstill to the second line: so fast it pulls away, m/s². */
const PULL = 1;
/** So close they are one place: the first light counts for both, the cars at the second let the tram pass (`letRailsPass` in sim.ts). */
const TOGETHER = 12;
/** Seconds it may wait at the second one, its rear on the first road: tried in this order until it is not held at the
 * first one for longer than `MOST` seconds and has `GO` seconds of green there to pull away. */
const WAITS = [0, 6, 12, 18, 26, 36];
const MOST = 75;
const GO = 10;
/** Seconds the lights are looked at for that. */
const LOOKED = 1200;
/** Nearer to each other than this two roads across the track are one place. */
const ONE = 6;
/** Roads more in line with the track than this are run along, not crossed. */
const ALONG = 0.85;

/** Every road for cars that the track crosses: where on the track, how squarely (1 = at a right angle), and the direction of the track. */
function crossed(graph: RoadGraph, path: RailPath): { s: number; square: number; road: RoadLine; x: number; z: number; ux: number; uz: number }[] {
  const roads = new Grid<RoadGraph['segments'][number]>(32);
  for (const s of graph.segments) {
    if (s.len > 0.05 && !s.road.bridge && !s.road.tunnel && Math.min(...(s.cost['car'] ?? [Infinity])) < 100) roads.add(s, Math.min(s.ax, s.bx), Math.min(s.az, s.bz), Math.max(s.ax, s.bx), Math.max(s.az, s.bz));
  }
  const found: ReturnType<typeof crossed> = [];
  for (let i = 0; i + 1 < path.points.length; i++) {
    const [a, b] = [path.points[i]!, path.points[i + 1]!];
    const len = b.s - a.s;
    const [ux, uz] = [(b.x - a.x) / len, (b.z - a.z) / len];
    for (const r of roads.around((a.x + b.x) / 2, (a.z + b.z) / 2, len / 2 + 1)) {
      const [rx, rz] = [(r.bx - r.ax) / r.len, (r.bz - r.az) / r.len];
      const across = ux * rz - uz * rx;
      if (Math.abs(ux * rx + uz * rz) > ALONG) continue;
      const [dx, dz] = [r.ax - a.x, r.az - a.z];
      const t = (dx * rz - dz * rx) / across;
      const k = (dx * uz - dz * ux) / across;
      if (t < 0 || t >= len || k < 0 || k > r.len) continue;
      found.push({ s: a.s + t, square: Math.abs(across), road: r.road, x: a.x + ux * t, z: a.z + uz * t, ux, uz });
    }
  }
  return found.sort((p, q) => p.s - q.s);
}

/** The roads across the track, those close together as one: a tram does not stop on them. Drives and yards do not count. */
export function trackMouths(graph: RoadGraph, path: RailPath): Mouth[] {
  const out: Mouth[] = [];
  for (const c of crossed(graph, path)) {
    if (c.road.class === 'service') continue;
    const [from, to] = [c.s - (c.road.width / 2 + BEFORE) / c.square, c.s + c.road.width / 2 / c.square];
    const last = out[out.length - 1];
    if (last && from < last.to + ONE) [last.from, last.to] = [Math.min(last.from, from), Math.max(last.to, to)];
    else out.push({ from, to });
  }
  return out;
}

export function trackLights(plan: SignalPlan, graph: RoadGraph, path: RailPath): TrackLight[] {
  const found = crossed(graph, path).flatMap((c): { s: number; junction: Junction; arm: ArmAt }[] => {
    const arm = plan.armAt(c.x, c.z, c.ux, c.uz);
    return arm ? [{ s: c.s - (c.road.width / 2 + BEFORE) / c.square, junction: arm.junction, arm }] : [];
  });
  found.sort((p, q) => p.s - q.s);
  // one line before the first road of each junction
  const last = new Map<Junction, number>();
  const lines = found.filter((f) => {
    const before = last.get(f.junction) ?? -Infinity;
    last.set(f.junction, f.s);
    return f.s - before > AGAIN;
  });
  const out: TrackLight[] = [];
  let next: { s: number; open(t: number): boolean } | null = null;
  const apart = lines.filter((l, i) => !i || l.s - lines[i - 1]!.s > TOGETHER);
  for (const { s, arm } of apart.reverse()) {
    const green = (t: number): boolean => phaseAt(arm, t) === 'green';
    const then: typeof next = next && next.s - s < JOIN ? next : null;
    const open: (t: number) => boolean = then ? both(green, then.open, Math.round(Math.sqrt((2 * (then.s - s)) / PULL))) : green;
    out.unshift({
      s,
      light: () => {
        const t = plan.now;
        if (open(t)) return 'green';
        // whoever is too near to stop goes on, as at a light that has just changed
        if (phaseAt(arm, t) === 'amber' || (green(t) && open(t - AMBER))) return 'yellow';
        return 'red';
      },
    });
    next = { s, open };
  }
  return out;
}

/** The longest times with green and without. */
function longest(open: (t: number) => boolean): { green: number; red: number } {
  const out = { green: 0, red: 0 };
  let [last, run] = [false, 0];
  for (let t = 0; t < LOOKED; t++) {
    const now = open(t);
    run = now === last ? run + 1 : 1;
    last = now;
    if (now) out.green = Math.max(out.green, run);
    else out.red = Math.max(out.red, run);
  }
  return out;
}

/** Green here, and there when the tram arrives (`after` seconds later) or as soon after as makes it go often enough. */
function both(here: (t: number) => boolean, there: (t: number) => boolean, after: number): (t: number) => boolean {
  for (const wait of WAITS) {
    const open = (t: number): boolean => {
      if (!here(t)) return false;
      for (let k = 0; k <= wait; k++) if (there(t + after + k)) return true;
      return false;
    };
    const { green, red } = longest(open);
    if (red <= MOST && green >= GO) return open;
  }
  return here;
}
