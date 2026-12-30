// The overhead line of the trams (switch `tramWires`): which mast stands where, and every wire as a list of straight pieces.
// The rules with their reasons: docs/dev/tram-wires.md. Pure; runs in the worker of the street kit after lamps, signals and
// shelters have found their places and before the parked cars look for theirs.
import { face, rectSamples, type Rect } from '../dressing/geometry';
import type { Placed } from '../dressing/catalogue';
import { POST, type Area, type Site, type SiteTile } from '../dressing/site';
import { Surface } from '../dressing/surface-map';
import { Squares, insideRing } from '../lines';
import { LAMP_MAST, MAST, MAST_HIGH, MAST_RADIUS } from './mast-model';
import { missing, placeAt, runsOf, Tracks, type Place, type Run } from './tracks';

/** Metres from the rail up to the contact wire: the collectors of the trams end just below it (src/traffic/stock/: 5.42 m). */
export const CONTACT = 5.43;
/** The carrying wire over it: at a support, and half way between two. */
const CARRY = 1.2;
const SAG = 0.45;
/** A span wire and the tie of an arm, over the contact wire. */
const SPAN = 1.45;
const TIE = 1.75;
/** Tracks this near to each other hang on one support. */
const TOGETHER = 6.5;
/** Least room between two tracks for a mast; nothing nearer to the middle of a track than half a tram and a hand's breadth. */
const MIDDLE = 3.4;
const CLEAR = 1.6;
/** How far beside the outer track a mast or a wall is looked for, and the longest arms: at best, and if there is nothing else. */
const BESIDE = 13;
const ARM = 4.5;
const LONG_ARM = 7.5;
/** Where nothing stands nearer, across a wide street: so far out, and the longest wire between two masts. */
const FAR = 22;
const LONGEST = 40;
/** The foot of a mast may lie so far under the rail and, in a cutting, so far over it. */
const DOWN = 1.2;
const UP = 1.2;
const BANK = 4;
/** Two masts nearer than this look like one put up twice. */
const APART = 4;
/** How far along the track a support may slide to find its spot. */
const SLIDES = [0, 1.5, -1.5, 3, -3, 4.5, -4.5];
/** Where only the road of a bridge is known its underside lies so far below that. In any case the wire hangs so far under it; no tram fits under less than LOW, and what lies lower than HEAD over the rail is no bridge: there the wire is left out. */
const BEAM = 1.2;
const UNDER = 0.15;
/** The wire is down so far before the edge of the bridge. */
const BEFORE = 2;
const LOW = 4.4;
const HEAD = 3;
/** Before a bridge the carrying wire comes down to the contact wire over this length, and no nearer than that to a support. */
const ENDS = 6;
const ENDS_LEAST = 0.5;
/** A support stands no nearer than this to a bridge if it can. */
const ROOM = 5;

/** Half widths in metres. */
const WIRE = 0.006;
const ROPE = 0.005;
const DROPPER = 0.003;
const INSULATOR = 0.03;
const TUBE = 0.03;

/** Pieces of wire, seven numbers each: from x, y, z to x, y, z, and half the width. */
export type Wires = number[];
export interface TramWires {
  masts: Placed[];
  wires: Wires;
  /** Lamps whose place a mast took, by id: it carries their light. */
  lamps: string[];
  /** Supports by kind; `bridge`: hung from the bridge above; `hall`: inside a house, where there is no wire; `none` and `deck`: no place found. */
  stats: Record<'middle' | 'arm' | 'span' | 'wall' | 'bridge' | 'hall' | 'none' | 'deck', number>;
}

interface Side {
  t: number;
  x: number;
  z: number;
  /** Height of the foot; null = the wall of a house. */
  foot: number | null;
  lamp?: Placed;
}

