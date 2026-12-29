// Telleren bak ?fps skal kunne leses på stor skjerm. AK4 i mobil.spec.js dekker telefonen.
import { test, expect, startLocal } from '../helpers/oppstart.js';
/* global document, history, location, getComputedStyle, setPresent -- globale i siden, brukes inne i page.evaluate */

for (const [width, height] of [[1440, 900], [820, 600]]) test(`${width}×${height}: bildetelleren ligger fritt i kartet i turlista, i en tur og i presentasjonen`, async ({ page }) => {
  await page.setViewportSize({ width, height });
  await page.addInitScript(() => { if (location.search !== '?fps') history.replaceState(null, '', location.pathname + '?fps'); });
  await startLocal(page);
  const dekkes = () => page.evaluate(() => {
    const f = document.querySelector('#fps'), r = f.getBoundingClientRect(), s = document.querySelector('#stage').getBoundingClientRect(), feil = [];
    if (r.left < s.left || r.right > s.right || r.top < s.top || r.bottom > s.bottom) feil.push('utenfor kartet');
    for (const e of document.querySelectorAll('#stage *')) {
      if (e === f || f.contains(e) || e.contains(f) || !e.matches('button, .rail, .mapbar, .legend, .maplibregl-ctrl, .kartvalg') || !e.checkVisibility({ visibilityProperty: true })) continue;
      const q = e.getBoundingClientRect();
      if (q.width && getComputedStyle(e).opacity !== '0' && q.left < r.right && q.right > r.left && q.top < r.bottom && q.bottom > r.top) feil.push(e.id || e.className || e.textContent);
    }
    return feil;
  });
  await expect(page.locator('#fps')).toHaveText(/^\d+ bilder\/s · \d×$/);
  expect(await dekkes(), 'i turlista').toEqual([]);
  await page.locator('.trip').first().click();
  await expect(page.locator('#playBtn')).toBeVisible();
  expect(await dekkes(), 'i turen').toEqual([]);
  await page.evaluate(() => setPresent(true));
  expect(await dekkes(), 'i presentasjonen').toEqual([]);
  if (process.env.BILDE) await page.screenshot({ path: `/tmp/fps-p-${width}.png` });
  await page.evaluate(() => setPresent(false));
  if (process.env.BILDE) await page.screenshot({ path: `/tmp/fps-${width}.png` });
});
