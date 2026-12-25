// Finds ways through the usable streets that could be a course of some kind. Fast and generous: what it proposes is
// checked in full (check.mjs) before it is taken.
import { LIMITS } from './net.mjs';

export const KINDS = {
  sprint: { min: 900, max: 2000, rivals: true },
  duel: { min: 900, max: 2000, rivals: true },
  speedtrap: { min: 1200, max: 2500, rivals: true },
  circuit: { min: 1200, max: 2500, rivals: true, closed: true },
  checkpoint: { min: 2000, max: 4000 },
  drift: { min: 700, max: 2500, closed: true },
};
/** Two cars side by side and a hand's breadth: what parked cars must leave free where rivals drive. */
export const ROOM = 4.4;
/** The tightest bend of the race line that is still a corner and no turning round, metres. */
export const TIGHT = 5;
/** Longest course where the roads are wide: main roads meet further apart. */
export const WIDE_MAX = { sprint: 3000, duel: 2500, speedtrap: 2800, circuit: 4500, checkpoint: 5000, drift: 2500 };
const turnOf = (ax, az, bx, bz) => Math.abs(Math.atan2(ax * bz - az * bx, ax * bx + az * bz)) * (180 / Math.PI);
const dirOf = (s, d) => (d ? [(s.ax - s.bx) / s.len, (s.az - s.bz) / s.len] : [(s.bx - s.ax) / s.len, (s.bz - s.az) / s.len]);
const legal = (s, d) => s.cost.car[d] < 100;
export const nameOf = (s) => s.road.name ?? s.road.ref ?? null;
export const usable = (s) => s.look && !s.bad && s.road.access !== 'no';
const FREE = { ok: true, room: true };
const MOTORWAY = /^motorway/;

export class Finder {
  constructor(net, Line, ground, seed = 40597) {
    Object.assign(this, { net, Line, ground, seed });
    this.turns = new Map();
    const n = net.nodes.length;
    this.cost = new Float64Array(n).fill(Infinity);
    this.metres = new Float64Array(n);
    this.from = new Int32Array(n);
    this.via = new Array(n).fill(null);
    this.touched = [];
  }
  random() { return (this.seed = (this.seed * 48271) % 2147483647) / 2147483647; }

  /**
   * How the race line gets round from one stretch into the next: it rounds corners, and at some of them it leaves the
   * carriageway, takes the kerb or a parked car with it. { ok, room } (room = side by side there), driven once per corner.
   */
  corner(a, b) {
    const t = turnOf(...dirOf(a.s, a.d), ...dirOf(b.s, b.d));
    if (t < 5) return FREE;
    const k = `${this.idOf(a.s) * 2 + a.d},${this.idOf(b.s) * 2 + b.d}`, known = this.turns.get(k);
    if (known) return known;
    const way = [{ ...a, t0: a.d ? 1 : 0, t1: a.d ? 0 : 1 }, { ...b, t0: b.d ? 1 : 0, t1: b.d ? 0 : 1 }];
    for (let e = b, m = b.s.len; m < 44;) { const n = this.on(e.s, e.d, 60); if (!n || n.s === a.s) break; way.push({ ...n, t0: n.d ? 1 : 0, t1: n.d ? 0 : 1 }); m += n.s.len; e = n; }
    for (let e = a, m = a.s.len; m < 44;) { const n = this.on(e.s, 1 - e.d, 60, false, true); if (!n || n.s === b.s) break; way.unshift({ s: n.s, d: 1 - n.d, t0: n.d ? 0 : 1, t1: n.d ? 1 : 0 }); m += n.s.len; e = { s: n.s, d: 1 - n.d }; }
    const at = b.d ? [b.s.bx, b.s.bz] : [b.s.ax, b.s.az];
    const p = this.ground.drive(new this.Line(points(way), false).points).slice(2, -2).filter((q) => Math.hypot(q.x - at[0], q.z - at[1]) < 24);
    const ok = p.every((q) => q.step <= LIMITS.step && q.hump <= LIMITS.hump && !q.hit && q.lane >= 3);
    const made = { way, worst: ok ? null : p.find((q) => q.step > LIMITS.step || q.hump > LIMITS.hump || q.hit || q.lane < 3), ok, room: ok && p.every((q) => q.lane >= LIMITS.width && q.free >= ROOM), at, turn: t };
    this.turns.set(k, made);
    return made;
  }
  idOf(s) { return (s.no ??= this.count = (this.count ?? 0) + 1); }

