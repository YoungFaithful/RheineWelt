// The people: figures of the people pack for the player and the named persons (switch `figures`)
// and the walkers on the pavements (switch `walkers`), checked in the running game.
import { expect, test, type Page } from '@playwright/test';

async function open(page: Page, on: string): Promise<void> {
  await page.routeWebSocket(/.*/, () => {});
  await page.goto(`/?on=${on}`);
  await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 120_000 });
  await page.evaluate(() => {
    const g = (window as any).__game;
    g.start(true);
    g.holdTime(true);
    g.setQuality('medium');
    g.advance(0.2);
  });
}

test('the named people and the player are figures, stand on the ground, look at the player, and their feet hold', async ({ page }) => {
  await open(page, 'figures');
  const ids = await page.evaluate(() => (window as any).__game.game.debugState().people.map((p: { id: string }) => p.id) as string[]);
  expect(ids.length).toBeGreaterThanOrEqual(2);
  for (const id of ids) {
    const visit = (metres: number) =>
      page.evaluate(
        ([id, metres]) => {
          const g = (window as any).__game;
          const p = g.game.debugState().people.find((q: { id: string }) => q.id === id);
          const h = g.content.place(g.content.person(id).place).heading;
          // in front of the person and a good deal to one side
          const a = h + 0.7;
          g.teleport(p.x - Math.sin(a) * metres, p.z - Math.cos(a) * metres, ((-(a + Math.PI) * 180) / Math.PI) % 360);
          g.advance(2.5);
        },
        [id, metres] as const,
      );
    await visit(3);
    await page.waitForFunction(
      (id) => {
        const g = (window as any).__game;
        const p = g.game.debugState().people.find((q: { id: string }) => q.id === id);
        return [...g.figures.figures].some((f: any) => Math.hypot(f.root.position.x - p.x, f.root.position.z - p.z) < 0.01 && f.ready);
      },
      id,
      { timeout: 20_000 },
    );
    await visit(3);
    await page.waitForTimeout(500);
    await visit(3);
    const read = () =>
      page.evaluate((id) => {
        const g = (window as any).__game;
        const p = g.game.debugState().people.find((q: { id: string }) => q.id === id);
        const f = [...g.figures.figures].find((f: any) => Math.hypot(f.root.position.x - p.x, f.root.position.z - p.z) < 0.01) as any;
        const at = f.root.position;
        const feet: number[] = [];
        f.root.traverse((o: any) => {
          if (o.name === 'L_Toe0' || o.name === 'R_Toe0') feet.push(o.matrixWorld.elements[13]);
        });
        return { level: f.level, figure: f.info.id, height: f.height, off: at.y - (g.world.standAt(at.x, at.z) + g.world.roadLiftAt(at.x, at.z)), feet: feet.map((y) => y - at.y), head: f.headYaw };
      }, id);
    const close = await read();
    console.log(`${id}: ${JSON.stringify(close)}`);
    expect(close.level, `${id} is drawn in detail nearby`).toBe('near');
    expect(Math.abs(close.off), `${id} stands on the ground`).toBeLessThan(0.02);
    expect(close.height).toBeGreaterThan(1.6);
    expect(close.height).toBeLessThan(1.9);
    for (const y of close.feet) expect(Math.abs(y - 0.02), `${id}: toes at the ground`).toBeLessThan(0.05);
    expect(Math.abs(close.head), `${id} turns the head to the player`).toBeGreaterThan(0.25);
    await visit(9);
    expect(Math.abs((await read()).head), `${id} looks ahead again`).toBeLessThan(0.05);
  }

  // the player's legs against the ground, at a jog and at a sprint, on a straight free stretch
  for (const run of [false, true]) {
    const r = await page.evaluate((run) => {
      const g = (window as any).__game;
      g.setCamera({ compassDeg: 0 });
      g.teleport(100, -845, 90);
      g.setInput({ forward: 1, right: 0, run });
      g.advance(1.5);
      const f = [...g.figures.figures].find((q: any) => q.info.id === 'teen_player') as any;
      const toes: any[] = [];
      f.root.traverse((o: any) => (o.name === 'L_Toe0' || o.name === 'R_Toe0') && toes.push(o));
      const spot = (o: any) => [o.matrixWorld.elements[12], o.matrixWorld.elements[13], o.matrixWorld.elements[14]];
      let covered = 0;
      let stepped = 0;
      let last = { ...g.state().player.position };
      let before = f.playing;
      let was = toes.map(spot);
      const slips: number[] = [];
      for (let i = 0; i < 60; i++) {
        g.advance(1 / 30);
        const now = { ...g.state().player.position };
        const play = f.playing;
        covered += Math.hypot(now.x - last.x, now.z - last.z);
        const clip = f.clips.get(play.clip).info;
        stepped += ((play.phase - before.phase + 1) % 1) * clip.seconds * clip.naturalSpeed * f.info.speedScale;
        const is = toes.map(spot);
        // the foot that is down: low, and lower than the other
        const low = is[0]![1] < is[1]![1] ? 0 : 1;
        if (is[low]![1] - now.y < 0.045 && was[low]![1] - last.y < 0.045) slips.push(Math.hypot(is[low]![0] - was[low]![0], is[low]![2] - was[low]![2]) * 30);
        last = now;
        before = play;
        was = is;
      }
      g.setInput(null);
      slips.sort((a, b) => a - b);
      return { clip: f.playing.clip, covered, stepped, slip: slips[Math.floor(slips.length / 2)] ?? NaN, samples: slips.length };
    }, run);
    console.log(`player ${run ? 'sprint' : 'jog'}: ${JSON.stringify(r)}`);
    expect(r.clip).toBe(run ? 'sprint' : 'run');
    expect(r.covered).toBeGreaterThan(6);
    expect(Math.abs(r.stepped / r.covered - 1), 'steps fit the ground covered').toBeLessThan(0.03);
    expect(r.slip, 'the planted foot stays (m/s, median)').toBeLessThan(1.2);
  }

  // out of sight nothing moves
  const idle = await page.evaluate(() => {
    const g = (window as any).__game;
    g.teleport(100, -845, 90);
    g.advance(0.5);
    return { ...g.figures.stats };
  });
  expect(idle.near + idle.far).toBeLessThan(idle.figures);
});

