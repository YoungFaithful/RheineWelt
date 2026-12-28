// Fetches the baked world of a region (a "world pack", format: tools/world/README.md) into worlds/<region>/ and links
// it into public/, where the game looks for it. Runs again any time: what is there and unchanged stays.
//
//   pnpm world:get                                  the first four tiles, the far view, the sounds
//   pnpm world:get --full                           the whole city too
//   pnpm world:get --region <id> --manifest <url|file>
//   pnpm world:get --from <folder>                  parts that lie on this computer, with their pack.json
//   pnpm world:get --replace                        also replaces a world in worlds/ that this program did not install
//
// Needs Node and the `tar` that macOS, Linux and Windows 10 or later come with.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, readlinkSync, renameSync, rmSync, statSync, statfsSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { createGunzip } from 'node:zlib';
import { REGION } from '../region.mjs';

const PACK_FORMAT = 1;
const WORLD_FORMAT = 3; // `version` of the world's manifest.json that this code reads (docs/contracts/world.md)
const ROOTS = ['world', 'world-full', 'world-ready', 'overview', 'audio'];
const PER_TILE = ['tiles', 'houses', 'roads', 'bridges', 'barriers'];
const TRIES = 5;

class Stop extends Error {}
const stop = (text) => {
  throw new Stop(text);
};
const mb = (n) => `${(n / 1e6).toFixed(1)} MB`;
const kind = (path) => lstatSync(path, { throwIfNoEntry: false });
const isUrl = (s) => /^https?:\/\//.test(s);

async function sumOf(path) {
  const h = createHash('sha256');
  for await (const b of createReadStream(path)) h.update(b);
  return h.digest('hex');
}

/** fetch over https only, also where a server sends us on to; plain http is for a trial on this computer. */
async function get(address, headers = {}) {
  let url = new URL(address);
  for (let n = 0; n < 10; n++) {
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(url.hostname))) stop(`${url}: only https addresses are used`);
    const res = await fetch(url, { headers, redirect: 'manual' });
    const next = [301, 302, 303, 307, 308].includes(res.status) && res.headers.get('location');
    if (!next) return res;
    await res.body?.cancel();
    url = new URL(next, url);
  }
  return stop(`${address}: sent on too often`);
}