export function planTramWires(site: Site, tiles: readonly SiteTile[], objects: readonly Placed[], own: Area | null): TramWires {
  const out: TramWires = { masts: [], wires: [], lamps: [], stats: { middle: 0, arm: 0, span: 0, wall: 0, bridge: 0, hall: 0, none: 0, deck: 0 } };
  const runs = tiles.flatMap((t) => runsOf(t.id, t.rails ?? []));
  if (!runs.length) return out;
  const tracks = new Tracks(runs);
  const isOwn = ownTile(tiles, own);
  const reach = site.area;
  const inReach = (x: number, z: number): boolean => !reach || (x > reach.x0 && x < reach.x1 && z > reach.z0 && z < reach.z1);
  const decks = new Map(site.decks.flatMap((d) => d.ways.map((w) => [w, d] as const)));
  const posts = new Squares<Placed>(4);
  const stand = (o: Placed): void => posts.add(o.x - 1.5, o.x + 1.5, o.z - 1.5, o.z + 1.5, o);
  for (const o of objects) if (POST.test(o.model)) stand(o);
  const nearPost = (x: number, z: number): boolean => posts.in(posts.of(x), posts.of(z)).some((o) => Math.abs(o.x - x) < 1.5 && Math.abs(o.z - z) < 1.5);
  const masts = new Squares<Placed>(APART);
  const nearMast = (x: number, z: number): boolean => masts.in(masts.of(x), masts.of(z)).some((o) => Math.hypot(o.x - x, o.z - z) < APART);
  const heights = houseHeights(tiles);

  // ---- heights
  /** The road of a deck that this track runs on, at a point; null = it is not on one. */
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
  const wayAt = (r: Run, s: number): string | null => {
    let i = 1;
    while (i < r.at.length - 1 && r.at[i]! < s) i++;
    return r.bridge[i - 1]!;
  };
  /** Top of the rail; at an open end from that point alone, so that the next tile finds the same. */
  const railAt = (r: Run, s: number): number | null => {
    const edge = Math.min(s, r.long - s);
    const by = Math.min(4, edge);
    const p = placeAt(r, s);
    const deck = deckAt(wayAt(r, s), p.x, p.z);
    if (deck !== null) return deck;
    const at = [-by, 0, by].map((d) => placeAt(r, s + d)).map((q) => site.standAt(q.x, q.z));
    return at[1] === null ? null : at.reduce<number>((n, y) => n + (y ?? at[1]!), 0) / 3;
  };
  /** Contact wire at a point of a track, and whether a bridge presses it down. */
  const contactAt = (r: Run, s: number): { y: number; under: boolean; beam: number } | null => {
    const rail = railAt(r, s);
    if (rail === null) return null;
    const p = placeAt(r, s);
    const over = beamOver(site, p, rail, wayAt(r, s));
    const free = over - UNDER;
    if (free < rail + LOW) return null; // no room: better a gap in the shade of the bridge than a wire through its road
    return free < rail + CONTACT + CARRY ? { y: Math.min(rail + CONTACT, free), under: true, beam: over } : { y: rail + CONTACT, under: false, beam: over };
  };

  /** A piece of wire that would meet a bridge. */
  const pierces = (a: readonly number[], b: readonly number[]): boolean => {
    const { beams } = site;
    if (!beams && !site.decks.length) return false;
    const n = Math.max(1, Math.ceil(Math.hypot(b[0]! - a[0]!, b[2]! - a[2]!) * 2));
    for (let k = 0; k <= n; k++) {
      const [x, y, z] = [0, 1, 2].map((c) => a[c]! + ((b[c]! - a[c]!) * k) / n) as [number, number, number];
      // down to a height that is still well over the own track
      if (beams ? beams.over(x, z, y - 3.2) < y + 0.05 : site.decksOver(x, z, 0.4).some((h) => y > h - BEAM && y < h + 0.3)) return true;
    }
    return false;
  };

  // ---- supports
  /** Bridges that carry a track. */
  const carried = new Set(runs.flatMap((r) => r.bridge.filter((w) => w !== null)));
  const taken = new Set<string>();
  const lamps = objects.filter((o) => o.model === 'lamp-led-street');
  const underBeam = (x: number, z: number, foot: number): boolean => (site.beams?.over(x, z, foot + 1) ?? Infinity) < foot + MAST_HIGH + 0.4;
  const square = (x: number, z: number): Rect => ({ x, z, hx: MAST_RADIUS, hz: MAST_RADIUS, r: 0 });
  /** What holds for every mast. `beds`: it may stand on the bed between two tracks. */
  const stands = (x: number, z: number, rail: number, beds: boolean, up = UP): number | null => {
    const q = square(x, z);
    if (site.onRoad(x, z, 0) && !beds) return null; // the cheapest question first: most places are street
    if (tracks.away(x, z, CLEAR + MAST_RADIUS) < CLEAR) return null;
    if (nearPost(x, z) || nearMast(x, z) || site.trunk(q, 1) || site.inPassage(x, z)) return null;
    const way = site.ways.nearest(x, z, 2);
    if (way && way.distance < (beds ? 2 : 0.8) && !/^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living|service)/.test(way.road.class)) return null;
    const y = site.standAt(x, z);
    if (y === null || y < rail - DOWN || y > rail + up || underBeam(x, z, y)) return null;
    if (!beds) return site.free(q, 0.3, MAST_HIGH) ? y : null;
    const ground = rectSamples({ ...q, hx: 0.4, hz: 0.4 }, 0.2);
    if (ground.some(([a, b]) => site.surface.at(a, b) === Surface.lane || site.surface.at(a, b) === Surface.drive || site.houses.has(a, b))) return null;
    return site.taken.touches(q, 0.3) || site.kept(x, z, MAST_RADIUS) || site.atDeck(x, z, MAST_RADIUS, MAST_HIGH) ? null : y;
  };
  /**
   * On the bridge that the track itself runs on: a mast at the edge of its deck, or on the pavement of the road bridge beside it.
   * Its foot has the height of the deck, for the ground there lies far below.
   */
  const onDeck = (x: number, z: number, way: string, edge: boolean): number | null => {
    if (tracks.away(x, z, CLEAR + MAST_RADIUS) < CLEAR || nearMast(x, z) || site.houses.has(x, z)) return null;
    const on = site.surface.at(x, z);
    if (on === Surface.lane || on === Surface.drive) return null;
    const y = deckAt(way, x, z);
    if (y === null || underBeam(x, z, y)) return null;
    if (edge) return y;
    return site.decksOver(x, z, -0.3).some((h) => Math.abs(h - y) < 0.6) ? y : null;
  };
  /** Outwards from the outer track: the first spot for a mast, a lamp whose place it takes, or the wall of a house. */
  const lookOut = (p: Place, from: number, dir: 1 | -1, rail: number, wide: boolean): Side | null => {
    const [nx, nz] = [-p.uz, p.ux];
    const least = CLEAR + MAST_RADIUS;
    /** Metres outwards to a lamp that stands across from here. */
    const beside = (o: Placed): number => ((o.x - p.x) * nx + (o.z - p.z) * nz - from) * dir;
    const lamp = lamps.find((o) => !taken.has(o.id) && Math.abs((o.x - p.x) * p.ux + (o.z - p.z) * p.uz) < 0.8 && beside(o) >= least && beside(o) <= BESIDE && Math.abs(o.y - rail) < 1.2 && !nearMast(o.x, o.z) && !site.houses.has(o.x, o.z) && tracks.away(o.x, o.z, least) >= CLEAR);
    const end = lamp ? beside(lamp) : wide ? FAR : BESIDE;
    for (let d = least; d <= end; d += 0.25) {
      const t = from + dir * d;
      const [x, z] = [p.x + nx * t, p.z + nz * t];
      const high = heights(x, z);
      if (high !== null && site.houses.has(x, z)) return high >= 8.5 ? { t, x, z, foot: null } : null;
      if (site.atDeck(x, z, 0.2, MAST_HIGH)) return null;
      const foot = lamp ? null : stands(x, z, rail, false, wide ? BANK : UP);
      if (foot !== null) return { t, x, z, foot };
    }
    if (lamp) return { t: from + dir * end, x: lamp.x, z: lamp.z, foot: lamp.y, lamp };
    return null;
  };

  const held = new Map<Run, number[]>();
  const put = (at: { x: number; z: number; foot: number; lamp?: Placed }, rotation: number, tile: string): void => {
    site.taken.add(square(at.x, at.z));
    if (at.lamp) {
      taken.add(at.lamp.id);
      out.lamps.push(at.lamp.id);
    }
    const mast: Placed = { id: `${MAST}:${Math.round(at.x * 10)}_${Math.round(at.z * 10)}`, model: at.lamp ? LAMP_MAST : MAST, x: at.x, y: at.foot, z: at.z, rotation: at.lamp?.rotation ?? rotation, invented: true };
    stand(mast);
    masts.add(mast.x - APART, mast.x + APART, mast.z - APART, mast.z + APART, mast);
    if (isOwn(tile)) out.masts.push(mast);
  };

  const support = (run: Run, s0: number): void => {
    const mine = isOwn(run.tile);
    const bar = (a: readonly number[], b: readonly number[], half: number): void => {
      if (mine) out.wires.push(a[0]!, a[1]!, a[2]!, b[0]!, b[1]!, b[2]!, half);
    };
    interface Choice {
      kind: 'middle' | 'arm' | 'span' | 'bridge';
      cost: number;
      p: Place;
      hung: { t: number; run: Run; s: number }[];
      sides: Side[];
    }
    const offers: Choice[] = [];
    const offer = (c: Choice): void => void offers.push(c);
    let [deck, hall] = [false, true];
    // in a wide street once more, farther out
    for (const wide of [false, true]) for (const slide of offers.length ? [] : SLIDES) {
      const s = s0 + slide;
      if (s < 0.5 || s > run.long - 0.5) continue;
      const p = placeAt(run, s);
      const c = contactAt(run, s);
      if (site.houses.has(p.x, p.z)) continue;
      hall = false;
      if (!c) continue;
      // right before a bridge the wire would have to come down steeply
      const steep = !c.under && [-ROOM, ROOM].some((d) => s + d > 0 && s + d < run.long && contactAt(run, s + d)?.under);
      const late = Math.abs(slide) * 0.25 + (steep ? 3 : 0);
      if (c.under) {
        deck = true;
        if (c.beam - c.y < CARRY + 0.3) offer({ kind: 'bridge', cost: late, p, hung: [{ t: 0, run, s }], sides: [] });
        continue;
      }
      const rail = c.y - CONTACT;
      const bridge = wayAt(run, s);
      // on a bridge the tracks below it lie across the same line
      const level = (h: { run: Run; s: number }): boolean => Math.abs((contactAt(h.run, h.s)?.y ?? Infinity) - c.y) < 1.5;
      const hung = together(tracks.across(p, 20).filter((h) => (bridge ? level(h) : !carried.size || !wayAt(h.run, h.s) || level(h))));
      if (!hung.length) continue;
      // a track beside this one may lie under the bridge already, its wire pressed down
      if (hung.some((h) => contactAt(h.run, h.s)?.under)) {
        deck = true;
        continue;
      }
      const [lo, hi] = [hung[0]!.t, hung.at(-1)!.t];
      const point = (t: number): [number, number] => [p.x - p.uz * t, p.z + p.ux * t];
      /** No bridge between two points across the track, from the contact wire up to the highest tie. */
      const clear = (a: number, b: number): boolean => [CONTACT, CONTACT + CARRY, CONTACT + TIE].every((h) => !pierces([point(a)[0], rail + h, point(a)[1]], [point(b)[0], rail + h, point(b)[1]]));
      if (!clear(lo - 0.3, hi + 0.3)) {
        deck = true;
        continue;
      }
      if (bridge) {
        for (const [i, h] of hung.slice(1).entries()) {
          const t = (h.t + hung[i]!.t) / 2;
          const foot = h.t - hung[i]!.t < 2 * (CLEAR + MAST_RADIUS) ? null : onDeck(...point(t), bridge, true);
          if (foot !== null && hi - lo < 2 * LONG_ARM) offer({ kind: 'middle', cost: late, p, hung, sides: [{ t, x: point(t)[0], z: point(t)[1], foot }] });
        }
        const [left, right] = ([[lo, -1], [hi, 1]] as const).map(([from, dir]): Side | null => {
          for (let d = 0.1; d < BESIDE; d += 0.4) {
            const t = from + dir * (CLEAR + MAST_RADIUS + d);
            const [x, z] = point(t);
            const foot = onDeck(x, z, bridge, d < 0.6);
            if (foot !== null) return { t, x, z, foot };
          }
          return null;
        }) as [Side | null, Side | null];
        for (const [q, far] of [[left, hi], [right, lo]] as const) if (q && Math.abs(far - q.t) <= LONG_ARM && clear(q.t, far)) offer({ kind: 'arm', cost: 2 + late + Math.abs(far - q.t) * 0.1, p, hung, sides: [q] });
        if (left && right && clear(left.t, right.t)) offer({ kind: 'span', cost: 4 + late + (right.t - left.t) * 0.15, p, hung, sides: [left, right] });
        deck ||= !offers.length;
        if (offers.length) break;
        continue;
      }
      for (let i = 0; i + 1 < hung.length; i++) {
        const [a, b] = [hung[i]!.t, hung[i + 1]!.t];
        if (b - a < MIDDLE || hi - lo > 2 * LONG_ARM) continue;
        const [x, z] = point((a + b) / 2);
        const foot = stands(x, z, rail, true);
        if (foot !== null) offer({ kind: 'middle', cost: late, p, hung, sides: [{ t: (a + b) / 2, x, z, foot }] });
      }
      const [left, right] = [lookOut(p, lo, -1, rail, wide), lookOut(p, hi, 1, rail, wide)];
      const bonus = (q: Side | null): number => (q?.lamp ? -1 : 0);
      for (const [q, far] of [[left, hi], [right, lo]] as const) {
        if (!q || q.foot === null) continue;
        const arm = Math.abs(far - q.t);
        if (arm <= LONG_ARM && clear(q.t, far)) offer({ kind: 'arm', cost: (arm <= ARM ? 2 : 14) + late + arm * 0.1 + bonus(q), p, hung, sides: [q] });
      }
      if (left && right && right.t - left.t < LONGEST && clear(left.t, right.t)) offer({ kind: 'span', cost: 4 + late + (right.t - left.t) * 0.15 + (left.foot === null ? 2 : 0) + (right.foot === null ? 2 : 0) + bonus(left) + bonus(right), p, hung, sides: [left, right] });
      // good enough where it is, and no lamp near by whose place would be better
      if (!steep && offers.some((o) => o.cost < 1 || (o.sides.every((q) => q.foot !== null) && (o.kind === 'span' || o.cost < 4))) && !lamps.some((o) => Math.abs(o.x - p.x) < 15 && Math.abs(o.z - p.z) < 15 && !taken.has(o.id))) break;
    }
    const best = offers.reduce<Choice | null>((m, o) => (m && m.cost <= o.cost ? m : o), null);
    if (!best) {
      if (mine) out.stats[hall ? 'hall' : deck ? 'deck' : 'none']++;
      return;
    }
    const { kind, p, hung, sides } = best;
    if (mine) out.stats[kind]++;
    for (const h of hung) held.set(h.run, [...(held.get(h.run) ?? []), h.s]);
    const spot = (t: number, y: number): [number, number, number] => [p.x - p.uz * t, y, p.z + p.ux * t];
    const wires = hung.map((h) => ({ t: h.t, y: contactAt(h.run, h.s)?.y ?? null })).filter((h): h is { t: number; y: number } => h.y !== null);
    if (kind === 'bridge') {
      for (const h of wires) bar(spot(h.t, h.y), spot(h.t, contactAt(run, hung[0]!.s)!.beam + 0.05), INSULATOR);
      return;
    }
    const top = Math.max(...wires.map((h) => h.y));
    for (const q of sides) if (q.foot !== null) put({ ...q, foot: q.foot }, face(-p.uz * Math.sign(-q.t || 1), p.ux * Math.sign(-q.t || 1)), run.tile);
    /** Never above the head of the mast. */
    const upTo = (q: Side, y: number): number => (q.foot === null ? y : Math.min(y, q.foot + MAST_HIGH - 0.15));
    for (const h of wires) bar(spot(h.t, h.y), spot(h.t, h.y + CARRY), DROPPER);
    if (kind === 'span') {
      const [a, b] = sides as [Side, Side];
      if (mine) for (const q of sides) if (q.foot === null) out.stats.wall++;
      const [ya, yb] = [upTo(a, top + SPAN), upTo(b, top + SPAN)];
      const way: [number, number][] = [[a.t, ya], ...wires.map((h): [number, number] => [h.t, h.y + CARRY]), [b.t, yb]];
      for (let i = 0; i + 1 < way.length; i++) bar(spot(...way[i]!), spot(...way[i + 1]!), ROPE);
      // an insulator near each end
      for (const [from, to] of [[way[0]!, way[1]!], [way.at(-1)!, way.at(-2)!]] as const) {
        const l = Math.abs(to[0] - from[0]);
        const at = (d: number): [number, number, number] => spot(from[0] + ((to[0] - from[0]) * d) / l, from[1] + ((to[1] - from[1]) * d) / l);
        if (l > 1.6) bar(at(0.8), at(1.15), INSULATOR);
      }
      return;
    }
    const q = sides[0]!;
    for (const dir of [-1, 1]) {
      const there = wires.filter((h) => Math.sign(h.t - q.t) === dir);
      if (!there.length) continue;
      const far = there.reduce((m, h) => (Math.abs(h.t - q.t) > Math.abs(m.t - q.t) ? h : m));
      const high = upTo(q, far.y + CARRY + 0.05);
      const tip = far.t + dir * 0.3;
      bar(spot(q.t, high), spot(tip, high), TUBE);
      bar(spot(q.t, upTo(q, far.y + TIE)), spot(q.t + (tip - q.t) * 0.72, high), TUBE * 0.4);
      // a thin tube holds each contact wire over its track, against the pull of the curve
      for (const h of there) bar(spot(h.t - dir * 1.1, h.y + 0.32), spot(h.t, h.y + 0.02), TUBE * 0.5);
      bar(spot(q.t, far.y + 0.35), spot(far.t - dir * 1.1, far.y + 0.32), TUBE * 0.7);
    }
  };

  const order = [...runs].sort((a, b) => b.long - a.long || (a.id < b.id ? -1 : 1) || (a.tile < b.tile ? -1 : 1));
  for (const run of order) {
    for (const s of missing(run, held.get(run) ?? [])) {
      const p = placeAt(run, s);
      if (inReach(p.x, p.z)) support(run, s);
    }
  }

  // ---- the wires over each track
  /** In the hall of a depot, or in a passage through a house. */
  const indoors = (a: Place, b: Place): boolean => [0, 0.5, 1].some((f) => site.houses.has(a.x + (b.x - a.x) * f, a.z + (b.z - a.z) * f));
  for (const run of runs) {
    if (!isOwn(run.tile)) continue;
    // where a bridge begins and ends over the track the wire has corners of its own, or it would slope through the edge
    const edges: number[] = [];
    if (site.decks.length || site.beams) {
      let [was, last] = [Infinity, 0];
      for (let d = 0; ; d = Math.min(run.long, d + 1)) {
        const p = placeAt(run, d);
        const rail = site.beams ? railAt(run, d) : 0;
        const low = site.beams ? (rail === null ? Infinity : beamOver(site, p, rail, null)) : Math.min(Infinity, ...site.decksOver(p.x, p.z, BEFORE, wayAt(run, d)));
        if (d && low !== was && !(Math.abs(low - was) < 0.05)) edges.push(...(contactAt(run, d) && contactAt(run, last) ? [low < was ? d : last] : [last, d]));
        [was, last] = [low, d];
        if (d >= run.long) break;
      }
    }
    const on = [...new Set(held.get(run) ?? [])].sort((a, b) => a - b);
    // where the wire slopes down to a bridge it begins to at the last support, which holds it high
    const s = stops(run, [...edges, ...on.filter((d) => edges.some((e) => Math.abs(e - d) < 15))]);
    const known = s.map((d) => ({ d, p: placeAt(run, d), c: contactAt(run, d) }));
    const hangs = run.long >= 15 && !run.yard;
    /** Where the carrying wire ends: at the first corner under a bridge, or at the last before a gap in the wire. */
    const ends = known.filter((k, i) => {
      const beside = [known[i - 1], known[i + 1]].filter((o) => o !== undefined);
      return k.c && (k.c.under ? beside.some((o) => o.c && !o.c.under) : beside.some((o) => !o.c));
    }).map(({ d }) => ({ d, by: Math.max(ENDS_LEAST, Math.min(ENDS, d || ENDS, run.long - d || ENDS, ...on.map((o) => Math.abs(o - d)))) }));
    /** The carrying wire over the contact wire: high at a support, low half way to the next; the border of the tile is half way. */
    const over = (d: number): number => ends.reduce((h, e) => Math.min(h, (CARRY * Math.abs(d - e.d)) / e.by), hung(d));
    const hung = (d: number): number => {
      if (!on.length) return SAG;
      let i = 0;
      while (i < on.length && on[i]! <= d) i++;
      const [a, b] = [on[i - 1], on[i]];
      const far = a === undefined ? (b! - d) / (b! || 1) : b === undefined ? (d - a) / (run.long - a || 1) : Math.min(d - a, b - d) / Math.max(1, (b - a) / 2);
      return SAG + (CARRY - SAG) * (1 - Math.min(1, far)) ** 2;
    };
    let next = 4;
    for (let i = 0; i + 1 < known.length; i++) {
      const [a, b] = [known[i]!, known[i + 1]!];
      if (!a.c || !b.c || indoors(a.p, b.p)) continue;
      // what still meets a bridge, where heights or edges of the data do not fit together, is left out
      if (edges.length && pierces([a.p.x, a.c.y, a.p.z], [b.p.x, b.c.y, b.p.z])) continue;
      out.wires.push(a.p.x, a.c.y, a.p.z, b.p.x, b.c.y, b.p.z, WIRE);
      if (!hangs || (a.c.under && b.c.under)) continue;
      const parts = Math.max(1, Math.ceil((b.d - a.d) / 5));
      // a corner at each support too: there the wire has to be where the arm holds it
      const cuts = [...new Set([...Array.from({ length: parts + 1 }, (_, k) => a.d + ((b.d - a.d) * k) / parts), ...on.filter((d) => d > a.d && d < b.d)])].sort((x, y) => x - y);
      const at = (d: number): [number, number, number] => {
        const f = (d - a.d) / (b.d - a.d);
        return [a.p.x + (b.p.x - a.p.x) * f, a.c!.y + (b.c!.y - a.c!.y) * f, a.p.z + (b.p.z - a.p.z) * f];
      };
      for (let k = 0; k + 1 < cuts.length; k++) {
        const [p, q] = [at(cuts[k]!), at(cuts[k + 1]!)];
        p[1] += over(cuts[k]!);
        q[1] += over(cuts[k + 1]!);
        if (!edges.length || !pierces(p, q)) out.wires.push(...p, ...q, WIRE);
      }
      for (; next < b.d; next += 8.5) {
        if (next < a.d) continue;
        const [x, y, z] = at(next);
        if (over(next) > 0.1) out.wires.push(x, y, z, x, y + over(next), z, DROPPER);
      }
    }
  }
  return out;
}

