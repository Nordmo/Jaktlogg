import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { test, expect, startCloud } from '../helpers/oppstart.js';
/* global window, document, innerWidth -- brukes inne i page.evaluate */

// Alt her kjører SQL-filene mot en ekte Postgres (PGlite), med Supabase sine roller, auth.uid() og tabellen bak fillageret
// satt opp som hos Supabase. Testene av appen sender kallene fra appen til den samme databasen (se sky()).
const uuid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const A = uuid(1), B = uuid(2), C = uuid(3), NAVN = { [A]: 'Anne', [B]: 'Bjørn', [C]: 'Cecilie' };
const TUR = uuid(11), TUR2 = uuid(12), TURB = uuid(13), OBS = uuid(21), OBSB = uuid(22), FIL = `${A}/${TUR}/bilde.jpg`, FIL2 = `${A}/${TUR2}/bilde.jpg`;
const les = f => readFileSync(f, 'utf8'), OPPSETT = les('supabase-oppsett.sql');

const SUPABASE = `
  create role anon nologin; create role authenticated nologin;
  create schema auth; create schema storage;
  create table auth.users (id uuid primary key, email text);
  create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
  create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt() ->> 'sub')::uuid $$;
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id), name text, unique (bucket_id, name));
  create function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
  alter table storage.objects enable row level security;
  grant usage on schema public, auth, storage to anon, authenticated;
  grant execute on all functions in schema auth, storage to anon, authenticated;
  grant select, insert, update, delete on storage.objects to anon, authenticated;
  alter default privileges in schema public grant execute on functions to anon, authenticated;`;

// Spor som fra klokka. Pulsen er 187 og 143, og fila har et serienummer, så det er lett å se om noe av det slipper ut.
const punkt = i => `<Trackpoint><Time>2026-09-20T08:0${i}:00.000Z</Time><Position><LatitudeDegrees>62.00${i}</LatitudeDegrees><LongitudeDegrees>9.5</LongitudeDegrees></Position><AltitudeMeters>90${i}</AltitudeMeters><HeartRateBpm><Value>187</Value></HeartRateBpm></Trackpoint>`;
const TCX = `<?xml version="1.0"?><TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2"><Activities><Activity Sport="Other"><Lap StartTime="2026-09-20T08:00:00.000Z"><TotalTimeSeconds>240</TotalTimeSeconds><AverageHeartRateBpm><Value>143</Value></AverageHeartRateBpm><Track>${[0, 1, 2, 3, 4].map(punkt).join('')}</Track></Lap><Creator><UnitId>SERIENUMMER</UnitId></Creator></Activity></Activities></TrainingCenterDatabase>`;
const GPX = `<gpx xmlns="http://www.topografix.com/GPX/1/1" xmlns:ns3="http://www.garmin.com/xmlschemas/TrackPointExtension/v1"><trk><name>SERIENUMMER</name><trkseg>${[0, 1, 2].map(i => `<trkpt lat="62.00${i}" lon="9.5"><ele>90${i}</ele><time>2026-09-21T08:0${i}:00Z</time><extensions><ns3:TrackPointExtension><ns3:hr>187</ns3:hr></ns3:TrackPointExtension></extensions></trkpt>`).join('')}</trkseg></trk></gpx>`;
const HEMMELIG = /187|143|heart|:hr|SERIENUMMER|@/i;

