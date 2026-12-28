import { test, expect, startLocal } from '../helpers/oppstart.js';
/* global Local, openTrip, openExport, state, utenDato, Film, window, document -- globale i index.html, brukes inne i page.evaluate */

// Det gjennomgangen av turfilmen fant. Kravene ligger i tests/acceptance/turfilm.spec.js.
// Koderne og muxeren er etterlignet, fordi nettleseren i testen ikke kan kode H.264. Bildene tegnes ikke.
async function start(page) {
  await page.addInitScript(() => {
    const deler = { byteLength: 16, copyTo() {} };
    const koder = () => class { constructor(o) { this.o = o; this.encodeQueueSize = 0; this.state = 'configured'; } static async isConfigSupported(config) { return { supported: true, config }; } configure() {} encode() { this.o.output(deler, {}); } async flush() {} close() {} };
    for (const navn of ['VideoEncoder', 'AudioEncoder']) Object.defineProperty(window, navn, { configurable: true, writable: true, value: koder() });
    window.Mp4Muxer = { ArrayBufferTarget: class {}, Muxer: class { constructor(o) { this.target = o.target; } addVideoChunk() {} addAudioChunk() {} finalize() { this.target.buffer = new ArrayBuffer(4096); } } };
    window.delt = [];
    Object.defineProperty(window.navigator, 'canShare', { configurable: true, value: () => true });
    Object.defineProperty(window.navigator, 'share', { configurable: true, value: async d => { window.delt.push(d.files[0].name); } });
  });
  await startLocal(page);
  await page.evaluate(async () => {
    const punkt = i => `<trkpt lat="${69.6 + i * .0003}" lon="${19.1 + i * .0004}"><ele>${500 + i}</ele><time>${new Date(Date.UTC(2026, 9, 17, 7, i)).toISOString()}</time></trkpt>`;
    const gpx = `<?xml version="1.0"?><gpx version="1.1" creator="test" xmlns="http://www.topografix.com/GPX/1/1"><trk><trkseg>${Array.from({ length: 100 }, (_, i) => punkt(i)).join('')}</trkseg></trk></gpx>`;
    for (const name of ['Blåfjell', 'Rundhaugen']) { const id = crypto.randomUUID(); window[name] = id; await Local.saveTrip({ id, name, started_at: '2026-10-17T07:00:00Z', gpx, conditions: {} }, true); }
    Film.prototype.tegn = () => {};
    await openTrip(window['Blåfjell']); openExport();
  });
}
const lag = async page => { await page.locator('#eStart').click(); await expect(page.locator('#eDownload')).toBeVisible({ timeout: 60_000 }); };
const borte = async page => {
  await expect(page.locator('#eShare')).toBeHidden(); await expect(page.locator('#eDownload')).toBeHidden(); await expect(page.locator('#eScreen video')).toHaveCount(0);
};
const skjul = page => page.locator('#tfSkjul');

test('en ferdig film som viser stedet, kan ikke deles etter at «Skjul stedet» er slått på', async ({ page }) => {
  test.setTimeout(150_000);
  await start(page);
  await skjul(page).setChecked(false, { force: true });
  await page.locator('#eStart').click();
  await expect(skjul(page)).toBeDisabled(); // valget kan ikke endres mens filmen lages
  await expect(page.locator('#eDownload')).toBeVisible({ timeout: 60_000 });
  await page.locator('#eShare').click();
  expect(await page.evaluate(() => window.delt)).toEqual(['blåfjell-turfilm.mp4']);

  await expect(skjul(page)).toBeEnabled();
  await skjul(page).setChecked(true, { force: true });
  await borte(page);

  // Det samme når dialogen lukkes og åpnes igjen på en annen tur.
  await skjul(page).setChecked(false, { force: true }); await lag(page);
  await page.locator('#expClose').click();
  await page.evaluate(async () => { await openTrip(window.Rundhaugen); openExport(); });
  await expect(skjul(page)).toBeChecked(); await borte(page);
  await lag(page); await page.locator('#eShare').click();
  expect(await page.evaluate(() => window.delt)).toEqual(['blåfjell-turfilm.mp4', 'turfilm.mp4']);
});