/** Records comings and goings with the picture's own projection, not with the game's rule. */
const watch = (page: Page) =>
  page.evaluate(() => {
    const g = (window as any).__game;
    const w = g.walkers();
    const log = ((window as any).__seen = { come: 0, gone: 0, inPicture: [] as unknown[] });
    w.onChange = (what: 'come' | 'gone', x: number, y: number, z: number, cut: boolean) => {
      log[what]++;
      if (cut) return;
      g.camera.updateMatrixWorld();
      const p = g.camera.position.clone().set(x, y + 0.9, z);
      const d = p.distanceTo(g.camera.position);
      p.project(g.camera);
      if (d < w.reach && p.z < 1 && Math.abs(p.x) < 1 && Math.abs(p.y) < 1) log.inPicture.push([what, d, p.x, p.y]);
    };
  });

test('walkers keep to pavements and paths for two minutes, stay in budget, and come and go unseen', async ({ page }) => {
  test.setTimeout(400_000);
  await open(page, 'figures,walkers');
  await watch(page);
  for (const [name, x, z, deg] of [['Siedlung', 531, -560, 180], ['Schule', 606, -480, 0], ['Schlosspark', 150, -560, 270], ['Bahnhof', 640, -940, 200]] as const) {
    const r = await page.evaluate(
      ([x, z, deg]) => {
        const g = (window as any).__game;
        const w = g.walkers();
        g.teleport(x, z, deg);
        g.advance(0.2);
        const KINDS = ['unknown', 'asphalt', 'paved', 'gravel', 'lawn', 'meadow', 'forest_floor', 'soil', 'water', 'sports', 'ballast', 'building'];
        const kinds: Record<string, number> = {};
        const out = { most: 0, least: 999, wanted: w.wanted(), samples: 0, raised: 0, path: 0, crossing: 0, street: 0, forbidden: 0, high: 0, minGap: 9, moved: 0, kinds };
        const start = new Map<number, [number, number]>(w.list.map((p: any) => [p.id, [p.x, p.z]]));
        for (let i = 0; i < 120; i++) {
          // two minutes in half-second looks, the player turning round slowly
          g.setCamera({ compassDeg: deg + i * 6 });
          g.advance(0.25);
          out.most = Math.max(out.most, w.list.length);
          out.least = Math.min(out.least, w.list.length);
          for (const p of w.list) {
            out.samples++;
            const kind = KINDS[g.world.surfaceAt(p.x, p.z)]!;
            kinds[kind] = (kinds[kind] ?? 0) + 1;
            if (kind === 'water' || kind === 'building' || kind === 'ballast') out.forbidden++;
            const ground = g.world.standAt(p.x, p.z);
            if (ground - g.world.groundAt(p.x, p.z) > 0.03) out.raised++;
            else if (p.on.crossing) out.crossing++;
            else {
              const road = g.nearestRoad(p.x, p.z, { for: 'car', maxDistance: 9 });
              if (road && road.distance < road.width / 2 - 0.3 && /primary|secondary|tertiary|trunk|residential|unclassified/.test(road.class)) out.street++;
              else out.path++;
            }
            if (p.on.y - ground < 0.5 && Math.abs(p.y - ground - g.world.roadLiftAt(p.x, p.z)) > 0.12) out.high++;
            for (const q of w.list) if (q.id > p.id) out.minGap = Math.min(out.minGap, Math.hypot(p.x - q.x, p.z - q.z));
          }
        }
        for (const p of w.list) {
          const a = start.get(p.id);
          if (a && Math.hypot(p.x - a[0], p.z - a[1]) > 5) out.moved++;
        }
        return out;
      },
      [x, z, deg] as const,
    );
    console.log(`${name}: ${JSON.stringify(r)}`);
    expect(r.least, `${name}: somebody is out`).toBeGreaterThan(5);
    expect(r.most, `${name}: within the budget`).toBeLessThanOrEqual(40);
    expect(r.forbidden, `${name}: nobody in water, houses or on the railway`).toBe(0);
    expect(r.street / r.samples, `${name}: nobody walks on the carriageway`).toBeLessThan(0.01);
    expect(r.high / r.samples, `${name}: feet on the ground`).toBeLessThan(0.02);
    expect(r.minGap, `${name}: nobody walks through another`).toBeGreaterThan(0.35);
    expect(r.moved, `${name}: they really walk`).toBeGreaterThan(3);
  }
  const seen = await page.evaluate(() => (window as any).__seen);
  console.log(`came ${seen.come}, went ${seen.gone}`);
  expect(seen.inPicture, 'nobody appears or vanishes in the picture').toEqual([]);
});

