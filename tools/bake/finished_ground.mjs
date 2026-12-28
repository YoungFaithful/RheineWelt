// Works out mended pavements, garage drives and tidied ground of a finished world once, with the game's own code, and writes them
// into a folder of their own, so that no player's browser has to (docs/dev/baked-ground.md). The world is only read.
//
//   node tools/bake/finished_ground.mjs --world <finished world> --out <new folder> [--tiles=0_-1,0_-2] [--jobs=3]
//   node tools/bake/finished_ground.mjs --world <finished world> --out <the folder> --check [--tiles=0_-1]
//
// Run it again to go on after a stop. Every tile is read back with the game's reader and compared; one that differs, or whose
// files are not all there, is not written and the program ends with 1. `--check`: has a file of the world changed since, and do
// the tiles named still come out the same?
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { gzipSync, inflateSync } from 'node:zlib';
import { createServer } from 'vite';
import { alias } from '../region.mjs';

const { values: o } = parseArgs({ options: { world: { type: 'string' }, out: { type: 'string' }, tiles: { type: 'string' }, jobs: { type: 'string', default: '1' }, check: { type: 'boolean', default: false }, part: { type: 'string' } } });
const stop = (why) => {
  console.error(why);
  process.exit(1);
};
if (!o.world || !o.out) stop('needs --world <finished world> and --out <folder>');
const [world, out] = [realpathSync(o.world), resolve(o.out)];
if (`${out}${sep}`.startsWith(`${world}${sep}`)) stop('--out lies in the world, which is only read');
const json = (path) => JSON.parse(readFileSync(path, 'utf8'));
const manifest = json(join(world, 'manifest.json'));
if (!manifest.houses || !manifest.roads || manifest.tileSize !== 500) stop('this world has no detailed houses or streets, or other tiles');

// ---- the game's code, with files instead of a server
const root = fileURLToPath(new URL('../../', import.meta.url));
const vite = await createServer({ root, configFile: false, resolve: { alias: alias(root) }, server: { middlewareMode: true, hmr: false, ws: false, watch: null }, optimizeDeps: { noDiscovery: true }, appType: 'custom', logLevel: 'error' });
const load = (path) => vite.ssrLoadModule(path);
const [{ planTile, questionOf }, { FORMAT, RULES, worldSum }, { packGround }, { packStreets }, { open }] = await Promise.all(
  ['/src/world/tiles/plan.ts', '/src/world/finished/index.ts', '/src/world/finished/ground.ts', '/src/world/finished/streets.ts', '/src/world/mend/glb.ts'].map(load),
);
/** What went wrong with the tile in work: the game goes on without a file that is missing, here that must not pass. */
let faults = [];
globalThis.fetch = async (url) => {
  try {
    return new Response(readFileSync(String(url)));
  } catch {
    faults.push(`${url} is missing`);
    return new Response('', { status: 404 });
  }
};
console.warn = (...a) => void faults.push(a.map(String).join(' '));

/** The grey values of a `surface.png`: 8 bits, not interlaced. */
async function classesOf(path) {
  const b = readFileSync(path);
  const data = [];
  let n = 0;
  for (let at = 8; at < b.length; at += 12 + b.readUInt32BE(at)) {
    const [long, kind] = [b.readUInt32BE(at), b.toString('latin1', at + 4, at + 8)];
    if (kind === 'IHDR') {
      n = b.readUInt32BE(at + 8);
      if (n !== 1024 || b.readUInt32BE(at + 12) !== n || b[at + 16] !== 8 || b[at + 17] !== 0 || b[at + 20] !== 0) throw new Error(`${path}: not a grey picture of 1024 pixels`);
    }
    if (kind === 'IDAT') data.push(b.subarray(at + 8, at + 8 + long));
  }
  const raw = inflateSync(Buffer.concat(data));
  const px = new Uint8Array(n * n);
  for (let y = 0; y < n; y++) {
    const filter = raw[y * (n + 1)];
    for (let x = 0; x < n; x++) {
      const [left, up, corner] = [x ? px[y * n + x - 1] : 0, y ? px[(y - 1) * n + x] : 0, x && y ? px[(y - 1) * n + x - 1] : 0];
      const [p, q, r] = [Math.abs(up - corner), Math.abs(left - corner), Math.abs(left + up - 2 * corner)];
      const guess = [0, left, up, (left + up) >> 1, p <= q && p <= r ? left : q <= r ? up : corner][filter];
      px[y * n + x] = raw[y * (n + 1) + 1 + x] + guess;
    }
  }
  return px;
}