  /** Where the road leads on past the end of a stretch: the edge that turns least. */
  on(s, d, max, same, back = false) {
    const node = this.net.nodes[d ? s.a : s.b], [ux, uz] = dirOf(s, d);
    let best = null, least = max;
    for (const e of node.edges) {
      const k = e.forward ? 0 : 1;
      if (e.seg === s || !usable(e.seg) || !legal(e.seg, back ? 1 - k : k) || (same && !(e.seg.road === s.road || (nameOf(s) && nameOf(e.seg) === nameOf(s)) || e.seg.road.id === s.road.id))) continue;
      const t = turnOf(ux, uz, ...dirOf(e.seg, k));
      if (t < least) [least, best] = [t, { s: e.seg, d: k }];
    }
    return best;
  }
  /** Metres of straight road ahead (8 degrees off at most), up to `cap`. */
  straight(p, cap = 100) {
    let { s, d } = p, m = (d ? p.t : 1 - p.t) * s.len;
    const h = dirOf(s, d);
    while (m < cap) {
      const e = this.on(s, d, 9);
      if (!e || turnOf(...h, ...dirOf(e.s, e.d)) > 8) return m;
      ({ s, d } = e);
      m += s.len;
    }
    return m;
  }
  /** The same road behind a point as stretches, `cap` metres of it, or null when it ends before. */
  behind(p, cap = 64) {
    let { s, d } = p, m = (d ? p.t : 1 - p.t) * s.len;
    const out = [{ s, d, t0: p.t, t1: d ? 0 : 1 }];
    while (m < cap) {
      const e = this.on(s, d, 35, true);
      if (!e) return null;
      ({ s, d } = e);
      out.push({ s, d, t0: d ? 1 : 0, t1: d ? 0 : 1 });
      m += s.len;
    }
    return out;
  }

  /** Points on the usable streets, both directions where allowed, about `every` metres apart. */
  spots(every) {
    const out = [];
    let carry = every / 2;
    for (const s of this.net.segments) {
      if (!usable(s)) continue;
      for (; carry < s.len; carry += every) for (const d of [0, 1]) if (legal(s, d)) out.push({ s, d, t: carry / s.len, x: s.ax + ((s.bx - s.ax) * carry) / s.len, z: s.az + ((s.bz - s.az) * carry) / s.len });
      carry -= s.len;
    }
    return out;
  }