// Anne har to turer, Bjørn har én. Ingen er i hverandres nettverk.
async function nyDatabase() {
  const db = new PGlite();
  await db.exec(SUPABASE); await db.exec(OPPSETT);
  for (const [i, u] of [A, B, C].entries()) await db.query('insert into auth.users values ($1, $2)', [u, `${'abc'[i]}@test.invalid`]);
  const tur = (id, eier, navn, gpx, tid) => db.query(`insert into public.trips (id, owner, name, gpx, started_at, distance_m, duration_s, participants, notes, track_simple, weather_summary)
    values ($1, $2, $3, $4, $5, 10000, 7200, 'Anne og Per', 'Notat fra turen', '[[9.5,62,900],[9.5,62.004,904]]', '{"tmin":1,"tmax":5,"tavg":3,"ws":4,"wd":180,"wg":8,"pr":0}')`, [id, eier, navn, gpx, tid]);
  await tur(TUR, A, 'Annes tur', TCX, '2026-09-20T08:00:00Z'); await tur(TUR2, A, 'Annes andre tur', GPX, '2026-09-21T08:00:00Z'); await tur(TURB, B, 'Bjørns tur', GPX, '2026-09-22T08:00:00Z');
  for (const [id, t, eier, fil, antall] of [[OBS, TUR, A, FIL, 7], [uuid(23), TUR2, A, FIL2, 1], [OBSB, TURB, B, null, 2]])
    await db.query("insert into public.observations (id, trip_id, owner, species, count, shot, lat, lon, seen_at, media_path, media_type, d) values ($1, $2, $3, 'Lirype', $5, 1, 62.0021234, 9.5, '2026-09-20T08:02:00Z', $4, 'image', 200)", [id, t, eier, fil, antall]);
  for (const f of [FIL, FIL2]) await db.query("insert into storage.objects (bucket_id, name) values ('media', $1)", [f]);
  return db;
}
// Kjører ett kall slik appen gjør det gjennom Data API-et. Endringene blir stående. user null er utlogget.
async function som(db, user, sql, params = []) {
  try {
    return await db.transaction(async tx => {
      await tx.query("select set_config('request.jwt.claims', $1, true)", [user ? JSON.stringify({ sub: user, role: 'authenticated' }) : '{}']);
      await tx.exec(`set local role ${user ? 'authenticated' : 'anon'}`);
      const r = await tx.query(sql, params); return { rader: r.rows, antall: r.affectedRows ?? 0 };
    });
  } catch (e) { return { feil: e.message, kode: e.code, rader: [], antall: 0 }; }
}
const verdi = async (db, user, sql, params) => { const r = await som(db, user, sql, params); if (r.feil) throw new Error(r.feil); return r.rader.length ? Object.values(r.rader[0])[0] : null; };
const navngi = async (db, ...u) => { for (const x of u) await verdi(db, x, 'select public.sett_navn($1)', [NAVN[x]]); };
const lagKode = (db, u, tur = null) => verdi(db, u, 'select public.lag_kode($1)', [tur]);
const bruk = (db, u, kode) => verdi(db, u, 'select public.bruk_kode($1)', [kode]);
const oversikt = (db, u) => verdi(db, u, 'select public.familie_og_venner()');
const del = (db, u, tur, ja = true) => som(db, u, 'update public.trips set delt = $2 where id = $1', [tur, ja]);
const turer = async (db, u) => (await som(db, u, 'select name from public.delte_turer() order by name')).rader.map(r => r.name);
async function venner(db, x, y) { await navngi(db, x, y); expect(await bruk(db, y, await lagKode(db, x))).toMatchObject({ navn: NAVN[x] }); }
// Alt en mottaker kan få ut om en tur og filene i den, også med kjent ID.
async function ser(db, u, tur, fil) {
  return { liste: (await som(db, u, 'select * from public.delte_turer() where id = $1', [tur])).rader.length, tur: !!(await verdi(db, u, 'select public.delt_tur($1)', [tur])),
    obs: (await som(db, u, 'select * from public.delte_observasjoner($1)', [tur])).rader.length, fil: (await som(db, u, 'select * from storage.objects where name = $1', [fil])).rader.length };
}
const ALT = { liste: 1, tur: true, obs: 1, fil: 1 }, INGENTING = { liste: 0, tur: false, obs: 0, fil: 0 };

/* ---------- databasen ---------- */
test('AK1: en ny tur er privat til eieren velger å dele den, og bare eieren kan velge', async () => {
  const db = await nyDatabase(); await venner(db, A, B);
  expect((await db.query('select delt from public.trips')).rows.every(r => r.delt === false)).toBe(true);
  expect(await ser(db, B, TUR, FIL)).toEqual(INGENTING);
  expect((await del(db, B, TUR)).antall).toBe(0);
  expect((await del(db, A, TUR)).antall).toBe(1);
  expect(await ser(db, B, TUR, FIL)).toEqual(ALT);
  expect(await ser(db, B, TUR2, FIL2)).toEqual(INGENTING);
});

test('AK2: nettverket er bare de som har brukt en vennekode, og begge står i hverandres liste', async () => {
  const db = await nyDatabase(); await navngi(db, A, B, C); await del(db, A, TUR);
  for (const u of [B, C]) { expect((await oversikt(db, u)).personer).toEqual([]); expect(await ser(db, u, TUR, FIL)).toEqual(INGENTING); }
  const kode = await lagKode(db, A);
  expect((await oversikt(db, A)).personer).toEqual([]);
  await bruk(db, B, kode);
  expect((await oversikt(db, A)).personer).toEqual([{ id: B, navn: 'Bjørn' }]);
  expect((await oversikt(db, B)).personer).toEqual([{ id: A, navn: 'Anne' }]);
  expect(await ser(db, C, TUR, FIL)).toEqual(INGENTING);
});

