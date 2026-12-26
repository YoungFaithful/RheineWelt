// Races on the motorways: ways, wide gates far apart and the speed trap, from a joined world that holds a baked motorway part.
//   node tools/races/motorway.mjs <joined world with far/> <work folder with solids/> [--alignment f] [--runs <list of motorway_plan.py>] [--out <the region's content/races/motorway.json>]
// What to make is in tools/races/motorway.json of the region. The way is the game's own (its route finder on the stored road facts), so what is
// measured here is what is driven there. Heights, lanes and hard shoulder of a gate come from the alignment where the point lies
// on it (docs/dev/motorway.md), else from the solids and the width of the road. Writes the list, prints every fault, ends with 1 if there is one.
import { existsSync, readFileSync, readlinkSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { bytes, gameModules, json, lineOn } from './game.mjs';
import { Ground } from './ground.mjs';
import { regionDir } from '../region.mjs';

const [world, work, ...rest] = process.argv.slice(2);
const option = (n) => (rest.includes(n) ? rest[rest.indexOf(n) + 1] : null);
const OUT = option('--out') ?? `${regionDir('.')}/content/races/motorway.json`;
const G = await gameModules(work, ['/src/world/heightgrid.ts', '/src/world/dressing/surface-map.ts', '/src/world/roads.ts', '/src/world/far.ts', '/src/game/street/races/line.ts']);
const spec = json(`${regionDir('.')}/tools/races/motorway.json`), r1 = (v) => Math.round(v * 10) / 10, r2 = (v) => Math.round(v * 100) / 100;

// ---- the network as the served game builds it
const m = json(`${world}/manifest.json`), ground = new Ground(world, `${work}/solids`, G);
const far = await G.Far.read(world, m, async (f) => ({ json: async () => json(f), arrayBuffer: async () => bytes(f) }));
if (!far) throw new Error('the world has no far/ that fits its squares: run tools/far.mjs');
const data = m.tiles.map((t) => ({ id: t.id, roads: far.maps.get(t.id)?.roads ?? [] }));
const net = new G.RoadNetwork(data.flatMap((t) => t.roads), () => false);
net.divide(data);
net.applyFacts(data.flatMap((t) => far.factsOf(t.id, t.roads)), (x, z) => far.groundAt(x, z));
const span = (k) => [Math.min(...m.tiles.map((t) => t[k])), Math.max(...m.tiles.map((t) => t[k])) + m.tileSize], [[x0, x1], [z0, z1]] = [span('x0'), span('z0')];
net.addSolids({ boxes: [], posts: [], bounds: { x0, x1, z0, z1 } });
const Line = lineOn(G.Line, net);

// ---- the alignment: beside the folder a square that is no part of the city links to
const alignment = option('--alignment') ?? m.tiles.map((t) => { try { return resolve(dirname(readlinkSync(`${world}/tiles/${t.id}`)), '../alignment.json'); } catch { return ''; } }).find((f) => f && existsSync(f));
if (!alignment) throw new Error('no alignment.json: give --alignment');
const A = json(alignment), ways = A.lines.filter((l) => l.kind === 'main' || l.kind === 'link');
const turn = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
/** The place on a line of the alignment under a point of the way: the nearest that runs the same way, within half a lane or so. */
function onAlignment(x, z, ux, uz) {
  let best = null;
  for (const l of ways) for (let k = 0; k + 1 < l.x.length; k++) {
    const d = Math.hypot(l.x[k] - x, l.z[k] - z);
    if (d > 6 || (best && d >= best.d)) continue;
    const [dx, dz] = [l.x[k + 1] - l.x[k], l.z[k + 1] - l.z[k]], n = Math.hypot(dx, dz) || 1;
    if ((dx * ux + dz * uz) / n > 0.9) best = { l, k, d, off: (x - l.x[k]) * (-dz / n) + (z - l.z[k]) * (dx / n) };
  }
  return best;
}

const heading = (s, forward) => Math.atan2(forward ? s.bx - s.ax : s.ax - s.bx, -(forward ? s.bz - s.az : s.az - s.bz));
/** The point of the network a wish of the list means. */
function find(p) {
  let best = null;
  for (const s of net.segments) {
    if (!/^motorway/.test(s.road.class) || Math.min(s.ax, s.bx) > p.x + 150 || Math.max(s.ax, s.bx) < p.x - 150 || Math.min(s.az, s.bz) > p.z + 150 || Math.max(s.az, s.bz) < p.z - 150) continue;
    if (p.ref && s.road.ref !== p.ref) continue;
    if (turn(heading(s, true), (p.deg * Math.PI) / 180) > 0.7) continue;
    const t = Math.max(0, Math.min(1, ((p.x - s.ax) * (s.bx - s.ax) + (p.z - s.az) * (s.bz - s.az)) / (s.len * s.len))), x = s.ax + (s.bx - s.ax) * t, z = s.az + (s.bz - s.az) * t, d = Math.hypot(x - p.x, z - p.z);
    if (d < 150 && (!best || d < best.d)) best = { x: r1(x), z: r1(z), d, seg: s };
  }
  return best;
}

/** A lane that is there for less than `least` metres is none: nobody changes into it. One set per 3 m of the way, changed in place. */
function steady(sets, least) {
  const mids = sets.map((c) => (c ? Array.from({ length: c.lanes }, (_, k) => ({ m: c.from + (k + 0.5) * c.laneWidth, run: null })) : []));
  mids.forEach((l, i) => l.forEach((a) => { const b = (mids[i - 1] ?? []).find((b) => Math.abs(b.m - a.m) < 1.2); a.run = b ? b.run : { n: 0 }; a.run.n++; }));
  sets.forEach((c, i) => {
    if (!c) return;
    const keep = mids[i].map((a) => a.run.n * 3 >= least);
    if (!keep.some(Boolean)) return;
    let k = 0, best = null; // the longest row of lanes side by side
    for (let j = 0; j <= keep.length; j++) if (!keep[j]) { if (j > k && (!best || j - k > best[1])) best = [k, j - k]; k = j + 1; }
    c.from += best[0] * c.laneWidth; c.lanes = best[1];
  });
}

const out = [], problems = [], say = (id, w) => { problems.push(`${id}: ${w}`); console.log(`  FAULT ${w}`); };
for (const run of [...spec.runs, ...(option('--runs') ? json(option('--runs')) : [])]) {
  const every = run.gateEvery ?? spec.gateEvery, least = run.gateLeast ?? spec.gateLeast;
  console.log(run.id);
  const wishes = [run.start, ...run.over, run.finish], via = wishes.map(find);
  if (via.some((v) => !v)) { say(run.id, `no carriageway at ${wishes.filter((_, i) => !via[i]).map((p) => `(${p.x}, ${p.z}) ${p.ref}`)}`); continue; }
  const corners = [];
  for (let i = 0; i + 1 < via.length; i++) {
    const r = net.route(via[i], via[i + 1], { for: 'car' });
    if (r.endGap > 3 || r.startGap > 3) say(run.id, `the route finder does not come from point ${i + 1} to ${i + 2}`);
    corners.push(...r.points.map((p) => ({ x: p.x, z: p.z, y: p.y })));
  }
  const line = new Line(corners, false), pts = line.points, L = line.length;
  const at = (s) => pts[Math.max(0, Math.min(pts.length - 1, Math.round((s / L) * (pts.length - 1))))];
  // whether all of it is motorway or slip road: anything else means that it left the motorway
  const roads = new Map(), segAt = (p) => { // the piece of motorway under a point, that runs the same way
    let best = null;
    for (const s of near(p.x, p.z)) {
      const t = Math.max(0, Math.min(1, ((p.x - s.ax) * (s.bx - s.ax) + (p.z - s.az) * (s.bz - s.az)) / (s.len * s.len || 1))), d = Math.hypot(s.ax + (s.bx - s.ax) * t - p.x, s.az + (s.bz - s.az) * t - p.z);
      if (((s.bx - s.ax) * p.ux + (s.bz - s.az) * p.uz) / (s.len || 1) > 0.8 && d < 9 && (!best || d < best.d)) best = { s, d };
    }
    return best;
  };
  let astray = 0, widest = 0;
  for (const p of pts) { const q = segAt(p); if (!q) { astray++; continue; } widest = Math.max(widest, q.d); const k = q.s.road.ref ?? 'Verbindung'; roads.set(k, (roads.get(k) ?? 0) + L / pts.length); }
  if (astray) { say(run.id, `${astray} points of the way are not on a motorway, first (${pts.filter((p) => !segAt(p)).slice(0, 1).map((p) => `${Math.round(p.x)}, ${Math.round(p.z)}`)})`); continue; } // the way is broken somewhere: no race

  // ---- driven, wheel by wheel; and once more in every lane and on the hard shoulder's edge of the right one
  const worst = { step: 0, hump: 0 };
  const look = (l, what) => {
    const d = ground.drive(l, false).slice(2, -2), hit = d.find((p) => p.hit), step = d.reduce((a, b) => (b.step > a.step ? b : a)), hump = d.reduce((a, b) => (b.hump > a.hump ? b : a));
    worst.step = Math.max(worst.step, step.step); worst.hump = Math.max(worst.hump, hump.hump);
    if (hit) say(run.id, `${hit.hit} in ${what} at (${Math.round(hit.x)}, ${Math.round(hit.z)})`);
    if (step.step > 8) say(run.id, `step of ${step.step.toFixed(0)} cm in ${what} at (${Math.round(step.x)}, ${Math.round(step.z)})`);
    if (hump.hump > 10) say(run.id, `hump of ${hump.hump.toFixed(0)} cm in ${what} at (${Math.round(hump.x)}, ${Math.round(hump.z)})`);
    return d;
  };
  const drive = look(pts, 'the race line');
  // lanes and edges at a point of the way, metres right (+) and left (−) of it
  const across = (p) => {
    const a = onAlignment(p.x, p.z, p.ux, p.uz), q = segAt(p);
    if (a) {
      const lanes = a.l.lanes[a.k], w = a.l.laneWidth[a.k], from = a.l.laneLeft ? -a.l.laneLeft[a.k] : (-lanes * w) / 2; // from the line, left edge of the lanes
      return { left: -a.l.left[a.k] - a.off, right: a.l.right[a.k] - a.off, lanes, laneWidth: w, from: from - a.off, y: a.l.y[a.k], alignment: true };
    }
    if (!q) return null;
    const s = q.s, off = ((p.x - s.ax) * -(s.bz - s.az) + (p.z - s.az) * (s.bx - s.ax)) / s.len, lanes = s.road.lanes ?? 1, half = s.road.width / 2;
    const w = Math.min(3.75, (half * 2) / lanes);
    return { left: -half - off, right: half - off, lanes, laneWidth: r2(w), from: (-lanes * w) / 2 - off, y: null, alignment: false };
  };
  const lateral = (p, d) => ({ x: p.x - p.uz * d, z: p.z + p.ux * d, y: p.y, ux: p.ux, uz: p.uz });
  /** Height of the road under the race line, nearest to a place. */
  const levelAt = (q) => { let d = Infinity, y = 0; for (const p of drive) { const e = (p.x - q.x) ** 2 + (p.z - q.z) ** 2; if (e < d) { d = e; y = p.y; } } return y; };
  /** Is there road under every wheel, at the height of the race line? */
  const carried = (q) => {
    const y = levelAt(q);
    return [-0.8, 0, 0.8].every((d) => { const [x, z] = [q.x - q.uz * d, q.z + q.ux * d]; return [ground.ground(x, z) ?? -99, ...ground.floors(x, z)].some((v) => Math.abs(v - y) < 1); });
  };
  /** Where a place lies on the way: metres from the start, metres right of the line (the road bends: not measured straight ahead). */
  const onWay = (q) => { let d = Infinity, k = 0; pts.forEach((p, i) => { const e = (p.x - q.x) ** 2 + (p.z - q.z) ** 2; if (e < d) { d = e; k = i; } }); const p = pts[k]; return { s: (k / (pts.length - 1)) * L, side: (q.x - p.x) * -p.uz + (q.z - p.z) * p.ux }; };
  const bad = []; // places where a lane cannot be driven: the field stays out of it round there
  for (let lane = 0; lane < 5; lane++) { // stretches where there is such a lane
    let own = [];
    let off = null;
    const flush = () => {
      if (own.length > 12) for (const q of look(own, `lane ${lane + 1} from the left`)) if (q.hit || q.step > 15) bad.push(onWay(q));
      own = [];
    };
    // what lies beside the edge of a bridge is no lane, however smoothly one would drive on the ground below
    const add = (q) => { if (carried(q)) own.push(q); else { flush(); bad.push(onWay(q)); off ??= q; } };
    for (const p of pts) { const c = across(p), tight = p.radius < 60; if (c && c.lanes > lane && !tight) add(lateral(p, c.from + (lane + 0.5) * c.laneWidth)); else flush(); if (own.length > 1) { const [a, b] = own.slice(-2); if (Math.hypot(a.x - b.x, a.z - b.z) > 4.2) { own.pop(); flush(); } } }
    flush();
    if (off) console.log(`  lane ${lane + 1} from the left ends beside the road at (${Math.round(off.x)}, ${Math.round(off.z)}): the field keeps out of it`);
  }

  // ---- gates: far apart, across all lanes and the shoulder, well clear of where carriageways part or meet
  const forks = [];
  { let was = null; pts.forEach((p, i) => { const q = segAt(p), k = q && `${q.s.road.class}|${q.s.road.ref ?? ''}`; if (was !== null && k !== was) forks.push((i / (pts.length - 1)) * L); was = k; }); }
  for (const j of A.meets) for (const e of j.lines) { const l = A.lines[e.line]; if (!l || !ways.includes(l)) continue; const k = Math.min(l.x.length - 1, Math.round(e.at / l.step)); pts.forEach((p, i) => { if (Math.hypot(p.x - l.x[k], p.z - l.z[k]) < 2.2) forks.push((i / (pts.length - 1)) * L); }); }
  const clear = (s) => forks.every((f) => Math.abs(f - s) >= spec.forkClear);
  const n = Math.max(1, Math.round(L / every)), spots = [];
  for (let i = 1; i < n; i++) { // the nearest clear place to an even share
    const s = (L * i) / n;
    let found = null;
    for (let d = 0; d <= every / 2 && found === null; d += 10) for (const c of [s + d, s - d]) if (found === null && clear(c) && c - (spots.at(-1) ?? 0) >= least && L - c >= least) found = c;
    if (found !== null) spots.push(found);
  }
  spots.push(L);
  const gates = spots.map((s) => {
    const p = at(s), c = across(p), road = drive.reduce((a, b) => (Math.hypot(b.x - p.x, b.z - p.z) < Math.hypot(a.x - p.x, a.z - p.z) ? b : a));
    if (!c) { say(run.id, `no lanes known at gate ${Math.round(s)} m`); return null; }
    if (c.alignment && Math.abs(c.y - road.y) > 0.15) say(run.id, `gate at ${Math.round(s)} m: alignment ${c.y.toFixed(2)}, solid road ${road.y.toFixed(2)}`);
    const [left, right] = [c.left + spec.gateMargin, c.right - spec.gateMargin], mid = lateral(p, (left + right) / 2);
    return { s: Math.round(s), x: r2(mid.x), z: r2(mid.z), y: r2(road.y), deg: Math.round(((Math.atan2(p.ux, -p.uz) * 180) / Math.PI + 360) % 360), width: r1(right - left), lanes: c.lanes };
  }).filter(Boolean);

  // ---- the trap: the gate with the longest gentle way before it (a car still gains speed there)
  let trap = null;
  {
    // time-step along the line for a fast car: 0 to 100 in about 5 s, 280 at the top, held to 9 m/s² across in bends
    const v = pts.map((p) => Math.min(280 / 3.6, Math.sqrt(9 * p.radius)));
    for (let i = v.length - 2; i >= 0; i--) v[i] = Math.min(v[i], Math.sqrt(v[i + 1] ** 2 + 2 * 8 * 3));
    v[0] = 0; for (let i = 1; i < v.length; i++) v[i] = Math.min(v[i], Math.sqrt(v[i - 1] ** 2 + 2 * Math.min(6, 330 / Math.max(v[i - 1], 1)) * 3));
    gates.forEach((g) => (g.kmh = Math.round(v[Math.round((g.s / L) * (pts.length - 1))] * 3.6)));
    trap = gates.reduce((a, g, i) => (g.kmh >= gates[a].kmh ? i : a), 0);
  }

  // ---- behind the finish: room to brake
  const end = pts.at(-1);
  let run_ = 0, p = segAt(end)?.s, node = p?.b, seen = new Set();
  run_ = p ? Math.hypot(p.bx - end.x, p.bz - end.z) : 0;
  while (p && run_ < run.runout) { seen.add(p); const next = near(net.nodes[node].x, net.nodes[node].z).filter((s) => s.a === node && !seen.has(s)).sort((a, b) => turn(heading(a, true), heading(p, true)) - turn(heading(b, true), heading(p, true)))[0]; if (!next) break; run_ += next.len; p = next; node = next.b; }
  if (run_ < run.runout) say(run.id, `only ${Math.round(run_)} m of motorway behind the finish, ${run.runout} wanted`);
  // the way goes on behind the finish, so that the field brakes there and not before it
  const over_ = seen.size ? run_ - run.runout : 0, last = p, back = last ? Math.max(0, Math.min(1, 1 - Math.max(0, over_) / last.len)) : 0;
  const after = last ? [r1(last.ax + (last.bx - last.ax) * back), r1(last.az + (last.bz - last.az) * back)] : null;
  const beyond = after ? net.route(via.at(-1), { x: after[0], z: after[1] }, { for: 'car' }).points.map((q) => ({ x: q.x, z: q.z, y: q.y })) : [];
  const whole = beyond.length > 1 ? new Line([...corners, ...beyond], false) : line, runout_ = whole.length - L;
  if (runout_ < run.runout * 0.8 || runout_ > run.runout * 1.3) say(run.id, `the way behind the finish is ${Math.round(runout_)} m long, ${run.runout} wanted`);
  // the lanes along it: from how many metres on; left edge of the leftmost lane (metres right of the race line); how many; how wide
  const lanes = [];
  const spoilt = (at, side) => bad.some((b) => Math.abs(b.s - at) < 70 && Math.abs(b.side - side) < 1.5);
  const sets = whole.points.map((q, i) => {
    const c = across(q);
    if (c) while (c.lanes > 1 && spoilt(i * 3, c.from + c.laneWidth / 2)) { c.from += c.laneWidth; c.lanes--; }
    if (c) while (c.lanes > 1 && spoilt(i * 3, c.from + (c.lanes - 0.5) * c.laneWidth)) c.lanes--;
    return c;
  });
  steady(sets, spec.laneLeast ?? 120);
  sets.forEach((c, i) => {
    const was = lanes.at(-1);
    if (c && (!was || was[2] !== c.lanes || Math.abs(was[1] - c.from) > 0.4 || Math.abs(was[3] - c.laneWidth) > 0.15)) lanes.push([i * 3, r1(c.from), c.lanes, r2(c.laneWidth)]);
  });
  if (run.start.lane === 'right') { // the field stands in the right-hand lanes, clear of the shoulder's rail
    const c = across(at(0)); run.grid = c && { side: r2(c.from + (c.lanes - 0.5) * c.laneWidth), width: r1(c.right - c.left), lanes: c.lanes };
  }
  const tight = pts.reduce((a, b) => (b.radius < a.radius ? b : a));
  const { start, over, finish, runout, grid, ...own } = run;
  out.push({ ...own, via: via.map((v) => [v.x, v.z]), after, runout: Math.round(runout_), length: Math.round(L), step: r1(worst.step), hump: r1(worst.hump), bend: Math.round(tight.radius), streets: [...roads.keys()].filter((k) => k !== 'Verbindung'), class: 'motorway', size: 'wide', grid, lanes, gates, trap });
  console.log(`  ${Math.round(L)} m, ${[...roads].map(([k, v]) => `${k} ${Math.round(v)} m`).join(', ')}; race line up to ${widest.toFixed(1)} m beside the middle; step ${worst.step.toFixed(1)} cm, hump ${worst.hump.toFixed(1)} cm; tightest bend ${Math.round(tight.radius)} m at (${Math.round(tight.x)}, ${Math.round(tight.z)}); ${Math.round(run_)} m behind the finish`);
  for (const g of gates) console.log(`    gate ${String(g.s).padStart(5)} m  (${g.x}, ${g.y}, ${g.z})  ${g.width} m wide, ${g.lanes} lanes${g.kmh ? `, about ${g.kmh} km/h` : ''}${gates.indexOf(g) === trap ? '  <- TRAP' : ''}`);
}
writeFileSync(OUT, `[\n${out.map((c) => `  ${JSON.stringify(c)}`).join(',\n')}\n]\n`);
console.log(`${out.length} motorway races in ${OUT}, ${problems.length} faults`);
process.exit(problems.length ? 1 : 0);

/** Pieces of motorway round a point. */
function near(x, z) {
  near.cells ??= (() => { const c = new Map(); for (const s of net.segments) if (/^motorway/.test(s.road.class)) for (let i = Math.floor(Math.min(s.ax, s.bx) / 50) - 1; i <= Math.floor(Math.max(s.ax, s.bx) / 50) + 1; i++) for (let j = Math.floor(Math.min(s.az, s.bz) / 50) - 1; j <= Math.floor(Math.max(s.az, s.bz) / 50) + 1; j++) { const k = `${i},${j}`, l = c.get(k); if (l) l.push(s); else c.set(k, [s]); } return c; })();
  return near.cells.get(`${Math.floor(x / 50)},${Math.floor(z / 50)}`) ?? [];
}
