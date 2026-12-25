// The full check of a course, as the racing game will build it: the ways between its `via` points from the game's own route
// finder, the race line of races/line.ts through them, and a drive along that line. Also: turning a way into `via` points.
import { LIMITS, atEdge } from './net.mjs';
import { KINDS, ROOM, TIGHT, WIDE_MAX, measure, nameOf, points, bends } from './find.mjs';

const r1 = (v) => Math.round(v * 10) / 10;
const gap = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const lengthOf = (p) => p.reduce((n, q, i) => (i ? n + gap(p[i - 1], q) : 0), 0);
/** No leg between two points longer than this times the straight line. */
export const DETOUR = 1.3;

/** A point `m` metres along a way. */
function along(pts, m) {
  for (let i = 1; i < pts.length; i++) {
    const l = gap(pts[i - 1], pts[i]);
    if (m <= l || i === pts.length - 1) { const t = l ? Math.min(1, m / l) : 0; return { x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * t, z: pts[i - 1].z + (pts[i].z - pts[i - 1].z) * t }; }
    m -= l;
  }
  return pts[0];
}
const off = (pts, p) => { let d = Infinity; for (let i = 1; i < pts.length; i++) { const [a, b] = [pts[i - 1], pts[i]], l = gap(a, b) || 1, t = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.z - a.z) * (b.z - a.z)) / (l * l))); d = Math.min(d, Math.hypot(a.x + (b.x - a.x) * t - p.x, a.z + (b.z - a.z) * t - p.z)); } return d; };

/** As few points as make the route finder drive exactly this way; null when it will not. `least`: points a course of this kind needs. */
export function viaOf(net, way, least = 0) {
  const pts = points(way), total = lengthOf(pts);
  // where points may lie: on the stretch, well away from junctions and never on a bridge
  const spots = [];
  let m = 0;
  for (const e of way) {
    const own = Math.abs(e.t1 - e.t0) * e.s.len;
    if (!e.s.road.bridge && !e.s.road.tunnel && !e.s.deck) for (let d = 6; d < own - 5; d += 12) spots.push(m + d);
    if (own <= 11 && own > 4 && !e.s.road.bridge && !e.s.road.tunnel && !e.s.deck) spots.push(m + own / 2);
    m += own;
  }
  const at = (d) => { const p = along(pts, d); return { x: r1(p.x), z: r1(p.z) }; };
  const good = (a, b) => {
    const [p, q] = [at(a), at(b)];
    if (b - a > DETOUR * gap(p, q)) return false;
    const r = net.route(p, q, { for: 'car' }).points, l = lengthOf(r);
    if (Math.abs(l - (b - a)) > 3 + (b - a) * 0.01) return false;
    for (let d = 0; d < l; d += 25) if (off(pts, along(r, d)) > 2) return false;
    return true;
  };
  const via = [0];
  const most = least ? total / (least - 0.5) : 700;
  while (via.at(-1) < total) {
    const a = via.at(-1);
    if (total - a <= most && good(a, total)) { via.push(total); break; }
    let next = spots.filter((d) => d > a + 25 && d < Math.min(total - 25, a + most));
    if (!next.length) next = spots.filter((d) => d > a + 25 && d < total - 25).slice(0, 4); // over a long bridge or through a tunnel in one leap
    if (!next.length && good(a, total)) { via.push(total); break; }
    let found = null;
    for (let i = next.length - 1, step = 1; i >= 0; i -= step) { if (good(a, next[i])) { found = next[i]; break; } step = next.length > 20 ? 2 : 1; }
    if (found === null || via.length > 24) return null;
    via.push(found);
  }
  return via.map((d) => { const p = at(d); return [p.x, p.z]; });
}

