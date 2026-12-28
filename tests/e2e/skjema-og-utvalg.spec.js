import { test, expect, startLocal } from '../helpers/oppstart.js';
/* global map, state, posAt, openSkjema, Flokk, DIAG, anaData, document -- globale i index.html, brukes inne i page.evaluate */

// Feil funnet i gjennomgangen av det nye designet (PR #37).
const TUR = 'Rypejakt Tromsdalstinden (eksempel)';
let feil;
test.beforeEach(({ page }) => { feil = []; page.on('pageerror', e => feil.push(e.message)); });
test.afterEach(() => { expect(feil).toEqual([]); });

async function apneTur(page) {
  await page.locator('.trip', { hasText: TUR }).click();
  await expect(page.locator('#playBtn')).toBeVisible();
  await page.waitForFunction(() => state.T && state.pois.length > 0 && !map.isMoving());
}

test('«Vis treffene i kartet» kan slås av igjen, og telleren følger utvalget', async ({ page }) => {
  await startLocal(page);
  await expect(page.locator('.trip')).toHaveCount(3);
  // Treffene fra én av turene, så utvalget er mindre enn turlista uansett hva eksempelturene inneholder.
  await page.evaluate(() => { const id = state.trips[0].id; state.allObs = state.allObs.filter(o => o.trip_id === id); });
  await page.locator('#logMode [data-m="ana"]').click();
  const rad = await page.evaluate(() => (DIAG.find(d => d.id === state.ana.diag) || DIAG[0]).rader(anaData()).findIndex(r => r.obs.length));
  await page.locator('#ana [data-rad]').nth(rad).click();
  await page.locator('#anaKart').click();
  await expect(page.locator('.trip')).toHaveCount(1);
  await expect(page.locator('#tripCount')).toHaveText('1 av 3 turer');
  await page.locator('#pane-log').getByRole('button', { name: 'Fjern utvalget' }).click();
  await expect(page.locator('.trip')).toHaveCount(3);
  await expect(page.locator('#tripCount')).toHaveText('3 turer');
});

test('et påbegynt rypetreff blir ikke stående når turen forlates', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await startLocal(page);
  await apneTur(page);
  await page.locator('#addPoiBtn').click();
  await page.locator('#treffSkjema [data-f="antall"][data-v="3"]').click();
  await page.locator('#brand').click(); // panelet med «Alle turer» er dekket av skjemaet
  await expect(page.locator('#forkast')).toBeVisible();
  await page.locator('#forkastNei').click();
  await expect(page.locator('#treffSkjema')).toBeVisible();
  await page.locator('#brand').click();
  await page.locator('#forkastJa').click();
  await expect(page.locator('#treffSkjema')).toBeHidden();
  await expect(page.locator('.trip').first()).toBeVisible();
});

test('kartet viser stedet som ble trykket, og polstringen fra arket blir ikke med tilbake', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await startLocal(page);
  await apneTur(page);
  const [x, y, d] = await page.evaluate(() => {
    const D = state.T.total * 0.6, p = posAt(state.T, D), q = map.project([p.lon, p.lat]), r = map.getCanvas().getBoundingClientRect();
    return [r.x + q.x, r.y + q.y, D];
  });
  await page.mouse.click(x, y, { button: 'right' });
  await expect(page.locator('#treffSkjema')).toBeVisible();
  await page.waitForFunction(() => !map.isMoving());
  const avstand = await page.evaluate(D => { const p = posAt(state.T, D), q = map.project([p.lon, p.lat]), c = map.project(map.getCenter()); return Math.hypot(q.x - c.x, q.y - c.y); }, d);
  expect(avstand).toBeLessThan(150);
  await page.locator('#tsLukk').click();
  await expect(page.locator('#treffSkjema')).toBeHidden();
  await page.locator('#arkHandtak').click();
  await expect.poll(() => page.evaluate(() => map.getPadding().bottom)).toBeGreaterThan(0);
  await page.locator('#tilbake').click();
  expect(await page.evaluate(() => map.getPadding().bottom)).toBe(0);
});

test('«Lagre og neste» går videre når bare antallet er valgt', async ({ page }) => {
  await startLocal(page);
  await apneTur(page);
  // To treff uten detaljer, som fra rundeknappen på klokka
  await page.evaluate(async () => {
    const to = state.pois.filter(p => p.kind === 'rype').sort((a, b) => a.d - b.d).slice(0, 2);
    state.pois = to; to.forEach(p => Object.assign(p, { habitat: null, outcome: null, species: null }));
    openSkjema(to[0], false);
  });
  await expect(page.locator('#tsKo')).toHaveText('1 av 2');
  const [forste, andre] = await page.evaluate(() => state.pois.map(p => p.id));
  await page.locator('#treffSkjema [data-f="antall"][data-v="4"]').click();
  await page.locator('#tsLagre').click();
  await expect(page.locator('#tsKo')).toHaveText('2 av 2');
  await expect(page.locator('#treffSkjema [data-f="antall"][aria-pressed="true"]')).toHaveCount(0);
  expect(await page.evaluate(id => state.pois.find(p => p.id === id).count, forste)).toBe(4);
  expect(andre).not.toBe(forste);
});

test('rypene får et nytt lerret når nettleseren har tatt grafikken', async ({ page }) => {
  await startLocal(page);
  const nytt = await page.evaluate(async () => {
    const a = Flokk.tegner(100, 100);
    a.gl.getExtension('WEBGL_lose_context').loseContext();
    const b = Flokk.tegner(100, 100);
    return { nytt: a !== b, virker: !b.gl.isContextLost() };
  });
  expect(nytt).toEqual({ nytt: true, virker: true });
});

test.describe('berøring', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  // Hovedtråden er opptatt i 400 ms når fingeren settes ned. Trykket er likevel holdt lenge nok, eller for kort.
  for (const [ms, aapner] of [[800, true], [450, false]]) {
    test(`trykk på ${ms} ms på en treg telefon ${aapner ? 'åpner' : 'åpner ikke'} skjemaet`, async ({ page }) => {
      await startLocal(page);
      await apneTur(page);
      const cdp = await page.context().newCDPSession(page);
      await page.evaluate(() => { setTimeout(() => { const t = performance.now(); while (performance.now() - t < 400); }, 50); });
      await page.waitForTimeout(70);
      const t0 = Date.now(), ned = cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 195, y: 400 }] });
      await page.waitForTimeout(Math.max(0, ms - (Date.now() - t0)));
      await Promise.all([ned, cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })]);
      await page.waitForTimeout(500);
      await expect(page.locator('#treffSkjema')).toBeVisible({ visible: aapner });
    });
  }
});

test('på telefon står turlista øverst når turen forlates, også når den var rullet ned', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await startLocal(page);
  await page.evaluate(() => { document.querySelector('#side').scrollTop = 1e4; });
  expect(await page.evaluate(() => document.querySelector('#side').scrollTop)).toBeGreaterThan(0);
  await page.locator('.trip').last().click();
  await expect(page.locator('#playBtn')).toBeVisible();
  await page.locator('#tilbake').click();
  await expect(page.locator('.trip').first()).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.querySelector('#side').scrollTop)).toBe(0);
});
