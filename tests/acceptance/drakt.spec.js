import { test, expect, startLocal, startCloud } from '../helpers/oppstart.js';
import { readFileSync } from 'node:fs';

// Akseptansetester for docs/specs/drakt.md. Kjører i prosjektet chromium. Skjemaet er felles for telefon og stor skjerm,
// og AK1 prøver begge. Drakten finnes med navnene brukeren ser: gruppen «Drakt» med «Hvit» og «Brunspraglet».
/* global state, store, openTrip, mapIdle, setProgress, setPlaying, document, window, requestAnimationFrame */

const TUR = 'Rypejakt Tromsdalstinden (eksempel)';
const TELEFON = { width: 390, height: 844 };
test.setTimeout(120_000);
let feil;
test.beforeEach(({ page }) => { feil = []; page.on('pageerror', e => feil.push(e.message)); });
test.afterEach(() => { expect(feil).toEqual([]); });

/* ---------- hjelpere i appen ---------- */
const gruppe = page => page.locator('#treffSkjema').getByRole('group', { name: 'Drakt' });
const drakt = (page, navn) => gruppe(page).getByRole('button', { name: navn, exact: true });
const valg = (page, navn, tekst) => page.locator('#treffSkjema').getByRole('group', { name: navn }).getByRole('button', { name: tekst, exact: true });
const valgt = async page => (await gruppe(page).locator('[aria-pressed=true]').allTextContents()).map(t => t.trim());
async function apneTur(page, navn = TUR) {
  await page.evaluate(async n => { await openTrip(state.trips.find(t => t.name === n).id); await mapIdle(30_000); }, navn);
  await page.waitForFunction(() => state.view === 'trip' && !!state.T);
}
// Alle treffene på turen slik de ligger i lageret, ikke slik de står i minnet.
const lagret = page => page.evaluate(async () => (await store.listObs(state.trip.id)).map(({ media, ...o }) => { void media; return o; }));
async function lagre(page) {
  await page.locator('#tsLagre').click();
  await expect(page.locator('#treffSkjema')).toBeHidden();
}
// Bytter ut treffene på turen med disse, rett i lageret, på andelen f av ruten, og åpner turen på nytt. Gir id-ene.
async function medTreff(page, liste) {
  const ider = await page.evaluate(async liste => {
    for (const o of await store.listObs(state.trip.id)) await store.deleteObs(o);
    const T = state.T, ut = [];
    for (const { f, ...o } of liste) {
      const p = T.pts[Math.round(f * (T.n - 1))], id = crypto.randomUUID();
      await store.saveObs({ id, trip_id: state.trip.id, kind: 'rype', species: 'Lirype', count: 3, habitat: 'lyng', outcome: 'ikke', shot: 0, dog_point: false, name: null, note: null, lat: p.lat, lon: p.lon, d: f * T.total, ele: 500, seen_at: null, include_in_video: true, clip_start: 0, clip_len: 5, ...o });
      ut.push(id);
    }
    return ut;
  }, liste);
  await apneTur(page);
  return ider;
}
// Åpner redigeringen av et treff slik brukeren gjør, fra raden i lista over treff.
async function rediger(page, id) {
  await page.evaluate(id => document.querySelector(`.poi-row[data-id="${id}"]`).click(), id);
  if (await page.locator('#treffSkjema').isVisible()) return;
  await page.locator('#poiCard, #arkTreff').getByRole('button', { name: /^(Rediger|Fyll ut)$/ }).first().click();
  await expect(page.locator('#treffSkjema')).toBeVisible();
}

