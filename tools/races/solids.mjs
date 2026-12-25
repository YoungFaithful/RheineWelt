// What stands in the way besides houses and kerbs, tile by tile as the game puts it there: fences and guard rails, trunks and
// hedges, boulders, and the street kit with its signs, bollards and parked cars. One file per tile in the work folder; a tile
// whose files (and neighbours) did not change is not planned again.
//   node tools/races/solids.mjs <world> <work folder>
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { bytes, gameModules, has, json, size } from './game.mjs';

const [world, work, seconds = Infinity, only] = process.argv.slice(2); // only = motorway: just the squares a motorway runs through, and those round them; // after so many seconds it stops with code 3 and goes on where it was when called again
const m = json(`${world}/manifest.json`);
const G = await gameModules(work, ['/src/world/heightgrid.ts', '/src/world/raised.ts', '/src/world/layers.ts', '/src/world/furniture.ts', '/src/world/vegetation/plant.ts', '/src/world/barriers/plan.ts', '/src/world/dressing/plan.ts', '/src/world/dressing/place-signs.ts', '/src/world/dressing/tile-plan.ts']);
const out = `${work}/solids`;
mkdirSync(out, { recursive: true });
const BATCH = 300;
const book = (p) => json(`public/models/${p}`);
const books = {
  keepFree: [], kit: G.withSignModels(book('street/street.json')), cars: book('vehicles/parked.json'),
  signs: { faces: book('signs/signs.json').faces, facts: book('signs/south/signs.json'), words: '' },
  on: { plots: true, borders: false, wear: false, parked: true },
};
const files = (t) => ['height.bin', 'data.json', 'furniture.json', 'trees.bin', 'shrubs.bin'].map((f) => `${world}/tiles/${t.id}/${f}`)
  .concat([`${world}/roads/${t.id}/collision.bin`, `${world}/roads/${t.id}/edges.json`, `${world}/roads/${t.id}/roads.glb`, `${world}/bridges/${t.id}/bridges.glb`, `${world}/barriers/${t.id}.json`, `${world}/roadside/${t.id}.json`]);
const sizes = new Map(m.tiles.map((t) => [t.id, files(t).map(size).join()]));
const round = (t) => G.neighbourhood(m.tiles, t, m.tileSize);
const key = (t) => createHash('md5').update(round(t).map((o) => o.id + sizes.get(o.id)).join('|')).digest('hex');
const planned = (t) => has(`${world}/roads/${t.id}/collision.bin`); // the others: plants, boulders and fences only
const fast = only === 'motorway' ? new Set(m.tiles.filter((t) => json(`${world}/tiles/${t.id}/data.json`).roads?.some((q) => /^motorway/.test(q.class))).map((t) => t.id)) : null;
const todo = m.tiles.filter((t) => !fast || round(t).some((o) => fast.has(o.id))).filter((t) => !existsSync(`${out}/${t.id}.json`) || JSON.parse(readFileSync(`${out}/${t.id}.json`, 'utf8')).key !== key(t));
console.log(`solids: ${todo.length} of ${m.tiles.length} tiles to plan`);
if (!todo.length) process.exit(0);
const rest = todo.splice(BATCH).length; // the others at the next call: a whole city at once does not fit into memory

