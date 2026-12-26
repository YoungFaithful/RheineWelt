// Shared by tools/perf/run.mjs and tools/perf/together.mjs: the build, the server on its own port, the
// hidden browser, one page with a list of switches on.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GAME_DATA } from '../paths.mjs';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const PORT = Number(process.env.PORT) || 5181;
const DIST = join(ROOT, process.env.PERF_DIST || 'dist/perf');
if (!DIST.startsWith(join(ROOT, 'dist') + sep)) throw new Error('PERF_DIST must be a folder below dist/: it is deleted before each build');

/** Every switch of src/core/switches.ts with its value at the start. */
export function switches() {
  const text = readFileSync(join(ROOT, 'src/core/switches.ts'), 'utf8');
  const table = text.slice(text.indexOf('const DEFAULTS'), text.indexOf('};'));
  return Object.fromEntries([...table.matchAll(/^ {2}(\w+): (true|false|PLAYER),/gm)].map((m) => [m[1], m[2] === 'true']));
}
/** What a switch needs beside itself to show anything. */
export const NEEDS = { parkedCars: ['streetKit'], paintShop: ['blaulicht'], signs: ['streetKit'], signals: ['streetKit'] };
/** Not a system of its own: the measuring itself, and loading by distance of the small world (`fullWorld` brings it). */
const NOT_ONE = new Set(['perf', 'tileLoading']);
export const systems = () => Object.keys(switches()).filter((n) => !NOT_ONE.has(n));

export function args() {
  const out = {};
  for (const a of process.argv.slice(2)) {
    const m = /^--([\w-]+)(?:=(.*))?$/.exec(a);
    if (m) out[m[1]] = m[2] ?? true;
  }
  const known = switches();
  const names = out.all ? systems() : String(out.on ?? '').split(',').filter(Boolean);
  for (const n of names) if (!(n in known)) throw new Error(`no switch "${n}" in src/core/switches.ts; there are: ${Object.keys(known).join(', ')}`);
  return { ...out, names };
}

/** A built copy like the one the owner plays; the data folders are linked, not copied. */
export async function build() {
  const vite = await import('vite');
  rmSync(DIST, { recursive: true, force: true });
  await vite.build({ root: ROOT, logLevel: 'warn', build: { outDir: DIST, copyPublicDir: false, minify: false } }); // with its names, for profiles
  for (const name of readdirSync(join(ROOT, 'public'))) symlinkSync(join(ROOT, 'public', name), join(DIST, name));
  const full = process.env.WORLD_FULL || `${GAME_DATA}/perf/world-full-3`;
  if (!existsSync(join(DIST, 'world-full')) && existsSync(full)) symlinkSync(full, join(DIST, 'world-full'));
}

export async function serve() {
  if (!existsSync(DIST)) throw new Error('nothing built: node tools/perf/build.mjs');
  const p = spawn(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), 'preview', '--outDir', DIST, '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], { cwd: ROOT, stdio: 'ignore' });
  const stop = () => p.kill();
  process.on('exit', stop);
  for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => process.exit(1));
  for (let i = 0; i < 100; i++) {
    await new Promise((r) => setTimeout(r, 200));
    if (p.exitCode !== null) throw new Error(`the server did not start: is port ${PORT} taken?`);
    if (await fetch(`http://127.0.0.1:${PORT}/`).then((r) => r.ok, () => false)) return stop;
  }
  throw new Error('the server does not answer');
}

