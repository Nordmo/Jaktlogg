// Akseptansetester for docs/specs/oppflukt.md.
import { readFileSync, existsSync } from 'node:fs';
import { test, expect, startLocal, startCloud, visLogin, aapneLenke } from '../helpers/oppstart.js';
/* global map, state, window, document, getComputedStyle, innerWidth, indexedDB, Local, DIAG, TRIP_FIELDS, OBS_FIELDS, nf0, nf1, anaData, importBackup, loadLog, nyttTreff, obsTekst, pick, settArk, settFane, setLogMode, setProgress, showLog, tegnLogo, visKartvalg -- globale i siden, brukes inne i page.evaluate */

const TLF = { width: 390, height: 844 }, STOR = { width: 1280, height: 800 };
const forste = page => page.locator('.trip').first();
async function aapneTur(page) {
  await forste(page).click();
  await page.waitForFunction(() => state.view === 'trip' && !!state.T);
  await expect(page.locator('#loading')).toBeHidden({ timeout: 30_000 });
}
const sluttTur = page => page.evaluate(() => settArk('lav', 0));
// Synlig tekst på siden, uten turnavn og notater, som er brukerens egne.
const tekst = page => page.evaluate(() => {
  const ut = [], w = document.createTreeWalker(document.body, 4);
  for (let n = w.nextNode(); n; n = w.nextNode()) { const e = n.parentElement; if (e.closest('script, style, .trip b, .note') || !e.checkVisibility({ visibilityProperty: true })) continue; ut.push(n.textContent); }
  for (const e of document.querySelectorAll('[aria-label], [title], [placeholder]')) if (e.checkVisibility()) ut.push(e.getAttribute('aria-label') || '', e.title, e.getAttribute('placeholder') || '');
  return ut.join('\n');
});

