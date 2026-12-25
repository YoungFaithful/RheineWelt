// Is everything drawn let go behind the player? Jumps between far places, round after round, and counts what the
// graphics chip and the script hold at each. The first round also brings models never seen before; from the second
// on the same place must hold the same. Usage: node tools/perf/jumps.mjs --on=<switch,…> [--rounds=3] [--no-build]
// Result: test-results/perf/jumps.json, with the textures and buffers that are more than a round earlier, by what drew them.
import { writeFileSync } from 'node:fs';
import { args, launch, open, outFile, serve, stand, throughQueues } from './lib.mjs';

throughQueues('tools/perf/jumps.mjs');
const o = args();
const stop = await serve();
const browser = await launch();
const out = [];
try {
  const { page, readyMs, notes } = await open(browser, o.names, { quality: o.quality ?? 'medium' });
  console.log(`playable after ${readyMs} ms`);
  const places = await page.evaluate(() => {
    const t = window.__game.world.stream.tiles.map((t) => ({ x: t.x0 + 250, z: t.z0 + 250 }));
    const most = (f) => t.reduce((a, b) => (f(b) > f(a) ? b : a));
    const ends = { home: { x: 300, z: -640 }, 'north-west': most((p) => -p.x - p.z), 'south-west': most((p) => -p.x + p.z), 'north-east': most((p) => p.x - p.z), 'south-east': most((p) => p.x + p.z) };
    return Object.entries(ends).map(([name, p]) => {
      const a = window.__game.nearestRoad(p.x, p.z, { for: 'car' });
      return { name, x: a?.x ?? p.x, z: a?.z ?? p.z, deg: 0 };
    });
  });
  const before = {};
  for (let round = 1; round <= (Number(o.rounds) || 3); round++)
    for (const p of places) {
      await stand(page, p);
      const at = await page.evaluate(async () => {
        const g = window.__game;
        for (let i = 0; i < 3; i++) {
          globalThis.gc?.();
          await new Promise((r) => setTimeout(r, 400));
        }
        const mb = (m) => Math.round([...m.values()].reduce((a, b) => a + b, 0) / 1e6);
        const by = {};
        for (const [t, n] of window.__gpuBytes.textures) {
          const e = (by[window.__gpuBytes.names.get(t) ?? 'other'] ??= [0, 0]);
          e[0]++;
          e[1] += n / 1e6;
        }
        const s = g.world.stream.stats();
        const r = g.state().renderer;
        return { heapMB: Math.round(performance.memory.usedJSHeapSize / 1e6), textureMB: mb(window.__gpuBytes.textures), textures: window.__gpuBytes.textures.size, bufferMB: mb(window.__gpuBytes.buffers), buffers: window.__gpuBytes.buffers.size, geometries: r.geometries, solids: g.player.physics.world.colliders.len(), tiles: s.loaded.length, missing: s.missing, far: g.world.overview?.stats().held ?? 0, people: g.figures?.stats?.figures, by };
      });
      const was = before[p.name];
      const more = was ? Object.entries(at.by).map(([k, [n, MB]]) => [k, n - (was[k]?.[0] ?? 0), Math.round((MB - (was[k]?.[1] ?? 0)) * 10) / 10]).filter(([, n]) => n > 0).sort((a, b) => b[2] - a[2]).slice(0, 10) : [];
      before[p.name] = at.by;
      out.push({ round, place: p.name, ...at, by: undefined, more });
      console.log(JSON.stringify(out.at(-1)));
      writeFileSync(outFile('jumps.json'), JSON.stringify({ at: new Date().toISOString(), names: o.names, out }, null, 1));
    }
  console.log('notes', JSON.stringify([...notes]));
} finally {
  await browser.close();
  await stop?.();
}
process.exit(0);