// ---- what a tile is made from
const round = (t) => manifest.tiles.filter((u) => Math.abs(u.x0 - t.x0) < 750 && Math.abs(u.z0 - t.z0) < 750);
const roads = new Set(manifest.roads.tiles);
const houses = new Set(manifest.houses.tiles);
const sources = (t) => [
  'manifest.json',
  `tiles/${t.id}/surface.png`,
  `tiles/${t.id}/data.json`,
  ...(!roads.has(t.id) ? [] : [
    ...['roads.glb', 'terrain_hide.bin'].map((f) => `${manifest.roads.path}/${t.id}/${f}`),
    `${manifest.houses.path}/kit/kit.json`,
    ...round(t).flatMap(({ id }) => [`tiles/${id}/data.json`, ...(roads.has(id) ? [`${manifest.roads.path}/${id}/edges.json`] : []), ...(houses.has(id) ? [`${manifest.houses.path}/${id}/instances.bin`] : [])]),
  ]),
];
const sums = new Map();
const sum = (rel) => {
  if (!sums.has(rel)) sums.set(rel, existsSync(join(world, rel)) ? createHash('sha256').update(readFileSync(join(world, rel))).digest('hex') : null);
  return sums.get(rel);
};

// ---- comparing
/** The same to the last bit; a key without a value is no key. */
const same = (a, b) => {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  if (ArrayBuffer.isView(a)) return ArrayBuffer.isView(b) && Buffer.from(a.buffer, a.byteOffset, a.byteLength).equals(Buffer.from(b.buffer, b.byteOffset, b.byteLength));
  const keys = (v) => Object.keys(v).filter((k) => v[k] !== undefined);
  return Array.isArray(a) === Array.isArray(b) && keys(a).length === keys(b).length && keys(a).every((k) => same(a[k], b[k]));
};
/** All that is drawn or read of a street file: scenes, nodes, materials, and of every mesh the bytes of its lists. */
function used(file) {
  const { json: j, bin } = open(file);
  const bytes = (k) => {
    const a = j.accessors[k];
    const v = j.bufferViews[a.bufferView];
    const wide = { 5126: 4, 5125: 4, 5123: 2, 5122: 2, 5121: 1, 5120: 1 }[a.componentType] * { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type];
    const [from, step, got] = [bin + (v.byteOffset ?? 0) + (a.byteOffset ?? 0), v.byteStride ?? wide, new Uint8Array(a.count * wide)];
    for (let i = 0; i < a.count; i++) got.set(new Uint8Array(file, from + i * step, wide), i * wide);
    return { ...a, bufferView: 0, byteOffset: 0, target: v.target, step, got };
  };
  const { accessors: _a, bufferViews: _v, buffers: _b, meshes, nodes, ...rest } = j;
  return {
    ...rest,
    nodes: nodes.map((n) => (n.mesh === undefined ? n : { ...n, mesh: { ...meshes[n.mesh], primitives: meshes[n.mesh].primitives.map((p) => ({ ...p, indices: bytes(p.indices), attributes: Object.fromEntries(Object.entries(p.attributes).map(([k, v]) => [k, bytes(v)])) })) } })),
  };
}
const sameStreets = (a, b) => a === b || (!!a && !!b && same(a.hide, b.hide) && same(used(a.file), used(b.file)));

// ---- one tile
const cpu = () => {
  const { user, system } = process.cpuUsage();
  return (user + system) / 1000;
};
const filesIn = (dir, t) => ({ ground: join(dir, t.id, 'ground.bin'), streets: roads.has(t.id) ? join(dir, t.id, 'streets.bin') : null });
const plan = async (t, finished) => {
  const from = cpu();
  const p = await planTile({ url: join(world, 'tiles', t.id), tidy: true, ...questionOf(world, manifest, t, { tidy: true, drives: true, even: true }), finished }, classesOf);
  return { ground: p.ground, drives: p.drives, streets: await p.streets(), ms: cpu() - from };
};
async function differs(made, t, files) {
  const back = await plan(t, files);
  const wrong = [...['classes', 'drawn', 'angle', 'distance'].filter((k) => !same(made.ground[k], back.ground[k])), ...(same(made.drives, back.drives) ? [] : ['drives']), ...(sameStreets(made.streets, back.streets) ? [] : ['streets'])];
  return { wrong, ms: back.ms };
}
const kb = (path) => (path ? Math.round(statSync(path).size / 1024) : 0);
/** Written beside and then moved: a run that is stopped leaves no half file. */
const put = (path, bytes) => {
  writeFileSync(`${path}.part`, bytes);
  renameSync(`${path}.part`, path);
};

