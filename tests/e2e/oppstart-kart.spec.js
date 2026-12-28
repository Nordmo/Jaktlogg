import { test, expect, startLocal } from '../helpers/oppstart.js';
/* global map, document -- globale i index.html, brukes inne i page.evaluate */

// Innlogging og turliste skal ikke vente på kartflisene. Flisene holdes tilbake til testen slipper dem, som på et svært tregt nett.
test('turlista vises før kartflisene er hentet, og turene tegnes i kartet', async ({ page }) => {
  const errors = [], venter = [];
  let slipp = false;
  page.on('pageerror', e => errors.push(e.message));
  await page.route(/arcgisonline\.com|cache\.kartverket\.no|elevation-tiles-prod/, route => { if (slipp) return route.fallback(); venter.push(route); });

  await startLocal(page);
  await expect(page.locator('.trip')).toHaveCount(3);
  expect(venter.length).toBeGreaterThan(0);
  expect(await page.evaluate(() => map.loaded())).toBe(false);

  // En tur kan åpnes mens kartet fortsatt venter på flisene.
  await page.locator('.trip').first().click();
  await expect(page.locator('#playBtn')).toBeVisible();
  await page.locator('#crumbLog').click();
  await expect(page.locator('.trip')).toHaveCount(3);

  slipp = true;
  await Promise.all(venter.map(route => route.fallback()));
  await page.waitForFunction(() => map.queryRenderedFeatures({ layers: ['all-tracks-line'] }).length > 0);
  expect(await page.evaluate(() => document.body.classList.contains('view-log'))).toBe(true);
  expect(errors).toEqual([]);
});