  /** Cheapest ways from a spot, in the order the game's own finder would choose them. `not`: stretches left out. `pull`: factor per stretch. */
  spread(p, max, { not = null, pull = null, rivals = false } = {}) {
    for (const i of this.touched) { this.cost[i] = Infinity; this.via[i] = null; }
    this.touched = [];
    const { cost, metres, from, via, net } = this, heap = [];
    const push = (c, i) => { let k = heap.push([c, i]) - 1; while (k) { const q = (k - 1) >> 1; if (heap[q][0] <= c) break; heap[k] = heap[q]; k = q; } heap[k] = [c, i]; };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { let k = 0; for (;;) { let j = 2 * k + 1; if (j >= heap.length) break; if (j + 1 < heap.length && heap[j + 1][0] < heap[j][0]) j++; if (heap[j][0] >= last[0]) break; heap[k] = heap[j]; k = j; } heap[k] = last; } return top; };
    const seed = p.d ? p.s.a : p.s.b, rest = (p.d ? p.t : 1 - p.t) * p.s.len;
    cost[seed] = rest * p.s.cost.car[p.d]; metres[seed] = rest; from[seed] = -1; this.touched.push(seed); push(cost[seed], seed);
    while (heap.length) {
      const [c, i] = pop();
      if (c > cost[i] || metres[i] > max) continue;
      const last = via[i] ?? { s: p.s, d: p.d }, [ux, uz] = dirOf(last.s, last.d);
      for (const { seg: s, to, forward } of net.nodes[i].edges) {
        const d = forward ? 0 : 1;
        if (!usable(s) || (this.only && !this.only(s)) || !legal(s, d) || s === last.s || not?.has(s) || (rivals && (s.look.lane < LIMITS.width || s.look.free < ROOM))) continue;
        if (turnOf(ux, uz, ...dirOf(s, d)) > 125) continue;
        const next = c + s.cost.car[d] * s.len * (pull ? pull(s) : s.dear ?? 3);
        if (next >= cost[to]) continue;
        const c2 = this.corner(last, { s, d });
        if (!c2.ok || (rivals && !c2.room)) continue;
        if (cost[to] === Infinity) this.touched.push(to);
        cost[to] = next; metres[to] = metres[i] + s.len; from[to] = i; via[to] = { s, d };
        push(next, to);
      }
    }
  }
  /** Every stretch that can be driven onto from a spot, corner by corner: Map of stretch and direction -> { s, d, metres, from }. `noise` shuffles which way is found. */
  stretches(p, max, { not = null, rivals = false, noise = 0, goal = null } = {}) {
    const key = (s, d) => this.idOf(s) * 2 + d, seen = new Map(), heap = [];
    const push = (c, o) => { let k = heap.push([c, o]) - 1; while (k) { const q = (k - 1) >> 1; if (heap[q][0] <= c) break; heap[k] = heap[q]; k = q; } heap[k] = [c, o]; };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { let k = 0; for (;;) { let j = 2 * k + 1; if (j >= heap.length) break; if (j + 1 < heap.length && heap[j + 1][0] < heap[j][0]) j++; if (heap[j][0] >= last[0]) break; heap[k] = heap[j]; k = j; } heap[k] = last; } return top; };
    push(0, { s: p.s, d: p.d, metres: (p.d ? p.t : 1 - p.t) * p.s.len, from: null });
    let first = true;
    while (heap.length) {
      const [c, o] = pop(), k = key(o.s, o.d);
      if (seen.has(k) || o.metres > max) continue;
      if (!first) seen.set(k, o);
      first = false;
      if (goal && o.from && o.s === goal.s && o.d === goal.d) return seen;
      for (const { seg: s, forward } of this.net.nodes[o.d ? o.s.a : o.s.b].edges) {
        const d = forward ? 0 : 1;
        if (s === o.s || !usable(s) || (this.only && !this.only(s)) || !legal(s, d) || seen.has(key(s, d)) || not?.has(s) || (rivals && (s.look.lane < LIMITS.width || s.look.free < ROOM))) continue;
        if (turnOf(...dirOf(o.s, o.d), ...dirOf(s, d)) > 125) continue;
        const r = this.corner(o, { s, d });
        if (!r.ok || (rivals && !r.room)) continue;
        push(c + s.len * (noise ? s.dear ?? 3 : 1) * (noise ? 1 + noise * (((this.idOf(s.road) * 7919 + this.salt) % 997) / 997) : 1), { s, d, metres: o.metres + s.len, from: o });
      }
    }
    return seen;
  }
  /** The stretches from which the start of a spot's own stretch can still be reached, with the metres that takes. */
  home(p, max, rivals) {
    const key = (s, d) => this.idOf(s) * 2 + d, seen = new Map(), todo = [[0, p.s, p.d]];
    while (todo.length) {
      const [m, s, d] = todo.shift();
      for (const { seg: q, forward } of this.net.nodes[d ? s.b : s.a].edges) {
        const e = forward ? 1 : 0; // driven towards the node
        if (q === s || !usable(q) || (this.only && !this.only(q)) || !legal(q, e) || seen.has(key(q, e)) || (rivals && (q.look.lane < LIMITS.width || q.look.free < ROOM))) continue;
        if (turnOf(...dirOf(q, e), ...dirOf(s, d)) > 125) continue;
        const r = this.corner({ s: q, d: e }, { s, d });
        if (!r.ok || (rivals && !r.room) || m + q.len > max) continue;
        seen.set(key(q, e), m + q.len);
        todo.push([m + q.len, q, e]);
      }
    }
    return seen;
  }
  /** Rounds from a spot back to it, over random turning points. */
  rounds(start, tries, rivals, lap = 2500) {
    const out = [], full = (o) => ({ s: o.s, d: o.d, t0: o.d ? 1 : 0, t1: o.d ? 0 : 1 });
    const chain = (o) => { const l = []; for (; o?.from; o = o.from) l.unshift(o); return l; };
    const home = this.home(start, lap - 300, rivals), able = (o) => (home.get(this.idOf(o.s) * 2 + o.d) ?? Infinity) + o.metres < lap - 50;
    if (!home.size) return out;
    for (let k = 0; k < tries; k++) {
      this.salt = Math.floor(this.random() * 1e6);
      const there = [...this.stretches(start, lap * 0.52, { rivals, noise: 2 }).values()].filter((o) => o.metres > 150 && able(o));
      if (!there.length) return out;
      const turn = there[Math.floor(this.random() * there.length)], go = chain(turn);
      if (go.some((o) => o.s === start.s)) continue;
      const back = this.stretches({ s: turn.s, d: turn.d, t: turn.d ? 0 : 1 }, lap - 50 - turn.metres, { rivals, noise: 2, not: new Set(go.map((o) => o.s)), goal: start });
      const last = back.get(this.idOf(start.s) * 2 + start.d);
      if (!last) continue;
      const rest = chain(last).slice(0, -1);
      out.push([{ s: start.s, d: start.d, t0: start.t, t1: start.d ? 0 : 1 }, ...go.map(full), ...rest.map(full), { s: start.s, d: start.d, t0: start.d ? 1 : 0, t1: start.t }]);
    }
    return out;
  }

  /** Metres from the start of the last `spread` to a spot, driven in its direction; Infinity = not reached. */
  far(p) { const i = p.d ? p.s.b : p.s.a; return this.cost[i] === Infinity || this.via[i]?.s === p.s ? Infinity : this.metres[i] + (p.d ? 1 - p.t : p.t) * p.s.len; }
  /** The stretches to it. */
  way(start, p) {
    const out = [{ s: p.s, d: p.d, t0: p.d ? 1 : 0, t1: p.t }];
    for (let i = p.d ? p.s.b : p.s.a; i >= 0 && this.via[i]; i = this.from[i]) out.unshift({ ...this.via[i], t0: this.via[i].d ? 1 : 0, t1: this.via[i].d ? 0 : 1 });
    out.unshift({ s: start.s, d: start.d, t0: start.t, t1: start.d ? 0 : 1 });
    return out;
  }
}