/* ---------- fargene på rypene ---------- */
// Ser på lerretene med ryper mens de vises, og teller helt dekkende piksler etter farge. Det første halve sekundet
// er utelatt, for da tegnes også ringen rundt stedet.
async function maalFarger(page) {
  await page.evaluate(() => {
    const M = window.__farger = { bilder: 0, alle: 0, hvit: 0, brun: 0, mork: 0 }, sett = new Map();
    const steg = () => {
      const naa = performance.now();
      for (const c of document.querySelectorAll('.flokk')) {
        if (!sett.has(c)) sett.set(c, naa);
        if (naa - sett.get(c) < 600) continue;
        const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0;
        for (let i = 0; i < d.length; i += 4) {
          if (d[i + 3] < 250) continue;
          const r = d[i], g = d[i + 1], b = d[i + 2], hoy = Math.max(r, g, b), lav = Math.min(r, g, b); n++;
          if (hoy < 75) M.mork++; else if (r - b > 22 && r >= g && g >= b) M.brun++; else if (lav > 130 && hoy - lav < 40) M.hvit++;
        }
        if (n) { M.bilder++; M.alle += n; }
      }
      requestAnimationFrame(steg);
    };
    requestAnimationFrame(steg);
  });
}
// Spiller av forbi treffet på andelen f og gir andelene av hvite, brune og mørke piksler i rypene som letter.
async function fargerVed(page, f) {
  await page.evaluate(f => { Object.keys(window.__farger).forEach(k => { window.__farger[k] = 0; }); state.duration = 20; setProgress(f - 0.03, true); setPlaying(true); }, f);
  await page.waitForFunction(f => state.progress > f + 0.01, f, { timeout: 30_000 });
  await page.evaluate(() => setPlaying(false));
  await expect(page.locator('.flokk'), 'ingen ryper lettet').not.toHaveCount(0);
  await expect(page.locator('.flokk')).toHaveCount(0, { timeout: 15_000 });
  const m = await page.evaluate(() => window.__farger);
  expect(m.bilder, 'ingen bilder av rypene ble målt').toBeGreaterThan(0);
  expect(m.alle, 'for få piksler å måle på').toBeGreaterThan(300);
  return { hvit: m.hvit / m.alle, brun: m.brun / m.alle, mork: m.mork / m.alle };
}

/* ---------- skjemaet ---------- */
for (const [navn, vindu] of [['stor skjerm', { width: 1280, height: 720 }], ['telefon', TELEFON]])
  test(`AK1: ${navn}: «Drakt» har «Hvit» og «Brunspraglet», ingen er valgt i et nytt treff, og valget er der etter ny lasting`, async ({ page }) => {
    await page.setViewportSize(vindu);
    await startLocal(page); await apneTur(page);
    const for_ = (await lagret(page)).map(o => o.id);
    await page.locator('#addPoiBtn').click();
    await page.locator('#tsMer').click(); // Drakt ligger under «Flere detaljer» i en ny observasjon
    await expect(gruppe(page)).toBeVisible();
    expect((await gruppe(page).getByRole('button').allTextContents()).map(t => t.trim())).toEqual(['Hvit', 'Brunspraglet']);
    expect(await valgt(page)).toEqual([]);
    await valg(page, 'Antall fugler', '2').click();
    await drakt(page, 'Brunspraglet').click();
    expect(await valgt(page)).toEqual(['Brunspraglet']);
    await drakt(page, 'Hvit').click();
    expect(await valgt(page), 'bare én drakt kan være valgt').toEqual(['Hvit']);
    await lagre(page);
    await page.reload();
    await startLocal(page); await apneTur(page);
    const nye = (await lagret(page)).filter(o => !for_.includes(o.id));
    expect(nye).toHaveLength(1);
    expect(nye[0]).toMatchObject({ kind: 'rype', count: 2, plumage: 'hvit' });
  });

test('AK1: et nytt trykk på den valgte drakten fjerner valget', async ({ page }) => {
  await startLocal(page); await apneTur(page);
  const for_ = (await lagret(page)).map(o => o.id);
  await page.locator('#addPoiBtn').click();
  await valg(page, 'Antall fugler', '1').click();
  await page.locator('#tsMer').click();
  await drakt(page, 'Hvit').click();
  await drakt(page, 'Hvit').click();
  expect(await valgt(page)).toEqual([]);
  await lagre(page);
  const nye = (await lagret(page)).filter(o => !for_.includes(o.id));
  expect(nye).toHaveLength(1);
  expect(nye[0].plumage).toBeNull();
});