/** The verdict on a course { kind, via }: measures, and every reason why not. */
export function check(ctx, course) {
  const { net, ground, Line, shut, finder } = ctx;
  const kind = KINDS[course.kind], closed = !!kind.closed, why = [];
  const via = closed ? [...course.via, course.via[0]] : course.via;
  const corners = [];
  for (let i = 0; i + 1 < via.length; i++) {
    const [a, b] = [{ x: via[i][0], z: via[i][1] }, { x: via[i + 1][0], z: via[i + 1][1] }], r = net.route(a, b, { for: 'car' });
    if (r.endGap > 3 || r.startGap > 3) why.push(`point (${a.x}, ${a.z}) or (${b.x}, ${b.z}) not on a road`);
    if (r.length > DETOUR * gap(a, b)) why.push(`detour ${(r.length / gap(a, b)).toFixed(2)} between point ${i + 1} and ${i + 2}`);
    corners.push(...r.points.map((p) => ({ x: p.x, z: p.z, y: p.y })));
  }
  const line = new Line(corners, closed);
  const pts = [...line.points.map((p) => ({ x: p.x, z: p.z, y: p.y }))];
  if (closed) pts.push(pts[0]);
  const L = line.length;

  // which streets it runs on, and whether they are closed or not to be used
  const on = new Set();
  for (const p of corners.length > 1 ? every(corners, 4) : []) { const q = near(net, p); if (q) on.add(q); }
  const closures = new Set([...on].map((s) => s.walled ? 'wall' : shut(s)).filter(Boolean));
  for (const c of closures) why.push(`closed: ${c}`);
  for (const a of ctx.avoid) if (pts.some((p) => gap(p, a) < a.r)) why.push(`bad spot: ${a.why}`);

  // behind the finish: 60 m of the same road
  let tail = null;
  if (!closed) {
    const [q, p] = [line.points.at(-4), line.points.at(-1)], s = near(net, p);
    const d = s && (s.bx - s.ax) * (p.x - q.x) + (s.bz - s.az) * (p.z - q.z) >= 0 ? 0 : 1;
    const t = s && Math.max(0, Math.min(1, ((p.x - s.ax) * (s.bx - s.ax) + (p.z - s.az) * (s.bz - s.az)) / (s.len * s.len)));
    const way = s && finder.behind({ s, d, t });
    if (!way) why.push('no 60 m of the same road behind the finish');
    else tail = points(way);
  }
  const drive = ground.drive(pts), roll = tail ? ground.drive(tail) : [];
  const inner = drive.slice(2, -2), all = [...inner, ...roll.slice(2, 126)];
  const size = sizeOf(net, inner);
  if (L < (course.min ?? kind.min) || L > (course.long ? 12000 : size.size === 'wide' ? Math.max(kind.max, WIDE_MAX[course.kind]) : kind.max)) why.push(`length ${Math.round(L)} m`);
  const over = all.filter((p) => p.step > LIMITS.step), soft = (p) => p.step <= (ctx.eased?.step ?? 0) && ctx.eased.ways.includes((near(net, p, p) ?? near(net, p))?.road.id);
  const eased = over.filter(soft), bad = eased.length ? all.filter((p) => !eased.includes(p)) : all;
  const step = Math.max(...bad.map((p) => p.step)), hump = Math.max(...all.map((p) => p.hump));
  /** Is a fault the road's, or does only the race line meet it? The middle of the road driven past the same place tells. */
  const blame = (p) => {
    if (!p) return '';
    const i = corners.reduce((b, q, k) => (gap(q, p) < gap(corners[b], p) ? k : b), 0);
    const mid = ground.drive(corners.slice(Math.max(0, i - 6), i + 7)).slice(2, -2).filter((q) => gap(q, p) < 8);
    const d = off(corners, p);
    const clean = mid.length && mid.every((q) => q.step <= LIMITS.step && q.hump <= LIMITS.hump && !q.hit && q.lane >= 3);
    if (clean && d >= 0.8) cuts.push({ x: Math.round(p.x), z: Math.round(p.z), off: r1(d), step: Math.round(p.step) });
    return clean && d >= 0.8 ? ` [race line ${d.toFixed(1)} m beside the middle of the road, which is free]` : '';
  };
  const cuts = [];
  const at = (f) => { const p = all.find(f); return p ? `(${Math.round(p.x)}, ${Math.round(p.z)})` : ''; };
  if (step > LIMITS.step) why.push(`step ${step.toFixed(0)} cm at ${at((p) => p.step === step)}${blame(all.find((p) => p.step === step))}`);
  if (hump > LIMITS.hump) why.push(`hump ${hump.toFixed(0)} cm at ${at((p) => p.hump === hump)}`);
  const hit = all.find((p) => p.hit);
  if (hit) why.push(`${hit.hit} in the lane at (${Math.round(hit.x)}, ${Math.round(hit.z)})${blame(hit)}`);
  const edge = [...line.points, ...(tail ?? [])].find((p, i) => i % 5 === 0 && atEdge(ground, p.x, p.z));
  if (edge) why.push(`edge of the built area at (${Math.round(edge.x)}, ${Math.round(edge.z)})`);
  const width = Math.min(...inner.map((p) => p.lane)), free = Math.min(...inner.map((p) => p.free));
  if (kind.rivals && width < LIMITS.width) why.push(`carriageway ${width.toFixed(1)} m at ${at((p) => p.lane === width)}`);
  if (kind.rivals && free < ROOM) why.push(`only ${free.toFixed(1)} m free of parked cars and posts at ${at((p) => p.free === free)}`);
  if (width < 3) why.push(`leaves the carriageway at ${at((p) => p.lane === width)}`);
  const bend = Math.min(...line.points.map((p) => p.radius));
  if (bend < TIGHT) why.push(`bend of ${bend.toFixed(0)} m at ${((p) => `(${Math.round(p.x)}, ${Math.round(p.z)})`)(line.points.find((p) => p.radius === bend))}`);

  // straight start: 80 m within 8 degrees
  let straight = 0;
  const h = line.points[0];
  for (const p of line.points) { if (h.ux * p.ux + h.uz * p.uz < Math.cos((8.5 * Math.PI) / 180)) break; straight += 3; }
  if (straight < 80) why.push(`start straight only ${straight} m`);
  const names = [...new Set([...on].filter((s) => s.len > 8).map(nameOf).filter(Boolean))];
  const faults = [all.find((p) => p.step === step && step > LIMITS.step), hit].filter(Boolean).map((p) => ({ x: p.x, z: p.z }));
  return { ...(eased.length && { misses: `step ${eased.map((p) => `${p.step.toFixed(1)} cm at (${Math.round(p.x)}, ${Math.round(p.z)})`).join(', ')}` }), why: [...new Set(why)], cuts, faults, line, size, mid: corners, drive, on, names, length: Math.round(L), width: r1(width), free: r1(free), step: r1(Math.max(...all.map((p) => p.step))), bend: Math.round(bend), bends: bends(line) };
}