test('a car driven at a walker runs nobody over', async ({ page }) => {
  test.setTimeout(400_000);
  await open(page, 'figures,walkers');
  for (const kmh of [30, 60]) {
    const r = await page.evaluate((kmh) => {
      const g = (window as any).__game;
      const w = g.walkers();
      const out = { runs: 0, hit: 0, deepest: 9, jumps: 0, falls: 0, trapped: 0, struck: 0, sunk: 0, minUp: 1, spedOff: 0, inside: 0 };
      const before = { ...w.counts };
      if (g.player.mode === 'foot') g.player.enterVehicle(true);
      for (const [x, z] of [[531, -560], [606, -420], [470, -697], [531, -611], [600, -495]] as const) {
        g.teleport(x, z, 0);
        g.advance(0.5);
        // somebody with a free straight stretch behind him, on his own pavement
        for (const p of [...w.list]) {
          const { dx, dz } = p.on;
          const v = kmh / 3.6;
          const back = v * 2.2 + 4;
          const car = g.player.car;
          const [cx, cz] = [p.x - dx * back, p.z - dz * back];
          const heading = Math.atan2(-dx, -dz);
          if (p.mode !== 'walk' || !g.player.carFits(cx, cz, heading) || !g.player.carFits(cx + (dx * back) / 2, cz + (dz * back) / 2, heading)) continue;
          car.placeUpright(cx, cz, heading);
          car.body.setLinvel({ x: dx * v, y: 0, z: dz * v }, true);
          out.runs++;
          for (let i = 0; i < 150; i++) {
            const at = car.position();
            // steer at him as long as he is in front, the way somebody would who means it
            const err = Math.atan2(-(p.x - at.x), -(p.z - at.z)) - car.heading();
            const e = Math.atan2(Math.sin(err), Math.cos(err));
            g.setInput({ forward: car.speed() < v ? 1 : 0, right: Math.abs(e) < 1 ? -Math.max(-1, Math.min(1, e * 3)) : 0, handbrake: false });
            g.advance(1 / 30);
            const c = car.position();
            const h = car.heading();
            for (const q of w.list) {
              const [ox, oz] = [q.x - c.x, q.z - c.z];
              const ahead = Math.abs(-ox * Math.sin(h) - oz * Math.cos(h)) - 2;
              const side = Math.abs(ox * Math.cos(h) - oz * Math.sin(h)) - 0.9;
              const gap = Math.max(ahead, side);
              out.deepest = Math.min(out.deepest, gap);
              if (gap < 0) out.hit++;
              const ground = g.world.standAt(q.x, q.z);
              if (q.y < ground - 0.1) out.sunk++;
              if (g.world.surfaceAt(q.x, q.z) === 11) out.inside++; // 11 = building
            }
            out.minUp = Math.min(out.minUp, car.upY());
            out.spedOff = Math.max(out.spedOff, c.y - g.world.groundAt(c.x, c.z));
          }
          if (out.runs % 3 === 0) break;
        }
      }
      g.setInput(null);
      for (const k of ['jumps', 'falls', 'trapped', 'struck'] as const) out[k] = w.counts[k] - before[k];
      return out;
    }, kmh);
    console.log(`${kmh} km/h: ${JSON.stringify(r)}`);
    expect(r.runs).toBeGreaterThan(3);
    expect(r.jumps, 'they jump').toBeGreaterThan(2);
    expect(r.hit, 'nobody is ever inside the car').toBe(0);
    expect(r.sunk, 'nobody is pushed into the ground').toBe(0);
    expect(r.inside, 'nobody is pushed into a house').toBe(0);
    expect(r.minUp, 'the car does not turn over').toBeGreaterThan(0.5);
  }
});

