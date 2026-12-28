import { test, expect, startCloud } from '../helpers/oppstart.js';
import { deflateRawSync } from 'node:zlib';
import { Encoder, Profile } from '@garmin/fitsdk';

// Akseptansetester for docs/specs/garmin-kobling.md.
// Handler-testene kjører i Node mot supabase/functions/klokke/handler.js med falsk fetch, falsk getUser og falske
// nøkler. App-testene kjører innlogget mot en liten falsk Supabase her i fila (samme oppbygging som i
// turer-fra-klokka). Ingen test når den ekte Garmin-tjenesten, intervals.icu eller Supabase. Alle data er oppdiktet.

const EIER = { id: '00000000-0000-4000-8000-00000000e1e1', email: 'din@epost.no' };
const KOMPIS = { id: '00000000-0000-4000-8000-00000000c0c0', email: 'kompis@epost.no' };

/* ---------- kunstig FIT-fil (samme oppbygging som i fit-filer) ---------- */
const N = 400, STEP = 3000;
const sc = d => Math.round(d * 2 ** 31 / 180);
const pt = i => ({ lat: 69.62 + i * 0.00004, lon: 18.98 + i * 0.00006 + Math.sin(i / 15) * 0.0002, ele: 120 + i * 0.6, hr: 110 + (i % 30) });
function makeFit(T0) {
  const e = new Encoder(), d = ms => new Date(ms), END = T0 + (N - 1) * STEP;
  e.onMesg(Profile.MesgNum.FILE_ID, { manufacturer: 'development', product: 1, timeCreated: d(T0), type: 'activity' });
  for (let i = 0; i < N; i++) {
    const p = pt(i);
    e.onMesg(Profile.MesgNum.RECORD, { timestamp: d(T0 + i * STEP), positionLat: sc(p.lat), positionLong: sc(p.lon), enhancedAltitude: p.ele, heartRate: p.hr });
  }
  let start = T0;
  for (const [end, lapTrigger] of [[T0 + 300_000, 'manual'], [T0 + 750_000, 'manual'], [T0 + 960_000, 'distance'], [END, 'sessionEnd']]) {
    const s = (end - start) / 1000;
    e.onMesg(Profile.MesgNum.LAP, { timestamp: d(end), startTime: d(start), totalElapsedTime: s, totalTimerTime: s, lapTrigger });
    start = end;
  }
  const tot = (END - T0) / 1000;
  e.onMesg(Profile.MesgNum.SESSION, { timestamp: d(END), startTime: d(T0), totalElapsedTime: tot, totalTimerTime: tot, sport: 'hiking' });
  e.onMesg(Profile.MesgNum.ACTIVITY, { timestamp: d(END), numSessions: 1, type: 'manual', totalTimerTime: tot });
  return Buffer.from(e.close());
}

const gpx = startedAt => `<?xml version="1.0"?><gpx version="1.1" creator="test" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>Tidligere tur</name><trkseg>${
  Array.from({ length: 40 }, (_, i) => { const p = pt(i * 10); return `<trkpt lat="${p.lat}" lon="${p.lon}"><ele>${p.ele}</ele><time>${new Date(Date.parse(startedAt) + i * 30_000).toISOString()}</time></trkpt>`; }).join('')}</trkseg></trk></gpx>`;
const tur = (startedAt, extra = {}) => ({ id: crypto.randomUUID(), owner: EIER.id, name: 'Tidligere tur', area: null, started_at: startedAt, distance_m: 4000, gain_m: 200, duration_s: 7200, participants: null, with_dog: false, dogs: null, bag: 0, notes: null, conditions: {}, weather: null, weather_summary: null, track_simple: null, effort: null, gpx: gpx(startedAt), source_id: null, ...extra });

