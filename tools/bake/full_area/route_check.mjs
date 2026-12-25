// Does the game's own route finder get everywhere by car? node tools/bake/full_area/route_check.mjs <world> [pairs] [--to x,z ...]
// Reports car roads with a wall or posts across them, pieces of the network that hang apart, roads that can only be
// reached against a one-way, and random pairs of places without a way. Exit 1 with faults. No browser, no port.
import { readFileSync, existsSync } from 'node:fs';
import { createServer } from 'vite';
import { alias } from '../../region.mjs';

const [world, ...rest] = process.argv.slice(2);
const pairs = Number(rest.find((a) => /^\d+$/.test(a)) ?? 300);
const goals = rest.filter((a) => /^-?[\d.]+,-?[\d.]+$/.test(a)).map((a) => a.split(',').map(Number));
const vite = await createServer({ configFile: false, root: process.cwd(), resolve: { alias: alias(process.cwd()) }, server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } });
const { RoadNetwork, makeBlocked } = await vite.ssrLoadModule('/src/world/roads.ts');
const { parseBuildingCollision } = await vite.ssrLoadModule('/src/world/heightgrid.ts');
const m = JSON.parse(readFileSync(`${world}/manifest.json`, 'utf8'));
const tiles = m.roads ? m.roads.tiles : m.tiles.map((t) => t.id);
const buf = (f) => { const b = readFileSync(f); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
const data = [], solids = [], heights = new Map();
for (const t of tiles) {
  if (!existsSync(`${world}/tiles/${t}/data.json`)) continue;
  data.push(JSON.parse(readFileSync(`${world}/tiles/${t}/data.json`, 'utf8')));
  heights.set(t, new Float32Array(buf(`${world}/tiles/${t}/height.bin`)));
  for (const f of [`${world}/tiles/${t}/buildings_col.bin`, `${world}/roads/${t}/collision.bin`]) if (existsSync(f)) solids.push(parseBuildingCollision(buf(f)));
}
const ground = (x, z) => {
  const h = heights.get(`${Math.floor(x / 500)}_${Math.floor(z / 500)}`);
  if (!h) return null;
  const u = (x - Math.floor(x / 500) * 500) / 2, v = (z - Math.floor(z / 500) * 500) / 2;
  const i = Math.min(Math.floor(u), 249), j = Math.min(Math.floor(v), 249), a = u - i, b = v - j;
  const [p, r, s, w] = [h[j * 251 + i], h[j * 251 + i + 1], h[j * 251 + 251 + i], h[j * 251 + 252 + i]];
  return a + b <= 1 ? p + (r - p) * a + (s - p) * b : w + (s - w) * (1 - a) + (r - w) * (1 - b);
};
const net = new RoadNetwork(data.flatMap((d) => d.roads), makeBlocked(data));
net.readStructures(solids, ground);
await vite.close();

const MAIN = /^(motorway|trunk|primary|secondary|tertiary|residential|unclassified|living_street)/;
const nm = (s) => `${s.road.class} ${s.road.name ?? s.road.ref ?? ''} (${s.ax.toFixed(0)}, ${s.az.toFixed(0)})`;
const car = net.segments.filter((s) => s.cost.car[0] < Infinity || s.cost.car[1] < Infinity);
const open = car.filter((s) => !s.walled);
let faults = 0;
const list = (title, a, n = 40) => { faults += a.length; console.log(`${title}: ${a.length}`); for (const x of [...new Set(a)].slice(0, n)) console.log('   ' + x); };
list('streets with a wall across', car.filter((s) => s.walled && MAIN.test(s.road.class)).map(nm));
console.log(`service ways and tracks with a wall across: ${car.filter((s) => s.walled && !MAIN.test(s.road.class)).length}`);

const reach = (from, dir) => { // legal directions only
  const seen = new Uint8Array(net.nodes.length), todo = [from]; seen[from] = 1;
  while (todo.length) for (const e of net.nodes[todo.pop()].edges) {
    const legal = e.seg.cost.car[(e.forward ? 0 : 1) ^ dir];
    if (e.seg.walled || !(legal < 100) || seen[e.to]) continue;
    seen[e.to] = 1; todo.push(e.to);
  }
  return seen;
};
let out, back, best = 0;
for (let k = 0; k < 12; k++) { // the seed that sees most
  const n = open[Math.floor((k + 0.5) / 12 * open.length)].a, a = reach(n, 0), b = reach(n, 1);
  let c = 0; for (let i = 0; i < a.length; i++) c += a[i] & b[i];
  if (c > best) [best, out, back] = [c, a, b];
}
const inner = (s) => out[s.a] && back[s.a] && out[s.b] && back[s.b];
const metres = (a) => (a.reduce((n, s) => n + s.len, 0) / 1000).toFixed(1);
const cut = open.filter((s) => MAIN.test(s.road.class) && !inner(s));
console.log(`car roads ${metres(open)} km, of it joined both ways and legally ${metres(open.filter(inner))} km; streets not joined ${metres(cut)} km`);
const by = new Map(); for (const s of cut) { const k = `${s.road.class} ${s.road.name ?? s.road.ref ?? ''}`; const v = by.get(k) ?? { len: 0, s }; v.len += s.len; by.set(k, v); }
for (const [k, v] of [...by].sort((a, b) => b[1].len - a[1].len).slice(0, 25)) console.log(`   ${v.len.toFixed(0)} m ${k} at (${v.s.ax.toFixed(0)}, ${v.s.az.toFixed(0)}) ${out[v.s.a] ? 'way in' : 'no way in'}, ${back[v.s.a] ? 'way out' : 'no way out'}`);

let seed = 7; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const streets = open.filter((s) => MAIN.test(s.road.class) && s.len > 5), bad = [];
const against = (r) => { let n = 0; for (const p of r.parts) if (p.profile === 'car') for (let i = 1; i < p.points.length; i++) { const [a, b] = [p.points[i - 1], p.points[i]], q = net.nearestRoad((a.x + b.x) / 2, (a.z + b.z) / 2, { for: 'car', maxDistance: 1 }); if (q?.road?.oneway) { const l = q.road.line; let k = 0, d = Infinity; for (let j = 0; j + 3 < l.length; j += 2) { const e = Math.hypot((l[j] + l[j + 2]) / 2 - a.x, (l[j + 1] + l[j + 3]) / 2 - a.z); if (e < d) [d, k] = [e, j]; } if ((l[k + 2] - l[k]) * (b.x - a.x) + (l[k + 3] - l[k + 1]) * (b.z - a.z) < 0) n += Math.hypot(b.x - a.x, b.z - a.z); } } return n; };
const check = (a, b, what) => {
  const r = net.route(a, b, { for: 'car' }), d = Math.hypot(a.x - b.x, a.z - b.z), walk = r.parts.filter((p) => p.profile === 'walk' && !p.across).reduce((n, p) => n + p.length, 0);
  const wrong = against(r), why = r.endGap > 40 ? `ends ${r.endGap.toFixed(0)} m off` : walk > 40 ? `${walk.toFixed(0)} m on foot` : wrong > 30 ? `${wrong.toFixed(0)} m against a one-way` : r.length > 4 * d + 500 ? `detour ${r.length.toFixed(0)} for ${d.toFixed(0)} m` : '';
  return why && `${what ?? ''} (${a.x.toFixed(0)}, ${a.z.toFixed(0)}) -> (${b.x.toFixed(0)}, ${b.z.toFixed(0)}): ${why}`;
};
const mid = (s) => ({ x: (s.ax + s.bx) / 2, z: (s.az + s.bz) / 2 });
for (let n = 0; n < pairs;) {
  const [s, e] = [streets[Math.floor(rnd() * streets.length)], streets[Math.floor(rnd() * streets.length)]], [a, b] = [mid(s), mid(e)];
  if (Math.hypot(a.x - b.x, a.z - b.z) < 1000) continue;
  n++;
  const f = check(a, b); if (f) bad.push(`${f}   [${nm(s)} -> ${nm(e)}]`);
}
list(`${pairs} random pairs at least 1 km apart, without a proper way`, bad);
for (const [x, z] of goals) {
  const f = streets.filter((_, i) => i % Math.ceil(streets.length / 20) === 0).flatMap((s) => [check(mid(s), { x, z }, 'to'), check({ x, z }, mid(s), 'from')]).filter(Boolean);
  list(`place (${x}, ${z}): 20 places there and back, without a proper way`, f, 6);
}
process.exit(faults ? 1 : 0);
