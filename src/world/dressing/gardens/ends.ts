// No fence stops in mid-run (switch `straightFences`): a border between gardens goes on to the wall, fence or pavement
// ahead of it, turns to one beside it, or loses the leg that leads nowhere; a baked front garden fence goes on along the
// pavement as far as its plot does and then turns in to the house. Pure; the same whichever square asks.
import type { BarrierRun } from '../../barriers/plan';
import type { Site } from '../site';
import { Surface } from '../surface-map';
import { Lines, straight } from './borders';

/** What the end of a line must know of the place. */
export interface Place {
  site: Site;
  /** Fences, walls and hedges that stand already. */
  fences: Lines;
  /** Drives and other ways that stay open. */
  taken(x: number, z: number): boolean;
  /** Ground nobody can have: a yard, water, a house. */
  shut(x: number, z: number): boolean;
  /** Whose garden it is; 0 = nobody's. */
  owner(x: number, z: number): number;
}

type Point = [x: number, z: number];
/** Near enough to a wall, a fence or a pavement to end at it. */
const AT = 0.45;
/** How far an end goes on, and how far it turns aside. */
const ON = 10;
const ASIDE = 5;
/** A leg that leads nowhere goes when it is not longer than this. */
const LEG = 6;
/** Along the pavement, and in from it to the house. */
const ALONG = 16;
const IN = 16;

export const metres = (l: readonly number[]): number => {
  let sum = 0;
  for (let i = 0; i + 3 < l.length; i += 2) sum += Math.hypot(l[i + 2]! - l[i]!, l[i + 3]! - l[i + 1]!);
  return sum;
};
const flip = (l: readonly number[]): number[] => {
  const out: number[] = [];
  for (let i = l.length - 2; i >= 0; i -= 2) out.push(l[i]!, l[i + 1]!);
  return out;
};

function touches(p: Place, x: number, z: number): boolean {
  if (p.taken(x, z)) return true;
  const r = AT;
  for (let a = 0; a < 8; a++) {
    const [px, pz] = [x + r * Math.cos((a * Math.PI) / 4), z + r * Math.sin((a * Math.PI) / 4)];
    if (p.site.houses.has(px, pz) || p.site.surface.at(px, pz) !== Surface.none || p.shut(px, pz)) return true;
  }
  return false;
}

/** From a point straight on to what stands there; null = nothing within `reach`. `but` = the line itself among `others`. */
function onTo(p: Place, others: Lines, but: number, [x, z]: Point, ux: number, uz: number, reach: number): Point | null {
  for (let d = 0.1; d <= reach; d += 0.1) {
    const [px, pz] = [x + ux * d, z + uz * d];
    if (p.site.houses.has(px, pz)) return [px - ux * 0.02, pz - uz * 0.02];
    if (others.distance(px, pz, 0.12, but) < 0.12) return [px, pz];
    if (p.site.surface.at(px, pz) !== Surface.none || p.taken(px, pz) || p.shut(px, pz)) return d > 0.3 ? [px - ux * 0.16, pz - uz * 0.16] : [x, z];
  }
  return null;
}

/** Gives every end of the borders something to end at; a line of null is left out. */
export function closeEnds(lines: readonly number[][], p: Place): (number[] | null)[] {
  const out: (number[] | null)[] = lines.map((l) => [...l]);
  const all = new Lines();
  for (const l of p.fences.all()) all.add(l);
  const ids = lines.map((l) => all.add(l));
  for (let round = 0; round < 3; round++) {
    let changed = false;
    for (const [i, first] of out.entries()) {
      if (!first) continue;
      const me = ids[i]!;
      const good = (l: readonly number[]): boolean => {
        const [x, z] = l.slice(-2) as Point;
        return all.distance(x, z, AT, me) < AT || touches(p, x, z);
      };
      if (good(first) && good(flip(first)) && metres(first) > 0.9) continue;
      /** The line with its last point closed; null = nothing of it is left. */
      const closed = (l: number[]): number[] | null => {
        for (;;) {
          if (good(l)) return l;
          const [ax, az, x, z] = l.slice(-4) as [number, number, number, number];
          const leg = Math.hypot(x - ax, z - az) || 1;
          const [ux, uz] = [(x - ax) / leg, (z - az) / leg];
          const on = onTo(p, all, me, [x, z], ux, uz, ON);
          if (on) return [...l.slice(0, -2), ...on];
          const aside = [[-uz, ux], [uz, -ux]].map(([a, b]) => onTo(p, all, me, [x, z], a!, b!, ASIDE)).filter((q) => q !== null);
          aside.sort((a, b) => Math.hypot(a[0] - x, a[1] - z) - Math.hypot(b[0] - x, b[1] - z));
          if (aside[0] && leg > 1.5) return [...l, ...aside[0]];
          if (l.length > 4 && leg <= LEG) l = l.slice(0, -2);
          else return good(flip(l)) && metres(l) > 2 ? l : null;
        }
      };
      const l = closed(first);
      const back = l && closed(flip(l));
      out[i] = back && (metres(back) > 2.5 || (good(back) && good(flip(back)) && metres(back) > 0.9)) ? flip(back) : null;
      if (out[i]?.join() === first.join()) continue;
      changed = true;
      all.remove(me);
      if (out[i]) ids[i] = all.add(out[i]!);
    }
    if (!changed) break;
  }
  return out;
}