test('AK3: hele nettverket ser delte turer, også de som ble delt før personen ble med, men ikke venners venner', async () => {
  const db = await nyDatabase(); await del(db, A, TUR); await del(db, B, TURB);
  await venner(db, A, B); await venner(db, B, C);
  expect(await turer(db, B)).toEqual(['Annes tur']);
  expect(await turer(db, A)).toEqual(['Bjørns tur']);
  expect(await turer(db, C)).toEqual(['Bjørns tur']);
});

test('AK4: turene i dag blir delt, tilgangslista blir nettverk, og det skjer bare én gang', async () => {
  const db = await nyDatabase();
  await db.exec(`create table public.lag (email text primary key); create function public.er_i_laget() returns boolean language sql as 'select true'; insert into public.lag values ('A@test.invalid'), ('b@test.invalid'), ('uten-konto@test.invalid');`);
  await db.exec(les('supabase-oppdatering-5.sql'));
  // Mellom de to filene har ingen tilgang til andres turer, og lista som huskes, kan ikke leses.
  expect(await ser(db, B, TUR, FIL)).toEqual(INGENTING);
  expect((await som(db, B, 'select * from angre_5.lag')).feil).toMatch(/permission denied/);
  await db.exec(les('supabase-oppdatering-6.sql'));
  expect((await db.query('select delt from public.trips')).rows.every(r => r.delt)).toBe(true);
  expect(await turer(db, A)).toEqual(['Bjørns tur']);
  expect(await turer(db, B)).toEqual(['Annes andre tur', 'Annes tur']);
  expect(JSON.stringify(await verdi(db, B, 'select public.delt_tur($1)', [TUR]))).not.toMatch(HEMMELIG);
  expect(await turer(db, C)).toEqual([]);
  expect((await oversikt(db, C)).personer).toEqual([]);
  await del(db, A, TUR, false);
  for (const n of [5, 6]) await db.exec(les(`supabase-oppdatering-${n}.sql`));
  expect(await turer(db, B)).toEqual(['Annes andre tur']);
});

test('AK5: en delingskode gir én person én tur, også en privat tur, og ikke nettverket', async () => {
  const db = await nyDatabase(); await navngi(db, A, B, C); await del(db, A, TUR2);
  const kode = await lagKode(db, A, TUR);
  expect(await bruk(db, B, kode)).toMatchObject({ tur: TUR, navn: 'Anne' });
  expect(await turer(db, B)).toEqual(['Annes tur']);
  expect(await ser(db, B, TUR, FIL)).toEqual(ALT);
  expect(await ser(db, B, TUR2, FIL2)).toEqual(INGENTING);
  for (const u of [A, B]) expect((await oversikt(db, u)).personer).toEqual([]);
  expect(await bruk(db, C, kode)).toEqual({ feil: 'ugyldig' });
  expect((await som(db, B, 'select public.lag_kode($1)', [TUR])).feil).toBeTruthy();
});

test('AK5: koden varer i 7 dager, og eieren kan slette den', async () => {
  const db = await nyDatabase(); await navngi(db, A, B);
  const kode = await lagKode(db, A, TUR), [k] = (await oversikt(db, A)).koder;
  const dager = (Date.parse(k.utloper) - Date.now()) / 86400000;
  expect(dager).toBeGreaterThan(6.99); expect(dager).toBeLessThan(7.01);
  await som(db, B, 'select public.slett_kode($1)', [k.id]);
  expect((await oversikt(db, A)).koder).toHaveLength(1);
  await som(db, A, 'select public.slett_kode($1)', [k.id]);
  expect(await bruk(db, B, kode)).toEqual({ feil: 'ugyldig' });
  const gammel = await lagKode(db, A, TUR); await db.exec("update public.koder set utloper = now() - interval '1 second'");
  expect(await bruk(db, B, gammel)).toEqual({ feil: 'ugyldig' });
  expect(await ser(db, B, TUR, FIL)).toEqual(INGENTING);
});

test('AK6: kodene er tilfeldige, minst 50 bit og ikke lagret i klartekst', async () => {
  const db = await nyDatabase(); await navngi(db, A);
  const koder = []; for (let i = 0; i < 200; i++) koder.push((await lagKode(db, A, i % 2 ? TUR : null)).replace(/-/g, ''));
  expect(new Set(koder).size).toBe(200);
  // Hver plass i koden skal variere over minst 24 tegn, ellers er den mindre tilfeldig enn den ser ut som.
  const bit = [...koder[0]].map((_, i) => Math.log2(new Set(koder.map(k => k[i])).size));
  expect(Math.min(...bit)).toBeGreaterThan(Math.log2(24)); expect(bit.reduce((a, b) => a + b)).toBeGreaterThan(50);
  const lagret = JSON.stringify((await db.query("select id, encode(hash, 'escape') as tekst, encode(hash, 'hex') as hex, eier, trip_id from public.koder")).rows);
  for (const k of koder) expect(lagret).not.toContain(k);
});