test('AK1: navnet og logoen er Oppflukt på innloggingen, i toppen, i fanen, i metadata og i videoene', async ({ page }) => {
  await page.setViewportSize(STOR);
  await visLogin(page);
  await expect(page).toHaveTitle('Logg inn – Oppflukt');
  await expect(page.getByRole('heading', { name: 'Oppflukt' })).toBeVisible();
  await expect(page.locator('#auth .vinge')).toBeVisible();
  await startLocal(page);
  await expect(page).toHaveTitle('Turer – Oppflukt');
  await expect(page.locator('#brand')).toHaveText('Oppflukt');
  await page.locator('#logMode [data-m=ana]').click();
  await expect(page).toHaveTitle('Analyse – Oppflukt');
  await page.locator('#logMode [data-m=map]').click();
  await aapneTur(page);
  await expect(page).toHaveTitle(/^(?!Turer).+ – Oppflukt$/);
  const html = readFileSync('index.html', 'utf8');
  expect(html).not.toMatch(/Høydespor|HØYDESPOR|>Jaktlogg<|'Jaktlogg'/);
  // Begge videoene tegner logoen med samme funksjon.
  const tegnet = await page.evaluate(() => { const c = document.createElement('canvas').getContext('2d'), ord = [], f = c.fillText.bind(c); c.fillText = (t, ...r) => { ord.push(t); f(t, ...r); }; tegnLogo(c, 10, 60, 40); return ord; });
  expect(tegnet).toEqual(['Oppflukt']);
  expect(html.match(/tegnLogo\(/g).length).toBeGreaterThanOrEqual(3);
});

test('AK2: ikonene og manifestet finnes og publiseres, og hjemskjermen bruker samme lagring som nettleseren', async ({ page, request }) => {
  await visLogin(page);
  const lenker = await page.locator('link[rel=icon], link[rel=apple-touch-icon], link[rel=manifest]').evaluateAll(l => l.map(e => e.href));
  expect(lenker.length).toBeGreaterThanOrEqual(5);
  const man = await (await request.get(lenker.find(l => l.endsWith('.webmanifest')))).json();
  expect([man.name, man.short_name, man.display, man.start_url]).toEqual(['Oppflukt', 'Oppflukt', 'browser', './']);
  for (const url of [...lenker, ...man.icons.map(i => new URL(i.src, page.url()).href)]) expect((await request.get(url)).status(), url).toBe(200);
  const kopi = readFileSync('.github/workflows/check.yml', 'utf8').match(/cp .*_site\/$/m)[0];
  for (const f of ['index.html', 'manifest.webmanifest', 'ikoner']) { expect(kopi).toContain(f); expect(existsSync(f)).toBe(true); }
});

test('AK3: turer og sikkerhetskopier fra før navnebyttet virker (virker som før)', async ({ page }) => {
  await startLocal(page);
  const r = await page.evaluate(async () => {
    const t = await Local.getTrip(state.trips[0].id), o = (await Local.listObs(t.id)).map(x => pick(x, OBS_FIELDS)), id = crypto.randomUUID();
    const gammel = { app: 'hoydespor', format: 1, trips: [{ ...pick(t, TRIP_FIELDS), id, sample: false }], observations: o.map(x => ({ ...x, id: crypto.randomUUID(), trip_id: id, media_path: null })) };
    await importBackup(new File([JSON.stringify(gammel)], 'hoydespor-sikkerhetskopi.json'));
    return { inn: (await Local.listObs(id)).length, forventet: o.length, baser: (await indexedDB.databases()).map(d => d.name), nokler: Object.keys(localStorage).filter(k => /oppflukt/i.test(k)) };
  });
  expect(r.inn).toBe(r.forventet);
  expect(r.baser).toContain('hoydespor-jakt');
  expect(r.nokler).toEqual([]);
});

for (const [navn, vindu] of [['telefon', TLF], ['stor skjerm', STOR]]) test(`AK4: ${navn}: appen sier observasjon om hendelsen og treff bare om skudd, med riktig entall og flertall`, async ({ page }) => {
  await page.setViewportSize(vindu);
  await startLocal(page);
  const feil = async hvor => { const t = await tekst(page); expect(t.match(/.*\b(rype)?treff(et|ene)?\b.*/gi) || [], hvor).toEqual([]); expect(t, hvor).not.toMatch(/(?<![\d,])1 observasjoner\b/); };
  await feil('turlista');
  await page.evaluate(() => setLogMode('ana'));
  await feil('analysen');
  await page.evaluate(() => setLogMode('map'));
  await aapneTur(page);
  await page.evaluate(() => settArk('halv', 0));
  await feil('turen');
  await page.evaluate(() => { settArk('lav', 0); visKartvalg(true); });
  await feil('kartvalgene');
  await page.evaluate(() => { visKartvalg(false); nyttTreff(); });
  await feil('skjemaet');
  expect(await page.evaluate(() => [0, 1, 2].map(obsTekst))).toEqual(['0 observasjoner', '1 observasjon', '2 observasjoner']);
});

test('AK5: «7+» krever et nøyaktig antall, og flere detaljer ligger samlet på telefon', async ({ page }) => {
  await page.setViewportSize(TLF);
  await startLocal(page);
  await aapneTur(page);
  const antall = () => page.evaluate(() => state.pois.length), for0 = await antall();
  await page.evaluate(() => setProgress(.4, true));
  await page.locator('#addPoiBtn').click();
  await expect(page.locator('#tsTittel')).toHaveText('Ny observasjon');
  await expect(page.locator('#tsMer')).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('group', { name: 'Drakt' })).toBeHidden();
  await page.getByRole('group', { name: 'Antall fugler' }).getByRole('button', { name: '7+' }).click();
  await expect(page.locator('#tsAntall')).toBeFocused();
  await expect(page.locator('#tsAntall')).toHaveValue('');
  await page.locator('#tsLagre').click();
  await expect(page.locator('#tsErr')).toHaveText('Skriv hvor mange fugler det var.');
  expect(await antall()).toBe(for0);
  await page.locator('#tsAntall').fill('12');
  await page.locator('#tsMer').click();
  await page.getByRole('group', { name: 'Drakt' }).getByRole('button', { name: 'Hvit' }).click();
  await page.locator('#tsLagre').click();
  await expect.poll(antall).toBe(for0 + 1);
  expect(await page.evaluate(() => state.pois.at(-1)).then(o => [o.count, o.plumage])).toEqual([12, 'hvit']);
});