/** What the baked front garden fences of a square lack: from each end that stands free on along the pavement and in to the house. */
export function goOn(runs: readonly BarrierRun[], gates: readonly (readonly number[])[], hedges: readonly (readonly number[])[], p: Place): BarrierRun[] {
  const more: BarrierRun[] = [];
  const all = new Lines();
  const ids = runs.map((r) => all.add(r.line));
  const doors = new Lines(); // without the gates
  const own = runs.map((r) => doors.add(r.line));
  for (const g of gates) all.add(g);
  for (const h of hedges) (all.add(h), doors.add(h));
  runs.forEach((run, i) => {
    if (run.why !== 'front garden') return;
    const me = ids[i]!;
    for (const line of [run.line, flip(run.line)]) {
      const [ax, az, x, z] = line.slice(-4) as [number, number, number, number];
      if (all.distance(x, z, 0.7, me) < 0.7 || p.site.houses.has(x, z)) continue;
      const l = Math.hypot(x - ax, z - az) || 1;
      let [ux, uz] = [(x - ax) / l, (z - az) / l];
      // straight on another piece begins: an open gateway
      if ([0.8, 1.2, 1.6].some((d) => doors.distance(x + ux * d, z + uz * d, 0.3, own[i]) < 0.3)) continue;
      // which side the pavement is on, and how far from the line it begins (a fence may stand on its edge)
      const paved = (px: number, pz: number, o: number): boolean => p.site.surface.at(px - uz * o, pz + ux * o) !== Surface.none;
      const s = paved(x, z, 1.2) ? 1 : -1;
      if (!paved(x, z, 1.2 * s) || paved(x, z, -1.2 * s)) continue;
      const edge = (px: number, pz: number): number | null => {
        for (let d = -1; d < 1.6; d += 0.1) if (paved(px, pz, d * s)) return d;
        return null;
      };
      const off = edge(x, z)!;
      const mine = p.owner(x + uz * s * 1.5, z - ux * s * 1.5);
      const way: Point[] = [[x, z]];
      let met = false;
      let [px, pz] = [x, z];
      for (let d = 0; d < ALONG; d += 0.5) {
        let [qx, qz] = [px + ux * 0.5, pz + uz * 0.5];
        if (all.distance(qx, qz, 0.3, me) < 0.3 || p.site.houses.has(qx, qz)) {
          way.push([qx, qz]);
          met = true;
          break;
        }
        // a drive or a path across
        const [gx, gz] = [qx + uz * s * 1.2, qz - ux * s * 1.2];
        if (p.site.surface.at(gx, gz) !== Surface.none || p.taken(qx, qz) || p.shut(gx, gz)) {
          met = true;
          break;
        }
        // the pavement turns away, or the next plot begins
        const now = edge(qx, qz);
        if (now === null || p.owner(qx + uz * s * 1.5, qz - ux * s * 1.5) !== mine) break;
        const by = Math.max(-0.15, Math.min(0.15, now - off));
        [qx, qz] = [qx - uz * s * by, qz + ux * s * by];
        const m = Math.hypot(qx - px, qz - pz);
        [ux, uz] = [(qx - px) / m, (qz - pz) / m];
        [px, pz] = [qx, qz];
        way.push([px, pz]);
      }
      // in to the house
      if (!met) {
        const wall = onTo(p, all, me, [px, pz], uz * s, -ux * s, IN);
        if (wall) way.push(wall);
      }
      const made = straight(way, 0.3).flat().map((v) => Math.round(v * 100) / 100);
      if (metres(made) < 0.5) continue;
      const { t, h, c, crest, id, from, why } = run;
      more.push({ t, h, from, why, line: made, ...(c ? { c } : {}), ...(crest ? { crest } : {}), ...(id ? { id } : {}) });
      all.add(made);
    }
  });
  return more;
}