export const measure = (way) => way.reduce((n, e) => n + Math.abs(e.t1 - e.t0) * e.s.len, 0);
export function points(way) {
  const out = [];
  for (const { s, t0, t1 } of way) for (const t of [t0, t1]) {
    const p = { x: s.ax + (s.bx - s.ax) * t, z: s.az + (s.bz - s.az) * t, y: s.deck ? s.deck[Math.round(t * (s.deck.length - 1))] : null }, l = out.at(-1);
    if (!l || Math.hypot(l.x - p.x, l.z - p.z) > 0.05) out.push(p);
  }
  return out;
}

/** Bends of a line: runs with a radius under 60 m, each with its tightest radius and how far it turns. */
export function bends(line, under = 60) {
  const p = line.points, out = [];
  for (let i = 0; i < p.length; i++) {
    if (p[i].radius >= under) continue;
    let [r, k] = [p[i].radius, i];
    while (k + 1 < p.length && p[k + 1].radius < under) r = Math.min(r, p[++k].radius);
    const t = turnOf(p[i].ux, p[i].uz, p[k].ux, p[k].uz);
    if (t > 20) out.push({ r, turn: t });
    i = k;
  }
  return out;
}

/** What a way is like, for the score. */
export function traits(way, Line, closed) {
  const known = seenWays.get(way);
  if (known?.closed === closed) return known.traits;
  const made = traitsOf(way, Line, closed);
  seenWays.set(way, { closed, traits: made });
  return made;
}
const seenWays = new WeakMap();
/** Points on a straight taken out (10 cm off at most): the race line measures every point against every stretch of the way. */
function thin(pts) {
  const out = [];
  for (let i = 0; i < pts.length;) {
    out.push(pts[i]);
    let k = i + 1;
    for (let j = i + 2; j < pts.length && Math.hypot(pts[j].x - pts[i].x, pts[j].z - pts[i].z) < 400; j++) {
      const [a, b] = [pts[i], pts[j]], l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      if (pts.slice(i + 1, j).some((q) => Math.abs((q.x - a.x) * (b.z - a.z) - (q.z - a.z) * (b.x - a.x)) / l > 0.1 || (a.y == null) !== (q.y == null))) break;
      k = j;
    }
    i = k;
  }
  return out;
}
function traitsOf(way, Line, closed) {
  const line = new Line(thin(points(way)), closed), p = line.points;
  const len = way.reduce((n, e) => n + Math.abs(e.t1 - e.t0) * e.s.len, 0) || 1;
  const share = (f) => way.reduce((n, e) => n + (f(e.s) ? Math.abs(e.t1 - e.t0) * e.s.len : 0), 0) / len;
  const b = bends(line);
  const names = new Set(way.map((e) => nameOf(e.s)).filter(Boolean));
  let straight = 0, run = 0;
  for (const q of p) { run = q.radius > 250 ? run + 3 : 0; straight = Math.max(straight, run); }
  return {
    line, length: line.length, tight: Math.min(...p.map((q) => q.radius)), bends: b, slides: b.filter((x) => x.r >= 15 && x.r <= 40).length, corners: b.filter((x) => x.r <= 40 && x.turn > 35).length, straight, names,
    lane: Math.min(...way.map((e) => e.s.look.lane)), free: Math.min(...way.map((e) => e.s.look.free)),
    big: share((s) => /^(trunk|primary|secondary|tertiary|motorway)/.test(s.road.class)), slow: share((s) => /living_street|_link/.test(s.road.class)), motorway: share((s) => MOTORWAY.test(s.road.class)),
    roomy: share((s) => s.look.free >= 6), wide: share((s) => s.wide), main: share((s) => s.main), home: share((s) => /^(residential|living)/.test(s.road.class) || s.road.maxspeed <= 30), thin: share((s) => !s.wide && s.look.free < 6.5),
  };
}