const wanted = new Map(todo.flatMap(round).map((t) => [t.id, t]));
const field = new G.HeightField();
const raised = new G.RaisedGround();
const layers = [];
const barriers = new Map();
for (const t of wanted.values()) {
  const d = json(`${world}/tiles/${t.id}/data.json`);
  field.add({ x0: t.x0, z0: t.z0, size: m.tileSize, samples: m.samples, heights: new Float32Array(bytes(`${world}/tiles/${t.id}/height.bin`)) });
  if (has(`${world}/roads/${t.id}/collision.bin`)) raised.add(G.parseBuildingCollision(bytes(`${world}/roads/${t.id}/collision.bin`))); // a square of the motorway part has no kerbs of its own
  const l = {
    id: t.id, x0: t.x0, z0: t.z0, buildings: d.buildings ?? [], roads: d.roads ?? [], barriers: d.barriers ?? [], areas: d.areas ?? [],
    points: (d.points ?? []).filter((p) => !p.modelled), invented: json(`${world}/tiles/${t.id}/furniture.json`).points ?? [],
    trees: G.parseTrees(bytes(`${world}/tiles/${t.id}/trees.bin`), t.x0, t.z0), shrubs: G.parseShrubs(bytes(`${world}/tiles/${t.id}/shrubs.bin`), t.x0, t.z0), species: t.treeSpecies ?? [],
  };
  const f = `${world}/barriers/${t.id}.json`;
  if (has(f)) barriers.set(t.id, json(f));
  layers.push(barriers.has(t.id) ? G.handOver(l, barriers.get(t.id)) : l);
}
const standAt = (x, z) => { const g = field.groundAt(x, z); return g === null ? null : Math.max(g, raised.topAt(x, z) ?? g); };
const planted = G.plantWorld(layers, json('public/vegetation/manifest.json'), field.groundAt, () => 0);
const furniture = G.placeFurniture(layers.map((l) => ({ ...l, points: l.points.filter((p) => p.kind === 'boulder'), invented: [], barriers: [] })), standAt, []);
const layerOf = new Map(layers.map((l) => [l.id, l]));
const planner = new G.TilePlanner(m, async (t) => ({
  layer: layerOf.get(t.id),
  heights: bytes(`${world}/tiles/${t.id}/height.bin`), solid: planned(t) ? bytes(`${world}/roads/${t.id}/collision.bin`) : null, edges: has(`${world}/roads/${t.id}/edges.json`) ? json(`${world}/roads/${t.id}/edges.json`) : null,
  streets: [`${world}/roads/${t.id}/roads.glb`, `${world}/bridges/${t.id}/bridges.glb`].filter(has).map(bytes),
}), Promise.resolve(has(`${world}/bridges/crossings.json`) ? json(`${world}/bridges/crossings.json`) : null), Promise.resolve(books));

const r2 = (v) => Math.round(v * 100) / 100;
const t0 = Date.now();
for (const [n, t] of todo.entries()) {
  if (Date.now() - t0 > seconds * 1000) { console.log(`  ${todo.length - n + rest} tiles left`); process.exit(3); }
  /** [x, z, y0, y1, hx, hz, rotation, what]; hz = 0: a round thing of radius hx. */
  const list = [];
  const box = (b, what) => list.push([r2(b.x), r2(b.z), r2(b.y0), r2(b.y1), r2(b.hx), r2(b.hz), Math.round(b.rotation * 1e4) / 1e4, what]);
  const post = (p, what) => list.push([r2(p.x), r2(p.z), r2(p.y0), r2(p.y1), r2(p.radius), 0, 0, what]);
  const own = (l) => l.tiles.find((q) => q.id === t.id);
  for (const [src, what] of [[own(planted), 'plant'], [own(furniture), 'boulder'], [barriers.has(t.id) ? G.planBarriers(barriers.get(t.id), standAt) : null, 'fence']]) {
    for (const p of src?.posts ?? []) post(p, what);
    for (const b of src?.boxes ?? []) box(b, b.sort ?? what);
  }
  for (const g of has(`${world}/roadside/${t.id}.json`) ? json(`${world}/roadside/${t.id}.json`).guard ?? [] : []) { // the motorway's guard rails: x, y, z and the way across, point after point
    for (let i = 0; i + 9 < g.length; i += 5) {
      const [ax, ay, az, , , bx, by, bz] = g.slice(i, i + 8), n = Math.hypot(bx - ax, bz - az);
      if (n > 0.01) box({ x: (ax + bx) / 2, z: (az + bz) / 2, y0: Math.min(ay, by) - 0.1, y1: Math.max(ay, by) + 0.8, hx: n / 2, hz: 0.15, rotation: Math.atan2(az - bz, bx - ax) }, 'guard');
    }
  }
  const { part } = planned(t) ? await planner.plan(t.id) : {};
  for (const o of part ? G.collisionOf(part, books.kit, books.cars) : []) {
    if (o.shape.kind === 'cylinder') post({ x: o.x, z: o.z, y0: o.y, y1: o.y + o.shape.height, radius: o.shape.radius }, o.model);
    else {
      const [hx, hy, hz] = o.shape.half, [cx, cy, cz] = o.shape.centre, [c, s] = [Math.cos(o.rotation), Math.sin(o.rotation)];
      box({ x: o.x + cx * c + cz * s, z: o.z - cx * s + cz * c, y0: o.y + cy - hy, y1: o.y + cy + hy, hx, hz, rotation: o.rotation }, o.model);
    }
  }
  writeFileSync(`${out}/${t.id}.json`, JSON.stringify({ key: key(t), list }));
  if (n % 10 === 9) console.log(`  ${n + 1} tiles, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}
if (rest) { console.log(`  ${rest} tiles left`); process.exit(3); }
