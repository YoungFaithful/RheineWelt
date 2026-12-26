import { expect, test } from '@playwright/test';

const ready = () => (window as any).__game?.isReady();

test('pictures pass by while the town loads and are gone when it is there', async ({ page }) => {
  test.setTimeout(240_000);
  await page.routeWebSocket(/.*/, () => {});
  await page.goto('/?on=loadingPictures&off=traffic');
  await expect(page.locator('#start .pm-pictures img').first()).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(1600);
  await page.screenshot({ path: 'docs/screenshots/menu/loading-1.jpg', type: 'jpeg', quality: 82 });
  await page.waitForTimeout(6000);
  if (!(await page.evaluate(ready))) await page.screenshot({ path: 'docs/screenshots/menu/loading-2.jpg', type: 'jpeg', quality: 82 });
  await page.waitForFunction(ready, null, { timeout: 180_000 });
  await expect(page.locator('.pm-pictures')).toHaveCount(0);
  await expect(page.locator('#start .pm-entry').first()).toBeVisible();
});

test('without a list the plain screen loads as before', async ({ page }) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.routeWebSocket(/.*/, () => {});
  await page.route('**/loading/**/list.json', (r) => r.fulfill({ status: 404, body: '' }));
  await page.goto('/?on=loadingPictures&off=traffic');
  await page.waitForFunction(ready, null, { timeout: 180_000 });
  await expect(page.locator('.pm-pictures')).toHaveCount(0);
  await expect(page.locator('#start .pm-entry').first()).toBeVisible();
  expect(errors).toEqual([]);
});
