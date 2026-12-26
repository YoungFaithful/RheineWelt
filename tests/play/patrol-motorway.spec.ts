// A patrol on the motorway sees who races past it: no star where no limit is mapped, stars where one is broken.
// Needs the whole region, the A 3 at (3800, -7400) too: WORLD=full.
import { expect, test } from '@playwright/test';

test.skip(process.env.WORLD !== 'full', 'the motorways are only in the whole town');

/** Two points of a straight piece in driving direction. */
const FREE = [3369, -11000, 3283, -10510] as const; // A 3, nothing mapped
const HUNDRED = [-2176, -4203, -2810, -4241] as const; // A 46, 100
const HUNDRED_TWENTY = [3911, -7194, 3809, -7404] as const; // A 3 northwards, 120
const FREE_TOO = [3768, -7446, 3870, -7235] as const; // the other carriageway there, nothing mapped

for (const [name, way, limited] of [['free', FREE, false], ['100', HUNDRED, true], ['120', HUNDRED_TWENTY, true], ['free-too', FREE_TOO, false]] as const) {
  test(`160 past a patrol, limit: ${name}`, async ({ page }, info) => {
    test.setTimeout(400_000);
    await page.routeWebSocket(/.*/, () => {});
    await page.goto('/?on=fullWorld,blaulicht');
    await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 240_000, polling: 500 });
    await page.evaluate(([x, z]) => {
      const g = (window as any).__game;
      g.start(true);
      if (g.world.groundAt(x, z) === null) throw new Error('this spot is not in the world that is linked');
      g.teleport(x, z, 0);
    }, way);
    await page.waitForFunction(([x, z, bx, bz]) => { const w = (window as any).__game.world; return w.isLoaded(x, z) && w.isLoaded(bx, bz); }, way, { timeout: 120_000, polling: 500 });
    await page.waitForTimeout(4000);
    await page.evaluate(() => (window as any).__game.holdTime(true));
    for (const [pass, ahead, facing] of [['meets it', 80, true], ['overtakes it', 60, false], ['near', 22, false], ['stopped for paint', 60, false]] as const) {
      const out = await page.evaluate(({ way: [ax, az, bx, bz], ahead, facing, paint }) => {
        const g = (window as any).__game;
        const police = g.game.police;
        police.suspend();
        police.test.calm();
        const p = g.player;
        const h = Math.atan2(-(bx - ax), -(bz - az));
        const [fx, fz] = [-Math.sin(h), -Math.cos(h)];
        /** So far along the way, and so far to the right of its middle: he keeps left, further when the patrol comes towards him. */
        const spot = (d: number, right = facing ? -4.8 : -3) => {
          const m = g.world.nearestRoad(ax + fx * d, az + fz * d, { for: 'car', maxDistance: 20 }) ?? { x: ax + fx * d, z: az + fz * d };
          return { x: m.x - fz * right, z: m.z + fx * right };
        };
        const from = spot(12);
        p.placeCar(from.x, from.z, h);
        if (p.mode === 'foot') p.enterVehicle(true);
        g.advance(0.3);
        const patrol = spot(12 + ahead, 3.5);
        police.test.patrol(patrol.x, patrol.z, facing ? h + Math.PI : h);
        const log: string[] = [];
        let [seen, stage, line, told] = [0, 0, false, false];
        for (let i = 0; i < 110; i++) {
          const v = p.car.body.linvel();
          const at = p.getPosition();
          const to = spot((at.x - ax) * fx + (at.z - az) * fz + 25);
          const l = Math.hypot(to.x - at.x, to.z - at.z) || 1;
          p.car.body.setLinvel({ x: ((to.x - at.x) / l) * 44.5, y: v.y, z: ((to.z - at.z) / l) * 44.5 }, true);
          g.advance(1 / 30);
          const u = police.units[0];
          const q = p.getPosition();
          const s = police.debugState();
          if (s.seen) seen += 1 / 30;
          if (paint && s.seen && !told) told = police.report('schmiererei');
          if (s.stage > stage) {
            const road = g.world.roadAt(q.x, q.y, q.z);
            const gauge = p.vehicleGauge();
            log.push(`${(i / 30).toFixed(2)} STARS ${s.stage}: ${s.phase}, road ${road?.class} ${road?.maxspeed}, ${gauge?.kmh} km/h, handbrake ${gauge?.handbrake}, off lane ${Math.hypot(to.x - q.x, to.z - q.z).toFixed(0)} m, ${JSON.stringify(s.note)}, text: ${[...document.querySelectorAll('[class*=toast]')].map((e) => e.textContent).join(' / ').slice(0, 200)}`);
          }
          stage = Math.max(stage, s.stage);
          line ||= document.body.innerText.includes('kein Tempolimit');
          if (i % 8 === 0) log.push([(i / 30).toFixed(1), u ? Math.hypot(u.x - q.x, u.z - q.z).toFixed(0) + 'm' : 'gone', q.y.toFixed(1), u?.y.toFixed(1), u ? g.world.standAt(u.x, u.z)?.toFixed(1) : '', u ? p.body.sees({ x: u.x, y: u.y + 1.35, z: u.z }, { x: q.x, y: q.y + 1.1, z: q.z }) : '', s.seen, s.stage, (g.player.getSpeed() * 3.6).toFixed(0)].join(' '));
        }
        const end = p.getPosition();
        return { off: Math.round(Math.hypot(end.x - ax, end.z - az)), seen: +seen.toFixed(2), stage, line, road: g.world.roadAt(p.getPosition().x, p.getPosition().y, p.getPosition().z)?.maxspeed ?? 'none', log };
      }, { way, ahead, facing, paint: pass === 'stopped for paint' });
      console.log(`${name}, ${pass}: seen ${out.seen} s, stage ${out.stage}, no-limit line ${out.line}, limit under him ${out.road}\n   time dist yMe yPatrol ground clear seen stage kmh\n   ${out.log.join('\n   ')}`);
      if (pass === 'overtakes it' || pass === 'stopped for paint') await page.screenshot({ path: info.outputPath(`${name}-${pass.split(' ')[0]}.png`) });
      expect(out.off, 'he is on the motorway').toBeLessThan(400);
      expect.soft(out.seen, `${name}, ${pass}`).toBeGreaterThan(0.5);
      if (pass === 'stopped for paint') expect.soft(out.line, `${name}: told that no limit applies`).toBe(!limited);
      else if (limited) expect.soft(out.stage, `${name}, ${pass}: stars`).toBeGreaterThan(0);
      else expect.soft(out.stage, `${name}, ${pass}: no star`).toBe(0);
    }
  });
}
