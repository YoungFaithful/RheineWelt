// What the switches cost, alone and together (docs/dev/perf.md).
//   pnpm perf -- --all                     every switch there is
//   pnpm perf -- --on=traffic,barriers     only these
// Options: --quality=low|medium|high (default: what the game picks by itself), --rounds=6, --spots=<name,…>,
// --alone=no (only everything together), --drive=no, --no-build. Result: test-results/perf/perf.json and perf.md.
// Counters do not depend on how busy the machine is. Times are compared in turns, A B A B …, on two pages of
// one browser, of which only one works at a time.
import { writeFileSync } from 'node:fs';
import { NEEDS, args, gpu, launch, open, outFile, serve, stand, throughQueues } from './lib.mjs';

throughQueues('tools/perf/run.mjs');

const SPOTS = [
  { name: 'palace forecourt', x: 128, z: -918, deg: 110 },
  { name: 'station square', x: 664, z: -905, deg: 40 },
  { name: 'terraced street', x: 606, z: -400, deg: 0 },
];
const FAR = [{ name: 'Frankfurter Straße bridge', x: 1226, z: -113, deg: 300 }];
/** 100 km/h through tiles that load on the way. */
const DRIVE = { from: { x: 300, z: -640 }, to: { x: -150, z: -3900 }, seconds: 60 };
const BUDGET = { calls: 1500, triangles: 2_000_000, ms: 16.7, worst: 33, hitch: 100 };
const FRAMES = 30;

const o = args();
if (!o.names.length) throw new Error('say what to measure: --all or --on=<switch,…>');
const rounds = Number(o.rounds) || 6;
const chosen = (list) => (o.spots ? list.filter((s) => String(o.spots).split(',').includes(s.name)) : list);

const med = (a) => [...a].sort((p, q) => p - q)[Math.floor(a.length / 2)] ?? 0;
const high = (a, share) => [...a].sort((p, q) => p - q)[Math.min(a.length - 1, Math.floor(a.length * share))] ?? 0;
const r2 = (v) => Math.round(v * 100) / 100;

/** One round of whole pictures; the first ones only warm up. */
const bench = (page, n) =>
  page.evaluate((n) => {
    const g = window.__game;
    window.__still(true);
    g.benchFrames(4);
    const out = [];
    for (let i = 0; i < n; i++) {
      const [f] = g.benchFrames(1);
      out.push({ ...f, ...g.perf.last });
    }
    return out;
  }, n);

/** Averages over the pictures: draw calls and triangles by part of the scene, milliseconds by system. */
function digest(frames) {
  const mean = (pick) => {
    const sum = {};
    for (const f of frames) for (const [k, v] of Object.entries(pick(f))) sum[k] = (sum[k] ?? 0) + v / frames.length;
    return sum;
  };
  const parts = {};
  for (const key of ['calls', 'triangles', 'shadowCalls', 'shadowTriangles']) {
    for (const [k, v] of Object.entries(mean((f) => Object.fromEntries(Object.entries(f.draws).map(([k, d]) => [k, d[key]]))))) (parts[k] ??= {})[key] = Math.round(v);
  }
  const all = (key) => Object.values(parts).reduce((s, p) => s + (p[key] ?? 0), 0);
  return {
    calls: all('calls') + all('shadowCalls'), triangles: all('triangles') + all('shadowTriangles'), shadowCalls: all('shadowCalls'), shadowTriangles: all('shadowTriangles'),
    ms: r2(med(frames.map((f) => f.all))), slowest: r2(high(frames.map((f) => f.all), 0.99)), script: r2(med(frames.map((f) => f.script))),
    systems: Object.fromEntries(Object.entries(mean((f) => f.systems)).map(([k, v]) => [k, r2(v)]).sort((a, b) => b[1] - a[1])), parts,
  };
}

