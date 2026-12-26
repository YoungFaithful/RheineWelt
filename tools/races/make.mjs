// Race-course candidates for the whole built area, from the road data alone.
//   node tools/races/make.mjs <joined world> <work folder> [--out <the region's content/races/candidates.json>] [--only-existing] [--keep] [--line <file>]
//   --closed <a.tsv,b.tsv>: the closed ways of a world that comes with such lists
//   --needs <name>: the world is a new one the game does not have yet: courses of the list stay as they are (`failsIn` says
//     what is wrong with them there), new ones and those that can only be reached there carry `needs: <name>`
//   --part <i>/<n>: only the search, one n-th of the starts (0/4 … 3/4, or `links` for the long runs), kept in the work folder;
//     --parts: takes what those steps kept instead of searching. For a shared machine: tools/races/steps.sh
//   --wide <n>: only courses on wide main roads, at most n new ones
//   --crossings: with --keep, only the runs there and back over a bridge
//   --area x0,z0,x1,z1: only courses that start there; --tours: with --keep, only the runs over named places (tools/races/places.json of the region, `tours`)
//   --rhine: no other search; one more run of 5 km or more along the river, whether the list has one or not
//   --settle: no search; courses with `needs` that pass in the world given here (the game's) lose the mark
//   --add-only: a course of the list that fails now stays, with the reason in its `misses`
//   --keep: check the list again and add only what places.json grants; --line: another version of src/game/street/races/line.ts
// tools/races/run.sh joins the worlds, runs this and draws the picture. Writes the courses, <work>/report.json with the
// figures of docs/race-candidates.md of the region, and says what changed against the list that was there.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { gameModules, json, lineOn } from './game.mjs';
import { Ground } from './ground.mjs';
import { LIMITS, atEdge, loadNet } from './net.mjs';
import { Finder, KINDS, TIGHT, measure, nameOf, points, metresOn, propose, score, through, traits, usable } from './find.mjs';
import { check, viaOf } from './check.mjs';
import { regionDir } from '../region.mjs';

const [world, work, ...rest] = process.argv.slice(2);
const OUT = rest.includes('--out') ? rest[rest.indexOf('--out') + 1] : `${regionDir('.')}/content/races/candidates.json`;
const t0 = Date.now();
const log = (s) => console.log(`${String(Math.round((Date.now() - t0) / 1000)).padStart(4)} s  ${s}`);
const G = await gameModules(work, ['/src/world/heightgrid.ts', '/src/world/dressing/surface-map.ts', '/src/world/roads.ts', rest.includes('--line') ? resolve(rest[rest.indexOf('--line') + 1]) : '/src/game/street/races/line.ts', '/src/game/street/races/defs.ts']);
const places = json(`${regionDir('.')}/tools/races/places.json`);
const ground = new Ground(world, `${work}/solids`, G);
const option = (n) => (rest.includes(n) ? rest[rest.indexOf(n) + 1] : null), NEEDS = option('--needs');
// the lists that come with a world: way, class, … x, z or x1, z1, x2, z2, why
const closedList = (option('--closed')?.split(',') ?? []).flatMap((f) => {
  const [head, ...rows] = readFileSync(f, 'utf8').trim().split('\n').map((l) => l.split('\t'));
  const col = (r, n) => Number(r[head.indexOf(n)]);
  return rows.map((r) => ({ id: r[Math.max(0, head.indexOf('way'))], ...(head.includes('x1') ? { x: (col(r, 'x1') + col(r, 'x2')) / 2, z: (col(r, 'z1') + col(r, 'z2')) / 2 } : { x: col(r, 'x'), z: col(r, 'z') }), why: 'on the list of closed ways' })).filter((c) => Number.isFinite(c.x));
});
const { net, data, surveyed, shut } = loadNet(world, ground, G, places.avoid, closedList, `${work}/looks.json`, places.open_tunnels, places.eased);
const Line = lineOn(G.Line, net);
const quickLine = lineOn(G.Line, net, new Map());
const finder = new Finder(net, quickLine, ground);
const ctx = { net, ground, Line, shut, finder, avoid: places.avoid, eased: places.eased };
const km = (l) => l.reduce((n, s) => n + s.len, 0) / 1000;
log(`${ground.m.tiles.length} squares, ${km(surveyed).toFixed(0)} km of streets, ${km(surveyed.filter(usable)).toFixed(0)} km usable`);

// ---- quarters: the map's own names, and the table for those it has none of
const quarters = Object.entries(places.quarters).map(([name, [x, z]]) => ({ name, x, z }));
for (const n of data.flatMap((d) => d.names ?? [])) if (n.kind === 'place' && /^(suburb|village|town)$/.test(n.type) && !(places.no_quarters ?? []).includes(n.name) && !quarters.some((q) => q.name === n.name)) quarters.push({ name: n.name, x: n.x, z: n.z });
const districtOf = (x, z) => quarters.reduce((a, q) => (Math.hypot(q.x - x, q.z - z) < Math.hypot(a.x - x, a.z - z) ? q : a)).name;

/** How near a line comes to a missing square: { m, x, z }. */
const missing = [];
for (let x = -40; x < 40; x++) for (let z = -40; z < 40; z++) if (!ground.built(x * 500 + 250, z * 500 + 250)) missing.push([x * 500, z * 500]);
function edgeGap(line) {
  let best = { m: Infinity };
  for (const q of line.points) for (const [x, z] of missing) { const m = Math.hypot(Math.max(x - q.x, 0, q.x - x - 500), Math.max(z - q.z, 0, q.z - z - 500)); if (m < best.m) best = { m, x: Math.round(q.x), z: Math.round(q.z) }; }
  return best;
}
/** The check, with what places.json grants to single courses: a smaller distance to the edge of the built area. */
const granted = places.granted ?? [];
const judge = (course) => {
  const c = check(ctx, course), g = granted.find((o) => o.id === course.id);
  const kerb = (w) => g.kerb && /^step .*race line/.test(w), edge = (w) => /^edge of the built area/.test(w);
  if (!g || !c.why.length || !c.why.every((w) => kerb(w) || edge(w))) return c;
  const e = c.why.some(edge) ? edgeGap(c.line) : null;
  if (e && e.m < g.edge) return c;
  return { ...c, why: [], misses: [e && `${LIMITS.edge} m to the edge of the built area: ${e.m.toFixed(1)} m at (${e.x}, ${e.z})`, ...c.why.filter(kerb).map((w) => w.replace(/ \[race line.*?\]/, ''))].filter(Boolean).join('; ') };
};

