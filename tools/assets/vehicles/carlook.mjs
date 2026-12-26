// The same six cars in one street by day, at dusk and in rain, and what a picture costs: for before and after a change of the paint.
//   PORT=5183 node tools/assets/vehicles/carlook.mjs <folder> <name> [switches to leave off, by commas] [look|cost|tram|crash|drive|blow|camper|glint]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const [out, name, off = '', what = 'look'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chromium', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', ...(what === 'drive' ? ['--disable-gpu-vsync', '--disable-frame-rate-limit', '--enable-precise-memory-info', '--js-flags=--expose-gc'] : [])] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
page.on('pageerror', (e) => console.log('page error:', e.message));
page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && !/WebSocket|\[vite\]/.test(m.text()) && console.log(m.type(), m.text().slice(0, 1200)));
// GLINT=<number>: the paint with another limit for the sun in it, for a before
if (process.env.GLINT) await page.route('**/src/vehicles/paint.ts*', async (r) => { const a = await r.fetch(); await r.fulfill({ response: a, body: (await a.text()).replace(/const GLINT = [\d.]+/, `const GLINT = ${process.env.GLINT}`) }); });
await page.routeWebSocket(/.*/, () => {});
const parts = ['weather', 'streetKit', 'parkedCars', 'traffic', 'crash', 'carShade', 'carReflection', 'carGlass', 'trafficCoat', 'carDirt', 'carRims', 'carInteriors', 'airModels', 'planeModel', 'insideViews', 'perf', 'cabinLook', 'airCockpits', 'tramLook', 'rails'].filter((s) => !off.split(',').includes(s));
// the same dice for every drive, so that two of them meet the same traffic
if (what === 'drive' || what === 'blow') await page.addInitScript(() => { let s = 0x2005; Math.random = () => { s = (Math.imul(s, 1664525) + 1013904223) | 0; return (s >>> 0) / 4294967296; };
  // what goes to the graphics chip
  const sent = (window.__sent = { mb: 0, shapes: 0, pictures: 0, programs: 0, reads: 0 });
  const G = WebGL2RenderingContext.prototype;
  const tap = (name, f) => { const own = G[name]; G[name] = function (...a) { f(a); return own.apply(this, a); }; };
  tap('bufferData', ([, d]) => { sent.mb += (d?.byteLength ?? d ?? 0) / 1e6; sent.shapes++; });
  tap('bufferSubData', ([, , d]) => (sent.mb += (d?.byteLength ?? 0) / 1e6));
  for (const n of ['texSubImage2D', 'texImage2D', 'texStorage2D', 'compressedTexSubImage2D']) if (G[n]) tap(n, () => sent.pictures++);
  tap('linkProgram', () => { sent.programs++; (window.__linked ??= []).push(window.__game?.perf?.drawing || 'not while drawing'); });
  tap('readPixels', () => sent.reads++);
  tap('getBufferSubData', () => sent.reads++);
});
await page.goto(`http://127.0.0.1:${process.env.PORT || 5183}/?${what === 'camper' ? 'start=schloss&as=player&weather=clear&on=perf&off=blaulicht,cyclists' : what === 'blow' ? `as=player&weather=clear&on=perf&off=blaulicht,cyclists${off && `,${off}`}` : what === 'crash' ? 'as=player&weather=clear&off=blaulicht,cyclists' : what === 'drive' ? `as=player&weather=clear&on=perf&off=${off}` : `on=${parts.join()}`}`);
await page.waitForFunction(() => window.__game?.isReady(), null, { timeout: 400_000 });
const AT = { x: 606, z: -392, heading: Math.PI };
// CARS=<ids> and VIEWS=front,rear,wide,in,seat,eye and TIMES=day,dusk,rain,night pick others
const CARS = process.env.CARS?.split(',') ?? ['estate', 'suv_turbo', 'hatch_2000', 'saloon_80s', 'car_saloon_a', 'car_hatch_b'];
await page.evaluate((AT) => {
  const g = window.__game;
  g.start(true);
  g.holdTime(true);
  document.querySelector('#ui').style.display = 'none';
  g.teleport(AT.x + 4, AT.z);
}, AT);
const set = (preset, weather, quality) => page.evaluate(([preset, weather, quality]) => {
  const g = window.__game;
  g.setQuality(quality);
  g.setPreset(preset);
  g.weather.setWeather(weather, { now: true });
}, [preset, weather, quality]);
const place = async (id, view) => {
  if (view !== 'eye') return put(id, view);
  // first from outside: what the seat adds in shader programs would stop the picture
  const programs = () => page.evaluate(async () => {
    for (let i = 0; i < 20; i++) await new Promise((done) => requestAnimationFrame(done));
    return window.__game.perf.programs().length;
  });
  await put(id, 'in');
  const before = await programs();
  await put(id, view);
  const light = parts.includes('cabinLook') ? await page.evaluate(lightIn) : 'plain';
  console.log(id, 'light of the cabin:', light, '| programs', before, '->', await programs());
};
// until the cabin's light is worked out and faded in (src/vehicles/cabin-look/)
const lightIn = async () => {
  const g = window.__game;
  const from = performance.now();
  for (let pictures = 1; performance.now() - from < 60_000; pictures++) {
    await new Promise((done) => requestAnimationFrame(done));
    g.advance(1 / 60);
    let now = null;
    g.scene.traverse((o) => { now ??= o.material?.userData?.roomUniforms?.uRoomIn.value ?? null; });
    if (now === 1) return `${pictures} pictures, ${Math.round(performance.now() - from)} ms`;
    if (now === null && pictures > 20) return 'no cabin material found';
  }
  return 'not ready after 60 s';
};
const put = (id, view) => page.evaluate(({ id, AT, view }) => {
  const g = window.__game;
  g.freeCamera(null);
  if (g.player.driven?.()?.profile.id !== id) {
    g.teleport(AT.x + 3, AT.z);
    g.player.swapCar(id, AT);
    g.player.enterCar(g.player.cars()[0].id);
  }
  // the traffic in the row behind it: the pieces of one street, always the same
  const { sim } = g.traffic();
  sim.vehicles.length = 0;
  g.advance(1);
  const p = g.state().player.car;
  const y = p.ground ?? p.y - 0.5;
  const [s, c] = [Math.sin(AT.heading), Math.cos(AT.heading)];
  const w = (x, up, z) => [p.x + c * x + s * z, y + up, p.z - s * x + c * z];
  const { seat } = g.player.driven().profile;
  const far = { bus: 2.6, helicopter: 1.9 }[id] ?? 1;
  if (view === 'front') g.freeCamera(w(2.9 * far, 1.25 * far ** 0.5, -4.3 * far), w(-0.1, 0.55 * far, -0.1));
  else if (view === 'wide') g.freeCamera(w(-4.6 * far, 1.7 * far, 5.6 * far), w(0, 0.7 * far, 1));
  else if (view === 'rear') g.freeCamera(w(3.1 * far, 1.35 * far ** 0.5, 4.3 * far), w(-0.1, 0.55 * far, 0.1));
  // beside the driver's window; over the shoulder of whoever sits there
  else if (view === 'in') g.freeCamera(w(-seat.x + 1.35, seat.y + 1.12, seat.z - 0.75), w(seat.x + 0.3, seat.y + 0.55, seat.z - 0.1));
  // the game's own view from the driver's seat (src/player/inside/)
  else if (view === 'eye') {
    g.player.setView('seat');
    g.advance(0.5);
  }
  else if (view === 'seat') g.freeCamera(w(0.02, seat.y + 1.02, seat.z + 0.42), w(seat.x * 0.35, seat.y + 0.52, seat.z - 0.9));
  else g.freeCamera(w(3.6, 0.75, 1.6), w(0, 0.6, 0));
}, { id, AT, view });
if (what === 'drive') {
  // through traffic at a steady speed as players have it, without the limit of the screen's 60 pictures: env SPEED (km/h), SECONDS, VIEW
  await set('day', 'fair', process.env.QUALITY ?? 'high');
  await page.evaluate(() => { window.__game.teleport(1226, 300); window.__game.advance(0.2); });
  await page.waitForFunction(() => window.__game.nearestRoad(1226, 300, { for: 'car', maxDistance: 300 }), null, { timeout: 60_000, polling: 300 });
  const r = await page.evaluate(async ({ kmh, seconds, view }) => {
    const g = window.__game;
    const p = g.player;
    g.freeCamera(null);
    const a = g.nearestRoad(1226, 300, { for: 'car', maxDistance: 300 });
    const way = g.route({ x: a.x, z: a.z }, { x: -150, z: -3900 }, { for: 'car' }).points;
    g.teleport(a.x + 2, a.z);
    p.swapCar('estate', { x: a.x, z: a.z, heading: Math.PI });
    p.enterVehicle(true);
    p.setView(view);
    g.holdTime(false);
    await new Promise((done) => setTimeout(done, 12_000));
    // what is held, after tidying up; and by whom the shapes are held
    const held = () => {
      globalThis.gc?.();
      const seen = new Map();
      g.scene.traverse((o) => {
        if (!o.geometry || seen.has(o.geometry)) return;
        const bytes = [...Object.values(o.geometry.attributes), o.geometry.index].reduce((sum, a) => sum + (a?.array?.byteLength ?? 0), 0);
        let top = o;
        while (top.parent && top.parent !== g.scene) top = top.parent;
        seen.set(o.geometry, { bytes, of: top.name || top.type });
      });
      const by = {};
      for (const { bytes, of } of seen.values()) by[of] = (by[of] ?? 0) + bytes / 1e6;
      return { heapMB: Math.round(performance.memory.usedJSHeapSize / 1e6), geometries: g.state().renderer.geometries, shapes: Object.fromEntries(Object.entries(by).filter(([, v]) => v > 4).map(([k, v]) => [k, Math.round(v)])) };
    };
    const before = held();
    const speed = kmh / 3.6;
    const [frames, calls, triangles, near, slow] = [[], [], [], [], []];
    let [next, metres, still, stuck, was] = [0, 0, 0, 0, { ...p.car.position() }];
    await new Promise((done) => {
      let last = performance.now();
      g.perf.slowDraws.length = 0;
      const began = last;
      let sentWas = { ...window.__sent };
      const end = last + seconds * 1000;
      const tick = (now) => {
        const at = p.car.position();
        const moved = Math.hypot(at.x - was.x, at.z - was.z);
        metres += moved;
        still = moved < (speed * (now - last)) / 4000 ? still + now - last : 0;
        was = { ...at };
        frames.push(now - last);
        const s0 = sentWas;
        sentWas = { ...window.__sent };
        if (now - last > 40) slow.push({ s: Math.round((now - began) / 100) / 10, ms: Math.round(now - last), script: Math.round(g.perf.last.ms), sent: Object.entries(sentWas).filter(([k, v]) => v - s0[k] > 0.05).map(([k, v]) => `${k} ${Math.round((v - s0[k]) * 10) / 10}`).join(', '), ...Object.fromEntries(Object.entries(g.perf.last.systems).filter(([, v]) => v > 4).map(([k, v]) => [k, Math.round(v)])) });
        last = now;
        if (frames.length % 20 === 0) {
          const { calls: c, triangles: t } = g.state().renderer;
          calls.push(c);
          triangles.push(t);
          near.push(g.traffic().sim.vehicles.filter((v) => Math.hypot(v.x - at.x, v.z - at.z) < 150).length);
        }
        while (next < way.length - 1 && Math.hypot(way[next].x - at.x, way[next].z - at.z) < Math.max(14, speed / 3)) next++;
        const [dx, dz] = [way[next].x - at.x, way[next].z - at.z];
        const d = Math.hypot(dx, dz) || 1;
        if (still > 1500) {
          [stuck, still, next] = [stuck + 1, 0, Math.min(way.length - 1, next + 2)];
          g.placeCar(way[next].x, way[next].z, (Math.atan2(dx, -dz) * 180) / Math.PI);
          if (p.mode === 'foot') p.enterVehicle(true);
        } else {
          p.car.body.setLinvel({ x: (dx / d) * speed, y: Math.min(p.car.body.linvel().y, 1), z: (dz / d) * speed }, true);
          const yaw = Math.atan2(-dx, -dz);
          p.car.body.setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }, true);
        }
        if (now < end && next < way.length - 1) requestAnimationFrame(tick);
        else done();
      };
      requestAnimationFrame(tick);
    });
    const f = frames.slice(20).sort((x, y) => x - y);
    const at = (l, share) => Math.round([...l].sort((x, y) => x - y)[Math.min(l.length - 1, Math.floor(l.length * share))] * 10) / 10;
    const mean = (l) => Math.round((l.reduce((x, y) => x + y, 0) / l.length) * 100) / 100;
    return { car: p.driven().profile.id, view: p.viewNow?.(), metres: Math.round(metres), stuck, frames: f.length, meanMs: mean(f), median: at(f, 0.5), p95: at(f, 0.95), p99: at(f, 0.99), longest: at(f, 1), over33: f.filter((x) => x > 33.4).length, calls: at(calls, 0.5), callsMost: at(calls, 1), triangles: at(triangles, 0.5), cars150m: mean(near), before, after: held(), slow, slowDraws: g.perf.slowDraws.map((d) => `${Math.round(d.ms)} ms ${d.part} | ${d.object} | ${d.material}`) };
  }, { kmh: Number(process.env.SPEED ?? 100), seconds: Number(process.env.SECONDS ?? 60), view: process.env.VIEW ?? 'chase' });
  console.log(name, off || 'all on', JSON.stringify(r));
  writeFileSync(`${out}/drive-${name}.txt`, JSON.stringify({ off, ...r }) + '\n');
  await page.screenshot({ path: `${out}/drive-${name}.jpg`, type: 'jpeg', quality: 85 });
} else if (what === 'crash' || what === 'blow') {
  // straight at a house wall at 60 and at 100 km/h: the moment, then the driver's place and the outside; env CARS, SPEEDS
  const go = (f, a) => page.evaluate(f, a);
  await go(() => { window.__game.holdTime(true); window.__game.teleport(610, -392); window.__game.advance(1); });
  await set('day', 'fair', 'high');
  await page.waitForTimeout(8000);
  const wall = await go(() => {
    const g = window.__game;
    const w = g.player.physics.world;
    const ahead = (x, y, z, h) => {
      const hit = w.castRay({ origin: { x, y, z }, dir: { x: -Math.sin(h), y: 0, z: -Math.cos(h) } }, 18, true);
      return hit && (hit.collider.collisionGroups() >>> 16) & 2 ? hit.timeOfImpact ?? hit.toi : null;
    };
    const me = g.player.getPosition();
    let best = null;
    for (let dx = -120; dx <= 120; dx += 8) for (let dz = -120; dz <= 120; dz += 8) {
      const [x, z] = [me.x + dx, me.z + dz];
      const y = g.world.standAt(x, z);
      if (y === null) continue;
      // outside: houses are solid from within as well, but not drawn; and not under a roof
      if (w.castRay({ origin: { x, y: y + 1, z }, dir: { x: 0, y: 1, z: 0 } }, 60, true) || w.castRay({ origin: { x, y: y + 60, z }, dir: { x: 0, y: -1, z: 0 } }, 57, true)) continue;
      const road = g.nearestRoad(x, z, { for: 'car', maxDistance: 25 });
      if (!road) continue;
      for (let k = 0; k < 24; k++) {
        const h = (k / 24) * 2 * Math.PI;
        const [a, b, c] = [-0.9, 0, 0.9].map((o) => ahead(x + o * Math.cos(h), y + 0.7, z - o * Math.sin(h), h));
        if (!a || !b || !c || Math.min(a, b, c) < 7 || b > 14 || Math.abs(a - c) > 0.12) continue;
        // a house, not a shelter or a fence: it stands as far off four and seven metres up
        if (![4, 7].every((up) => { const d = ahead(x, y + up, z, h); return d && Math.abs(d - b) < 0.6; })) continue;
        const y2 = g.world.standAt(x - Math.sin(h) * (b - 1), z - Math.cos(h) * (b - 1));
        if (y2 === null || Math.abs(y2 - y) > 0.25) continue;
        if (!best || Math.abs(a - c) < best.off) best = { x, z, heading: h, far: b, off: Math.abs(a - c) };
      }
    }
    return best;
  });
  console.log('wall', JSON.stringify(wall));
  if (wall) {
    await go((v) => { const g = window.__game; g.teleport(v.x, v.z); g.advance(0.5); const s = Math.sin(v.heading), c = Math.cos(v.heading); g.freeCamera([v.x + 9 * c + 4 * s, g.world.standAt(v.x, v.z) + 4, v.z - 9 * s + 4 * c], [v.x - 6 * s, g.world.standAt(v.x, v.z) + 1, v.z - 6 * c]); }, wall);
    await page.waitForTimeout(4000);
    await page.screenshot({ path: `${out}/place.jpg`, type: 'jpeg', quality: 85 });
  }
  if (!wall) throw new Error('no wall');
  if (what === 'blow') {
    // the first blows after the page has loaded, in the game's own time: what each picture round them costs; then the shapes and pictures anew
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Profiler.enable');
    await cdp.send('Profiler.setSamplingInterval', { interval: 500 });
    await go((wall) => { const g = window.__game; g.freeCamera(null); g.teleport(wall.x + 3, wall.z); g.player.swapCar('estate', wall); }, wall);
    // env EARLY=milliseconds: the first blow so soon after getting in (and half a second of driving)
    const early = process.env.EARLY === undefined ? null : Number(process.env.EARLY);
    if (early === null) await go(() => { const g = window.__game; g.player.enterCar(g.player.cars()[0].id); g.player.setView('chase'); g.advance(0.5); });
    await page.waitForTimeout(6000);
    for (let n = 1; n <= Number(process.env.BLOWS ?? 4); n++) {
      if (n > 1 || early === null) await go((wall) => { const g = window.__game; g.holdTime(true); g.player.placeCar(wall.x, wall.z, wall.heading); g.advance(0.6); g.player.mendVehicle(null); g.advance(0.2); }, wall);
      await page.waitForTimeout(3000);
      await cdp.send('Profiler.start');
      const r = await go(async ({ kmh, early }) => {
        const g = window.__game;
        const got = performance.now();
        if (early !== null) { g.player.enterCar(g.player.cars()[0].id); g.player.setView('chase'); }
        const h = g.player.getHeading();
        const mark = performance.now();
        (function __calibration() { while (performance.now() < mark + 40); })();
        await new Promise((r) => setTimeout(r, early ?? 300));
        g.perf.slowDraws.length = 0;
        window.__linked = [];
        const known = new Set(g.perf.programs());
        g.player.car.body.setLinvel({ x: (-Math.sin(h) * kmh) / 3.6, y: 0, z: (-Math.cos(h) * kmh) / 3.6 }, true);
        g.holdTime(false);
        const was = JSON.stringify(g.crash().last);
        const list = [];
        let [last, at, sent] = [performance.now(), -1, { ...window.__sent }];
        await new Promise((done) => {
          const tick = () => {
            const now = performance.now();
            const s = window.__sent;
            list.push({ from: last, ms: Math.round(now - last), script: Math.round(g.perf.last.ms), sent: Object.entries(s).filter(([k, v]) => v - sent[k] > 0.05).map(([k, v]) => `${k} ${Math.round((v - sent[k]) * 10) / 10}`).join(', '), systems: Object.entries(g.perf.last.systems).filter(([, v]) => v > 3).map(([k, v]) => `${k} ${Math.round(v)}`).join(', ') });
            [last, sent] = [now, { ...s }];
            if (at < 0 && JSON.stringify(g.crash().last) !== was) at = list.length - 1;
            if (list.length > 400 || (at >= 0 && list.length > at + 40)) done();
            else requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        });
        g.holdTime(true);
        const round = list.slice(Math.max(0, at - 2), at + 40);
        return { mark, after: Math.round((list[at]?.from ?? 0) - got), strength: g.crash().last?.strength, worst: Math.max(...round.map((x) => x.ms)), slow: round.map((x, i) => ({ i: i - 2, ...x })).filter((x) => x.ms > 24), programs: g.perf.programs().filter((k) => !known.has(k)).map((k) => k.slice(0, 40)), linked: window.__linked, slowDraws: g.perf.slowDraws.map((d) => `${d.ms} ms ${d.part} | ${d.object} | ${d.material}${d.shadow ? ' (shadow)' : ''}`) };
      }, { kmh: 60, early: n === 1 ? early : null });
      const { profile } = await cdp.send('Profiler.stop');
      const nodes = new Map(profile.nodes.map((x) => [x.id, x]));
      const parent = new Map(profile.nodes.flatMap((x) => (x.children ?? []).map((c) => [c, x.id])));
      const t = [];
      let at = profile.startTime;
      for (const d of profile.timeDeltas) t.push((at += d));
      const mark = profile.samples.findIndex((id) => nodes.get(id).callFrame.functionName === '__calibration');
      const shift = t[mark] / 1000 - r.mark;
      console.log(`BLOW ${name} ${n}: worst ${r.worst} ms, ${r.after} ms after the start, strength ${r.strength?.toFixed(1)}, new programs ${r.programs.length} ${JSON.stringify(r.programs)}, linked for ${JSON.stringify(r.linked)}\n   ${r.slowDraws.join('\n   ')}`);
      for (const x of r.slow.sort((a, b) => b.ms - a.ms).slice(0, 4)) {
        const [own, under] = [{}, {}];
        for (let i = 1; i < t.length; i++) {
          const when = t[i] / 1000 - shift;
          if (when < x.from || when > x.from + x.ms) continue;
          const names = [];
          for (let id = profile.samples[i]; id !== undefined; id = parent.get(id)) names.push(nodes.get(id).callFrame.functionName || '?');
          own[names[0]] = (own[names[0]] ?? 0) + profile.timeDeltas[i] / 1000;
          for (const k of new Set(names)) under[k] = (under[k] ?? 0) + profile.timeDeltas[i] / 1000;
        }
        const top = (m, k) => Object.entries(m).filter(([a, v]) => v > 1.5 && a !== '(root)').sort((a, b) => b[1] - a[1]).slice(0, k).map(([a, v]) => `${a} ${v.toFixed(0)}`).join(', ');
        console.log(`   picture ${x.i}: ${x.ms} ms, script ${x.script}, sent ${x.sent}, ${x.systems}\n      own ${top(own, 10)}\n      under ${top(under, 24)}`);
      }
    }
    await browser.close();
    process.exit(0);
  }
  const shoot = async (file) => { await page.waitForTimeout(1200); await page.screenshot({ path: `${out}/${file}.jpg`, type: 'jpeg', quality: 90 }); };
  const eye = async (file) => { await go(() => { const g = window.__game; g.freeCamera(null); g.player.setView('seat'); g.advance(0.3); }); await shoot(file); };
  const outside = async (file) => {
    for (const [side, right, up, front] of [['left', -2.6, 1.3, 4.6], ['right', 2.6, 1.3, 4.6], ['window', -1.9, 1.15, 0.5]]) {
      await go(({ right, up, front }) => {
        const g = window.__game;
        const [p, h] = [g.player.car.position(), g.player.getHeading()];
        const [s, c] = [Math.sin(h), Math.cos(h)];
        g.freeCamera([p.x + right * c - front * s, p.y - 0.5 + up, p.z - right * s - front * c], [p.x - (front > 1 ? 0.8 : -0.1) * s, p.y + (front > 1 ? 0.1 : 0.35), p.z - (front > 1 ? 0.8 : -0.1) * c]);
        g.advance(0.02);
      }, { right, up, front });
      await shoot(`${file}-${side}`);
    }
  };
  for (const id of CARS) {
    await go(({ id, wall }) => { const g = window.__game; g.freeCamera(null); g.teleport(wall.x + 3, wall.z); g.player.swapCar(id, wall); g.player.enterCar(g.player.cars()[0].id); g.advance(0.5); }, { id, wall });
    await page.waitForTimeout(3000);
    for (const kmh of (process.env.SPEEDS ?? '60,100').split(',').map(Number)) {
      const start = () => go((wall) => { const g = window.__game; g.freeCamera(null); g.player.placeCar(wall.x, wall.z, wall.heading); g.advance(0.6); g.player.mendVehicle(null); g.advance(0.2); }, wall);
      await start();
      if (kmh === Number((process.env.SPEEDS ?? '60,100').split(',')[0])) {
        await eye(`${id}-0-eye`);
        await go(() => { const g = window.__game; g.player.setView('chase'); g.advance(0.3); });
        await outside(`${id}-0`);
      }
      const said = await go((kmh) => {
        const g = window.__game;
        const h = g.player.getHeading();
        g.player.car.body.setLinvel({ x: (-Math.sin(h) * kmh) / 3.6, y: 0, z: (-Math.cos(h) * kmh) / 3.6 }, true);
        const was = JSON.stringify(g.crash().last);
        for (let i = 0; i < 120 && JSON.stringify(g.crash().last) === was; i++) g.advance(1 / 60);
        g.advance(0.12);
        const c = g.crash();
        const v = g.player.car.body.linvel();
        return { mode: g.player.mode, left: Math.round(Math.hypot(v.x, v.z) * 3.6), last: c.last, damage: { ...c.damage, marks: c.damage?.marks?.length } };
      }, kmh);
      console.log(id, kmh, JSON.stringify(said));
      await go(() => { const g = window.__game; g.advance(1.5); });
      await eye(`${id}-${kmh}-eye`);
      // back on the free ground with the damage, for the outside
      await go((wall) => { const g = window.__game; g.player.placeCar(wall.x, wall.z, wall.heading); g.advance(0.6); }, wall);
      await eye(`${id}-${kmh}-eye-free`);
      await go(() => { const g = window.__game; g.player.setView('chase'); g.advance(0.3); }); // from the seat only his arms are drawn
      await outside(`${id}-${kmh}`);
      console.log(id, kmh, 'afterwards', await go(() => window.__game.player.mode));
    }
  }
} else if (what === 'camper') {
  // the camping estate at the first camp: its tent by the player's own key, shut, half way, open, day and night, black and brown, and from the seat
  const go = (f, a) => page.evaluate(f, a);
  const hint = () => go(() => window.__game.state().game?.hint ?? window.__game.state().hint);
  const shot = async (n) => { await page.waitForTimeout(1500); await page.screenshot({ path: `${out}/camper-${n}-${name}.jpg`, type: 'jpeg', quality: 90 }); };
  if (process.env.CAMP) {
    // CAMP=1: at the camps where one stands ready (needs the larger world): come on foot, look, get in, make camp with its tent, sleep place, drive off
    const { stands } = JSON.parse(readFileSync('regions/de-0211-duesseldorf/content/camp/campers.json', 'utf8'));
    await go(() => { document.querySelector('#ui').style.display = ''; });
    for (const s of stands) {
      await go((s) => { const g = window.__game; g.freeCamera(null); if (g.player.mode === 'car') g.player.exitVehicle(); g.teleport(s.x + 60, s.z + 25); g.holdTime(false); }, s);
      await page.waitForTimeout(12000);
      await go((s) => window.__game.teleport(s.x + 3, s.z + 1), s);
      await page.waitForTimeout(6000);
      const id = `camper-${s.id}`;
      const at = () => go((id) => { const g = window.__game; const c = g.player.cars().find((c) => c.id === id); const p = c?.car.position(); return c && { x: +p.x.toFixed(1), z: +p.z.toFixed(1), up: +c.car.upY().toFixed(3), road: g.nearestRoad(p.x, p.z, { for: 'car', maxDistance: 80 }) }; }, id);
      console.log(s.id, 'stands', JSON.stringify(await at()), 'hint', await hint());
      const look = (n, dx, up, dz) => go(([id, dx, up, dz]) => { const g = window.__game; const p = g.player.cars().find((c) => c.id === id).car.position(); g.freeCamera([p.x + dx, p.y + up, p.z + dz], [p.x, p.y + 0.7, p.z]); }, [id, dx, up, dz]).then(() => shot(`${s.id}-${n}`));
      await look('1-stands', 7, 3, 7);
      await look('2-stands', -9, 4, 6);
      await go(() => window.__game.freeCamera(null));
      await go(() => window.__game.press('interact'));
      await page.waitForTimeout(3000);
      console.log('in', await go(() => window.__game.player.mode), await hint());
      await go(() => window.__game.press('interact'));
      await page.waitForTimeout(4000);
      const camp = () => go(() => window.__game.state().game.street.camp.camp);
      console.log('camp', JSON.stringify(await camp()), await hint());
      await shot(`${s.id}-3-camp`);
      await go(() => window.__game.press('interact'));
      await page.waitForTimeout(1200);
      await shot(`${s.id}-6-menu`);
      await go(() => window.__game.press('decline'));
      await page.waitForTimeout(800);
      await look('4-camp', -8, 3.5, 7);
      await set('night', 'fair', 'high');
      await page.waitForTimeout(3000);
      await look('5-camp-night', -8, 3.5, 7);
      await set('day', 'fair', 'high');
      await go((id) => { const g = window.__game; g.freeCamera(null); g.player.enterCar(id); }, id);
      await page.waitForTimeout(1500);
      const lid = () => go((id) => +window.__game.player.pictureOf(id).root.getObjectByName('lid').rotation.x.toFixed(2), id);
      console.log('in the car, lid', await lid());
      await go(() => window.__game.setInput({ forward: 1, right: 0 }));
      for (let i = 0; i < 5; i++) { await page.waitForTimeout(400); console.log('drives', await go(() => window.__game.player.getSpeed().toFixed(1)), 'lid', await lid()); }
      await go(() => window.__game.setInput(null));
      await page.waitForTimeout(2500);
      console.log('camp afterwards', JSON.stringify(await camp()));
    }
    await browser.close();
    process.exit(0);
  }
  const S = JSON.parse(process.env.AT ?? '{"x":606,"z":-392,"heading":3.14159}');
  await go((S) => { const g = window.__game; document.querySelector('#ui').style.display = ''; g.teleport(S.x + 3, S.z); g.player.swapCar('estate_camper', S); g.player.enterCar(g.player.cars()[0].id); g.player.setView('chase'); g.advance(1); }, S);
  await page.waitForTimeout(5000);
  const cam = (x, up, z, tx = 0, ty = 1.2, tz = 0.6) => go(([x, up, z, tx, ty, tz]) => {
    const g = window.__game;
    const p = g.player.car.position();
    const h = g.player.car.heading();
    const y = p.y - g.player.car.rideHeight;
    const [s, c] = [Math.sin(h), Math.cos(h)];
    const w = (x, up, z) => [p.x + c * x + s * z, y + up, p.z - s * x + c * z];
    g.freeCamera(w(x, up, z), w(tx, ty, tz));
  }, [x, up, z, tx, ty, tz]);
  // real time for the key: the hint, then the time and the pictures it takes
  await go(() => { window.__game.freeCamera(null); window.__game.holdTime(false); });
  await page.waitForTimeout(2500);
  console.log('hint in the car:', await hint());
  await shot('1-hint');
  const pop = () => go(async () => {
    const g = window.__game;
    const sent = window.__game.perf?.programs?.().length;
    const list = [];
    g.press('decline');
    const t0 = performance.now();
    let last = t0;
    await new Promise((done) => { const tick = () => { const now = performance.now(); list.push(now - last); last = now; now - t0 > 2600 ? done() : requestAnimationFrame(tick); }; requestAnimationFrame(tick); });
    return { up: g.player.pictureOf(g.player.cars()[0].id)?.root.getObjectByName('lid')?.rotation.x, worst: Math.round(Math.max(...list)), mean: +(list.reduce((a, b) => a + b, 0) / list.length).toFixed(1), programs: [sent, g.perf?.programs?.().length] };
  });
  console.log('open', JSON.stringify(await pop()), await hint());
  await shot('2-chase-open');
  console.log('shut', JSON.stringify(await pop()), await hint());
  console.log('open again', JSON.stringify(await pop()));
  // drives off with it
  const drive = await go(async () => {
    const g = window.__game;
    g.setInput({ forward: 1, right: 0 });
    await new Promise((r) => setTimeout(r, 2500));
    const r = { speed: g.player.getSpeed(), lid: g.player.pictureOf(g.player.cars()[0].id)?.root.getObjectByName('lid')?.rotation.x };
    g.setInput({ handbrake: true });
    await new Promise((r) => setTimeout(r, 3500));
    g.setInput(null);
    return r;
  });
  console.log('drives off', JSON.stringify(drive), 'then', await hint());
  // on foot beside it
  await go(() => window.__game.player.exitVehicle());
  await page.waitForTimeout(1500);
  console.log('hint on foot:', await hint());
  console.log('open on foot', JSON.stringify(await pop()));
  await shot('3-on-foot');
  await pop();
  await go((S) => { const g = window.__game; g.player.enterCar(g.player.cars()[0].id); g.player.placeCar(S.x, S.z, S.heading); }, S);
  await page.waitForTimeout(1500);
  const views = { side: [4.6, 1.9, 1.6, 0, 1.4, 0.7], rear: [3.2, 2.2, 5.6, 0, 1.4, 0.9], front: [-3.4, 1.7, -4.4, 0, 1.2, 0.2], letters: [2, 1.75, 1.2, 0.3, 1.62, 1.1] };
  await go(() => { document.querySelector('#ui').style.display = 'none'; });
  for (const [time, preset] of [['day', 'day'], ['night', 'night']]) {
    await set(preset, 'fair', 'high');
    await page.waitForTimeout(3000);
    for (const state of ['shut', 'open']) {
      if (state === 'open') await pop();
      for (const [v, at] of Object.entries(views)) { await cam(...at); await shot(`${time}-${state}-${v}`); }
      await go(() => { const g = window.__game; g.freeCamera(null); g.player.setView('seat'); });
      await shot(`${time}-${state}-seat`);
      await cam(-0.05, 1.25, 1.0, -0.1, 1.3, -1);
      await shot(`${time}-${state}-lining`);
      await go(() => { const g = window.__game; g.freeCamera(null); g.player.setView('chase'); });
      await page.waitForTimeout(500);
    }
    if (time === 'day') {
      await go(() => { const g = window.__game; g.player.lookOf(g.player.cars()[0].id, { tent: 'brown' }); });
      await cam(...views.side);
      await shot('day-brown');
      await go(() => { const g = window.__game; g.player.lookOf(g.player.cars()[0].id, {}); });
    }
    await pop();
  }
} else if (what === 'tram') {
  // the first trams that come by near the start of the line, by day and at dusk
  // env STOCK=low,new,old: one picture set for each kind of tram
  const ends = [[900, -860], [290, -1010], [20, -1100]];
  for (const stock of (process.env.STOCK ?? 'low,new,old').split(',')) for (const [x, z] of ends) {
    const found = await page.evaluate(([x, z, stock]) => {
      const g = window.__game;
      g.freeCamera(null);
      g.teleport(x, z);
      for (let k = 0; k < 60; k++) {
        g.advance(3);
        // one far away: go and look there
        const far = k % 10 === 0 && g.traffic().trains().find((t) => t.parts[0].id.startsWith(`${stock}_`));
        if (far) { [x, z] = [far.parts[0].x, far.parts[0].z]; g.teleport(x, z); g.advance(1); }
        const near = g.traffic().trains().flatMap((t) => t.parts.filter((p) => p.shown && p.id.startsWith(`${stock}_`))).filter((p) => Math.hypot(p.x - x, p.z - z) < 350);
        if (!near.length) continue;
        // only where nothing stands between the camera and him
        const p = near[0];
        const [s, c] = [Math.sin(p.heading), Math.cos(p.heading)];
        const clear = (side, ahead) => {
          const [ex, ez] = [p.x + c * side - s * ahead, p.z - s * side - c * ahead];
          const d = Math.hypot(p.x - ex, p.z - ez);
          const o = { x: ex, y: p.y + 2.2, z: ez };
          const hit = g.player.physics.world.castRay({ origin: o, dir: { x: (p.x - ex) / d, y: -0.03, z: (p.z - ez) / d } }, d, true);
          return !hit || (hit.timeOfImpact ?? hit.toi) > d - 2;
        };
        if (k < 50 && !(clear(7, 9) && clear(9, -6) && clear(9, 0) && clear(9, 4))) continue;
        return { id: p.id, x: p.x, z: p.z };
      }
      return null;
    }, [x, z, stock]);
    console.log('tram', stock, x, z, JSON.stringify(found));
    if (!found) continue;
    for (const [time, preset] of [['day', 'day'], ['dusk', 'dusk'], ['night', 'night']]) {
      await set(preset, 'fair', 'high');
      for (const [view, side, ahead] of [['front', 7, 9], ['side', 9, -6]]) {
        await page.evaluate(([side, ahead, stock]) => {
          const g = window.__game;
          const me = g.state().player;
          const p = g.traffic().trains().flatMap((t) => t.parts.filter((q) => q.shown && q.id.startsWith(`${stock}_`))).sort((a, b) => Math.hypot(a.x - me.x, a.z - me.z) - Math.hypot(b.x - me.x, b.z - me.z))[0];
          const [s, c] = [Math.sin(p.heading), Math.cos(p.heading)];
          const w = (x, z) => [p.x + c * x + s * z, p.z - s * x + c * z];
          const [ex, ez] = w(side, -ahead);
          const [lx, lz] = w(0, 0);
          g.freeCamera([ex, p.y + 2.2, ez], [lx, p.y + 1.7, lz]);
        }, [side, ahead, stock]);
        await page.waitForTimeout(3000);
        await page.screenshot({ path: `${out}/tram-${stock}-${time}-${view}-${name}.jpg`, type: 'jpeg', quality: 90 });
      }
    }
    break;
  }
} else if (what === 'glint') {
  // the sun in the paint: once round each car, and of each round the two pictures with the most white in them; env CARS, TIMES
  for (const time of (process.env.TIMES ?? 'day,dusk').split(',')) for (const id of CARS) {
    await set(time, 'clear', 'high');
    await put(id, 'front');
    await page.waitForTimeout(4000);
    const round = [];
    for (let i = 0; i < 24; i++) {
      await page.evaluate((i) => {
        const g = window.__game;
        const p = g.state().player.car;
        const y = p.ground ?? p.y - 0.5;
        const [a, far, up] = [(i / 12) * Math.PI * 2, 5.5, i < 12 ? 1.6 : 2.6];
        g.freeCamera([p.x + Math.sin(a) * far, y + up, p.z + Math.cos(a) * far], [p.x, y + 0.7, p.z]);
      }, i);
      await page.waitForTimeout(500);
      const shot = await page.screenshot({ type: 'jpeg', quality: 90 });
      const white = await page.evaluate(async (data) => {
        const img = await createImageBitmap(await (await fetch(`data:image/jpeg;base64,${data}`)).blob());
        const c = new OffscreenCanvas(320, 180).getContext('2d');
        c.drawImage(img, 0, 0, 320, 180);
        const d = c.getImageData(60, 60, 200, 100).data;
        let n = 0;
        for (let k = 0; k < d.length; k += 4) if (Math.min(d[k], d[k + 1], d[k + 2]) > 215) n++;
        return n / 200;
      }, shot.toString('base64'));
      round.push({ i, white, shot });
    }
    // the first run chooses the places, a later one into the same folder shows the same
    const kept = `${out}/${id}-${time}-glint.json`;
    const pick = existsSync(kept) ? JSON.parse(readFileSync(kept, 'utf8')) : null;
    const best = pick ? pick.map((i) => round[i]) : [...round].sort((a, b) => b.white - a.white).slice(0, 2);
    console.log('GLINT', name, `${id}-${time}`, JSON.stringify(best.map((r) => r.i)), 'white % in all 24:', round.map((r) => r.white.toFixed(1)).join(' '));
    writeFileSync(kept, JSON.stringify(best.map((r) => r.i)));
    for (const [n, r] of best.entries()) writeFileSync(`${out}/${id}-${time}-glint${n}-${name}.jpg`, r.shot);
  }
} else if (what === 'look') {
  for (const [time, preset, weather] of [['day', 'day', 'fair'], ['dusk', 'dusk', 'fair'], ['rain', 'day', 'rain'], ['night', 'night', 'fair']].filter(([t]) => (process.env.TIMES ?? 'day,dusk,rain').split(',').includes(t))) {
    await set(preset, weather, 'high');
    for (const id of CARS) for (const view of (process.env.VIEWS ?? 'front').split(',')) {
      try {
        await place(id, view);
        await page.waitForTimeout(2000);
        await page.evaluate(() => window.__game.advance(0.1)); // time is held: a file that came meanwhile gets its wheels and paint in the next step
        await page.waitForTimeout(1500);
        await page.screenshot({ path: `${out}/${id}-${time}${view === 'front' ? '' : `-${view}`}-${name}.jpg`, type: 'jpeg', quality: 90 });
        console.log(id, time);
      } catch (e) { console.log('no picture of', id, String(e).slice(0, 200)); }
    }
  }
  // traffic and parked cars in the street; the last car of the list still stands there, and a bus would hold the camera
  if ((process.env.VIEWS ?? 'front').includes('front')) {
    await set('day', 'fair', 'high');
    await page.evaluate((AT) => { const g = window.__game; g.freeCamera(null); g.teleport(AT.x, AT.z, 180); g.advance(14); const y = g.world.standAt(AT.x, AT.z) ?? 0; g.freeCamera([AT.x, y + 2.2, AT.z - 4], [AT.x, y + 0.6, AT.z + 16]); }, AT);
    await page.waitForTimeout(3500);
    await page.screenshot({ path: `${out}/street-day-${name}.jpg`, type: 'jpeg', quality: 90 });
  }
} else {
  const lines = [];
  for (const quality of ['low', 'high']) {
    await set('day', 'fair', quality);
    await place('estate', 'front');
    await page.waitForTimeout(4000);
    const r = await page.evaluate(async () => {
      const g = window.__game;
      const f = g.benchFrames(150).slice(30);
      const mid = (l) => l.sort((a, b) => a - b)[l.length >> 1];
      const p95 = (l) => l.sort((a, b) => a - b)[Math.floor(l.length * 0.95)];
      return { script: mid(f.map((q) => q.script)), all: mid(f.map((q) => q.all)), p95: p95(f.map((q) => q.all)), round: g.surroundings?.(), info: g.state().renderer, look: g.look().pixelRatio };
    });
    lines.push(JSON.stringify({ name, quality, ...r }));
    console.log(lines.at(-1));
  }
  writeFileSync(`${out}/cost-${name}.txt`, lines.join('\n') + '\n');
}
await browser.close();