test('AK2: uten drakt lagres null, og drakt alene gjør et treff fra klokka utfylt', async ({ page }) => {
  await startLocal(page); await apneTur(page);
  const fraKlokka = { species: null, habitat: null, outcome: null, count: 1 };
  const [a, b] = await medTreff(page, [{ f: 0.3, ...fraKlokka }, { f: 0.6, ...fraKlokka }]);
  const mangler = () => page.locator('.poi-row', { hasText: 'Mangler detaljer' });
  await expect(mangler()).toHaveCount(2);
  await rediger(page, a);
  await page.locator('#tsMer').click();
  await drakt(page, 'Brunspraglet').click();
  await page.locator('#tsLagre').click();
  // Appen går videre til det neste treffet som mangler detaljer. Det får art, men ikke drakt.
  await expect(page.locator('#tsLagre')).toHaveText('Lagre');
  expect(await valgt(page)).toEqual([]);
  await valg(page, 'Art', 'Lirype').click();
  await lagre(page);
  const treff = await lagret(page), paa = id => treff.find(o => o.id === id);
  expect(paa(a)).toMatchObject({ plumage: 'brunspraglet', species: null, habitat: null, outcome: null });
  expect(paa(b).species).toBe('Lirype');
  expect(paa(b).plumage).toBeNull();
  await expect(mangler(), 'treffet med bare drakt regnes ikke som utfylt').toHaveCount(0);
});

for (const [navn, vindu] of [['stor skjerm', { width: 1280, height: 720 }], ['telefon', TELEFON]])
  test(`AK3: ${navn}: den lagrede drakten er valgt ved redigering, kan endres, og vises bare når den er registrert`, async ({ page }) => {
    await page.setViewportSize(vindu);
    await startLocal(page); await apneTur(page);
    const [hvit, uten] = await medTreff(page, [{ f: 0.3, plumage: 'hvit' }, { f: 0.6, plumage: null }]);
    const kort = page.locator('#poiCard .fakta, #arkTreff .fakta');
    const vis = id => page.evaluate(id => document.querySelector(`.poi-row[data-id="${id}"]`).click(), id);
    await vis(hvit);
    await expect(kort).toContainText('Miljø');
    await expect(kort.locator('dt', { hasText: 'Drakt' })).toHaveCount(1);
    await expect(kort.locator('dt', { hasText: 'Drakt' }).locator('xpath=following-sibling::dd[1]')).toHaveText('Hvit');
    await vis(uten);
    await expect(kort).toContainText('Miljø');
    await expect(kort.locator('dt', { hasText: 'Drakt' }), 'drakten vises selv om den ikke er registrert').toHaveCount(0);
    await rediger(page, hvit);
    expect(await valgt(page)).toEqual(['Hvit']);
    await drakt(page, 'Brunspraglet').click();
    await lagre(page);
    expect((await lagret(page)).find(o => o.id === hvit).plumage).toBe('brunspraglet');
    await apneTur(page);
    await vis(hvit);
    await expect(kort.locator('dt', { hasText: 'Drakt' }).locator('xpath=following-sibling::dd[1]')).toHaveText('Brunspraglet');
  });

test('AK4: drakt finnes ikke for annet vilt og andre punkter, og de lagres med null', async ({ page }) => {
  await startLocal(page); await apneTur(page);
  // Selv om raden i lageret har en drakt, skal den bli borte når punktet lagres som noe annet enn rype.
  const ider = await medTreff(page, [{ f: 0.3, kind: 'vilt', species: 'Hare', count: 1, plumage: 'hvit' }, { f: 0.6, kind: 'note', species: null, count: null, name: 'Bålplass', plumage: 'hvit' }]);
  for (const id of ider) {
    await page.evaluate(id => document.querySelector(`.poi-row[data-id="${id}"]`).click(), id);
    await expect(page.locator('#poiCard')).toBeVisible();
    await expect(page.locator('#poiCard')).not.toContainText('Drakt');
    await page.locator('#poiCard').getByRole('button', { name: 'Rediger' }).click();
    await expect(page.locator('#poiModal')).toBeVisible();
    await expect(page.locator('#poiModal')).not.toContainText('Drakt');
    await page.locator('#fSave').click();
    await expect(page.locator('#poiModal')).toBeHidden();
  }
  const treff = await lagret(page);
  expect(treff).toHaveLength(2);
  for (const o of treff) expect(o.plumage, `${o.kind} har drakt`).toBeNull();
});

