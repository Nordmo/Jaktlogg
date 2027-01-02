import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { test, expect } from '../helpers/oppstart.js';

// Oppdateringen og angringen prøvd fra databasen slik den faktisk var: tests/fixtures/supabase-oppsett-216482d.sql er en uendret kopi
// av oppsettsfila på main før egne-turer. Fila skal ikke endres, ellers prøves ikke lenger oppdateringen av dagens database.
const les = f => readFileSync(f, 'utf8');
const FORRIGE = les('tests/fixtures/supabase-oppsett-216482d.sql'), OPPSETT = les('supabase-oppsett.sql'), OPPDATERING = les('supabase-oppdatering-5.sql'), ANGRE = les('supabase-angre-5.sql');
const uuid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const A = uuid(1), B = uuid(2), TUR = { [A]: uuid(11), [B]: uuid(12) }, OBS = { [A]: uuid(21), [B]: uuid(22) };
const FIL = { [A]: `${A}/${TUR[A]}/bilde.jpg`, [B]: `${B}/${TUR[B]}/bilde.jpg` };
// Som i egne-turer.spec.js, men med eierkolonnene Supabase har på storage.objects, og med standardrettighetene der nye tabeller og
// funksjoner i public er åpne for appen. Glemmer en SQL-fil å lukke noe, synes det her.
const SUPABASE = les('tests/acceptance/egne-turer.spec.js').match(/const SUPABASE = `([\s\S]*?)`;/)[1]
  .replace('name text, unique (bucket_id, name)', 'name text, owner uuid, owner_id text, unique (bucket_id, name)')
  + 'alter default privileges in schema public grant all on tables to anon, authenticated; alter default privileges in schema public grant execute on functions to anon, authenticated;';

async function database(...filer) { const db = new PGlite(); await db.exec(SUPABASE); for (const f of filer) await db.exec(f); return db; }
// To brukere med hver sin tur, observasjon, fil og skjulte klokketur, og tre personer på tilgangslista.
async function dagens() {
  const db = await database(FORRIGE);
  for (const [i, u] of [A, B].entries()) {
    await db.query('insert into auth.users values ($1, $2)', [u, `${'ab'[i]}@test.invalid`]);
    await db.query("insert into public.trips (id, owner, name, gpx) values ($1, $2, 'Tur', '<gpx/>')", [TUR[u], u]);
    await db.query('insert into public.observations (id, trip_id, owner, lat, lon, media_path) values ($1, $2, $3, 62, 9, $4)', [OBS[u], TUR[u], u, FIL[u]]);
    await db.query("insert into storage.objects (bucket_id, name, owner, owner_id) values ('media', $1, $2, $3)", [FIL[u], u, u]);
    await db.query("insert into public.import_skip (owner, source_id) values ($1, 'klokke-1')", [u]);
  }
  await db.exec("insert into public.lag values ('a@test.invalid'), ('B@test.invalid')");
  return db;
}
// Alt som avgjør hvem som får hva: regler, rettigheter, RLS, funksjoner, bøtter og skjemaer.
async function tilgang(db) {
  const q = async sql => (await db.query(sql)).rows;
  return {
    regler: await q("select schemaname, tablename, policyname, permissive, roles::text, cmd, qual, with_check from pg_policies order by 1, 2, 3"),
    tabeller: await q("select c.oid::regclass::text as t, c.relrowsecurity, c.relforcerowsecurity, array(select x::text from unnest(c.relacl) x order by 1) as acl from pg_class c where relnamespace::regnamespace::text in ('public', 'storage') and relkind in ('r', 'v', 'm') order by 1"),
    kolonner: await q("select attrelid::regclass::text as t, attname, attacl::text from pg_attribute where attacl is not null and attrelid::regclass::text !~ '^pg_|information_schema' order by 1, 2"),
    funksjoner: await q("select p.oid::regprocedure::text as f, prosrc, prosecdef, proconfig::text, array(select x::text from unnest(proacl) x order by 1) as acl from pg_proc p where pronamespace = 'public'::regnamespace order by 1"),
    botter: await q('select * from storage.buckets order by id'),
    skjemaer: await q("select nspname, nspacl::text from pg_namespace where nspname !~ '^pg_' order by 1"),
  };
}
const uten = ({ skjemaer, ...r }) => { void skjemaer; return r; };
// Tabellene for deling blir liggende etter en angring, uten rettigheter, så ingen mister nettverket sitt.
const DELING = /^(profiler|nettverk|tur_tilgang|skjulte_turer|koder|kode_feil)$/, utenDeling = t => ({ ...t, tabeller: t.tabeller.filter(x => !DELING.test(x.t) || x.acl.some(a => /^(anon|authenticated)?=/.test(a))) });
const data = async db => { const ut = {}; for (const t of ['public.trips', 'public.observations', 'public.import_skip', 'storage.objects']) ut[t] = (await db.query(`select * from ${t} order by 1, 2`)).rows.map(({ delt, ...r }) => { void delt; return r; }); return ut; }; // delt er et nytt felt, prøvd i deling.spec.js
// Kjører ett kall som appen og ruller det tilbake. Bare «mangler tilgang» (42501) er en ventet feil. Alt annet, som en skrivefeil
// i SQL-en eller en kolonne som ikke finnes, stopper testen.
async function som(db, user, sql) {
  let svar;
  await db.transaction(async tx => {
    await tx.query("select set_config('request.jwt.claims', $1, true)", [user ? JSON.stringify({ sub: user, email: `${user === A ? 'a' : 'b'}@test.invalid`, role: 'authenticated' }) : '{}']);
    await tx.exec(`set local role ${user ? 'authenticated' : 'anon'}`);
    try { const r = await tx.query(sql); svar = sql.startsWith('select') ? r.rows.length : r.affectedRows; } catch (e) { if (e.code !== '42501') throw e; svar = 'avvist'; }
    await tx.rollback();
  });
  return svar;
}

