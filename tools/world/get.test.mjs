// node --test tools/world/get.test.mjs
//
// Installs small made-up packs from a server on 127.0.0.1 into a copy of nothing (--root) in a temporary folder.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const GET = fileURLToPath(new URL('get.mjs', import.meta.url));
const REGION = 'xx-test';
const sha = (b) => createHash('sha256').update(b).digest('hex');

/** One tar member; `type` 0 file, 1 hard link, 2 symbolic link, 5 folder, x pax header. */
function member(name, data = '', type = '0', target = '') {
  const body = Buffer.from(data);
  const h = Buffer.alloc(512);
  h.write(name, 0);
  h.write('0000644\0', 100);
  h.write('0000000\x000000000\0', 108);
  h.write(`${body.length.toString(8).padStart(11, '0')}\x0000000000000\0`, 124);
  h.write(' '.repeat(8) + type, 148);
  h.write(target, 157);
  h.write('ustar\x0000', 257);
  h.write(`${h.reduce((a, b) => a + b, 0).toString(8).padStart(6, '0')}\0 `, 148);
  return Buffer.concat([h, body, Buffer.alloc((512 - (body.length % 512)) % 512)]);
}
const archive = (...members) => gzipSync(Buffer.concat([...members, Buffer.alloc(1024)]));
const part = (id, root, data, more = {}) => ({ id, root, data, file: `${id}.tar.gz`, bytes: data.length, sha256: sha(data), files: 3, unpackedBytes: 1000, ...more });

