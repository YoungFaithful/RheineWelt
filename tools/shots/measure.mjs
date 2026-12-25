// Frame times on this machine's graphics card in a HIDDEN browser (never opens a window,
// so it does not take the mouse or keyboard). Prints the graphics card in use: numbers
// from a software renderer are not representative. Usage: node tools/shots/measure.mjs
import { chromium } from '@playwright/test';

const browser = await chromium.launch({ channel: 'chromium', headless: true, args: ['--headless=new', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1512, height: 895 }, deviceScaleFactor: 2 });
await page.goto(process.env.URL || `http://127.0.0.1:${process.env.PORT || 5174}/`);
await page.waitForFunction(() => window.__game?.isReady(), null, { timeout: 120000 });
const info = await page.evaluate(() => {
  const c = document.createElement('canvas').getContext('webgl2');
  const e = c.getExtension('WEBGL_debug_renderer_info');
  return { gpu: e ? c.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'unknown', css: [innerWidth, innerHeight], dpr: devicePixelRatio, load: window.__game.state().worldStats };
});
console.log(JSON.stringify(info));
await page.evaluate(() => { window.__game.start(true); document.querySelector('#ui').style.display = 'none'; });
await page.waitForTimeout(1500);
const run = async (label) => {
  const r = await page.evaluate(() => window.__game.measureFrames(2));
  const s = await page.evaluate(() => window.__game.state().renderer);
  const cpu = await page.evaluate(() => window.__game.state().cpuMs);
  const bench = await page.evaluate(() => window.__game.benchRender(60));
  console.log(label, JSON.stringify(r), 'script ms/frame', cpu.toFixed(2), 'uncapped draw ms', bench.toFixed(2), 'triangles', s.triangles, 'draw calls', s.calls);
};
await run('standing in front of the Schloss:');
await page.evaluate(() => { const g = window.__game; g.setCamera({ compassDeg: 135, pitch: 0.1 }); g.setInput({ forward: 1, run: true }); });
await run('running, looking across the square:');
await page.evaluate(() => { const g = window.__game; g.setInput(null); g.placeCar(360, -880, 180); g.teleport(362.5, -880, 180); });
await page.waitForTimeout(300);
await page.evaluate(() => { const g = window.__game; g.player.enterVehicle(true); g.setInput({ forward: 1 }); });
await run('driving south on the avenue:');
await page.evaluate(() => window.__game.setPixelRatio(1));
await page.waitForTimeout(500);
await run('driving, pixel ratio 1:');
await page.evaluate(() => { window.__game.world.group.visible = false; });
await page.waitForTimeout(500);
await run('world hidden (only sky, car):');
console.log('screen', JSON.stringify(await page.evaluate(() => ({ w: screen.width, h: screen.height, visible: document.visibilityState, focus: document.hasFocus() }))));
await browser.close();