test('oppdatert fra dagens skjema får databasen nøyaktig samme tilgang som en ny, og dataene er urørt', async () => {
  const db = await dagens(), foer = await data(db), ny = uten(await tilgang(await database(OPPSETT)));
  await db.exec(OPPDATERING);
  expect(uten(await tilgang(db))).toEqual(ny);
  expect(await data(db)).toEqual(foer);
  await db.exec(OPPDATERING);
  expect(uten(await tilgang(db))).toEqual(ny);
});

test('angringen gir tilbake alle på tilgangslista, reglene og rettighetene, og rydder etter seg', async () => {
  const db = await dagens(), foer = await tilgang(db), rader = await data(db), lag = async () => (await db.query('select email from public.lag order by 1')).rows, medlemmer = await lag();
  expect(medlemmer).toHaveLength(3); expect(foer.regler).toHaveLength(15);
  for (let i = 0; i < 2; i++) {
    await db.exec(OPPDATERING);
    expect(await som(db, A, 'select * from public.trips')).toBe(1);
    await db.exec(OPPDATERING); // å kjøre oppdateringen på nytt skal ikke ødelegge det som er tatt vare på
    await db.exec(ANGRE);
    expect(utenDeling(await tilgang(db))).toEqual(foer); expect(await lag()).toEqual(medlemmer); expect(await data(db)).toEqual(rader);
    expect(await som(db, A, 'select * from public.trips')).toBe(2);
  }
  await expect(db.exec(ANGRE)).rejects.toThrow('Ingenting er endret');
});

test('en tur som er gjort privat etter delingen, blir ikke delt igjen når oppdateringene angres og kjøres på nytt', async () => {
  const db = await dagens(), DEL = les('supabase-oppdatering-6.sql'), delt = async () => (await db.query('select delt from public.trips order by id')).rows.map(r => r.delt);
  await db.exec(OPPDATERING); await db.exec(DEL); expect(await delt()).toEqual([true, true]);
  await db.exec(`update public.trips set delt = false where id = '${TUR[A]}'`);
  await db.exec(DEL); await db.exec(ANGRE); await db.exec(OPPDATERING); await db.exec(DEL);
  expect(await delt()).toEqual([false, true]);
  expect((await db.query('select count(*)::int as n from public.nettverk')).rows[0].n).toBe(1);
});

