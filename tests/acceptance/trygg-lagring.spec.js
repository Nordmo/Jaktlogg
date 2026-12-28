import { test, expect, startCloud } from '../helpers/oppstart.js';
import { closeSync, ftruncateSync, mkdtempSync, openSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Encoder, Profile } from '@garmin/fitsdk';

// Akseptansetester for docs/specs/trygg-lagring.md.
// Appen kjører innlogget mot en falsk Supabase her i fila: tabeller og filer i minnet, med samme regler som databasen
// der de betyr noe (unik id, unik klokketur, not null, og at ett kall lagrer alle radene eller ingen).
// sky.svikt bestemmer hvilke kall som brytes: 'avbrutt' (kallet kom aldri fram) eller 'tapt' (lagret, men svaret ble borte).
// Testene sier ingenting om hvor mange kall appen bruker. Alle data er oppdiktet.

const EIER = { id: '00000000-0000-4000-8000-00000000e1e1', email: 'din@epost.no' };
const ANNEN = '00000000-0000-4000-8000-00000000c0c0';
const T0 = Date.parse('2026-10-18T06:00:00Z'), N = 130, STEG = 30_000;
const iso = i => new Date(T0 + i * STEG).toISOString();
const pt = i => ({ lat: 69.62 + i * 0.00012, lon: 18.98 + i * 0.00018, ele: 120 + i * 1.8 });
const LAPS = [iso(40), iso(80)]; // de to manuelle rundetrykkene i filene under

/* ---------- turfiler ---------- */
function tcx(trigger = 'Manual') {
  const runde = (fra, til) => `<Lap StartTime="${iso(fra)}"><TotalTimeSeconds>${(til - fra) * STEG / 1000}</TotalTimeSeconds><TriggerMethod>${trigger}</TriggerMethod><Track>${
    Array.from({ length: til - fra }, (_, k) => { const p = pt(fra + k); return `<Trackpoint><Time>${iso(fra + k)}</Time><Position><LatitudeDegrees>${p.lat}</LatitudeDegrees><LongitudeDegrees>${p.lon}</LongitudeDegrees></Position><AltitudeMeters>${p.ele}</AltitudeMeters></Trackpoint>`; }).join('')}</Track></Lap>`;
  return `<?xml version="1.0"?><TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2"><Activities><Activity Sport="Other"><Id>${iso(0)}</Id>${runde(0, 40)}${runde(40, 80)}${runde(80, N)}</Activity></Activities></TrainingCenterDatabase>`;
}
function gpxMedVeipunkter() {
  const v = (i, navn) => `<wpt lat="${pt(i).lat}" lon="${pt(i).lon}"><time>${iso(i)}</time><name>${navn}</name></wpt>`;
  return `<?xml version="1.0"?><gpx version="1.1" creator="test" xmlns="http://www.topografix.com/GPX/1/1">${v(30, 'Rype 3')}${v(60, 'Rasteplass')}<trk><name>Veipunkttur</name><trkseg>${
    Array.from({ length: N }, (_, i) => `<trkpt lat="${pt(i).lat}" lon="${pt(i).lon}"><ele>${pt(i).ele}</ele><time>${iso(i)}</time></trkpt>`).join('')}</trkseg></trk></gpx>`;
}
function fit() {
  const e = new Encoder(), d = i => new Date(T0 + i * STEG), sc = g => Math.round(g * 2 ** 31 / 180);
  e.onMesg(Profile.MesgNum.FILE_ID, { manufacturer: 'development', product: 1, timeCreated: d(0), type: 'activity' });
  for (let i = 0; i < N; i++) e.onMesg(Profile.MesgNum.RECORD, { timestamp: d(i), positionLat: sc(pt(i).lat), positionLong: sc(pt(i).lon), enhancedAltitude: pt(i).ele });
  for (const [fra, til, lapTrigger] of [[0, 40, 'manual'], [40, 80, 'manual'], [80, N - 1, 'sessionEnd']]) {
    const s = (til - fra) * STEG / 1000;
    e.onMesg(Profile.MesgNum.LAP, { timestamp: d(til), startTime: d(fra), totalElapsedTime: s, totalTimerTime: s, lapTrigger });
  }
  const tot = (N - 1) * STEG / 1000;
  e.onMesg(Profile.MesgNum.SESSION, { timestamp: d(N - 1), startTime: d(0), totalElapsedTime: tot, totalTimerTime: tot, sport: 'hiking' });
  e.onMesg(Profile.MesgNum.ACTIVITY, { timestamp: d(N - 1), numSessions: 1, type: 'manual', totalTimerTime: tot });
  return Buffer.from(e.close());
}
const KLOKKE = { id: 'i900001', type: 'Hike', start_date: iso(0), start_date_local: iso(0), distance: 2000 };
const FIT = fit();