const clamp = (v) => Math.max(0, Math.min(1, v));
/** 0 = unfit, about 1 = very good. */
export function score(kind, t) {
  const L = KINDS[kind], n = t.bends.length, km = t.length / 1000;
  if (t.length < L.min || t.length > (t.wide >= 0.8 ? WIDE_MAX[kind] : L.max) || t.tight < TIGHT) return 0;
  if (L.rivals && (t.lane < LIMITS.width || t.free < ROOM)) return 0;
  if (kind !== 'speedtrap' && t.motorway > 0.02) return 0;
  const room = 0.9 * t.wide + 0.4 * t.main - 0.5 * t.home - 0.5 * t.thin - 0.4 + 0.35 * clamp((t.free - ROOM) / 2) + 0.15 * t.roomy - 0.4 * t.slow;
  switch (kind) {
    case 'speedtrap': return n > 4 || t.straight < 350 ? 0 : room + 0.4 * clamp(t.straight / 900) + 0.3 * t.big - 0.1 * n + 0.1 * clamp(t.length / 2000);
    case 'sprint': return n > 9 ? 0 : room + 0.3 * clamp(t.straight / 500) + 0.2 * t.big + 0.2 * (n >= 2 && n <= 7);
    case 'duel': return n < 3 ? 0 : room + 0.35 * clamp(n / km / 5) + 0.15 * clamp(t.tight / 14) + 0.1 * clamp(t.straight / 300);
    case 'circuit': return n < 3 ? 0 : room + 0.25 * clamp(t.straight / 400) + 0.2 * clamp(n / 6) + 0.15 * t.big + 0.05 * clamp(t.tight / 14);
    case 'checkpoint': return room * 0.7 + 0.3 * clamp(t.names.size / 8) + 0.2 * clamp(n / 10) + 0.2 * clamp(t.length / 3000);
    // many bends of 15 to 40 m; second best: many tight corners
    case 'drift': return t.slides < 4 || t.slides / km < 2.5 ? (t.corners < 6 || t.corners / km < 4 ? 0 : 0.35 * clamp(t.corners / km / 8) + 0.2 * clamp(t.free / 6) + 0.1 * clamp(t.slides / 3) - 0.1 * t.slow) : 0.6 * clamp(t.slides / km / 7) + 0.25 * clamp(t.free / 6) + 0.15 * clamp(t.slides / 10) - 0.1 * t.slow;
  }
  return 0;
}

