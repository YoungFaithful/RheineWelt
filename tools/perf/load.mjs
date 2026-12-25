// What the larger world costs at the start and while it is held (docs/dev/perf.md): seconds, megabytes and
// memory against the number of tiles in the world, by system; what each load distance costs; and whether
// memory comes back after driving 3 km away and home again.
// Usage: node tools/perf/load.mjs [--parts=grow,systems,reach,drive] [--no-build]   Result: test-results/perf/load.json
import { writeFileSync } from 'node:fs';
import { NEEDS, args, launch, open, outFile, serve, stand, systems, throughQueues } from './lib.mjs';

throughQueues('tools/perf/load.mjs');

const o = args();
const parts = o.parts ? String(o.parts).split(',') : ['grow', 'systems', 'reach', 'drive'];
const START = { x: 128, z: -918 };
const everything = systems();
/** Work at the start whose length may grow with the world: names of functions and classes in the code. */
const WORK = ['placeFurniture', 'plantWorld', 'RoadNetwork', 'readStructures', 'Lanes', 'DressingPlanner', 'planBarriers', 'Walkers', 'createTraffic', 'createWalkers', 'parseBuildingCollision', 'addTile', 'splitBySlope', 'setBounds', 'cutOutlines', 'loadTile', 'Overview', 'chunkGround', 'buildGroundGeometry', 'loadModels', 'measure', 'parse', 'warm', 'bring', 'refreshQueries', 'createGame', 'createUi', 'servicePath', 'carBarriers', 'collisionOf', 'addSolids'];

const stop = await serve();
const browser = await launch();
const out = { at: new Date().toISOString() };
const save = () => writeFileSync(outFile('load.json'), JSON.stringify(out, null, 1));

/** The larger world with only the tiles nearest to the start. */
const smaller = (tiles) => async (page) => {
  if (!tiles) return;
  await page.route('**/world-full/manifest.json', async (route) => {
    const m = await (await route.fetch()).json();
    const s = m.tileSize;
    const kept = [...m.tiles].sort((a, b) => Math.hypot(a.x0 + s / 2 - START.x, a.z0 + s / 2 - START.z) - Math.hypot(b.x0 + s / 2 - START.x, b.z0 + s / 2 - START.z)).slice(0, tiles);
    const ids = new Set(kept.map((t) => t.id));
    m.tiles = kept;
    m.bounds = { x0: Math.min(...kept.map((t) => t.x0)), x1: Math.max(...kept.map((t) => t.x0 + s)), z0: Math.min(...kept.map((t) => t.z0)), z1: Math.max(...kept.map((t) => t.z0 + s)) };
    for (const k of ['houses', 'roads', 'barriers']) if (m[k]) m[k].tiles = m[k].tiles.filter((t) => ids.has(t));
    if (m.bridges) m.bridges.tiles = m.bridges.tiles.filter((t) => ids.has(t.id));
    await route.fulfill({ json: m });
  });
};

const held = (page) =>
  page.evaluate(async () => {
    const g = window.__game;
    globalThis.gc?.();
    await new Promise((r) => setTimeout(r, 300));
    globalThis.gc?.();
    const sum = (m) => Math.round([...m.values()].reduce((a, b) => a + b, 0) / 1e6);
    const w = g.player.physics.world;
    const s = g.world.stream?.stats();
    const r = g.state().renderer;
    return { tiles: s?.loaded.length ?? null, solid: s?.solid.length ?? null, far: g.world.overview?.stats().held ?? null, heapMB: Math.round(performance.memory.usedJSHeapSize / 1e6), bufferMB: null, textureMB: sum(window.__gpuBytes.textures), geometryMB: sum(window.__gpuBytes.buffers), colliders: w.colliders.len(), geometries: r.geometries, textures: r.textures, calls: r.calls, triangles: r.triangles };
  });

