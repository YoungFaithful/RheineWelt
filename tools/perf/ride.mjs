// Fast through the larger world: does the picture keep up, does the road come in time, does memory come back.
//   node tools/perf/ride.mjs --on=fullWorld,traffic,… [--drop=traffic,signs] [--speeds=100,180,250] [--quality=medium]
//                            [--laps=1] [--profile] [--fresh] [--title=20] [--no-build]
// `--drop`: the same ride again for each of these switches, without it. `--profile`: what the long pictures were busy with.
// `--fresh`: all shaders are translated anew, as on a machine that has never run the game.
// `--title=<seconds>`: so long at the title before the start; also says how long the page stood still there and in the first 10 s of play.
// Result: test-results/perf/ride.json. The car is set along the route at a steady speed, whatever stands in its way.
import { writeFileSync } from 'node:fs';
import { args, gpu, launch, open, outFile, serve, stand, throughQueues } from './lib.mjs';

throughQueues('tools/perf/ride.mjs');
const o = args();
const speeds = String(o.speeds ?? '100,180,250').split(',').map(Number);
const quality = o.quality ?? 'medium';
const ENDS = [{ x: 1226, z: 300 }, { x: -150, z: -3900 }];

const ride = (page, { to, kmh }) =>
  page.evaluate(async ({ to, kmh }) => {
    const g = window.__game;
    const p = g.player;
    const w = g.world;
    const speed = kmh / 3.6;
    const start = p.getPosition();
    const a = g.nearestRoad(start.x, start.z, { for: 'car' });
    const way = g.route({ x: a.x, z: a.z }, to, { for: 'car' }).points;
    g.placeCar(a.x, a.z, (-a.heading * 180) / Math.PI);
    g.teleport(a.x + 2, a.z);
    p.enterVehicle(true);
    const all = new Set(w.stream.tiles.map((t) => t.id));
    const idOf = (x, z) => w.stream.tiles.find((t) => x >= t.x0 && x < t.x0 + 500 && z >= t.z0 && z < t.z0 + 500)?.id;
    const before = w.stream.stats();
    const known = new WeakSet(g.traffic?.()?.sim?.vehicles ?? []);
    const frames = [];
    const seen = new Set(before.loaded);
    let [next, metres, stuck, falls, popped, was, still] = [0, 0, 0, 0, 0, { ...p.car.position() }, 0];
    g.perf.slowDraws.length = 0;
    g.perf.known = new Set(g.perf.programs());
    g.holdTime(false);
    window.__still(false);
    const calibrate = { from: performance.now() };
    (function __calibration() { while (performance.now() < calibrate.from + 60); })();
    await new Promise((done) => {
      let last = performance.now();
      const end = last + 300_000;
      const tick = (now) => {
        const at = p.car.position();
        const moved = Math.hypot(at.x - was.x, at.z - was.z);
        metres += moved;
        still = moved < (speed * (now - last)) / 4000 ? still + (now - last) : 0;
        was = { ...at };
        while (next < way.length - 1 && Math.hypot(way[next].x - at.x, way[next].z - at.z) < Math.max(14, speed / 3)) next++;
        // how far the road ahead lies in tiles that are there with everything on them
        const s = w.stream.stats();
        const shown = new Set(s.loaded);
        for (const id of shown) seen.add(id);
        let ahead = Math.hypot(way[next].x - at.x, way[next].z - at.z);
        for (let k = next; ahead < 700; k++) {
          const id = idOf(way[k].x, way[k].z);
          if (id && all.has(id) && !shown.has(id)) break;
          if (k + 1 >= way.length) { ahead = 700; break; }
          ahead += Math.hypot(way[k + 1].x - way[k].x, way[k + 1].z - way[k].z);
        }
        const ground = w.groundAt?.(at.x, at.z) ?? null;
        if (ground !== null && at.y < ground - 3) falls++;
        const [dx, dz] = [way[next].x - at.x, way[next].z - at.z];
        const d = Math.hypot(dx, dz) || 1;
        let near = 0;
        for (const v of g.traffic?.()?.sim?.vehicles ?? []) {
          const [vx, vz] = [v.x - at.x, v.z - at.z];
          const r = Math.hypot(vx, vz);
          const front = (vx * dx + vz * dz) / (r * d || 1) > 0.85;
          if (front && r < 350) near++;
          if (!known.has(v)) { known.add(v); if (front && r < 120 && g.traffic().sees(v.x, v.z)) popped++; }
        }
        frames.push({ t: now, ms: now - last, script: g.perf.last.ms, systems: g.perf.last.systems, made: { ...window.__gpuNew }, coming: s.coming, going: s.going, ahead: Math.min(700, ahead), near, x: Math.round(at.x), z: Math.round(at.z) });
        last = now;
        if (still > 1500) {
          // wedged: set on behind whatever it is
          stuck++;
          still = 0;
          next = Math.min(way.length - 1, next + 2);
          g.placeCar(way[next].x, way[next].z, (Math.atan2(dx, -dz) * 180) / Math.PI);
          if (p.mode === 'foot') p.enterVehicle(true);
        } else {
          const v = p.car.body.linvel();
          p.car.body.setLinvel({ x: (dx / d) * speed, y: Math.min(v.y, 1), z: (dz / d) * speed }, true);
          const yaw = Math.atan2(-dx, -dz);
          p.car.body.setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }, true);
        }
        if (now < end && next < way.length - 1) requestAnimationFrame(tick);
        else done();
      };
      requestAnimationFrame(tick);
    });
    g.holdTime(true);
    const f = frames.slice(20);
    const sort = (k) => f.map((x) => x[k]).sort((a, b) => a - b);
    const [ms, ahead] = [sort('ms'), sort('ahead')];
    const s = w.stream.stats();
    const at = (a, share) => Math.round(a[Math.min(a.length - 1, Math.floor(a.length * share))] * 10) / 10;
    const sum = {};
    for (const x of f) for (const [k, v] of Object.entries(x.systems)) sum[k] = (sum[k] ?? 0) + v / f.length;
    return {
      kmh, metres: Math.round(metres), seconds: Math.round((f.at(-1).t - f[0].t) / 1000), fps: Math.round((1000 * f.length) / ms.reduce((a, b) => a + b, 0)),
      median: at(ms, 0.5), p99: at(ms, 0.99), longest: at(ms, 1), over33: ms.filter((m) => m > 34).length, over100: ms.filter((m) => m > 100).length,
      aheadLeast: at(ahead, 0), ahead1: at(ahead, 0.01), aheadMedian: at(ahead, 0.5), tiles: seen.size - before.loaded.length, forced: s.forced - before.forced, slowestTileMs: Math.round(s.slowestMs), falls, stuck, popped,
      trafficAhead: Math.round((f.reduce((a, x) => a + x.near, 0) / f.length) * 10) / 10, programs: f.at(-1).made.programs - f[0].made.programs, textures: f.at(-1).made.textures - f[0].made.textures, calibrate,
      slowDraws: g.perf.slowDraws.map((d) => ({ ...d, known: g.perf.known?.has(d.program) ? 'shader was there' : 'new shader' })),
      systems: Object.fromEntries(Object.entries(sum).filter(([, v]) => v > 0.05).sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, Math.round(v * 100) / 100])),
      worst: f.map((x, i) => ({ ...x, was: f[i - 1]?.made ?? x.made })).sort((a, b) => b.ms - a.ms).slice(0, 8).map((x) => ({ t: x.t, ms: Math.round(x.ms), script: Math.round(x.script), newPrograms: x.made.programs - x.was.programs, newTextures: x.made.textures - x.was.textures, coming: x.coming, going: x.going, x: x.x, z: x.z, systems: Object.fromEntries(Object.entries(x.systems).filter(([, v]) => v > 3).map(([n, v]) => [n, Math.round(v)])) })),
    };
  }, { to, kmh });