/** Corners of the contact wire: where the track leaves a straight line by more than a hand's breadth, and at least every 14 m, for the slope. */
function stops(r: Run, more: readonly number[]): number[] {
  const keep = new Set([0, r.points.length - 1]);
  const cut = (a: number, b: number): void => {
    const [p, q] = [r.points[a]!, r.points[b]!];
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    let [far, at] = [0.12, -1];
    for (let i = a + 1; i < b; i++) {
      const o = r.points[i]!;
      const d = Math.abs((o[0] - p[0]) * (q[1] - p[1]) - (o[1] - p[1]) * (q[0] - p[0])) / l;
      if (d > far) [far, at] = [d, i];
    }
    if (at < 0) return;
    keep.add(at);
    cut(a, at);
    cut(at, b);
  };
  cut(0, r.points.length - 1);
  const corners = [...new Set([...[...keep].map((i) => r.at[i]!), ...more])].sort((a, b) => a - b);
  return corners.flatMap((s, i) => {
    if (!i) return [s];
    const from = corners[i - 1]!;
    const n = Math.max(1, Math.ceil((s - from) / 14));
    return Array.from({ length: n }, (_, k) => from + ((s - from) * (k + 1)) / n);
  });
}

/** Those of the tracks across that hang together with the one at 0. */
export function together<T extends { t: number }>(all: readonly T[]): T[] {
  let i = all.findIndex((o) => Math.abs(o.t) < 0.3);
  if (i < 0) return [];
  let j = i;
  while (i > 0 && all[i]!.t - all[i - 1]!.t <= TOGETHER) i--;
  while (j + 1 < all.length && all[j + 1]!.t - all[j]!.t <= TOGETHER) j++;
  return all.slice(i, j + 1);
}