test('AK6: etter 10 feil på en time må brukeren vente, også med en riktig kode', async () => {
  const db = await nyDatabase(); await navngi(db, A, B, C);
  const kode = await lagKode(db, A, TUR);
  for (let i = 0; i < 10; i++) expect(await bruk(db, B, `FEIL-FEIL-FE${i}`)).toEqual({ feil: 'ugyldig' });
  expect(await bruk(db, B, kode)).toEqual({ feil: 'vent' });
  expect((await som(db, B, 'delete from public.kode_feil')).feil).toMatch(/permission denied/);
  await db.exec("update public.kode_feil set tid = now() - interval '61 minutes'");
  expect(await bruk(db, B, ` ${kode.toLowerCase().replace(/-/g, ' ')}`)).toMatchObject({ tur: TUR });
});

test('AK7: mottakeren får rute, tid, vær, deltakere, notater og nøyaktig sted, men aldri puls eller den opprinnelige fila', async () => {
  const db = await nyDatabase(); await venner(db, A, B);
  for (const t of [TUR, TUR2]) {
    await del(db, A, t); const d = await verdi(db, B, 'select public.delt_tur($1)', [t]);
    expect(d).toMatchObject({ eier_navn: 'Anne', participants: 'Anne og Per', notes: 'Notat fra turen', weather_summary: { tmax: 5 } });
    expect(d.gpx.match(/<trkpt lat="62\.00\d" lon="9\.5"><ele>90\d<\/ele><time>2026-09-2\dT08:0\d:00(\.000)?Z<\/time><\/trkpt>/g)).toHaveLength(t === TUR ? 5 : 3);
  }
  const obs = (await som(db, B, 'select * from public.delte_observasjoner()')).rader;
  expect(obs.find(o => o.id === OBS)).toMatchObject({ lat: 62.0021234, species: 'Lirype', media_path: FIL });
  let alt = JSON.stringify(obs); for (const f of ['delte_turer()', `delt_tur('${TUR}')`, `delt_tur('${TUR2}')`, 'familie_og_venner()']) alt += JSON.stringify((await som(db, B, `select * from public.${f}`)).rader);
  expect(alt).toContain('Annes andre tur'); expect(alt).not.toMatch(HEMMELIG);
  for (const t of ['trips', 'observations']) expect((await som(db, B, `select * from public.${t} where owner = $1`, [A])).rader).toEqual([]);
});

test('AK7: en fil i en annens mappe kan ikke deles ved å peke på den fra egen tur', async () => {
  const db = await nyDatabase(); await venner(db, B, C); await del(db, B, TURB);
  await som(db, B, 'update public.observations set media_path = $2 where id = $1', [OBSB, FIL]);
  expect((await som(db, C, 'select * from storage.objects where name = $1', [FIL])).rader).toEqual([]);
});

test('AK8: mottakeren kan ikke endre, slette, legge til eller dele videre, og utloggede får ingenting', async () => {
  const db = await nyDatabase(); await venner(db, A, B); await del(db, A, TUR);
  for (const sql of [`update public.trips set name = 'x' where id = '${TUR}'`, `delete from public.trips where id = '${TUR}'`, `update public.observations set note = 'x' where id = '${OBS}'`,
    `delete from public.observations where id = '${OBS}'`, `delete from storage.objects where name = '${FIL}'`, `update storage.objects set name = '${B}/x.jpg' where name = '${FIL}'`]) expect((await som(db, B, sql)).antall, sql).toBe(0);
  expect((await som(db, B, `insert into public.observations (trip_id, lat, lon) values ('${TUR}', 1, 1)`)).feil).toMatch(/row-level security/);
  expect((await som(db, B, `select public.lag_kode('${TUR}')`)).feil).toBeTruthy();
  const tabeller = ['profiler', 'nettverk', 'tur_tilgang', 'skjulte_turer', 'koder', 'kode_feil'];
  for (const u of [B, null]) for (const t of tabeller) {
    expect((await som(db, u, `select * from public.${t}`)).feil, t).toMatch(/permission denied/);
    expect((await som(db, u, `insert into public.${t} default values`)).feil, t).toMatch(/permission denied/);
  }
  const fn = (await db.query("select p.oid::regprocedure::text as f, p.proname, has_function_privilege('anon', p.oid, 'execute') as ute, has_function_privilege('authenticated', p.oid, 'execute') as inne, p.prosecdef, p.proconfig from pg_proc p where p.pronamespace = 'public'::regnamespace")).rows;
  expect(fn.filter(f => f.ute).map(f => f.proname)).toEqual(['ping']);
  expect(fn.filter(f => f.prosecdef && !f.proconfig?.includes('search_path=""')).map(f => f.f)).toEqual([]);
  expect(fn.filter(f => ['turer_delt_med_meg', 'spor_uten_puls'].includes(f.proname)).map(f => f.inne)).toEqual([false, false]);
});