/* ---------- rypene i kartet ---------- */
test('AK5: hvit drakt gir hvite ryper med svart i stjerten, og brunspraglet gir brune ryper med mørke og lyse spraglinger', async ({ page }) => {
  await startLocal(page); await apneTur(page);
  await medTreff(page, [{ f: 0.2, plumage: 'hvit' }, { f: 0.4, plumage: 'brunspraglet' }, { f: 0.6, count: 1, outcome: 'traff', shot: 1, plumage: 'hvit' }, { f: 0.8, count: 1, outcome: 'traff', shot: 1, plumage: 'brunspraglet' }]);
  await maalFarger(page);
  const hvit = await fargerVed(page, 0.2), brun = await fargerVed(page, 0.4);
  expect(hvit.hvit, `hvite ryper: ${JSON.stringify(hvit)}`).toBeGreaterThan(0.85);
  expect(hvit.brun, `hvite ryper har brunt: ${JSON.stringify(hvit)}`).toBeLessThan(0.03);
  expect(hvit.mork, `stjerten er ikke svart: ${JSON.stringify(hvit)}`).toBeGreaterThan(0.003);
  // Også brunspraglete ryper har hvite vinger, så det brune er kroppen, omtrent en firedel av det som synes.
  expect(brun.brun, `brune ryper: ${JSON.stringify(brun)}`).toBeGreaterThan(0.15);
  expect(brun.mork, `ingen mørke spraglinger: ${JSON.stringify(brun)}`).toBeGreaterThan(0.02);
  expect(brun.hvit, `ingen lyse felt: ${JSON.stringify(brun)}`).toBeGreaterThan(0.02);
  // Treffene der den ene fuglen er felt, gir bare fjær.
  const hviteFjaer = await fargerVed(page, 0.6), bruneFjaer = await fargerVed(page, 0.8);
  expect(hviteFjaer.brun, `fjær fra hvite ryper har brunt: ${JSON.stringify(hviteFjaer)}`).toBeLessThan(0.02);
  expect(hviteFjaer.hvit, `fjær fra hvite ryper: ${JSON.stringify(hviteFjaer)}`).toBeGreaterThan(0.6);
  expect(bruneFjaer.brun, `fjær fra brune ryper: ${JSON.stringify(bruneFjaer)}`).toBeGreaterThan(0.15);
});

test('AK6: uten drakt og med ukjent verdi ser rypene brunspraglete ut, og skjemaet viser ingen valgt drakt', async ({ page }) => {
  await startLocal(page); await apneTur(page);
  const [, ukjent] = await medTreff(page, [{ f: 0.3, plumage: null }, { f: 0.6, plumage: 'blå' }]);
  await maalFarger(page);
  for (const f of [0.3, 0.6]) {
    const m = await fargerVed(page, f);
    expect(m.brun, JSON.stringify(m)).toBeGreaterThan(0.15);
  }
  await rediger(page, ukjent);
  await expect(gruppe(page)).toBeVisible();
  expect(await valgt(page)).toEqual([]);
});

