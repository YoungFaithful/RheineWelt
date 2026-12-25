---
name: checking-in-the-game
description: Use when starting the dev server, writing or running a play test or taking pictures of the running game, or when a browser check times out, shows old code or finds a fault
---

# Checking in the game

Debug hook: `docs/contracts/runtime.md`, "Debug hook"; the full list is the `hook` object in `src/main.ts`. Switches in the address: `docs/setup.md`.

If `public/world/manifest.json` does not exist, there is no world and no browser check. Report "not run: no world". Without `public/world-full/manifest.json` only the four centre tiles exist.

## One look

Put all looks of a task into one temporary spec. Playwright only finds files under `tests/play/`.

```ts
// tests/play/zz-look.spec.ts: delete it before you commit
import { expect, test } from '@playwright/test';
import { open, setDown } from './_driver';

test('look', async ({ page }) => {
  test.setTimeout(400_000);
  const problems = await open(page); // ?as=player without the clock, started, time held; collects errors
  const spot = await page.evaluate(() => (window as any).__game.nearestRoad(603, -345, { for: 'car', maxDistance: 60 }));
  await setDown(page, spot); // in the car, everything around loaded; heading in radians
  await page.evaluate(() => (window as any).__game.advance(20)); // game time moves only like this
  await page.waitForTimeout(700); // a few pictures drawn
  await page.screenshot({ path: `${process.env.SHOTS ?? 'test-results'}/after-20s.png` });
  console.log(await page.evaluate(() => JSON.stringify((window as any).__game.state().player)));
  expect(problems).toEqual([]);
});
```

```sh
lsof -nP -iTCP:5207 -sTCP:LISTEN     # your own port; must print nothing
tools/team/browser-slot.sh env PORT=5207 SHOTS=<your scratch folder> \
  pnpm exec playwright test tests/play/zz-look.spec.ts --global-timeout=600000
```

- **Port free:** Playwright starts a server with your present code and stops it afterwards. That is the simplest protection against old code and against another checkout's server.
- **You keep a server running yourself:** prove that it serves your change before each run: `curl -s http://127.0.0.1:5207/src/<changed file>.ts | grep <a name you added>`. In a worktree under `.claude/` restart it after each edit.
- `browser-slot.sh` is for a machine that other agents use too. Exit code 75 means your command never ran.
- `test-results/` is emptied at each start. Pictures to compare go to `SHOTS`.
- `picture()` in `_driver.ts` and some specs write into `docs/screenshots/`. After running them look at `git status` and restore what you did not mean to change.

## Before you call it a fault

Most "faults" came from the test script. Go through the row that fits:

| You see | Check first |
|---|---|
| the part is missing | `__game.switches()`: a driven browser starts nearly everything off |
| wrong direction, into a wall | `__game.teleport` and `__game.placeCar` take **compass degrees**; `__game.player.teleport`, `.placeCar` and the heading from `nearestRoad` are **radians, positive to the left**. North is −z |
| under the bridge, in the river | both put you on the ground. For a deck give its height as fourth value: `teleport(x, z, deg, nearY)` |
| empty place, no plants or houses | wait with `loaded(page)` from `_driver.ts` |
| a traffic car or bus has gone | a jump of more than 60 m makes the traffic anew. Move first, then choose the vehicle |
| a race is not offered or does not start | the career offers only races of the open level: `?off=career` |
| the car cuts bends, stops at nothing | your pilot. Use `driveTo` in `_driver.ts` (drives to the goal of a running job) |
| all is well after 4 s | cars fell through a bridge after 15 s. Advance 20 s or more |
| green, but did anything happen? | assert the result: money, `done`, position |

Then run the same script on a case known to work. If that fails too, the script is wrong. If it passes, and the file run alone shows the fault again, it is a fault.

A run that hit a time limit, was interrupted or got no slot has **no result**, neither good nor bad. Run that file once more alone; if it hits the limit again, report "no result, time limit" and the load (`uptime`).

## Report

Open each picture with your image viewer or Read tool, then fill one row per picture. A picture you have not opened gets no description, only "not opened".

| Picture | Address, position (x, z), time | Opened | What it shows |
|---|---|---|---|

Below it: errors collected in `problems`, runs without a result, and what you did not look at.
