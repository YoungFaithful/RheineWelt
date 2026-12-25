// Does it work together? Starts the game with lists of switches, moves along a fixed way through the
// streets, on foot and by car, and looks for what must not happen: errors, moving cars, patrol cars or
// people inside something solid, cars that stand for ever, a player below the ground.
// Usage: node tools/perf/together.mjs [--only=<name,…>] [--no-build]   Result: test-results/perf/together.json
// and one picture each. Without --only every combination below is tried.
import { writeFileSync } from 'node:fs';
import { args, gpu, launch, open, outFile, serve, stand, systems, throughQueues } from './lib.mjs';

throughQueues('tools/perf/together.mjs');

const CENTRE = [{ name: 'Urdenbacher Allee', x: 300, z: -640 }, { name: 'residential street', x: 606, z: -400 }];
const FAR = [{ name: 'Frankfurter Straße bridge', x: 1226, z: -113 }, { name: 'north', x: -150, z: -3900 }, { name: 'east', x: 1650, z: 300 }];
const everything = systems();
const centre = everything.filter((n) => n !== 'fullWorld');
const COMBINATIONS = {
  'everything-centre': { on: centre, at: CENTRE, police: true },
  'everything-larger-world': { on: everything, at: [...CENTRE, ...FAR], police: true },
  'traffic-fullWorld': { on: ['traffic', 'fullWorld'], at: FAR },
  'traffic-barriers': { on: ['traffic', 'barriers'], at: CENTRE },
  'traffic-streetKit-parkedCars': { on: ['traffic', 'streetKit', 'parkedCars'], at: CENTRE },
  'blaulicht-traffic-barriers': { on: ['blaulicht', 'traffic', 'barriers'], at: CENTRE, police: true },
  'walkers-traffic': { on: ['walkers', 'traffic'], at: CENTRE },
};

/** 24 s at one place: 8 s on foot, 16 s by car, a look every quarter of a second. */
function move({ x, z, police }) {
  const g = window.__game;
  const p = g.player;
  const phys = p.physics;
  const [ALL, SOLID] = [0xffff, 0x0002 | 0x0020 | 0x0040]; // walls, barriers, posts and street objects
  let Box = null;
  phys.world.colliders.forEach((c) => (Box ??= c.shape.halfExtents ? c.shape.constructor : null));
  const faults = new Map();
  const report = (what, at, detail = '') => {
    const key = `${what}|${Math.round(at.x / 3)}|${Math.round(at.z / 3)}`;
    const f = faults.get(key) ?? { what, detail, x: +at.x.toFixed(1), z: +at.z.toFixed(1), looks: 0 };
    f.looks++;
    faults.set(key, f);
  };
  // something that does not move by itself and is in the box, from knee to chest
  const inside = (b, y) => {
    let found = null;
    const q = { x: 0, y: Math.sin(b.heading / 2), z: 0, w: Math.cos(b.heading / 2) };
    phys.world.intersectionsWithShape({ x: b.x, y: y + 0.95, z: b.z }, q, new Box(b.halfWidth - 0.12, 0.35, b.halfLength - 0.12), (c) => {
      if (c.parent()) return true;
      const id = phys.objectIds.get(c.handle);
      const member = c.collisionGroups() >>> 16;
      found = id ?? (member === 2 ? 'wall' : member === 0x20 ? 'invisible barrier' : `post or box ${JSON.stringify(c.shape.radius ?? c.shape.halfExtents)}`);
      return false;
    }, undefined, ((ALL << 16) | SOLID) >>> 0);
    return found;
  };
  const apart = (b, q) => {
    const [s, c] = [Math.sin(b.heading), Math.cos(b.heading)];
    const [dx, dz] = [q.x - b.x, q.z - b.z];
    return Math.hypot(Math.max(0, Math.abs(dx * s + dz * c) - b.halfLength), Math.max(0, Math.abs(dx * c - dz * s) - b.halfWidth));
  };
  const standing = new Map();
  const most = { vehicles: 0, walkers: 0, units: 0, stage: 0 };
  const look = () => {
    const cars = g.traffic()?.sim.vehicles ?? [];
    const people = g.walkers()?.list ?? [];
    const units = g.state().game.blaulicht?.units ?? [];
    most.vehicles = Math.max(most.vehicles, cars.length);
    most.walkers = Math.max(most.walkers, people.length);
    most.units = Math.max(most.units, units.length);
    most.stage = Math.max(most.stage, g.state().game.blaulicht?.stage ?? 0);
    for (const v of cars) {
      const b = v.body();
      const hit = inside(b, v.y);
      if (hit) report('moving car inside something solid', b, hit);
      for (const w of people) if (Math.abs(w.y - v.y) < 2 && v.v > 0.5 && apart(b, w) === 0) report('moving car drives through a person', w, `${w.mode}, car ${v.v.toFixed(1)} m/s`);
      for (const u of units) if (u.kind === 'car' && Math.abs(u.y - v.y) < 2 && apart(b, u) < 0.6) report('patrol car inside a moving car', u);
      const held = v.v < 0.1 ? (standing.get(v.id) ?? 0) + 0.25 : 0;
      standing.set(v.id, held);
      if (held === 15) report('car has not moved for 15 s', b, v.reason);
    }
    for (const u of units) {
      if (u.kind !== 'car') continue;
      const hit = inside({ x: u.x, z: u.z, heading: u.heading, halfLength: 2.2, halfWidth: 0.88 }, u.y);
      if (hit) report('patrol car inside something solid', u, hit);
    }
    for (const w of people) {
      if (w.mode === 'down' || w.mode === 'rise') continue;
      const hit = inside({ x: w.x, z: w.z, heading: 0, halfLength: 0.2, halfWidth: 0.2 }, w.y);
      if (hit) report('person inside something solid', w, hit);
    }
    const me = p.getPosition();
    const ground = g.world.groundAt(me.x, me.z);
    if (ground !== null && me.y < ground - 1.5) report('player below the ground', me);
  };
  const follow = (to, seconds, inCar) => {
    const way = g.route(p.getPosition(), to, { for: inCar ? 'car' : 'foot' }).points.map((q) => (Array.isArray(q) ? { x: q[0], z: q[1] } : q));
    let next = 0;
    for (let t = 0; t < seconds; t += 0.05) {
      const at = p.getPosition();
      while (next < way.length - 1 && Math.hypot(way[next].x - at.x, way[next].z - at.z) < (inCar ? 9 : 2)) next++;
      const q = way[next];
      const want = Math.atan2(-(q.x - at.x), -(q.z - at.z));
      if (inCar) {
        const off = Math.atan2(Math.sin(want - p.car.heading()), Math.cos(want - p.car.heading()));
        const fast = p.car.forwardSpeed() * 3.6 > (Math.abs(off) > 0.4 ? 18 : 42);
        g.setInput({ forward: fast ? -0.3 : 0.8, right: Math.max(-1, Math.min(1, -off * 3)), handbrake: false });
      } else {
        g.setCamera({ compassDeg: (-want * 180) / Math.PI });
        g.setInput({ forward: 1, right: 0, run: false });
      }
      g.advance(0.05);
      if (Math.round(t / 0.05) % 5 === 0) look();
    }
    g.setInput(null);
  };
  const goal = { x: x + 220, z: z + 140 };
  follow(goal, 8, false);
  const spot = g.nearestRoad(p.getPosition().x, p.getPosition().z, { for: 'car', maxDistance: 80 }) ?? p.getPosition();
  g.placeCar(spot.x, spot.z, (-(spot.heading ?? 0) * 180) / Math.PI);
  g.teleport(spot.x + 2, spot.z);
  p.enterVehicle(true);
  if (police && g.game.police) {
    const [fx, fz] = [Math.sin(spot.heading ?? 0), Math.cos(spot.heading ?? 0)];
    g.game.police.test.patrol(spot.x + fx * 35, spot.z + fz * 35, spot.heading ?? 0);
    g.advance(1);
    g.events.emit('deed.done', { deed: 'fahrzeugklau' });
  }
  follow(goal, 16, true);
  const end = g.state();
  const crash = { recoveries: p.car?.recoveries ?? 0, up: p.car ? +p.car.upY().toFixed(2) : null };
  const police2 = end.game.blaulicht ? { phase: end.game.blaulicht.phase, broken: end.game.blaulicht.broken ?? false } : null;
  return { faults: [...faults.values()], most, crash, police: police2, mode: end.player.mode, hits: g.traffic()?.sim.count.hits ?? 0, blocked: g.traffic()?.lanes.blocked.length ?? 0, edges: g.traffic()?.lanes.edges.length ?? 0 };
}