test('mister enheten grafikken mens filmen gjøres klar, blir det en melding og ingen svart film', async ({ page }) => {
  await start(page);
  await page.evaluate(() => { const last = Film.prototype.last; Film.prototype.last = async function (...a) { await last.apply(this, a); this.gl.getExtension('WEBGL_lose_context').loseContext(); await new Promise(r => setTimeout(r, 50)); }; });
  await page.locator('#eStart').click();
  await expect(page.locator('#eNote')).toHaveText('Enheten hadde ikke nok grafikkminne.', { timeout: 60_000 });
  await expect(page.locator('#eStart')).toBeEnabled(); await borte(page);
});

test('Avbryt virker mens et bilde hentes, og bilder slippes fra minnet når de er vist', async ({ page }) => {
  await start(page);
  await page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = c.height = 32; c.getContext('2d').fillRect(0, 0, 32, 32); const fil = new File([await new Promise(r => c.toBlob(r))], 'b.png', { type: 'image/png' });
    state.pois = []; for (const f of [.3, .7]) state.pois.push(await Local.saveObs({ id: crypto.randomUUID(), trip_id: state.trip.id, kind: 'note', name: 'b', lat: 69.6, lon: 19.1, d: f * state.T.total, include_in_video: true }, fil));
    // Hvor mange bilder som er i minnet etter hvert bilde i filmen.
    window.iMinnet = []; const ramme = Film.prototype.ramme; Film.prototype.ramme = async function (x, t) { await ramme.call(this, x, t); window.iMinnet.push(this.medier.filter(m => m.el).length); };
  });
  await page.locator('#tfMedia').setChecked(true, { force: true });
  await lag(page);
  const antall = await page.evaluate(() => window.iMinnet);
  expect(Math.max(...antall)).toBe(1); expect(antall.at(-1)).toBe(0);

  await page.evaluate(() => { window.henter = false; Film.prototype.medium = () => { window.henter = true; return new Promise(() => {}); }; });
  await page.locator('#eStart').click();
  await page.waitForFunction(() => window.henter, null, { timeout: 60_000 });
  await page.locator('#eCancel').click();
  await expect(page.locator('#eStat')).toHaveText('Avbrutt', { timeout: 2000 });
  await expect(page.locator('#eStart')).toBeEnabled();
});

test('tidspunktene i MP4-fila nulles, og resten er urørt', async ({ page }) => {
  await startLocal(page);
  const r = await page.evaluate(() => {
    const boks = (navn, ...inn) => { const n = 8 + inn.reduce((s, d) => s + d.length, 0), u = new Uint8Array(n); new DataView(u.buffer).setUint32(0, n); u.set([...navn].map(c => c.charCodeAt(0)), 4); let i = 8; for (const d of inn) { u.set(d, i); i += d.length; } return u; };
    // versjon 0 har to tidspunkter på 4 byte, versjon 1 har to på 8 byte. Resten av boksen er fylt med 7.
    const hode = (navn, v) => boks(navn, [v, 0, 0, 0], new Uint8Array(v ? 16 : 8).fill(9), new Uint8Array(12).fill(7));
    const fil = (...tid) => boks('moov', hode('mvhd', tid[0]), boks('trak', hode('tkhd', tid[1]), boks('mdia', hode('mdhd', tid[2]), boks('hdlr', [9, 9, 9]))));
    return [fil(0, 0, 0), fil(1, 1, 1)].map(u => { const for_ = [...u], etter = [...new Uint8Array(utenDato(u.buffer))]; return { nullet: etter.filter((b, i) => b !== for_[i]).length, niere: etter.filter(b => b === 9).length, sjuere: etter.filter(b => b === 7).length }; });
  });
  expect(r).toEqual([{ nullet: 24, niere: 3, sjuere: 36 }, { nullet: 48, niere: 3, sjuere: 36 }]);
});
