// The overhead line of the railway (switch `railWires`): which mast stands where, and every wire as a list of straight pieces.
// The rules with their reasons: docs/dev/rail-wires.md. Pure; runs in the worker of the street kit.
// One or two tracks: a mast beside each track, or one mast with a beam over both. More tracks side by side: wires across them
// all between two tall masts, as in stations.
import type { RailLine } from '../../core/types';
import { face, type Rect } from '../dressing/geometry';
import type { Placed } from '../dressing/catalogue';
import type { Area, Site, SiteTile } from '../dressing/site';
import { Surface } from '../dressing/surface-map';
import { RingIndex, Squares } from '../lines';
import { missing, placeAt, runsOf, Tracks, type LineKind, type Place, type Run } from '../tram-wires/tracks';
import { RAIL_MAST, RAIL_MASTS, TALL_RAIL_MAST } from './mast-model';

/** Metres from the rail up to the contact wire; the collectors of the trains end just below it (src/traffic/stock/sbahn.ts: 5.45 m). */
export const CONTACT = 5.5;
/** The carrying wire over it: at a support, and half way between two. */
const CARRY = 1.6;
const SAG = 0.6;
/** At every other support the wire is held this far to the left, then to the right, so that it wears the collectors evenly. */
const ZIGZAG = 0.25;
/** From the middle of a track to a mast: at best, at least, and the longest single arm. */
const BESIDE = 3;
const CLEAR = 2.3;
const ARM = 5.6;
/** The longest beam from one mast, and the widest field of tracks that wires span. */
const BEAM = 10.5;
const FIELD = 42;
/** Tracks nearer to each other than this have no mast between them where there is a choice. */
const TOGETHER = 6.4;
/** A mast may look for its place so far beside the outer track. */
const OUT = 9;
/** Its foot may lie so far under the rail (on a bank) or over it (in a cutting). */
const DOWN = 4.5;
const UP = 2.5;
const APART = 3;
const SLIDES = [0, 2, -2, 4, -4, 7, -7, 10, -10, 14, -14];
/** Under a bridge the wires keep this far below its beams, and come down to there at these slopes. Under LEAST the wire is left out. */
const UNDER = 0.25;
const LEAST = 4.9;
const SLOPE = 0.02;
const DIP = 0.12;
/** What lies lower than this over the rail is no bridge. */
const HEAD = 3;

/** Half widths in metres. */
const WIRE = 0.007;
const ROPE = 0.006;
const DROPPER = 0.003;
const TUBE = 0.028;
const INSULATOR = 0.055;
const CHORD = 0.05;

export interface RailWires {
  masts: Placed[];
  /** Pieces, seven numbers each: from x, y, z to x, y, z, and half the width. */
  wires: number[];
  /** Supports by kind; `bridge`: under one, where none is needed; `hall`: inside a house; `none`: no place found. */
  stats: Record<'arms' | 'beam' | 'field' | 'bridge' | 'hall' | 'none', number>;
}

type P3 = [number, number, number];
interface Hung {
  t: number;
  run: Run;
  s: number;
}
interface Foot {
  t: number;
  x: number;
  z: number;
  y: number;
}

const ends = (r: RailLine): string[] => [[r.line[0]!, r.line[1]!], [r.line.at(-2)!, r.line.at(-1)!]].map(([x, z]) => `${Math.round(x! * 5)},${Math.round(z! * 5)}`);

/** Tracks the map calls electrified; and a running line without that tag that goes on at both ends in tracks that are. */
export function wiredIn(tiles: readonly { rails?: readonly RailLine[] }[]): (r: RailLine) => boolean {
  const open = (r: RailLine): boolean => r.class === 'rail' && !r.tunnel;
  const at = new Set(tiles.flatMap((t) => (t.rails ?? []).filter((r) => open(r) && r.electrified === 'contact_line').flatMap(ends)));
  return (r) => open(r) && (r.electrified === 'contact_line' || (r.electrified === undefined && !r.service && ends(r).every((e) => at.has(e))));
}

