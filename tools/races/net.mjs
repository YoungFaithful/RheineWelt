// The road network as the game builds it, what is wrong with each stretch, and which stretches a course may use.
import { writeFileSync } from 'node:fs';
import { bytes, has, json, size } from './game.mjs';
import { EVERY } from './ground.mjs';
import { regionDir } from '../region.mjs';

export const STREET = /^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street)/;
const CLOSED = new Set(['bollard', 'gate', 'lift_gate', 'block', 'cycle_barrier', 'log', 'turnstile']); // as tools/bake/full_area/blocked.py
export const LIMITS = { step: 8, hump: 10, edge: 60, width: 5.5 };

export function loadNet(world, ground, G, avoid, closed = [], cache = null, openTunnels = [], eased = null) { // `cache`: file for what driving every stretch once brought to light
 // `closed`: ways the world's own list closes, { id, x, z, why }; no course uses such a way at all
  const m = ground.m;
  const data = [], walls = [], field = new G.HeightField();
  for (const t of m.tiles) {
    const dir = `${world}/tiles/${t.id}`;
    data.push(json(`${dir}/data.json`));
    field.add({ x0: t.x0, z0: t.z0, size: m.tileSize, samples: m.samples, heights: new Float32Array(bytes(`${dir}/height.bin`)) });
    if (has(`${dir}/buildings_col.bin`)) walls.push(G.parseBuildingCollision(bytes(`${dir}/buildings_col.bin`)));
  }
  const lines = data.flatMap((d) => d.roads);
  const net = new G.RoadNetwork(lines, G.makeBlocked(data));
  net.readStructures(walls, field.groundAt);
  net.addSolids({ boxes: [], posts: [], bounds: field.bounds });
  // what meets at every node: the game keeps it packed away
  for (const n of net.nodes) n.edges = [];
  for (const seg of net.segments) { net.nodes[seg.a].edges.push({ seg, to: seg.b, forward: true }); net.nodes[seg.b].edges.push({ seg, to: seg.a, forward: false }); }

  // ---- closed by something of the map, and by the car-only barriers along the railway
  const near = new Map(); // 25 m cells of what may close a road
  const put = (x, z, o) => { const k = `${Math.floor(x / 25)},${Math.floor(z / 25)}`; const l = near.get(k); if (l) l.push(o); else near.set(k, [o]); };
  for (const p of data.flatMap((d) => d.points)) if (CLOSED.has(p.kind)) put(p.x, p.z, { x: p.x, z: p.z, why: p.kind });
  for (const r of lines) for (const b of r.blocked ?? []) put(b.x, b.z, { x: b.x, z: b.z, why: b.by, id: r.id });
  for (const c of closed) put(c.x, c.z, { ...c, near: 4 });
  const shutWays = new Set(closed.map((c) => c.id));
  const loops = [...json(`${regionDir('.')}/content/barriers.json`).map((b) => b.points), ...G.railBarriers(data.flatMap((d) => d.rails ?? []), lines)];
  for (const l of loops) for (let i = 0; i + 1 < l.length; i++) {
    const [[ax, az], [bx, bz]] = [l[i], l[i + 1]], n = Math.ceil(Math.hypot(bx - ax, bz - az) / 10) || 1;
    for (let k = 0; k < n; k++) put(ax + ((bx - ax) * (k + 0.5)) / n, az + ((bz - az) * (k + 0.5)) / n, { line: [ax, az, bx, bz], why: 'railway barrier' });
  }
  const dist = (s, x, z) => { const [dx, dz] = [s.bx - s.ax, s.bz - s.az], t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / (s.len * s.len))); return Math.hypot(s.ax + dx * t - x, s.az + dz * t - z); };
  const side = (px, pz, qx, qz, rx, rz) => (qx - px) * (rz - pz) - (qz - pz) * (rx - px) > 0;
  const cross = (s, [cx, cz, dx, dz]) => side(s.ax, s.az, s.bx, s.bz, cx, cz) !== side(s.ax, s.az, s.bx, s.bz, dx, dz) && side(cx, cz, dx, dz, s.ax, s.az) !== side(cx, cz, dx, dz, s.bx, s.bz);
  /** What closes a stretch, or null. */
  const shut = (s) => {
    for (let i = Math.floor(Math.min(s.ax, s.bx) / 25) - 1; i <= Math.floor(Math.max(s.ax, s.bx) / 25) + 1; i++) for (let j = Math.floor(Math.min(s.az, s.bz) / 25) - 1; j <= Math.floor(Math.max(s.az, s.bz) / 25) + 1; j++) {
      for (const o of near.get(`${i},${j}`) ?? []) if (o.line ? !s.road.bridge && !s.road.tunnel && cross(s, o.line) : (!o.id || o.id === s.road.id) && dist(s, o.x, o.z) < (o.near ?? 0.6)) return o.why;
    }
    return null;
  };

  // ---- each stretch driven once
  const byRoad = new Map();
  for (const s of net.segments) if (STREET.test(s.road.class) && s.cost.car[0] < Infinity) { const l = byRoad.get(s.road); if (l) l.push(s); else byRoad.set(s.road, [s]); }
  const sum = 'ramps are no steps, storeys:' + net.segments.length + ':' + Math.round(net.segments.reduce((n, s) => n + s.len + s.ax * 0.01, 0)), kept = cache && has(cache) ? json(cache) : null;
  // what a stretch looked like holds as long as the files of its square and of the squares round it stay the same
  const prints = Object.fromEntries(ground.m.tiles.map((t) => [t.id, ['tiles/ID/height.bin', 'tiles/ID/data.json', 'tiles/ID/buildings_col.bin', 'roads/ID/collision.bin', 'barriers/ID.json', 'bridges/ID/bridges.glb'].map((f) => size(`${ground.world}/${f.replace('ID', t.id)}`)).join()]));
  const stale = new Set(kept ? Object.keys(prints).filter((id) => kept.prints?.[id] !== prints[id]) : []), of = (v) => Math.floor(v / ground.m.tileSize);
  const old = (s) => { for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if (stale.has(`${of(s.ax) + i}_${of(s.az) + j}`)) return true; return false; };
  const save = (whole) => writeFileSync(cache, JSON.stringify({ sum, whole, prints, looks: net.segments.flatMap((s, i) => (s.look ? [[i, s.look]] : [])) }));
  if (kept?.sum === sum) for (const [i, look] of kept.looks) if (!old(net.segments[i])) net.segments[i].look = look;
  if (stale.size) console.log(`squares changed since the last look: ${stale.size}`);
  const t0 = Date.now(), most = Number(process.env.LOOK_SECONDS ?? Infinity) * 1000; // then it saves what it has and stops with code 3: call again
  if (kept?.sum !== sum || kept.whole === false || stale.size) for (const [, segs] of byRoad) {
    if (segs.every((s) => s.look)) continue;
    if (cache && Date.now() - t0 > most) { save(false); console.log('streets not all looked at yet'); process.exit(3); }
    const pts = [{ x: segs[0].ax, z: segs[0].az, y: segs[0].deck?.[0] ?? null }, ...segs.map((s) => ({ x: s.bx, z: s.bz, y: s.deck?.at(-1) ?? null }))];
    let line = ground.drive(pts);
    if (line.some((p) => p.step > LIMITS.step || p.hump > LIMITS.hump || p.hit)) { // a way that begins on a deck, or in one tube over the other: the storey on which it is clean
      const faults = (l) => l.filter((p) => p.step > LIMITS.step || p.hump > LIMITS.hump || p.hit).length;
      for (const y of ground.floors(pts[0].x, pts[0].z)) {
        const other = ground.drive([{ ...pts[0], y }, ...pts.slice(1)]);
        if (faults(other) < faults(line)) line = other;
      }
    }
    let at = 0;
    for (const s of segs) {
      const own = line.slice(Math.floor(at / EVERY), Math.max(Math.floor(at / EVERY) + 1, Math.ceil((at + s.len) / EVERY)));
      at += s.len;
      const worst = (k) => own.reduce((a, p) => Math.max(a, p[k]), 0), least = (k) => own.reduce((a, p) => Math.min(a, p[k]), Infinity);
      s.look = { step: worst('step'), hump: worst('hump'), lane: least('lane'), free: least('free'), hit: own.find((p) => p.hit)?.hit ?? null };
    }
  }
  if (cache && (kept?.sum !== sum || kept.whole === false || stale.size)) save(true);
  const soft = (s) => eased?.ways.includes(s.road.id); // a little more is let by there; the check looks at what the course's own line meets
  const tried = (s) => eased?.tried?.includes(s.road.id); // searched although the middle has a fault: the check of the driven line, with the usual limits, decides
  const surveyed = [...byRoad.values()].flat();
  for (const s of surveyed) {
    const [mx, mz] = [(s.ax + s.bx) / 2, (s.az + s.bz) / 2];
    const why = s.walled ? 'wall across' : s.road.tunnel && s.len > 0 && !s.road.passage && !openTunnels.includes(s.road.name) && !openTunnels.includes(s.road.id) ? 'tunnel' : shutWays.has(s.road.id) ? 'on the list of closed ways' : shut(s) ?? avoid.find((a) => dist(s, a.x, a.z) < a.r)?.why
      ?? (atEdge(ground, s.ax, s.az) || atEdge(ground, mx, mz) || atEdge(ground, s.bx, s.bz) ? 'edge of the world' : null)
      ?? (tried(s) && !s.look.hit && s.look.step < 15 ? null : s.look.step > (soft(s) ? eased.step : LIMITS.step) ? 'step' : s.look.hump > LIMITS.hump * (soft(s) ? 1.3 : 1) ? 'hump' : s.look.hit ? 'solid in the lane' : null)
      ?? (s.road.access === 'private' ? 'private' : null);
    s.bad = why;
    Object.assign(s, sizeOf(s));
  }
  return { net, data, surveyed, shut };
}

/**
 * How big a road is: `main` (trunk to tertiary), `way` lanes in one direction (null where the map does not say), `wide` (two
 * lanes in the direction driven, or 7.5 m free), and `cost`, how much dearer than a wide main road a way over it is held.
 */
function sizeOf(s) {
  const r = s.road, main = /^(trunk|primary|secondary|tertiary)$/.test(r.class), way = r.lanes ? (r.oneway ? r.lanes : Math.max(1, Math.floor(r.lanes / 2))) : null;
  const wide = way >= 2 || s.look.free >= 7.5, calm = r.maxspeed && r.maxspeed <= 30;
  return { main, way, wide, dear: (main ? (wide ? 1 : 1.5) : /^(residential|living)/.test(r.class) ? 4 : 2.5) * (calm ? 1.3 : 1) * (!wide && s.look.free < 6.5 ? 1.3 : 1) };
}

export function atEdge(ground, x, z, r = LIMITS.edge) {
  for (let k = 0; k < 8; k++) if (!ground.built(x + r * Math.cos((k * Math.PI) / 4), z + r * Math.sin((k * Math.PI) / 4))) return true;
  return false;
}