// Det som ligger i angre_5, slik at en stoppet angring kan sjekkes i sin helhet.
const gjemt = async db => { const ut = {}; for (const t of ['lag', 'regler', 'regler_etter']) ut[t] = (await db.query(`select * from angre_5.${t} x order by x::text`)).rows; return ut; };
for (const [navn, sql, regel, tilbake] of [
  ['en ny regel på turer', 'create policy "ny" on public.trips for select to authenticated using (false)', '«ny» på trips', 'drop policy "ny" on public.trips'],
  ['en ny regel på filer', 'create policy "ny" on storage.objects for select to authenticated using (false)', '«ny» på objects', 'drop policy "ny" on storage.objects'],
  ['endret betingelse i en kjent regel', 'alter policy "eier leser obs" on public.observations using (owner = auth.uid() or false)', '«eier leser obs» på observations', 'alter policy "eier leser obs" on public.observations using (owner = auth.uid())'],
  ['endret sjekk ved lagring', 'alter policy "eier lager turer" on public.trips with check (true)', '«eier lager turer» på trips', 'alter policy "eier lager turer" on public.trips with check (owner = auth.uid())'],
  ['en kjent regel for en annen rolle', 'alter policy "eier skjuler" on public.import_skip to anon, authenticated', '«eier skjuler» på import_skip', 'alter policy "eier skjuler" on public.import_skip to authenticated'],
  ['en fjernet regel', 'drop policy "eier sletter tur" on public.trips', '«eier sletter tur» på trips', 'create policy "eier sletter tur" on public.trips for delete to authenticated using (owner = auth.uid())'],
]) test(`angringen stopper uten å endre noe ved ${navn}, og virker når endringen er angret`, async () => {
  const db = await dagens(), opprinnelig = await tilgang(db); await db.exec(OPPDATERING); await db.exec(sql);
  const alt = async () => [await tilgang(db), await data(db), await gjemt(db)], foer = await alt();
  expect(foer[2].lag).toHaveLength(3);
  await expect(db.exec(ANGRE)).rejects.toThrow(regel);
  await db.exec('rollback');
  expect(await alt()).toEqual(foer);
  await db.exec(tilbake); await db.exec(ANGRE);
  expect(utenDeling(await tilgang(db))).toEqual(opprinnelig);
});

test('det som er tatt vare på i angre_5, kan verken leses eller endres av noen som bruker appen', async () => {
  const db = await dagens(); await db.exec(OPPDATERING); const foer = await gjemt(db);
  expect(foer.lag).toHaveLength(3);
  for (const u of [A, B, null]) for (const [t, k] of [['lag', 'email'], ['regler', 'policyname'], ['regler_etter', 'policyname']])
    for (const sql of [`select * from angre_5.${t}`, `insert into angre_5.${t} (${k}) values ('x')`, `update angre_5.${t} set ${k} = 'x'`, `delete from angre_5.${t}`, `truncate angre_5.${t}`]) expect(await som(db, u, sql), sql).toBe('avvist');
  expect(await gjemt(db)).toEqual(foer);
});

test('oppsettsfila stopper på en database med tilgangsliste, så lista ikke går tapt', async () => {
  const db = await dagens(), foer = await tilgang(db);
  await expect(db.exec(OPPSETT)).rejects.toThrow('supabase-oppdatering-5.sql');
  expect(await tilgang(db)).toEqual(foer);
});

// Navnet på en regel gjelder bare én tabell, så et kjent navn på feil tabell er en ukjent regel.
for (const [navn, sql, melding] of [
  ['et kjent regelnavn på feil tabell', 'create policy "eier leser turer" on public.observations for select to authenticated using (true)', '«eier leser turer» på observations'],
  ['en gammel regel på feil tabell', 'create policy "laget leser obs" on storage.objects for select to authenticated using (true)', '«laget leser obs» på objects'],
  ['en fil lastet opp av en annen enn mappen sier', `update storage.objects set owner_id = '${B}' where name = '${FIL[A]}'`, '1 filer'],
  ['RLS slått av for filer', 'alter table storage.objects disable row level security', 'RLS på storage.objects'],
  ['en gammel tilgangsliste fra før i angre_5', 'create schema angre_5', 'finnes både i public og i angre_5'],
]) test(`oppdateringen stopper uten å endre noe ved ${navn}`, async () => {
  const db = await dagens(); await db.exec(sql);
  const foer = [await tilgang(db), await data(db)];
  await expect(db.exec(OPPDATERING)).rejects.toThrow(melding);
  await db.exec('rollback');
  expect([await tilgang(db), await data(db)]).toEqual(foer);
});

test('oppdateringen retter kjente regler med feil innhold, og slår på RLS der den er av', async () => {
  const db = await dagens(), ny = uten(await tilgang(await database(OPPSETT)));
  await db.exec(`alter policy "eier leser skjulte" on public.import_skip using (true); alter policy "eier endrer tur" on public.trips using (true) with check (true);
    alter table public.trips disable row level security; alter table public.import_skip disable row level security;`);
  await db.exec(OPPDATERING);
  expect(uten(await tilgang(db))).toEqual(ny);
});

