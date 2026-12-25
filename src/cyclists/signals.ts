// Traffic lights as cyclists see them: every crossroads with mapped signals has two sides that take
// turns. Used while the switch `signals` is off; with it on, src/signals/ is the clock for all.
import { clusters, NEAR } from '../signals/plan';
import type { RoadGraph } from '../traffic/lanes';
import type { Lights } from '../traffic/sim';

const GREEN = [26, 18] as const;
const YELLOW = 3;
/** Red for everybody, so that the crossroads gets empty. */
const EMPTY = 3;
export const CYCLE = GREEN[0] + GREEN[1] + 2 * (YELLOW + EMPTY);

interface Crossroads {
  posts: { x: number; z: number }[];
  /** Direction of its main road. */
  ux: number;
  uz: number;
  shift: number;
}

export class Signals implements Lights {
  readonly groups: Crossroads[];
  private of = new Map<number, number>();

  constructor(graph: RoadGraph, posts: readonly { x: number; z: number }[], junction: readonly boolean[]) {
    this.groups = clusters([...posts].reverse()).map((group, i) => ({ posts: group, ux: 0, uz: 1, shift: (i * 17) % CYCLE }));
    graph.nodes.forEach((n, i) => {
      if (!junction[i]) return;
      const g = this.groups.findIndex((k) => k.posts.some((p) => Math.hypot(p.x - n.x, p.z - n.z) < NEAR));
      if (g >= 0) this.of.set(i, g);
    });
    const widest = this.groups.map(() => 0);
    for (const s of graph.segments) {
      for (const n of [s.a, s.b]) {
        const g = this.of.get(n);
        if (g === undefined || s.road.width <= widest[g]! || s.len < 1) continue;
        widest[g] = s.road.width;
        Object.assign(this.groups[g]!, { ux: (s.bx - s.ax) / s.len, uz: (s.bz - s.az) / s.len });
      }
    }
  }

  at(node: number, ux: number, uz: number, time: number): ReturnType<Lights['at']> {
    const group = this.of.get(node);
    if (group === undefined) return null;
    const g = this.groups[group]!;
    const main = Math.abs(ux * g.ux + uz * g.uz) > Math.SQRT1_2;
    let t = (time + g.shift) % CYCLE;
    if (!main) t = (t - GREEN[0] - YELLOW - EMPTY + CYCLE) % CYCLE;
    const green = GREEN[main ? 0 : 1];
    return { group, light: t < green ? 'green' : t < green + YELLOW ? 'yellow' : 'red' };
  }
}