const RANK = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street'];
/**
 * How big the roads of a course are, from its drive: `class` = the lowest road class on it (15 m of it or more), `lanes` = the
 * fewest lanes in the direction driven (null where the map does not say), `wideShare` = share of the length with 7.5 m free,
 * `mainShare` = share on trunk to tertiary roads, `size` = wide (two lanes one's way or 7.5 m free on 85 %, main roads on 85 %),
 * narrow (under 5.5 m free somewhere, or under 6.5 m on more than half of it), else normal.
 */
function sizeOf(net, drive) {
  const by = new Map(), lanes = new Map(), pts = drive.filter((_, i) => i % 4 === 0);
  let [roomy, big, main, thin] = [0, 0, 0, 0];
  for (const p of pts) {
    const s = near(net, p, p);
    const c = s?.road.class.replace('_link', ''), way = s?.look ? s.way : null;
    if (s) by.set(c, (by.get(c) ?? 0) + 2);
    if (way) lanes.set(way, (lanes.get(way) ?? 0) + 2);
    if (p.free >= 7.5) roomy++;
    if (p.free >= 7.5 || way >= 2) big++;
    else if (p.free < 6.5) thin++;
    if (/^(trunk|primary|secondary|tertiary)$/.test(c)) main++;
  }
  const n = pts.length || 1, r2 = (v) => Math.round((v / n) * 100) / 100, least = Math.min(...pts.map((p) => p.free));
  const few = [...lanes].filter(([, m]) => m >= 15).map(([l]) => l);
  return {
    class: [...by].filter(([, m]) => m >= 15).map(([c]) => c).sort((a, b) => RANK.indexOf(b) - RANK.indexOf(a))[0] ?? null,
    lanes: few.length ? Math.min(...few) : null, wideShare: r2(roomy), mainShare: r2(main),
    size: big / n >= 0.85 && main / n >= 0.85 && least >= 5.5 ? 'wide' : least < 5.5 || thin / n > 0.5 ? 'narrow' : 'normal',
  };
}

function* every(p, m) { const l = lengthOf(p); for (let i = 1, carry = 0; i < p.length; i++) { const d = gap(p[i - 1], p[i]); let k = carry; for (; k < d; k += m) yield { x: p[i - 1].x + ((p[i].x - p[i - 1].x) * k) / d, z: p[i - 1].z + ((p[i].z - p[i - 1].z) * k) / d }; carry = k - d; } if (!l) yield p[0]; }

/** The street stretch under a point (within 3 m), the one a car would be on. */
function near(net, p, dir = null) { // `dir`: only stretches that run the way one drives
  let [best, bd] = [null, 3];
  net.around(p.x, p.z, () => 3, (s) => {
    if (s.cost.car[0] === Infinity) return;
    if (dir && Math.abs((s.bx - s.ax) * dir.ux + (s.bz - s.az) * dir.uz) < 0.8 * s.len) return;
    const t = Math.max(0, Math.min(1, ((p.x - s.ax) * (s.bx - s.ax) + (p.z - s.az) * (s.bz - s.az)) / (s.len * s.len))), d = Math.hypot(s.ax + (s.bx - s.ax) * t - p.x, s.az + (s.bz - s.az) * t - p.z) + (s.look ? 0 : 0.5);
    if (d < bd) [best, bd] = [s, d];
  });
  return best;
}
export { measure };