/** Underside of the lowest bridge over a place of a track and BEFORE it on both sides; the bridge it runs on itself does not count. Infinity = open sky. */
function beamOver(site: Site, { x, z, ux, uz }: Place, rail: number, way: string | null): number {
  let low = Infinity;
  if (site.beams) {
    for (const d of [-BEFORE, -BEFORE / 2, 0, BEFORE / 2, BEFORE]) low = Math.min(low, site.beams.over(x + ux * d, z + uz * d, rail + HEAD));
    return low;
  }
  for (const y of site.decksOver(x, z, BEFORE, way)) if (y - BEAM > rail + 3) low = Math.min(low, y - BEAM);
  return low;
}

function ownTile(tiles: readonly SiteTile[], own: Area | null): (id: string) => boolean {
  if (!own) return () => true;
  const id = `${Math.round(own.x0 / (own.x1 - own.x0))}_${Math.round(own.z0 / (own.z1 - own.z0))}`;
  const known = tiles.some((t) => t.id === id);
  return (t) => known && t === id;
}

/** Height of the house at a point, null = none. */
function houseHeights(tiles: readonly SiteTile[]): (x: number, z: number) => number | null {
  const side = 20;
  const cells = new Map<string, { ring: number[]; h: number }[]>();
  for (const t of tiles) {
    for (const b of t.buildings) {
      const [xs, zs] = [b.ring.filter((_, i) => i % 2 === 0), b.ring.filter((_, i) => i % 2 === 1)];
      for (let i = Math.floor(Math.min(...xs) / side); i <= Math.floor(Math.max(...xs) / side); i++) {
        for (let j = Math.floor(Math.min(...zs) / side); j <= Math.floor(Math.max(...zs) / side); j++) {
          const k = `${i}_${j}`;
          const list = cells.get(k);
          const house = { ring: b.ring, h: b.h ?? 0 };
          if (list) list.push(house);
          else cells.set(k, [house]);
        }
      }
    }
  }
  return (x, z) => {
    let high: number | null = null;
    for (const b of cells.get(`${Math.floor(x / side)}_${Math.floor(z / side)}`) ?? []) if (insideRing(x, z, b.ring)) high = Math.max(high ?? 0, b.h);
    return high;
  };
}
