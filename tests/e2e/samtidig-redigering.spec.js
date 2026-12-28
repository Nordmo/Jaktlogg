import { test, expect, startCloud } from '../helpers/oppstart.js';

// Når en tur åpnes, fyller appen ut høyde, terreng og vær på rypetreff som mangler det. Testene holder den første
// utfyllingen tilbake på nettet, gjør en endring imens og slipper den så fri. Falsk Supabase i minnet, oppdiktede data.

const EIER = { id: '00000000-0000-4000-8000-00000000e1e1', email: 'din@epost.no' };
const T0 = Date.parse('2026-10-18T06:00:00Z'), N = 60;
const iso = i => new Date(T0 + i * 60_000).toISOString();
const pt = i => ({ lat: 69.62 + i * 0.0002, lon: 18.98 + i * 0.0003 });
const gpx = hoyde => `<?xml version="1.0"?><gpx version="1.1" creator="test" xmlns="http://www.topografix.com/GPX/1/1"><trk><trkseg>${
  Array.from({ length: N }, (_, i) => `<trkpt lat="${pt(i).lat}" lon="${pt(i).lon}"><ele>${hoyde}</ele><time>${iso(i)}</time></trkpt>`).join('')}</trkseg></trk></gpx>`;
const tur = (id, name, hoyde) => ({ id, owner: EIER.id, name, started_at: iso(0), distance_m: 1500, gain_m: 0, duration_s: 3540, with_dog: false, bag: 0, conditions: {}, gpx: gpx(hoyde) });
const treff = (id, i) => ({ id, trip_id: 'tur-1', owner: EIER.id, kind: 'rype', name: null, species: 'Lirype', count: 1, dog_point: false, shot: 0, note: null, habitat: 'lyng', outcome: 'ikke', ele: null, slope: null, aspect: null, wx: null, ...pt(i), d: i * 25, seen_at: iso(i), media_path: null, media_type: null, include_in_video: true, clip_start: 0, clip_len: 5 });

function lagSky() {
  const db = { trips: [tur('tur-1', 'Lavturen', 100), tur('tur-2', 'Høyturen', 900)], observations: [treff('a', 10), treff('b', 25), treff('c', 40)], import_skip: [] };
  let slipp;
  const sky = { bruker: EIER, db, holdt: false, slipp: () => slipp(), rad: id => db.observations.find(o => o.id === id) };
  const port = new Promise(r => { slipp = r; });
  sky.rute = async (route, req) => {
    const url = new URL(req.url()), metode = req.method(), h = req.headers();
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': h['access-control-request-headers'] || '*', 'access-control-allow-methods': 'GET,POST,PATCH,DELETE,OPTIONS' };
    const svar = (status, json) => route.fulfill({ status, headers: cors, contentType: 'application/json', body: json === undefined ? '' : JSON.stringify(json) });
    if (metode === 'OPTIONS') return svar(204);
    if (url.pathname === '/auth/v1/user') return svar(200, { ...EIER, aud: 'authenticated', role: 'authenticated' });
    if (url.pathname.startsWith('/functions/')) return svar(200, []);
    const navn = url.pathname.replace('/rest/v1/', '');
    if (!db[navn]) return svar(404, { message: 'Ukjent adresse' });
    if (navn === 'observations' && metode !== 'GET' && !sky.holdt) { sky.holdt = true; await port; }
    const filtre = [...url.searchParams].filter(([k]) => !['select', 'order', 'columns', 'on_conflict'].includes(k));
    const passer = r => filtre.every(([k, v]) => v === `eq.${r[k]}`);
    let rader;
    if (metode === 'POST') {
      const inn = [JSON.parse(req.postData())].flat();
      rader = inn.map(r => { const gammel = db[navn].find(x => x.id === r.id); if (gammel) return Object.assign(gammel, r); const ny = { owner: EIER.id, ...r }; db[navn].push(ny); return ny; });
    } else {
      rader = db[navn].filter(passer);
      if (metode === 'PATCH') rader.forEach(r => Object.assign(r, JSON.parse(req.postData())));
      if (metode === 'DELETE') db[navn] = db[navn].filter(r => !passer(r));
    }
    if ((h.accept || '').includes('vnd.pgrst.object')) return rader.length === 1 ? svar(200, rader[0]) : svar(406, { code: 'PGRST116', message: 'no rows' });
    return svar(200, rader);
  };
  return sky;
}

/* ---------- skjemaet for rypetreff ---------- */
async function apneSkjema(page, id) {
  await page.locator('[data-tab="obs"]').click();
  await page.locator(`.poi-row[data-id="${id}"]`).click();
  await page.locator('#poiCard [data-act="edit"]').click();
  await expect(page.locator('#treffSkjema')).toBeVisible();
}
async function skrivNotat(page, id, notat) {
  await apneSkjema(page, id);
  await page.locator('#tsMer').click();
  await page.locator('#tsNotat').fill(notat);
  await page.locator('#tsLagre').click();
  await expect(page.locator('#treffSkjema')).toBeHidden();
}

async function apneTurMedHoldtUtfylling(page) {
  const sky = lagSky();
  await startCloud(page, sky);
  await page.locator('.trip[data-id="tur-1"]').click();
  await expect(page.locator('#pane-tur h2')).toHaveText('Lavturen');
  await expect.poll(() => sky.holdt).toBe(true);
  return sky;
}

test('AK1: et treff som redigeres mens et annet fylles ut, beholder endringen', async ({ page }) => {
  const sky = await apneTurMedHoldtUtfylling(page);
  await skrivNotat(page, 'b', 'Lettet mot vinden');
  sky.slipp();
  // c kommer etter b, så når c er fylt ut, er b passert
  await expect.poll(() => sky.rad('c').ele).toBe(100);
  expect(sky.rad('a').ele).toBe(100);
  expect(sky.rad('b')).toMatchObject({ note: 'Lettet mot vinden', ele: 100 });
});

test('AK2: et treff som slettes under utfyllingen, kommer ikke tilbake', async ({ page }) => {
  const sky = await apneTurMedHoldtUtfylling(page);
  await apneSkjema(page, 'b');
  await page.locator('#tsMer').click();
  await page.locator('#tsSlett').click();
  await page.locator('#tsSlett').click();
  await expect(page.locator('#treffSkjema')).toBeHidden();
  sky.slipp();
  await expect.poll(() => sky.rad('c').ele).toBe(100);
  expect(sky.rad('b')).toBeUndefined();
});

test('AK3: treffene får ikke høyder fra en annen tur som åpnes under utfyllingen', async ({ page }) => {
  const sky = await apneTurMedHoldtUtfylling(page);
  await page.locator('#crumbLog').click();
  await page.locator('.trip[data-id="tur-2"]').click();
  await expect(page.locator('#pane-tur h2')).toHaveText('Høyturen');
  sky.slipp();
  await expect.poll(() => sky.rad('a').ele).toBe(100);
  await page.waitForTimeout(500); // utfyllingen skal ikke gå videre til b og c
  expect([sky.rad('b').ele, sky.rad('c').ele]).toEqual([null, null]);
});