for (const [navn, vindu] of [['telefon', TLF], ['stor skjerm', STOR]]) test(`AK6: ${navn}: turlista viser samletall, kan sorteres og søkes i, og en tom liste viser veien videre`, async ({ page }) => {
  await page.setViewportSize(vindu);
  await startLocal(page);
  const fasit = await page.evaluate(() => { const r = state.allObs.filter(o => o.kind === 'rype'); return { n: state.trips.length, ryper: nf0.format(r.reduce((s, o) => s + (o.count || 1), 0)), mest: state.trips.map(t => [t.id, r.filter(o => o.trip_id === t.id).length]).sort((a, b) => b[1] - a[1])[0][1] }; });
  const sum = page.locator('#pane-log .sum > div');
  await expect(sum).toHaveCount(3);
  await expect(sum.nth(0)).toContainText('Ryper sett'); await expect(sum.nth(0)).toContainText(fasit.ryper);
  await expect(sum.nth(1)).toContainText('Felt'); await expect(sum.nth(2)).toContainText(/Distanse.*km/);
  await page.locator('#sorter').selectOption({ label: 'Flest observasjoner' });
  await expect(forste(page)).toContainText(`${fasit.mest} observasjon`);
  if (vindu === TLF) await page.getByRole('button', { name: 'Søk i turene' }).click();
  await page.locator('#sok').fill('finnesikke');
  await expect(page.getByText('Ingen turer passer til søket')).toBeVisible();
  if (vindu === TLF) await page.locator('#sokLukk').click(); else await page.locator('#visSok').click();
  await expect(page.locator('.trip')).toHaveCount(fasit.n);
  await page.evaluate(async () => { for (const t of await Local.listTrips()) await Local.deleteTrip(t.id); await loadLog(); });
  await expect(page.getByRole('button', { name: 'Importer tur' })).toBeVisible();
  await page.getByRole('button', { name: 'Prøv med eksempelturer' }).click();
  await expect(page.locator('.trip')).toHaveCount(fasit.n, { timeout: 30_000 });
});