/* ---------- falsk Supabase ---------- */
// klokke(url, metode) gir { status, json } eller { status, body }, eller HENG for et svar som aldri kommer.
const HENG = Symbol('heng');
function lagSky({ trips = [], obs = [], skip = [], klokke }) {
  const db = { trips: [...trips], observations: [...obs], import_skip: [...skip] };
  const kall = [], sky = { db, kall, klokke };
  const unik = { trips: r => r.source_id != null && [r.owner, r.source_id].join('|'), import_skip: r => [r.owner, r.source_id].join('|'), observations: r => r.id };
  async function rute(route, req) {
    const url = new URL(req.url()), metode = req.method(), h = req.headers();
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': h['access-control-request-headers'] || '*', 'access-control-allow-methods': 'GET,POST,PATCH,DELETE,OPTIONS', 'access-control-expose-headers': 'content-range' };
    if (metode === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    kall.push({ metode, sti: url.pathname, sok: url.searchParams, url: url.href });
    const json = (status, body) => route.fulfill({ status, headers: cors, contentType: 'application/json', body: body === undefined ? '' : JSON.stringify(body) });
    if (url.pathname === '/auth/v1/user') return json(200, EIER);
    if (url.pathname.startsWith('/auth/v1/')) return json(204);
    if (url.pathname.startsWith('/functions/v1/klokke')) {
      const s = await sky.klokke(url, metode);
      if (s === HENG) return new Promise(() => {});
      return route.fulfill({ status: s.status, headers: cors, contentType: s.json !== undefined ? 'application/json' : 'application/octet-stream', body: s.json !== undefined ? JSON.stringify(s.json) : s.body });
    }
    const m = url.pathname.match(/^\/rest\/v1\/(\w+)$/);
    if (!m || !db[m[1]]) return json(404, { code: 'PGRST205', message: `Ukjent tabell ${url.pathname}` });
    const tabell = db[m[1]], key = unik[m[1]];
    const filtre = [...url.searchParams].filter(([k]) => !['select', 'order', 'limit', 'offset', 'on_conflict', 'columns'].includes(k));
    const treff = r => filtre.every(([k, v]) => v.startsWith('eq.') && String(r[k]) === v.slice(3));
    const enkel = (h.accept || '').includes('vnd.pgrst.object'), prefer = h.prefer || '';
    const svar = (status, rader) => {
      if (!prefer.includes('return=representation') && metode !== 'GET') return json(status === 201 ? 201 : 204);
      if (enkel) return rader.length === 1 ? json(status, rader[0]) : json(406, { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' });
      return json(status, rader);
    };
    if (metode === 'GET') {
      const rader = tabell.filter(treff);
      if (m[1] === 'trips') rader.sort((a, b) => String(b.started_at).localeCompare(String(a.started_at)));
      return svar(200, rader);
    }
    if (metode === 'POST') {
      let body = JSON.parse(req.postData() || '[]'); body = Array.isArray(body) ? body : [body];
      const upsert = prefer.includes('resolution=merge-duplicates'), ut = [];
      for (const r0 of body) {
        const r = { owner: EIER.id, created_at: new Date().toISOString(), ...r0 };
        const k = key(r), i = k ? tabell.findIndex(x => key(x) === k) : -1;
        if (i >= 0 && !upsert) return json(409, { code: '23505', message: `duplicate key value violates unique constraint "${m[1]}_owner_source_id_key"`, details: 'Key (owner, source_id) already exists.', hint: null });
        if (i >= 0) tabell[i] = { ...tabell[i], ...r }; else tabell.push(r);
        ut.push(i >= 0 ? tabell[i] : r);
      }
      return svar(201, ut);
    }
    if (metode === 'PATCH') {
      const body = JSON.parse(req.postData() || '{}'), ut = [];
      tabell.forEach((r, i) => { if (treff(r)) { tabell[i] = { ...r, ...body }; ut.push(tabell[i]); } });
      return svar(200, ut);
    }
    if (metode === 'DELETE') {
      const ut = tabell.filter(treff);
      db[m[1]] = tabell.filter(r => !treff(r));
      return svar(200, ut);
    }
    return json(405, { message: 'Ikke støttet' });
  }
  sky.svar = { bruker: EIER, rute };
  return sky;
}
const klokkeKall = sky => sky.kall.filter(k => k.sti.startsWith('/functions/v1/klokke'));

/* ---------- zip slik Garmin kan levere fila ---------- */
// filer: [navn, innhold, 'deflate' | 'lagret']. strøm: størrelsene står bare i innholdslisten bakerst (bit 3).
function lagZip(filer, { strøm = false } = {}) {
  const deler = [], liste = []; let pos = 0;
  for (const [navn, innhold, metode = 'deflate'] of filer) {
    const n = Buffer.from(navn), data = metode === 'deflate' ? deflateRawSync(innhold) : Buffer.from(innhold);
    const felles = Buffer.alloc(26);
    felles.writeUInt16LE(20, 0); felles.writeUInt16LE(strøm ? 8 : 0, 2); felles.writeUInt16LE(metode === 'deflate' ? 8 : 0, 4);
    felles.writeUInt32LE(data.length, 14); felles.writeUInt32LE(innhold.length, 18); felles.writeUInt16LE(n.length, 22);
    const lokal = Buffer.alloc(30); lokal.writeUInt32LE(0x04034b50, 0); felles.copy(lokal, 4);
    if (strøm) { lokal.writeUInt32LE(0, 18); lokal.writeUInt32LE(0, 22); }
    const sentral = Buffer.alloc(46); sentral.writeUInt32LE(0x02014b50, 0); sentral.writeUInt16LE(20, 4); felles.copy(sentral, 6); sentral.writeUInt32LE(pos, 42);
    const hale = strøm ? Buffer.alloc(16) : Buffer.alloc(0);
    if (strøm) { hale.writeUInt32LE(0x08074b50, 0); hale.writeUInt32LE(data.length, 8); hale.writeUInt32LE(innhold.length, 12); }
    deler.push(lokal, n, data, hale); liste.push(sentral, n); pos += 30 + n.length + data.length + hale.length;
  }
  const cd = Buffer.concat(liste), slutt = Buffer.alloc(22);
  slutt.writeUInt32LE(0x06054b50, 0); slutt.writeUInt16LE(filer.length, 8); slutt.writeUInt16LE(filer.length, 10);
  slutt.writeUInt32LE(cd.length, 12); slutt.writeUInt32LE(pos, 16);
  return Buffer.concat([...deler, cd, slutt]);
}

/* ---------- handleren i Node ---------- */
const HANDLER = new URL('../../supabase/functions/klokke/handler.js', import.meta.url);
const GARMIN = 'personal.connectapi.garmin.com', NOKKEL = 'test-garmin-nokkel', TOKEN = 'test-garmin-token', INOKKEL = 'test-nokkel';
const HEMMELIG_SVAR = 'intern feiltekst fra Garmin';
const IENV = { INTERVALS_API_KEY: INOKKEL, INTERVALS_OWNER_EMAIL: EIER.email };
const ENV = { ...IENV, GARMIN_API_KEY: NOKKEL, GARMIN_OWNER_ID: EIER.id };
// samme-epost-token er en annen bruker-ID med eierens e-post, som er det AK4 skal skille.
const BRUKERE = { 'eier-token': EIER, 'samme-epost-token': { id: KOMPIS.id, email: EIER.email }, 'kompis-token': KOMPIS };
const getUser = async token => BRUKERE[token]
  ? { data: { user: BRUKERE[token] }, error: null }
  : { data: { user: null }, error: { message: 'invalid JWT', status: 401 } };

// Aktivitet slik Garmin gir den. lokal er norsk tid, og utc er samme tidspunkt.
const aktivitet = (activityId, typeKey, lokal, utc, distance = 8400) => ({
  activityId, activityName: 'Hemmelig sted', activityType: { typeKey }, startTimeLocal: lokal, startTimeGMT: utc,
  beginTimestamp: Date.parse(utc.replace(' ', 'T') + 'Z'), distance, startLatitude: 69.62, averageHR: 121,
});
const HFIT = makeFit(Date.parse('2026-10-31T07:08:29Z'));
// Falsk Garmin og falsk intervals.icu. Registrerer alle kall.
function lagFetch({ liste = [], fil = HFIT, tokenStatus = 200, listeStatus = 200, filStatus = 200 } = {}) {
  const kall = [];
  const fetch = async (input, init = {}) => {
    const url = new URL(typeof input === 'string' ? input : input.url ?? String(input));
    const headers = new Headers(init.headers ?? {}), method = (init.method ?? 'GET').toUpperCase();
    kall.push({ url, headers, method, redirect: init.redirect });
    const feil = status => new Response(`${HEMMELIG_SVAR} ${NOKKEL} ${TOKEN}`, { status });
    if (url.hostname === 'intervals.icu') {
      if (url.pathname.endsWith('/activities')) return Response.json([{ id: 'i800001', type: 'Hike', start_date: '2026-10-18T06:00:00Z', distance: 5200 }]);
      return new Response(HFIT);
    }
    if (url.hostname !== GARMIN) return feil(404);
    if (url.pathname === '/personalapitoken-service/personal-api/personal-api-key/token') {
      if (method !== 'POST' || headers.get('authorization') !== `ApiKey ${NOKKEL}`) return feil(401);
      return tokenStatus === 200 ? new Response(TOKEN) : feil(tokenStatus);
    }
    if (headers.get('authorization') !== `Bearer ${TOKEN}`) return feil(401);
    if (url.pathname === '/activitylist-service/activities/search/activities') {
      if (listeStatus !== 200) return feil(listeStatus);
      const fra = +(url.searchParams.get('start') ?? 0), antall = Math.min(+(url.searchParams.get('limit') ?? 20), 100);
      return Response.json(liste.slice(fra, fra + antall));
    }
    if (/^\/download-service\/files\/activity\/\d+$/.test(url.pathname)) return filStatus === 200 ? new Response(fil) : feil(filStatus);
    return feil(404);
  };
  return { fetch, kall };
}
const BASE = 'https://prosjekt.supabase.co/functions/v1/klokke';
async function kjør(sok, { token = 'eier-token', env = ENV, headers = {}, method = 'GET', body, ...svar } = {}) {
  const { handle } = await import(HANDLER.href), { fetch, kall } = lagFetch(svar);
  const auth = token ? { authorization: `Bearer ${token}` } : {};
  const res = await handle(new Request(BASE + sok, { method, headers: { origin: 'https://nordmo.github.io', ...auth, ...headers }, body }), fetch, getUser, env);
  return { res, kall };
}
const utenHemmeligheter = tekst => { for (const s of [NOKKEL, TOKEN, INOKKEL, HEMMELIG_SVAR]) expect(tekst).not.toContain(s); };

test.describe('handleren', () => {
  test('AK1: listen kommer fra Garmin med bare Hike, UTC-start og ingen andre felt', async () => {
    const liste = [
      aktivitet(20000000003, 'hiking', '2026-10-31 08:08:29', '2026-10-31 07:08:29', 10300),
      aktivitet(20000000002, 'running', '2026-10-30 17:00:00', '2026-10-30 16:00:00'),
      aktivitet(20000000001, 'hiking', '2026-10-18 08:00:00', '2026-10-18 06:00:00', 5200),
    ];
    expect(liste[0].beginTimestamp).toBe(1793430509000);
    const { res, kall } = await kjør('?oldest=2026-08-01', { liste });
    expect(res.status).toBe(200);
    const tekst = await res.text();
    utenHemmeligheter(tekst);
    const ut = JSON.parse(tekst);
    expect(ut).toHaveLength(2);
    for (const a of ut) expect(Object.keys(a).sort()).toEqual(['distance', 'id', 'start_date']);
    expect(ut.find(a => a.id === '20000000003')).toEqual({ id: '20000000003', start_date: '2026-10-31T07:08:29.000Z', distance: 10300 });
    const sommer = ut.find(a => a.id === '20000000001');
    expect(sommer.start_date).toMatch(/Z$/);
    expect(Date.parse(sommer.start_date)).toBe(Date.parse('2026-10-18T06:00:00Z'));
    // Nøkkelen byttes mot et token først, alt går til Garmin, og ingen kall følger en videresending.
    expect(kall[0].url.pathname).toBe('/personalapitoken-service/personal-api/personal-api-key/token');
    for (const k of kall) { expect(k.url.origin).toBe(`https://${GARMIN}`); expect(k.redirect).toBe('error'); }
    expect(kall.filter(k => (k.headers.get('authorization') || '').includes(NOKKEL))).toHaveLength(1);
  });

  test('AK2: alle Hike-turer i sesongen er med, og hentingen stopper når en side går forbi oldest', async () => {
    const dag = 86400000, tid = ms => new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
    const post = (id, type, utcMs) => aktivitet(id, type, tid(utcMs + 2 * 3600000), tid(utcMs));
    const sen = Date.parse('2026-10-20T08:00:00Z');
    const liste = [
      ...Array.from({ length: 118 }, (_, i) => post(5000 - i, i % 2 ? 'running' : 'hiking', sen - i * dag / 2)),
      // 1. august kl. 00:30 norsk tid er 31. juli i UTC og skal være med. 31. juli kl. 23:30 norsk tid skal ikke.
      post(4000, 'hiking', Date.parse('2026-07-31T22:30:00Z')),
      post(3999, 'hiking', Date.parse('2026-07-31T21:30:00Z')),
      ...Array.from({ length: 300 }, (_, i) => post(3000 - i, 'hiking', Date.parse('2026-07-30T08:00:00Z') - i * dag)),
    ];
    const { res, kall } = await kjør('?oldest=2026-08-01', { liste });
    expect(res.status).toBe(200);
    const ider = (await res.json()).map(a => a.id);
    const ventet = liste.slice(0, 119).filter(a => a.activityType.typeKey === 'hiking').map(a => String(a.activityId));
    expect([...ider].sort()).toEqual([...ventet].sort());
    // Side 2 (fra 100) går forbi 1. august, så ingenting fra 200 og utover skal hentes.
    const starter = kall.filter(k => k.url.pathname.includes('/activitylist-service/')).map(k => +k.url.searchParams.get('start'));
    expect(Math.max(...starter)).toBeLessThan(200);
  });

  test('AK3: fila gir FIT-bytes både fra zip og direkte', async () => {
    const tekstfil = ['lesmeg.txt', Buffer.from('ikke denne')];
    for (const [navn, fil] of [
      ['zip', lagZip([['20000000003_ACTIVITY.fit', HFIT]])],
      ['zip med flere filer', lagZip([tekstfil, ['20000000003_ACTIVITY.FIT', HFIT]])],
      ['zip uten komprimering', lagZip([['a.fit', HFIT, 'lagret']])],
      ['zip med størrelsene bakerst', lagZip([['a.fit', HFIT]], { strøm: true })],
      ['FIT direkte', HFIT],
    ]) {
      const { res, kall } = await kjør('?id=20000000003', { fil });
      expect(res.status, navn).toBe(200);
      expect(Buffer.from(await res.arrayBuffer()).equals(HFIT), navn).toBe(true);
      expect(kall.at(-1).url.pathname, navn).toBe('/download-service/files/activity/20000000003');
      for (const k of kall) { expect(k.url.origin).toBe(`https://${GARMIN}`); expect(k.redirect).toBe('error'); }
    }
  });
  test('AK3: ugyldig ID gir 400 uten kall, og zip uten FIT gir 502', async () => {
    for (const id of ['i900001', '12a', '1/../2', '-5']) {
      const { res, kall } = await kjør(`?id=${encodeURIComponent(id)}`);
      expect(res.status, id).toBe(400);
      expect(kall, id).toEqual([]);
    }
    const { res } = await kjør('?id=20000000003', { fil: lagZip([['lesmeg.txt', Buffer.from('tom')]]) });
    expect(res.status).toBe(502);
  });

  test('AK4: bare eierens bruker-ID fra innloggingen gir tilgang', async () => {
    for (const sok of ['?oldest=2026-08-01', '?id=20000000003']) {
      const forsøk = [
        [401, { token: null }],
        [401, { token: 'ugyldig' }],
        [401, { token: null, headers: { 'x-user-id': EIER.id } }],
        [403, { token: 'kompis-token' }],
        [403, { token: 'samme-epost-token' }],
        [403, { token: 'samme-epost-token', headers: { 'x-user-id': EIER.id, 'x-owner-id': EIER.id } }],
        [403, { token: 'samme-epost-token', method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: EIER.id, user: EIER }) }],
      ];
      for (const [status, valg] of forsøk) {
        for (const ekstra of ['', `&user_id=${EIER.id}&owner=${EIER.id}`]) {
          const { res, kall } = await kjør(sok + ekstra, valg);
          expect(res.status, JSON.stringify([sok + ekstra, valg])).toBe(status);
          expect(kall).toEqual([]);
        }
      }
      // Kontroll: eieren slipper inn med de samme innstillingene.
      expect((await kjør(sok)).res.status).toBe(200);
    }
  });

  test('AK5: avvist nøkkel gir kode garmin_nokkel, andre feil gir 502 uten kode', async () => {
    for (const sok of ['?oldest=2026-08-01', '?id=20000000003']) {
      for (const tokenStatus of [401, 403]) {
        const { res } = await kjør(sok, { tokenStatus });
        expect(res.status).toBe(502);
        const tekst = await res.text();
        expect(JSON.parse(tekst).kode).toBe('garmin_nokkel');
        utenHemmeligheter(tekst);
      }
      for (const feil of [{ tokenStatus: 500 }, { tokenStatus: 429 }, { listeStatus: 500, filStatus: 500 }, { listeStatus: 403, filStatus: 403 }]) {
        const { res } = await kjør(sok, feil);
        expect(res.status, JSON.stringify(feil)).toBe(502);
        const tekst = await res.text();
        expect(JSON.parse(tekst)).not.toHaveProperty('kode');
        utenHemmeligheter(tekst);
      }
    }
  });

  test('AK7: uten Garmin-secrets brukes intervals.icu (virker som før)', async () => {
    const { res, kall } = await kjør('?oldest=2026-08-01', { env: IENV });
    expect(res.status).toBe(200);
    expect((await res.json()).map(a => a.id)).toEqual(['i800001']);
    expect(kall.map(k => k.url.hostname)).toEqual(['intervals.icu']);
    const fil = await kjør('?id=i800001', { env: IENV });
    expect(Buffer.from(await fil.res.arrayBuffer()).equals(HFIT)).toBe(true);
    expect(fil.kall.map(k => k.url.hostname)).toEqual(['intervals.icu']);
  });
  test('AK7: bare én av Garmin-secretene gir 500 uten kall', async () => {
    for (const env of [{ ...IENV, GARMIN_API_KEY: NOKKEL }, { ...IENV, GARMIN_OWNER_ID: EIER.id }]) {
      const { res, kall } = await kjør('?oldest=2026-08-01', { env });
      expect(res.status).toBe(500);
      utenHemmeligheter(await res.text());
      expect(kall).toEqual([]);
    }
  });
});

test.describe('appen', () => {
  test.use({ timezoneId: 'UTC' });
  let errors;
  test.beforeEach(async ({ page }) => { errors = []; page.on('pageerror', e => errors.push(e.message)); });
  test.afterEach(() => expect(errors).toEqual([]));

  test('AK6: utløpt Garmin-nøkkel gir egen tekst, andre 502-svar gir linjen som i dag', async ({ page }) => {
    const NOKKELTEKST = 'Garmin-nøkkelen er utløpt eller slettet. Lag en ny og legg den inn i Supabase.';
    const FEIL = 'Fikk ikke kontakt med klokka', boks = page.locator('#klokke');
    const sky = lagSky({ trips: [tur('2026-09-20T07:00:00Z')], klokke: async () => ({ status: 502, json: { error: 'Garmin avviste nøkkelen', kode: 'garmin_nokkel' } }) });
    await startCloud(page, sky.svar);
    await expect(boks).toHaveText(NOKKELTEKST, { timeout: 15_000 });
    await expect(boks.getByRole('button')).toHaveCount(0);
    await expect(page.locator('#toast')).toBeHidden();
    await expect(page.locator('.trip')).toHaveCount(1);
    sky.klokke = async () => ({ status: 502, json: { error: 'feil' } });
    await page.reload();
    await expect(boks).toHaveText(FEIL, { timeout: 15_000 });
    await expect(page.locator('#toast')).toBeHidden();
  });

  test('AK8: tur lagt inn via intervals.icu vises ikke som ny fra Garmin (virker som før)', async ({ page }) => {
    const fraGarmin = (id, start_date) => ({ id, start_date, distance: 8400 });
    const sky = lagSky({
      trips: [tur('2026-10-18T06:00:00Z', { source_id: 'i900001' })],
      klokke: async () => ({ status: 200, json: [fraGarmin('20000000001', '2026-10-18T06:00:00.000Z'), fraGarmin('20000000002', '2026-10-25T08:12:00.000Z')] }),
    });
    await startCloud(page, sky.svar);
    await expect(page.locator('#klokke .klokke-rad[data-id="20000000002"]')).toHaveCount(1, { timeout: 15_000 });
    await expect(page.locator('#klokke .klokke-rad')).toHaveCount(1);
    expect(klokkeKall(sky).length).toBeGreaterThan(0);
  });
});