test('frame times with the people off and on', async ({ page, browser }) => {
  test.setTimeout(400_000);
  const times: Record<string, Record<string, number>> = {};
  let name = '';
  for (const on of ['', 'figures', 'figures,walkers']) {
    const p = on ? await browser.newPage({ viewport: { width: 1440, height: 810 } }) : page;
    await open(p, on);
    name = await p.evaluate(() => {
      const gl = (document.getElementById('view') as HTMLCanvasElement).getContext('webgl2')!;
      const info = gl.getExtension('WEBGL_debug_renderer_info');
      return String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    });
    const row: Record<string, number> = (times[on || 'off'] = {});
    for (const q of ['low', 'medium', 'high'] as const) {
      for (const [place, x, z, deg] of [['street', 531, -560, 180], ['station', 640, -940, 200]] as const) {
        row[`${q} ${place}`] = await p.evaluate(
          async ([q, x, z, deg]) => {
            const g = (window as any).__game;
            g.setQuality(q);
            g.teleport(x, z, deg);
            g.advance(1);
            await new Promise((r) => setTimeout(r, 1500)); // detailed figures arrive
            g.advance(0.5);
            g.benchRender(5);
            return g.benchRender(30) as number;
          },
          [q, x, z, deg] as const,
        );
        if (on.includes('walkers')) {
          row[`${q} ${place} sim`] = await p.evaluate(() => {
            const w = (window as any).__game.walkers();
            const t = performance.now();
            for (let i = 0; i < 120; i++) w.update(1 / 60);
            return (performance.now() - t) / 120;
          });
        }
      }
    }
    if (on) await p.close();
  }
  console.log(`renderer: ${name}`);
  for (const [k, row] of Object.entries(times)) console.log(`${k}: ${Object.entries(row).map(([a, b]) => `${a} ${b.toFixed(2)} ms`).join(' · ')}`);
  expect(times['figures,walkers']!['medium street']! - times['off']!['medium street']!).toBeLessThan(6);
});
