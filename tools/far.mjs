// Surveys a joined world for loading by distance and writes the folder `far/` (src/world/far.ts):
// road facts, a coarse ground and the map data of the whole city, and per tile what is in the way beside the roads.
//
//   node tools/far.mjs --world <joined world> [--out <folder>]
//
// Writes `far/` and the manifest with the entry `far` into `--out`, or without it into the joined world
// itself (tools/mix_world.py makes a folder of links with a manifest of its own, so nothing of the baked
// worlds is touched). Run it again whenever a tile, its streets or its houses change; a world without
// `far/` works, but starts slower.
import { existsSync, lstatSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { alias } from './region.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 && process.argv[i + 1] ? resolve(process.argv[i + 1]) : null;
};
const world = arg('world');
if (!world) throw new Error('--world <joined world> is missing');
const out = arg('out') ?? world;
const dir = join(out, 'far');
const target = join(out, 'manifest.json');
for (const p of [dir, target]) if (lstatSync(p, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error(`${p} is a link into another world: nothing written`);
const file = (p) => {
  const b = readFileSync(join(world, p));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
};
const vite = await createServer({ root, configFile: false, resolve: { alias: alias(root) }, appType: 'custom', logLevel: 'error', server: { middlewareMode: true, watch: null, hmr: false, ws: false }, optimizeDeps: { noDiscovery: true } });
const { surveyWorld, packFar, slimMap, FAR_VERSION } = await vite.ssrLoadModule('/src/world/far.ts');
const { parseBuildingCollision } = await vite.ssrLoadModule('/src/world/heightgrid.ts');

const m = JSON.parse(readFileSync(join(world, 'manifest.json'), 'utf8'));
const entry = new Map(m.tiles.map((t) => [t.id, t]));
const load = async (id) => {
  const t = entry.get(id);
  return {
    id, x0: t.x0, z0: t.z0,
    data: 'data.json' in t.files ? JSON.parse(readFileSync(join(world, 'tiles', id, 'data.json'), 'utf8')) : null,
    heights: { x0: t.x0, z0: t.z0, size: m.tileSize, samples: m.samples, heights: new Float32Array(file(`tiles/${id}/height.bin`)) },
    walls: 'buildings_col.bin' in t.files ? parseBuildingCollision(file(`tiles/${id}/buildings_col.bin`)) : null,
  };
};
if (existsSync(dir)) rmSync(dir, { recursive: true });
mkdirSync(dir, { recursive: true });
const t0 = Date.now();
const tiles = [];
let bytes = 0;
const write = (name, data) => {
  writeFileSync(join(dir, name), data);
  bytes += data.length;
};
for await (const { ways, ...t } of surveyWorld(m.tiles, m.tileSize, load)) {
  write(`${t.id}.bin`, ways);
  tiles.push(t);
}
const AT_ONCE = 100; // tiles in a file of map data
let maps = 0;
for (let k = 0; k < m.tiles.length; k += AT_ONCE) {
  const part = m.tiles.slice(k, k + AT_ONCE).filter((t) => 'data.json' in t.files);
  write(`map-${maps++}.json`, Buffer.from(JSON.stringify(Object.fromEntries(part.map((t) => [t.id, slimMap(JSON.parse(readFileSync(join(world, 'tiles', t.id, 'data.json'), 'utf8')))])))));
}
for (const [name, data] of Object.entries(packFar(tiles))) write(name, data);
writeFileSync(target, JSON.stringify({ ...m, far: { path: 'far', version: FAR_VERSION, tiles: tiles.map((t) => t.id), maps, bytes } }));
console.log(`far: ${tiles.length} tiles, ${(bytes / 1e6).toFixed(1)} MB in ${dir}, ${((Date.now() - t0) / 1000).toFixed(1)} s, ${Math.round(process.memoryUsage().rss / 1e6)} MB of memory at the end`);
await vite.close();
