// På en treg maskin er ruten ikke klar i kartet når turen nettopp er åpnet. Et klikk på den skal virke likevel.
import { test, expect, startLocal } from '../helpers/oppstart.js';
/* global map, state, Worker, document -- globale i siden, brukes inne i page.evaluate */

test('et klikk på ruten flytter markøren også før ruten er klar i kartet, og et klikk utenfor gjør det ikke', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  // Flisene med ruten blir aldri laget.
  await page.addInitScript(() => {
    const send = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (m, ...rest) { if (m && m.data && m.data.source === 'route' && m.data.tileID) return; return send.call(this, m, ...rest); };
  });
  await startLocal(page);
  await page.locator('.trip').first().click();
  await page.waitForFunction(() => state.view === 'trip' && map.isMoving());
  await page.waitForFunction(() => !map.isMoving());
  expect(await page.evaluate(() => map.isSourceLoaded('route'))).toBe(false);
  // Et punkt på ruten og et 60 px unna ruten, begge fritt i kartet.
  const p = await page.evaluate(() => {
    const T = state.T, r = map.getContainer().getBoundingClientRect(), px = T.pts.map(q => map.project([q.lon, q.lat]));
    const fri = (x, y) => { const e = document.elementFromPoint(r.left + x, r.top + y); return !!e && e.classList.contains('maplibregl-canvas'); };
    const paa = px.findIndex((q, i) => i > T.n * 0.3 && fri(q.x, q.y));
    for (let x = 40; x < r.width; x += 20) for (let y = 40; y < r.height; y += 20) if (fri(x, y) && Math.min(...px.map(q => Math.hypot(q.x - x, q.y - y))) > 60) return { paa: { x: r.left + px[paa].x, y: r.top + px[paa].y }, av: { x: r.left + x, y: r.top + y } };
    return null;
  });
  const for0 = await page.evaluate(() => state.progress);
  await page.mouse.click(p.av.x, p.av.y);
  await page.waitForTimeout(400); // et nytt klikk rett etter ville blitt et dobbeltklikk
  expect(await page.evaluate(() => state.progress)).toBe(for0);
  await page.mouse.click(p.paa.x, p.paa.y);
  // Eksempelturen går samme vei tilbake, så to steder langs turen ligger i det samme punktet. Markøren skal stå der det ble klikket.
  await expect.poll(() => page.evaluate(({ x, y, f }) => { const T = state.T, r = map.getContainer().getBoundingClientRect(), i = T.cum.findIndex(d => d >= state.progress * T.total), q = map.project([T.pts[i].lon, T.pts[i].lat]); return state.progress === f ? Infinity : Math.hypot(r.left + q.x - x, r.top + q.y - y); }, { ...p.paa, f: for0 })).toBeLessThan(12);
  expect(await page.evaluate(() => map.isSourceLoaded('route'))).toBe(false);
});
