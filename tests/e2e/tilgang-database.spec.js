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

test('en person som er fjernet, kommer ikke inn igjen med en vennekode som lå ubrukt', async () => {
  const db = await nyDatabase(), [a, b] = [1, 2].map(n => `00000000-0000-4000-8000-00000000000${n}`);
  const som = async (u, sql) => { await db.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({ sub: u })]); return Object.values((await db.query(sql)).rows[0])[0]; };
  for (const u of [a, b]) { await db.query('insert into auth.users values ($1)', [u]); await som(u, "select public.sett_navn('Navn')"); }
  const [brukt, ubrukt] = [await som(a, 'select public.lag_kode()'), await som(a, 'select public.lag_kode()')];
  expect(await som(b, `select public.bruk_kode('${brukt}')`)).toEqual({ tur: null, navn: 'Navn' });
  await som(a, `select public.fjern_person('${b}')`);
  expect(await som(b, `select public.bruk_kode('${ubrukt}')`)).toEqual({ feil: 'ugyldig' });
  expect((await som(a, 'select public.familie_og_venner()')).personer).toEqual([]);
});
