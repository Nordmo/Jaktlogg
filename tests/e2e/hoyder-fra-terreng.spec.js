// Høydene i eksempelturene hentes fra terrengmodellen, som bare finnes i 3D. I 2D skal appen ikke vente på den.
import { test, expect, startLocal, med3D } from '../helpers/oppstart.js';
/* global state, map -- globale i index.html, brukes inne i page.evaluate */

const FLISER = /arcgisonline\.com|cache\.kartverket\.no|elevation-tiles-prod/;

test('i 2D er turen klar med en gang, også når kartflisene ikke er hentet', async ({ page }) => {
  // Flisene blir aldri besvart.
  let venter = 0;
  await page.route(FLISER, () => { venter++; });
  await startLocal(page);
  await page.locator('.trip').first().click();
  await page.waitForFunction(() => state.view === 'trip');
  await expect(page.locator('#loading')).toBeHidden({ timeout: 2000 });
  expect(venter).toBeGreaterThan(0);
  expect(await page.evaluate(() => map.loaded())).toBe(false);
});

test('i 3D hentes høydene fra terrengmodellen (virker som før)', async ({ page }) => {
  await startLocal(page);
  await med3D(page);
  await page.locator('.trip').first().click();
  await page.waitForFunction(() => state.view === 'trip' && state.eleFromTerrain, null, { timeout: 40_000 });
  await expect(page.locator('#loading')).toBeHidden();
  // Testterrenget er flatt på 500 moh.
  expect(await page.evaluate(() => Math.round(state.T.ele[0]))).toBe(500);
});