const held = (page) =>
  page.evaluate(async () => {
    globalThis.gc?.();
    await new Promise((r) => setTimeout(r, 300));
    const [bytes, names] = [window.__gpuBytes.textures, window.__gpuBytes.names];
    const was = window.__textureNames ?? {};
    const is = (window.__textureNames = {});
    for (const [t, n] of names) {
      const e = (is[n.replace(/[-_]?\d+_-?\d+/g, '#')] ??= { n: 0, MB: 0 });
      e.n++;
      e.MB += (bytes.get(t) ?? 0) / 1e6;
    }
    const grown = Object.entries(is).map(([k, e]) => [k, e.n - (was[k]?.n ?? 0), Math.round((e.MB - (was[k]?.MB ?? 0)) * 10) / 10]).filter(([, n, mb]) => n > 0 && (mb >= 1 || n > 4)).sort((a, b) => b[2] - a[2]).slice(0, 14);
    const sum = (m) => Math.round([...m.values()].reduce((a, b) => a + b, 0) / 1e6);
    return { heapMB: Math.round(performance.memory.usedJSHeapSize / 1e6), textureMB: sum(window.__gpuBytes.textures), textures: window.__gpuBytes.textures.size, geometryMB: sum(window.__gpuBytes.buffers), solids: window.__game.player.physics.world.colliders.len(), tiles: window.__game.world.stream.stats().loaded.length, grown };
  });

