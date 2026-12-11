// E2E: Himmel in Bewegung und Himmelswechsel in der echten App (Mock-Modus). Der Dienst liefert im Mock-Modus einen festen Himmel,
// deshalb schreibt der Test das Feld `sky` in /api/state um - genau das, was ein Wetter- oder Tageszeitwechsel des Dienstes tut.
import { expect, test } from '@playwright/test';
import { startMockService, type MockService } from './support/service';

let svc: MockService;
test.afterEach(async () => { await svc?.stop(); });

test('Himmel bewegt sich; Wetter- und Tageszeitwechsel: Wolken ziehen raus und rein, Regen setzt nach und nach ein, danach steht der neue Himmel mit Gewitterblitz', async ({ page }) => {
  svc = await startMockService('one-plane');
  let sky = { time: 'day', weather: 'light' };
  await page.route('**/api/state', async (route) => {
    try {
      const res = await route.fetch();
      await route.fulfill({ response: res, json: { ...(await res.json()), sky } });
    } catch { await route.abort().catch(() => {}); } // the service is stopped after the test while a poll may still be in flight
  });
  const app = page.locator('#app');
  await page.goto(svc.url);
  await expect(app).toHaveAttribute('data-sky', 'day-light');
  await expect(page.locator('.pa-sky.pa-sky-motion .pa-drift').first()).toBeAttached(); // clouds drift
  await expect(app).toHaveAttribute('data-transition', '');

  sky = { time: 'dusk', weather: 'storm' };
  await expect(app).toHaveAttribute('data-transition', 'sky');
  await expect(app).toHaveAttribute('data-sky', 'dusk-storm');
  await expect(page.locator('.pa-sky[data-sky-from="day-light"]')).toBeAttached(); // the old sky is merged in part by part
  await expect(page.locator('.pa-cloud-out')).toHaveCount(6); // the light clouds blow out
  // the storm's rain sets in drop by drop from the top: hardly any drop in the sky at first, many a few seconds later
  const dropsInSky = () => page.evaluate(() => [...document.querySelectorAll('.pa-sky .pa-precip-in line')].filter((l) => { const r = l.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; }).length);
  expect(await dropsInSky()).toBeLessThan(15);
  await page.waitForTimeout(4000);
  expect(await dropsInSky()).toBeGreaterThan(40);
  await expect(page.locator('.pa-scene-header')).toHaveCount(2); // dark -> light ink cross-fades

  await expect(app).toHaveAttribute('data-transition', '', { timeout: 8000 });
  await expect(page.locator('[data-sky-from]')).toHaveCount(0);
  await expect(page.locator('.pa-scene-header')).toHaveCount(1);
  await expect(page.locator('.pa-scene-header')).toHaveAttribute('data-ink', 'light');
  await expect(page.locator('.pa-sky-flash')).toBeAttached();
  await expect(page.locator('.pa-sky .rain line')).toHaveCount(80);
});

test('Himmel-Vorschau: ?himmel=dusk-storm zeigt diesen Himmel statt des gelieferten, ohne Parameter bleibt der echte', async ({ page }) => {
  svc = await startMockService('one-plane');
  const app = page.locator('#app');
  await page.goto(svc.url + '/?himmel=dusk-storm');
  await expect(app).toHaveAttribute('data-sky', 'dusk-storm');
  await expect(app).toHaveAttribute('data-preview', 'himmel');
  await expect(page.locator('.pa-sky-flash')).toBeAttached();
  await page.goto(svc.url + '/');
  await expect(app).not.toHaveAttribute('data-sky', 'dusk-storm');
});
