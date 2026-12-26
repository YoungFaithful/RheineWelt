// The cast-iron park railing along the moat and the Itter (tools/assets/finer/railing.py): posts that stand upright
// by themselves and rails that run from joint to joint. Which panels wear it, and where posts stand. No three.js
// objects of its own; the drawing is in ../barriers/layer.ts.
import { isOn } from '../../core/switches';
import type { Panel } from '../barriers/plan';
import { shapes, type Shapes } from './load';

/** Posts closer than this to the last one are left out: the map's line has points half a metre apart in its bends. */
const CLOSE = 1.3;
/** Gap in the mapped line that the rails bridge. */
const BRIDGE = 1.3;

/** Which rails a panel gets: three rails for the posts-and-rails at the moat, bars for the mapped fence at the water. */
export const railOf = (p: Panel): 'rails' | 'bars' | null => (p.sort === 'pond' ? 'rails' : p.sort === 'rail' && p.colour === 'patina' ? 'bars' : null);

export interface PostAt {
  /** Number of the panel it falls with. */
  panel: number;
  at: [number, number, number];
}

const same = (a: readonly number[], b: readonly number[]): boolean => Math.hypot(a[0]! - b[0]!, a[2]! - b[2]!) < 0.02;

/** Posts of a list of panels: at both ends of every run and at the joints between, none on top of another. */
export function postsOf(panels: readonly Panel[]): PostAt[] {
  const out: PostAt[] = [];
  let last: [number, number, number] | null = null;
  panels.forEach((p, i) => {
    const kind = railOf(p);
    if (!kind) return;
    const before = panels[i - 1];
    const goesOn = before && railOf(before) === kind && same(before.b, p.a);
    if (!goesOn) out.push({ panel: i, at: (last = p.a) });
    const next = panels[i + 1];
    const end = !next || railOf(next) !== kind || !same(p.b, next.a);
    const far = (q: readonly number[]): number => Math.hypot(q[0]! - last![0], q[2]! - last![2]);
    if (end && far(p.b) < CLOSE * 0.6 && !same(out[out.length - 1]!.at, panels[i]!.a)) out.pop(); // the last post but one stands too near to the end
    if (end || far(p.b) >= CLOSE) out.push({ panel: i, at: (last = p.b) });
  });
  return out;
}

/** Short panels that close a small gap between two runs of the same kind (the map splits a line there). */
export function bridges(panels: readonly Panel[]): Panel[] {
  const starts = panels.filter((p, i) => railOf(p) && !(panels[i - 1] && same(panels[i - 1]!.b, p.a)));
  const ends = panels.filter((p, i) => railOf(p) && !(panels[i + 1] && same(p.b, panels[i + 1]!.a)));
  return ends.flatMap((e) => {
    const s = starts.find((q) => q.sort === e.sort && !same(q.a, e.b) && Math.hypot(q.a[0] - e.b[0], q.a[2] - e.b[2]) < BRIDGE);
    return s ? [{ ...e, a: e.b, b: s.a }] : [];
  });
}

let made: Promise<Shapes | null> | null = null;
/** Null when the switch is off or the file is missing: the old shapes stand then. */
export const railingShapes = (): Promise<Shapes | null> =>
  (made ??= isOn('finerProps')
    ? shapes('railing.glb', ['position', 'normal', 'color'], 3).catch((e) => {
        console.warn('world: railing not loaded, the simple one is drawn', e);
        return null;
      })
    : Promise.resolve(null));
