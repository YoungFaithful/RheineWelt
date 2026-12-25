// What the game's road net makes of the road tunnels: the height it gives every tunnel road against the floor the tunnel was built with,
// walls across, room above. Reads the files of a (joined) world and runs the game's own code; no browser.
//   node tools/bake/full_area/tunnel_net.mjs <world> <crossings.json> <cache folder> [out.json] [x0 z0 x1 z1]
import { writeFileSync } from 'node:fs';
import { bytes, gameModules, has, json } from '../../races/game.mjs';

const [world, crossings, cache, out, ...box] = process.argv.slice(2);
const G = await gameModules(cache, ['/src/world/heightgrid.ts', '/src/world/roads.ts']);
const [x0, z0, x1, z1] = box.length ? box.map(Number) : [-1e9, -1e9, 1e9, 1e9];
const m = json(`${world}/manifest.json`);
const field = new G.HeightField(), data = [], walls = [];
for (const t of m.tiles) {
  if (t.x0 + 500 < x0 || t.x0 > x1 || t.z0 + 500 < z0 || t.z0 > z1) continue;
  const d = `${world}/tiles/${t.id}`;
  field.add({ x0: t.x0, z0: t.z0, size: m.tileSize, samples: m.samples, heights: new Float32Array(bytes(`${d}/height.bin`)) });
  data.push(json(`${d}/data.json`));
  if (has(`${d}/buildings_col.bin`)) walls.push(G.parseBuildingCollision(bytes(`${d}/buildings_col.bin`)));
}
const cover = json(crossings);
const net = new G.RoadNetwork(data.flatMap((d) => d.roads), G.makeBlocked(data));
net.readStructures(walls, field.groundAt, cover.tubes ?? []);
const floor = new Map(cover.tubes.map((t) => [t.way, t.line]));
/** Height of a tube's recorded floor at a point. */
const at = (l, x, z) => {
  let best = [1e9, 0];
  for (let i = 0; i + 1 < l.length; i++) {
    const [a, b] = [l[i], l[i + 1]], [dx, dz] = [b[0] - a[0], b[2] - a[2]], k = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[2]) * dz) / (dx * dx + dz * dz || 1)));
    const d = Math.hypot(a[0] + dx * k - x, a[2] + dz * k - z);
    if (d < best[0]) best = [d, a[1] + (b[1] - a[1]) * k];
  }
  return best;
};
const rows = [];
for (const s of net.segments) {
  const l = floor.get(s.road.id);
  if (!l) continue;
  const n = s.deck ? s.deck.length - 1 : Math.max(1, Math.ceil(s.len / 4));
  let worst = [0, 0, 0, 0];
  for (let k = 0; k <= n; k++) {
    const x = s.ax + ((s.bx - s.ax) * k) / n, z = s.az + ((s.bz - s.az) * k) / n, y = s.deck?.[k] ?? field.groundAt(x, z), [d, f] = at(l, x, z);
    if (d < 3 && Math.abs(y - f) > Math.abs(worst[0])) worst = [y - f, x, z, f];
  }
  rows.push({ id: s.road.id, name: s.road.name, nth: s.nth, len: s.len, walled: s.walled, room: s.clearance, off: worst });
}
const by = new Map();
for (const r of rows) by.set(r.id, [...(by.get(r.id) ?? []), r]);
let [bad, walled] = [0, 0];
for (const [id, l] of by) {
  const w = l.reduce((a, b) => (Math.abs(b.off[0]) > Math.abs(a.off[0]) ? b : a)), across = l.filter((r) => r.walled);
  bad += l.filter((r) => Math.abs(r.off[0]) > 0.5).reduce((n, r) => n + r.len, 0); walled += across.length;
  if (Math.abs(w.off[0]) > 0.5 || across.length) console.log(id, l[0].name ?? '', Math.round(l.reduce((n, r) => n + r.len, 0)), 'm | wrong height', w.off.map((v) => +v.toFixed(1)).join(' '), 'on', Math.round(l.filter((r) => Math.abs(r.off[0]) > 0.5).reduce((n, r) => n + r.len, 0)), 'm | wall across', across.length, 'of', l.length, 'pieces');
}
console.log(`${by.size} tunnel roads; ${Math.round(bad)} m at a wrong height, ${walled} pieces with a wall across`);
if (out) {
  // everything another version of the net can be compared with: every stretch, and routes between places drawn once and for all
  const stretches = net.segments.map((s) => [s.road.id, s.nth, s.walled ? 1 : 0, s.clearance === Infinity ? null : +s.clearance.toFixed(3), s.deck?.map((y) => y && +y.toFixed(3)) ?? null, s.road.tunnel ? 1 : 0]);
  let seed = 7;
  const draw = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return Math.floor((seed / 0x80000000) * n); };
  const open = net.segments.filter((s) => ['residential', 'tertiary', 'secondary', 'primary', 'trunk'].includes(s.road.class) && !s.road.tunnel && !s.road.bridge && s.len > 10);
  const routes = Array.from({ length: 400 }, (_, i) => {
    const [a, b] = [open[draw(open.length)], open[draw(open.length)]], use = i % 4 === 3 ? 'foot' : 'car';
    const r = net.route({ x: (a.ax + a.bx) / 2, z: (a.az + a.bz) / 2 }, { x: (b.ax + b.bx) / 2, z: (b.az + b.bz) / 2 }, { for: use });
    return [use, r.points?.length ?? 0, r];
  });
  writeFileSync(out, JSON.stringify({ stretches, routes }));
}
process.exit(0);