// ---- the races of the game today
const existing = G.RACES.filter((r) => !r.id.startsWith('kurs-') /* those are this list */).map((r) => { const c = check(ctx, { kind: r.type, via: r.via }); return { id: r.id, kind: r.type, name: r.name, x: r.via[0][0], z: r.via[0][1], why: c.why, cuts: c.cuts, length: c.length, width: c.width, free: c.free, step: c.step, bend: c.bend, line: c.line.points.filter((_, i) => i % 4 === 0).map((p) => [Math.round(p.x), Math.round(p.z)]) }; });
for (const e of existing) log(`  ${e.why.length ? 'FAILS' : 'ok   '} ${e.id}: ${e.length} m, ${e.width} m wide (${e.free} free), step ${e.step} cm, bend ${e.bend} m  ${e.why.join('; ')}`);
if (rest.includes('--only-existing')) process.exit(0);

// ---- can one get there? From the road at the palace forecourt, as the game's finder leads, past nothing that is closed
const HOME = (({ x, z }) => ({ x, z }))(net.nearestRoad(357, -960, { for: 'car', maxDistance: 40 }));
const wayTo = (x, z) => { const r = net.route(HOME, { x, z }, { for: 'car' }); return r.endGap > 20 /* the other carriageway */ || r.parts.some((p) => p.profile === 'walk' && !p.across) ? null : r; };
const open = net.segments.map((s) => s.walled);
const reached = (list) => { // the game's route; null when there is none once everything closed on the map is taken out
  const a = list.map((p) => wayTo(p.x, p.z));
  for (const s of net.segments) if (s.cost.car[0] < Infinity && shut(s)) s.walled = true;
  net.pieces.clear();
  const b = list.map((p) => wayTo(p.x, p.z));
  net.segments.forEach((s, i) => (s.walled = open[i]));
  net.pieces.clear();
  return a.map((r, i) => (r && b[i] ? { metres: Math.round(r.length), free: Math.round(b[i].length) } : null));
};

if (rest.includes('--settle')) {
  const l = json(OUT), got = reached(l.map((c) => ({ x: c.via[0][0], z: c.via[0][1] })));
  const out = l.map((o, i) => {
    if (!o.needs) return o;
    let c = null;
    try { c = check(ctx, { ...o, min: granted.find((g) => g.id === o.id)?.min }); } catch (e) { log(`  ${o.id}: ${e.message}`); }
    if (!c || c.why.length || !got[i]) return log(`  ${o.id} still needs ${o.needs}: ${!c ? 'no way' : c.why.join('; ') || 'cannot be reached'}`), o;
    log(`  ${o.id} passes here too`);
    const { needs, ...own } = o;
    return { ...own, ...c.size, reachLength: got[i].metres };
  });
  writeFileSync(OUT, `[\n${out.map((c) => `  ${JSON.stringify(c)}`).join(',\n')}\n]\n`);
  log(`${out.filter((c) => c.needs).length} of ${out.length} courses need another world`);
  process.exit(0);
}

// ---- proposals, then the best of them checked in full until nothing is gained any more
const WIDE = Number(option('--wide') ?? 0);
const FEATURED = places.featured.streets, keep = rest.includes('--keep') || rest.includes('--rhine'), quick = keep || rest.includes('--featured-only'); // the quick run: only what the `featured` streets still need
const AREA = option('--area')?.split(',').map(Number), inArea = (p) => !AREA || (p.x >= AREA[0] && p.z >= AREA[1] && p.x <= AREA[2] && p.z <= AREA[3]);
const PART = option('--part'), PARTS = rest.includes('--parts');
const wideOnly = (l) => l.filter((p) => p.traits.wide >= 0.8 && p.traits.main >= 0.8 && p.kind !== 'drift');
const search = (part) => propose(finder, { log, wide: !!WIDE, every: WIDE ? 90 : 110, part, area: inArea });
if (PART) { // a step of its own: search, keep, stop
  const number = new Map(net.segments.map((s, i) => [s, i]));
  let l = PART === 'links' ? links() : search(PART.split('/').map(Number));
  if (WIDE) l = wideOnly(l);
  l = l.sort((x, y) => y.score - x.score).slice(0, 4000);
  writeFileSync(`${work}/part-${PART.replace('/', '-')}.json`, JSON.stringify({ corners: finder.cornerCuts, list: l.map(({ kind, start, way, score, long, link }) => ({ kind, score, long, link, start: [number.get(start.s), start.d, start.t, start.x, start.z], way: way.map((e) => [number.get(e.s), e.d, e.t0, e.t1]) })) }));
  log(`${l.length} proposals kept`);
  process.exit(0);
}
const kept = !PARTS ? [] : readdirSync(work).filter((f) => /^part-.*\.json$/.test(f)).flatMap((f) => { const n = {}; return json(`${work}/${f}`).list.filter((p) => (n[p.kind] = (n[p.kind] ?? 0) + 1) <= 90); }).map((p) => { // the best of every kind: all do not fit into memory
  const [i, d, t, x, z] = p.start, way = p.way.map(([k, e, t0, t1]) => ({ s: net.segments[k], d: e, t0, t1 }));
  return { ...p, start: { s: net.segments[i], d, t, x, z }, way, traits: traits(way, quickLine, !!KINDS[p.kind].closed) };
});
const pool = PARTS ? kept : quick ? [] : search([0, 1]);
if (!keep && !WIDE) for (const n of FEATURED) pool.push(...through(finder, n, { log }));
log(`${pool.length} proposals: ${Object.keys(KINDS).map((k) => `${k} ${pool.filter((p) => p.kind === k).length}`).join(', ')}`);
if (WIDE && !PARTS) pool.splice(0, Infinity, ...wideOnly(pool), ...links());
if (!quick && !WIDE) pool.push(...rhine());
for (const p of pool) { const o = metresOn(p.way, FEATURED); if (Object.values(o).some((m) => m > 100)) p.featured = o; }
for (const p of pool) p.district = districtOf(p.start.x, p.start.z);
const WANTED = places.wanted ?? [], seenStreets = new Set(); // streets a race should run on, one at least
if (WIDE) for (const p of pool) p.wanted = Object.entries(metresOn(p.way, WANTED)).filter(([, m]) => m > 250).map(([n]) => n);
// one check of the way there per 250 m of ground is enough to sort out what cannot be reached; the courses taken get their own
{
  const spots = new Map();
  for (const p of pool) { p.spot = `${Math.floor(p.start.x / 250)},${Math.floor(p.start.z / 250)}`; if (!spots.has(p.spot)) spots.set(p.spot, { x: p.start.x, z: p.start.z }); }
  const keys = [...spots.keys()], got = reached([...spots.values()]), no = new Set(keys.filter((_, i) => !got[i])), n = pool.length;
  for (let i = pool.length - 1; i >= 0; i--) if (no.has(pool[i].spot)) pool.splice(i, 1);
  log(`from the palace forecourt ${keys.length - no.size} of ${keys.length} places can be reached; ${n - pool.length} proposals out`);
}

