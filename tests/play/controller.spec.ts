// A play-through with only the simulated controller (window.__game.pad), read by the same
// code as a real one. Start, walk to the car, drive, brake, get out, pause menu, change the
// graphics and the controller settings, resume. No mouse, no key, no debug input.
// Pictures go to docs/screenshots/controller/ — look at them.
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const SAVE = (JSON.parse(readFileSync(new URL('../fixtures/save-v1.json', import.meta.url), 'utf8')) as { done: unknown }).done;
const SHOTS = 'docs/screenshots/controller';
const B = { cross: 0, circle: 1, square: 2, triangle: 3, L1: 4, R1: 5, L2: 6, R2: 7, share: 8, options: 9, L3: 10, R3: 11, up: 12, down: 13, left: 14, right: 15, touch: 17 } as const;

const TO_GATE: [number, number][] = [[62, -938], [100, -928], [128, -927]];
// through the gate in the palace fence, and past the bench on the path
const TO_CAR: [number, number][] = [[133.6, -916], [134.8, -910.5], [150, -906], [158, -902.8], [222, -896], [250, -875]];
// an obstacle-free way
const DRIVE: [number, number][] = [[266, -846], [300, -845], [327, -844], [335, -855], [354, -860], [354, -800], [351, -741], [351, -715], [359, -708], [367, -699], [426, -695], [469, -698]];

const state = (page: Page) => page.evaluate(() => (window as any).__game.state());
/** Waits until the running loop has drawn `n` more pictures (the pad is read once per picture, however slow the machine). */
const pictures = (page: Page, n = 2) =>
  page.evaluate(async (n) => {
    const g = (window as any).__game;
    const from = g.state().frames;
    while (g.state().frames < from + n) await new Promise((r) => setTimeout(r, 5));
  }, n);
/** In real time, through the running loop: press, let go. */
const tap = async (page: Page, button: number) => {
  await page.evaluate((b) => (window as any).__game.pad({ buttons: { [b]: 1 } }), button);
  await pictures(page);
  await page.evaluate(() => (window as any).__game.pad({}));
  await pictures(page);
};
const focused = (page: Page) => page.evaluate(() => document.activeElement?.id ?? '');
/** Moves the focus with the d-pad until the wanted button has it. */
const go = async (page: Page, button: number, id: string) => {
  for (let i = 0; i < 14 && (await focused(page)) !== id; i++) await tap(page, button);
  expect(await focused(page)).toBe(id);
};

/** Down to a row of buttons, then to its left end and to the wanted one. */
const pick = async (page: Page, row: string, n: number) => {
  for (let i = 0; i < 14 && !(await focused(page)).startsWith(row); i++) await tap(page, B.down);
  await go(page, B.left, `${row}0`);
  await go(page, B.right, `${row}${n}`);
};

/** Which controls of a screen the d-pad can never get to, starting anywhere it can be. */
const unreachable = (page: Page, screen: string) =>
  page.evaluate(async (screen) => {
    const { nextBox } = await import(/* @vite-ignore */ '/src/ui/navigate.ts' as string);
    const all = [...document.querySelectorAll<HTMLInputElement>(`${screen} :is(button, input, summary)`)].filter((e) => e.offsetParent !== null);
    const boxes = all.map((e) => {
      const r = e.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height };
    });
    const seen = new Set<number>([all.indexOf(document.activeElement as HTMLInputElement)]);
    for (const i of seen) for (const d of all[i]!.type === 'range' ? ['up', 'down'] : ['up', 'down', 'left', 'right']) seen.add(nextBox(boxes, i, d));
    return { count: all.length, missing: all.filter((_, i) => !seen.has(i)).map((e) => e.id || e.textContent) };
  }, screen);