/** What each long picture was busy with: own time by function, from samples taken all along. */
function busy(profile, r) {
  const nodes = new Map(profile.nodes.map((n) => [n.id, n]));
  const t = [];
  let now = profile.startTime;
  for (const d of profile.timeDeltas) t.push((now += d));
  const mark = profile.samples.findIndex((id) => nodes.get(id).callFrame.functionName === '__calibration');
  if (mark < 0) return null;
  const shift = t[mark] / 1000 - r.calibrate.from;
  const parent = new Map(profile.nodes.flatMap((n) => (n.children ?? []).map((c) => [c, n.id])));
  return r.worst.map((w) => {
    const [own, under] = [{}, {}];
    for (let i = 1; i < t.length; i++) {
      const at = t[i] / 1000 - shift;
      if (at < w.t - w.ms || at > w.t) continue;
      const ms = profile.timeDeltas[i] / 1000;
      const path = [];
      for (let id = profile.samples[i]; id !== undefined; id = parent.get(id)) path.push(nodes.get(id).callFrame.functionName || '?');
      own[path[0]] = (own[path[0]] ?? 0) + ms;
      for (const n of new Set(path)) under[n] = (under[n] ?? 0) + ms;
    }
    const top = (m, n) => Object.entries(m).filter(([k, v]) => v > 3 && k !== '(root)').sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${k} ${Math.round(v)}`).join(', ');
    return { ms: w.ms, own: top(own, 8), under: top(under, 18) };
  });
}

const stop = await serve();
const browser = await launch();
const out = { at: new Date().toISOString(), quality, runs: [] };
const variants = [{ label: 'all', on: o.names }, ...String(o.drop ?? '').split(',').filter(Boolean).map((n) => ({ label: `without ${n}`, on: o.names.filter((k) => k !== n) }))];
for (const { label, on } of variants) {
  const t = await open(browser, on, { quality, fresh: !!o.fresh, title: o.title === undefined ? null : Number(o.title) });
  out.gpu ??= await gpu(t.page);
  const { page } = t;
  await stand(page, { ...ENDS[0], deg: 0 });
  const run = { label, on, readyMs: t.readyMs, still: t.still, auto: t.auto, rides: [], memory: [await held(page)] };
  out.runs.push(run);
  console.log(`== ${label}: ${on.join(',')}\n   ready ${t.readyMs} ms, by itself ${JSON.stringify(t.auto)}, ${JSON.stringify(run.memory[0])}`);
  if (t.still) console.log(`   stood still ${JSON.stringify(t.still)}`);
  let end = 1;
  for (let lap = 0; lap < (Number(o.laps) || 1); lap++) {
    for (const kmh of speeds) {
      const cdp = o.profile ? await page.context().newCDPSession(page) : null;
      if (cdp) {
        await cdp.send('Profiler.enable');
        await cdp.send('Profiler.setSamplingInterval', { interval: 1000 });
        await cdp.send('Profiler.start');
      }
      const r = await ride(page, { to: ENDS[end], kmh });
      if (cdp) r.busy = busy((await cdp.send('Profiler.stop')).profile, r);
      await cdp?.detach();
      end = 1 - end;
      run.rides.push(r);
      await page.screenshot({ path: outFile(`ride-${label.replace(/\W+/g, '-')}-${kmh}.png`) });
      await page.waitForTimeout(6000);
      run.memory.push(await held(page));
      console.log(JSON.stringify({ ...r, worst: undefined, busy: undefined, calibrate: undefined, slowDraws: undefined }));
      for (const d of r.slowDraws) console.log(`   slow draw ${d.ms} ms (${d.known}): ${d.part} | ${d.object} | ${d.material}${d.shadow ? ' (shadow)' : ''}`);
      for (const [i, w] of r.worst.slice(0, 5).entries()) {
        console.log(`   ${JSON.stringify({ ...w, t: undefined })}`);
        if (r.busy?.[i]) console.log(`      own: ${r.busy[i].own}\n      under: ${r.busy[i].under}`);
      }
      console.log(`   after: ${JSON.stringify(run.memory.at(-1))}`);
      writeFileSync(outFile('ride.json'), JSON.stringify(out, null, 1));
    }
  }
  run.notes = [...t.notes].map(([k, n]) => `${n} x ${k}`);
  if (run.notes.length) console.log(run.notes.join('\n'));
  await page.close();
}
writeFileSync(outFile('ride.json'), JSON.stringify(out, null, 1));
await browser.close();
stop();
process.exit(0);
