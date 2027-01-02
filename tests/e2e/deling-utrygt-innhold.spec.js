import { test, expect, startCloud } from '../helpers/oppstart.js';
/* global window -- brukes inne i page.evaluate */

// En delt tur er skrevet av en annen bruker, som kan legge hva som helst i feltene med et eget kall til databasen.
const uuid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const MEG = uuid(1), ANNEN = uuid(2), EGEN = uuid(11), DELT = uuid(12), ODELAGT = uuid(13);
const ONDT = '"><img src=x onerror="window.__xss=1">';
const spor = '<gpx><trk><trkseg>' + [0, 1, 2, 3].map(i => `<trkpt lat="${62 + i / 1000}" lon="9"><ele>${900 + i}</ele><time>2026-09-20T08:0${i}:00Z</time></trkpt>`).join('') + '</trkseg></trk></gpx>';
const tur = { started_at: '2026-09-20T08:00:00Z', distance_m: 333, gain_m: 3, duration_s: 180, with_dog: true, bag: 0, track_simple: [[9, 62, 900], [9, 62.003, 903]] };
const egen = { ...tur, id: EGEN, owner: MEG, delt: false, name: 'Min tur', conditions: {}, gpx: spor };
const delt = { ...tur, id: DELT, owner: ANNEN, eier_navn: `Navn${ONDT}`, name: `Tur${ONDT}`, area: ONDT, participants: ONDT, dogs: ONDT, notes: ONDT, conditions: { fore: ONDT, sikt: ONDT },
  weather_summary: { tmin: ONDT, tmax: ONDT, tavg: ONDT, ws: ONDT, wd: ONDT, wg: ONDT, pr: ONDT, sd: ONDT, cc: ONDT, src: ONDT, pre: { tmin: ONDT, tmax: ONDT, ws: ONDT, wd: ONDT, pr: ONDT, sf: ONDT } } };
const odelagt = { ...tur, id: ODELAGT, owner: ANNEN, eier_navn: 'Annen', name: 'Ødelagt linje', conditions: null, track_simple: [null, 'x', [ONDT]] };
const utenfor = { ...tur, id: uuid(14), owner: ANNEN, eier_navn: 'Annen', name: 'Utenfor kartet', conditions: {}, track_simple: [[9, 999, 1], [999, 62, 1]] };
const obs = ['rype', 'vilt', 'note'].map((kind, i) => ({ id: uuid(21 + i), trip_id: DELT, owner: ANNEN, kind, name: kind === 'rype' ? null : ONDT, species: ONDT, count: 2, shot: 0, dog_point: true, note: ONDT, habitat: ONDT, outcome: ONDT, plumage: ONDT, ele: 900, slope: 1, aspect: 1, wx: { t: ONDT, ws: ONDT, wd: ONDT }, lat: 62.001 + i / 2000, lon: 9, d: 100 * i, seen_at: '2026-09-20T08:01:00Z', media_path: null, media_type: ONDT, include_in_video: true, clip_start: 0, clip_len: 5 }));
const sky = { bruker: { id: MEG, email: 'din@epost.no' }, rute: route => {
  const r = route.request(), url = new URL(r.url()), headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': r.headers()['access-control-request-headers'] || '*', 'access-control-allow-methods': '*' };
  const svar = { '/rest/v1/trips': [egen], '/rest/v1/observations': [], '/rest/v1/rpc/delte_turer': [delt, odelagt, utenfor], '/rest/v1/rpc/delt_tur': { ...delt, gpx: spor.replace('</trkseg>', '<trkpt lat="999" lon="9"></trkpt></trkseg>'), weather: { time: ONDT, t: [1] } }, '/rest/v1/rpc/delte_observasjoner': [...obs, { ...obs[0], id: uuid(29), lat: 999 }],
    '/rest/v1/rpc/familie_og_venner': { navn: ONDT, personer: [{ id: ANNEN, navn: `Navn${ONDT}` }], tilganger: [{ tur: EGEN, id: ANNEN, navn: `Navn${ONDT}` }], koder: [] } }[url.pathname] ?? [];
  const ett = (r.headers().accept || '').includes('vnd.pgrst.object') && Array.isArray(svar);
  return route.fulfill({ status: 200, headers, contentType: 'application/json', body: JSON.stringify(ett ? svar[0] : svar) });
} };

for (const [navn, viewport] of [['telefon', { width: 390, height: 844 }], ['stor skjerm', { width: 1280, height: 800 }]]) {
  test(`HTML og ødelagte felter i en delt tur kjøres ikke og stopper ikke turlista (${navn})`, async ({ page }) => {
    await page.setViewportSize(viewport); const feil = []; page.on('pageerror', e => feil.push(e.message));
    await startCloud(page, sky);
    await expect(page.locator('.trip')).toHaveCount(4);
    const ev = kode => page.evaluate(k => window.eval(k), kode);
    await ev('visFV()'); await expect(page.locator('#fvModal li')).toHaveCount(4); await page.keyboard.press('Escape');
    for (const o of obs) { await ev(`openLogObs('${o.id}')`); await expect(page.locator('#poiCard')).toBeVisible(); }
    await ev(`visObsListe(${JSON.stringify(obs.map(o => o.id))})`); await ev('closePoi()');
    await ev(`openTrip('${DELT}')`); await expect(page.locator('#turTopp h2')).toHaveText(delt.name);
    expect(await ev('[state.T.pts.length,state.pois.length,state.trip.weather]')).toEqual([4, 3, null]);
    for (const o of obs) { await ev(`openPoi('${o.id}')`); await page.waitForTimeout(150); }
    await ev('closePoi();showLog()'); await ev(`openTrip('${EGEN}')`); await expect(page.locator('#turTopp h2')).toHaveText('Min tur');
    await ev('visDel()'); await expect(page.locator('#dListe li')).toHaveCount(1);
    expect(await page.evaluate(() => window.__xss)).toBeUndefined();
    await expect(page.locator('img[src="x"]')).toHaveCount(0);
    expect(feil).toEqual([]);
  });
}