/** Follows waypoints with the sticks and pedals only. */
function follow(page: Page, pts: [number, number][], arrive: number, car: boolean) {
  return page.evaluate(
    ({ pts, arrive, car }) => {
      const g = (window as any).__game;
      const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
      const clamp = (v: number) => Math.max(-1, Math.min(1, v));
      const me = () => (car ? g.state().player.car : g.state().player.walker);
      let last = me();
      let metres = 0;
      let minUp = 1;
      let reached = 0;
      let maxSpeed = 0;
      for (const [tx, tz] of pts) {
        for (let i = 0; i < 1500; i++) {
          const p = me();
          const s = g.state().player;
          const dist = Math.hypot(tx - p.x, tz - p.z);
          if (dist < arrive || (!car && s.vehicleInReach)) {
            reached++;
            break;
          }
          const want = Math.atan2(-(tx - p.x), -(tz - p.z));
          if (car) {
            const err = wrap(want - p.heading);
            const limit = Math.abs(err) > 0.5 ? 3.5 : dist < 14 ? 5.5 : 11;
            const pedal = p.speed < limit ? 1 : 0;
            const brake = p.speed > limit + 1.5 ? 0.6 : 0;
            // as far as the wanted lock needs, through the stick's dead zone and curve (a person does this by eye)
            const lock = Math.min(1, Math.abs(err) * 2.5);
            const x = lock < 0.02 ? 0 : -Math.sign(err) * (0.12 + 0.83 * lock ** (1 / 1.5));
            g.pad({ axes: [x, 0, 0, 0], buttons: { 7: pedal, 6: brake } });
          } else {
            // right stick turns the view towards the goal, left stick walks into it, cross sprints
            const err = wrap(want - s.camera.yaw);
            g.pad({ axes: [0, Math.abs(err) < 0.6 ? -1 : 0, clamp(-err * 2.5), 0], buttons: { 0: 1 } });
          }
          g.advance(0.1);
          const n = me();
          metres += Math.hypot(n.x - last.x, n.z - last.z);
          last = n;
          if (car) minUp = Math.min(minUp, n.up);
          maxSpeed = Math.max(maxSpeed, Math.abs(g.state().player.speed));
        }
      }
      const end = me();
      return { metres, minUp, reached, legs: pts.length, maxSpeed, end: [Math.round(end.x), Math.round(end.z)] };
    },
    { pts, arrive, car },
  );
}

