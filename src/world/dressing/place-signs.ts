// Which traffic sign stands where (switch `signs`). First what the map says (sign-facts.ts), then the
// rules of the road from the street network. Part of the kit's placement: it asks the same `Site` for free
// ground and books it there, and its posts are ordinary objects of the kit's list. Pure.
//
// `go` is the unit vector of the traffic a sign speaks to; its face looks the other way. x is east and z
// south, so the driver's right is (−go.z, go.x).
import type { PointObject, RoadLine } from '../../core/types';
import type { Placed, StreetCatalogue } from './catalogue';
import { face, hash, type KerbPoint, type Rect } from './geometry';
import type { SignBook } from './sign-facts';
import { FROM_LANE, type Site } from './site';
import { Surface } from './surface-map';

type Two = readonly [number, number];
/** Signs on one post at most, and posts in one tile at most. */
export const MOST_FACES = 4;
export const MOST_POSTS = 170;
/** Lower edge of the lowest sign over the pavement, and of one that hangs over a lane. */
const UNDER = 2.2;
const OVER_LANE = 4.8;
const POST = 0.03;
// Everything here is decided from what is close, so that a tile planned from its neighbourhood alone
// (tile-plan.ts) gets the signs it has in the whole world.
/** Signs that keep further apart than this are thinned out per tile, by the places they are meant for. */
const LONG = 60;
/** How far along a street anything is followed; beyond it the street "goes on". Less than a tile less the strip. */
const BEYOND = 350;
const TILE = 500;
const tileOf = (x: number, z: number): string => `${Math.floor(x / TILE)}_${Math.floor(z / TILE)}`;

export interface SignStats {
  posts: number;
  faces: Record<string, number>;
  /** Signs for which no free spot was found, by face. */
  noPlace: Record<string, number>;
  /** Left out because their tile was full. */
  full: number;
}

/** Bodies of the sign posts. The names decide what a car does to them: `sign-…` falls over (plan.ts). */
export function withSignModels(kit: StreetCatalogue): StreetCatalogue {
  const shared = { min: [-0.3, -0.05, -0.05], near: 26, far: 130, tris: {} } as const;
  return {
    ...kit,
    models: {
      ...kit.models,
      'sign-mast': { ...shared, min: [...shared.min], size: [0.6, 3, 0.1], collision: { shape: 'cylinder', radius: 0.04, height: 2.8 }, knock: 'breaks', mass: 16, breakSpeed: 5 },
      'sign-stop-post': { ...shared, min: [...shared.min], size: [0.7, 3.6, 0.7], collision: { shape: 'cylinder', radius: 0.05, height: 3.4 }, knock: 'breaks', mass: 45, breakSpeed: 7 },
      // on two posts; its width is `scaleX`
      'board-sign': { ...shared, min: [...shared.min], size: [1, 3.4, 0.1], collision: { shape: 'box', size: [1, 2.6, 0.1], center: [0, 1.3, 0] }, knock: 'solid', mass: 60 },
      'arm-sign': { ...shared, min: [...shared.min], size: [0.3, 7, 0.3], collision: { shape: 'cylinder', radius: 0.11, height: 6.5 }, knock: 'solid', mass: 300 },
    },
  };
}

/** Stop poles and town signs have a post of their own. */
const ALONE = /^(224|31[01]:)/;
/** What stands above what, from the top. Plates with words for one sign (1000 and up) follow theirs. */
const rank = (n: string): number => (/^1\d\d(-|$)/.test(n) ? 0 : /^20[568]$/.test(n) ? 2 : /^(301|306|307)$/.test(n) ? 1 : n === '215' ? 1 : /^(274|278|276|280|282)/.test(n) ? 3 : 4);

interface Hung {
  cell: string;
  go: Two;
}
interface Post {
  x: number;
  z: number;
  go: Two;
  signs: Hung[];
  kind: 'post' | 'board' | 'arm';
  id: string;
  invented: boolean;
  /** Metres from an arm's mast to the middle of its sign. */
  reach: number;
}
interface Arm {
  road: RoadLine;
  /** Index of the point the arm starts from, and the step along the line. */
  i: number;
  k: 1 | -1;
  /** Direction away from the node. */
  u: Two;
}
interface Node {
  x: number;
  z: number;
  arms: Arm[];
}
interface Ask {
  id?: string;
  invented?: boolean;
  left?: boolean;
  /** Metres before and after the target, along the traffic, in which the post may stand. */
  range?: Two;
  /** The same sign for the same traffic stands no nearer than this; beyond `LONG` only within a tile. */
  apart?: number;
  /** Signs on the back of the post, for the other direction. */
  back?: string[];
  /** Beside a path instead of a street. */
  path?: boolean;
}

/** Metres from the edge of a pavement to the outside of a post: where one goes, and what is left as it is. Where it would have to go further than `step`, people get round it, and at a corner it would end up in the next street. */
const EDGE = { at: 0.4, most: 0.55, step: 2.5 };
/** One thin post in five is not quite upright, by 1.5° at most. */
const LEANS = { share: 0.2, most: 0.036 };

const ROAD = /^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street)/;
const right = (go: Two): Two => [-go[1], go[0]];
const rev = (go: Two): Two => [-go[0], -go[1]];
const dot = (a: Two, b: Two): number => a[0] * b[0] + a[1] * b[1];