export async function launch() {
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch({ channel: 'chromium', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-precise-memory-info', '--js-flags=--expose-gc', '--autoplay-policy=no-user-gesture-required'] });
  // a page this heavy sometimes never finishes closing; the browser goes with this program anyway
  const close = browser.close.bind(browser);
  browser.close = () => Promise.race([close(), new Promise((r) => setTimeout(r, 15_000).unref())]);
  return browser;
}

/** Runs in the page before the game: the same dice every time, and drawing that can be stopped from outside. */
function prepare() {
  let s = 0x2005;
  Math.random = () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  localStorage.clear();
  // bytes on the graphics chip, counted where they are asked for; rare calls, so it costs nothing while drawing
  const mem = (window.__gpuBytes = { textures: new Map(), buffers: new Map(), targets: new Map() });
  const G = WebGL2RenderingContext.prototype;
  const size = (f) => ({ [G.RGBA16F]: 8, [G.RGBA32F]: 16, [G.R8]: 1, [G.RG8]: 2, [G.DEPTH_COMPONENT16]: 2, [G.DEPTH32F_STENCIL8]: 8 })[f] ?? 4;
  const patch = (name, after) => {
    const own = G[name];
    G[name] = function (...a) {
      const r = own.apply(this, a);
      after(this, a);
      return r;
    };
  };
  const levels = (n) => (n > 1 ? 4 / 3 : 1);
  // made while playing: each of them can hold up a picture
  const made = (window.__gpuNew = { programs: 0, textures: 0 });
  patch('linkProgram', () => made.programs++);
  mem.names = new Map();
  patch('texStorage2D', (gl, [target, , , w, h]) => {
    made.textures++;
    mem.names.set(gl.getParameter(target === gl.TEXTURE_CUBE_MAP ? gl.TEXTURE_BINDING_CUBE_MAP : gl.TEXTURE_BINDING_2D), `${w}x${h} ${window.__game?.perf?.drawing || 'not while drawing'}`);
  });
  patch('texStorage2D', (gl, [target, n, f, w, h]) => mem.textures.set(gl.getParameter(target === gl.TEXTURE_CUBE_MAP ? gl.TEXTURE_BINDING_CUBE_MAP : gl.TEXTURE_BINDING_2D), w * h * size(f) * levels(n) * (target === gl.TEXTURE_CUBE_MAP ? 6 : 1)));
  patch('texStorage3D', (gl, [target, n, f, w, h, d]) => mem.textures.set(gl.getParameter(target === gl.TEXTURE_3D ? gl.TEXTURE_BINDING_3D : gl.TEXTURE_BINDING_2D_ARRAY), w * h * d * size(f) * levels(n)));
  patch('texImage2D', (gl, a) => a.length === 9 && a[1] === 0 && mem.textures.set(gl.getParameter(gl.TEXTURE_BINDING_2D), a[3] * a[4] * size(a[2])));
  patch('renderbufferStorage', (gl, [, f, w, h]) => mem.targets.set(gl.getParameter(gl.RENDERBUFFER_BINDING), w * h * size(f)));
  patch('renderbufferStorageMultisample', (gl, [, n, f, w, h]) => mem.targets.set(gl.getParameter(gl.RENDERBUFFER_BINDING), w * h * size(f) * Math.max(1, n)));
  patch('bufferData', (gl, [target, data]) => mem.buffers.set(gl.getParameter(target === gl.ELEMENT_ARRAY_BUFFER ? gl.ELEMENT_ARRAY_BUFFER_BINDING : target === gl.UNIFORM_BUFFER ? gl.UNIFORM_BUFFER_BINDING : gl.ARRAY_BUFFER_BINDING), typeof data === 'number' ? data : (data?.byteLength ?? 0)));
  patch('deleteTexture', (_, [t]) => mem.textures.delete(t) && mem.names.delete(t));
  patch('deleteBuffer', (_, [b]) => mem.buffers.delete(b));
  patch('deleteRenderbuffer', (_, [b]) => mem.targets.delete(b));
  const ask = window.requestAnimationFrame.bind(window);
  // every time the page stood still for more than 50 ms, and when the game could be played
  window.__gaps = [];
  let was = performance.now();
  const watch = (now) => {
    if (now - was > 50) window.__gaps.push([now, Math.round(now - was)]);
    was = now;
    if (!window.__readyAt && window.__game?.isReady()) window.__readyAt = now;
    ask(watch);
  };
  ask(watch);
  const parked = [];
  let still = false;
  window.requestAnimationFrame = (f) => (still ? (parked.push(f), 0) : ask(f));
  window.__still = (on) => {
    still = on;
    if (!on) for (const f of parked.splice(0)) ask(f);
  };
}

/**
 * The machine keeps translated shaders for ever. One constant a hair different in all of them: they are
 * translated anew, as for somebody who starts the game for the first time.
 */
function newShaders(digits) {
  const G = WebGL2RenderingContext.prototype;
  const own = G.shaderSource;
  G.shaderSource = function (shader, text) {
    return own.call(this, shader, text.replace('0.3183098861837907', `0.318${digits}`));
  };
}

/**
 * A page with the game started and its time held. `notes` collects what went wrong: page errors, console
 * errors and warnings, failed requests, and data files answered with the start page (they are missing).
 */
export async function open(browser, names, { quality = null, weather = 'rain', before = null, fresh = false, title = null } = {}) {
  const page = await browser.newPage({ viewport: { width: 1512, height: 895 }, deviceScaleFactor: 2 });
  const notes = new Map();
  const bytes = {};
  const note = (kind, text) => {
    const key = `${kind}: ${String(text).replace(/\s+/g, ' ').slice(0, 300)}`;
    notes.set(key, (notes.get(key) ?? 0) + 1);
  };
  page.on('pageerror', (e) => note('page error', `${e.message} ${(e.stack ?? '').split('\n')[1] ?? ''}`));
  page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && note(`console ${m.type()}`, m.text()));
  page.on('requestfailed', (r) => r.failure()?.errorText !== 'net::ERR_ABORTED' && note('request failed', `${r.url().slice(0, 120)} ${r.failure()?.errorText}`));
  page.on('response', (r) => {
    const path = new URL(r.url()).pathname;
    if (r.status() >= 400) note('request failed', `${path} ${r.status()}`);
    else bytes[path] = Number(r.headers()['content-length']) || 0;
    if (path !== '/' && (r.headers()['content-type'] ?? '').includes('text/html')) note('file missing', path);
  });
  await page.addInitScript(prepare);
  if (fresh) await page.addInitScript(newShaders, String(Math.floor(Math.random() * 1e4)).padStart(4, '0'));
  await before?.(page);
  const off = Object.entries(switches()).filter(([n, on]) => on && !names.includes(n)).map(([n]) => n);
  const t0 = Date.now();
  await page.goto(`http://127.0.0.1:${PORT}/?start=schloss&on=${['perf', ...names].join(',')}&off=${off.join(',')}`);
  await page.waitForFunction(() => window.__game?.isReady(), null, { timeout: 300_000, polling: 100 });
  const readyMs = Date.now() - t0;
  const atReady = { ...bytes };
  const auto = await page.evaluate(async () => {
    // the first picture picks the quality
    for (let i = 0; i < 200 && window.__game.state().frames < 1; i++) await new Promise((r) => setTimeout(r, 50));
    await new Promise((r) => setTimeout(r, 300));
    const l = window.__game.look();
    return { quality: l.quality, measured: l.measured };
  });
  // `title`: seconds at the title before the start; then also what stood still there and in the first 10 s of play
  const gaps = (from) => page.evaluate((from) => {
    const l = window.__gaps.filter((g) => g[0] > from).map((g) => g[1]);
    return { longest: Math.max(0, ...l), over100: l.filter((m) => m > 100).length, sum: l.reduce((a, b) => a + b, 0) };
  }, from);
  const still = title === null ? null : {};
  if (still) {
    await page.waitForTimeout(title * 1000);
    still.title = await gaps(await page.evaluate(() => window.__readyAt));
    still.at = await page.evaluate(() => performance.now());
  }
  await page.evaluate(({ q, weather }) => {
    const g = window.__game;
    g.start(true);
    g.holdTime(true);
    if (q) g.setQuality(q);
    if (g.weather.enabled) g.weather.setWeather(weather, { now: true });
    g.game.police?.test?.calm();
  }, { q: quality, weather });
  if (still) {
    await page.waitForTimeout(10_000);
    still.play = await gaps(still.at);
    delete still.at;
  }
  return { page, notes, readyMs, auto, names, bytes: atReady, still };
}

export const gpu = (page) =>
  page.evaluate(() => {
    const c = document.createElement('canvas').getContext('webgl2');
    const e = c.getExtension('WEBGL_debug_renderer_info');
    return e ? c.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'unknown';
  });

/** Player (and his car beside him) to a place, until the tiles, models and vehicles there are in. */
export async function stand(page, { x, z, deg, pitch = 0.08 }) {
  await page.evaluate(({ x, z, deg, pitch }) => {
    const g = window.__game;
    g.teleport(x, z, deg);
    g.setCamera({ compassDeg: deg, pitch });
    g.advance(0.2);
  }, { x, z, deg, pitch });
  await page.waitForTimeout(600);
  await page.waitForFunction(() => {
    const w = window.__game.world;
    const s = w.stream?.stats();
    const f = w.overview?.stats();
    return (!s || (!s.coming && !s.going && s.missing === 0)) && (!f || (f.missing === 0 && f.pending === 0)) && w.landmarks.every((l) => l.detailed || w.stream);
  }, null, { timeout: 120_000, polling: 300 }).catch(() => {});
  await page.evaluate(() => void window.__game.advance(4)); // traffic and people fill the place
  await page.waitForTimeout(1200); // their models arrive
}

export const outFile = (name) => {
  const d = join(ROOT, 'test-results/perf');
  mkdirSync(d, { recursive: true });
  return join(d, name);
};

/** `pnpm perf` starts here: builds through the queue for heavy work, then runs itself in the one for browsers. */
export function throughQueues(script) {
  if (process.env.IN_SLOT) return;
  const tools = process.env.SLOTS || `${GAME_DATA}/tools`;
  const slot = (name) => (existsSync(join(tools, name)) ? [join(tools, name)] : []);
  const run = (cmd) => {
    const r = spawnSync(cmd[0], cmd.slice(1), { stdio: 'inherit', cwd: ROOT, env: { ...process.env, IN_SLOT: '1' } });
    if (r.status !== 0) process.exit(r.status ?? 1);
  };
  if (!process.argv.includes('--no-build')) run([...slot('heavy-slot.sh'), process.execPath, 'tools/perf/build.mjs']);
  run([...slot('browser-slot.sh'), process.execPath, script, ...process.argv.slice(2)]);
  process.exit(0);
}