const things = (page) =>
  page.evaluate(() => {
    const g = window.__game;
    globalThis.gc?.();
    let [objects, visible] = [0, 0];
    g.scene.traverse(() => objects++);
    g.scene.traverseVisible(() => visible++);
    const sum = (m) => Math.round([...m.values()].reduce((a, b) => a + b, 0) / 1e6);
    const { textures, geometries } = g.state().renderer;
    const w = g.player.physics.world;
    let awake = 0;
    w.bodies.forEach((b) => (awake += b.isDynamic() && !b.isSleeping() ? 1 : 0));
    return {
      objects, visible, geometries, textures, programs: window.__gpuNew.programs, bodies: w.bodies.len(), awake, colliders: w.colliders.len(),
      heapMB: Math.round(performance.memory.usedJSHeapSize / 1e6), textureMB: sum(window.__gpuBytes.textures), geometryMB: sum(window.__gpuBytes.buffers), targetMB: sum(window.__gpuBytes.targets),
    };
  });

/** The car is pushed along the streets at a steady speed in real time; every picture is noted. */
const drive = (page, o) =>
  page.evaluate(async ({ from, to, seconds }) => {
    const g = window.__game;
    const p = g.player;
    window.__still(false);
    const a = g.nearestRoad(from.x, from.z, { for: 'car' });
    g.placeCar(a.x, a.z, (-a.heading * 180) / Math.PI);
    g.teleport(a.x + 2, a.z);
    p.enterVehicle(true);
    const way = g.route(from, to, { for: 'car' }).points;
    const start = g.world.stream.stats();
    const frames = [];
    const seen = new Set(start.loaded);
    let next = 0;
    let metres = 0;
    let was = p.getPosition();
    g.holdTime(false);
    await new Promise((done) => {
      let last = performance.now();
      const end = last + seconds * 1000;
      const tick = (now) => {
        const at = p.car.position();
        metres += Math.min(20, Math.hypot(at.x - was.x, at.z - was.z));
        was = { ...at };
        const s = g.world.stream.stats();
        for (const id of s.loaded) seen.add(id);
        frames.push({ ms: now - last, script: g.perf.last.ms, systems: g.perf.last.systems, coming: s.coming, going: s.going, x: Math.round(at.x), z: Math.round(at.z) });
        last = now;
        while (next < way.length - 1 && Math.hypot(way[next].x - at.x, way[next].z - at.z) < 14) next++;
        const [dx, dz] = [way[next].x - at.x, way[next].z - at.z];
        const d = Math.hypot(dx, dz) || 1;
        const v = p.car.body.linvel();
        const speed = 27.8;
        p.car.body.setLinvel({ x: (dx / d) * speed, y: Math.min(v.y, 1), z: (dz / d) * speed }, true);
        const yaw = Math.atan2(-dx, -dz);
        p.car.body.setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }, true);
        if (now < end && next < way.length - 1) requestAnimationFrame(tick);
        else done();
      };
      requestAnimationFrame(tick);
    });
    g.holdTime(true);
    const f = frames.slice(5);
    const sorted = f.map((k) => k.ms).sort((a, b) => a - b);
    const s = g.world.stream.stats();
    return {
      metres: Math.round(metres), pictures: f.length, median: sorted[Math.floor(sorted.length / 2)], p99: sorted[Math.floor(sorted.length * 0.99)], longest: sorted[sorted.length - 1],
      over33: sorted.filter((m) => m > 33.4).length, over100: sorted.filter((m) => m > 100).length, tiles: seen.size - start.loaded.length, forced: s.forced - start.forced, slowestTileMs: Math.round(s.slowestMs), errors: s.errors,
      worst: [...f].sort((a, b) => b.ms - a.ms).slice(0, 8).map((k) => ({ ...k, ms: Math.round(k.ms), script: Math.round(k.script), systems: Object.fromEntries(Object.entries(k.systems).filter(([, v]) => v > 2).map(([n, v]) => [n, Math.round(v)])) })),
    };
  }, o);