/* ---------- rader ---------- */
const tur = (name, extra = {}) => ({ id: crypto.randomUUID(), owner: EIER.id, name, area: null, started_at: iso(0), distance_m: 2000, gain_m: 230, duration_s: 3870, participants: null, with_dog: false, dogs: null, bag: 0, notes: null, conditions: {}, weather: null, weather_summary: null, track_simple: null, effort: null, gpx: tcx(), source_id: null, ...extra });
const obs = (trip, extra = {}) => ({ id: crypto.randomUUID(), trip_id: trip.id, owner: EIER.id, kind: 'rype', name: null, species: 'Lirype', count: 1, dog_point: false, shot: 0, note: null, habitat: 'lyng', outcome: 'ikke', ele: 190, slope: 5, aspect: 90, wx: null, lat: pt(20).lat, lon: pt(20).lon, d: 300, seen_at: iso(20), media_path: null, media_type: null, include_in_video: true, clip_start: 0, clip_len: 5, ...extra });

/* ---------- falsk Supabase ---------- */
const STANDARD = { trips: { with_dog: false, bag: 0 }, observations: { kind: 'rype', dog_point: false, shot: 0, include_in_video: true, clip_start: 0, clip_len: 5 } };
const PAKREVD = { trips: ['name', 'gpx'], observations: ['trip_id', 'lat', 'lon'], import_skip: ['source_id'] };
function lagSky({ trips = [], observations = [], klokke = [], filer = [] } = {}) {
  const sky = { db: { trips: [...trips], observations: [...observations], import_skip: [] }, filer: new Set(filer), kall: [], svikt: () => null };
  const feil = (code, message, details = null) => ({ status: code === '23505' ? 409 : 400, json: { code, message, details, hint: null } });
  function lagre(navn, url, prefer, body) {
    const tabell = sky.db[navn], liste = Array.isArray(body), upsert = prefer.includes('resolution=merge-duplicates'), hopp = prefer.includes('resolution=ignore-duplicates');
    const kolonner = (url.searchParams.get('columns') || '').split(',').map(k => k.replace(/"/g, '')).filter(Boolean);
    const neste = [...tabell], ut = [];
    for (const r0 of liste ? body : [body]) {
      const r = { ...r0 };
      // PostgREST: felter som mangler i noen av radene, blir null, med mindre kallet ber om standardverdien.
      if (!prefer.includes('missing=default')) for (const k of kolonner) if (!(k in r)) r[k] = null;
      const ny = { id: crypto.randomUUID(), owner: EIER.id, ...STANDARD[navn], ...r };
      const i = neste.findIndex(x => x.id === ny.id);
      if (i >= 0 && hopp) continue;
      if (i >= 0 && !upsert) return feil('23505', `duplicate key value violates unique constraint "${navn}_pkey"`, 'Key (id) already exists.');
      const rad = i >= 0 ? { ...neste[i], ...r } : ny;
      const tom = [...Object.keys(STANDARD[navn] || {}), ...PAKREVD[navn]].find(k => rad[k] == null);
      if (tom) return feil('23502', `null value in column "${tom}" of relation "${navn}" violates not-null constraint`);
      if (navn === 'trips' && rad.source_id != null && neste.some((x, j) => j !== i && x.owner === rad.owner && x.source_id === rad.source_id)) return feil('23505', 'duplicate key value violates unique constraint "trips_owner_source_id_key"', 'Key (owner, source_id) already exists.');
      if (navn === 'observations' && !sky.db.trips.some(t => t.id === rad.trip_id)) return feil('23503', 'violates foreign key constraint "observations_trip_id_fkey"');
      if (i >= 0) neste[i] = rad; else neste.push(rad);
      ut.push(rad);
    }
    sky.db[navn] = neste;
    return { status: 201, rader: ut };
  }
  function svar(url, metode, h, req) {
    if (url.pathname === '/auth/v1/user') return { status: 200, json: { ...EIER, aud: 'authenticated', role: 'authenticated' } };
    if (url.pathname.startsWith('/auth/v1/')) return { status: 204 };
    if (url.pathname.startsWith('/functions/v1/klokke')) return url.searchParams.get('id') ? { status: 200, body: FIT, type: 'application/octet-stream' } : { status: 200, json: klokke };
    if (url.pathname.startsWith('/storage/v1/object/')) {
      const sti = decodeURIComponent(url.pathname).replace(/^\/storage\/v1\/object\/(authenticated\/)?media\/?/, '');
      if (metode === 'POST' || metode === 'PUT') { sky.filer.add(sti); return { status: 200, json: { Key: `media/${sti}`, Id: crypto.randomUUID() } }; }
      if (metode === 'DELETE') { const p = sti ? [sti] : JSON.parse(req.postData()).prefixes; p.forEach(x => sky.filer.delete(x)); return { status: 200, json: p.map(name => ({ name })) }; }
      return sky.filer.has(sti) ? { status: 200, body: Buffer.from('bilde'), type: 'image/jpeg' } : { status: 404, json: { message: 'Object not found' } };
    }
    const navn = (url.pathname.match(/^\/rest\/v1\/(\w+)$/) || [])[1];
    if (!sky.db[navn]) return { status: 404, json: { code: 'PGRST205', message: `Ukjent adresse ${url.pathname}` } };
    const filtre = [...url.searchParams].filter(([k]) => !['select', 'order', 'limit', 'offset', 'on_conflict', 'columns'].includes(k));
    const treff = r => filtre.every(([k, v]) => v.startsWith('in.(') ? v.slice(4, -1).split(',').map(x => x.replace(/"/g, '')).includes(String(r[k])) : v === `eq.${r[k]}`);
    let res;
    if (metode === 'GET') res = { status: 200, rader: sky.db[navn].filter(treff) };
    else if (metode === 'POST') res = lagre(navn, url, h.prefer || '', JSON.parse(req.postData()));
    else if (metode === 'PATCH') { const b = JSON.parse(req.postData()); sky.db[navn] = sky.db[navn].map(r => treff(r) && r.owner === EIER.id ? { ...r, ...b } : r); res = { status: 200, rader: sky.db[navn].filter(treff) }; }
    else { res = { status: 200, rader: sky.db[navn].filter(treff) }; sky.db[navn] = sky.db[navn].filter(r => !treff(r)); }
    if (!res.rader) return res;
    if (metode !== 'GET' && !(h.prefer || '').includes('return=representation')) return { status: res.status === 201 ? 201 : 204 };
    if ((h.accept || '').includes('vnd.pgrst.object')) return res.rader.length === 1 ? { status: res.status, json: res.rader[0] } : { status: 406, json: { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned', details: null, hint: null } };
    return { status: res.status, json: res.rader };
  }
  sky.bruker = EIER;
  sky.rute = async (route, req) => {
    const url = new URL(req.url()), metode = req.method(), h = req.headers();
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': h['access-control-request-headers'] || '*', 'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS', 'access-control-expose-headers': 'content-range' };
    if (metode === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const k = { metode, sti: url.pathname, storage: url.pathname.startsWith('/storage/'), rader: 0 };
    if (metode === 'POST' && url.pathname.startsWith('/rest/')) { const b = JSON.parse(req.postData()); k.rader = Array.isArray(b) ? b.length : 1; }
    const svikt = sky.svikt(k);
    sky.kall.push({ ...k, svikt });
    if (svikt === 'avbrutt') return route.abort();
    const s = svar(url, metode, h, req);
    if (svikt === 'tapt') return route.abort();
    return route.fulfill({ status: s.status, headers: cors, contentType: s.type || 'application/json', body: s.body || (s.json === undefined ? '' : JSON.stringify(s.json)) });
  };
  return sky;
}
const tilTabell = (k, navn) => k.metode === 'POST' && k.sti === `/rest/v1/${navn}`;
// Bryter lagringen av observasjoner fra og med observasjon nummer n, uansett om de sendes samlet eller én og én.
const bruddVedObs = n => { let sum = 0; return k => { if (!tilTabell(k, 'observations')) return null; sum += k.rader; return sum >= n ? 'avbrutt' : null; }; };
const virker = () => null;

/* ---------- hjelpere i appen ---------- */
const lagreKnapp = page => page.locator('#tripModal').getByRole('button', { name: 'Lagre tur', exact: true });
const ALLEREDE = 'Turen er allerede lagt inn.';
const MANGLER = 'Turen er lagret, men observasjonene mangler. Trykk «Lagre tur» for å prøve igjen.';
const IKKE_LAGRET = 'Observasjonene fra fila ble ikke lagret.';
const tider = sky => sky.db.observations.map(o => new Date(o.seen_at).toISOString()).sort();
async function fraKlokka(page) {
  await page.locator(`#klokke [data-id="${KLOKKE.id}"]`).getByRole('button', { name: 'Legg inn' }).click();
  await expect(page.locator('#tripModal')).toBeVisible();
}
async function fraFil(page, name, innhold) {
  await page.locator('#gpxInput').setInputFiles({ name, mimeType: 'application/xml', buffer: Buffer.from(innhold) });
  await expect(page.locator('#tripModal')).toBeVisible();
}
async function lagreMedBrudd(page, sky, svikt, avbrutt) {
  sky.svikt = svikt;
  await lagreKnapp(page).click();
  await expect.poll(() => sky.kall.some(k => k.svikt === avbrutt)).toBe(true);
  await expect(lagreKnapp(page)).toBeEnabled();
  await expect(page.locator('#tripModal')).toBeVisible();
  sky.svikt = virker;
}
async function lagreOgSeTuren(page, navn) {
  await lagreKnapp(page).click();
  await expect(page.locator('#tripModal')).toBeHidden();
  await expect(page.locator('body')).toHaveClass(/view-trip/);
  await expect(page.locator('#pane-tur h2')).toHaveText(navn);
}
async function apneTur(page, t) {
  await page.locator(`.trip[data-id="${t.id}"]`).click();
  await expect(page.locator('#pane-tur h2')).toHaveText(t.name);
  await expect(page.locator('#loading')).toBeHidden();
}

/* ---------- ny tur ---------- */
test('AK1: en avbrutt klokketur kan fullføres med begge rypetreffene', async ({ page }) => {
  const sky = lagSky({ klokke: [KLOKKE] });
  await startCloud(page, sky);
  await fraKlokka(page);
  await lagreMedBrudd(page, sky, bruddVedObs(2), 'avbrutt');
  await expect(page.getByText(MANGLER)).toBeVisible();
  await lagreOgSeTuren(page, /Jakttur/);
  expect(sky.db.trips).toHaveLength(1);
  expect(tider(sky)).toEqual(LAPS);
});

for (const [navn, fil, innhold, forventet] of [['rundetrykk', 'tur.tcx', tcx(), LAPS], ['veipunkter', 'tur.gpx', gpxMedVeipunkter(), [iso(30), iso(60)]]]) {
  test(`AK2: en avbrutt tur fra fil med ${navn} lagres én gang, med det nye navnet`, async ({ page }) => {
    const sky = lagSky();
    await startCloud(page, sky);
    await fraFil(page, fil, innhold);
    await lagreMedBrudd(page, sky, bruddVedObs(2), 'avbrutt');
    await page.locator('#tName').fill('Nytt navn');
    await lagreOgSeTuren(page, 'Nytt navn');
    expect(sky.db.trips.map(t => t.name)).toEqual(['Nytt navn']);
    expect(tider(sky)).toEqual(forventet);
  });
}

for (const kilde of ['klokka', 'fil']) {
  test(`AK3: tapt svar etter at turen fra ${kilde} ble lagret, gir ingen dobbel tur`, async ({ page }) => {
    const sky = lagSky({ klokke: kilde === 'klokka' ? [KLOKKE] : [] });
    await startCloud(page, sky);
    if (kilde === 'klokka') await fraKlokka(page); else await fraFil(page, 'tur.tcx', tcx());
    await lagreMedBrudd(page, sky, k => tilTabell(k, 'trips') ? 'tapt' : null, 'tapt');
    expect(sky.db.trips).toHaveLength(1);
    await lagreOgSeTuren(page, /Jakttur/);
    await expect(page.getByText(ALLEREDE)).toBeHidden();
    expect(sky.db.trips).toHaveLength(1);
    expect(tider(sky)).toEqual(LAPS);
  });
}

test('AK4: samme klokketur lagret fra en annen fane gir beskjed og ingen ny tur (virker som før)', async ({ page }) => {
  const sky = lagSky({ klokke: [KLOKKE] });
  await startCloud(page, sky);
  await fraKlokka(page);
  const annen = tur('Fra en annen fane', { source_id: KLOKKE.id });
  sky.db.trips.push(annen);
  await lagreKnapp(page).click();
  await expect(page.getByText(ALLEREDE)).toBeVisible();
  expect(sky.db.trips.map(t => t.id)).toEqual([annen.id]);
  expect(sky.db.observations).toHaveLength(0);
});

for (const [width, height] of [[1280, 800], [390, 844]]) {
  test(`AK5: eieren kan legge inn observasjonene som aldri ble lagret (${width}×${height})`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const t = tur('Avbrutt tur'), sky = lagSky({ trips: [t] });
    await startCloud(page, sky);
    await apneTur(page, t);
    await expect(page.getByText(IKKE_LAGRET)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Ikke legg inn', exact: true })).toBeVisible();
    if (width < 980) await expect(page.locator('#side')).not.toHaveClass(/open/);
    const kart = await page.locator('#stage').boundingBox(), b = await page.getByText(IKKE_LAGRET).boundingBox();
    expect(b.x).toBeGreaterThanOrEqual(kart.x);
    expect(b.x + b.width).toBeLessThanOrEqual(kart.x + kart.width);
    expect(b.y).toBeGreaterThanOrEqual(kart.y);
    expect(b.y + b.height).toBeLessThanOrEqual(kart.y + kart.height);
    await page.getByRole('button', { name: 'Legg inn', exact: true }).click();
    await expect(page.getByText(IKKE_LAGRET)).toBeHidden();
    await expect.poll(() => tider(sky)).toEqual(LAPS);
    expect(sky.db.observations.every(o => o.trip_id === t.id && o.kind === 'rype')).toBe(true);
  });
}

for (const [navn, lag] of [
  ['turen har en observasjon', () => { const t = tur('Uten beskjed'); return { t, o: [obs(t)] }; }],
  ['fila ikke har rundetrykk eller veipunkter', () => ({ t: tur('Uten beskjed', { gpx: tcx('Distance') }), o: [] })],
  ['turen eies av en annen', () => ({ t: tur('Uten beskjed', { owner: ANNEN }), o: [] })],
]) {
  test(`AK6: beskjeden vises ikke når ${navn}`, async ({ page }) => {
    const kontroll = tur('Med beskjed'), { t, o } = lag(), sky = lagSky({ trips: [kontroll, t], observations: o });
    await startCloud(page, sky);
    await apneTur(page, kontroll);
    await expect(page.getByText(IKKE_LAGRET)).toBeVisible();
    await page.locator('#crumbLog').click();
    await expect(page.getByText(IKKE_LAGRET)).toBeHidden();
    await apneTur(page, t);
    await page.waitForTimeout(1000); // beskjeden skal ha hatt tid til å komme
    await expect(page.getByText(IKKE_LAGRET)).toBeHidden();
  });
}

test('AK6: «Ikke legg inn» huskes for turen i samme nettleser', async ({ page }) => {
  const t = tur('Med beskjed'), annen = tur('Annen tur med beskjed'), sky = lagSky({ trips: [t, annen] });
  await startCloud(page, sky);
  await apneTur(page, t);
  await page.getByRole('button', { name: 'Ikke legg inn', exact: true }).click();
  await expect(page.getByText(IKKE_LAGRET)).toBeHidden();
  await page.reload();
  await page.locator('#crumbLog').click({ timeout: 30_000 }); // turen åpnes igjen når siden lastes på nytt
  await expect(page.locator('#pane-log .trips')).toBeVisible();
  await apneTur(page, t);
  await page.waitForTimeout(1000); // beskjeden skal ha hatt tid til å komme
  await expect(page.getByText(IKKE_LAGRET)).toBeHidden();
  await page.locator('#crumbLog').click();
  await apneTur(page, annen);
  await expect(page.getByText(IKKE_LAGRET)).toBeVisible();
  expect(sky.db.observations).toHaveLength(0);
});

/* ---------- gjenoppretting ---------- */
const kopi = (trips, observations) => ({ name: 'kopi.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ app: 'hoydespor', format: 1, exported: iso(0), trips: trips.map(({ owner, ...t }) => { void owner; return t; }), observations: observations.map(({ owner, ...o }) => { void owner; return { ...o, media_path: null, had_media: false }; }) })) });

test('AK7: en avbrutt gjenoppretting kan fullføres med alle fem observasjonene', async ({ page }) => {
  const t = tur('Fra kopien'), fem = Array.from({ length: 5 }, (_, i) => obs(t, { note: `nr ${i + 1}` }));
  // En eldre kopi kan mangle felter i noen av radene. De skal få databasens standardverdi.
  delete fem[2].dog_point;
  const sky = lagSky(), fil = kopi([t], fem);
  await startCloud(page, sky);
  sky.svikt = bruddVedObs(3);
  await page.locator('#restoreInput').setInputFiles(fil);
  await expect.poll(() => sky.kall.some(k => k.svikt === 'avbrutt')).toBe(true);
  await expect(page.locator('#loading')).toBeHidden();
  sky.svikt = virker;
  await page.locator('#restoreInput').setInputFiles(fil);
  await expect(page.locator('#toast')).toContainText('5 observasjoner');
  expect(sky.db.trips.map(x => x.id)).toEqual([t.id]);
  expect(sky.db.observations.map(o => o.id).sort()).toEqual(fem.map(o => o.id).sort());
});

test('AK8: en tur som allerede har observasjoner, endres ikke av gjenoppretting (virker som før)', async ({ page }) => {
  const t = tur('Navn i databasen'), min = obs(t, { note: 'endret etter kopien' }), slettet = obs(t);
  const sky = lagSky({ trips: [t], observations: [min] });
  await startCloud(page, sky);
  await page.locator('#restoreInput').setInputFiles(kopi([{ ...t, name: 'Navn i kopien' }], [{ ...min, note: 'fra kopien' }, slettet]));
  await expect(page.locator('#toast')).toContainText('Gjenopprettet');
  expect(sky.db.trips.map(x => x.name)).toEqual(['Navn i databasen']);
  expect(sky.db.observations.map(o => [o.id, o.note])).toEqual([[min.id, 'endret etter kopien']]);
});

/* ---------- bytte av bilde ---------- */
const GAMMEL = `${EIER.id}/tur/gammel.jpg`;
const NY = { name: 'ny.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('nytt bilde') };
async function apneBildet(page) {
  const t = tur('Tur med bilde'), o = obs(t, { kind: 'photo', name: 'Utsikten', species: null, count: null, habitat: null, outcome: null, media_path: GAMMEL, media_type: 'image' });
  const sky = lagSky({ trips: [t], observations: [o], filer: [GAMMEL] });
  await startCloud(page, sky);
  await apneTur(page, t);
  await page.locator('.tab[data-tab="obs"]').click();
  await page.locator(`.poi-row[data-id="${o.id}"]`).click();
  await page.locator('#poiCard').getByRole('button', { name: 'Rediger' }).click();
  await expect(page.locator('#poiModal')).toBeVisible();
  return sky;
}
// Lagrer og gir kallene som ble sendt etter trykket.
async function lagreBildet(page, sky) {
  const fra = sky.kall.length;
  await page.locator('#fSave').click();
  return () => sky.kall.slice(fra);
}
const lastetOpp = k => k.storage && ['POST', 'PUT'].includes(k.metode);

test('AK9: feiler opplastingen, beholdes det gamle bildet', async ({ page }) => {
  const sky = await apneBildet(page);
  await page.locator('#fMedia').setInputFiles(NY);
  sky.svikt = k => lastetOpp(k) ? 'avbrutt' : null;
  const kall = await lagreBildet(page, sky);
  await expect(page.locator('#fErr')).toBeVisible();
  expect(kall().some(lastetOpp)).toBe(true);
  await expect(page.locator('#poiModal')).toBeVisible();
  expect([...sky.filer]).toEqual([GAMMEL]);
  expect(sky.db.observations[0].media_path).toBe(GAMMEL);
});

test('AK10: blir ikke observasjonen lagret, slettes ingen av bildene', async ({ page }) => {
  const sky = await apneBildet(page);
  await page.locator('#fMedia').setInputFiles(NY);
  sky.svikt = k => ['POST', 'PATCH'].includes(k.metode) && k.sti === '/rest/v1/observations' ? 'avbrutt' : null;
  const kall = await lagreBildet(page, sky);
  await expect(page.locator('#fErr')).toBeVisible();
  await expect(page.locator('#poiModal')).toBeVisible();
  expect(kall().some(lastetOpp)).toBe(true);
  expect(kall().some(k => k.storage && k.metode === 'DELETE')).toBe(false);
  expect(sky.filer.has(GAMMEL)).toBe(true);
  expect(sky.filer.size).toBe(2);
});

test('AK11: ved vellykket bytte slettes det gamle bildet etter at observasjonen er lagret', async ({ page }) => {
  const sky = await apneBildet(page);
  await page.locator('#fMedia').setInputFiles(NY);
  const kall = await lagreBildet(page, sky);
  await expect(page.locator('#poiModal')).toBeHidden();
  await expect.poll(() => sky.filer.has(GAMMEL)).toBe(false);
  const ny = sky.db.observations[0].media_path;
  expect(ny).not.toBe(GAMMEL);
  expect([...sky.filer]).toEqual([ny]);
  const lagret = kall().findIndex(k => ['POST', 'PATCH'].includes(k.metode) && k.sti === '/rest/v1/observations');
  const slettet = kall().findIndex(k => k.storage && k.metode === 'DELETE');
  expect(lagret).toBeGreaterThanOrEqual(0);
  expect(slettet).toBeGreaterThan(lagret);
});

test('AK12: en fil over 50 MB stoppes før noe sendes til Storage', async ({ page }) => {
  // Ikke info.outputPath: stien får med «ø» fra testnavnet, og da får ikke nettleseren åpnet fila i alle miljøer.
  const sky = await apneBildet(page), mappe = mkdtempSync(join(tmpdir(), 'jaktlogg-')), stor = join(mappe, 'stor.jpg');
  const f = openSync(stor, 'w'); ftruncateSync(f, 50 * 1048576 + 1); closeSync(f);
  await page.locator('#fMedia').setInputFiles(stor);
  await expect(page.locator('#fErr')).toContainText('50 MB'); // appen har lest fila
  const kall = await lagreBildet(page, sky);
  await expect(page.locator('#fSave')).toBeEnabled();
  await expect(page.locator('#fErr')).toContainText('50 MB');
  await page.waitForTimeout(500); // et kall til Storage skal ha hatt tid til å bli sendt
  expect(kall().filter(k => k.storage)).toEqual([]);
  expect([...sky.filer]).toEqual([GAMMEL]);
  rmSync(mappe, { recursive: true });
});