/** Megabytes that came over the line until the game could be played, by kind of file. */
function fetched(bytes) {
  const by = {};
  for (const [path, n] of Object.entries(bytes)) {
    const kind = /\/tiles\/[^/]+\/(ground\.webp)$/.test(path) ? 'tile photos' : /\/tiles\//.test(path) ? 'tile data (all tiles)' : /\/houses\//.test(path) ? 'houses' : /\/roads\//.test(path) ? (/glb$/.test(path) ? 'street meshes' : 'street data (all tiles)') : /\/barriers\//.test(path) ? 'barriers (all tiles)' : /\/bridges\/|\/landmarks\//.test(path) ? 'bridges, landmarks' : /\/overview\//.test(path) ? 'far view' : /\/models\//.test(path) ? 'models' : /\/textures\/|\/vegetation\//.test(path) ? 'textures, plants' : /\/audio|\/radio/.test(path) ? 'sound' : 'program';
    by[kind] = (by[kind] ?? 0) + n / 1e6;
  }
  return { MB: Math.round(Object.values(by).reduce((a, b) => a + b, 0)), files: Object.keys(bytes).length, by: Object.fromEntries(Object.entries(by).map(([k, v]) => [k, Math.round(v * 10) / 10])) };
}

/** Milliseconds inside each function of WORK (with all it calls), and the largest single functions, from a CPU profile. */
function work({ nodes, samples, timeDeltas }) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const parent = new Map(nodes.flatMap((n) => (n.children ?? []).map((c) => [c, n.id])));
  const [inside, own] = [{}, {}];
  samples.forEach((id, i) => {
    const ms = timeDeltas[i] / 1000;
    const name = byId.get(id).callFrame.functionName || '(nameless)';
    own[name] = (own[name] ?? 0) + ms;
    const met = new Set();
    for (let k = id; k !== undefined; k = parent.get(k)) met.add(byId.get(k).callFrame.functionName);
    for (const w of met) if (WORK.includes(w)) inside[w] = (inside[w] ?? 0) + ms;
  });
  const top = (x, n) => Object.fromEntries(Object.entries(x).map(([k, v]) => [k, Math.round(v)]).sort((a, b) => b[1] - a[1]).slice(0, n));
  return { inside: top(inside, 40), own: top(own, 16) };
}

async function start(on, tiles, profile = false) {
  let cdp = null;
  const t = await open(browser, on, {
    quality: 'medium',
    before: async (page) => {
      await smaller(tiles)(page);
      if (!profile) return;
      cdp = await page.context().newCDPSession(page);
      await cdp.send('Profiler.enable');
      await cdp.send('Profiler.setSamplingInterval', { interval: 500 });
      await cdp.send('Profiler.start');
    },
  });
  const cpu = cdp ? work((await cdp.send('Profiler.stop')).profile) : undefined;
  return { ...t, cpu };
}