/** What a player gets: the game runs freely for some seconds; pictures come at the screen's 60 a second at most. */
const live = (page, seconds) =>
  page.evaluate(async (seconds) => {
    const g = window.__game;
    window.__still(false);
    g.holdTime(false);
    const ms = [];
    const script = [];
    await new Promise((done) => {
      let last = performance.now();
      const end = last + (seconds + 1.5) * 1000;
      const tick = (now) => {
        if (now > end - seconds * 1000) ms.push(now - last) && script.push(g.perf.last.ms);
        last = now;
        if (now < end) requestAnimationFrame(tick);
        else done();
      };
      requestAnimationFrame(tick);
    });
    g.holdTime(true);
    const at = (a, share) => [...a].sort((p, q) => p - q)[Math.min(a.length - 1, Math.floor(a.length * share))];
    return { fps: Math.round((1000 * ms.length) / ms.reduce((a, b) => a + b, 0)), median: at(ms, 0.5), p99: at(ms, 0.99), longest: at(ms, 1), script: at(script, 0.5) };
  }, seconds);

const stop = await serve();
const browser = await launch();
const out = { at: new Date().toISOString(), names: o.names, quality: o.quality ?? null, spots: [], live: [], drive: {}, notes: {}, budget: BUDGET };
const save = () => writeFileSync(outFile('perf.json'), JSON.stringify(out, null, 1));

/** Compares a page with others that come and go: at every place, in turns. */
async function compare(baseNames, others, spots) {
  const base = await open(browser, baseNames, { quality: o.quality });
  out.gpu ??= await gpu(base.page);
  const q = (out.quality ??= base.auto.quality);
  if (base.auto.quality !== q) await base.page.evaluate((q) => window.__game.setQuality(q), q);
  for (const { label, on } of others) {
    const t = await open(browser, on, { quality: q });
    out.notes[label] = { readyMs: t.readyMs, auto: t.auto };
    for (const spot of spots) {
      const pages = [base.page, t.page];
      for (const p of pages) {
        await p.evaluate(() => window.__still(false));
        await stand(p, spot);
        if (p === t.page) await p.screenshot({ path: outFile(`${label.replace(/\W+/g, '-')}-${spot.name.replace(/\W+/g, '-')}.png`) });
        await p.evaluate(() => window.__still(true));
      }
      const got = [[], []];
      for (let r = 0; r < rounds; r++) for (const i of r % 2 ? [1, 0] : [0, 1]) got[i].push(await bench(pages[i], FRAMES));
      const [a, b] = got.map((g) => digest(g.flat()));
      // each round against its neighbour: what the busy machine adds hits both alike
      const extra = got[0].map((g, r) => med(got[1][r].map((f) => f.all)) - med(g.map((f) => f.all)));
      const row = { label, spot: spot.name, base: { ...a, parts: undefined, systems: undefined }, with: b, extraMs: r2(med(extra)), extraRange: [r2(Math.min(...extra)), r2(Math.max(...extra))], things: await things(t.page), baseThings: await things(base.page) };
      out.spots.push(row);
      save();
      console.log(`${label} @ ${spot.name}: ${b.calls} calls (${b.calls - a.calls >= 0 ? '+' : ''}${b.calls - a.calls}), ${(b.triangles / 1e6).toFixed(2)} M triangles (${((b.triangles - a.triangles) / 1e6).toFixed(2)}), ${b.ms} ms (+${row.extraMs}), slowest 1 % ${b.slowest} ms`);
    }
    if (label.startsWith('everything')) {
      await base.page.evaluate(() => window.__still(true));
      for (const level of ['low', 'medium', 'high']) {
        await t.page.evaluate((q) => (window.__still(false), window.__game.setQuality(q)), level);
        for (const spot of spots) {
          await stand(t.page, spot);
          const got = await live(t.page, 6);
          out.live.push({ label, level, spot: spot.name, ...got });
          console.log(`live, ${label}, ${level} @ ${spot.name}: ${got.fps} pictures a second, slowest 1 % ${got.p99.toFixed(0)} ms, script ${got.script.toFixed(1)} ms`);
          save();
        }
      }
      await t.page.evaluate((q) => window.__game.setQuality(q), q);
    }
    if (on.includes('fullWorld') && o.drive !== 'no' && label.startsWith('everything')) {
      for (const [who, p, names] of [['fullWorld alone', base.page, baseNames], [label, t.page, on]]) {
        if (!names.includes('fullWorld')) continue;
        for (const x of [base.page, t.page]) await x.evaluate(() => window.__still(true));
        await p.evaluate(() => window.__still(false));
        await stand(p, { ...DRIVE.from, deg: 0 });
        out.drive[who] = await drive(p, DRIVE);
        console.log(`100 km/h, ${who}: ${JSON.stringify({ ...out.drive[who], worst: undefined })}`);
        for (const w of out.drive[who].worst) console.log(`   ${JSON.stringify(w)}`);
        save();
      }
    }
    if (t.notes.size) out.notes[label].problems = [...t.notes].map(([k, n]) => `${n} x ${k}`);
    await t.page.close();
  }
  await base.page.close();
}