async function make(t) {
  faults = [];
  const files = filesIn(out, t);
  if ([files.ground, files.streets].every((f) => !f || existsSync(f))) return true;
  const made = await plan(t);
  if (roads.has(t.id) && !made.streets) faults.push('no mended streets');
  if (faults.length) return console.error(`${t.id} NOT made: ${faults.join('; ')}`), false;
  mkdirSync(join(out, t.id), { recursive: true });
  const trial = { ground: `${files.ground}.trial`, streets: files.streets && `${files.streets}.trial` };
  writeFileSync(trial.ground, gzipSync(packGround(made), { level: 9 }));
  if (trial.streets) {
    const baked = new Uint8Array(readFileSync(join(world, manifest.roads.path, t.id, 'roads.glb'))).buffer;
    writeFileSync(trial.streets, gzipSync(packStreets(baked, made.streets), { level: 9 }));
  }
  const { wrong, ms } = await differs(made, t, trial);
  if (wrong.length || faults.length) return console.error(`${t.id} NOT made, reads back otherwise: ${[...wrong, ...faults].join('; ')}`), false;
  if (trial.streets) renameSync(trial.streets, files.streets);
  renameSync(trial.ground, files.ground);
  console.log(`${t.id}  worked out in ${Math.round(made.ms)} ms, read back in ${Math.round(ms)} ms, the same; ground ${kb(files.ground)} KB, streets ${kb(files.streets)} KB`);
  return true;
}

// ---- the run
const named = o.tiles?.split(',');
const all = manifest.tiles.filter((t) => 'surface.png' in t.files);
for (const id of named ?? []) if (!all.some((t) => t.id === id)) stop(`tile ${id} is not in this world or has no surface.png`);
const wanted = all.filter((t) => !named || named.includes(t.id));
const head = { format: FORMAT, rules: RULES, world: worldSum(manifest) };
const list = join(out, 'making.json');
let bad = 0;

if (o.check) {
  const [index, was] = [json(join(out, 'manifest.json')), json(join(out, 'inputs.json'))];
  for (const k of Object.keys(head)) if (index[k] !== head[k]) (bad++, console.error(`${k}: made for ${index[k]}, here ${head[k]}`));
  for (const t of all.filter((t) => index.ground.includes(t.id))) {
    const changed = sources(t).filter((f) => was[f] !== sum(f));
    if (changed.length) (bad++, console.error(`${t.id}: changed since: ${changed.join(', ')}`));
  }
  console.log(`${index.ground.length} tiles: files of the world compared, ${bad} faults`);
  for (const t of named ? wanted : []) {
    faults = [];
    const { wrong } = await differs(await plan(t), t, filesIn(out, t));
    if (wrong.length || faults.length) (bad++, console.error(`${t.id}: comes out otherwise now: ${[...wrong, ...faults].join('; ')}`));
    else console.log(`${t.id}: comes out the same`);
  }
} else {
  if (!o.part) {
    mkdirSync(out, { recursive: true });
    if (existsSync(list) ? !same(json(list), head) : existsSync(join(out, 'manifest.json'))) stop(`${out} holds tiles of another world or other rules: name a new folder`);
    put(list, JSON.stringify(head));
  }
  const jobs = Number(o.jobs);
  if (jobs > 1 && !o.part) {
    const args = (k) => [fileURLToPath(import.meta.url), `--world=${world}`, `--out=${out}`, `--part=${k}/${jobs}`, ...(o.tiles ? [`--tiles=${o.tiles}`] : [])];
    const ends = await Promise.all(Array.from({ length: jobs }, (_, k) => new Promise((r) => spawn(process.execPath, args(k), { stdio: 'inherit' }).on('exit', r))));
    bad = ends.filter((code) => code !== 0).length;
  } else {
    // neighbours one after the other: what a tile brings into the plans round it is read once
    const [k, n] = (o.part ?? '0/1').split('/').map(Number);
    const mine = wanted.slice(Math.floor((k * wanted.length) / n), Math.floor(((k + 1) * wanted.length) / n));
    for (const t of mine) if (!(await make(t))) bad++;
  }
  if (!o.part) {
    const done = all.filter((t) => existsSync(filesIn(out, t).ground));
    const from = [...new Set(done.flatMap(sources))].sort();
    put(join(out, 'inputs.json'), JSON.stringify(Object.fromEntries(from.map((f) => [f, sum(f)])), null, 1));
    put(join(out, 'manifest.json'), JSON.stringify({ ...head, ground: done.map((t) => t.id), streets: done.filter((t) => roads.has(t.id)).map((t) => t.id) }));
    console.log(`${done.length} of ${all.length} tiles are finished in ${out}`);
  }
}
await vite.close();
process.exit(bad ? 1 : 0);