const STOPP = [
  ['turen settes til «Bare meg»', db => del(db, A, TUR, false)],
  ['turen slettes', db => som(db, A, 'delete from public.trips where id = $1', [TUR])],
  ['eieren fjerner personen', db => som(db, A, 'select public.fjern_person($1)', [B])],
  ['personen fjerner eieren', db => som(db, B, 'select public.fjern_person($1)', [A])],
];
for (const [navn, stopp] of STOPP) test(`AK9: tilgangen er borte når ${navn}`, async () => {
  const db = await nyDatabase(); await venner(db, A, B); await del(db, A, TUR); await del(db, B, TURB);
  expect(await ser(db, B, TUR, FIL)).toEqual(ALT);
  expect((await stopp(db)).feil).toBeUndefined();
  expect(await ser(db, B, TUR, FIL)).toEqual(INGENTING);
  if (navn.includes('fjerner')) { expect(await turer(db, A)).toEqual([]); for (const u of [A, B]) expect((await oversikt(db, u)).personer).toEqual([]); }
});

test('AK9: tilgangen gitt med kode kan stoppes for én person, og forsvinner når personen fjernes', async () => {
  const db = await nyDatabase(); await navngi(db, A, B, C);
  const gi = async u => { await bruk(db, u, await lagKode(db, A, TUR)); expect(await ser(db, u, TUR, FIL)).toEqual(ALT); };
  await gi(B); await gi(C);
  expect((await oversikt(db, A)).tilganger.map(t => t.navn)).toEqual(['Bjørn', 'Cecilie']);
  await som(db, B, 'select public.stopp_tilgang($1, $2)', [TUR, C]);
  expect(await ser(db, C, TUR, FIL)).toEqual(ALT);
  await som(db, A, 'select public.stopp_tilgang($1, $2)', [TUR, B]);
  expect(await ser(db, B, TUR, FIL)).toEqual(INGENTING); expect(await ser(db, C, TUR, FIL)).toEqual(ALT);
  await venner(db, A, C); await som(db, A, 'select public.fjern_person($1)', [C]);
  expect(await ser(db, C, TUR, FIL)).toEqual(INGENTING);
});

test('AK11: mottakeren kan fjerne en tur fra sin logg uten at noe skjer hos eieren eller de andre', async () => {
  const db = await nyDatabase(); await venner(db, A, B); await venner(db, A, C); await del(db, A, TUR);
  const foer = (await db.query('select * from public.trips order by id')).rows;
  await som(db, B, 'select public.skjul_tur($1)', [TUR]);
  expect(await ser(db, B, TUR, FIL)).toEqual(INGENTING); expect(await ser(db, C, TUR, FIL)).toEqual(ALT);
  expect((await db.query('select * from public.trips order by id')).rows).toEqual(foer);
});

test('AK12: koder krever navn, og navnet vises bare til nettverket og de man deler med', async () => {
  const db = await nyDatabase();
  expect((await som(db, A, 'select public.lag_kode()')).feil).toBeTruthy();
  await navngi(db, A); const kode = await lagKode(db, A);
  expect(await bruk(db, B, kode)).toEqual({ feil: 'navn' });
  for (const ugyldig of ['', '   ', 'x'.repeat(41)]) expect((await som(db, B, 'select public.sett_navn($1)', [ugyldig])).feil).toBeTruthy();
  await navngi(db, B, C); await bruk(db, B, kode); await del(db, A, TUR);
  const alt = async u => JSON.stringify([await oversikt(db, u), (await som(db, u, 'select * from public.delte_turer()')).rader]);
  expect(await alt(B)).toContain('Anne'); expect(await alt(C)).not.toMatch(/Anne|Bjørn/);
  for (const u of [A, B, C]) expect(await alt(u)).not.toContain('@');
});

