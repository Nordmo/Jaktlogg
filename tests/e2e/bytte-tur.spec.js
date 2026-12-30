import { test, expect, startLocal } from '../helpers/oppstart.js';
/* global window, document, location, state, store -- globale i index.html, brukes inne i page.evaluate */

// Feil funnet i gjennomgangen av stor skjerm: turen ble byttet under en dialog, et skjema eller en åpning som pågikk.
test.use({ viewport: { width: 1440, height: 900 } });
let feil;
test.beforeEach(({ page }) => { feil = []; page.on('pageerror', e => feil.push(e.message)); });
test.afterEach(() => { expect(feil).toEqual([]); });

const tittel = page => page.locator('#turTopp h2');
const adresse = page => page.evaluate(() => location.hash);
const turer = page => page.evaluate(() => [...state.trips].sort((a, b) => b.started_at.localeCompare(a.started_at)).map(t => ({ id: t.id, name: t.name })));
async function apne(page, tur) {
  await page.locator(`.trip[data-id="${tur.id}"]`).click();
  await expect(tittel(page)).toHaveText(tur.name);
  await page.waitForFunction(() => document.querySelector('#loading').hidden);
}
// Neste henting av en tur venter til slipp() kalles, som på en treg forbindelse.
const hold = page => page.evaluate(() => {
  const hent = store.getTrip;
  window.__klar = new Promise(r => { window.__slipp = r; });
  store.getTrip = async function (id) { await window.__klar; return hent.call(this, id); };
});
async function slipp(page) {
  await page.evaluate(() => window.__slipp());
  await page.waitForTimeout(500);
}

test('tilbake med «Rediger turen» åpen beholder turen, og endringen kan lagres', async ({ page }) => {
  await startLocal(page);
  const [a] = await turer(page);
  await apne(page, a);
  await page.getByRole('tab', { name: 'Om turen' }).click();
  await page.locator('#editTripBtn').click();
  await page.locator('#tNotes').fill('Mye vind på toppen');
  await page.goBack();
  await expect.poll(() => adresse(page)).toBe(`#tur=${a.id}`);
  await expect(page.locator('#tripModal')).toBeVisible();
  await page.locator('#tSave').click();
  await expect(page.locator('#tripModal')).toBeHidden();
  await expect(tittel(page)).toHaveText(a.name);
  expect(await page.evaluate(async id => (await store.getTrip(id)).notes, a.id)).toBe('Mye vind på toppen');
});

test('et skjema eller en dialog som åpnes mens neste tur hentes, blir på turen den hører til', async ({ page }) => {
  await startLocal(page);
  const [a, b] = await turer(page);
  await apne(page, a);
  await hold(page);
  await page.locator('#eldreBtn').click();
  await page.locator('#addPoiBtn').click();
  await page.locator('#treffSkjema').getByRole('button', { name: 'Lirype', exact: true }).click();
  await slipp(page);
  // Appen spør før skjemaet forkastes. «Fortsett» beholder skjemaet og turen.
  await expect(page.locator('#forkast')).toBeVisible();
  await page.locator('#forkastNei').click();
  await expect(tittel(page)).toHaveText(a.name);
  expect(await adresse(page)).toBe(`#tur=${a.id}`);
  const for0 = await page.evaluate(async id => (await store.listObs(id)).length, a.id);
  await page.locator('#tsLagre').click();
  await expect(page.locator('#treffSkjema')).toBeHidden();
  expect(await page.evaluate(async id => (await store.listObs(id)).length, a.id)).toBe(for0 + 1);
  // En dialog stopper byttet uten å spørre.
  await hold(page);
  await page.locator('#eldreBtn').click();
  await page.getByRole('tab', { name: 'Om turen' }).click();
  await page.locator('#editTripBtn').click();
  await slipp(page);
  await expect(page.locator('#tripModal')).toBeVisible();
  await expect(tittel(page)).toHaveText(a.name);
  await page.keyboard.press('Escape');
  await page.locator('#eldreBtn').click();
  await expect(tittel(page)).toHaveText(b.name);
});

test('tilbake og frem mens en tur hentes, ender der adressen sier', async ({ page }) => {
  await startLocal(page);
  const [a, b] = await turer(page);
  await apne(page, a);
  await page.goBack();
  await expect(page.locator('.trip').first()).toBeVisible();
  await hold(page);
  await page.goForward();
  await expect(page.locator('#loading')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#loading')).toBeHidden();
  await slipp(page);
  await expect(page.locator('.trip').first()).toBeVisible();
  expect(await adresse(page)).toBe('');
  // Fra den andre turen tilbake til den første, og frem igjen før den er hentet.
  await apne(page, a);
  await page.locator('#eldreBtn').click();
  await expect(tittel(page)).toHaveText(b.name);
  await page.waitForFunction(() => document.querySelector('#loading').hidden);
  await hold(page);
  await page.goBack();
  await page.goForward();
  await slipp(page);
  await expect(tittel(page)).toHaveText(b.name);
  expect(await adresse(page)).toBe(`#tur=${b.id}`);
});

test('tilbake avslutter presentasjonen, lukker analysen og lar ikke et halvt søk bli stående', async ({ page }) => {
  await startLocal(page);
  const [a] = await turer(page);
  await apne(page, a);
  await page.locator('#merBtn').click();
  await page.locator('#presentBtn').click();
  await page.goBack();
  await expect(page.locator('.trip').first()).toBeVisible();
  await expect(page.locator('body')).not.toHaveClass(/present/);
  await apne(page, a);
  await page.locator('#logMode [data-m="ana"]').click();
  await page.goBack();
  await expect(tittel(page)).toHaveText(a.name);
  await expect(page.locator('#logMode [data-m="map"]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#addPoiBtn').click();
  await page.locator('#treffSkjema').getByRole('button', { name: 'Lirype', exact: true }).click();
  await page.locator('#sok').pressSequentially('v');
  await page.locator('#forkastNei').click();
  await expect(page.locator('#sok')).toHaveValue('');
  expect(await page.evaluate(() => state.sok)).toBe('');
});