if (parts.includes('grow')) {
  out.grow = [];
  for (const [label, on] of [['fullWorld alone', ['fullWorld']], ['everything', everything]]) {
    for (const tiles of [12, 24, 48]) {
      const t = await start(on, tiles, true);
      const row = { label, worldTiles: tiles, readyMs: t.readyMs, fetched: fetched(t.bytes), ...(await held(t.page)), cpu: t.cpu };
      out.grow.push(row);
      console.log(JSON.stringify(row));
      save();
      await t.page.close();
    }
  }
}
if (parts.includes('systems')) {
  out.systems = [];
  for (const n of [null, ...everything.filter((n) => !['fullWorld', 'overview', 'paintShop'].includes(n))]) {
    for (const tiles of [12, 48]) {
      const t = await start([...new Set(['fullWorld', ...(n ? [...(NEEDS[n] ?? []), n] : [])])], tiles);
      const h = await held(t.page);
      out.systems.push({ switch: n ?? 'fullWorld alone', tiles, readyMs: t.readyMs, MB: fetched(t.bytes).MB, heapMB: h.heapMB, textureMB: h.textureMB, geometryMB: h.geometryMB, colliders: h.colliders });
      console.log(JSON.stringify(out.systems.at(-1)));
      save();
      await t.page.close();
    }
  }
}
if (parts.includes('reach')) {
  out.reach = [];
  const t = await start(everything, null);
  for (const [name, reach] of [['200 / 450 m', { load: 200, drop: 450 }], ['400 / 750 m', { load: 400, drop: 750 }], ['600 / 950 m', { load: 600, drop: 950 }]]) {
    await t.page.evaluate((r) => (window.__game.world.stream.reach = r), reach);
    // a jump far away and back, so that only what this distance asks for is there
    await stand(t.page, { x: -150, z: -3900, deg: 0 });
    const got = [];
    for (const spot of [{ name: 'palace', x: 128, z: -918, deg: 110 }, { name: 'terraced street', x: 606, z: -400, deg: 0 }, { name: 'bridge', x: 1226, z: -113, deg: 300 }]) {
      await t.page.evaluate(({ x, z }) => window.__game.placeCar(x + 6, z, 0), spot);
      await stand(t.page, spot);
      await t.page.waitForTimeout(4000); // tiles too far away are let go, one after the other
      const ms = await t.page.evaluate(() => {
        window.__still(true);
        const f = window.__game.benchFrames(60).slice(10).map((k) => k.all).sort((a, b) => a - b);
        window.__still(false);
        return Math.round(f[25] * 100) / 100;
      });
      got.push({ spot: spot.name, ms, ...(await held(t.page)) });
    }
    out.reach.push({ name, got });
    console.log(name, JSON.stringify(got));
    save();
  }
  await t.page.close();
}
if (parts.includes('drive')) {
  const t = await start(everything, null);
  const { page } = t;
  await stand(page, { x: 300, z: -640, deg: 0 });
  out.drive = [];
  const there = { x: -150, z: -3900 };
  const home = { x: 300, z: -640 };
  const note = async (where) => {
    await page.waitForTimeout(8000);
    out.drive.push({ where, ...(await held(page)) });
    console.log(JSON.stringify(out.drive.at(-1)));
    save();
  };
  await page.evaluate(() => {
    const g = window.__game;
    const p = g.player.getPosition();
    g.placeCar(p.x + 2, p.z, 0);
    g.advance(0.2);
    g.player.enterVehicle(true);
  });
  await note('before');
  for (let round = 1; round <= 2; round++) {
    for (const [where, to] of [['3 km away', there], ['home again', home]]) {
      const metres = await page.evaluate(async (to) => {
        const g = window.__game;
        const p = g.player;
        const way = g.route(p.getPosition(), to, { for: 'car' }).points;
        let [next, metres, was] = [0, 0, { ...p.getPosition() }];
        const end = performance.now() + 240_000;
        while (next < way.length - 1 && performance.now() < end) {
          // set along the way in steps of half a metre a sixtieth of a second: 108 km/h, whatever stands there
          const at = p.car.position();
          while (next < way.length - 1 && Math.hypot(way[next].x - at.x, way[next].z - at.z) < 14) next++;
          const d = Math.hypot(way[next].x - at.x, way[next].z - at.z) || 1;
          const v = p.car.body.linvel();
          p.car.body.setLinvel({ x: ((way[next].x - at.x) / d) * 30, y: Math.min(1, v.y), z: ((way[next].z - at.z) / d) * 30 }, true);
          g.advance(1 / 30);
          metres += Math.hypot(at.x - was.x, at.z - was.z);
          was = { ...at };
          await new Promise(requestAnimationFrame);
        }
        return Math.round(metres);
      }, to);
      console.log(`drove ${metres} m`);
      await note(`${where}, round ${round}`);
    }
  }
  await page.close();
}
await browser.close();
stop();
process.exit(0);
