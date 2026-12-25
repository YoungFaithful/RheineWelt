// Counts the street kit's posts (signals, sign posts, lamps) that stand in a carriageway, over a whole joined
// world, with the kit's own placing code (src/world/dressing/tile-plan.ts, as the game's worker runs it).
//
//   node tools/posts/count.mjs --world <joined world> [--tiles <id,id,…>] [--out <file.json>]
//
// The joined world is the folder of links tools/mix_world.py makes, with the sign facts of tools/signs/facts.py
// in `signs/` if there are any. Nothing is written but `--out`. Counted per world part = the folder a tile's link leads to.
//
// Inside a carriageway = under some part of the post's foot (its solid body) there is, at the height the post
// stands on, a lane (`road_…`, `gutter_…`), a yard or service road (`drive_…`) or a track (`tram_…`, rails and
// their bed) in the exact triangles of `roads.glb` and `bridges.glb`; so the widths are those that are drawn.
// Where nothing at all is drawn at that height (a hole in the drawn street), the middle of the post counts as
// inside when it is within half the mapped width of a road for cars on the ground (CAR_ROAD in site.ts; no bridge, no tunnel).
// A lane more than 60 cm above or below (tunnel, bridge) does not count, nor one under a kerb, pavement or verge (island).
import { existsSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { alias, regionDir } from '../region.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const world = arg('world');
if (!world) throw new Error('--world <joined world> is missing');
const own = (p) => join(world, p);
const bytes = (p) => {
  const b = readFileSync(p);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
};
const json = (p) => JSON.parse(readFileSync(p, 'utf8'));

// only to read the TypeScript: it listens on no port
const vite = await createServer({ root, configFile: false, resolve: { alias: alias(root) }, appType: 'custom', logLevel: 'error', server: { middlewareMode: true, watch: null, hmr: false, ws: false }, optimizeDeps: { noDiscovery: true } });
const load = (p) => vite.ssrLoadModule(p);
const { TilePlanner, neighbourhood } = await load('/src/world/dressing/tile-plan.ts');
const { withSignModels } = await load('/src/world/dressing/place-signs.ts');
const { eachRoadTriangle, surfaceOf } = await load('/src/world/dressing/surface-map.ts');
const { rectPoint, rectSamples } = await load('/src/world/dressing/geometry.ts');
const { parseShrubs, parseTrees } = await load('/src/world/layers.ts');
const { RoadIndex } = await load('/src/world/lines.ts');
const { CAR_ROAD } = await load('/src/world/dressing/site.ts');
const { handOver } = await load('/src/world/barriers/plan.ts');
const market = await load('/src/world/market/plan.ts');

const m = json(own('manifest.json'));
const bridges = new Set((m.bridges?.tiles ?? []).filter((t) => t.model).map((t) => t.id));
const roads = new Set(m.roads.tiles);
const streetFiles = (id) => [...(roads.has(id) ? [own(`roads/${id}/roads.glb`)] : []), ...(bridges.has(id) ? [own(`bridges/${id}/bridges.glb`)] : [])];
const spot = ({ x, z }) => ({ x, z });
/** What src/world/dressing/worker.ts reads for a tile. */
const read = async (t) => {
  const has = (name) => name in t.files;
  const dir = `tiles/${t.id}`;
  const d = has('data.json') ? json(own(`${dir}/data.json`)) : {};
  const layer = {
    id: t.id, points: (d.points ?? []).filter((p) => !p.modelled), invented: has('furniture.json') ? json(own(`${dir}/furniture.json`)).points : [],
    barriers: d.barriers ?? [], roads: d.roads ?? [], buildings: d.buildings ?? [], areas: d.areas ?? [], water: d.water ?? [],
    trees: has('trees.bin') ? parseTrees(bytes(own(`${dir}/trees.bin`)), t.x0, t.z0).map(spot) : [],
    shrubs: has('shrubs.bin') ? parseShrubs(bytes(own(`${dir}/shrubs.bin`)), t.x0, t.z0).map(spot) : [],
  };
  const fences = own(`barriers/${t.id}.json`);
  return {
    layer: existsSync(fences) ? handOver(layer, json(fences)) : layer,
    heights: bytes(own(`${dir}/height.bin`)),
    solid: roads.has(t.id) ? bytes(own(`roads/${t.id}/collision.bin`)) : null,
    edges: roads.has(t.id) ? json(own(`roads/${t.id}/edges.json`)) : null,
    streets: streetFiles(t.id).map(bytes),
  };
};
const models = join(root, 'public/models');
const content = join(regionDir(root), 'content/places');
const kit = withSignModels(json(join(models, 'street/street.json')));
const signs = existsSync(own('signs/signs.json')) ? own('signs/signs.json') : join(models, 'signs/south/signs.json');
console.log(`sign facts: ${signs}`);
const places = readdirSync(content).filter((f) => f.endsWith('.json')).map((f) => json(join(content, f)));
const books = {
  keepFree: [...places.map((p) => ({ ax: p.x, az: p.z, bx: p.x, bz: p.z, r: 3.5 })), ...market.keepFree()],
  kit, cars: json(join(models, 'vehicles/parked.json')),
  signs: { faces: json(join(models, 'signs/signs.json')).faces, facts: json(signs), words: '' },
  // what is placed after the posts has no say in where they stand
  on: { plots: false, borders: false, wear: false, parked: false, graves: false },
};
/** The lines of the roads for cars in a tile and round it: those on the ground, and those below it (made to look as if on it). */
const linesRound = (t) => {
  const all = neighbourhood(m.tiles, t, m.tileSize).flatMap((o) => roadsOf(o.id)).filter((r) => CAR_ROAD.test(r.class) && !r.bridge && (r.layer ?? 0) <= 0);
  const low = (r) => r.tunnel || (r.layer ?? 0) < 0;
  return [new RoadIndex(all.filter((r) => !low(r))), new RoadIndex(all.filter(low).map((r) => ({ ...r, tunnel: false, layer: 0 })))];
};
const roadCache = new Map();
const roadsOf = (id) => {
  if (!roadCache.has(id)) roadCache.set(id, json(own(`tiles/${id}/data.json`)).roads ?? []);
  return roadCache.get(id);
};
const planner = new TilePlanner(m, read, Promise.resolve(m.bridges ? json(own('bridges/crossings.json')) : null), Promise.resolve(books));

const KINDS = [['signals', /^traffic-light/], ['lamps', /^lamp-/], ['sign posts', /^(sign-|stop-sign|board-sign|arm-sign|guidepost|hydrant-sign)/]];
const only = arg('tiles')?.split(',');
const tiles = m.tiles.filter((t) => !only || only.includes(t.id)).sort((a, b) => a.z0 - b.z0 || a.x0 - b.x0);
const posts = [];
const t0 = Date.now();
const seconds = () => Math.round((Date.now() - t0) / 1000);
for (const [n, t] of tiles.entries()) {
  const part = realpathSync(own(`tiles/${t.id}`)).split('/').at(-3);
  let lines = null;
  for (const o of (await planner.plan(t.id)).part.objects) {
    const kind = KINDS.find(([, r]) => r.test(o.model))?.[0];
    if (!kind) continue;
    const c = kit.models[o.model].collision;
    const [w, , d] = c.shape === 'cylinder' ? [2 * c.radius, 0, 2 * c.radius] : (c.size ?? [0.1, 0, 0.1]);
    const q = { x: o.x, z: o.z, hx: (w / 2) * (o.scaleX ?? 1), hz: d / 2, r: o.rotation };
    if (c.center) [q.x, q.z] = rectPoint(q, c.center[0] * (o.scaleX ?? 1), c.center[2]);
    // by the map: metres to the edge of the nearest carriageway, < 0 on it, for roads on the ground and for tunnels and ramps
    const [ground, below] = (lines ??= linesRound(t)).map((l) => l.clearance(o.x, o.z, 15));
    posts.push({ ground, below, id: o.id, tile: t.id, part, kind, model: o.model, x: o.x, y: o.y, z: o.z, feet: rectSamples(q, 0.1), under: [] });
  }
  if (n % 50 === 49) console.error(`${n + 1} of ${tiles.length} tiles, ${seconds()} s`);
}

// the triangles under the feet, each file read once
const CELL = 2;
const at = new Map();
for (const p of posts) {
  for (const [foot, [x, z]] of p.feet.entries()) {
    const k = `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
    if (!at.has(k)) at.set(k, []);
    at.get(k).push({ p, foot, x, z });
  }
}
for (const id of new Set(tiles.flatMap((t) => neighbourhood(m.tiles, t, m.tileSize).map((o) => o.id)))) {
  for (const f of streetFiles(id)) {
    eachRoadTriangle(bytes(f), (kind, t, h) => {
      const s = surfaceOf(kind);
      const [ax, az, bx, bz, cx, cz] = t;
      const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      if (!s || Math.abs(d) < 1e-6) return;
      for (let i = Math.floor(Math.min(ax, bx, cx) / CELL); i <= Math.floor(Math.max(ax, bx, cx) / CELL); i++) {
        for (let j = Math.floor(Math.min(az, bz, cz) / CELL); j <= Math.floor(Math.max(az, bz, cz) / CELL); j++) {
          for (const { p, foot, x, z } of at.get(`${i},${j}`) ?? []) {
            const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d;
            const w = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
            if (u >= 0 && w >= 0 && u + w <= 1) p.under.push({ foot, kind, s, y: u * h[0] + w * h[1] + (1 - u - w) * h[2] });
          }
        }
      }
    });
  }
}
await vite.close();

const LEVEL = 0.6;
const ROAD = { 1: 'lane', 2: 'yard', 7: 'track' };
const inside = [];
for (const p of posts) {
  const kinds = new Set();
  for (const foot of p.feet.keys()) {
    const here = p.under.filter((u) => u.foot === foot && Math.abs(u.y - p.y) < LEVEL);
    const road = here.filter((u) => ROAD[u.s]).sort((a, b) => b.y - a.y)[0];
    if (road && !here.some((u) => u.s >= 3 && u.s <= 5 && u.y > road.y + 0.02)) kinds.add(ROAD[road.s]);
  }
  // a hole in the drawing: on the mapped width of a road on the ground
  if (!kinds.size && p.ground !== null && p.ground < 0 && !p.under.some((u) => Math.abs(u.y - p.y) < LEVEL)) kinds.add('hole');
  p.on = ['lane', 'track', 'yard', 'hole'].find((k) => kinds.has(k));
  if (p.on) inside.push(p);
}
const table = {};
for (const p of posts) {
  const row = ((table[p.part] ??= {})[p.kind] ??= { posts: 0, inside: 0, lane: 0, track: 0, yard: 0, hole: 0 });
  row.posts++;
  if (!p.on) continue;
  row.inside++;
  row[p.on]++;
}
for (const [part, rows] of Object.entries(table)) {
  console.log(part);
  for (const [kind, r] of Object.entries(rows)) console.log(`  ${kind}: ${r.posts} posts, ${r.inside} inside a carriageway (lane ${r.lane}, track ${r.track}, yard ${r.yard}, hole ${r.hole})`);
}
console.log(`all: ${tiles.length} tiles, ${posts.length} posts, ${inside.length} inside; ${seconds()} s`);
if (arg('out')) writeFileSync(arg('out'), JSON.stringify({ table, posts: posts.map(({ feet, under, ...p }) => ({ ...p, under: [...new Set(under.map((u) => `${u.kind} ${(u.y - p.y).toFixed(1)}`))] })) }));