const withNeeds = (n) => [...(NEEDS[n] ?? []), n];
const centre = o.names.filter((n) => n !== 'fullWorld');
const alone = o.alone === 'no' ? [] : o.names.map((n) => ({ label: n, on: withNeeds(n) }));
await compare([], [...alone, { label: 'everything, centre', on: centre }], chosen(SPOTS));
if (o.names.includes('fullWorld')) await compare(['fullWorld'], [{ label: 'everything, larger world', on: o.names }], chosen([...SPOTS, ...FAR]));
await browser.close();
stop();

// ---- one short table
const n = (v) => v.toLocaleString('en');
const lines = [`Quality ${out.quality}, ${out.gpu}, ${out.at}`, '', '| Switch | Place | Draw calls | Triangles | ms a picture | slowest 1 % | extra ms (range) | share |', '|---|---|---|---|---|---|---|---|'];
for (const r of out.spots) lines.push(`| ${r.label} | ${r.spot} | ${n(r.with.calls)} (${r.with.calls - r.base.calls >= 0 ? '+' : ''}${n(r.with.calls - r.base.calls)}) | ${(r.with.triangles / 1e6).toFixed(2)} M (${((r.with.triangles - r.base.triangles) / 1e6).toFixed(2)}) | ${r.with.ms} | ${r.with.slowest} | ${r.extraMs} (${r.extraRange.join(' to ')}) | ${Math.round((100 * r.extraMs) / r.with.ms)} % |`);
if (out.live.length) lines.push('', '| Playing freely | Quality | Place | pictures a second | slowest 1 % ms |', '|---|---|---|---|---|', ...out.live.map((l) => `| ${l.label} | ${l.level} | ${l.spot} | ${l.fps} | ${l.p99.toFixed(0)} |`));
for (const [who, d] of Object.entries(out.drive)) lines.push('', `100 km/h, ${who}: ${d.metres} m, ${d.tiles} tiles came in, median ${d.median.toFixed(1)} ms, slowest 1 % ${d.p99.toFixed(0)} ms, longest ${d.longest.toFixed(0)} ms, over 100 ms: ${d.over100}`);
const over = out.spots.filter((r) => r.label.startsWith('everything')).flatMap((r) => [
  ...(r.with.calls > BUDGET.calls ? [`${r.label} @ ${r.spot}: ${n(r.with.calls)} draw calls (guide ${n(BUDGET.calls)})`] : []),
  ...(r.with.triangles > BUDGET.triangles ? [`${r.label} @ ${r.spot}: ${(r.with.triangles / 1e6).toFixed(2)} M triangles (guide ${BUDGET.triangles / 1e6} M)`] : []),
  ...(r.with.ms > BUDGET.ms ? [`${r.label} @ ${r.spot}: ${r.with.ms} ms (goal ${BUDGET.ms})`] : []),
]);
lines.push('', over.length ? `Over budget:\n${over.map((t) => `- ${t}`).join('\n')}` : 'Everything within the budget.');
writeFileSync(outFile('perf.md'), `${lines.join('\n')}\n`);
console.log(`\n${lines.join('\n')}`);
process.exit(0);