/* ---------- appen ---------- */
// Svarer på kallene fra appen med den ekte databasen, som Data API-et og fillageret gjør hos Supabase.
function sky(db, u) {
  const kall = [];
  return { kall, bruker: { id: u, email: 'din@epost.no' }, rute: async route => {
    const r = route.request(), url = new URL(r.url()), headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': r.headers()['access-control-request-headers'] || '*', 'access-control-allow-methods': '*' };
    const json = (status, body) => route.fulfill({ status, headers, contentType: 'application/json', body: body === undefined ? '' : JSON.stringify(body) });
    if (r.method() === 'OPTIONS') return json(200, {});
    kall.push(`${r.method()} ${url.pathname}${url.search}`);
    const feil = s => json(s.kode === '42501' ? 403 : 400, { code: s.kode, message: s.feil, details: null, hint: null });
    const fil = url.pathname.match(/\/storage\/v1\/object\/(?:authenticated\/)?media\/(.+)$/);
    if (fil) return (await som(db, u, 'select 1 from storage.objects where name = $1', [decodeURIComponent(fil[1])])).rader.length ? route.fulfill({ status: 200, headers, contentType: 'image/gif', body: Buffer.from('R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==', 'base64') }) : json(404, { message: 'Object not found' });
    const fn = url.pathname.match(/\/rest\/v1\/rpc\/(\w+)$/), tabell = url.pathname.match(/\/rest\/v1\/(trips|observations|import_skip)$/);
    if (fn) {
      const arg = r.postDataJSON() || {}, navn = Object.keys(arg), s = await som(db, u, `select * from public.${fn[1]}(${navn.map((n, i) => `${n} => $${i + 1}`).join(', ')})`, Object.values(arg));
      if (s.feil) return feil(s);
      const sett = (await db.query('select proretset from pg_proc where proname = $1', [fn[1]])).rows[0].proretset;
      return json(200, sett ? s.rader : s.rader[0]?.[fn[1]] ?? null);
    }
    if (!tabell) return json(200, []);
    const hvor = [...url.searchParams].filter(([, v]) => v.startsWith('eq.')), T = `public.${tabell[1]}`, param = hvor.map(([, v]) => v.slice(3)), der = n => hvor.length ? ` where ${hvor.map(([k], i) => `${k} = $${i + 1 + n}`).join(' and ')}` : '';
    const pakk = v => v && typeof v === 'object' ? JSON.stringify(v) : v;
    let s;
    if (r.method() === 'GET') s = await som(db, u, `select * from ${T}${der(0)}`, param);
    else if (r.method() === 'DELETE') s = await som(db, u, `delete from ${T}${der(0)} returning *`, param);
    else if (r.method() === 'PATCH') { const b = r.postDataJSON(), k = Object.keys(b); s = await som(db, u, `update ${T} set ${k.map((x, i) => `${x} = $${i + 1}`).join(', ')}${der(k.length)} returning *`, [...Object.values(b).map(pakk), ...param]); }
    else { s = { rader: [] }; for (const b of [r.postDataJSON()].flat()) { const k = Object.keys(b), en = await som(db, u, `insert into ${T} (${k.join(', ')}) values (${k.map((_, i) => `$${i + 1}`).join(', ')}) on conflict (id) do update set id = excluded.id returning *`, Object.values(b).map(pakk)); if (en.feil) { s = en; break; } s.rader.push(...en.rader); } }
    if (s.feil) return feil(s);
    if (!(r.headers().accept || '').includes('vnd.pgrst.object')) return json(200, s.rader);
    return s.rader.length === 1 ? json(200, s.rader[0]) : json(406, { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned', details: null, hint: null });
  } };
}
const kort = (page, navn) => page.locator('.trip').filter({ has: page.locator('b', { hasText: new RegExp(`^${navn}$`) }) });
const apneSeksjon = async page => { await page.locator('#acctBtn').click(); await page.locator('#menu').getByText('Familie og venner').click(); await expect(page.getByRole('dialog', { name: 'Familie og venner' })).toBeVisible(); };
const deltI = async (db, navn) => (await db.query('select delt from public.trips where name = $1', [navn])).rows[0]?.delt;

test('AK1: en ny tur fra fil starter som «Bare meg», og valget lagres', async ({ page }) => {
  const db = await nyDatabase(); await startCloud(page, sky(db, C));
  for (const [navn, valg] of [['Privat', null], ['Delt', 'Familie og venner']]) {
    await page.locator('#gpxInput').setInputFiles({ name: 'tur.gpx', mimeType: 'application/gpx+xml', buffer: Buffer.from(GPX) });
    const felt = page.getByRole('dialog', { name: 'Ny tur' }).getByLabel('Hvem kan se turen');
    await expect(felt.locator('option:checked')).toHaveText('Bare meg');
    await page.waitForTimeout(100); await page.locator('#tName').fill(navn); if (valg) await felt.selectOption(valg);
    await page.locator('#tSave').click();
    await expect.poll(() => deltI(db, navn)).toBe(!!valg);
    await expect(page.locator('#pane-tur')).toContainText(valg || 'Bare du har tilgang');
  }
});

test('AK1: turer fra klokka og fra en sikkerhetskopi starter som «Bare meg»', async ({ page }) => {
  const db = await nyDatabase(); await startCloud(page, sky(db, C));
  // Turer fra klokka går gjennom samme dialog som fra fil, med kilden i tillegg.
  await page.evaluate(gpx => window.beginNewTrip(new File([gpx], 'klokke.gpx'), 'klokke-9'), GPX);
  await expect(page.getByRole('dialog', { name: 'Ny tur' }).getByLabel('Hvem kan se turen').locator('option:checked')).toHaveText('Bare meg');
  await page.keyboard.press('Escape');
  const kopi = { app: 'hoydespor', format: 1, trips: [{ id: uuid(31), name: 'Fra kopi', gpx: GPX, delt: true }], observations: [] };
  await page.locator('#restoreInput').setInputFiles({ name: 'kopi.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(kopi)) });
  await expect.poll(() => deltI(db, 'Fra kopi')).toBe(false);
});

test('AK1, AK7, AK13: eieren endrer valget senere, får vite hva som deles, og ser hvem som har tilgang', async ({ page }) => {
  const db = await nyDatabase(); await venner(db, A, B); await startCloud(page, sky(db, A));
  await kort(page, 'Annes tur').click();
  await expect(page.locator('#pane-tur')).toContainText('Bare du har tilgang');
  await page.getByRole('tab', { name: 'Om turen' }).click();
  await page.getByRole('button', { name: 'Del turen' }).click();
  const d = page.getByRole('dialog', { name: 'Del turen' });
  for (const ord of ['ruten', 'tidspunkt', 'været', 'deltakere', 'notater', 'nøyaktig', 'bilder', 'videoer', 'Pulsen', 'fila fra klokka']) await expect(d).toContainText(ord);
  await d.getByLabel('Hvem kan se turen').selectOption('Familie og venner');
  await expect.poll(() => deltI(db, 'Annes tur')).toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.locator('#pane-tur')).not.toContainText('Bare du har tilgang');
  await expect(page.locator('#pane-tur')).toContainText('Bjørn');
  await page.getByRole('button', { name: 'Del turen' }).click();
  await d.getByLabel('Hvem kan se turen').selectOption('Bare meg');
  await expect.poll(() => deltI(db, 'Annes tur')).toBe(false);
  await page.keyboard.press('Escape');
  await expect(page.locator('#pane-tur')).toContainText('Bare du har tilgang');
});

test('AK5, AK9, AK13: eieren lager en kode i appen, ser hvem som brukte den, og stopper tilgangen', async ({ page }) => {
  const db = await nyDatabase(); await navngi(db, A, B); await startCloud(page, sky(db, A));
  const apne = async () => { await kort(page, 'Annes tur').click(); await page.getByRole('tab', { name: 'Om turen' }).click(); await page.getByRole('button', { name: 'Del turen' }).click(); };
  await apne(); const d = page.getByRole('dialog', { name: 'Del turen' });
  await d.getByRole('button', { name: 'Lag delingskode' }).click();
  const kode = (await d.locator('[data-kode]').textContent()).trim();
  expect(await bruk(db, B, kode)).toMatchObject({ tur: TUR });
  await page.reload(); await expect(page.locator('#pane-log .trips')).toBeAttached();
  await expect(page.locator('#pane-tur')).toContainText('Bjørn', { timeout: 30_000 });
  await expect(page.locator('#pane-tur')).not.toContainText('Bare du har tilgang');
  await page.getByRole('tab', { name: 'Om turen' }).click(); await page.getByRole('button', { name: 'Del turen' }).click();
  await d.locator('li', { hasText: 'Bjørn' }).getByRole('button', { name: 'Stopp' }).click();
  await expect.poll(() => turer(db, B)).toEqual([]);
});

test('AK7, AK8, AK10, AK11: en delt tur vises med eierens navn, uten puls og uten knapper for å endre, laste ned eller lage video', async ({ page }) => {
  const db = await nyDatabase(); await venner(db, A, B); await del(db, A, TUR);
  const s = sky(db, B); await startCloud(page, s);
  await expect(kort(page, 'Annes tur')).toContainText('Anne');
  await kort(page, 'Annes tur').click();
  await expect(page.locator('#turTopp')).toContainText('Annes tur');
  await expect(page.locator('#pane-tur')).toContainText('Notat fra turen');
  await expect(page.locator('#pane-tur')).toContainText('Anne');
  await page.waitForFunction(() => window.eval('state.T&&state.pois.length===1'));
  expect(await page.evaluate(() => window.eval('state.T.pts.every(p=>p.hr==null)'))).toBe(true);
  for (const id of ['#addPoiBtn', '#addPoi2', '#addOtherBtn', '#exportBtn', '#editTripBtn', '#wxBtn']) await expect(page.locator(id)).toBeHidden();
  await expect(page.getByRole('button', { name: 'Del turen' })).toHaveCount(0);
  if (await page.locator('#merBtn').isVisible()) { await page.locator('#merBtn').click(); await expect(page.locator('#exportBtn')).toBeHidden(); await page.keyboard.press('Escape'); }
  await page.locator('body').press('n'); await expect(page.locator('#treffSkjema')).toBeHidden();
  // Bildet hentes utenom mellomlageret, ellers kan det hentes etter at delingen er stoppet.
  await page.evaluate(() => window.eval('ensureMedia(state.pois[0])'));
  await expect.poll(() => s.kall.filter(k => k.includes('/storage/')).length).toBeGreaterThan(0);
  for (const k of s.kall.filter(k => k.includes('/storage/'))) expect(k).toMatch(/cacheNonce=./);
  expect(s.kall.filter(k => /^(PATCH|POST|DELETE) .*\/(trips|observations)/.test(k))).toEqual([]);
});

test('AK11: andres turer teller ikke i tallene, analysen, CSV-fila eller sikkerhetskopien, og kan fjernes fra loggen', async ({ page }) => {
  const db = await nyDatabase(); await venner(db, A, B); await del(db, A, TUR); await startCloud(page, sky(db, B));
  await expect(page.locator('.trip')).toHaveCount(2);
  await expect(page.locator('#pane-log .sum')).toContainText(/Ryper sett\s*2\s*Felt\s*1\s*Distanse\s*10 km/);
  await expect(page.locator('#tripCount')).toContainText(/^1 tur\b/);
  expect(await page.evaluate(() => window.eval('anaData().trips.map(t=>t.name).concat(anaData().obs.map(o=>o.count))'))).toEqual(['Bjørns tur', 2]);
  const innhold = async lag => { const [fil] = await Promise.all([page.waitForEvent('download'), lag()]); return readFileSync(await fil.path(), 'utf8'); };
  const csv = await innhold(() => page.evaluate(() => window.exportCSV())); expect(csv).toContain('Bjørns tur'); expect(csv).not.toContain('Annes');
  const kopi = await innhold(() => page.evaluate(() => window.exportBackup())); expect(JSON.parse(kopi).trips.map(t => t.name)).toEqual(['Bjørns tur']); expect(JSON.parse(kopi).observations).toHaveLength(1);
  await apneSeksjon(page);
  await page.locator('#fvModal li', { hasText: 'Annes tur' }).getByRole('button', { name: 'Fjern' }).click();
  await page.keyboard.press('Escape');
  await expect(page.locator('.trip')).toHaveCount(1);
});

for (const [navn, viewport] of [['telefon', { width: 390, height: 844 }], ['stor skjerm', { width: 1280, height: 800 }]]) {
  test(`AK2, AK3, AK10, AK12: «Familie og venner» tar navn og kode, og viser personer og turer (${navn})`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const db = await nyDatabase(); await navngi(db, A); await del(db, A, TUR); const kode = await lagKode(db, A);
    await startCloud(page, sky(db, B)); await apneSeksjon(page);
    const d = page.getByRole('dialog', { name: 'Familie og venner' });
    await expect(d).toContainText('se alle turene');
    // Uten navn kan man verken lage eller bruke en kode.
    await expect(d.getByRole('button', { name: 'Bruk koden' })).toBeDisabled(); await expect(d.getByRole('button', { name: 'Lag vennekode' })).toBeDisabled();
    await d.getByLabel('Navnet andre ser').fill('Bjørn'); await d.getByRole('button', { name: 'Lagre navnet' }).click();
    await d.getByLabel('Kode').fill('FEIL-FEIL-FEIL'); await d.getByRole('button', { name: 'Bruk koden' }).click();
    await expect(d).toContainText('Koden virker ikke. Be om en ny.');
    await d.getByLabel('Kode').fill(kode); await d.getByRole('button', { name: 'Bruk koden' }).click();
    await expect(d.locator('li', { hasText: 'Annes tur' })).toBeVisible();
    await expect(d.getByRole('listitem').filter({ hasText: /^\s*Anne\s*Fjern/ })).toBeVisible();
    expect((await oversikt(db, A)).personer).toEqual([{ id: B, navn: 'Bjørn' }]);
    await d.getByRole('button', { name: 'Lag vennekode' }).click();
    await expect(d.locator('[data-kode]')).toHaveText(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector('#fvModal .dialog').scrollWidth <= document.querySelector('#fvModal .dialog').clientWidth)).toBe(true);
    await page.keyboard.press('Escape');
    await expect(kort(page, 'Annes tur')).toContainText('Anne');
  });
}