test('en fil lagt inn fra Dashboard, uten owner_id, blir hos brukeren i mappenavnet', async () => {
  const db = await dagens(); await db.exec(`update storage.objects set owner = null, owner_id = null where name = '${FIL[A]}'`);
  await db.exec(OPPDATERING);
  expect(await som(db, A, `select * from storage.objects where name = '${FIL[A]}'`)).toBe(1);
  expect(await som(db, B, `select * from storage.objects where name = '${FIL[A]}'`)).toBe(0);
});

test('de fire tabellene er låst for andre når kontrollen kjører, både i oppdateringen og i angringen', async () => {
  const db = await dagens(), deler = OPPDATERING.split('-- Kontroll før noe blir stående.');
  expect(deler).toHaveLength(2); expect(deler[1]).toContain("raise exception 'Ingenting er endret. % observasjoner");
  await db.exec(deler[0]);
  expect(await laaste(db)).toEqual(ALLE_FIRE);
  await db.exec('rollback');
  await db.exec(OPPDATERING);
  // Angringen kuttes rett før kontrollen av reglene.
  const angre = ANGRE.split('  -- Kontroll: hele innholdet');
  expect(angre).toHaveLength(2); expect(angre[1]).toContain('Tilgangsreglene er endret');
  await db.exec(angre[0] + 'end $$;');
  expect(await laaste(db)).toEqual(ALLE_FIRE);
  await db.exec('rollback');
});
const ALLE_FIRE = ['import_skip', 'observations', 'storage.objects', 'trips'];
const laaste = async db => (await db.query("select distinct relation::regclass::text as t from pg_locks where mode = 'AccessExclusiveLock' and granted and relation in ('public.trips'::regclass, 'public.observations'::regclass, 'public.import_skip'::regclass, 'storage.objects'::regclass) order by 1")).rows.map(r => r.t.replace('public.', ''));

for (const [navn, lag] of [['ny database', async () => { const db = await dagens(); const ny = await database(OPPSETT), d = await data(db); // samme data i en ny database
  for (const [i, u] of [A, B].entries()) await ny.query('insert into auth.users values ($1, $2)', [u, `${'ab'[i]}@test.invalid`]);
  for (const [t, rader] of Object.entries(d)) for (const r of rader) { const k = Object.keys(r); await ny.query(`insert into ${t} (${k.join(', ')}) values (${k.map((_, i) => `$${i + 1}`).join(', ')})`, Object.values(r)); } return ny; }],
['oppdatert database', async () => { const db = await dagens(); await db.exec(OPPDATERING); return db; }]]) {
  test(`andre får null rader uten feil, avvist med riktig feilkode, og eieren får det til med samme setning (${navn})`, async () => {
    const db = await lag();
    for (const t of ['public.trips', 'public.observations', 'public.import_skip', 'storage.objects']) {
      const annens = t === 'storage.objects' ? `name = '${FIL[B]}'` : `owner = '${B}'`;
      for (const sql of [`select * from ${t} where ${annens}`, `delete from ${t} where ${annens}`]) {
        expect(await som(db, A, sql), sql).toBe(0); expect(await som(db, B, sql), sql).toBe(1);
        // Supabase gir utloggede rett til å spørre i storage.objects, og der er det reglene som stopper dem.
        expect(await som(db, null, sql), sql).toBe(t === 'storage.objects' ? 0 : 'avvist');
      }
    }
    for (const sql of [`update public.trips set name = 'x' where id = '${TUR[B]}'`, `update public.observations set note = 'x' where id = '${OBS[B]}'`, `update storage.objects set name = '${B}/ny.jpg' where name = '${FIL[B]}'`]) {
      expect(await som(db, A, sql), sql).toBe(0); expect(await som(db, B, sql), sql).toBe(1);
    }
    for (const sql of [
      `insert into public.trips (owner, name, gpx) values ('${B}', 'x', 'x')`, `insert into public.observations (trip_id, owner, lat, lon) values ('${TUR[B]}', '${B}', 1, 1)`,
      `insert into public.import_skip (owner, source_id) values ('${B}', 'x')`, `insert into storage.objects (bucket_id, name) values ('media', '${B}/x.jpg')`,
    ]) { expect(await som(db, A, sql), sql).toBe('avvist'); expect(await som(db, null, sql), sql).toBe('avvist'); expect(await som(db, B, sql), sql).toBe(1); }
    expect(await som(db, A, `insert into public.observations (trip_id, lat, lon) values ('${TUR[B]}', 1, 1)`)).toBe('avvist');
    await expect(som(db, A, 'select finnes_ikke from public.trips')).rejects.toThrow(/finnes_ikke/);
  });
}
