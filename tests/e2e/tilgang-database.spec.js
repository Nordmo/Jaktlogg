import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { test, expect } from '../helpers/oppstart.js';

// Tillegg til tests/acceptance/egne-turer.spec.js, etter funn i reviewen av PR 58. Samme etterligning av Supabase.
const OPPSETT = readFileSync('supabase-oppsett.sql', 'utf8'), OPPDATERING = readFileSync('supabase-oppdatering-5.sql', 'utf8');
const SUPABASE = readFileSync('tests/acceptance/egne-turer.spec.js', 'utf8').match(/const SUPABASE = `([\s\S]*?)`;/)[1];
const nyDatabase = async () => { const db = new PGlite(); await db.exec(SUPABASE); await db.exec(OPPSETT); return db; };
const offentlig = async db => (await db.query("select public from storage.buckets where id = 'media'")).rows;

test('bøtta media er privat i en ny database, og blir privat igjen hvis den var åpnet', async () => {
  const db = await nyDatabase();
  expect(await offentlig(db)).toEqual([{ public: false }]);
  for (const fil of [OPPDATERING, OPPSETT]) {
    await db.exec("update storage.buckets set public = true where id = 'media'");
    await db.exec(fil);
    expect(await offentlig(db)).toEqual([{ public: false }]);
  }
});

for (const tabell of ['public.trips', 'public.observations', 'public.import_skip', 'storage.objects']) {
  test(`oppdateringen stopper og navngir en ukjent regel på ${tabell}`, async () => {
    const db = await nyDatabase();
    await db.exec(`create policy "laget for hånd" on ${tabell} for select to authenticated using (true)`);
    await expect(db.exec(OPPDATERING)).rejects.toThrow(`«laget for hånd» på ${tabell.split('.')[1]}`);
    await db.exec('rollback');
    await db.exec(`drop policy "laget for hånd" on ${tabell}`);
    await db.exec(OPPDATERING);
  });
}

const [A, B, TUR] = [1, 2, 3].map(n => `00000000-0000-4000-8000-00000000000${n}`), FIL = `${A}/${TUR}/bilde.jpg`;
// A og B står i hverandres nettverk, og A har en tur med et bilde.
async function toVenner() {
  const db = await nyDatabase();
  const som = async (u, sql) => { await db.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({ sub: u })]); return Object.values((await db.query(sql)).rows[0] ?? {})[0]; };
  for (const u of [A, B]) { await db.query('insert into auth.users values ($1)', [u]); await som(u, "select public.sett_navn('Navn')"); }
  await db.exec(`insert into public.trips (id, owner, name, gpx, delt) values ('${TUR}', '${A}', 'Tur', '<gpx/>', true); insert into storage.objects (bucket_id, name) values ('media', '${FIL}');
    insert into public.observations (trip_id, owner, lat, lon, media_path) values ('${TUR}', '${A}', 62, 9, '${FIL}')`);
  expect(await som(B, `select public.bruk_kode('${await som(A, 'select public.lag_kode()')}')`)).toEqual({ tur: null, navn: 'Navn' });
  return { db, som };
}

test('en person som er fjernet, får ikke tilgang igjen med koder som lå ubrukt', async () => {
  const { som } = await toVenner(), koder = [await som(A, 'select public.lag_kode()'), await som(A, `select public.lag_kode('${TUR}')`)];
  await som(A, `select public.fjern_person('${B}')`);
  for (const k of koder) expect(await som(B, `select public.bruk_kode('${k}')`)).toEqual({ feil: 'ugyldig' });
  expect(await som(B, `select public.delt_tur('${TUR}')`)).toBeNull();
  expect((await som(A, 'select public.familie_og_venner()')).personer).toEqual([]);
});

// Navnene på operasjonene står i fillageret til Supabase: github.com/supabase/storage, src/http/routes/operations.ts.
test('en delt fil kan bare lastes ned med egen innlogging, ikke signeres, kopieres eller listes, og eieren kan alt', async () => {
  const { db, som } = await toVenner(), ser = async (u, op) => {
    await db.query("select set_config('storage.operation', $1, false)", [op]); await db.exec('set role authenticated');
    try { return await som(u, 'select count(*)::int from storage.objects'); } finally { await db.exec('reset role'); }
  };
  for (const op of ['storage.object.get_authenticated', 'object.get_authenticated']) { expect(await ser(B, op), op).toBe(1); expect(await ser(A, op), op).toBe(1); }
  for (const op of ['object.sign', 'object.sign_many', 'object.copy', 'object.move', 'object.list', 'object.list_v2', 'object.get_authenticated_info', 'render.image_authenticated', 's3.object.get', 'noe_nytt'].map(o => `storage.${o}`)) {
    expect(await ser(B, op), op).toBe(0); expect(await ser(A, op), op).toBe(1);
  }
});

test('oppdatering 6 stopper med en melding når nummer 5 ikke er kjørt', async () => {
  const db = await nyDatabase();
  await expect(db.exec(readFileSync('supabase-oppdatering-6.sql', 'utf8'))).rejects.toThrow('Kjør supabase-oppdatering-5.sql først');
});