test('AK7: på stor skjerm er «Ny observasjon» hovedknappen, og «Mer» har resten og kan styres med tastatur', async ({ page }) => {
  await page.setViewportSize(STOR);
  await startLocal(page);
  await aapneTur(page);
  await expect(page.locator('#addPoiBtn')).toHaveClass(/primary/);
  await expect(page.locator('#exportBtn')).toBeHidden();
  await page.locator('#merBtn').focus();
  await page.keyboard.press('Enter');
  for (const n of ['Annet punkt', 'Presenter', 'Lag video']) await expect(page.locator('#merMeny').getByRole('button', { name: n })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#merMeny')).toBeHidden();
  await expect(page.locator('#merBtn')).toBeFocused();
  // På telefon kommer tallene og observasjonene før opplysningene om turen, og knappen finnes bare i en tur.
  await page.setViewportSize(TLF);
  await page.evaluate(() => settArk('hel', 0));
  const topp = await page.evaluate(() => ['#turTopp', '#pane-obs', '#pane-tur'].map(s => document.querySelector(s).getBoundingClientRect().top));
  expect(topp).toEqual(topp.slice().sort((a, b) => a - b));
  await sluttTur(page);
  await expect(page.locator('#addPoiBtn')).toBeVisible();
  await page.evaluate(() => { showLog(); settFane('kart'); });
  await expect(page.locator('#addPoiBtn')).toBeHidden();
});

test('AK8: analysen velges fra én knapp på telefon, teller og nullstiller filtre, og viser akse, forklaring og tabell med de samme tallene', async ({ page }) => {
  await page.setViewportSize(TLF);
  await startLocal(page);
  await page.locator('#fane [data-v=analyse]').click();
  await expect(page.locator('#anaVelg')).toHaveText('Terreng / Høyde');
  await expect(page.locator('#anaValg')).toBeHidden();
  await page.locator('#anaVelg').click();
  await expect(page.locator('#anaValg h3')).toHaveText(['Terreng', 'Vær', 'Tid', 'Jakt']);
  await page.locator('#anaValg [data-diag=slope]').click();
  await expect(page.locator('#anaVelg')).toHaveText('Terreng / Helning');
  await expect(page.locator('#anaValg')).toBeHidden();
  await page.locator('#anaFilter').click();
  await page.locator('#anaFiltre [data-f=dog] [data-v=med]').click();
  await expect(page.locator('#anaFilter')).toHaveText('Filtre (1)');
  await page.getByRole('button', { name: 'Nullstill filtre' }).click();
  await expect(page.locator('#anaFilter')).toHaveText('Filtre');
  await page.locator('#anaVelg').click();
  await page.locator('#anaValg [data-diag=ele]').click();
  await expect(page.locator('.ana-akse .enhet')).toHaveText('obs. per time');
  await expect(page.locator('.ana-akse .skala b')).toHaveText(/^Snitt \d/);
  await page.getByText('Slik leser du diagrammet').click();
  await expect(page.getByText(/90\s% konfidensintervall/).first()).toBeVisible();
  await page.getByText('Vis som tabell').click();
  const r = await page.evaluate(() => {
    const rader = DIAG[0].rader(anaData()).map(r => [String(r.n), r.rate == null ? '–' : nf1.format(r.rate)]);
    return { rader, tabell: [...document.querySelectorAll('.ana-tab tbody tr')].map(t => [t.cells[2].textContent, t.cells[3].textContent]), lister: [...document.querySelectorAll('.ana-rad')].length };
  });
  expect(r.tabell).toEqual(r.rader);
  expect(r.lister).toBe(r.rader.length);
});

test('AK9: observasjoner som ligger tett, samles i en gruppe som åpner seg, og flere på samme sted kan velges i en liste', async ({ page }) => {
  await page.setViewportSize(STOR);
  await startLocal(page);
  await page.evaluate(async () => {
    const o = (await Local.listObs(state.trips[0].id)).find(p => p.kind === 'rype');
    for (let i = 0; i < 2; i++) await Local.saveObs({ ...o, id: crypto.randomUUID() }, null);
    await loadLog(); map.stop(); window.__sted = [o.lon, o.lat]; map.jumpTo({ center: window.__sted, zoom: 9 });
  });
  const lag = l => page.evaluate(l => map.queryRenderedFeatures({ layers: [l] }).map(f => f.properties.point_count || f.properties.id), l);
  await expect.poll(async () => (await lag('obs-gruppe')).length).toBeGreaterThan(0);
  expect(await page.evaluate(() => map.queryRenderedFeatures({ layers: ['obs-gruppe'] }).every(f => map.hasImage(`gruppe-${f.properties.point_count}`)))).toBe(true);
  const zoom = () => page.evaluate(() => map.getZoom()), z = await zoom();
  const klikk = async l => { const p = await page.evaluate(l => { const f = map.queryRenderedFeatures({ layers: [l] }), c = document.querySelector('#map').getBoundingClientRect(), m = f.map(f => map.project(f.geometry.coordinates)).sort((a, b) => Math.hypot(a.x - c.width / 2, a.y - c.height / 2) - Math.hypot(b.x - c.width / 2, b.y - c.height / 2))[0]; return [m.x + c.x, m.y + c.y]; }, l); await page.mouse.click(...p); };
  await klikk('obs-gruppe');
  await expect.poll(zoom).toBeGreaterThan(z + 0.8);
  await page.waitForFunction(() => !map.isMoving());
  await page.evaluate(() => map.jumpTo({ center: window.__sted, zoom: 15 }));
  await expect.poll(async () => (await lag('obs-circle')).length).toBeGreaterThanOrEqual(3);
  await klikk('obs-circle');
  await expect(page.locator('#poiCard h3')).toHaveText(/^\d+ observasjoner her$/);
  await page.locator('#poiCard [data-obs]').first().click();
  await expect(page.locator('#poiCard').getByRole('button', { name: 'Åpne turen' })).toBeVisible();
});

const SKY = /supabase\.co/;
const okt = { access_token: 'a.b.c', refresh_token: 'falsk', token_type: 'bearer', expires_in: 3600, user: { id: 'b', email: 'din@epost.no', aud: 'authenticated', role: 'authenticated' } };

test('AK10: innloggingen har e-post, passord, konto og lokal bruk, og sier sant om hvor turene er', async ({ page, context }) => {
  await page.setViewportSize(TLF);
  await visLogin(page);
  const orden = await page.evaluate(() => ['#authNavn', '#lEmail', '#lPw', '#lBtn', '#lGlemt', '#lLocal'].map(s => document.querySelector(s).getBoundingClientRect().top));
  expect(orden).toEqual(orden.slice().sort((a, b) => a - b));
  await expect(page.locator('#auth').getByText('Turene lagres bare i denne nettleseren.')).toBeVisible();
  await expect(page.locator('#lCfg')).toBeHidden();
  // Registreringen er ikke åpen, og det sier appen før noen fyller ut noe.
  await page.getByRole('button', { name: 'Opprett konto' }).click();
  await expect(page.locator('#lInfo')).toHaveText(/^Registreringen er ikke åpen ennå\./);
  await startLocal(page);
  await expect(page.locator('#acctBtn')).toHaveAttribute('aria-label', 'Konto – lokal bruk');
  await aapneTur(page);
  await expect(page.locator('#pane-tur')).toContainText('Bare i denne nettleseren');
  // Innlogget står det hvor turen er lagret.
  const sky = await context.newPage(), tur = await page.evaluate(async () => { const t = await Local.getTrip(state.trip.id); return { ...pick(t, TRIP_FIELDS), owner: 'b', user_id: 'b', sample: undefined }; });
  await startCloud(sky, { bruker: { id: 'b', email: 'din@epost.no' }, rute: route => { const u = route.request().url(); return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(/\/trips/.test(u) ? (/id=eq/.test(u) ? tur : [tur]) : []) }); } });
  await sky.locator('.trip').first().click();
  await expect(sky.locator('#pane-tur')).toContainText('På kontoen din');
  expect(readFileSync('index.html', 'utf8')).not.toMatch(/jaktlaget|tabellen «lag»/);
});