export function placeSigns(site: Site, book: SignBook, bounds: { x0: number; x1: number; z0: number; z1: number }, travel: (p: PointObject) => { ux: number; uz: number } | null, reasons = false, stops = false): { placed: Placed[]; stats: SignStats } {
  const { facts } = book;
  const stats: SignStats = { posts: 0, faces: {}, noPlace: {}, full: 0 };
  const posts: Post[] = [];
  const cells = new Map<number, Post[]>();
  const perTile = new Map<string, number>();
  const sizeOf = (cell: string): readonly number[] => {
    const c = facts.cells[cell] ?? book.faces[cell];
    if (!c) throw new Error(`traffic signs: no face "${cell}"`);
    return c;
  };
  /** Part of what is placed (site.ts, `area`)? */
  const here = (x: number, z: number): boolean => site.wants([x, z]);
  const near = (x: number, z: number, r: number): Post[] => {
    const out: Post[] = [];
    for (let i = Math.floor((x - r) / 20); i <= Math.floor((x + r) / 20); i++) for (let j = Math.floor((z - r) / 20); j <= Math.floor((z + r) / 20); j++) for (const p of cells.get(i * 100003 + j) ?? []) if (Math.hypot(p.x - x, p.z - z) <= r) out.push(p);
    return out;
  };
  const stands = (cell: string, x: number, z: number, go: Two, r: number): boolean => near(x, z, r).some((p) => p.signs.some((s) => s.cell === cell && dot(s.go, go) > 0.7));

  // ------------------------------------------------------------------ a free spot beside the road
  /** `half` = half the width of what stands on the ground, across the traffic. */
  const free = (x: number, z: number, go: Two, half: number, height: number, bare = false): boolean => {
    const q: Rect = { x, z, hx: Math.max(0.06, half), hz: 0.06, r: face(-go[0], -go[1]) };
    return (bare ? site.allows(q, height) : site.free(q, 0.25, height)) && !site.inPassage(x, z) && site.surface.at(x, z) !== Surface.path;
  };
  /** `bare`: could one stand here at all, whatever else has been put there? */
  function spot(x: number, z: number, go: Two, o: Ask, half: number, wide: number, height: number, bare = false): Two | null {
    const side = o.left ? rev(right(go)) : right(go);
    const [from, to] = o.range ?? [-9, 1.5];
    if (o.path) {
      for (let s = 0; s <= 6; s += 1) for (let d = 0.8; d < 4.5; d += 0.25) {
        const [px, pz] = [x + go[0] * s + side[0] * d, z + go[1] * s + side[1] * d];
        if (free(px, pz, go, half, height, bare)) return [px, pz];
      }
      return null;
    }
    // not round the corner into the next street
    const reach = Math.min(14, (site.roads.nearest(x, z, 6)?.road.width ?? 18) / 2 + 5);
    const level = (k: KerbPoint): boolean => {
      const v: Two = [k.x - x, k.z - z];
      const [ahead, out] = [dot(v, go), dot(v, side)];
      return ahead >= from && ahead <= to && out > -0.5 && out < reach && k.nx * side[0] + k.nz * side[1] > 0.6;
    };
    const gap = Math.min(1, Math.max(0.5, wide / 2 + 0.2));
    for (const { p } of site.kerbs.near(x, z, Math.hypot(14, Math.max(-from, to)))) {
      if (p.depth < 0.8 || !level(p)) continue;
      const d = 0.15 + Math.max(half + 0.4, Math.min(gap, p.depth - 0.15));
      const [px, pz] = [p.x + p.nx * d, p.z + p.nz * d];
      if (free(px, pz, go, half, height, bare)) return [px, pz];
    }
    // no kerb: out of the lane to the side, and a step on to where nothing stands
    for (let s = 0; s <= Math.max(-from, to); s += 1.5) {
      for (const at of s ? [-s, s] : [0]) {
        if (at < from || at > to) continue;
        let edge = 0;
        for (let d = 1; d < reach + 1 && (!edge || d < edge + 1.5); d += 0.25) {
          const [px, pz] = [x + go[0] * at + side[0] * d, z + go[1] * at + side[1] * d];
          if (site.onRoad(px, pz, FROM_LANE)) continue;
          edge ||= d;
          if (free(px, pz, go, half, height, bare)) return [px, pz];
        }
      }
    }
    return null;
  }

  const meant = new Map<string, { x: number; z: number; go: Two }[]>();
  /** Is the same sign meant for a place in this tile less than `apart` away? Else this one is noted. */
  function thinned(cell: string, x: number, z: number, go: Two, apart: number): boolean {
    const key = `${cell} ${tileOf(x, z)}`;
    const list = meant.get(key) ?? [];
    if (list.some((p) => Math.hypot(p.x - x, p.z - z) <= apart && dot(p.go, go) > 0.7)) return true;
    meant.set(key, [...list, { x, z, go }]);
    return false;
  }

  /** Puts signs up for the traffic going `go` at (x, z); on a post that is there already if one is close. */
  function put(signs: string[], x: number, z: number, go: Two, o: Ask = {}): Post | null {
    const main = signs[0]!;
    const apart = o.apart ?? 25;
    if (site.standAt(x, z) === null || (apart > LONG && thinned(main, x, z, go, apart))) return null;
    if (!here(x, z) || stands(main, x, z, go, Math.min(apart, LONG))) return null;
    const hung: Hung[] = [...signs.map((cell) => ({ cell, go })), ...(o.back ?? []).map((cell) => ({ cell, go: rev(go) }))];
    const wide = Math.max(...signs.map((s) => sizeOf(s)[0]!));
    const kind = wide > 1.25 ? 'board' : 'post';
    if (kind === 'post' && !o.left && !o.path && !ALONE.test(main)) {
      const [from, to] = o.range ?? [-9, 1.5];
      const old = near(x, z, 14).find((p) => {
        const v: Two = [p.x - x, p.z - z];
        return p.kind === 'post' && !ALONE.test(p.signs[0]!.cell) && dot(p.go, go) > 0.985 && p.signs.length + hung.length <= MOST_FACES && dot(v, go) >= from - 2 && dot(v, go) <= to + 2 && dot(v, right(go)) > 0 && !p.signs.some((s) => rank(s.cell) === 2 && hung.some((h) => rank(h.cell) === 2));
      });
      if (old) {
        old.signs.push(...hung);
        return old;
      }
    }
    const at = spot(x, z, go, o, kind === 'board' ? wide * 0.32 + 0.05 : 0.04, wide, 3.4);
    if (!at) {
      stats.noPlace[main] = (stats.noPlace[main] ?? 0) + 1;
      return null;
    }
    return raise({ x: at[0], z: at[1], go, signs: hung, kind, id: o.id ?? `sign:${main}`, invented: o.invented ?? true, reach: 0 });
  }
  function raise(p: Post): Post | null {
    const at = site.offLanes(footprint(p), (x, z) => free(x, z, p.go, footprint(p).hx, 3.4));
    // the arm of a mast that is moved no longer reaches its lane
    if (!at || (at.moved && p.kind === 'arm')) {
      const main = p.signs[0]!.cell;
      stats.noPlace[main] = (stats.noPlace[main] ?? 0) + 1;
      return null;
    }
    [p.x, p.z] = toEdge(p, at.x, at.z);
    const tile = tileOf(p.x, p.z);
    const n = perTile.get(tile) ?? 0;
    if (n >= MOST_POSTS) {
      stats.full++;
      return null;
    }
    perTile.set(tile, n + 1);
    posts.push(p);
    const key = Math.floor(p.x / 20) * 100003 + Math.floor(p.z / 20);
    cells.set(key, [...(cells.get(key) ?? []), p]);
    site.taken.add(footprint(p));
    return p;
  }
  /**
   * Nobody puts a post where people walk: one that would stand in a pavement goes to its nearer edge, at the kerb or at the back, `EDGE`
   * metres in; to the other one where that is taken. With no edge near it stays.
   */
  function toEdge(p: Post, x: number, z: number): Two {
    if (p.kind === 'arm' || site.surface.at(x, z) !== Surface.pavement) return [x, z];
    const half = footprint(p).hx;
    const across = right(p.go);
    const room = [1, -1].map((s) => {
      for (let d = 0.1; d <= 6; d += 0.1) if (site.surface.at(x + across[0] * d * s, z + across[1] * d * s) !== Surface.pavement) return { s, d: d - 0.1 };
      return { s, d: Infinity };
    }).sort((a, b) => a.d - b.d);
    if (room[0]!.d <= EDGE.most + half) return [x, z];
    for (const { s, d } of room) {
      const step = (d - EDGE.at - half) * s;
      if (Math.abs(step) > EDGE.step) continue;
      const [px, pz] = [x + across[0] * step, z + across[1] * step];
      if (!site.onRoad(px, pz, FROM_LANE) && free(px, pz, p.go, half, 3.4) && !site.kerbs.near(px, pz, 4)[0]?.p.drop) return [px, pz];
    }
    return [x, z];
  }
  const footprint = (p: Post): Rect => ({ x: p.x, z: p.z, hx: p.kind === 'board' ? sizeOf(p.signs[0]!.cell)[0]! * 0.32 + 0.05 : p.kind === 'arm' ? 0.11 : 0.04, hz: 0.06, r: face(-p.go[0], -p.go[1]) });

  // ------------------------------------------------------------------ the network
  const points = site.tiles.flatMap((t) => t.points);
  const roads = [...new Set(site.tiles.flatMap((t) => t.roads))].filter((r) => ROAD.test(r.class));
  const nodes = new Map<string, Node>();
  const keyOf = (x: number, z: number): string => `${Math.round(x * 5)},${Math.round(z * 5)}`;
  for (const road of roads) {
    const L = road.line;
    for (let i = 0; i < L.length; i += 2) {
      const k = keyOf(L[i]!, L[i + 1]!);
      let n = nodes.get(k);
      if (!n) nodes.set(k, (n = { x: L[i]!, z: L[i + 1]!, arms: [] }));
      for (const step of [1, -1] as const) {
        const j = i + 2 * step;
        if (j < 0 || j >= L.length) continue;
        const [dx, dz] = [L[j]! - L[i]!, L[j + 1]! - L[i + 1]!];
        const l = Math.hypot(dx, dz);
        if (l > 0.05) n.arms.push({ road, i, k: step, u: [dx / l, dz / l] });
      }
    }
  }
  const zones = new Set(facts.zone30);
  const rings = new Set(facts.roundabout);
  const bikes = new Set(facts.bikeBothWays);
  const calm = (r: RoadLine): boolean => r.class === 'living_street' || !!r.walkSpeed;
  const zone = (r: RoadLine): boolean => !calm(r) && (zones.has(r.id) || (r.maxspeed === 30 && /^(residential|unclassified)$/.test(r.class)));
  const speed = (r: RoadLine): number => r.maxspeed ?? 50;
  const flat = (r: RoadLine): boolean => !r.bridge && !r.tunnel && !r.layer;
  const level = (r: RoadLine): number => (/^motorway/.test(r.class) ? 6 : /^trunk/.test(r.class) ? 5 : /^primary/.test(r.class) ? 4 : /^secondary/.test(r.class) ? 3 : /^tertiary/.test(r.class) ? 2 : calm(r) ? 0 : 1);
  const leaves = (a: Arm): boolean => (a.road.onewayReversed ? a.k < 0 : a.road.oneway ? a.k > 0 : true);
  const arrives = (a: Arm): boolean => (a.road.onewayReversed ? a.k > 0 : a.road.oneway ? a.k < 0 : true);
  const next = (a: Arm): Node => nodes.get(keyOf(a.road.line[a.i + 2 * a.k]!, a.road.line[a.i + 2 * a.k + 1]!))!;
  const atEdge = (n: Node): boolean => n.x < bounds.x0 + 3 || n.x > bounds.x1 - 3 || n.z < bounds.z0 + 3 || n.z > bounds.z1 - 3 || site.standAt(n.x, n.z) === null;
  /** The road away from a node, point by point, up to the next junction or `far` metres. */
  function follow(a: Arm, far: number): { line: Two[]; length: number; end: Node } {
    const line: Two[] = [[a.road.line[a.i]!, a.road.line[a.i + 1]!]];
    let length = 0;
    let end = next(a);
    for (let arm: Arm | undefined = a, n = 0; arm && n < 500; n++) {
      end = next(arm);
      const [px, pz] = line[line.length - 1]!;
      length += Math.hypot(end.x - px, end.z - pz);
      line.push([end.x, end.z]);
      if (length >= far || end.arms.length !== 2) break;
      const came: Two = rev(arm.u);
      const on: Arm[] = end.arms.filter((b) => !(b.road === arm!.road && b.k === -arm!.k) && dot(b.u, came) < 0.99);
      arm = on[0];
    }
    return { line, length, end };
  }
  /** Point `s` metres along a line, and the direction there. */
  function along(line: Two[], s: number): { x: number; z: number; u: Two } {
    for (let i = 0; i + 1 < line.length; i++) {
      const [[ax, az], [bx, bz]] = [line[i]!, line[i + 1]!];
      const l = Math.hypot(bx - ax, bz - az);
      if (s <= l || i + 2 === line.length) {
        const u: Two = [(bx - ax) / (l || 1), (bz - az) / (l || 1)];
        const t = Math.min(s, l);
        return { x: ax + u[0] * t, z: az + u[1] * t, u };
      }
      s -= l;
    }
    return { x: line[0]![0], z: line[0]![1], u: [1, 0] };
  }
  /** Signs for traffic that comes towards the node on this arm, `back` metres before it. */
  const before = (signs: string[], a: Arm, back: number, o: Ask = {}): Post | null => {
    if (!flat(a.road)) return null;
    const p = along(follow(a, back + 1).line, back);
    return put(signs, p.x, p.z, rev(p.u), o);
  };
  /** Signs for traffic that leaves the node on this arm. */
  const after = (signs: string[], a: Arm, on: number, o: Ask = {}): Post | null => {
    if (!flat(a.road)) return null;
    const p = along(follow(a, on + 1).line, on);
    return put(signs, p.x, p.z, p.u, { range: [-3, 9], ...o });
  };

  const lineTwo = (r: RoadLine): Two[] => Array.from({ length: r.line.length / 2 }, (_, i): Two => [r.line[2 * i]!, r.line[2 * i + 1]!]);
  const lengthOf = (l: Two[]): number => l.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - l[i - 1]![0], p[1] - l[i - 1]![1]) : 0), 0);

  // ------------------------------------------------------------------ what the map has
  for (const m of facts.nodes) put(m.signs, m.x, m.z, m.go, { id: m.id, invented: false, range: [-5, 5], apart: 8 });
  for (const p of points) {
    if (p.kind !== 'stop_sign' && p.kind !== 'give_way_sign') continue;
    const w = travel(p);
    if (w) put([p.kind === 'stop_sign' ? '206' : '205'], p.x, p.z, [w.ux, w.uz], { id: p.id, invented: false, apart: 9 });
  }
  const roadAt = (x: number, z: number, r: number): { road: RoadLine; x: number; z: number; u: Two } | null => {
    const n = site.streets.nearest(x, z, r);
    if (!n) return null;
    let best: { d: number; u: Two } = { d: Infinity, u: [1, 0] };
    const L = n.road.line;
    for (let i = 0; i + 3 < L.length; i += 2) {
      const [ax, az, bx, bz] = [L[i]!, L[i + 1]!, L[i + 2]!, L[i + 3]!];
      const l = Math.hypot(bx - ax, bz - az);
      if (l < 0.05) continue;
      const t = Math.max(0, Math.min(l, ((n.x - ax) * (bx - ax) + (n.z - az) * (bz - az)) / l));
      const d = Math.hypot(n.x - ax - ((bx - ax) * t) / l, n.z - az - ((bz - az) * t) / l);
      if (d < best.d) best = { d, u: [(bx - ax) / l, (bz - az) / l] };
    }
    return { road: n.road, x: n.x, z: n.z, u: best.u };
  };
  /** The directions a road is driven in. */
  const ways = (r: { road: RoadLine; u: Two }): Two[] => (r.road.onewayReversed ? [rev(r.u)] : r.road.oneway ? [r.u] : [r.u, rev(r.u)]);

  for (const p of points) {
    if (!here(p.x, p.z)) continue;
    if (p.kind === 'crossing') {
      const r = roadAt(p.x, p.z, 6);
      if (!r) continue;
      const zebra = p.type === 'zebra' || p.markings === 'zebra' || p.crossing === 'zebra' || (!reasons && p.crossing === 'uncontrolled'); // the bake paints bars for these alone (tools/bake/roads_geom.py)
      for (const go of ways(r)) {
        if (zebra) put(['350'], p.x - go[0] * 2.6, p.z - go[1] * 2.6, go, { id: `${p.id}#${go[0] > 0 ? 'a' : 'b'}`, invented: false, apart: 6 });
        // the nose of a refuge island
        if (p.island !== 'yes' || r.road.oneway) continue;
        for (let s = 1.5; s < 7; s += 0.5) {
          const [x, z] = [p.x - go[0] * s, p.z - go[1] * s];
          if (!site.surface.touches(x, z, 0.2, [Surface.kerb, Surface.pavement, Surface.verge]) || !site.free({ x, z, hx: 0.04, hz: 0.04, r: 0 }, 0.2, 3)) continue;
          if (!stands('222-20', x, z, go, 6)) raise({ x, z, go, signs: [{ cell: '222-20', go }], kind: 'post', id: `${p.id}#island`, invented: true, reach: 0 });
          break;
        }
      }
    } else if (p.kind === 'level_crossing') {
      const r = roadAt(p.x, p.z, 8);
      for (const go of r ? ways(r) : []) put(['201'], p.x - go[0] * 4, p.z - go[1] * 4, go, { id: `${p.id}#${go[0] > 0 ? 'a' : 'b'}`, invented: false, apart: 10, range: [-8, 0] });
    }
  }
  // a tram stop away from every road: at the first free place beside its track, right of the way it is drawn (the way trams run
  // where there are two), else left
  const running = stops ? site.tiles.flatMap((t) => t.rails ?? []).filter((l) => /^(tram|light_rail)$/.test(l.class) && !l.service && l.line.length >= 4) : [];
  const besideTrack = (p: { id: string; x: number; z: number }): void => {
    let near: { d: number; x: number; z: number; u: Two } | null = null;
    for (const { line } of running) for (let i = 0; i + 3 < line.length; i += 2) {
      const [ax, az, bx, bz] = [line[i]!, line[i + 1]!, line[i + 2]!, line[i + 3]!];
      const l = Math.hypot(bx - ax, bz - az);
      if (l < 0.1) continue;
      const u: Two = [(bx - ax) / l, (bz - az) / l];
      const s = Math.max(0, Math.min(l, dot([p.x - ax, p.z - az], u)));
      const [x, z] = [ax + u[0] * s, az + u[1] * s];
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < 8 && (!near || d < near.d)) near = { d, x, z, u };
    }
    if (!near) return;
    const { x, z, u } = near;
    for (const go of [u, rev(u)]) for (const along of [0, 2, -2, 4, -4, 6, -6]) for (let out = 1.8; out < 6; out += 0.4) {
      const n = right(go);
      const [px, pz] = [x + go[0] * along + n[0] * out, z + go[1] * along + n[1] * out];
      if (site.standAt(px, pz) === null || site.onRoad(px, pz, 0.35) || !site.free({ x: px, z: pz, hx: 0.35, hz: 0.35, r: 0 }, 0.3, 3.5)) continue;
      raise({ x: px, z: pz, go, signs: [{ cell: '224', go }], kind: 'post', id: p.id, invented: false, reach: 0 });
      return;
    }
  };
  // stops: the mapped poles, and platforms that have none
  const poles = points.filter((p) => p.kind === 'bus_stop' || p.kind === 'tram_stop').map((p) => ({ id: p.id, x: p.x, z: p.z }));
  for (const s of facts.stops) if (!poles.some((p) => Math.hypot(p.x - s.x, p.z - s.z) < 25)) poles.push({ id: `stop:${Math.round(s.x)}_${Math.round(s.z)}`, x: s.x, z: s.z });
  for (const p of poles) {
    if (!here(p.x, p.z)) continue;
    const r = roadAt(p.x, p.z, 20);
    if (!r) {
      if (stops) besideTrack(p);
      continue;
    }
    // the traffic that has the stop on its right
    const go = dot([p.x - r.x, p.z - r.z], right(r.u)) >= 0 ? r.u : rev(r.u);
    const plate = facts.stops.map((s) => ({ s, d: Math.hypot(s.x - p.x, s.z - p.z) })).sort((a, b) => a.d - b.d)[0];
    put(['224', ...(!stops && plate && plate.d < 60 ? [plate.s.cell] : [])], r.x + go[0] * dot([p.x - r.x, p.z - r.z], go), r.z + go[1] * dot([p.x - r.x, p.z - r.z], go), go, { id: p.id, invented: false, range: [-6, 6], apart: 12 });
  }

  // ------------------------------------------------------------------ junctions
  const signals = points.filter((p) => p.kind === 'traffic_signal');
  /** Nothing behind this arm comes back to the node or leads on, as far as 60 points and `BEYOND` metres tell. */
  const dead = (a: Arm): boolean => {
    const start = nodes.get(keyOf(a.road.line[a.i]!, a.road.line[a.i + 1]!))!;
    const first = next(a);
    const seen = new Set<Node>();
    const list = [first];
    while (list.length && seen.size < 60) {
      const q = list.pop()!;
      if (seen.has(q)) continue;
      if (q === start || atEdge(q) || Math.hypot(q.x - start.x, q.z - start.z) > BEYOND) return false;
      seen.add(q);
      for (const b of q.arms) {
        const m = next(b);
        if (!(q === first && m === start && b.road === a.road) && !seen.has(m)) list.push(m);
      }
    }
    return !list.length;
  };
  for (const n of nodes.values()) {
    if (atEdge(n)) continue;
    const arms = n.arms.filter((a) => flat(a.road));
    const lit = signals.some((s) => Math.hypot(s.x - n.x, s.z - n.z) < 28);
    const top = Math.max(...arms.map((a) => level(a.road)));
    const mains = arms.filter((a) => level(a.road) === top);
    const minors = arms.filter((a) => level(a.road) < top);
    const ring = arms.some((a) => rings.has(a.road.id));
    const own = here(n.x, n.z); // elsewhere only what is thinned out per tile counts
    if (!own && n.arms.length < 3) continue;
    if (n.arms.length >= 3 && ring) {
      for (const a of arms) if (!rings.has(a.road.id) && arrives(a)) before(['205', '215'], a, 5, { apart: 9 });
    } else if (n.arms.length >= 3 && !lit && top >= 2 && top < 6 && mains.length >= 2 && !mains.some((a) => zone(a.road) || calm(a.road))) {
      for (const a of own ? minors : []) if (arrives(a) && !near(n.x, n.z, 22).some((p) => p.signs.some((s) => /^20[56]$/.test(s.cell) && dot(s.go, rev(a.u)) > 0.85))) before(['205'], a, top > 3 ? 8 : 6, { apart: 9 });
      for (const a of minors.length ? mains : []) if (arrives(a) && !/_link$/.test(a.road.class)) before([top >= 3 ? '306' : '301'], a, 18, { apart: top >= 3 ? 170 : 60, range: [-12, 8] });
    } else if (n.arms.length >= 3 && !lit && top === 1 && !arms.some((a) => zone(a.road) || calm(a.road) || speed(a.road) < 50)) {
      for (const a of arms) if (arrives(a) && follow(a, 60).length > 55) before(['102'], a, 45, { apart: 90 });
    }
    if (!own) continue;
    // where a zone begins; its end is on the back of the same post
    for (const a of arms) {
      const others = arms.filter((b) => b !== a);
      if (!others.length || follow(a, 20).length < 12) continue;
      for (const [is, begin, end] of [[zone, '274.1', '274.2'], [calm, '325', '326']] as const) {
        if (!is(a.road) || !others.some((b) => !is(b.road) && !(is === zone && calm(b.road)))) continue;
        const both = leaves(a) && arrives(a);
        if (leaves(a)) after([begin], a, 7, { apart: 15, ...(both ? { back: [end] } : {}) });
        else before([end], a, 7, { apart: 15 });
      }
      if (leaves(a) && level(a.road) <= 1 && a.road.name && !others.some((b) => b.road.name === a.road.name) && others.some((b) => !dead(b)) && dead(a) && follow(a, 60).length > 35) after(['357'], a, 6, { apart: 20 });
      // another speed from here on
      if (!leaves(a) || zone(a.road) || calm(a.road) || lit) continue;
      const from = others.filter(arrives).sort((p, q) => dot(p.u, a.u) - dot(q.u, a.u))[0];
      if (!from || dot(from.u, a.u) > -0.75 || calm(from.road)) continue;
      const [s, t] = [zone(from.road) ? 50 : speed(from.road), speed(a.road)];
      if (s === t) continue;
      const sign = t === 50 && s < 50 ? `278-${s}` : `274-${t}`;
      if (sign in book.faces) after([sign], a, 5, { apart: 40 });
    }
    // motorway: the blue sign where its slip road begins and where it ends
    for (const a of arms) {
      if (level(a.road) !== 6 || !arms.some((b) => level(b.road) < 6)) continue;
      if (leaves(a)) after(['330'], a, 12, { apart: 40, range: [-6, 25] });
      if (arrives(a)) before(['334'], a, 14, { apart: 40, range: [-25, 6] });
    }
  }
  for (const t of facts.turns) put([t.sign], t.x - t.go[0] * 4, t.z - t.go[1] * 4, t.go, { invented: false, apart: 12 });

  // ------------------------------------------------------------------ one-way streets: both ends or none
  const single = roads.filter((r) => (r.oneway || r.onewayReversed) && flat(r) && level(r) <= 2 && !/_link$/.test(r.class) && !rings.has(r.id));
  const ends = (r: RoadLine): [Two, Two] => {
    const L = r.line;
    const [a, b]: [Two, Two] = [[L[0]!, L[1]!], [L[L.length - 2]!, L[L.length - 1]!]];
    return r.onewayReversed ? [b, a] : [a, b];
  };
  const middle = (r: RoadLine): { x: number; z: number; u: Two } => {
    const m = along(lineTwo(r), lengthOf(lineTwo(r)) / 2);
    return r.onewayReversed ? { ...m, u: rev(m.u) } : m;
  };
  const middles = new Map(single.map((r) => [r, middle(r)]));
  /** Has the same street another carriageway for the other direction? */
  const twin = (r: RoadLine): boolean => {
    const m = middles.get(r)!;
    return single.some((q) => {
      if (q === r || q.name !== r.name) return false;
      const w = middles.get(q)!;
      return dot(w.u, m.u) < -0.8 && Math.hypot(w.x - m.x, w.z - m.z) < 45;
    });
  };
  const oneWay = single.filter((r) => !twin(r));
  const joint = (r: RoadLine, end: 0 | 1): string => `${r.name}|${keyOf(...ends(r)[end])}`;
  /** Pieces by where they begin and by where they end. */
  const pieces = [new Map(oneWay.map((r) => [joint(r, 0), r])), new Map(oneWay.map((r) => [joint(r, 1), r]))] as const;
  /** The junction at the beginning (0) or the end (1) of a piece, and the point 5 m into the street with the way from there. */
  const mouth = (r: RoadLine, end: 0 | 1): { n: Node; x: number; z: number; u: Two } | null => {
    const n = nodes.get(keyOf(...ends(r)[end]))!;
    const a = atEdge(n) ? undefined : n.arms.find((b) => b.road === r && leaves(b) === (end === 0));
    return a ? { n, ...along(follow(a, 9).line, 5) } : null;
  };
  type Mouth = NonNullable<ReturnType<typeof mouth>>;
  // 220 stands along the street and shows the crossing traffic which way it runs
  const first = (p: Mouth, bare = false): Two | null => spot(p.x, p.z, p.u, { range: [-3, 12] }, 0.04, 0.3, 3.2, bare) ?? spot(p.x, p.z, p.u, { range: [-3, 12], left: true }, 0.04, 0.3, 3.2, bare);
  // 267 speaks to those who would come in from the end
  const last = (q: Mouth, bare = false): (Two | null)[] => [false, true].map((left) => spot(q.x, q.z, q.u, { range: [-4, 8], left }, 0.04, 0.6, 3.2, bare));
  /** Can the other end of the street that has this end have its sign too? Too far away to see: yes. */
  const both = (r: RoadLine, end: 0 | 1, own: Mouth): boolean => {
    const other = end ? 0 : 1;
    const [x, z] = ends(r)[end];
    let at = r;
    for (let n = 0; n < 40; n++) {
      const e = ends(at)[other];
      if (Math.hypot(e[0] - x, e[1] - z) > BEYOND) return true;
      const on = pieces[end].get(joint(at, other));
      if (!on) break;
      at = on;
    }
    const m = mouth(at, other);
    return !!m && m.n !== own.n && (other ? last(m, true).some((v) => v) : !!first(m, true));
  };
  for (const r of oneWay) {
    const p = pieces[1].has(joint(r, 0)) ? null : mouth(r, 0);
    if (p && here(p.x, p.z) && both(r, 0, p)) {
      const at = first(p);
      const side = right(p.u);
      // for traffic to the right (of the street's direction) the street leads off to its left
      if (at) raise({ x: at[0], z: at[1], go: side, signs: [{ cell: '220-10', go: side }, { cell: '220-20', go: rev(side) }], kind: 'post', id: 'sign:220', invented: true, reach: 0 });
      else stats.noPlace['220-20'] = (stats.noPlace['220-20'] ?? 0) + 1;
    }
    const q = pieces[0].has(joint(r, 1)) ? null : mouth(r, 1);
    if (q && here(q.x, q.z) && !stands('267', q.x, q.z, q.u, 12) && both(r, 1, q)) {
      const no = ['267', ...(bikes.has(r.id) ? ['1022-10'] : [])];
      const spots = last(q);
      if (!spots.some((v) => v)) stats.noPlace['267'] = (stats.noPlace['267'] ?? 0) + 1;
      for (const [i, v] of spots.entries()) if (v && (i === 0 || !spots[0] || r.width > 5)) raise({ x: v[0], z: v[1], go: q.u, signs: no.map((cell) => ({ cell, go: q.u })), kind: 'post', id: 'sign:267', invented: true, reach: 0 });
    }
  }

  // ------------------------------------------------------------------ along the roads
  const areas = site.tiles.flatMap((t) => t.areas ?? []);
  const centre = (ring: readonly number[]): Two => [ring.reduce((s, v, i) => (i % 2 ? s : s + v), 0) / (ring.length / 2), ring.reduce((s, v, i) => (i % 2 ? s + v : s), 0) / (ring.length / 2)];
  for (const a of areas) {
    const ring = a.rings[0];
    if (!ring) continue;
    if (a.kind === 'school_ground' || a.kind === 'playground') {
      const [cx, cz] = centre(ring);
      const r = roadAt(cx, cz, 90);
      if (!r || zone(r.road) || calm(r.road) || level(r.road) > 4) continue;
      for (const go of ways(r)) {
        const s = roadAt(r.x - go[0] * 40, r.z - go[1] * 40, 8);
        if (s && s.road.name === r.road.name) put(['136'], s.x, s.z, dot(s.u, go) > 0 ? s.u : rev(s.u), { apart: 160, range: [-12, 12] });
      }
    } else if (a.kind === 'parking' && (a.type ?? 'surface') === 'surface' && (a.access ?? 'yes') !== 'private' && (a.area ?? 0) > 500) {
      const c = centre(ring);
      if (!here(c[0], c[1])) continue;
      const r = Array.from({ length: ring.length / 2 }, (_, i) => roadAt(ring[2 * i]!, ring[2 * i + 1]!, 20)).filter((v) => v !== null).sort((p, q) => Math.hypot(p.x - c[0], p.z - c[1]) - Math.hypot(q.x - c[0], q.z - c[1]))[0];
      if (!r) continue;
      const go = dot([c[0] - r.x, c[1] - r.z], right(r.u)) >= 0 ? r.u : rev(r.u);
      if (ways(r).some((w) => dot(w, go) > 0.9)) put(['314'], r.x, r.z, go, { apart: 50, range: [-12, 12] });
    }
  }
  const lineOf = new Map<string, RoadLine[]>();
  for (const r of roads) lineOf.set(r.id, [...(lineOf.get(r.id) ?? []), r]);
  for (const h of facts.halt) {
    for (const r of lineOf.get(h.way) ?? []) {
      if (!flat(r)) continue;
      const line = lineTwo(r);
      for (let s = 12; s < lengthOf(line) - 10; s += 60) {
        const p = along(line, s);
        const left = h.side === 'left';
        const go = left && !r.oneway ? rev(p.u) : p.u;
        put([h.sign], p.x, p.z, go, { invented: false, apart: 45, range: [-12, 12], left: left && !!r.oneway });
      }
    }
  }
  for (const id of facts.overtaking) for (const r of lineOf.get(id) ?? []) {
    if (!flat(r) || r.oneway) continue;
    const line = lineTwo(r);
    for (const l of [line, [...line].reverse()]) {
      const [a, b] = [along(l, 4), along(l, Math.max(4, lengthOf(l) - 4))];
      put(['276'], a.x, a.z, a.u, { invented: false, apart: 200, range: [-4, 12] });
      put(['280'], b.x, b.z, b.u, { invented: false, apart: 200, range: [-12, 4] });
    }
  }
  // signal ahead on fast roads
  for (const p of signals) {
    const w = travel(p);
    if (!w) continue;
    const s = roadAt(p.x - w.ux * 95, p.z - w.uz * 95, 7);
    if (s && speed(s.road) >= 60 && level(s.road) >= 3) put(['131'], s.x, s.z, dot(s.u, [w.ux, w.uz]) > 0 ? s.u : rev(s.u), { apart: 150, range: [-12, 12] });
  }
  // tight bends of roads for 50 and more
  for (const r of roads) {
    if (!site.wants(r.line) || level(r) < 2 || level(r) > 5 || !flat(r) || zone(r) || speed(r) < 50 || rings.has(r.id)) continue;
    const line = lineTwo(r);
    const total = lengthOf(line);
    for (let s = 14; s < total - 14; s += 6) {
      const [a, m, b] = [along(line, s - 13).u, along(line, s), along(line, s + 13).u];
      const turn = Math.atan2(a[0] * b[1] - a[1] * b[0], dot(a, b)); // > 0: to the right
      if (Math.abs(turn) < 0.8 || [...nodes.values()].some((n) => n.arms.length > 2 && Math.hypot(n.x - m.x, n.z - m.z) < 28)) continue;
      for (const [go, t] of [[m.u, turn], [rev(m.u), -turn]] as const) if (ways({ road: r, u: m.u }).some((w) => dot(w, go) > 0.9)) put([t > 0 ? '625-20' : '625-10'], m.x, m.z, go, { apart: 40, left: t > 0, range: [-3, 12] });
      s += 30;
    }
  }

  // ------------------------------------------------------------------ paths, pedestrian streets, closed streets
  for (const [id, w] of Object.entries(facts.signed)) {
    const L = w.line;
    const starts: [Two, Two][] = [[[L[0]!, L[1]!], [L[2]!, L[3]!]], [[L[6]!, L[7]!], [L[4]!, L[5]!]]];
    for (const [i, [a, b]] of starts.entries()) {
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const road = lineOf.get(id)?.[0];
      if (l < 0.3 || w.length < 25 || site.standAt(a[0], a[1]) === null || (road?.oneway && i === 1)) continue;
      const go: Two = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
      if (w.path) {
        if (site.streets.nearest(a[0], a[1], 14)) put(w.signs, a[0] + go[0] * 3, a[1] + go[1] * 3, go, { invented: false, path: true, apart: 35 });
      } else put(w.signs, a[0] + go[0] * 7, a[1] + go[1] * 7, go, { invented: false, apart: 60, range: [-3, 12] });
    }
  }
  for (const r of site.tiles.flatMap((t) => t.roads)) {
    if (!site.wants(r.line) || r.class !== 'pedestrian' || !r.name || !flat(r)) continue;
    const line = lineTwo(r);
    if (lengthOf(line) < 20) continue;
    for (const l of [line, [...line].reverse()]) {
      const p = along(l, 4);
      if (site.streets.nearest(l[0]![0], l[0]![1], 7)) put(['242', '1026-35'], p.x, p.z, p.u, { path: true, apart: 25, back: ['243'] });
    }
  }

  // ------------------------------------------------------------------ boards with words
  for (const b of facts.boards) {
    if (!here(b.x, b.z)) continue;
    const arm = b.over ? overhead(b) : null;
    if (arm) continue;
    put([b.cell], b.x, b.z, b.go, { id: b.id, invented: false, apart: 30, range: b.kind === 'arrow' ? [-14, 6] : [-25, 25], ...(b.back ? { back: [b.back] } : {}) });
  }
  /** On a mast beside the road, its arm out over the lanes. */
  function overhead(b: (typeof facts.boards)[number]): Post | null {
    const at = spot(b.x, b.z, b.go, { range: [-20, 20] }, 0.12, 0.5, 7);
    if (!at) return null;
    const v: Two = [b.x - at[0], b.z - at[1]];
    const reach = -dot(v, right(b.go));
    return reach > 2 && reach < 12 ? raise({ x: at[0], z: at[1], go: b.go, signs: [{ cell: b.cell, go: b.go }], kind: 'arm', id: b.id, invented: false, reach }) : null;
  }

  // ------------------------------------------------------------------ from posts to things in the street
  const placed: Placed[] = [];
  const ids = new Set<string>();
  for (const p of posts) {
    const y = site.standAt(p.x, p.z);
    if (y === null) continue;
    const j = (n: number): number => hash(p.x * 3.1 + n, p.z) - 0.5;
    // everyday crookedness: up to 2.5° turned, and few lean
    const rotation = face(-p.go[0], -p.go[1]) + 0.085 * j(1);
    const low = p.kind === 'arm' ? OVER_LANE : p.kind === 'board' ? 1.7 : UNDER;
    let high = 0;
    const faces: NonNullable<Placed['signs']>['faces'] = [];
    // each side of the post is a stack of its own, built from the lowest sign up
    const sides: { go: Two; signs: Hung[] }[] = [];
    for (const s of p.signs) (sides.find((q) => dot(q.go, s.go) > 0.9) ?? sides[sides.push({ go: s.go, signs: [] }) - 1]!).signs.push(s);
    for (const side of sides) {
      const groups: Hung[][] = [];
      for (const s of side.signs) (/^(1\d{3}|stop:)/.test(s.cell) && groups.length ? groups[groups.length - 1]! : groups[groups.push([]) - 1]!).push(s);
      groups.sort((a, b) => rank(b[0]!.cell) - rank(a[0]!.cell));
      let at = low;
      for (const s of groups.flatMap((g) => [...g].reverse())) {
        const h = sizeOf(s.cell)[1]!;
        faces.push({ cell: s.cell, y: at + h / 2, aside: p.reach, turn: face(-s.go[0], -s.go[1]) - face(-p.go[0], -p.go[1]), go: [s.go[0], s.go[1]] });
        at += h + 0.04;
        stats.faces[s.cell] = (stats.faces[s.cell] ?? 0) + 1;
      }
      high = Math.max(high, at);
    }
    const wide = sizeOf(p.signs[0]!.cell)[0]!;
    const stop = stops && p.signs[0]!.cell === '224';
    let id = p.id.startsWith('sign:') ? `${p.id}:${Math.round(p.x * 10)}_${Math.round(p.z * 10)}` : p.id;
    if (ids.has(id)) id = `${id}@${Math.round(p.x * 10)}_${Math.round(p.z * 10)}`;
    ids.add(id);
    if (stop) {
      placed.push({ id, model: 'sign-stop-post', x: p.x, y, z: p.z, rotation, pitch: 0.02 * j(2), roll: 0.02 * j(3), stop: true });
      continue;
    }
    placed.push({
      id, model: p.kind === 'arm' ? 'arm-sign' : p.kind === 'board' ? 'board-sign' : 'sign-mast', x: p.x, y, z: p.z, rotation,
      ...(p.kind === 'post' && j(4) + 0.5 < LEANS.share ? { pitch: LEANS.most * j(2), roll: LEANS.most * j(3) } : {}),
      ...(p.kind === 'board' ? { scaleX: wide * 0.64 + 0.1 } : {}), ...(p.invented ? { invented: true as const } : {}),
      signs: { faces, posts: p.kind === 'board' ? [-wide * 0.32, wide * 0.32] : [0], height: p.kind === 'arm' ? high + 0.3 : high, radius: p.kind === 'arm' ? 0.09 : p.kind === 'board' ? 0.038 : POST, ...(p.kind === 'arm' ? { arm: p.reach + wide * 0.4 } : {}) },
    });
  }
  stats.posts = placed.length;
  return { placed, stats };
}