let top, root, server, base, home;
let serve = {}; // path -> bytes, or a function that answers
let asked = [];
before(async () => {
  top = realpathSync(mkdtempSync(join(tmpdir(), 'world-get-')));
  server = createServer((req, res) => {
    asked.push(req.url);
    const a = serve[req.url];
    if (typeof a === 'function') return a(res);
    res.writeHead(a ? 200 : 404).end(a);
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
  server.close();
  rmSync(top, { recursive: true, force: true });
});
beforeEach(() => {
  root = mkdtempSync(join(top, 'repo-'));
  home = join(root, 'worlds', REGION);
  serve = {};
  asked = [];
});

/** Puts a pack on the server and pins it; returns the pin. */
function publish(parts, change = (pin) => pin) {
  const pack = { packFormat: 1, id: REGION, region: 'Test', version: '1', sets: { start: ['centre'], full: ['full-*'] }, parts: parts.map(({ data, ...p }) => p) };
  const text = Buffer.from(JSON.stringify(pack));
  serve = { '/pack.json': text, ...Object.fromEntries(parts.map((p) => [`/${p.file}`, p.data])) };
  const pin = change({ version: '1', manifest: `${base}/pack.json`, sha256: sha(text) });
  mkdirSync(join(root, 'regions', REGION), { recursive: true });
  writeFileSync(join(root, 'regions', REGION, 'region.json'), JSON.stringify({ world: pin }));
}
const get = (...args) => run([], ...args);
const run = (node, ...args) => new Promise((done) => execFile(process.execPath, [...node, GET, '--root', root, '--region', REGION, ...args], (e, out, err) => done({ code: e ? e.code : 0, out, err })));
/** Every file below a folder with its text; links are shown as such. */
function tree(folder, rel = '') {
  if (!existsSync(folder)) return {};
  return Object.assign({}, ...readdirSync(folder).map((n) => {
    const k = lstatSync(join(folder, n));
    return k.isDirectory() ? tree(join(folder, n), `${rel}${n}/`) : { [rel + n]: k.isSymbolicLink() ? 'LINK' : readFileSync(join(folder, n), 'utf8') };
  }));
}

const long = `${'l'.repeat(90)}/straße.json`;
const record = (s) => { // "<length> path=<name>\n", where the length counts itself
  let n = Buffer.byteLength(s);
  while (`${n}`.length + Buffer.byteLength(s) !== n) n = `${n}`.length + Buffer.byteLength(s);
  return n + s;
};
const centre = () => part('centre', 'world', archive(member('manifest.json', '{}'), member('tiles/0_0/a.bin', 'aa'), member('PaxHeader', record(` path=${long}\n`), 'x'), member('short', 'long')));
const block = (text) => part('full-b0_0', 'world-full', archive(member('tiles/0_0/a.bin', text)), { block: '0_0', tiles: ['0_0'] });
const city = () => part('full-base', 'world-full', archive(member('far/0_0.bin', 'far'), member('manifest.json', '{"city":1}')));

test('a good set is installed and linked; a second run does nothing', async () => {
  publish([centre(), block('one'), city()]);
  const one = await get();
  assert.equal(one.code, 0, one.err);
  assert.equal(one.err, '');
  assert.deepEqual(tree(join(home, 'world')), { 'manifest.json': '{}', 'tiles/0_0/a.bin': 'aa', [long]: 'long' });
  assert.equal(realpathSync(join(root, 'public/world')), join(home, 'world'));
  assert.deepEqual(readdirSync(home).sort(), ['installed.json', 'world']);

  const before = tree(home);
  asked = [];
  const two = await get();
  assert.equal(two.code, 0, two.err);
  assert.match(two.out, /0 to fetch/);
  assert.deepEqual(asked, ['/pack.json']);
  assert.deepEqual(tree(home), before);
});

test('the finished tiles of the city come with it and are linked beside it', async () => {
  publish([centre(), block('one'), part('full-ready', 'world-ready', archive(member('manifest.json', '{}'), member('0_0/ground.bin', 'g'))), city()]);
  const one = await get('--full');
  assert.equal(one.code, 0, one.err);
  assert.deepEqual(tree(join(home, 'world-ready')), { 'manifest.json': '{}', '0_0/ground.bin': 'g' });
  assert.equal(realpathSync(join(root, 'public/world-ready')), join(home, 'world-ready'));
  assert.match((await get('--full')).out, /0 to fetch/);
});

test('a changed block replaces its own tiles only, and links in the way are removed, not followed', async () => {
  publish([centre(), block('one'), city()]);
  assert.equal((await get('--full')).code, 0);
  const all = { 'far/0_0.bin': 'far', 'manifest.json': '{"city":1}', 'tiles/0_0/a.bin': 'one' };
  assert.deepEqual(tree(join(home, 'world-full')), all);

  const outside = join(root, 'outside');
  mkdirSync(join(outside, '0_0'), { recursive: true });
  writeFileSync(join(outside, '0_0/mine.txt'), 'mine');
  rmSync(join(home, 'world-full/tiles'), { recursive: true });
  symlinkSync(outside, join(home, 'world-full/tiles'));
  publish([centre(), block('two'), city()]);
  const r = await get('--full');
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(tree(outside), { '0_0/mine.txt': 'mine' });
  assert.deepEqual(tree(join(home, 'world-full')), { ...all, 'tiles/0_0/a.bin': 'two' });
});

test('a world that was not installed by this program is left alone, unless --replace is given', async () => {
  publish([centre(), block('one'), city()]);
  const own = { world: { 'mine.json': 'baked' }, 'world-full': { 'tiles/3_4/a.bin': 'baked' } };
  for (const [name, args] of [['world', []], ['world-full', ['--full']]]) {
    const [[file, text]] = Object.entries(own[name]);
    mkdirSync(join(home, name, file, '..'), { recursive: true });
    writeFileSync(join(home, name, file), text);
    const before = tree(home);
    asked = [];
    const r = await get(...args);
    assert.equal(r.code, 1);
    assert.ok(r.err.includes(join(home, name)) && r.err.includes('--replace'), r.err);
    assert.deepEqual(tree(home), before);
    assert.deepEqual(asked, ['/pack.json']);
    const forced = await get(...args, '--replace');
    assert.equal(forced.code, 0, forced.err);
    assert.ok(!existsSync(join(home, name, file)));
    assert.ok(existsSync(join(home, name, 'manifest.json')));
  }
});

test('an install that broke off half-way goes on without --replace', async () => {
  publish([centre()]);
  assert.equal((await get()).code, 0);
  publish([part('centre', 'world', archive(member('a.json', 'new'), member('b.json', 'new'), member('manifest.json', '{"new":1}')))]);
  // ends the program at the second file it moves into place
  const crash = `import fs from 'node:fs'; import { syncBuiltinESMExports } from 'node:module';
    const real = fs.renameSync; let n = 0;
    fs.renameSync = (a, b) => (/[.]unpack/.test(a) && ++n === 2 ? process.exit(9) : real(a, b)); syncBuiltinESMExports();`;
  assert.equal((await run(['--import', `data:text/javascript,${encodeURIComponent(crash)}`])).code, 9);
  assert.equal(readdirSync(join(home, 'world')).length, 1);
  assert.equal(JSON.parse(readFileSync(join(home, 'installed.json'), 'utf8')).parts.centre.sha256, null);
  const r = await get();
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(tree(join(home, 'world')), { 'a.json': 'new', 'b.json': 'new', 'manifest.json': '{"new":1}' });
  assert.ok(!existsSync(join(home, '.unpack')));
});

test('a part with a wrong checksum is refused', async () => {
  const p = centre();
  publish([p]);
  serve[`/${p.file}`] = Buffer.from(p.data).fill(0, 20, 30);
  const r = await get();
  assert.equal(r.code, 1);
  assert.match(r.err, /is damaged/);
  assert.deepEqual(tree(join(home, 'world')), {});
});

const fine = member('manifest.json', '{"new":1}');
const evil = {
  'a symbolic link': [/holds a link/, member('x.json', '', '2', '/etc/hosts')],
  'a hard link': [/holds a link/, member('x.json', '', '1', 'manifest.json')],
  'an absolute path': [/leads out/, () => member(join(root, 'planted'), 'x')],
  'a path with ..': [/leads out/, member('a/../../planted', 'x')],
  'a .. in a long name': [/leads out/, member('PaxHeader', record(' path=../planted\n'), 'x'), member('ok', 'x')],
  'a link named in a pax header': [/does not read/, member('PaxHeader', record(' linkpath=/etc\n'), 'x'), member('ok', 'x')],
  'a pipe': [/neither file nor folder/, member('p', '', '6')],
  'more bytes than claimed': [/larger inside/, member('big', Buffer.alloc(3e6))],
  'something after its end': [/not a tar archive/, Buffer.alloc(1024), member('late', 'x')],
};
for (const [what, [why, ...members]] of Object.entries(evil)) {
  test(`an archive with ${what} is refused and what was there stays`, async () => {
    publish([centre()]);
    assert.equal((await get()).code, 0);
    const before = tree(join(home, 'world'));
    publish([part('centre', 'world', archive(fine, ...members.map((m) => (typeof m === 'function' ? m() : m))))]);
    const r = await get();
    assert.equal(r.code, 1);
    assert.match(r.err, why);
    assert.deepEqual(tree(join(home, 'world')), before);
    assert.deepEqual(readdirSync(root).sort(), ['public', 'regions', 'worlds']);
    assert.deepEqual(readdirSync(join(root, 'worlds')), [REGION]);
    assert.ok(!existsSync(join(home, '.unpack')) && !existsSync(join(home, 'planted')));
  });
}

test('a pin needs a checksum, and the right one', async () => {
  publish([centre()], ({ sha256, ...pin }) => pin);
  assert.match((await get()).err, /without its `sha256`/);
  publish([centre()], (pin) => ({ ...pin, sha256: sha('other') }));
  assert.match((await get()).err, /is not the manifest/);
  assert.ok(!existsSync(home));
});

test('only https, also after a redirect; http on this computer may redirect', async () => {
  publish([centre()], () => null);
  assert.match((await get('--manifest', 'http://example.invalid/pack.json')).err, /only https/);
  const to = (location) => (res) => res.writeHead(302, { location }).end();
  serve['/away.json'] = to('http://example.invalid/pack.json');
  assert.match((await get('--manifest', `${base}/away.json`)).err, /only https/);
  const p = centre();
  serve['/moved'] = p.data;
  serve[`/${p.file}`] = to('/moved');
  const r = await get('--manifest', `${base}/pack.json`);
  assert.equal(r.code, 0, r.err);
  assert.match(r.err, /Warning: .*nobody has checked it/);
});

test('parts from a folder are installed with a warning and stay in the folder', async () => {
  const p = centre();
  publish([p], () => null);
  const folder = join(root, 'parts');
  mkdirSync(folder);
  writeFileSync(join(folder, 'pack.json'), serve['/pack.json']);
  writeFileSync(join(folder, p.file), p.data);
  const r = await get('--from', folder);
  assert.equal(r.code, 0, r.err);
  assert.match(r.err, /Warning/);
  assert.deepEqual(readdirSync(folder).sort(), [p.file, 'pack.json']);
  assert.deepEqual(asked, []);
});