async function readManifest(where) {
  if (!isUrl(where)) return existsSync(where) ? readFileSync(where) : stop(`no manifest at ${where}`);
  const res = await get(where).catch((e) => stop(e instanceof Stop ? e.message : `${where}: ${e.cause?.message ?? e.message}`));
  if (!res.ok) stop(`${where}: the server answers ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

/** What the manifest says becomes paths and deletions here, so nothing in it is taken on trust. */
function check(pack, region) {
  if (pack.packFormat !== PACK_FORMAT) stop(`pack format ${pack.packFormat}; this program reads ${PACK_FORMAT}: update the code (git pull)`);
  if (pack.id !== region) stop(`this pack is for ${pack.id}, not for ${region}`);
  if (pack.worldFormat !== undefined && pack.worldFormat !== WORLD_FORMAT) stop(`the world has format ${pack.worldFormat}, this code reads ${WORLD_FORMAT}: code and world do not belong together`);
  for (const p of pack.parts) {
    const fine = /^[\w-]+$/.test(p.id) && /^[\w.-]+\.tar\.gz$/.test(p.file) && /^[0-9a-f]{64}$/.test(p.sha256) && ROOTS.includes(p.root) && Number.isSafeInteger(p.bytes) && Number.isSafeInteger(p.unpackedBytes) && (p.block === undefined || /^-?\d+_-?\d+$/.test(p.block));
    if (!fine) stop(`the manifest describes a part wrongly: ${JSON.stringify(p.id)}`);
  }
}

/** Parts of a set; a name may end in `*`. */
const inSet = (pack, set) => {
  const names = pack.sets?.[set] ?? [];
  return pack.parts.filter((p) => names.some((n) => (n.endsWith('*') ? p.id.startsWith(n.slice(0, -1)) : p.id === n)));
};

/** The block of a tile's folder or file (`tiles/-9_-17`, `barriers/3_4.json`); undefined for all that is in the base part. */
const blockOf = (path) => {
  const m = /[\\/](-?\d+)_(-?\d+)(\.json)?$/.exec(path);
  return m ? `${Math.floor(m[1] / 8)}_${Math.floor(m[2] / 8)}` : undefined;
};

/** What lies where a part belongs: its block of tiles, all but the blocks, or all that is in the folder. */
function lying(home, { root, block }) {
  const top = join(home, root);
  if (!existsSync(top)) return [];
  if (!kind(top).isDirectory()) return [top];
  // lstat: a link is an entry like a file. It may be removed, but never what it leads to
  const names = readdirSync(top).flatMap((dir) => (root === 'world-full' && PER_TILE.includes(dir) && kind(join(top, dir)).isDirectory() ? readdirSync(join(top, dir)).map((name) => join(dir, name)) : dir));
  return names.filter((name) => root !== 'world-full' || blockOf(name) === block).map((name) => join(top, name));
}

/** Takes away what an older version of a part left. */
const clear = (home, part) => lying(home, part).forEach((path) => rmSync(path, { recursive: true, force: true }));

/** Downloads to `to`; goes on where an earlier try stopped, if the server can. */
async function download(url, to, part) {
  for (let n = 1; ; n++) {
    if (kind(to)?.size > part.bytes) rmSync(to);
    const have = kind(to)?.size ?? 0;
    if (have === part.bytes) return;
    try {
      const res = await get(url, { 'accept-encoding': 'identity', ...(have ? { range: `bytes=${have}-` } : {}) });
      const goesOn = res.status === 206 && res.headers.get('content-range')?.startsWith(`bytes ${have}-`);
      if (res.status === 416 || (res.status === 206 && !goesOn)) rmSync(to, { force: true }); // the piece here is of no use
      else if (!res.ok && res.status < 500 && res.status !== 429) stop(`${url}: the server answers ${res.status}`);
      if (!res.ok) throw new Error(`the server answers ${res.status}`);
      if (res.status === 206 && !goesOn) throw new Error('the server sent another piece than asked for');
      if (goesOn) console.log(`  goes on at ${mb(have)}`);
      let got = goesOn ? have : 0;
      let said = Date.now();
      const count = async function* (chunks) {
        for await (const c of chunks) {
          got += c.length;
          if (got > part.bytes) throw new Error('more bytes than the manifest says');
          if (Date.now() - said > 10_000) {
            said = Date.now();
            console.log(`  ${mb(got)} of ${mb(part.bytes)}`);
          }
          yield c;
        }
      };
      await pipeline(Readable.fromWeb(res.body), count, createWriteStream(to, { flags: goesOn ? 'a' : 'w' }));
      if (got === part.bytes) return;
      throw new Error(`the connection ended at ${mb(got)}`);
    } catch (e) {
      if (e instanceof Stop) throw e;
      const why = e.cause?.message ?? e.message;
      if (n === TRIES) stop(`${part.file}: ${why}. Run the command again, it goes on from here.`);
      console.log(`  ${why}; try ${n + 1} of ${TRIES}`);
      await sleep(1000 * 2 ** (n - 1));
    }
  }
}

const PAX_KEYS = ['path', 'mtime', 'atime', 'ctime', 'uid', 'gid', 'uname', 'gname'];
/** The records of a pax header ("<length> key=value\n"): the long or non-English name of the member after it. */
function paxPath(data, bad) {
  let path;
  for (let at = 0; at < data.length; ) {
    const m = /^(\d+) ([^=]+)=/.exec(data.toString('latin1', at, at + 100));
    const end = at + Number(m?.[1]);
    if (!m || end <= at + m[0].length || end > data.length || !PAX_KEYS.includes(m[2])) bad('has a header this program does not read');
    if (m[2] === 'path') path = data.toString('utf8', at + m[0].length, end - 1);
    at = end;
  }
  return path;
}

/**
 * Reads the whole archive before anything of it is written. Only plain files and folders with a relative name are taken,
 * and no more bytes than the manifest claims (and a little for the headers). Whatever is unusual is refused, so that
 * `tar` cannot understand it in another way than this.
 */
async function inspect(archive, part) {
  let refused; // the pipeline may report that it was broken off instead of why
  const bad = (why) => {
    throw (refused = new Stop(`${part.file} ${why}. Nothing of it was unpacked.`));
  };
  const most = part.unpackedBytes * 1.05 + 2048 * (Number.isSafeInteger(part.files) ? part.files : 100_000) + 1e6;
  const read = async (chunks) => {
    let rest = Buffer.alloc(0);
    let [seen, skip, ended, long] = [0, 0, false, undefined];
    for await (const c of chunks) {
      if ((seen += c.length) > most) bad(`is larger inside than the manifest says (${mb(part.unpackedBytes)})`);
      rest = rest.length ? Buffer.concat([rest, c]) : c;
      for (;;) {
        const over = Math.min(skip, rest.length);
        rest = rest.subarray(over);
        skip -= over;
        if (skip || rest.length < 512) break;
        const h = rest.subarray(0, 512);
        if (h.every((b) => b === 0)) {
          ended = true;
          rest = rest.subarray(512);
          continue;
        }
        const text = (from, to) => h.toString('utf8', from, to).replace(/\0.*$/s, '');
        const number = (from, to) => (/^ *[0-7]+ *$/.test(text(from, to)) ? parseInt(text(from, to), 8) : NaN);
        const size = number(124, 136);
        const sum = h.reduce((n, b, i) => n + (i >= 148 && i < 156 ? 32 : b), 0);
        if (ended || Number.isNaN(size) || number(148, 156) !== sum) bad('is not a tar archive this program reads');
        const type = String.fromCharCode(h[156]);
        const padded = Math.ceil(size / 512) * 512;
        if (type === 'x') {
          if (long !== undefined || size > 65_536) bad('has a header this program does not read');
          if (rest.length < 512 + padded) break;
          long = paxPath(rest.subarray(512, 512 + size), bad) ?? '';
          rest = rest.subarray(512 + padded);
          continue;
        }
        const prefix = h.toString('latin1', 257, 263) === 'ustar\0' ? text(345, 500) : '';
        const name = long || (prefix && `${prefix}/`) + text(0, 100);
        long = undefined;
        const shown = JSON.stringify(name);
        if (type === '1' || type === '2') bad(`holds a link: ${shown}`);
        if (!['0', '\0', '5'].includes(type) || (type === '5' && size)) bad(`holds something that is neither file nor folder: ${shown}`);
        if (!name || /^\/|^[a-z]:|\\|[\0-\x1f]/i.test(name) || name.split('/').includes('..')) bad(`holds a name that leads out of its folder: ${shown}`);
        rest = rest.subarray(512);
        skip = padded;
      }
    }
    if (!ended || skip || rest.length || long !== undefined) bad('ends too early');
  };
  await pipeline(createReadStream(archive), createGunzip(), read).catch((e) => {
    throw refused ?? bad(`cannot be read: ${e.message}`);
  });
}

/** Unpacks into a new, empty folder and looks at what came out. */
function unpack(archive, into) {
  rmSync(into, { recursive: true, force: true });
  mkdirSync(into, { recursive: true });
  // a relative path: some tar programs take the colon of C:\ for the name of another computer
  const r = spawnSync('tar', ['-xzf', relative(into, archive)], { cwd: into, stdio: ['ignore', 'inherit', 'inherit'] });
  if (r.error || r.status !== 0) stop(`tar could not unpack ${archive}${r.error ? `: ${r.error.message}` : ''}`);
  const look = (path) => {
    const k = kind(path);
    if (k.isDirectory()) for (const name of readdirSync(path)) look(join(path, name));
    else if (!k.isFile()) stop(`${archive} made something that is neither file nor folder: ${relative(into, path)}. It was not installed.`);
  };
  look(into);
}

/** Moves an unpacked folder to its place, into the folders that are there already. A link in the way is replaced, not followed. */
function place(from, to) {
  const there = kind(to);
  if (there?.isDirectory() && kind(from).isDirectory()) {
    for (const name of readdirSync(from)) place(join(from, name), join(to, name));
    return;
  }
  if (there) rmSync(to, { recursive: true, force: true });
  renameSync(from, to);
}

/** A link in public/ to the unpacked folder. Anything there that is not one of our own links stays as it is. */
function link(root, at, target) {
  const path = join(root, at);
  const leave = (why) => console.log(`  ${at}: left alone, ${why}`);
  for (let d = dirname(path); d !== root; d = dirname(d)) {
    if (kind(d)?.isSymbolicLink()) return leave(`${relative(root, d)} is itself a link`);
  }
  const there = kind(path);
  if (there) {
    if (!there.isSymbolicLink()) return leave('there is a folder or file of that name; the game uses that one');
    const to = resolve(dirname(path), readlinkSync(path));
    if (to === target) return;
    if (!to.startsWith(join(root, 'worlds') + sep)) return leave(`it is a link to ${to}; the game uses that one`);
    unlinkSync(path); // the link, not what it points to
  }
  mkdirSync(dirname(path), { recursive: true });
  // Windows: a junction needs no special rights (Node makes its target absolute)
  symlinkSync(relative(dirname(path), target), path, process.platform === 'win32' ? 'junction' : 'dir');
  console.log(`  ${at} -> ${relative(dirname(path), target)}`);
}

async function main() {
  const { values: o } = parseArgs({
    options: { full: { type: 'boolean' }, region: { type: 'string', default: REGION }, manifest: { type: 'string' }, from: { type: 'string' }, replace: { type: 'boolean' }, root: { type: 'string' }, help: { type: 'boolean' } },
  });
  if (o.help) return console.log('pnpm world:get [--full] [--region <id>] [--manifest <url|file>] [--from <folder with parts>] [--replace]\n--replace: also replace a world in worlds/ that this program did not install, for example one you baked\n(--root <folder>: another copy of the repository, for tests)');
  if (!/^[a-z0-9][a-z0-9-]*$/.test(o.region)) stop(`not a region id: ${o.region}`);
  const root = resolve(o.root ?? join(dirname(fileURLToPath(import.meta.url)), '../..'));
  const regionFile = join(root, 'regions', o.region, 'region.json');
  const pin = existsSync(regionFile) ? JSON.parse(readFileSync(regionFile, 'utf8')).world : null;
  const where = o.manifest ?? (o.from ? join(o.from, 'pack.json') : pin?.manifest);
  if (!where) stop(`no world is named for ${o.region} yet (\`world\` in regions/${o.region}/region.json). Give one with --manifest <url|file> or --from <folder>.`);
  const pinned = where === pin?.manifest;
  if (pinned && !/^[0-9a-f]{64}$/.test(pin.sha256)) stop(`regions/${o.region}/region.json names ${where} without its \`sha256\`; it must have one`);
  const bytes = await readManifest(where);
  const sum = createHash('sha256').update(bytes).digest('hex');
  if (pin?.sha256 !== sum) {
    if (pinned) stop(`${where} is not the manifest regions/${o.region}/region.json names (checksum ${sum.slice(0, 12)}, expected ${pin.sha256.slice(0, 12)})`);
    console.warn(`Warning: ${where} is not ${pin ? `the version regions/${o.region}/region.json names (${pin.version})` : 'named by this repository'}, so nobody has checked it. Use it only if you trust where it comes from.`);
  }
  const pack = JSON.parse(bytes.toString('utf8'));
  check(pack, o.region);

  const home = join(root, 'worlds', o.region);
  // never clear or unpack through a link into somebody's folder
  for (const d of [join(root, 'worlds'), home, ...[...ROOTS, '.download'].map((r) => join(home, r))]) if (kind(d)?.isSymbolicLink()) stop(`${d} is a link; this program only writes to real folders`);
  const listFile = join(home, 'installed.json');
  const installed = existsSync(listFile) ? JSON.parse(readFileSync(listFile, 'utf8')) : { parts: {} };
  const save = () => writeFileSync(listFile, JSON.stringify(installed, null, 1));

  const city = inSet(pack, 'full');
  if (o.full && !city.length) stop('this pack has no whole city, only the start set');
  const isBase = (p) => p.root === 'world-full' && !p.block;
  const wanted = [...inSet(pack, 'start'), ...(o.full ? city.sort((a, b) => isBase(a) - isBase(b)) : [])]; // the base last
  // while the city is changed its manifest has another name: the game then plays the first four tiles
  const cityManifest = join(home, 'world-full/manifest.json');
  const aside = `${cityManifest}.off`;
  const there = (p) => {
    if (installed.parts[p.id]?.sha256 !== p.sha256) return false;
    if (p.block) return (p.tiles ?? []).every((t) => existsSync(join(home, p.root, 'tiles', t)));
    return existsSync(join(home, p.root, 'manifest.json')) || (isBase(p) && existsSync(aside));
  };
  const missing = wanted.filter((p) => !there(p));
  // the bake tools write to worlds/<region>/world too: what has no entry in the list is somebody's own work
  const foreign = o.replace ? [] : [...new Set(missing.filter((p) => !installed.parts[p.id] && lying(home, p).length).map((p) => join(home, p.root)))];
  if (foreign.length) stop(`${foreign.join(' and ')}: there is a world in this folder that world:get did not install, perhaps one you baked. Nothing was changed. Move the folder away and run the command again, or add --replace to have it deleted and replaced.`);
  const total = (key) => missing.reduce((n, p) => n + p[key], 0);
  const names = new Set(pack.parts.map((p) => p.id));
  const stale = o.full ? Object.entries(installed.parts).filter(([id, p]) => p.block && !names.has(id)) : [];

  console.log(`${pack.region} ${pack.version}: ${wanted.length} parts, ${missing.length} to fetch${missing.length ? ` (${mb(total('bytes'))}, unpacked ${mb(total('unpackedBytes'))})` : ''}`);
  if (missing.length) {
    mkdirSync(home, { recursive: true });
    const disk = statfsSync(home);
    const free = disk.bavail * disk.bsize;
    const need = total('unpackedBytes') + (o.from ? 0 : Math.max(...missing.map((p) => p.bytes)));
    if (free < need) stop(`not enough room: ${mb(need)} needed, ${mb(free)} free`);
  }
  if ((stale.length || missing.some((p) => p.root === 'world-full')) && existsSync(cityManifest)) renameSync(cityManifest, aside);
  for (const [id, p] of stale) {
    clear(home, { root: 'world-full', ...p });
    delete installed.parts[id];
    save();
  }

  const loads = join(home, '.download');
  const fresh = join(home, '.unpack');
  for (const p of missing) {
    console.log(`${p.id} (${mb(p.bytes)})`);
    const own = !o.from; // archives in the folder of --from are not ours to delete
    const archive = own ? join(loads, `${p.sha256.slice(0, 16)}.part`) : resolve(o.from, p.file);
    const fits = async () => statSync(archive).size === p.bytes && (await sumOf(archive)) === p.sha256;
    if (own) {
      mkdirSync(loads, { recursive: true });
      const url = new URL(p.url ?? p.file, isUrl(where) ? where : 'file:///');
      if (url.protocol === 'file:') stop(`${p.id}: the manifest gives no address on the web; use --from <folder>`);
      const before = kind(archive)?.size;
      await download(url, archive, p);
      if (before && !(await fits())) {
        console.log('  the piece from an earlier try does not fit; once more from the start');
        rmSync(archive);
        await download(url, archive, p);
      }
    } else if (!existsSync(archive)) stop(`${archive} is missing`);
    if (!(await fits())) {
      if (own) rmSync(archive);
      stop(`${p.file} is damaged: its checksum is not the one in the manifest. Nothing of it was unpacked.`);
    }
    try {
      await inspect(archive, p);
      unpack(archive, fresh);
    } catch (e) {
      rmSync(fresh, { recursive: true, force: true });
      if (own) rmSync(archive, { force: true });
      throw e;
    }
    const entry = { version: pack.version, ...(p.block ? { block: p.block } : {}) };
    installed.parts[p.id] = { sha256: null, ...entry }; // begun: if this breaks off, the next run knows the rest as its own
    save();
    clear(home, p);
    place(fresh, join(home, p.root));
    rmSync(fresh, { recursive: true, force: true });
    if (own) rmSync(archive);
    installed.parts[p.id] = { sha256: p.sha256, ...entry };
    save();
  }
  rmSync(loads, { recursive: true, force: true });
  if (existsSync(aside)) existsSync(cityManifest) ? rmSync(aside) : renameSync(aside, cityManifest);
  if (missing.length || stale.length || installed.version !== pack.version) {
    Object.assign(installed, { id: pack.id, version: pack.version, manifest: sum });
    save();
  }
  if (!o.full && city.some((p) => installed.parts[p.id] && installed.parts[p.id].sha256 !== p.sha256)) console.log('The whole city here is of another version: bring it up to date with --full.');

  for (const name of ROOTS) if (existsSync(join(home, name))) link(root, name === 'audio' ? 'public/audio/world' : `public/${name}`, join(home, name));
  console.log(`Ready. ${(pack.attribution ?? []).join('; ')}`);
}

main().catch((e) => {
  console.error(e instanceof Stop ? `stopped: ${e.message}` : e);
  process.exitCode = 1;
});