const okStart = (f, p) => !p.s.road.bridge && !p.s.road.tunnel && !p.s.deck && !/^(motorway|living_street)|_link$/.test(p.s.road.class) && f.straight(p) >= 93 && nearCross(f, p) > 12;

/** Proposals from many starts: { kind, start, way, score, traits }, the best few per start and kind. */
export function propose(f, { every = 110, log = () => {}, wide = false, part = [0, 1], area = () => true } = {}) { // `wide`: only from and to wide main roads, more tries each
  const out = [];
  f.only = wide ? (s) => s.main || /_link$/.test(s.road.class) || s.len < 25 : null;
  const all = f.spots(every);
  const starts = all.filter((p) => okStart(f, p) && (!wide || (p.s.main && p.s.wide)) && area(p));
  const ends = f.spots(70).filter((p) => !p.s.road.tunnel && f.behind(p) && (!wide || p.s.main));
  const mine = starts.filter((_, i) => i % part[1] === part[0]);
  log(`${mine.length} of ${starts.length} possible starts of ${all.length} spots, ${ends.length} possible finishes`);
  const keep = (list, n) => list.sort((a, b) => b.score - a.score).slice(0, n);
  const pick = (list, n) => { const c = [...list]; const r = []; while (r.length < n && c.length) r.push(c.splice(Math.floor(f.random() * c.length), 1)[0]); return r; };
  const cells = new Map();
  for (const e of ends) { const k = `${Math.floor(e.x / 500)},${Math.floor(e.z / 500)}`; cells.set(k, [...(cells.get(k) ?? []), e]); }
  const around = (p, r) => { const l = []; for (let i = Math.floor((p.x - r) / 500); i <= Math.floor((p.x + r) / 500); i++) for (let j = Math.floor((p.z - r) / 500); j <= Math.floor((p.z + r) / 500); j++) l.push(...(cells.get(`${i},${j}`) ?? [])); return l; };
  const make = (kind, start, way) => {
    const t = traits(way, f.Line, !!KINDS[kind].closed), s = score(kind, t);
    return s > 0 ? [{ kind, start, way, score: s, traits: t }] : [];
  };
  for (const [n, start] of mine.entries()) {
    if (start.s.look.lane >= LIMITS.width && start.s.look.free >= ROOM) {
      const most = start.s.main && start.s.wide ? 3100 : 2600;
      f.spread(start, most, { rivals: true });
      const reach = around(start, most).map((e) => [e, f.far(e)]).filter(([, d]) => d < most - 100 && d > 900);
      const ways = pick(reach, wide ? 90 : 26).map(([e]) => f.way(start, e));
      for (const kind of ['sprint', 'duel', 'speedtrap']) out.push(...keep(ways.flatMap((w) => make(kind, start, w)), 2));
    }
    // round: out to a turning point and back by other streets
    for (const rivals of [true, false]) {
      if (wide && !rivals) continue;
      if (rivals && !(start.s.look.lane >= LIMITS.width && start.s.look.free >= ROOM)) continue;
      const loops = f.rounds(start, wide ? 14 : rivals ? 36 : 12, rivals, start.s.main && start.s.wide ? 4500 : 2500);
      for (const kind of rivals ? ['circuit', 'drift'] : ['drift']) out.push(...keep(loops.flatMap((w) => make(kind, start, w)), 6));
    }
    // long: to a far point over one in between
    f.spread(start, 2600);
    const mid = pick(around(start, 2400).map((e) => [e, f.far(e)]).filter(([, d]) => d > 900 && d < 2200), 4).map(([e]) => [e, f.way(start, e)]);
    const long = [];
    for (const [e, there] of mid) {
      f.spread(e, 2300, { not: new Set(there.slice(0, -1).map((w) => w.s)) });
      const left = pick(around(e, 2000).map((q) => [q, f.far(q)]).filter(([, d]) => d > 900 && d + measure(there) < (wide ? 4900 : 3900)), 4);
      for (const [q] of left) long.push([...there, ...f.way(e, q)]);
    }
    out.push(...keep(long.flatMap((w) => make('checkpoint', start, w)), 2));
    if (n % (wide ? 50 : 200) === (wide ? 49 : 199)) log(`  ${n + 1} starts, ${out.length} proposals`);
  }
  f.only = null;
  const sharp = [...f.turns.values()].filter((c) => c.turn > 60);
  log(`corners of more than 60 degrees tried: ${sharp.length}, the race line stays on a free carriageway at ${sharp.filter((c) => c.ok).length}, with room for two at ${sharp.filter((c) => c.room).length}`);
  // is it the street or the line? The middle of the road driven through the same corners
  f.cornerCuts = { tried: sharp.length, ok: sharp.filter((c) => c.ok).length, room: sharp.filter((c) => c.room).length, clean: 0, looked: 0, places: [] };
  for (const c of sharp.filter((x) => !x.ok).slice(0, 400)) {
    const mid = points(c.way), q = f.ground.drive(mid).slice(2, -2).filter((o) => Math.hypot(o.x - c.at[0], o.z - c.at[1]) < 24);
    f.cornerCuts.looked++;
    if (!q.every((o) => o.step <= LIMITS.step && o.hump <= LIMITS.hump && !o.hit && o.lane >= 3)) continue;
    f.cornerCuts.clean++;
    let off = Infinity;
    for (let i = 1; i < mid.length; i++) { const [a, b] = [mid[i - 1], mid[i]], l = Math.hypot(b.x - a.x, b.z - a.z) || 1, t = Math.max(0, Math.min(1, ((c.worst.x - a.x) * (b.x - a.x) + (c.worst.z - a.z) * (b.z - a.z)) / (l * l))); off = Math.min(off, Math.hypot(a.x + (b.x - a.x) * t - c.worst.x, a.z + (b.z - a.z) * t - c.worst.z)); }
    f.cornerCuts.places.push({ x: Math.round(c.worst.x), z: Math.round(c.worst.z), corner: c.at, turn: Math.round(c.turn), off: Math.round(off * 10) / 10, step: Math.round(c.worst.step), hit: c.worst.hit, lane: c.worst.lane, streets: [...new Set(c.way.map((e) => nameOf(e.s)).filter(Boolean))] });
  }
  log(`of ${f.cornerCuts.looked} failing ones ${f.cornerCuts.clean} are clean along the middle of the road`);
  return out;
}