const o = args();
const names = o.only ? String(o.only).split(',') : Object.keys(COMBINATIONS);
const stop = await serve();
const browser = await launch();
const results = {};
for (const name of names) {
  const c = COMBINATIONS[name];
  console.log(`\n== ${name}: ${c.on.join(',')}`);
  let page;
  try {
    const t = await open(browser, c.on);
    page = t.page;
    if (!results.gpu) console.log(`graphics: ${(results.gpu = await gpu(page))}`);
    const places = [];
    for (const at of c.at) {
      await page.evaluate(() => window.__game.game.police?.test?.calm());
      await stand(page, { ...at, deg: 0 });
      const r = await page.evaluate(move, { ...at, police: !!c.police && at === c.at[0] });
      places.push({ place: at.name, ...r });
      await page.waitForTimeout(500);
      await page.screenshot({ path: outFile(`${name}-${places.length}.png`) });
      console.log(`  ${at.name}: ${JSON.stringify({ ...r, faults: r.faults.length })}`);
      for (const f of r.faults.slice(0, 12)) console.log(`     ${f.what} at ${f.x}, ${f.z} (${f.looks} looks) ${f.detail}`);
    }
    results[name] = { on: c.on, readyMs: t.readyMs, auto: t.auto, places, notes: [...t.notes].map(([k, n]) => `${n} x ${k}`) };
    console.log(`  ready after ${(t.readyMs / 1000).toFixed(1)} s, picks ${JSON.stringify(t.auto)}\n  notes:\n   ${results[name].notes.join('\n   ')}`);
  } catch (e) {
    results[name] = { on: c.on, failed: e.message };
    console.log(`  FAILED: ${e.message}`);
  }
  await page?.close();
  writeFileSync(outFile('together.json'), JSON.stringify(results, null, 1));
}
await browser.close();
stop();
process.exit(0);