test('AK13: «Glemt passord?» sender en lenke, røper ikke hvem som har konto, og lenken åpner feltet for nytt passord', async ({ page }) => {
  await page.setViewportSize(TLF);
  const kall = [], SENDT = /^Har adressen en konto, får du en e-post med en lenke for å velge nytt passord\./;
  let status = 200;
  await page.route(SKY, async route => {
    const r = route.request(), u = new URL(r.url());
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    kall.push({ hva: `${r.method()} ${u.pathname}`, til: u.searchParams.get('redirect_to'), data: r.postDataJSON() });
    if (/\/recover$/.test(u.pathname) && status !== 200) return route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ code: status === 429 ? 'over_email_send_rate_limit' : 'email_address_not_authorized', msg: 'Email address not authorized' }) });
    return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(/\/user$/.test(u.pathname) ? okt.user : /\/rest\//.test(u.pathname) ? [] : {}) });
  });
  await visLogin(page);
  await page.locator('#lGlemt').click();
  await expect(page.locator('#lErr')).toHaveText('Skriv e-postadressen din først.');
  await expect(page.locator('#lEmail')).toBeFocused();
  expect(kall).toEqual([]);
  await page.locator('#lEmail').fill('din@epost.no');
  await page.locator('#lGlemt').click();
  await expect(page.locator('#lInfo')).toHaveText(SENDT);
  await expect(page.locator('#lErr')).toBeHidden();
  expect(kall).toHaveLength(1);
  expect(kall[0]).toMatchObject({ hva: 'POST /auth/v1/recover', til: new URL('/', page.url()).href, data: { email: 'din@epost.no' } });
  // Disse feilene kommer bare når adressen har en konto, så svaret må være det samme.
  for (status of [429, 400]) {
    await page.locator('#lNy').click();
    await page.locator('#lGlemt').click();
    await expect(page.locator('#lInfo')).toHaveText(SENDT);
    await expect(page.locator('#lErr')).toBeHidden();
  }
  // Lenken i e-posten logger inn og åpner feltet for nytt passord.
  const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url'), exp = Math.floor(Date.now() / 1000) + 3600;
  const token = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: 'b', exp, aud: 'authenticated', role: 'authenticated' })}.falsk`;
  await aapneLenke(page, `access_token=${token}&expires_at=${exp}&expires_in=3600&refresh_token=falsk&token_type=bearer&type=recovery`);
  const d = page.getByRole('dialog', { name: 'Bytt passord' });
  await expect(d).toBeVisible({ timeout: 30_000 });
  expect(page.url()).not.toContain('access_token');
  await page.locator('#pw1').fill('nytt-passord-1'); await page.locator('#pw2').fill('nytt-passord-1');
  await d.getByRole('button', { name: 'Bytt passord' }).click();
  await expect(d).toBeHidden();
  expect(kall.find(k => k.hva === 'PUT /auth/v1/user').data).toMatchObject({ password: 'nytt-passord-1' });
  // En brukt eller gammel lenke sier fra, og gir innloggingen.
  await page.evaluate(() => localStorage.clear());
  await aapneLenke(page, 'error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid');
  await expect(page.locator('#lErr')).toHaveText(/^Lenken er brukt eller for gammel\./, { timeout: 30_000 });
  expect(page.url()).not.toContain('error');
});

test('AK11: en åpen dialog sperrer resten av appen, og fokus går tilbake når den lukkes', async ({ page }) => {
  await page.setViewportSize(STOR);
  await startLocal(page);
  await aapneTur(page);
  await page.locator('.tab[data-tab=tur]').click();
  await page.locator('#editTripBtn').focus();
  await page.keyboard.press('Enter');
  const d = page.getByRole('dialog', { name: 'Rediger turen' });
  await expect(d).toBeVisible();
  expect(await page.evaluate(() => document.querySelector('#app').inert)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(d).toBeHidden();
  expect(await page.evaluate(() => document.querySelector('#app').inert)).toBe(false);
  await expect(page.locator('#editTripBtn')).toBeFocused();
});

for (const tema of ['light', 'dark']) test(`AK12: ${tema === 'light' ? 'lyst' : 'mørkt'}: ingen sidescrolling fra 320 til 1440 px, og valg som ikke er data, er aldri røde`, async ({ page }) => {
  await page.emulateMedia({ colorScheme: tema });
  await startLocal(page);
  for (const [width, height] of [[320, 640], [375, 667], [430, 932], [768, 1024], [1024, 768], [1280, 800], [1440, 900]]) {
    await page.setViewportSize({ width, height });
    for (const m of ['map', 'ana']) {
      await page.evaluate(m => setLogMode(m), m);
      const r = await page.evaluate(() => ({ bred: document.documentElement.scrollWidth - innerWidth, inni: ['#side', '#ana'].map(s => document.querySelector(s)).filter(e => e.checkVisibility()).map(e => e.scrollWidth - e.clientWidth), roede: [...document.querySelectorAll('.seg .on, .chips .on, .cam.on, .bm.on, .ana-valg [aria-pressed=true]')].filter(e => getComputedStyle(e).backgroundColor === getComputedStyle(document.querySelector('.err')).color).map(e => e.textContent) }));
      expect(r.bred, `${width} ${m}`).toBeLessThanOrEqual(0);
      expect(Math.max(0, ...r.inni), `${width} ${m}`).toBeLessThanOrEqual(1);
      expect(r.roede).toEqual([]);
    }
  }
});