test('play with the controller only', async ({ page }) => {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(`console error: ${m.text()} (${m.location().url})`);
  });
  await page.routeWebSocket(/.*/, () => {});
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 120_000 });
  await page.evaluate(() => {
    const w = window as any;
    w.raised = [];
    w.__game.events.on('input.action', (e: { action: string }) => w.raised.push(e.action));
  });

  // ---- start screen: plugging in changes nothing until the pad is used
  await page.evaluate(() => (window as any).__game.pad({}));
  await pictures(page);
  expect(await page.evaluate(() => (window as any).__game.device())).toBe('keyboard');
  await page.locator('#play').waitFor();
  await tap(page, B.down);
  expect(await page.evaluate(() => (window as any).__game.device())).toBe('pad');
  await expect(page.locator('#start .pm-keys [data-pad="cross"]')).toBeVisible();
  await go(page, B.up, 'play');
  await tap(page, B.cross);
  await page.waitForFunction(() => (window as any).__game.isStarted());

  // ---- on foot: light push walks, full push runs, cross sprints, square jumps
  const pace = (axes: number[], buttons: Record<number, number>) =>
    page.evaluate(
      ({ axes, buttons }) => {
        const g = (window as any).__game;
        g.pad({ axes, buttons });
        g.advance(1);
        const s = g.state().player.speed as number;
        g.pad({});
        g.advance(0.5);
        return s;
      },
      { axes, buttons },
    );
  expect(await pace([0, -0.45, 0, 0], {})).toBeLessThan(2);
  expect(await pace([0, 1, 0, 0], {})).toBeCloseTo(4, 0);
  expect(await pace([0, -1, 0, 0], { [B.cross]: 1 })).toBeGreaterThan(5.3);
  const jump = await page.evaluate(() => {
    const g = (window as any).__game;
    const y = g.state().player.walker.y;
    g.pad({ buttons: { 2: 1 } });
    g.advance(0.3);
    const up = g.state().player.walker.y - y;
    g.pad({});
    g.advance(1.2);
    return up;
  });
  expect(jump, 'jump height after 0.3 s').toBeGreaterThan(0.5);
  const yaw = (await state(page)).player.camera.yaw;
  const behind = await page.evaluate(() => {
    const g = (window as any).__game;
    const w = g.state().player;
    const side = (s: any) => Math.sign((s.camera.x - s.walker.x) * -Math.sin(s.camera.yaw) + (s.camera.z - s.walker.z) * -Math.cos(s.camera.yaw));
    const before = side(w);
    g.pad({ buttons: { 11: 1 } });
    g.advance(0.2);
    const during = side(g.state().player);
    g.pad({});
    g.advance(0.2);
    return [before, during, side(g.state().player)];
  });
  expect(behind, 'camera behind, in front while looking back, behind again').toEqual([-1, 1, -1]);
  expect((await state(page)).player.camera.yaw).toBeCloseTo(yaw, 5);

  // ---- from here on only advance() moves game time, so a busy machine changes nothing
  await page.evaluate(() => (window as any).__game.holdTime(true));
  const advance = (seconds: number) => page.evaluate((t) => (window as any).__game.advance(t), seconds);

  await follow(page, TO_GATE, 0.8, false);
  await page.evaluate(() => (window as any).__game.pad({}));

  // ---- walk to the car and get in
  const walk = await follow(page, TO_CAR, 1.5, false);
  await page.evaluate(() => {
    (window as any).__game.pad({});
    (window as any).__game.advance(0.5);
  });
  let s = await state(page);
  expect(s.player.vehicleInReach, JSON.stringify(walk)).toBe(true);
  await expect(page.locator('#hint [data-pad="triangle"]')).toBeVisible();
  await expect(page.locator('#hint')).toHaveText('einsteigen');
  await page.screenshot({ path: `${SHOTS}/01-prompt-at-the-car.png` });
  await tap(page, B.triangle);
  s = await state(page);
  expect(s.player.mode).toBe('car');

  // ---- drive with the stick and the triggers
  const drive = await follow(page, DRIVE, 5, true);
  expect(drive.reached, JSON.stringify(drive)).toBe(drive.legs);
  expect(drive.metres).toBeGreaterThan(300);
  expect(drive.minUp, 'stayed upright').toBeGreaterThan(0.75);
  // the camera swings back behind the car 1.5 s after the last look around
  const centre = await page.evaluate(() => {
    const g = (window as any).__game;
    const off = () => {
      const p = g.state().player;
      return Math.abs(Math.atan2(Math.sin(p.camera.yaw - p.car.heading), Math.cos(p.camera.yaw - p.car.heading)));
    };
    g.pad({ axes: [0, 0, 1, 0], buttons: { 7: 0.5 } });
    g.advance(0.4);
    const turned = off();
    g.pad({ buttons: { 7: 0.5 } });
    g.advance(1.2);
    const waiting = off();
    g.advance(2.5);
    return { turned, waiting, after: off() };
  });
  expect(centre.turned).toBeGreaterThan(0.6);
  expect(centre.waiting, JSON.stringify(centre)).toBeGreaterThan(0.5);
  expect(centre.after, JSON.stringify(centre)).toBeLessThan(0.25);
  // brake with L2 to a stop, let go before it turns into reverse
  const stopped = await page.evaluate(() => {
    const g = (window as any).__game;
    for (let i = 0; i < 80 && g.state().player.car.speed > 0.7; i++) {
      g.pad({ buttons: { 6: 1 } });
      g.advance(0.1);
    }
    g.pad({ buttons: { 5: 1 } }); // R1: handbrake
    g.advance(1);
    g.pad({});
    g.advance(0.2);
    return g.state().player.car;
  });
  expect(Math.abs(stopped.speed)).toBeLessThan(0.4);
  expect(stopped.recoveries - s.player.car.recoveries, 'no recovery needed').toBe(0);
  await tap(page, B.L1);
  expect(await page.evaluate(() => (window as any).raised)).toContain('horn');

  // ---- the car radio on the d-pad: track, volume (repeats while held), tape, off and on
  const radio = () => page.evaluate(() => (window as any).__game.radio.state());
  const press = async (button: number, ms: number) => {
    await page.evaluate((b) => (window as any).__game.pad({ buttons: { [b]: 1 } }), button);
    await page.waitForTimeout(ms);
    await pictures(page);
    await page.evaluate(() => (window as any).__game.pad({}));
    await pictures(page);
  };
  const r0 = await radio();
  await tap(page, B.right);
  const r1 = await radio();
  expect(r1.track).not.toBe(r0.track);
  await expect(page.locator('#radio')).toHaveClass('on');
  await expect(page.locator('#radio .foot')).toContainText('TITEL');
  await expect(page.locator('#radio .foot')).toContainText('◀');
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}/08-radio.png` });
  await tap(page, B.left);
  expect((await radio()).track, 'back to the track before').toBe(r0.track);
  await tap(page, B.down);
  expect((await radio()).volume).toBeCloseTo(r0.volume - 0.1);
  await press(B.up, 1500);
  expect((await radio()).volume, 'held: louder and louder').toBeGreaterThan(r0.volume + 0.15);
  await press(B.right, 700);
  expect((await radio()).station).not.toBe(r0.station);
  await press(B.left, 700);
  expect((await radio()).on).toBe(false);
  await press(B.left, 700);
  expect((await radio()).on).toBe(true);

  // ---- the bag from the driver's seat
  await tap(page, B.circle);
  expect((await state(page)).game.menu?.id).toBe('bag');
  await tap(page, B.circle);
  expect((await state(page)).game.menu).toBeNull();

  // ---- the map: open, move, zoom, close
  await tap(page, B.touch);
  await expect(page.locator('#map')).toBeVisible();
  expect((await state(page)).paused).toBe(true);
  await expect(page.locator('#map-help [data-pad="circle"]')).toBeVisible();
  const look = () => page.evaluate(() => (document.querySelector('#map canvas') as HTMLCanvasElement).toDataURL().length + ':' + (document.querySelector('#map canvas') as HTMLCanvasElement).toDataURL().slice(20000, 20400));
  const first = await look();
  await page.evaluate(() => (window as any).__game.pad({ axes: [-1, 0, 0, 0], buttons: { 7: 1 } }));
  await pictures(page, 15);
  await page.evaluate(() => (window as any).__game.pad({}));
  await page.waitForTimeout(400);
  expect(await look(), 'the map moved').not.toBe(first);
  await page.screenshot({ path: `${SHOTS}/06-map.png` });
  await tap(page, B.circle);
  await expect(page.locator('#map')).toBeHidden();
  expect((await state(page)).paused).toBe(false);
  await tap(page, B.triangle);
  s = await state(page);
  expect(s.player.mode).toBe('foot');

  // ---- pause menu: graphics
  await tap(page, B.options);
  await expect(page.locator('#pause')).toBeVisible();
  expect((await state(page)).paused).toBe(true);
  await go(page, B.down, 'pm-settings');
  await tap(page, B.cross);
  expect(await focused(page)).toBe('pm-tab-graphics');
  await tap(page, B.down);
  await go(page, B.left, 'quality-auto');
  await tap(page, B.right);
  expect(await focused(page)).toBe('quality-low');
  await tap(page, B.cross);
  await expect(page.locator('#quality-low')).toHaveClass(/on/);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('suedwaerts.settings.v1')!).quality)).toBe('low');
  await page.screenshot({ path: `${SHOTS}/02-pause-menu.png` });

  // ---- settings: the radio's checkboxes and slider
  await tap(page, B.up);
  expect(await focused(page), 'back to the tab that is open').toBe('pm-tab-graphics');
  await go(page, B.right, 'pm-tab-sound');
  expect((await unreachable(page, '#pause .pm-page')).missing).toEqual([]);
  for (let i = 0; i < 8 && !(await focused(page)).startsWith('radio-'); i++) await tap(page, B.down);
  await go(page, B.right, 'radio-carsound');
  await tap(page, B.cross);
  await expect(page.locator('#radio-carsound')).not.toBeChecked();
  await tap(page, B.cross);
  await go(page, B.down, 'radio-volume');
  const loud = (await radio()).volume;
  await tap(page, B.left);
  await tap(page, B.left);
  expect((await radio()).volume).toBeCloseTo(loud - 0.2);
  await page.screenshot({ path: `${SHOTS}/09-pause-radio.png` });
  for (let i = 0; i < 8 && !(await focused(page)).startsWith('pm-tab-'); i++) await tap(page, B.up);

  // ---- controls page: labels as letters and back, inverted view; both kept next to the graphics
  await go(page, B.right, 'pm-tab-controls');
  await go(page, B.down, 'controls-open');
  await tap(page, B.cross);
  await expect(page.locator('#controls')).toBeVisible();
  expect((await unreachable(page, '#controls')).missing).toEqual([]);
  await page.screenshot({ path: `${SHOTS}/03-controls-page.png` });
  await pick(page, 'pad-invertY-', 1);
  await tap(page, B.cross);
  await pick(page, 'pad-labels-', 1);
  await tap(page, B.cross);
  await expect(page.locator('#controls [data-pad="triangle"]').first()).toHaveText('Y');
  await page.screenshot({ path: `${SHOTS}/04-controls-options-letters.png` });
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('suedwaerts.settings.v1')!));
  expect(stored.quality).toBe('low');
  expect(stored.controller).toMatchObject({ invertY: true, labels: 'letters' });
  await go(page, B.left, 'pad-labels-0');
  await tap(page, B.cross);

  // ---- circle: back to the pause menu, again: back to the game
  await tap(page, B.circle);
  await expect(page.locator('#controls')).toBeHidden();
  await expect(page.locator('#pause')).toBeVisible();
  expect(await focused(page)).toBe('controls-open');
  await tap(page, B.circle); // out of the page, to the list
  await go(page, B.up, 'resume');
  await tap(page, B.cross);
  await expect(page.locator('#pause')).toBeHidden();
  expect((await state(page)).paused).toBe(false);

  // ---- unplugged while playing: the game pauses; the keyboard brings its own labels back
  await page.evaluate(() => (window as any).__game.pad(null));
  await expect(page.locator('#pause')).toBeVisible();
  await expect(page.locator('#pause-note')).toContainText('getrennt');
  await page.keyboard.press('KeyP');
  await expect(page.locator('#pause')).toBeHidden();
  expect(await page.evaluate(() => (window as any).__game.device())).toBe('keyboard');
  await advance(0.2);
  await expect(page.locator('#hint')).toHaveText('E – einsteigen');

  // ---- a pad with an unknown layout: any button in the pause menu opens the remap screen
  await page.keyboard.press('KeyP');
  const old = async (buttons: Record<number, number>, axes = [0, 0, 0, 0]) => {
    await page.evaluate(({ buttons, axes }) => (window as any).__game.pad({ id: 'Old pad', mapping: '', buttons, axes }), { buttons, axes });
    await pictures(page);
  };
  await old({});
  await old({ 4: 1 });
  await expect(page.locator('#remap')).toBeVisible();
  await old({});
  await page.screenshot({ path: `${SHOTS}/05-remap.png` });
  for (const b of [2, 1, 3, 0]) {
    await old({ [b]: 1 });
    await old({});
  }
  for (const a of [0, 1, 2, 3]) {
    await old({}, [0, 1, 2, 3].map((i) => (i === a ? 1 : 0)));
    await old({});
  }
  for (let i = 0; i < 12; i++) await page.locator('#remap-skip').click();
  await expect(page.locator('#remap')).toBeHidden();
  await old({ 1: 1 }); // its circle: back to the game
  await old({});
  await expect(page.locator('#pause')).toBeHidden();
  const learnt = await page.evaluate(() => {
    const g = (window as any).__game;
    g.pad({ id: 'Old pad', mapping: '', buttons: {}, axes: [0, -1, 0, 0] });
    g.advance(1);
    return g.state().player.speed;
  });
  expect(learnt, 'walks with the learnt stick').toBeGreaterThan(3);

  console.log(`controller play-through: on foot ${walk.metres.toFixed(0)} m (top ${walk.maxSpeed.toFixed(1)} m/s), by car ${drive.metres.toFixed(0)} m (top ${drive.maxSpeed.toFixed(1)} m/s, least upright ${drive.minUp.toFixed(2)})`);
  expect(problems, problems.join('\n')).toEqual([]);
});

test('shop, talk and pause with a list open, controller only', async ({ page }) => {
  await page.routeWebSocket(/.*/, () => {});
  await page.goto('/');
  await page.evaluate((v) => localStorage.setItem('suedwaerts.save.v1', JSON.stringify(v)), SAVE);
  await page.reload();
  await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 120_000 });
  await page.evaluate(() => {
    const g = (window as any).__game;
    g.start(false);
    g.holdTime(true);
    const k = g.state().game.people.find((p: { id: string }) => p.id === 'frau-aydin');
    // the side she can be spoken to from: behind her is the wall
    for (const [dx, dz] of [[0, 1.6], [-1.6, 0], [1.6, 0], [0, -1.6]]) {
      g.teleport(k.x + dx!, k.z + dz!);
      g.advance(0.3);
      if (g.state().game.hint?.includes('sprechen')) break;
    }
  });
  const game = async () => (await state(page)).game;
  // the d-pad moves in the list, cross buys, the last row is a chat
  const row = async (id: string) => {
    for (let i = 0; i < 12 && (await game()).menu?.selected !== id; i++) await tap(page, B.down);
    expect((await game()).menu?.selected).toBe(id);
  };
  await tap(page, B.triangle);
  await expect(page.locator('#menu .keys')).not.toContainText('{');
  await row('buy:kaffee');
  await tap(page, B.cross);
  expect((await game()).items).toEqual({ kaffee: 1 });
  await row('chat');
  await tap(page, B.cross);
  expect((await game()).dialogueOpen).toBe(true);
  await expect(page.locator('#dialogue .keys')).not.toContainText('{');
  for (let i = 0; i < 6 && (await game()).dialogueOpen; i++) await tap(page, B.cross);
  expect((await game()).dialogueOpen).toBe(false);
  await tap(page, B.up);
  expect((await game()).menu?.id).toBe('bag');
  await tap(page, B.options);
  await expect(page.locator('#pause')).toBeVisible();
  // the radio stands above the list of controls, not below the credits
  const order = await page.evaluate(() => [...document.querySelectorAll('#radio-menu, #pause .device-table, #credits')].map((e) => e.id || e.className));
  expect(order).toEqual(['radio-menu', 'device-table', 'credits']);
  await tap(page, B.circle);
  await expect(page.locator('#pause')).toBeHidden();
  expect((await game()).menu?.id).toBe('bag');
  await tap(page, B.options); // pause with a list open, and back into the list
  await expect(page.locator('#pause')).toBeVisible();
  await tap(page, B.options);
  await expect(page.locator('#pause')).toBeHidden();
  expect((await game()).menu?.id).toBe('bag');
  await tap(page, B.circle);
  expect((await game()).menu).toBeNull();
  const w = (await state(page)).player.walker;
  await page.evaluate(() => {
    const g = (window as any).__game;
    g.pad({ axes: [0, 1, 0, 0] });
    g.advance(1);
    g.pad({});
  });
  const n = (await state(page)).player.walker;
  expect(Math.hypot(n.x - w.x, n.z - w.z), 'walks again').toBeGreaterThan(2);
});