const CELL = 100;
const built = new Map(); // street metres per 100 m cell: what the coverage counts
for (const s of surveyed) if (s.bad !== 'private' && !/^motorway/.test(s.road.class)) { const n = Math.ceil(s.len / 20); for (let i = 0; i < n; i++) { const x = s.ax + ((s.bx - s.ax) * (i + 0.5)) / n, z = s.az + ((s.bz - s.az) * (i + 0.5)) / n, k = `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`, c = built.get(k) ?? { x: 0, z: 0, m: 0 }; c.x += x * (s.len / n); c.z += z * (s.len / n); c.m += s.len / n; built.set(k, c); } }
if (quick) log('quick run: only the featured streets');
const cells = [...built.values()].map((c) => ({ x: c.x / c.m, z: c.z / c.m, m: c.m, done: 0 }));
const REACH = 800;
for (const s of net.segments) if (s.cost.car[0] < Infinity && shut(s)) s.walled = true;
net.pieces.clear();
{
  const piece = net.piecesOf('car'), at = (x, z) => { let [b, d] = [null, 25]; net.around(x, z, () => 25, (s) => { if (s.look && !s.walled) { const e = Math.min(Math.hypot(s.ax - x, s.az - z), Math.hypot(s.bx - x, s.bz - z), Math.hypot((s.ax + s.bx) / 2 - x, (s.az + s.bz) / 2 - z)); if (e < d) [b, d] = [s, e]; } }); return b && piece[b.a]; };
  const home = at(HOME.x, HOME.z);
  for (const c of cells) c.joined = (at(c.x, c.z) ?? home) === home;
}
net.segments.forEach((s, i) => (s.walled = open[i]));
net.pieces.clear();
const reachOf = (p) => (p.cells ??= cells.filter((c) => Math.hypot(c.x - p.start.x, c.z - p.start.z) <= REACH));