/* ---------- innlogget og sikkerhetskopi ---------- */
const EIER = { id: '00000000-0000-4000-8000-00000000e1e1', email: 'din@epost.no' };
const T0 = Date.parse('2026-10-18T06:00:00Z'), iso = i => new Date(T0 + i * 60_000).toISOString();
const pt = i => ({ lat: 69.62 + i * 0.0002, lon: 18.98 + i * 0.0003 });
const GPX = `<?xml version="1.0"?><gpx version="1.1" creator="test" xmlns="http://www.topografix.com/GPX/1/1"><trk><trkseg>${Array.from({ length: 60 }, (_, i) => `<trkpt lat="${pt(i).lat}" lon="${pt(i).lon}"><ele>${300 + i}</ele><time>${iso(i)}</time></trkpt>`).join('')}</trkseg></trk></gpx>`;
const NAVN = 'Tur med drakt';
const tur = () => ({ id: '00000000-0000-4000-8000-0000000000a1', name: NAVN, area: null, started_at: iso(0), distance_m: 1500, gain_m: 60, duration_s: 3540, participants: null, with_dog: false, dogs: null, bag: 0, notes: null, conditions: {}, weather: null, weather_summary: null, track_simple: null, effort: null, gpx: GPX, source_id: null });
const treff = (n, extra) => ({ id: `00000000-0000-4000-8000-0000000000b${n}`, trip_id: tur().id, kind: 'rype', name: null, species: 'Lirype', count: 2, dog_point: false, shot: 0, note: null, habitat: 'lyng', outcome: 'ikke', ele: 320, slope: 5, aspect: 90, wx: null, lat: pt(10 * n).lat, lon: pt(10 * n).lon, d: null, seen_at: iso(10 * n), media_path: null, media_type: null, include_in_video: true, clip_start: 0, clip_len: 5, ...extra });
// Falsk Supabase med bare det disse testene trenger. Som PostgREST gir den bare feltene som står i select.
function lagSky() {
  const db = { trips: [{ ...tur(), owner: EIER.id }], observations: [], import_skip: [] }, sendt = [];
  const rute = async (route, req) => {
    const url = new URL(req.url()), metode = req.method(), h = req.headers();
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': h['access-control-request-headers'] || '*', 'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS' };
    const svar = (status, json) => route.fulfill({ status, headers: cors, contentType: 'application/json', body: json === undefined ? '' : JSON.stringify(json) });
    if (metode === 'OPTIONS') return svar(204);
    if (url.pathname === '/auth/v1/user') return svar(200, { ...EIER, aud: 'authenticated', role: 'authenticated' });
    if (url.pathname.startsWith('/functions/v1/')) return svar(200, []);
    const navn = (url.pathname.match(/^\/rest\/v1\/(\w+)$/) || [])[1];
    if (!db[navn]) return svar(204);
    const likt = [...url.searchParams].filter(([, v]) => v.startsWith('eq.')), passer = r => likt.every(([k, v]) => v === `eq.${r[k]}`);
    let rader;
    if (metode === 'POST') {
      const inn = [JSON.parse(req.postData())].flat();
      if (navn === 'observations') sendt.push(...inn);
      rader = inn.map(r => { const i = db[navn].findIndex(x => x.id === r.id), ny = { owner: EIER.id, ...db[navn][i], ...r }; if (i < 0) db[navn].push(ny); else db[navn][i] = ny; return ny; });
    } else if (metode === 'PATCH') { const b = JSON.parse(req.postData()); db[navn].filter(passer).forEach(r => Object.assign(r, b)); rader = db[navn].filter(passer); }
    else rader = db[navn].filter(passer);
    const felt = (url.searchParams.get('select') || '*').split(',');
    const ut = felt[0] === '*' ? rader : rader.map(r => Object.fromEntries(felt.map(k => [k, r[k] ?? null])));
    return svar(metode === 'POST' ? 201 : 200, (h.accept || '').includes('vnd.pgrst.object') ? ut[0] : ut);
  };
  return { db, sendt, bruker: EIER, rute };
}

test('AK7: innlogget sendes drakten til tabellen observations, og den er der når turen hentes igjen', async ({ page }) => {
  const sky = lagSky();
  await startCloud(page, sky); await apneTur(page, NAVN);
  await page.locator('#addPoiBtn').click();
  await page.locator('#tsMer').click();
  await drakt(page, 'Hvit').click();
  await lagre(page);
  expect(sky.sendt.at(-1)).toMatchObject({ kind: 'rype', plumage: 'hvit' });
  await page.reload();
  await expect(page.locator('#pane-log .trips')).toBeVisible({ timeout: 30_000 });
  // Lista henter også drakten, ellers ville treffet bli talt som «mangler detaljer» der.
  await expect(page.locator('.trip', { hasText: NAVN })).not.toContainText(/mangler/i);
  await apneTur(page, NAVN);
  await page.waitForFunction(() => state.pois.length > 0);
  await rediger(page, sky.db.observations[0].id);
  expect(await valgt(page)).toEqual(['Hvit']);
});

