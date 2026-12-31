// Works out the ground plan of every tile of a joined world, as the game's picture worker would, and writes it as
// `plan/<id>.<sum>` with the manifest entry `baked` (docs/contracts/world.md, "Baked ground plans").
//
//   node tools/plan.mjs <joined world> [--keep <folder>] [--jobs <n>] [--tiles <id,id>] [--paving]
//
// It runs the game's own code (src/world/tiles/plan.ts) through vite, so run it from the tree that is built. `--keep`
// holds results under a sum of all that went into them, so that a later join only works out what has changed. A tile
// that cannot be planned cleanly gets no file: the game then plans it itself. `--paving`: with the paving of the switches
// `pavedCrossings` and `knownPaving`; the game takes such plans only while both are on, and others only while both are off.
import { createHash } from 'node:crypto';
import { constants, copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { gzipSync } from 'node:zlib';
import { createServer } from 'vite';
import { grayPng } from './png_gray.mjs';
import { alias } from './region.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

async function game() {
  const vite = await createServer({ root, configFile: false, resolve: { alias: alias(root) }, appType: 'custom', logLevel: 'error', server: { middlewareMode: true, watch: null, hmr: false, ws: false }, optimizeDeps: { noDiscovery: true } });
  const plan = await vite.ssrLoadModule('/src/world/tiles/plan.ts');
  const baked = await vite.ssrLoadModule('/src/world/tiles/baked.ts');
  return { vite, ...plan, ...baked };
}

const manifestOf = (world) => JSON.parse(readFileSync(join(world, 'manifest.json'), 'utf8'));
const asked = (g, world, m, t, paving) => g.planRequest(world, m, t, { tidy: g.BAKED_SWITCHES.tidy, drives: g.BAKED_SWITCHES.drives, even: true, crossings: paving, known: paving });

/** Every file the plan of a tile may read. */
function inputs(g, world, m, t, paving) {
  const q = asked(g, world, m, t, paving);
  const files = [`${q.url}/surface.png`, `${q.url}/data.json`];
  const streets = q.reasons?.streets;
  if (streets) files.push(streets, ...['edges.json', 'terrain_hide.bin'].map((n) => streets.replace(/[^/]*$/, n)));
  if (q.reasons?.decks) files.push(q.reasons.decks);
  const d = q.drives;
  if (d) {
    for (const o of d.world.tiles) {
      files.push(`${world}/tiles/${o.id}/data.json`);
      if (d.world.roads.tiles.includes(o.id)) files.push(`${world}/${d.world.roads.path}/${o.id}/edges.json`);
      if (d.world.houses.tiles.includes(o.id)) files.push(`${world}/${d.world.houses.path}/${o.id}/instances.bin`);
    }
    files.push(`${world}/${d.world.houses.path}/kit/kit.json`);
  }
  return { q, files };
}

async function make() {
  const { world, out, paving } = workerData;
  // the game reads its files with fetch
  globalThis.fetch = async (path) => {
    try {
      return new Response(await readFile(String(path)));
    } catch (e) {
      return new Response(null, { status: e.code === 'ENOENT' ? 404 : 500 });
    }
  };
  const g = await game();
  const m = manifestOf(world);
  const entry = new Map(m.tiles.map((t) => [t.id, t]));
  // a plan made after a complaint is a poorer one: the game may do better by itself
  let complaints = [];
  console.warn = (...a) => complaints.push(a.map((v) => (v instanceof Error ? v.message : String(v))).join(' '));
  parentPort.on('message', async (job) => {
    if (!job) {
      await g.vite.close();
      process.exit(0);
    }
    complaints = [];
    try {
      const q = asked(g, world, m, entry.get(job.id), paving);
      const plan = await g.makePlan(q, async () => grayPng(await readFile(`${q.url}/surface.png`)).data);
      if (complaints.length) throw new Error(complaints.join('; '));
      const packed = gzipSync(g.joinParts(g.planParts(plan)), { level: 6 });
      writeFileSync(`${join(out, job.key)}.new`, packed);
      renameSync(`${join(out, job.key)}.new`, join(out, job.key));
      parentPort.postMessage({ ...job });
    } catch (e) {
      parentPort.postMessage({ ...job, error: e.message });
    }
  });
  parentPort.postMessage(null); // ready
}

async function main() {
  const args = process.argv.slice(2);
  const value = (name) => {
    const i = args.indexOf(`--${name}`);
    return i < 0 ? undefined : args.splice(i, 2)[1];
  };
  const keep = value('keep');
  const at = args.indexOf('--paving');
  const paving = at >= 0 && !!args.splice(at, 1);
  const jobs = Number(value('jobs')) || Math.max(1, Math.min(8, availableParallelism() - 2));
  const only = value('tiles')?.split(',');
  const world = args[0] && resolve(args[0]);
  if (!world) throw new Error('usage: node tools/plan.mjs <joined world> [--keep <folder>] [--jobs <n>] [--tiles <id,id>] [--paving]');
  const target = join(world, 'manifest.json');
  const dir = join(world, 'plan');
  for (const p of [target, dir]) if (lstatSync(p, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error(`${p} is a link into another world: nothing written`);
  const t0 = Date.now();
  const g = await game();
  const m = manifestOf(world);
  // the sum of the code that makes a plan
  const code = createHash('sha256').update(readFileSync(join(root, 'tools/png_gray.mjs'))).update(readFileSync(fileURLToPath(import.meta.url)));
  for (const f of [...g.vite.environments.ssr.moduleGraph.idToModuleMap.values()].flatMap((n) => n.file ?? []).sort()) code.update(f.slice(root.length)).update(readFileSync(f));
  const codeSum = code.digest('hex');
  const sums = new Map();
  const sum = (path) => {
    let s = sums.get(path);
    if (s === undefined) sums.set(path, (s = existsSync(path) ? createHash('sha256').update(readFileSync(path)).digest('hex') : '-'));
    return s;
  };
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const out = keep ? resolve(keep) : dir;
  mkdirSync(out, { recursive: true });
  // neighbours one after another: they read the same files
  const tiles = m.tiles.filter((t) => 'surface.png' in t.files && (!only || only.includes(t.id))).sort((a, b) => a.ix - b.ix || a.iz - b.iz);
  const files = {};
  const todo = [];
  const used = new Set();
  let kept = 0;
  let bytes = 0;
  const failed = [];
  const place = (id, key) => {
    const name = `${id}.${key.slice(0, 10)}`;
    if (keep) copyFileSync(join(out, key), join(dir, name), constants.COPYFILE_FICLONE); // a clone where the disk can: no second copy
    else renameSync(join(out, key), join(dir, name));
    files[id] = name;
    bytes += lstatSync(join(dir, name)).size;
  };
  for (const t of tiles) {
    const { q, files: read } = inputs(g, world, m, t, paving);
    const h = createHash('sha256').update(codeSum).update(JSON.stringify(q).replaceAll(world, ''));
    for (const f of read) h.update(sum(f));
    const key = h.digest('hex');
    used.add(key);
    if (keep && existsSync(join(out, key))) {
      place(t.id, key);
      kept++;
    } else todo.push({ id: t.id, key });
  }
  const { BAKED_VERSION } = g;
  await g.vite.close();
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(jobs, todo.length) }, () => new Promise((done, broke) => {
    const worker = new Worker(fileURLToPath(import.meta.url), { workerData: { world, out, paving } });
    worker.on('message', (a) => {
      if (a?.error) failed.push(`${a.id}: ${a.error}`);
      else if (a) place(a.id, a.key);
      worker.postMessage(todo[next++] ?? null);
    });
    worker.on('error', broke);
    worker.on('exit', done);
  })));
  // results no tile of this join asks for any more go
  if (keep && !only) for (const f of readdirSync(out)) if (/^[0-9a-f]{64}$/.test(f) && !used.has(f)) rmSync(join(out, f));
  writeFileSync(target, JSON.stringify({ ...m, baked: { path: 'plan', version: BAKED_VERSION, ...(paving && { paving: true }), tiles: files } }));
  for (const f of failed.slice(0, 5)) console.log(`plan: not made, ${f}`);
  console.log(`plan: ${Object.keys(files).length} tiles (${kept} kept, ${failed.length} not made), ${(bytes / 1e6).toFixed(0)} MB, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}

if (isMainThread) await main();
else await make();