export function planRailWires(site: Site, tiles: readonly SiteTile[], objects: readonly Placed[], own: Area | null): RailWires {
  const { beams } = site;
  const out: RailWires = { masts: [], wires: [], stats: { arms: 0, beam: 0, field: 0, bridge: 0, hall: 0, none: 0 } };
  const kind: LineKind = { wired: wiredIn(tiles), apart: 60, least: 27, aside: 0.45 };
  const runs = tiles.flatMap((t) => runsOf(t.id, t.rails ?? [], kind));
  if (!runs.length) return out;
  const tracks = new Tracks(runs);
  /** Every track, with a wire or without: no mast stands in its way. */
  const all = new Tracks(tiles.flatMap((t) => runsOf(t.id, t.rails ?? [], { ...kind, wired: (r) => !r.tunnel })));
  const ownId = own && `${Math.round(own.x0 / (own.x1 - own.x0))}_${Math.round(own.z0 / (own.z1 - own.z0))}`;
  const isOwn = (tile: string): boolean => !own || tile === ownId;
  const halls = new RingIndex(tiles.flatMap((t) => t.buildings.filter((b) => (b.h ?? 9) >= 4.5).map((b) => b.ring)));
  const masts = new Squares<Placed>(6);
  const nearMasts = (x: number, z: number): readonly Placed[] => masts.in(masts.of(x), masts.of(z));
  const posts = new Squares<Placed>(4);
  for (const o of objects) posts.add(o.x - 1, o.x + 1, o.z - 1, o.z + 1, o);
  const decks = new Map(site.decks.flatMap((d) => d.ways.map((w) => [w, d] as const)));

  // ---- heights
  const wayAt = (r: Run, s: number): string | null => {
    let i = 1;
    while (i < r.at.length - 1 && r.at[i]! < s) i++;
    return r.bridge[i - 1]!;
  };
  /** The deck this track runs on, at a point; null = it lies on the ground. */
  const deckAt = (way: string | null, x: number, z: number): number | null => {
    const line = way && decks.get(way)?.line;
    if (!line) return null;
    let [best, d0] = [null as number | null, Infinity];
    for (let i = 0; i + 1 < line.length; i++) {
      const [a, b] = [line[i]!, line[i + 1]!];
      const [dx, dz] = [b[0] - a[0], b[2] - a[2]];
      const f = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[2]) * dz) / (dx * dx + dz * dz || 1)));
      const d = Math.hypot(a[0] + dx * f - x, a[2] + dz * f - z);
      if (d < d0) [d0, best] = [d, a[1] + (b[1] - a[1]) * f];
    }
    return best;
  };
  /** Top of the rail; at an open end from that point alone, so that the next tile finds the same. */
  const railAt = (r: Run, s: number): number | null => {
    const by = Math.min(6, s, r.long - s);
    const p = placeAt(r, s);
    const deck = deckAt(wayAt(r, s), p.x, p.z);
    if (deck !== null) return deck;
    const at = [-by, 0, by].map((d) => placeAt(r, s + d)).map((q) => site.standAt(q.x, q.z));
    return at[1] === null ? null : at.reduce<number>((n, y) => n + (y ?? at[1]!), 0) / 3;
  };
  /** The lowest beam over a track and two metres before and behind; Infinity = open sky. */
  const beamOver = (p: Place, rail: number): number => (beams ? Math.min(...[-2, -1, 0, 1, 2].map((d) => beams.over(p.x + p.ux * d, p.z + p.uz * d, rail + HEAD))) : Infinity);

  /** What one track's wires do along it, worked out once: metres along, contact wire, and the room over it. */
  interface Profile {
    /** Places where a bridge leaves less room than the wires want. */
    low: { d: number; down: number; room: number }[];
    /** … and where it leaves too little: no wire there, and the wire beside it stays as it is. */
    shut: number[];
  }
  const profiles = new Map<Run, Profile>();
  const profile = (r: Run): Profile => {
    const known = profiles.get(r);
    if (known) return known;
    const low: Profile['low'] = [];
    const shut: number[] = [];
    if (beams) for (let d = 0; ; d = Math.min(r.long, d + 1)) {
      const rail = railAt(r, d);
      const beam = rail === null ? Infinity : beamOver(placeAt(r, d), rail);
      if (rail !== null && beam - UNDER < rail + LEAST) shut.push(d);
      else if (rail !== null && beam < rail + CONTACT + CARRY + UNDER) {
        const down = Math.max(0, rail + CONTACT + UNDER - beam);
        low.push({ d, down, room: Math.max(0.06, beam - UNDER - rail - CONTACT + down) });
      }
      if (d >= r.long) break;
    }
    const made = { low, shut };
    profiles.set(r, made);
    return made;
  };
  /** The contact wire at a point of a track; `room` = most the carrying wire may lie over it. */
  const contactAt = (r: Run, s: number): { y: number; room: number } | null => {
    const rail = railAt(r, s);
    if (rail === null || profile(r).shut.some((d) => Math.abs(d - s) < 1)) return null;
    let [down, room] = [0, Infinity];
    for (const l of profile(r).low) {
      // the next tile knows nothing of this bridge: at the border the wires are back at their height
      const most = Math.max(0.5, s < l.d ? l.d : r.long - l.d);
      const off = Math.abs(s - l.d);
      down = Math.max(down, l.down * (1 - off / Math.min(most, Math.max(0.5, l.down / SLOPE))));
      const by = Math.min(most, (CARRY - l.room) / DIP);
      if (off < by) room = Math.min(room, l.room + ((CARRY - l.room) * off) / by);
    }
    return { y: rail + CONTACT - down, room };
  };
  const pierces = (a: readonly number[], b: readonly number[]): boolean => {
    if (!beams) return false;
    const n = Math.max(1, Math.ceil(Math.hypot(b[0]! - a[0]!, b[2]! - a[2]!) * 2));
    for (let k = 0; k <= n; k++) {
      const [x, y, z] = [0, 1, 2].map((c) => a[c]! + ((b[c]! - a[c]!) * k) / n) as P3;
      if (beams.over(x, z, y - 3.2) < y + 0.05) return true;
    }
    return false;
  };

  // ---- supports
  const free = (x: number, z: number, rail: number, tall: boolean): number | null => {
    const q: Rect = { x, z, hx: 0.25, hz: 0.25, r: 0 };
    if (all.away(x, z, CLEAR) < CLEAR || site.houses.has(x, z)) return null;
    if (nearMasts(x, z).some((o) => Math.hypot(o.x - x, o.z - z) < APART)) return null;
    const high = tall ? 14 : 9.4;
    // on a drawn bridge that lies as high as the track: on top of it
    let deck = beams?.over(x, z, rail - 2.5) ?? Infinity;
    if (deck < rail + 0.8) {
      for (let up = deck; up < rail + 0.8; up = beams!.over(x, z, up + 0.02)) deck = up;
      return beams!.over(x, z, deck + 0.02) < deck + high ? null : deck;
    }
    const on = site.surface.at(x, z);
    if (on === Surface.lane || on === Surface.drive || on === Surface.kerb) return null;
    const y = site.standAt(x, z);
    if (y === null || y < rail - DOWN || y > rail + UP) return null;
    if (deck < y + high) return null;
    if (on === Surface.none && site.roads.clearance(x, z, 15) < 0) return null;
    if (posts.in(posts.of(x), posts.of(z)).some((o) => Math.hypot(o.x - x, o.z - z) < 1)) return null;
    return site.trunk(q, 0.6) || site.taken.touches(q, 0.2) || site.kept(x, z, 0.3) || site.atDeck(x, z, 0.3, tall ? 13.5 : 9) ? null : y;
  };

  const held = new Map<Run, { s: number; side: number }[]>();
  const turn = new Map<Run, number>();
  const support = (run: Run, s0: number): void => {
    const mine = isOwn(run.tile);
    interface Choice {
      kind: 'arms' | 'beam' | 'field';
      cost: number;
      p: Place;
      hung: Hung[];
      feet: Foot[];
      /** Which foot carries which track. */
      by: number[];
    }
    const offers: Choice[] = [];
    let [hall, bridge] = [true, false];
    // a mast of the tracks beside may carry these too: first the lines through those
    const q0 = placeAt(run, s0);
    const known = nearMasts(q0.x, q0.z).slice(0, 4).map((o) => (o.x - q0.x) * q0.ux + (o.z - q0.z) * q0.uz).filter((d) => Math.abs(d) < 6);
    for (const slide of [...known, ...SLIDES]) {
      const s = s0 + slide;
      if (s < 1 || s > run.long - 1) continue;
      const p = placeAt(run, s);
      if (halls.has(p.x, p.z)) continue;
      hall = false;
      const c = contactAt(run, s);
      if (!c) continue;
      if (c.room < CARRY + 1) {
        bridge = true;
        continue;
      }
      const rail = c.y - CONTACT;
      const across = tracks.across(p, 60).filter((h) => {
        const o = contactAt(h.run, h.s);
        return o && Math.abs(o.y - c.y) < 1.2 && o.room >= CARRY + 1 && !halls.has(p.x - p.uz * h.t, p.z + p.ux * h.t);
      });
      const hung = block(across);
      if (!hung.length) continue;
      const [lo, hi] = [hung[0]!.t, hung.at(-1)!.t];
      const spot = (t: number, tall: boolean): Foot | null => {
        const [x, z] = [p.x - p.uz * t, p.z + p.ux * t];
        const there = nearMasts(x, z).find((o) => Math.hypot(o.x - x, o.z - z) < 0.4 && o.y > rail - DOWN && o.y < rail + UP && (!tall || o.model === TALL_RAIL_MAST));
        const y = there ? there.y : free(x, z, rail, tall);
        return y === null ? null : { t, x, z, y };
      };
      const beside = (from: number, dir: 1 | -1, tall: boolean): Foot | null => {
        for (const d of [BESIDE, 3.4, 2.7, CLEAR + 0.05]) {
          const f = spot(from + dir * d, tall);
          if (f) return f;
        }
        for (let d = 3.8; d <= OUT; d += 0.4) {
          const f = spot(from + dir * d, tall);
          if (f) return f;
        }
        return null;
      };
      const late = Math.abs(slide) * 0.12;
      const clear = (a: number, b: number, up: number): boolean => !pierces([p.x - p.uz * a, rail + up, p.z + p.ux * a], [p.x - p.uz * b, rail + up, p.z + p.ux * b]);
      if (hung.length <= 2) {
        const [left, right] = [beside(lo, -1, false), beside(hi, 1, false)];
        const [l, r] = [left && lo - left.t <= ARM ? left : null, right && right.t - hi <= ARM ? right : null];
        if (hung.length === 1) {
          for (const f of [l, r]) if (f) offers.push({ kind: 'arms', cost: late + Math.abs(f.t - lo) * 0.1, p, hung, feet: [f], by: [0] });
        } else if (l && r) offers.push({ kind: 'arms', cost: late + 0.3, p, hung, feet: [l, r], by: [0, 1] });
        for (const f of [left, right]) if (f && hung.length === 2 && Math.max(hi - f.t, f.t - lo) <= BEAM && clear(f.t, f.t < lo ? hi : lo, CONTACT + CARRY + 1)) offers.push({ kind: 'beam', cost: 2 + late, p, hung, feet: [f], by: [0, 0] });
      } else {
        if (hi - lo <= FIELD) {
          const [left, right] = [beside(lo, -1, true), beside(hi, 1, true)];
          if (left && right && clear(left.t, right.t, CONTACT + CARRY + 1)) offers.push({ kind: 'field', cost: 0.5 + late, p, hung, feet: [left, right], by: [] });
        }
        // a mast in a gap, with a beam to both sides
        for (let i = 0; i + 1 < hung.length; i++) {
          const [a, b] = [hung[i]!.t, hung[i + 1]!.t];
          const t = (a + b) / 2;
          if (b - a < 2 * CLEAR + 0.1 || t - lo > BEAM || hi - t > BEAM) continue;
          const f = spot(t, false);
          if (f && clear(lo, hi, CONTACT + CARRY + 1)) offers.push({ kind: 'beam', cost: 3 + late, p, hung, feet: [f], by: hung.map(() => 0) });
        }
      }
      if (offers.some((o) => o.cost < 1.2)) break;
    }
    const best = offers.reduce<Choice | null>((m, o) => (m && m.cost <= o.cost ? m : o), null);
    if (!best) {
      if (mine) out.stats[hall ? 'hall' : bridge ? 'bridge' : 'none']++;
      return;
    }
    build(best, mine, run.tile);
  };

  function build({ kind, p, hung, feet, by }: { kind: 'arms' | 'beam' | 'field'; p: Place; hung: Hung[]; feet: Foot[]; by: number[] }, mine: boolean, tile: string): void {
    if (mine) out.stats[kind]++;
    const bar = (a: P3, b: P3, half: number): void => {
      if (mine) out.wires.push(...a, ...b, half);
    };
    const at = (t: number, y: number): P3 => [p.x - p.uz * t, y, p.z + p.ux * t];
    const wires = hung.map((h) => {
      const n = (turn.get(h.run) ?? 0) + 1;
      turn.set(h.run, n);
      const along = placeAt(h.run, h.s);
      // the same side of the track whichever way its line was drawn
      const side = (n % 2 ? 1 : -1) * ZIGZAG;
      held.set(h.run, [...(held.get(h.run) ?? []), { s: h.s, side: side * Math.sign(along.ux * p.ux + along.uz * p.uz) }]);
      return { t: h.t, hold: h.t + side, y: contactAt(h.run, h.s)!.y };
    });
    const top = Math.max(...wires.map((w) => w.y)) + CARRY;
    const reach = kind === 'field' ? 2.2 : kind === 'beam' ? 1.2 : 0.5;
    const heads = feet.map((f) => {
      const known = nearMasts(f.x, f.z).find((o) => Math.hypot(o.x - f.x, o.z - f.z) < 0.4);
      const name = known?.model ?? (kind === 'field' || f.y + RAIL_MASTS[RAIL_MAST]!.high < top + reach ? TALL_RAIL_MAST : RAIL_MAST);
      if (!known) {
        const mast: Placed = { id: `${name}:${Math.round(f.x * 10)}_${Math.round(f.z * 10)}`, model: name, x: f.x, y: f.y, z: f.z, rotation: face(-p.uz, p.ux), invented: true };
        site.taken.add({ x: f.x, z: f.z, hx: 0.3, hz: 0.3, r: 0 });
        masts.add(f.x - 6, f.x + 6, f.z - 6, f.z + 6, mast);
        if (isOwn(tile)) out.masts.push(mast);
      }
      return f.y + RAIL_MASTS[name]!.high;
    });
    /** Two tubes that meet at the carrying wire, and a thin one that holds the contact wire: from a mast or a hanging post at `from`. */
    const arm = (from: number, w: { t: number; hold: number; y: number }): void => {
      const dir = Math.sign(w.t - from);
      const [high, low, tip]: [P3, P3, P3] = [at(from, w.y + CARRY + 0.25), at(from, w.y + 0.45), at(w.hold, w.y + CARRY)];
      const on = (a: P3, b: P3, f: number): P3 => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
      const long = Math.abs(w.hold - from);
      for (const a of [high, low]) {
        bar(a, tip, TUBE);
        bar(on(a, tip, 0.25 / long), on(a, tip, 0.65 / long), INSULATOR);
      }
      const joint = on(low, tip, 0.3);
      bar(joint, at(w.hold - dir * 0.15, w.y + 0.42), TUBE * 0.8);
      bar(at(w.hold - dir * 0.95, w.y + 0.36), at(w.hold, w.y + 0.02), TUBE * 0.5);
    };
    if (kind === 'arms') {
      wires.forEach((w, i) => arm(feet[by[i]!]!.t, w));
      return;
    }
    if (kind === 'beam') {
      const f = feet[0]!;
      const y = Math.min(top + 0.9, heads[0]! - 0.2);
      for (const dir of [-1, 1]) {
        const there = wires.filter((w) => Math.sign(w.t - f.t) === dir);
        if (!there.length) continue;
        const near = there.reduce((m, w) => (Math.abs(w.t - f.t) < Math.abs(m.t - f.t) ? w : m));
        const others = there.filter((w) => w !== near);
        if (Math.abs(near.t - f.t) <= ARM) arm(f.t, near);
        else others.unshift(near);
        if (!others.length) continue;
        const tip = others.reduce((m, w) => (Math.abs(w.t - f.t) > Math.abs(m.t - f.t) ? w : m)).t - dir * 1.4;
        for (const up of [0, -0.3]) bar(at(f.t, y + up), at(tip, y + up), CHORD);
        for (const w of others) {
          const post = w.t - dir * 1.5;
          bar(at(post, y), at(post, w.y + 0.3), CHORD);
          arm(post, w);
        }
      }
      return;
    }
    // wires across the field: a sagging rope that carries, and two straight ones that keep the wires in their place
    const [a, b] = feet as [Foot, Foot];
    const [ya, yb] = [heads[0]! - 0.2, heads[1]! - 0.2];
    const low = Math.max(top + 0.5, Math.min(ya, yb) - (b.t - a.t) * 0.16);
    const rope = (t: number): number => {
      const f = (t - a.t) / (b.t - a.t);
      return ya + (yb - ya) * f - ((ya + yb) / 2 - low) * 4 * f * (1 - f);
    };
    const across = [a.t, ...wires.map((w) => w.hold), b.t];
    const y = top - CARRY;
    for (let i = 0; i + 1 < across.length; i++) {
      const [u, v] = [across[i]!, across[i + 1]!];
      const n = Math.max(1, Math.round((v - u) / 6));
      for (let k = 0; k < n; k++) {
        const [q, r] = [u + ((v - u) * k) / n, u + ((v - u) * (k + 1)) / n];
        bar(at(q, rope(q)), at(r, rope(r)), ROPE);
      }
      for (const up of [CARRY, 0.35]) {
        bar(at(u, y + up), at(v, y + up), ROPE);
        if (v - u > 2.5) bar(at((u + v) / 2 - 0.25, y + up), at((u + v) / 2 + 0.25, y + up), INSULATOR);
      }
    }
    wires.forEach((w, i) => {
      bar(at(w.hold, rope(w.hold)), at(w.hold, y + 0.35), DROPPER * 1.5);
      const dir = i % 2 ? 1 : -1;
      bar(at(w.hold - dir * 0.9, y + 0.35), at(w.hold, w.y + 0.02), TUBE * 0.5);
    });
  }

  const reach = site.area;
  const order = [...runs].sort((a, b) => b.long - a.long || (a.id < b.id ? -1 : 1) || (a.tile < b.tile ? -1 : 1));
  for (const run of order) for (const s of missing(run, (held.get(run) ?? []).map((h) => h.s))) {
    const p = placeAt(run, s);
    if (!reach || (p.x > reach.x0 && p.x < reach.x1 && p.z > reach.z0 && p.z < reach.z1)) support(run, s);
  }

  // ---- the wires over each track
  /** In the hall of a depot, or of the main station, which has wires of its own. */
  const indoors = (a: P3, b: P3): boolean => {
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[2] - a[2]) * 2));
    for (let k = 0; k <= n; k++) if (halls.has(a[0] + ((b[0] - a[0]) * k) / n, a[2] + ((b[2] - a[2]) * k) / n)) return true;
    return false;
  };
  /** A piece of wire; of one that meets a bridge or a hall only what has room. */
  const hang = (a: P3, b: P3): void => {
    if (!pierces(a, b) && !indoors(a, b)) out.wires.push(...a, ...b, WIRE);
    else if (Math.hypot(b[0] - a[0], b[2] - a[2]) > 3) {
      const mid: P3 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
      hang(a, mid);
      hang(mid, b);
    }
  };
  for (const run of runs) {
    if (!isOwn(run.tile)) continue;
    const on = [...(held.get(run) ?? [])].sort((a, b) => a.s - b.s);
    const { low, shut } = profile(run);
    const gaps = shut.flatMap((d) => [d - 1, d + 1]).filter((d) => d > 0 && d < run.long && !shut.some((o) => Math.abs(o - d) < 1));
    const edges = low.filter((l, i) => low[i - 1]?.d !== l.d - 1 || low[i + 1]?.d !== l.d + 1 || Math.abs(low[i + 1]!.down - l.down) > 0.04 || Math.abs(low[i + 1]!.room - l.room) > 0.1).map((l) => l.d);
    const corners = [...new Set([0, run.long, ...on.map((h) => h.s), ...edges, ...gaps])].sort((a, b) => a - b);
    /** Metres to the right of the track: held at the supports, in the middle at the border of the tile. */
    const aside = (d: number): number => {
      const [a, b] = [on.filter((h) => h.s <= d).at(-1) ?? { s: 0, side: 0 }, on.find((h) => h.s > d) ?? { s: run.long, side: 0 }];
      return b.s - a.s < 1e-6 ? a.side : a.side + ((b.side - a.side) * (d - a.s)) / (b.s - a.s);
    };
    const spot = (d: number): [number, number] => {
      const p = placeAt(run, d);
      return [p.x - p.uz * aside(d), p.z + p.ux * aside(d)];
    };
    // straight from support to support, as long as that stays over the track; and a corner now and then for the slope
    const cuts: number[] = [0];
    const cut = (a: number, b: number): void => {
      const [p, q] = [spot(a), spot(b)];
      let off = 0;
      for (let d = a + 4; d < b; d += 4) {
        const [r, f] = [spot(d), (d - a) / (b - a)];
        off = Math.max(off, Math.hypot(r[0] - p[0] - (q[0] - p[0]) * f, r[1] - p[1] - (q[1] - p[1]) * f));
      }
      if (b - a > 40 || (off > 0.45 && b - a > 6)) {
        cut(a, (a + b) / 2);
        cut((a + b) / 2, b);
      } else cuts.push(b);
    };
    for (let i = 0; i + 1 < corners.length; i++) cut(corners[i]!, corners[i + 1]!);
    /** The carrying wire over the contact wire: high at a support, low half way to the next; the border of the tile is half way. */
    const over = (d: number, room: number): number => {
      let i = 0;
      while (i < on.length && on[i]!.s <= d) i++;
      const [a, b] = [on[i - 1]?.s, on[i]?.s];
      const far = a === undefined ? (b === undefined ? 1 : (b - d) / (b || 1)) : b === undefined ? (d - a) / (run.long - a || 1) : Math.min(d - a, b - d) / Math.max(1, (b - a) / 2);
      return Math.min(room, SAG + (CARRY - SAG) * (1 - Math.min(1, far)) ** 2);
    };
    const nodes = cuts.map((d) => ({ d, at: spot(d), c: contactAt(run, d) }));
    let next = 5;
    for (let i = 0; i + 1 < nodes.length; i++) {
      const [a, b] = [nodes[i]!, nodes[i + 1]!];
      if (b.d - a.d < 1e-6 || !a.c || !b.c) continue;
      const at = (d: number): P3 => {
        const f = (d - a.d) / (b.d - a.d);
        return [a.at[0] + (b.at[0] - a.at[0]) * f, a.c!.y + (b.c!.y - a.c!.y) * f, a.at[1] + (b.at[1] - a.at[1]) * f];
      };
      hang(at(a.d), at(b.d));
      const parts = Math.max(1, Math.ceil((b.d - a.d) / 9));
      const height = (d: number): number => over(d, low.length ? (contactAt(run, d)?.room ?? 0.06) : Infinity);
      for (let k = 0; k < parts; k++) {
        const [u, v] = [a.d + ((b.d - a.d) * k) / parts, a.d + ((b.d - a.d) * (k + 1)) / parts];
        const [q, r] = [at(u), at(v)];
        q[1] += height(u);
        r[1] += height(v);
        hang(q, r);
      }
      for (; next < b.d; next += 10) {
        if (next < a.d) continue;
        const [x, y, z] = at(next);
        const h = height(next);
        if (h > 0.15 && !halls.has(x, z)) out.wires.push(x, y, z, x, y + h, z, DROPPER);
      }
    }
  }
  return out;
}

/** Those of the tracks across that hang together with the one at 0; a field too wide for one span is parted at its widest gap that takes a mast. */
export function block<T extends { t: number }>(all: readonly T[]): T[] {
  const mid = all.findIndex((o) => Math.abs(o.t) < 0.3);
  if (mid < 0) return [];
  let [i, j] = [mid, mid];
  while (i > 0 && all[i]!.t - all[i - 1]!.t <= TOGETHER) i--;
  while (j + 1 < all.length && all[j + 1]!.t - all[j]!.t <= TOGETHER) j++;
  while (all[j]!.t - all[i]!.t > FIELD - 2 * BESIDE) {
    let [at, most] = [-1, 2 * CLEAR + 0.1];
    for (let k = i; k < j; k++) if (all[k + 1]!.t - all[k]!.t > most) [at, most] = [k, all[k + 1]!.t - all[k]!.t];
    if (at < 0) break;
    if (at < mid) i = at + 1;
    else j = at;
  }
  return all.slice(i, j + 1);
}
