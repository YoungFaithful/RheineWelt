// The key to get out: refused with a short hint while the car is fast, allowed when it has slowed down.
import { expect, test } from '@playwright/test';

test('nobody gets out of a car at speed', async ({ page }, info) => {
  await page.routeWebSocket(/.*/, () => {});
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('/');
  await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 120_000 });
  const fast = await page.evaluate(() => {
    const g = (window as any).__game;
    const w = window as any;
    g.start(true);
    w.said = [];
    w.offered = null;
    g.events.on('hint.show', (h: { text: string | null }) => (w.offered = h.text));
    g.events.on('toast', (t: { text: string }) => w.said.push(t.text));
    g.placeCar(555.1, -23.1, 314);
    if (g.player.mode === 'foot') g.player.enterVehicle(true);
    g.advance(0.5);
    g.setInput({ forward: 1, right: 0 });
    for (let i = 0; i < 40 && g.player.getSpeed() < 12; i++) g.advance(0.1);
    const kmh = g.player.getSpeed() * 3.6;
    w.said.length = 0;
    g.press('interact');
    g.advance(0.2);
    return { kmh, mode: g.player.mode, offered: w.offered, said: [...w.said] };
  });
  await page.screenshot({ path: info.outputPath('refused.png') });
  const slow = await page.evaluate(() => {
    const w = window as any;
    const g = w.__game;
    g.setInput({ forward: 0, right: 0, handbrake: true });
    for (let i = 0; i < 100 && g.player.getSpeed() > 1; i++) g.advance(0.1);
    const kmh = g.player.getSpeed() * 3.6;
    const offered = w.offered;
    g.press('interact');
    g.advance(0.5);
    g.setInput(null);
    return { kmh, mode: g.player.mode, offered };
  });
  console.log(JSON.stringify({ fast, slow }));
  expect(fast.kmh).toBeGreaterThan(30);
  expect(fast.mode).toBe('car');
  expect(fast.said).toEqual(['Zu schnell zum Aussteigen. Erst bremsen!']);
  expect(fast.offered, 'the hint is gone at speed').toBeNull();
  expect(slow.offered, 'and back when slow').toContain('aussteigen');
  expect(slow.kmh).toBeLessThan(10);
  expect(slow.mode).toBe('foot');
  expect(errors).toEqual([]);
});