test('AK8: en sikkerhetskopi tar med drakten, og en eldre kopi uten feltet gir null', async ({ page }) => {
  const kopi = observations => ({ name: 'kopi.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ app: 'hoydespor', format: 1, exported: iso(0), trips: [tur()], observations })) });
  const hent = async () => { await apneTur(page, NAVN); return (await lagret(page)).sort((a, b) => a.id.localeCompare(b.id)).map(o => o.plumage); };
  const gjenopprett = async observations => {
    await page.locator('#restoreInput').setInputFiles(kopi(observations));
    await expect(page.locator('#toast')).toContainText(`${observations.length} observasjoner`);
    await expect(page.locator('#loading')).toBeHidden();
  };
  await startLocal(page);
  await gjenopprett([treff(1, { plumage: 'hvit' }), treff(2, { plumage: 'brunspraglet' }), treff(3, { plumage: null })]);
  expect(await hent()).toEqual(['hvit', 'brunspraglet', null]);
  // Kopien appen selv lager, har også drakten.
  await page.locator('#acctBtn').evaluate(b => b.click());
  const [fil] = await Promise.all([page.waitForEvent('download'), page.locator('#menu [data-m="bak"]').click()]);
  const data = JSON.parse(readFileSync(await fil.path(), 'utf8'));
  expect(data.observations.filter(o => o.trip_id === tur().id).map(o => o.plumage).sort()).toEqual(['brunspraglet', 'hvit', null]);
  // Den eldre kopien: samme tur, men radene mangler feltet.
  await page.evaluate(async id => { await store.deleteTrip(id); }, tur().id);
  await gjenopprett([treff(1), treff(2)]);
  expect(await hent()).toEqual([null, null]);
});

test('AK9: begge SQL-filene legger til kolonnen plumage, og oppdateringen endrer ingenting annet', () => {
  const uten = s => s.replace(/--.*$/gm, '').replace(/\s+/g, ' ').trim().toLowerCase();
  const LINJE = /alter table public\.observations add column if not exists plumage text;/;
  const oppdatering = uten(readFileSync('supabase-oppdatering-4.sql', 'utf8')), oppsett = uten(readFileSync('supabase-oppsett.sql', 'utf8'));
  expect(oppdatering).toMatch(LINJE);
  expect(oppdatering.replace(LINJE, '').trim(), 'oppdateringen gjør mer enn å legge til kolonnen').toBe('');
  expect(oppsett).toMatch(LINJE);
  // Policyene og rettighetene for observations står i docs/specs/egne-turer.md: hver bruker når bare sitt eget.
  expect(oppsett.match(/create policy "[^"]+" on public\.observations [^;]+;/g)).toEqual([
    'create policy "eier leser obs" on public.observations for select to authenticated using (owner = auth.uid());',
    'create policy "eier lager obs" on public.observations for insert to authenticated with check (owner = auth.uid() and exists (select 1 from public.trips t where t.id = trip_id and t.owner = auth.uid()));',
    'create policy "eier endrer obs" on public.observations for update to authenticated using (owner = auth.uid()) with check (owner = auth.uid() and exists (select 1 from public.trips t where t.id = trip_id and t.owner = auth.uid()));',
    'create policy "eier sletter obs" on public.observations for delete to authenticated using (owner = auth.uid());',
  ]);
  expect(oppsett.match(/(grant|revoke)[^;]*public\.observations[^;]*;/g)).toEqual([
    'revoke all on public.trips, public.observations from anon, authenticated;',
    'grant select, insert, update, delete on public.trips, public.observations to authenticated;',
  ]);
});