/** Metres from a spot to the nearest junction behind or before it on its own stretch of road. */
function nearCross(f, p) {
  const at = (i, m) => (f.net.nodes[i].edges.filter((e) => e.seg.look).length > 2 ? m : Infinity);
  return Math.min(at(p.s.a, p.t * p.s.len), at(p.s.b, (1 - p.t) * p.s.len));
}

/** Proposals that run along all but the ends of one street, both directions: started before it or on it, ended after it or closed to a round. */
export function through(f, street, { log = () => {} } = {}) {
  const spots = f.spots(24), on = spots.filter((p) => nameOf(p.s) === street), out = [];
  if (!on.length) return out;
  let ends = null, most = 0;
  for (const p of on) { f.spread(p, 3000); for (const q of on) { const m = f.far(q); if (m < Infinity && m < 1.2 * Math.hypot(p.x - q.x, p.z - q.z) + 5 && m > most) [most, ends] = [m, [p, q]]; } }
  if (!ends) return out;
  const flip = (p) => ({ ...p, d: 1 - p.d });
  for (const [a, b] of [ends, [flip(ends[1]), flip(ends[0])]]) {
    if (!legal(a.s, a.d) || !legal(b.s, b.d)) continue;
    for (const rivals of [true, false]) {
      f.spread(a, 3000, { rivals });
      if (f.far(b) === Infinity) { log(`  ${street}: no way along it${rivals ? ' for rivals' : ''}`); continue; }
      const mid = f.way(a, b), inner = new Set(mid.map((e) => e.s));
      const before = spots.filter((p) => Math.hypot(p.x - a.x, p.z - a.z) < 1300 && okStart(f, p) && (nameOf(p.s) !== street || p.s === a.s)), chosen = [];
      while (before.length && chosen.length < 70) chosen.push(before.splice(Math.floor(f.random() * before.length), 1)[0]);
      const heads = [];
      if (okStart(f, a)) heads.push([a, []]);
      for (const p of chosen) { f.spread(p, 1800, { rivals, not: new Set([...inner].filter((s) => s !== a.s)) }); if (f.far(a) < 1800) heads.push([p, f.way(p, a)]); }
      const finish = spots.filter((p) => Math.hypot(p.x - b.x, p.z - b.z) < 1800 && !inner.has(p.s) && f.behind(p));
      for (const [p, head] of heads) {
        const used = new Set([...inner, ...head.map((e) => e.s)]);
        used.delete(b.s);
        f.spread(b, 2800, { rivals, not: used });
        const tails = [];
        for (let k = 0; k < 24 && finish.length; k++) { const q = finish[Math.floor(f.random() * finish.length)]; if (f.far(q) < 2800) tails.push([...head, ...mid, ...f.way(b, q)]); }
        used.delete(p.s);
        f.spread(b, 2300, { rivals, not: used });
        const round = f.far(p) < 2300 && !f.way(b, p).slice(1, -1).some((e) => e.s === p.s) ? [[...head, ...mid, ...f.way(b, p)]] : [];
        for (const kind of Object.keys(KINDS)) {
          if (rivals !== !!KINDS[kind].rivals && kind !== 'drift') continue;
          for (const way of KINDS[kind].closed ? round : tails) { const t = traits(way, f.Line, !!KINDS[kind].closed), sc = score(kind, t); if (sc > 0) out.push({ kind, start: p, way, score: sc, traits: t, along: street }); }
        }
      }
    }
  }
  log(`  ${street}: ${Math.round(most)} m of it in one go, ${out.length} proposals: ${Object.keys(KINDS).map((k) => `${k} ${out.filter((p) => p.kind === k).length}`).join(', ')}`);
  const best = [];
  for (const k of Object.keys(KINDS)) best.push(...out.filter((p) => p.kind === k).sort((a, b) => b.score - a.score).slice(0, 40));
  return best;
}
export const metresOn = (way, streets) => { const o = {}; for (const e of way) { const n = nameOf(e.s); if (streets.includes(n)) o[n] = (o[n] ?? 0) + Math.abs(e.t1 - e.t0) * e.s.len; } return o; };