const taken = [], dropped = {}, starts = existing.map((e) => ({ x: e.x, z: e.z }));
const count = (f) => taken.filter(f).length;
const GROWN = Math.max(1, km(surveyed.filter(usable)) / 232); // the numbers below were set for 232 km of usable streets
const WANT = { sprint: 16, circuit: 16, speedtrap: 12, duel: 14, checkpoint: 14, drift: 14 };
const wideOn = new Set(); // stretches the new wide ones run on
const kindOn = {}; // kind -> stretches its courses run on
const used = new Map(); // stretch -> how many courses run on it
const RACED = /sprint|duel|speedtrap/;
/** What the featured streets still lack: a street of `must` twice (with rivals; as a round or a run), the others once. */
/** Kinds that are rare because they need clean corners all round: taken first, spread over the quarters. */
const NEED = { circuit: 14, drift: 9 };
const lacking = (p) => (p.featured ? Object.entries(p.featured).reduce((n, [s, m]) => {
  const long = (t) => t.featured?.[s] > 300;
  if (places.featured.must.includes(s)) return n + (m > 400 && !taken.some((t) => long(t) && RACED.test(t.kind) === RACED.test(p.kind)) ? 4 : 0);
  return n + (m > 100 && !taken.some((t) => t.featured?.[s] > 100) ? 0.8 : 0.05);
}, 0) : 0);
const worth = (p) => {
  if (WIDE) { // the best ones, kinds mixed, little of the same road twice by the wide ones
    const now = taken.filter((t) => t.fresh), same = p.way.reduce((n, e) => n + (wideOn.has(e.s) ? Math.abs(e.t1 - e.t0) * e.s.len : 0), 0) / p.traits.length;
    if (starts.some((s) => Math.hypot(s.x - p.start.x, s.z - p.start.z) < 110) || same > 0.7) return -1;
    const here = taken.filter((t) => t.district === p.district && t.roads.size === 'wide').length;
    return 2 + p.score + (here < 2 ? 1.5 - 0.5 * here : 0) + (p.link ? 1.2 - 0.3 * now.filter((t) => t.long).length : 0) - 0.06 * now.filter((t) => t.kind === p.kind).length - 1.2 * same - 0.15 * here + Math.min(1.6, 0.8 * p.wanted.filter((n) => !seenStreets.has(n)).length);
  }
  const rare = NEED[p.kind] * GROWN > count((t) => t.kind === p.kind);
  if (starts.some((s) => Math.hypot(s.x - p.start.x, s.z - p.start.z) < (rare ? 110 : 180))) return -1;
  const fresh = reachOf(p).reduce((n, c) => n + (c.done ? 0 : c.m), 0) / 1000, again = reachOf(p).reduce((n, c) => n + (c.done === 1 ? c.m : 0), 0) / 1000;
  const here = count((t) => t.district === p.district), kindHere = count((t) => t.district === p.district && t.kind === p.kind);
  const over = p.way.reduce((n, e) => n + (used.has(e.s) ? Math.abs(e.t1 - e.t0) * e.s.len : 0), 0) / p.traits.length;
  if (quick && lacking(p) < 0.8) return -1;
  // the rare ones may share streets with other kinds, not with each other
  const twin = rare ? p.way.reduce((n, e) => n + (kindOn[p.kind]?.has(e.s) ? Math.abs(e.t1 - e.t0) * e.s.len : 0), 0) / p.traits.length : 1;
  if (rare && twin < 0.5) return 2 + lacking(p) + p.score - 0.4 * kindHere - twin - 0.2 * over + (taken.some((t) => t.kind === p.kind && Math.hypot(t.via[0][0] - p.start.x, t.via[0][1] - p.start.z) < 500) ? -0.6 : 0);
  return lacking(p) + p.score + Math.min(2, fresh * 0.5) + Math.min(0.3, again * 0.06) + (here < 2 ? 0.8 : 0) + (kindHere ? -0.25 * kindHere : 0.35) + 0.6 * (1 - count((t) => t.kind === p.kind) / (WANT[p.kind] * GROWN)) - 1.2 * Math.max(0, over - 0.25) + (p.long && !taken.some((t) => t.rhine) ? 5 : 0);
};
const old = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : [];
// one that nobody can drive to (an island of streets across the river) stays with `reach` false and does not count for the coverage
const take = (c, x, there = true) => {
  for (const s of c.on) { used.set(s, (used.get(s) ?? 0) + 1); (kindOn[x.kind] ??= new Set()).add(s); }
  if (there) for (const q of reachOf(x)) q.done++;
  starts.push(x.start);
  const featured = {}; // metres on each of the featured streets
  for (const q of c.drive) { const n = nameOf(net.nearestRoad(q.x, q.z, { for: 'car', maxDistance: 6 }) ? { road: { name: net.nearestRoad(q.x, q.z, { for: 'car', maxDistance: 6 }).name } } : { road: {} }); if (FEATURED.includes(n)) featured[n] = (featured[n] ?? 0) + 0.5; }
  taken.push({ ...(x.solo && { solo: true }), ...(x.first && { first: true }), ...(c.misses && { misses: c.misses }), ...(c.misses && c.cuts.some((q) => q.step > LIMITS.step) && { kerb: c.cuts.filter((q) => q.step > LIMITS.step).map((q) => [q.x, q.z]) }), mid: c.mid, roads: c.size, featured, rhine: x.rhine, near: x.near, id: x.id, kind: x.kind, district: x.district, via: x.via, length: c.length, width: c.width, step: c.step, bend: c.bend, free: c.free, bends: c.bends.length, wide: c.bends.filter((b) => b.r >= 15 && b.r <= 40).length, streets: c.names.slice(0, 8), ...(x.long && { long: true }), line: c.line.points.filter((_, i) => i % 4 === 0).map((p) => [Math.round(p.x), Math.round(p.z)]) });
};
// courses of the list before stay as they are, with their ids, as long as they pass and can be reached
const verdict = [], failing = []; // failing: stays all the same (--add-only), the entry says in `misses` why
if (old.length && !rest.includes('--afresh')) {
  const got = reached(old.map((o) => ({ x: o.via[0][0], z: o.via[0][1] })));
  old.forEach((o, i) => {
    const c = judge({ ...o, min: granted.find((g) => g.id === o.id)?.min });
    if (c.why.length && !rest.includes('--add-only')) return void verdict.push(`${o.id}: ${c.why.join('; ')}`);
    if (c.why.length) { failing.push(`${o.id}: ${c.why.join('; ')}`); c.misses = c.why.map((w) => w.replace(/ \[race line.*?\]/, '')).join('; '); }
    take(c, { ...o, start: { x: o.via[0][0], z: o.via[0][1] } }, !!got[i]);
  });
  log(`the list before: ${taken.length} of ${old.length} courses stay`);
  for (const g of verdict) console.log(`   gone  ${g}`);
  for (const g of failing) console.log(`   stays though it fails  ${g}`);
}
for (const g of granted) {
  if (taken.some((t) => t.id === g.id)) continue;
  const c = judge(g), [x, z] = g.via[0];
  if (c.why.length) { verdict.push(`${g.id} (granted): ${c.why.join('; ')}`); console.log(`   out   ${verdict.at(-1)}`); continue; }
  take(c, { ...g, district: districtOf(x, z), start: { x, z } }, !!reached([{ x, z }])[0]);
}
let left = [...pool];
let bad = 0, same = 0;
const cuts = [], failed = [];
while (left.length && !(WIDE && taken.filter((t) => t.fresh).length >= WIDE) && taken.length < 140 * GROWN) {
  let [best, value] = [null, 0.75];
  for (const p of left) { if (p.stale !== undefined && p.stale < value) continue; const v = worth(p); p.stale = v + (p.kind ? 0 : 0); if (v > value) [best, value] = [p, v]; }
  if (!best) break;
  left = left.filter((p) => p !== best);
  const via = viaOf(net, KINDS[best.kind].closed ? best.way : best.way, best.kind === 'checkpoint' && !best.long ? 7 : best.link ? 4 : 0);
  if (!via) { drop('the route finder drives another way'); continue; }
  if (KINDS[best.kind].closed) via.pop();
  const c = check(ctx, { kind: best.kind, via, long: best.long });
  if (best.kind === 'checkpoint' && !best.long && (via.length < 6 || via.length > 10)) c.why.push(`${via.length} points`);
  if (best.kind === 'drift') { const n = c.bends.filter((b) => b.r >= 15 && b.r <= 40).length; if (n < 4 && c.bends.filter((b) => b.r <= 40 && b.turn > 35).length < 6) c.why.push(`only ${n} bends of 15 to 40 m`); }
  if (WIDE && c.size.size !== 'wide') c.why.push(`not wide after all: ${c.size.size}`);
  cuts.push(...c.cuts.map((q) => ({ ...q, kind: best.kind })));
  if (best.along && c.why.length) failed.push({ kind: best.kind, along: best.along, via, why: c.why });
  if (c.faults.length) left = left.filter((p) => !p.traits.line.points.some((a) => c.faults.some((b) => Math.hypot(a.x - b.x, a.z - b.z) < 1.6 && Math.abs(a.x - b.x) + Math.abs(a.z - b.z) < 2))); // the same corner taken the same way fails again
  if (c.why.length) { c.why.forEach((w) => drop(sort(w))); bad++; continue; }
  // the same run a second time (the other carriageway, another start on the same round) is no new course
  const mine = c.line.points.filter((_, i) => i % 4 === 0);
  if (taken.some((t) => t.kind === best.kind && mine.filter((a) => t.line.some((b) => Math.hypot(a.x - b[0], a.z - b[1]) < 30)).length > 0.6 * mine.length)) { drop('nearly the same course as another'); same++; continue; }
  take(c, { ...best, via });
  taken.at(-1).fresh = true;
  if (WIDE) for (const e of best.way) wideOn.add(e.s);
  if (WIDE) for (const n of best.wanted) seenStreets.add(n);
  for (const p of left) p.stale = undefined;
}
function sort(w) { // the rule behind a verdict
  const line = / \[race line/.test(w) ? ' (race line beside the road)' : '';
  return (/ in the lane/.test(w) ? 'solid in the lane' : /^only .* bends/.test(w) ? 'too few bends for a drift' : /^only .* free/.test(w) ? 'too narrow between parked cars' : / points$/.test(w) ? 'number of points' : w.replace(/[-(]?\d.*$/, '').trim()) + line;
}
function drop(w) { dropped[w] = (dropped[w] ?? 0) + 1; }
for (const t of taken) if (places.featured.must.some((m) => t.featured[m] > 100)) log(`  along ${places.featured.must}: ${t.kind} from (${t.via[0]}), ${t.length} m, ${JSON.stringify(t.featured)}`);
log(`${taken.length} courses taken, ${bad} dropped by the check, ${same} too much like another: ${JSON.stringify(dropped)}`);

// ---- runs over places somebody named: from near the first gate over the others to near the last, or round to the start
for (const b of (quick || WIDE) && !rest.includes('--tours') ? [] : (places.tours ?? []).filter((t) => !option('--only') || option('--only').split(',').includes(t.name))) {
  if (taken.some((t) => b.kinds.some((k) => t.id === `${k}-${b.name}`))) continue;
  const spots = finder.spots(40).filter((p) => !/^living/.test(p.s.road.class)), why = {}, key = (p) => finder.idOf(p.s) * 2 + p.d;
  const at = ([x, z, r], n, ok = () => true) => { const l = spots.filter((p) => Math.hypot(p.x - x, p.z - z) < r && ok(p)).sort((p, q) => Math.hypot(p.x - x, p.z - z) - Math.hypot(q.x - x, q.z - z)); return [...new Map(l.map((p) => [key(p), p])).values()].slice(0, n); };
  const chain = (o) => { const l = []; for (; o?.from; o = o.from) l.unshift({ s: o.s, d: o.d, t0: o.d ? 1 : 0, t1: o.d ? 0 : 1 }); return l; };
  const plain = (p) => !/^motorway|_link$/.test(p.s.road.class) && !p.s.deck && !p.s.road.bridge && !p.s.road.tunnel;
  let found = null, tries = 0;
  for (const [kind, gates] of b.kinds.flatMap((k) => [[k, b.gates], ...(KINDS[k].closed ? [] : [[k, [...b.gates].reverse()]])])) {
    if (found) break;
    const round = !!KINDS[kind].closed, rivals = kind !== 'checkpoint', far = new Map();
    const go = (p) => { if (!far.has(key(p))) far.set(key(p), finder.stretches({ s: p.s, d: p.d, t: p.d ? 0 : 1 }, 7000, { rivals })); return far.get(key(p)); };
    const starts = at(gates[0], 14, (p) => plain(p) && finder.straight(p) >= 93), mid = gates.slice(1, round ? undefined : -1).map((g) => at(g, 8)), last = round ? null : at(gates.at(-1), 14, (p) => plain(p) && finder.behind(p));
    const ways = [];
    for (const start of starts) {
      let states = [{ p: start, metres: (start.d ? start.t : 1 - start.t) * start.s.len, way: [{ s: start.s, d: start.d, t0: start.t, t1: start.d ? 0 : 1 }] }];
      for (const layer of [...mid, round ? [start] : last]) {
        const end = layer === last || layer[0] === start;
        states = layer.flatMap((q) => {
          let best = null;
          for (const o of states) { const to = go(o.p).get(key(q)); if (to && (!best || o.metres + to.metres < best.metres)) best = { o, to, metres: o.metres + to.metres }; }
          if (!best) return [];
          const more = chain(best.to);
          if (end) more[more.length - 1] = { s: q.s, d: q.d, t0: q.d ? 1 : 0, t1: q.t };
          return [{ p: q, metres: best.metres, way: [...best.o.way, ...more] }];
        });
        if (!states.length) { const w = `no way to gate ${[...mid, last].indexOf(layer) + 1}`; why[w] = (why[w] ?? 0) + 1; break; }
      }
      ways.push(...states.map((o) => ({ ...o, start, value: Math.min(...o.way.map((w) => w.s.look.free)) - (o.way.length - new Set(o.way.map((w) => w.s)).size) })));
    }
    const real = ways.filter((p) => (metresOn(p.way, [b.street])[b.street] ?? 0) >= (b.metres ?? 0));
    if (ways.length && !real.length) why['not on the street itself'] = (why['not on the street itself'] ?? 0) + 1;
    for (const p of real.sort((x, y) => y.value - x.value).slice(0, 25)) {
      tries++;
      const via = viaOf(net, p.way, round ? 0 : 5);
      if (via && round) via.pop();
      const c = via && check(ctx, { kind, via, long: true });
      if (!c || c.why.length) { for (const w of c?.why ?? ['the route finder drives another way']) why[w] = (why[w] ?? 0) + 1; continue; }
      if (!reached([p.start])[0]) { why['cannot be reached'] = (why['cannot be reached'] ?? 0) + 1; continue; }
      found = { id: `${kind}-${b.name}`, kind, via, start: p.start, district: districtOf(p.start.x, p.start.z), long: c.length > 4500, solo: kind === 'checkpoint' };
      take(c, found);
      break;
    }
  }
  log(`tour ${b.name}: ${tries} tried; ${found ? `${found.id}, ${taken.at(-1).length} m, ${taken.at(-1).free} m free, ${taken.at(-1).roads.size}, ${taken.at(-1).streets}` : `none passes: ${JSON.stringify(Object.entries(why).sort((x, y) => y[1] - x[1]).slice(0, 7))}`}`);
}

// ---- there and back over a bridge that is worth a race of its own (places.json, `crossings`)
for (const b of (quick || WIDE) && !rest.includes('--crossings') ? [] : places.crossings ?? []) {
  if (taken.some((t) => t.id === b.id)) continue;
  const spots = finder.spots(120).filter((p) => !/^motorway|_link$|^living/.test(p.s.road.class) && !p.s.deck), out = [];
  const at = ([x, z], r) => spots.filter((p) => Math.hypot(p.x - x, p.z - z) < r);
  const chain = (o) => { const l = []; for (; o?.from; o = o.from) l.unshift({ s: o.s, d: o.d, t0: o.d ? 1 : 0, t1: o.d ? 0 : 1 }); return l; };
  const far = at(b.there, b.r), ends = at(b.here, b.r).filter((p) => finder.behind(p)), key = (p) => finder.idOf(p.s) * 2 + p.d;
  // the best few of every start only: all of them together do not fit into memory
  const starts = at(b.here, b.r).filter((p) => finder.straight(p) >= 93).map((start) => ({ start, go: finder.stretches(start, 7000), best: [] }));
  const crosses = (l) => l.some((w) => w.s.deck && Math.hypot((w.s.ax + w.s.bx) / 2 - b.over[0], (w.s.az + w.s.bz) / 2 - b.over[1]) < 130); // really over the bridge, there and back
  let ways = 0;
  for (const t of far) {
    if (!starts.some((o) => o.go.has(key(t)))) continue;
    const back = finder.stretches({ s: t.s, d: t.d, t: t.d ? 0 : 1 }, 7000);
    const homes = ends.map((e) => [e, back.get(key(e))]).filter(([, h]) => h).map(([e, h]) => [e, h, chain(h)]).filter(([, , l]) => crosses(l));
    for (const { start, go, best } of homes.length ? starts : []) {
      const a = go.get(key(t));
      if (!a) continue;
      const out1 = chain(a);
      if (!crosses(out1)) continue;
      for (const [e, h, home] of homes) {
        const metres = a.metres + h.metres;
        if (metres > 11000 || metres < 5000 || Math.hypot(e.x - start.x, e.z - start.z) > 1500 || e.s === start.s) continue;
        ways++;
        const rough = -Math.abs(metres - 8000) / 4000 + 0.64; // no way of this length is worth more
        if (best.length >= 6 && rough <= best[5].value) continue;
        const way = [{ s: start.s, d: start.d, t0: start.t, t1: start.d ? 0 : 1 }, ...out1, ...home.slice(0, -1), { s: e.s, d: e.d, t0: e.d ? 1 : 0, t1: e.t }];
        const seen = new Set(way.map((w) => w.s));
        best.push({ start, way, metres, value: rough - 0.64 - 3 * (1 - seen.size / way.length) + 0.08 * Math.min(8, Math.min(...way.map((w) => w.s.look.free))) });
        best.sort((x, y) => y.value - x.value);
        best.length = Math.min(best.length, 6);
      }
    }
  }
  out.push(...starts.flatMap((o) => o.best));
  out.sort((x, y) => y.value - x.value);
  const why = {};
  let found = null;
  const tried = new Map();
  for (const p of out) {
    const k = `${finder.idOf(p.start.s)}`;
    if ((tried.get(k) ?? 0) >= 6 || tried.size > 60) continue;
    tried.set(k, (tried.get(k) ?? 0) + 1);
    const via = viaOf(net, p.way, 5), c = via && check(ctx, { kind: 'checkpoint', via, long: true });
    if (!c || c.why.length) { for (const w of c?.why ?? ['the route finder drives another way']) why[w] = (why[w] ?? 0) + 1; continue; }
    if (!reached([p.start])[0]) { why['cannot be reached'] = (why['cannot be reached'] ?? 0) + 1; continue; }
    found = { id: b.id, kind: 'checkpoint', via, start: p.start, district: districtOf(p.start.x, p.start.z), long: true };
    take(c, found);
    break;
  }
  log(`over the ${b.name}: ${ways} ways there and back from ${starts.length} starts; ${found ? `taken from (${found.via[0]}), ${taken.at(-1).length} m, ${taken.at(-1).streets}` : `none passes: ${JSON.stringify(Object.entries(why).sort((x, y) => y[1] - x[1]).slice(0, 8))}`}`);
}

// ---- long runs on main roads from one quarter to another
function links() {
  const main = (s) => s.main || /_link$/.test(s.road.class) || s.len < 25, out = [], by = new Map(), last = new Map();
  for (const p of finder.spots(150)) {
    if (!p.s.main || !p.s.wide || p.s.deck || p.s.road.tunnel) continue;
    const q = districtOf(p.x, p.z);
    if (finder.behind(p)) last.set(q, [...(last.get(q) ?? []), p]);
    if (inArea(p) && finder.straight(p) >= 93) by.set(q, [...(by.get(q) ?? []), p]);
  }
  finder.only = main;
  for (const [from, l] of by) for (const start of l.filter((_, i) => i % Math.ceil(l.length / 8) === 0)) for (const rivals of [true, false]) {
    if (rivals && (start.s.look.lane < LIMITS.width || start.s.look.free < 4.4)) continue;
    finder.spread(start, 9500, { rivals });
    const best = [];
    for (const [to, ends] of last) {
      if (to === from) continue;
      const near = ends.map((e) => [e, finder.far(e)]).filter(([, d]) => d >= 5000 && d < 9500);
      for (const [e] of near.filter((_, i) => i % Math.ceil(near.length / 2) === 0)) {
        const way = finder.way(start, e), t = traits(way, quickLine, false);
        if (t.tight < TIGHT || t.motorway > 0.02 || t.wide < 0.8) continue;
        best.push({ kind: rivals ? 'sprint' : 'checkpoint', start, way, long: true, link: `${from} - ${to}`, score: 0.9 * t.wide + 0.3 * t.main + 0.2 * Math.min(1, (t.free - 4) / 3) + (rivals ? 0.2 : 0), traits: t });
      }
    }
    out.push(...best.sort((a, b) => b.score - a.score).slice(0, 4));
  }
  finder.only = null;
  log(`long runs from quarter to quarter: ${out.length}`);
  return out;
}

// ---- long runs along the river
function rhine() {
  const river = data.flatMap((d) => d.water).filter((w) => w.name === 'Rhein' && w.line && w.kind === 'river').map((w) => w.line);
  if (!river.length) return [];
  const far = (x, z) => river.reduce((m, l) => { for (let i = 0; i + 3 < l.length; i += 2) { const [dx, dz] = [l[i + 2] - l[i], l[i + 3] - l[i + 1]], t = Math.max(0, Math.min(1, ((x - l[i]) * dx + (z - l[i + 1]) * dz) / (dx * dx + dz * dz || 1))); m = Math.min(m, Math.hypot(l[i] + dx * t - x, l[i + 1] + dz * t - z)); } return m; }, Infinity);
  const pull = (s) => 1 + Math.max(0, (s.river ??= far((s.ax + s.bx) / 2, (s.az + s.bz) / 2)) - 250) / 200;
  const spots = finder.spots(90).filter((p) => pull(p.s) < 4.5 && !/^motorway|_link$/.test(p.s.road.class));
  const out = [];
  const until = Date.now() + 150000;
  for (const start of spots.filter((p) => finder.straight(p) >= 85 && !p.s.deck).filter((_, i, all) => i % Math.ceil(all.length / 120) === 0)) {
    if (Date.now() > until) { log('along the Rhine: time is up'); break; }
    for (const rivals of [true, false]) {
      finder.spread(start, 9000, { pull, rivals });
      const own = [];
      const ends = spots.map((e) => [e, finder.far(e)]).filter(([e, d]) => d >= 5050 && d < 9000 && finder.behind(e)).sort((a, b) => a[1] - b[1]);
      for (const [e] of ends.filter((_, i) => i % 8 === 0)) {
        const way = finder.way(start, e), near = way.reduce((n, w) => n + (w.s.river < 700 ? w.s.len : 0), 0) / measure(way);
        if (near < 0.4) continue;
        const t = traits(way, quickLine, false);
        if (t.tight < TIGHT || t.motorway) continue;
        own.push({ kind: rivals ? 'sprint' : 'checkpoint', start, way, long: true, rhine: true, near, score: near * 4 + (rivals ? 0.5 : 0) - 0.5 * t.slow + 0.1 * t.free, traits: t });
      }
      out.push(...own.sort((a, b) => b.score - a.score).slice(0, 4)); // all of them do not fit into memory
    }
  }
  out.sort((a, b) => b.score - a.score);
  log(`along the Rhine: ${out.length} ways of 5 km or more; best: ${out.filter((_, i) => i % 40 === 0).slice(0, 6).map((p) => `${(p.near * 100).toFixed(0)} % within 700 m of the river, ${p.traits.length} m, (${Math.round(p.start.x)}, ${Math.round(p.start.z)}) ${[...p.traits.names].slice(0, 9)}`).join(' | ')}`);
  return out.slice(0, 60);
}

if (rest.includes('--rhine')) {
  const why = {}, most = rhine().sort((a, b) => b.near - a.near || b.score - a.score);
  const until = Date.now() + 200000, tries = new Map(); // a few from every start, for a few minutes: there are thousands, much alike
  let looked = 0;
  for (const p of most) {
    if ((tries.get(p.start.s) ?? 0) >= 5) continue;
    if (Date.now() > until) { log('river runs: time is up'); break; }
    tries.set(p.start.s, (tries.get(p.start.s) ?? 0) + 1);
    looked++;
    const via = viaOf(net, p.way), c = via && check(ctx, { kind: p.kind, via, long: true });
    const no = !c ? ['the route finder drives another way'] : c.why.length ? c.why : !reached([p.start])[0] ? ['cannot be reached'] : [];
    const mine = c?.line.points.filter((_, i) => i % 4 === 0) ?? [];
    if (!no.length && taken.some((t) => t.length > 4500 && mine.filter((a) => t.line.some((b) => Math.hypot(a.x - b[0], a.z - b[1]) < 30)).length > 0.5 * mine.length)) no.push('nearly the same as another long run');
    if (no.length) { for (const w of no) why[w] = (why[w] ?? 0) + 1; continue; }
    take(c, { ...p, via, district: districtOf(p.start.x, p.start.z) });
    log(`river run: ${(p.near * 100).toFixed(0)} % within 700 m of the river, ${c.length} m, ${c.names}`);
    break;
  }
  log(`river runs tried: ${looked} of ${most.length}; ${JSON.stringify(Object.entries(why).sort((a, b) => b[1] - a[1]).slice(0, 12))}`);
}

// No true river run within the rules? Then the nearest one that needs only the distance to the edge relaxed; it goes into the report, not into the list.
const almost = [];
if (!quick && !WIDE && !taken.some((t) => (t.rhine && t.near > 0.6) || granted.some((g) => g.id === t.id))) {
  const strict = LIMITS.edge;
  LIMITS.edge = 50;
  const eased = surveyed.filter((s) => s.bad === 'edge of the world' && !atEdge(ground, s.ax, s.az) && !atEdge(ground, s.bx, s.bz) && !atEdge(ground, (s.ax + s.bx) / 2, (s.az + s.bz) / 2) && s.look.step <= LIMITS.step && s.look.hump <= LIMITS.hump && !s.look.hit);
  for (const s of eased) s.bad = null;
  finder.turns.clear();
  for (const p of rhine().sort((a, b) => b.near - a.near)) {
    const via = viaOf(net, p.way), c = via && check(ctx, { kind: p.kind, via, long: true });
    if (!c || !reached([p.start])[0]) continue;
    if (c.why.length) { almost.push({ passes: false, near: p.near, kind: p.kind, via, length: c.length, why: c.why, streets: c.names }); continue; }
    const { m, ...at } = edgeGap(c.line);
    almost.unshift({ passes: true, near: p.near, kind: p.kind, via, length: c.length, width: c.width, free: c.free, step: c.step, bend: c.bend, streets: c.names, edge: Math.round(m * 10) / 10, at: [at.x, at.z] });
    break;
  }
  for (const s of eased) s.bad = 'edge of the world';
  LIMITS.edge = strict;
  log(`river run with the edge rule relaxed: ${JSON.stringify(almost[0] ?? null)}`);
}

// ---- names, the file, what changed
const slug = (s) => s.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const RETIRED = `${regionDir('.')}/tools/races/retired.json`; // ids that were once given out are never given to another course
const ids = new Set([...(existsSync(RETIRED) ? json(RETIRED) : []), ...old.map((o) => o.id)]);
for (const c of taken) {
  if (c.id) continue;
  const street = nameOfStart(c), base = `${c.kind}-${slug(street ?? c.district)}`;
  c.id = base;
  for (let i = 2; ids.has(c.id); i++) c.id = `${base}-${i}`;
  ids.add(c.id);
}
function nameOfStart(c) { return net.nearestRoad(c.via[0][0], c.via[0][1], { for: 'car', maxDistance: 3 })?.name ?? c.streets[0]; }
const leads = (c) => c.first || places.featured.must.some((n) => c.featured[n] > 300); // a run along a street of `featured.must` stands at the top of the file
taken.sort((a, b) => leads(b) - leads(a) || a.district.localeCompare(b.district) || a.kind.localeCompare(b.kind) || a.id.localeCompare(b.id));
// the game names a course after its first street: a street of `featured.must` goes first where the course runs along it
const lead = (l, featured) => { const m = places.featured.must.filter((n) => featured[n] > 300); return [...m, ...l.filter((n) => !m.includes(n))]; };
const ways = reached(taken.map((c) => ({ x: c.via[0][0], z: c.via[0][1] })));
const list = taken.map(({ id, kind, district, via, length, width, step, bend, free, bends, wide, streets, long, featured, rhine, solo, first, misses, kerb, roads }, i) => ({ id, kind, district, via, length, width, step, bend, free, bends, ...roads, ...(kind === 'drift' && { slides: wide }), streets: lead(streets, featured), reach: !!ways[i], reachLength: ways[i]?.metres ?? null, ...(long && { long }), ...(rhine && { rhine }), ...(solo && { solo }), ...(first && { first }), ...(misses && { misses }), ...(kerb && { kerb }), ...(Object.values(featured).some((m) => m > 100) && { star: true }) }));
writeFileSync(RETIRED, `${JSON.stringify([...ids].filter((id) => !taken.some((c) => c.id === id)).sort())}\n`);
mkdirSync(dirname(OUT), { recursive: true });
// the free carriageway left and right of the middle of the road along each course, for the race line of the game
const SIDES = `${dirname(OUT)}/${rest.includes('--out') ? 'sides-' + basename(OUT) : 'carriageway.json'}`;
const sidesNow = NEEDS && existsSync(SIDES) ? json(SIDES) : {}; // those of the world the game has stay
writeFileSync(SIDES, `{\n${taken.map((t) => `  ${JSON.stringify(t.id)}: ${JSON.stringify((NEEDS && old.find((o) => o.id === t.id)?.length !== undefined && sidesNow[t.id]) || ground.sides(KINDS[t.kind].closed ? [...t.mid, t.mid[0]] : t.mid, !!KINDS[t.kind].closed))}`).join(',\n')}\n}\n`);
for (const t of taken) delete t.mid;
if (NEEDS) list.forEach((c, i) => {
  const o = old.find((q) => q.id === c.id);
  if (!o || !o.length) { if (!o) c.needs = NEEDS; return; } // without a length: its points were moved by hand, everything is measured anew
  const bad = [...verdict, ...failing].find((v) => v.startsWith(`${c.id}: `));
  list[i] = { ...o, ...(!o.size && taken[i].roads), ...(!o.reach && c.reach && { reach: true, reachLength: c.reachLength, needs: NEEDS }), ...(bad && { failsIn: { [NEEDS]: bad.slice(c.id.length + 2) } }) };
});
for (const c of list) if (places.titles?.[c.id]) c.title = places.titles[c.id];
writeFileSync(OUT, `[\n${list.map((c) => `  ${JSON.stringify(c)}`).join(',\n')}\n]\n`);
const fresh = list.filter((c) => !old.some((o) => o.id === c.id));
log(`against the list before: ${list.length - fresh.length} kept, ${fresh.length} new, ${verdict.length} gone`);

const total = cells.reduce((n, c) => n + c.m, 0), covered = cells.filter((c) => c.done).reduce((n, c) => n + c.m, 0);
const joined = cells.filter((c) => c.joined).reduce((n, c) => n + c.m, 0);
const holes = new Map();
for (const c of cells) if (!c.done) { const k = `${Math.floor(c.x / 500)},${Math.floor(c.z / 500)}`, h = holes.get(k) ?? { x: 0, z: 0, m: 0, cut: !c.joined }; h.x += c.x * c.m; h.z += c.z * c.m; h.m += c.m; holes.set(k, h); }
// what each quarter has of main roads, and what keeps the rest from being used
const quarterRoads = {};
for (const s of surveyed) if (s.main) {
  const q = (quarterRoads[districtOf((s.ax + s.bx) / 2, (s.az + s.bz) / 2)] ??= { main: 0, usable: 0, wide: 0, bad: {} });
  q.main += s.len;
  if (!s.bad) q.usable += s.len; else q.bad[s.bad] = Math.round((q.bad[s.bad] ?? 0) + s.len);
  if (!s.bad && s.wide) q.wide += s.len;
}
for (const [n, q] of Object.entries(quarterRoads)) Object.assign(q, { main: Math.round(q.main), usable: Math.round(q.usable), wide: Math.round(q.wide), wideCourses: taken.filter((t) => t.district === n && t.roads.size === 'wide').length, tried: pool.filter((p) => p.district === n).length });
const report = {
  quarterRoads,
  squares: ground.m.tiles.length, streets: km(surveyed), usable: km(surveyed.filter(usable)), bad: surveyed.reduce((o, s) => (s.bad ? { ...o, [s.bad]: Math.round((o[s.bad] ?? 0) + s.len) } : o), {}),
  proposals: pool.length, dropped, failed: failed.slice(0, 40), cuts: cuts.slice(0, 60), corners: finder.cornerCuts, ways, coverage: covered / total, coverageJoined: covered / joined, joinedKm: joined / 1000, builtKm: total / 1000,
  holes: [...holes.values()].filter((h) => h.m > 250).sort((a, b) => b.m - a.m).map((h) => ({ x: Math.round(h.x / h.m), z: Math.round(h.z / h.m), metres: Math.round(h.m), cut: h.cut, near: districtOf(h.x / h.m, h.z / h.m) })),
  existing, courses: taken, almost: almost.slice(0, 8), gone: verdict, failing, fresh: fresh.map((c) => c.id),
  tiles: ground.m.tiles.map((t) => [t.x0, t.z0]), streetLines: surveyed.map((s) => [Math.round(s.ax), Math.round(s.az), Math.round(s.bx), Math.round(s.bz), s.bad ? 1 : 0]),
};
writeFileSync(`${work}/report.json`, JSON.stringify(report));
log(`coverage ${(report.coverage * 100).toFixed(1)} % of ${(total / 1000).toFixed(0)} km built streets, ${(report.coverageJoined * 100).toFixed(1)} % of the ${(joined / 1000).toFixed(0)} km one can drive to; holes: ${report.holes.slice(0, 12).map((h) => `(${h.x}, ${h.z}) ${h.metres} m ${h.near}${h.cut ? ' (cut off)' : ''}`).join(' | ')}`);
const table = {};
for (const c of list) { (table[c.district] ??= {})[c.kind] = (table[c.district][c.kind] ?? 0) + 1; table[c.district].all = (table[c.district].all ?? 0) + 1; }
console.table(table);
console.table(Object.fromEntries(Object.keys(KINDS).map((k) => [k, list.filter((c) => c.kind === k).length])));
