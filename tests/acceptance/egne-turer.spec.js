import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { test, expect, startCloud, startLocal } from '../helpers/oppstart.js';

// Databasetestene kjører SQL-filene mot en ekte Postgres (PGlite). Supabase sine roller, auth.uid() og tabellen bak fillageret
// er satt opp likt som hos Supabase, så det er tilgangsreglene i våre egne filer som prøves.
const uuid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const A = uuid(1), B = uuid(2), TUR = { [A]: uuid(11), [B]: uuid(12) }, OBS = { [A]: uuid(21), [B]: uuid(22) };
const FIL = { [A]: `${A}/${TUR[A]}/bilde.jpg`, [B]: `${B}/${TUR[B]}/bilde.jpg` };
const OPPSETT = readFileSync('supabase-oppsett.sql', 'utf8');
const oppdatering = () => readFileSync('supabase-oppdatering-5.sql', 'utf8');
const TABELLER = ['public.trips', 'public.observations', 'public.import_skip', 'storage.objects'];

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
  grant select, insert, update, delete on storage.objects to anon, authenticated;`;

// Tilgangen slik den var før oppdateringen: alle i tabellen lag leser alt.
const FOER = `
  do $$ declare p record; begin for p in select * from pg_policies where schemaname in ('public', 'storage') loop execute format('drop policy %I on %I.%I', p.policyname, p.schemaname, p.tablename); end loop; end $$;
  create table if not exists public.lag (email text primary key);
  alter table public.lag enable row level security;
  create or replace function public.er_i_laget() returns boolean language sql stable security definer set search_path = public as $$ select exists (select 1 from public.lag where lower(email) = lower(auth.jwt() ->> 'email')); $$;
  create policy "laget leser turer" on public.trips for select to authenticated using (public.er_i_laget());
  create policy "laget lager turer" on public.trips for insert to authenticated with check (public.er_i_laget() and owner = auth.uid());
  create policy "eier endrer tur" on public.trips for update to authenticated using (owner = auth.uid()) with check (owner = auth.uid());
  create policy "eier sletter tur" on public.trips for delete to authenticated using (owner = auth.uid());
  create policy "laget leser obs" on public.observations for select to authenticated using (public.er_i_laget());
  create policy "laget lager obs" on public.observations for insert to authenticated with check (public.er_i_laget() and owner = auth.uid());
  create policy "eier endrer obs" on public.observations for update to authenticated using (owner = auth.uid()) with check (owner = auth.uid());
  create policy "eier sletter obs" on public.observations for delete to authenticated using (owner = auth.uid());
  create policy "laget leser media" on storage.objects for select to authenticated using (bucket_id = 'media' and public.er_i_laget());
  create policy "laget laster opp media" on storage.objects for insert to authenticated with check (bucket_id = 'media' and public.er_i_laget() and (storage.foldername(name))[1] = auth.uid()::text);
  create policy "eier endrer media" on storage.objects for update to authenticated using (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text);
  create policy "eier sletter media" on storage.objects for delete to authenticated using (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text);
  create policy "eier leser skjulte" on public.import_skip for select to authenticated using (owner = auth.uid());
  create policy "eier skjuler" on public.import_skip for insert to authenticated with check (public.er_i_laget() and owner = auth.uid());
  create policy "eier henter tilbake" on public.import_skip for delete to authenticated using (owner = auth.uid());
  insert into public.lag values ('a@test.invalid'), ('b@test.invalid') on conflict do nothing;`;

async function nyDatabase() {
  const db = new PGlite();
  await db.exec(SUPABASE);
  await db.exec(OPPSETT);
  for (const [i, u] of [A, B].entries()) {
    await db.query('insert into auth.users values ($1, $2)', [u, `${'ab'[i]}@test.invalid`]);
    await db.query("insert into public.trips (id, owner, name, gpx) values ($1, $2, 'Tur', '<gpx/>')", [TUR[u], u]);
    await db.query('insert into public.observations (id, trip_id, owner, lat, lon, media_path) values ($1, $2, $3, 62, 9, $4)', [OBS[u], TUR[u], u, FIL[u]]);
    await db.query("insert into storage.objects (bucket_id, name) values ('media', $1)", [FIL[u]]);
    await db.query("insert into public.import_skip (owner, source_id) values ($1, 'klokke-1')", [u]);
  }
  return db;
}
const foerOppdatering = async () => { const db = await nyDatabase(); await db.exec(FOER); return db; };
const oppdatert = async () => { const db = await foerOppdatering(); await db.exec(oppdatering()); return db; };

// Kjører ett kall slik appen gjør det gjennom Data API-et. Endringer rulles tilbake. user null er utlogget.
async function som(db, user, sql, params = []) {
  let svar;
  await db.transaction(async tx => {
    await tx.query("select set_config('request.jwt.claims', $1, true)", [user ? JSON.stringify({ sub: user, email: `${user === A ? 'a' : 'b'}@test.invalid`, role: 'authenticated' }) : '{}']);
    await tx.exec(`set local role ${user ? 'authenticated' : 'anon'}`);
    try { const r = await tx.query(sql, params); svar = { rader: r.rows, antall: r.affectedRows ?? 0 }; } catch (e) { svar = { feil: e.message, rader: [], antall: 0 }; }
    await tx.rollback();
  });
  return svar;
}
const eierAv = (tabell, r) => tabell === 'storage.objects' ? r.name.split('/')[0] : r.owner;
async function fremmedeRader(db, user) {
  const funn = [];
  for (const t of TABELLER) for (const r of (await som(db, user, `select * from ${t}`)).rader) if (eierAv(t, r) !== user) funn.push(t);
  return funn;
}
const regler = async db => (await db.query("select schemaname, tablename, policyname, roles::text, cmd, qual, with_check from pg_policies where schemaname in ('public', 'storage') order by 1, 2, 3")).rows;
const rettigheter = async db => (await db.query("select grantee, table_name, privilege_type from information_schema.role_table_grants where table_schema = 'public' and grantee in ('anon', 'authenticated') order by 1, 2, 3")).rows;

const DATABASER = [['ny database', nyDatabase], ['oppdatert database', oppdatert]];
for (const [navn, lag] of DATABASER) {
  test(`AK1: hver bruker leser bare sitt eget (${navn})`, async () => {
    const db = await lag();
    for (const [meg, annen] of [[A, B], [B, A]]) {
      for (const t of TABELLER) expect((await som(db, meg, `select * from ${t}`)).rader, `${t} skal vise nøyaktig egen rad`).toHaveLength(1);
      expect(await fremmedeRader(db, meg)).toEqual([]);
      // Kjent ID og filsti hjelper ikke.
      expect((await som(db, meg, 'select * from public.trips where id = $1', [TUR[annen]])).rader).toEqual([]);
      expect((await som(db, meg, 'select * from public.observations where trip_id = $1', [TUR[annen]])).rader).toEqual([]);
      expect((await som(db, meg, 'select * from storage.objects where name = $1', [FIL[annen]])).rader).toEqual([]);
    }
  });

  test(`AK2: ingen kan endre, slette eller legge noe hos en annen (${navn})`, async () => {
    const db = await lag();
    for (const sql of [
      `update public.trips set name = 'x' where id = '${TUR[B]}'`, `delete from public.trips where id = '${TUR[B]}'`,
      `update public.observations set note = 'x' where id = '${OBS[B]}'`, `delete from public.observations where id = '${OBS[B]}'`,
      `update storage.objects set name = '${A}/x.jpg' where name = '${FIL[B]}'`, `delete from storage.objects where name = '${FIL[B]}'`,
      `delete from public.import_skip where owner = '${B}'`,
    ]) expect((await som(db, A, sql)).antall, sql).toBe(0);
    for (const sql of [
      `insert into public.trips (owner, name, gpx) values ('${B}', 'x', 'x')`,
      `update public.trips set owner = '${B}' where id = '${TUR[A]}'`,
      `insert into public.observations (trip_id, owner, lat, lon) values ('${TUR[B]}', '${A}', 1, 1)`,
      `insert into public.observations (trip_id, owner, lat, lon) values ('${TUR[A]}', '${B}', 1, 1)`,
      `update public.observations set trip_id = '${TUR[B]}' where id = '${OBS[A]}'`,
      `update public.observations set owner = '${B}' where id = '${OBS[A]}'`,
      `insert into storage.objects (bucket_id, name) values ('media', '${B}/x.jpg')`,
      `update storage.objects set name = '${B}/x.jpg' where name = '${FIL[A]}'`,
      `insert into public.import_skip (owner, source_id) values ('${B}', 'x')`,
    ]) expect((await som(db, A, sql)).feil, sql).toMatch(/row-level security/);
  });

  test(`AK3: utlogget får verken lese eller skrive (${navn})`, async () => {
    const db = await lag();
    for (const t of TABELLER) expect((await som(db, null, `select * from ${t}`)).rader, t).toEqual([]);
    for (const sql of [
      `insert into public.trips (owner, name, gpx) values ('${A}', 'x', 'x')`,
      `insert into public.observations (trip_id, owner, lat, lon) values ('${TUR[A]}', '${A}', 1, 1)`,
      `insert into public.import_skip (owner, source_id) values ('${A}', 'x')`,
      `insert into storage.objects (bucket_id, name) values ('media', '${A}/x.jpg')`,
    ]) expect((await som(db, null, sql)).feil, sql).toMatch(/row-level security|permission denied/);
    for (const sql of [`delete from public.trips`, `update public.trips set name = 'x'`, `delete from storage.objects`]) expect((await som(db, null, sql)).antall, sql).toBe(0);
  });
}

test('AK4: eieren har de samme radene som før oppdateringen, og kan fortsatt lagre, endre og slette', async () => {
  const db = await foerOppdatering(), alt = async () => { const ut = {}; for (const t of TABELLER) ut[t] = (await db.query(`select * from ${t} order by 1, 2`)).rows; return ut; };
  const foer = await alt();
  await db.exec(oppdatering());
  expect(await alt()).toEqual(foer);
  for (const u of [A, B]) {
    for (const t of TABELLER) expect((await som(db, u, `select * from ${t}`)).rader, t).toEqual(foer[t].filter(r => eierAv(t, r) === u));
    for (const sql of [
      "insert into public.trips (name, gpx) values ('Ny', 'x')", `update public.trips set name = 'Nytt' where id = '${TUR[u]}'`, `delete from public.trips where id = '${TUR[u]}'`,
      `insert into public.observations (trip_id, lat, lon) values ('${TUR[u]}', 1, 1)`, `update public.observations set note = 'x' where id = '${OBS[u]}'`, `delete from public.observations where id = '${OBS[u]}'`,
      `insert into storage.objects (bucket_id, name) values ('media', '${u}/ny.jpg')`, `delete from storage.objects where name = '${FIL[u]}'`,
      "insert into public.import_skip (source_id) values ('ny')", "delete from public.import_skip where source_id = 'klokke-1'",
    ]) expect(await som(db, u, sql), sql).toMatchObject({ antall: 1 });
  }
});

test('AK5: oppdateringen kan kjøres flere ganger, fjerner lag og gir samme regler som en ny database', async () => {
  const db = await oppdatert(), ny = await nyDatabase();
  const etter = await regler(db);
  await db.exec(oppdatering());
  expect(await regler(db)).toEqual(etter);
  expect(etter).toEqual(await regler(ny));
  expect(await rettigheter(db)).toEqual(await rettigheter(ny));
  for (const d of [db, ny]) expect((await d.query("select to_regclass('public.lag') as t, to_regproc('public.er_i_laget') as f")).rows).toEqual([{ t: null, f: null }]);
});

for (const [navn, sql, tall] of [
  ['en observasjon på en annens tur', `insert into public.observations (trip_id, owner, lat, lon) values ('${TUR[A]}', '${B}', 1, 1)`, /\b1 observasjon/],
  ['en fil uten eier', "insert into storage.objects (bucket_id, name) values ('media', 'gammel/bilde.jpg')", /\b1 fil/],
  ['en observasjon med fil i en annens mappe', `update public.observations set media_path = '${FIL[B]}' where id = '${OBS[A]}'`, /\b1 fil/],
]) {
  test(`AK5: oppdateringen stopper uten å endre noe ved ${navn}`, async () => {
    const db = await foerOppdatering();
    await db.exec(sql);
    const foer = await regler(db);
    await expect(db.exec(oppdatering())).rejects.toThrow(tall);
    await db.exec('rollback');
    expect(await regler(db)).toEqual(foer);
    expect((await db.query('select count(*)::int as n from public.lag')).rows[0].n).toBeGreaterThan(1);
  });
}

for (const t of ['public.trips', 'public.observations', 'storage.objects']) {
  test(`AK6: sjekken i AK1 slår ut når ${t} åpnes for alle innloggede`, async () => {
    const db = await oppdatert();
    expect(await fremmedeRader(db, A)).toEqual([]);
    await db.exec(`create policy hull on ${t} for select to authenticated using (true)`);
    expect(await fremmedeRader(db, A)).toEqual([t]);
  });
}

/* ---------- appen ---------- */
const spor = '<gpx><trk><trkseg>' + [0, 1, 2, 3].map(i => `<trkpt lat="${62 + i / 1000}" lon="9"><ele>${900 + i}</ele><time>2026-09-20T08:0${i}:00Z</time></trkpt>`).join('') + '</trkseg></trk></gpx>';
const MIN = { id: TUR[A], owner: A, name: 'Min tur', area: 'Dovre', started_at: '2026-09-20T08:00:00Z', distance_m: 333, gain_m: 3, duration_s: 180, participants: null, with_dog: false, dogs: null, bag: 0, notes: null, conditions: {}, weather: null, weather_summary: null, track_simple: null, effort: null, source_id: null, gpx: spor };
// Falske svar der databasen bare gir ut egne rader, som AK1 viser at den gjør.
const sky = { bruker: { id: A, email: 'din@epost.no' }, rute: route => {
  const r = route.request(), url = new URL(r.url()), headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': r.headers()['access-control-request-headers'] || '*', 'access-control-allow-methods': '*' };
  const json = (status, body) => route.fulfill({ status, headers, contentType: 'application/json', body: body === undefined ? '' : JSON.stringify(body) });
  if (r.method() === 'OPTIONS') return json(204);
  const id = url.searchParams.get('id'), rader = url.pathname.endsWith('/trips') && (!id || id === `eq.${MIN.id}`) ? [MIN] : [];
  if (!(r.headers().accept || '').includes('vnd.pgrst.object')) return json(200, rader);
  return rader.length ? json(200, rader[0]) : json(406, { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned', details: null, hint: null });
} };

test('AK7: en innlogget brukers tur sier at bare du har tilgang', async ({ page }) => {
  await startCloud(page, sky);
  await page.locator('.trip').first().click();
  await expect(page.locator('#pane-tur')).toContainText('Bare du har tilgang');
});

test('AK7: lokal bruk sier hvor turen er, og ikke noe om tilgang', async ({ page }) => {
  await startLocal(page);
  await page.locator('.trip').first().click();
  await expect(page.locator('#pane-tur')).toContainText('Bare i denne nettleseren');
  await expect(page.locator('#pane-tur')).not.toContainText('Bare du har tilgang');
});

test('AK7: appen og README omtaler ikke andres turer eller et fellesskap', () => {
  for (const fil of ['index.html', 'README.md']) {
    const tekst = readFileSync(fil, 'utf8');
    expect(tekst, fil).not.toMatch(/jaktlaget|jaktkamerat|lagt inn av en annen|hverandres turer|legge til egne observasjoner|i laget ser|public\.lag\b/i);
    expect(tekst, `${fil} sier «du», ikke «dere»`).not.toMatch(/\bdere(s)?\b/i);
  }
});

test('AK8: adressen til en annens tur gir turlista og samme melding som en tur som ikke finnes', async ({ page }) => {
  await startCloud(page, sky);
  const meldinger = [];
  for (const id of [TUR[B], uuid(99)]) {
    await page.locator('#toast').evaluate((el, id) => { el.textContent = ''; el.ownerDocument.defaultView.location.hash = `tur=${id}`; }, id);
    await expect(page.locator('#toast')).toHaveText(/\S/);
    await expect(page.locator('#pane-log .trips')).toBeVisible();
    meldinger.push(await page.locator('#toast').textContent());
  }
  expect(meldinger[0]).toContain('Fant ikke turen');
  expect(meldinger[1]).toBe(meldinger[0]);
});
