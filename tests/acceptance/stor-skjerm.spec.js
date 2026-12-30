import { test, expect, startCloud, startLocal } from '../helpers/oppstart.js';
import { readFileSync } from 'node:fs';

// Akseptansetester for docs/specs/stor-skjerm.md. Kjører med mus i 1440×900 når ikke annet står, og i 2D som resten.
// Turene er oppdiktede og lages her (TURER), slik at tallene i lista og analysen kan regnes ut på forhånd.
//
// Testene finner elementene med id-ene som finnes i dag (#side, #crumbLog, #playBtn, #scrub, #addPoiBtn, .trip, .poi-row,
// .poi-mk …), med navnene som er avtalt med telefonoppsettet (#treffSkjema, #tsLagre, #tsMer, #tsLukk, #kartBtn, #kartvalg,
// [data-diagram], .flokk), med teksten på knappene, og med disse nye:
//   #sok               søkefeltet
//   #tidslinje         tidslinja, med ett merke [data-id] per treff
//   svg[data-profil]   høydeprofilen, med ett merke [data-treff] per treff
//   [data-rad]         en rad i analysen (en knapp). [data-strek] er streken for usikkerhet
//   #ana [data-treff]  et treff bak den valgte raden
// Det som er valgt, har aria-current="true". Knapper som er valgt av flere, har aria-pressed="true".
/* global location, map, state, store, Local, buildTrack, parseGPX, posAt, sampleAt, tripStatsFrom, loadLog, setProgress, setPlaying, posMarker, tick, window, document, getComputedStyle, innerWidth, innerHeight, requestAnimationFrame */

test.use({ viewport: { width: 1440, height: 900 }, timezoneId: 'Europe/Oslo', locale: 'nb-NO' });
test.setTimeout(120_000);

/* ---------- turer ---------- */
const uuid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
// Et rett spor mot nordøst med jevn stigning. n punkter fordelt på min minutter og km kilometer.
function gpx({ start, min, km, lat = 69.5, lon = 19, ele = [300, 700], puls = true, n = 120 }) {
  const t0 = Date.parse(start), dLat = km / 111.32 * Math.SQRT1_2, dLon = dLat / Math.cos(lat * Math.PI / 180);
  return `<?xml version="1.0"?><gpx version="1.1" creator="test" xmlns="http://www.topografix.com/GPX/1/1" xmlns:x="http://www.garmin.com/xmlschemas/TrackPointExtension/v1"><trk><name>Spor</name><trkseg>${
    Array.from({ length: n }, (_, i) => { const f = i / (n - 1); return `<trkpt lat="${(lat + dLat * f).toFixed(6)}" lon="${(lon + dLon * f).toFixed(6)}"><ele>${(ele[0] + (ele[1] - ele[0]) * f).toFixed(1)}</ele><time>${new Date(t0 + f * min * 60_000).toISOString()}</time>${puls ? `<extensions><x:TrackPointExtension><x:hr>${Math.round(100 + 50 * f)}</x:hr></x:TrackPointExtension></extensions>` : ''}</trkpt>`; }).join('')}</trkseg></trk></gpx>`;
}
const lirype = { species: 'Lirype', habitat: 'vier', outcome: 'ikke', count: 1 };
const TURER = [
  { id: uuid(1), name: 'Kvelvdalen øst', area: 'Kvænangen', fore: 'Pakket snø', start: '2025-10-04T07:00:00Z', min: 240, km: 14, lat: 69.4,
    treff: [{ ...lirype, f: 0.25, note: 'Satt under brattkanten' }, { ...lirype, f: 0.5, outcome: 'traff', shot: 1, count: 3 }] },
  { id: uuid(2), name: 'Storryggen', area: 'Balsfjord', fore: 'Barmark', start: '2025-11-08T08:00:00Z', min: 300, km: 8, lat: 69.6, hund: true, deltakere: 'Kari og Ola', notater: 'Mye vind på toppen',
    treff: [0.7, 0.2, 0.4, 0.55, 0.85].map(f => ({ ...lirype, f })) },
  { id: uuid(3), name: 'Lillefjellet', area: 'Lyngen', fore: 'Barmark', start: '2025-09-10T06:00:00Z', min: 60, km: 3, lat: 69.8, puls: false,
    treff: [{ f: 0.3, species: 'Fjellrype', habitat: 'steinur', outcome: 'bom', count: 2 }, { ...lirype, f: 0.5 }, { ...lirype, f: 0.7 }] },
];
const [KVELV, STOR, LILLE] = TURER;
// Bytter ut alle turene i lokal modus. effort er minutter per klasse (som appen lagrer), og treff kan ha egne felter.
async function fyll(page, turer) {
  await page.evaluate(async turer => {
    for (const t of await Local.listTrips()) await Local.deleteTrip(t.id);
    let nr = 0;
    for (const t of turer) {
      const T = buildTrack(parseGPX(t.gpx)), stat = tripStatsFrom(T, null);
      if (t.utenProfil) stat.track_simple = stat.track_simple.map(p => p.slice(0, 2));
      await Local.saveTrip({ id: t.id, name: t.name, area: t.area || null, participants: t.deltakere || null, with_dog: !!t.hund, dogs: null, bag: 0, notes: t.notater || null, conditions: { fore: t.fore || null, sikt: null }, gpx: t.gpx, effort: t.effort || null, ...stat }, true);
      for (const { f, ...o } of t.treff) {
        const p = posAt(T, f * T.total);
        await Local.saveObs({ id: `10000000-0000-4000-8000-${String(++nr).padStart(12, '0')}`, trip_id: t.id, kind: 'rype', species: null, count: 1, habitat: null, outcome: null, shot: 0, dog_point: false, name: null, note: null, lat: p.lat, lon: p.lon, d: f * T.total, ele: Math.round(sampleAt(T, T.ele, f * T.total)), seen_at: new Date(sampleAt(T, T.time, f * T.total)).toISOString(), include_in_video: true, clip_start: 0, clip_len: 5, ...o }, null);
      }
    }
    await loadLog(false);
  }, turer.map(t => ({ ...t, gpx: gpx(t) })));
  await expect(page.locator('.trip')).toHaveCount(turer.length);
}

/* ---------- oppstart ---------- */
let feil;
test.beforeEach(async ({ page }) => { feil = []; page.on('pageerror', e => feil.push(e.message)); await page.addInitScript(installer); });
test.afterEach(() => { expect(feil, 'JavaScript-feil').toEqual([]); });
async function start(page, turer = TURER) { await startLocal(page); if (turer) await fyll(page, turer); }
async function aapne(page, t) {
  await page.locator(`.trip[data-id="${t.id}"]`).click();
  await expect(page.locator('#side').getByRole('heading', { name: t.name })).toBeVisible();
  await expect(page.locator('#loading')).toBeHidden();
}

/* ---------- hjelpere ---------- */
const knapp = (page, name) => page.getByRole('button', { name, exact: true }).filter({ visible: true });
const gruppe = (page, navn) => page.getByRole('group', { name: navn, exact: true });
const skjema = page => page.locator('#treffSkjema');
const valg = (page, g, tekst) => gruppe(skjema(page), g).getByRole('button', { name: tekst, exact: true });
const ider = loc => loc.evaluateAll(l => l.map(e => e.dataset.id || e.dataset.treff));
const obs = page => page.evaluate(async () => (await store.listObs(state.trip.id)).map(({ media, ...o }) => { void media; return o; }));
const trykket = loc => expect(loc).toHaveAttribute('aria-pressed', 'true');
const ikart = (page, kilde, felt) => page.evaluate(([k, f]) => map.getSource(k)._data.features.map(x => x.properties[f]).sort(), [kilde, felt]);
// Gjør et element i turpanelet synlig, eventuelt ved å bytte fane.
async function naa(page, loc) {
  for (const f of [null, ...await page.locator('#side .tab').all()]) {
    if (f) { if (!await f.isVisible()) continue; await f.click(); }
    if (await loc.first().isVisible()) return;
  }
  throw new Error(`${loc} kan ikke nås fra turpanelet`);
}
async function klikkTidslinje(page, f) {
  const r = await page.locator('#scrub').boundingBox();
  await page.mouse.click(r.x + r.width * f, r.y + r.height / 2);
}

function installer() {
  const M = window.__m = {};
  M.synlig = el => {
    if (!el || !el.isConnected || el.closest('[hidden]')) return false;
    const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none';
  };
  M.navn = el => el.id ? `#${el.id}` : `${el.tagName.toLowerCase()}${[...el.classList].map(c => '.' + c).join('')} «${(el.textContent || el.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 30)}»`;
  // Den delen av en boks som synes, klippet av foreldre med overflow.
  M.klipp = (el, r0) => {
    let r = { l: r0.left, t: r0.top, r: r0.right, b: r0.bottom };
    for (let p = el; p && p !== document.body; p = p.parentElement) {
      const cs = getComputedStyle(p);
      if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') { const q = p.getBoundingClientRect(); r = { l: Math.max(r.l, q.left), t: Math.max(r.t, q.top), r: Math.min(r.r, q.right), b: Math.min(r.b, q.bottom) }; }
    }
    return r.r - r.l >= 1 && r.b - r.t >= 1 ? r : null;
  };
  M.oppsett = () => {
    const b = [...document.querySelectorAll('button, input, select, a[href], [role=slider]')].filter(e => M.synlig(e) && !e.closest('.maplibregl-ctrl-attrib, .poi-mk') && getComputedStyle(e).opacity !== '0').map(e => ({ e, r: M.klipp(e.parentElement, e.getBoundingClientRect()) })).filter(x => x.r), feil = [];
    for (const [i, x] of b.entries()) {
      if (x.r.l < -1 || x.r.r > innerWidth + 1 || x.r.t < -1 || x.r.b > innerHeight + 1) feil.push(`${M.navn(x.e)} ligger utenfor vinduet`);
      for (const y of b.slice(i + 1)) if (!x.e.contains(y.e) && !y.e.contains(x.e) && Math.min(x.r.r, y.r.r) - Math.max(x.r.l, y.r.l) > 1 && Math.min(x.r.b, y.r.b) - Math.max(x.r.t, y.r.t) > 1) feil.push(`${M.navn(x.e)} overlapper ${M.navn(y.e)}`);
    }
    const s = document.querySelector('#side').getBoundingClientRect(), k = document.querySelector('#map').getBoundingClientRect();
    return { feil, knapper: b.length, side: { l: s.left, r: s.right, h: s.height }, kart: { l: k.left, r: k.right, w: k.width, h: k.height }, bredde: document.documentElement.scrollWidth - innerWidth };
  };
  // Tekstbitene (hver linje i hver tekstnode) som synes i områdene.
  M.tekstbiter = omr => {
    const ut = [];
    for (const root of omr.flatMap(o => [...document.querySelectorAll(o)])) {
      const w = document.createTreeWalker(root, 4);
      for (let n = w.nextNode(); n; n = w.nextNode()) {
        const el = n.parentElement;
        if (!n.textContent.trim() || !M.synlig(el) || el.closest('select, option, .maplibregl-ctrl-attrib')) continue;
        const rg = document.createRange(); rg.selectNodeContents(n);
        for (const r0 of rg.getClientRects()) { const r = M.klipp(el, r0); if (r) ut.push({ el, ...r }); }
      }
      for (const el of root.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=file]), select, textarea')) if (M.synlig(el)) ut.push({ el });
    }
    return ut;
  };
  M.skrift = omr => {
    const feil = new Set(), biter = M.tekstbiter(omr);
    for (const { el } of biter) {
      const cs = getComputedStyle(el), fs = parseFloat(cs.fontSize) * (el.ownerSVGElement ? Math.abs(el.getScreenCTM().a) : 1);
      if (!/^["']?Barlow["']?\s*(,|$)/.test(cs.fontFamily)) feil.add(`${M.navn(el)}: ${cs.fontFamily}`);
      if (!['400', '700'].includes(cs.fontWeight)) feil.add(`${M.navn(el)}: vekt ${cs.fontWeight}`);
      if (![14, 16, 20, 28].some(s => Math.abs(s - fs) < 0.05)) feil.add(`${M.navn(el)}: ${fs} px`);
    }
    return { biter: biter.length, feil: [...feil] };
  };
  const farge = s => { const m = s.match(/[\d.]+/g).map(Number); return { r: m[0], g: m[1], b: m[2], a: m[3] ?? 1 }; };
  const over = (f, b) => ({ r: f.r * f.a + b.r * (1 - f.a), g: f.g * f.a + b.g * (1 - f.a), b: f.b * f.a + b.b * (1 - f.a), a: 1 });
  M.lys = c => { const k = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * k(c.r) + 0.7152 * k(c.g) + 0.0722 * k(c.b); };
  M.flate = el => {
    const lag = [];
    for (let p = el; p; p = p.parentElement) { const c = farge(getComputedStyle(p).backgroundColor); if (c.a > 0) lag.push(c); if (c.a === 1) return lag.reduceRight((b, f) => over(f, b)); }
    return null;
  };
  M.panelLys = () => M.lys(M.flate(document.querySelector('#side')));
  M.kontrast = omr => {
    const feil = new Set();
    for (const { el } of M.tekstbiter(omr)) {
      if (el.closest('[disabled], .poi-mk')) continue;
      const b = M.flate(el);
      if (!b) { feil.add(`${M.navn(el)}: står ikke på en tett flate`); continue; }
      const cs = getComputedStyle(el), f = over(farge(el.ownerSVGElement ? cs.fill : cs.color), b), x = M.lys(f), y = M.lys(b), k = (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
      if (k < 4.5) feil.add(`${M.navn(el)}: ${k.toFixed(1)}:1`);
    }
    return [...feil];
  };
  // Formen, fargen og tallet i et merke tegnet som SVG.
  M.merke = el => {
    const s = el && [...el.querySelectorAll('svg circle, svg path, svg polygon, svg rect')].find(e => getComputedStyle(e).fill.startsWith('rgb')); if (!s) return null;
    const rod = c => c.r - Math.max(c.g, c.b) > 90, tone = c => rod(c) ? 'rød' : M.lys(c) < 0.1 ? 'mørk' : M.lys(c) > 0.9 ? 'hvit' : 'grå', cs = getComputedStyle(s);
    return { form: s.tagName === 'circle' ? 'sirkel' : s.tagName === 'rect' ? 'firkant' : 'rombe', farge: tone(farge(cs.fill)), kant: cs.stroke.startsWith('rgb') ? tone(farge(cs.stroke)) : null };
  };
  // Et punkt på ruten som ligger fritt i kartet, og hvor langt ut på ruten det er.
  M.kartpunkt = (fra, til) => {
    const T = state.T, r = map.getContainer().getBoundingClientRect();
    for (let i = Math.round(fra * T.n); i < til * T.n; i++) {
      const q = map.project([T.pts[i].lon, T.pts[i].lat]), x = r.left + q.x, y = r.top + q.y;
      if ([-10, 0, 10].every(dx => [-10, 0, 10].every(dy => { const h = document.elementFromPoint(x + dx, y + dy); return h && h.classList.contains('maplibregl-canvas'); }))) return { x, y, f: T.cum[i] / T.total };
    }
    return null;
  };
}

/* ---------- oppsett og turliste ---------- */
test('AK1: panelet står til venstre og kartet til høyre i alle vinduene, uten sidelengs rulling eller knapper som overlapper', async ({ page }) => {
  await start(page);
  const sjekk = async hvor => {
    for (const [width, height] of [[1024, 768], [820, 600], [1440, 900]]) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(400);
      const o = await page.evaluate(() => window.__m.oppsett()), navn = `${hvor} i ${width}×${height}`;
      expect(o.side.l, navn).toBeLessThanOrEqual(1);
      expect(o.side.h, `panelet er lavt: ${navn}`).toBeGreaterThan(height * 0.6);
      expect(o.kart.l, `kartet ligger bak panelet: ${navn}`).toBeGreaterThanOrEqual(o.side.r - 1);
      expect(o.kart.r, navn).toBeGreaterThanOrEqual(width - 1);
      expect(o.kart.w, navn).toBeGreaterThan(width * 0.5);
      expect(o.bredde, `sidelengs rulling: ${navn}`).toBeLessThanOrEqual(0);
      expect(o.knapper, navn).toBeGreaterThan(8);
      expect(o.feil, navn).toEqual([]);
      if (hvor === 'turen' && width === 1440) { expect(o.kart.w).toBeGreaterThanOrEqual(1050); expect(o.kart.h).toBeGreaterThanOrEqual(680); }
    }
  };
  await sjekk('turlista');
  await aapne(page, STOR);
  await sjekk('turen');
});

test('AK2: søket treffer navn, område, føre, notat, miljø og art og styrer sporene i kartet, og lista kan sorteres', async ({ page }) => {
  await start(page);
  const sok = page.locator('#sok');
  expect((await sok.boundingBox()).y, 'søkefeltet står ikke øverst').toBeLessThan(80);
  for (const [tekst, fasit] of [['lillefj', [LILLE]], ['KVÆNANGEN', [KVELV]], ['pakket snø', [KVELV]], ['brattkanten', [KVELV]], ['steinur', [LILLE]], ['fjellrype', [LILLE]], ['barmark', [STOR, LILLE]]]) {
    await sok.fill(tekst);
    await expect.poll(() => ider(page.locator('.trip')), `søk etter «${tekst}»`).toEqual(fasit.map(t => t.id));
    await expect.poll(() => ikart(page, 'all-tracks', 'tid'), `sporene i kartet ved «${tekst}»`).toEqual(fasit.map(t => t.id).sort());
  }
  await sok.fill('finnes ikke i loggen');
  await expect(page.locator('.trip')).toHaveCount(0);
  await expect(page.locator('#pane-log').getByText(/ingen turer/i)).toBeVisible();
  await knapp(page, 'Vis alle turer').click();
  await expect(page.locator('.trip')).toHaveCount(3);
  await expect(sok).toHaveValue('');
  await expect.poll(async () => (await ikart(page, 'all-tracks', 'tid')).length).toBe(3);
  const sorter = page.getByRole('combobox', { name: /sorter/i });
  for (const [label, fasit] of [['Flest observasjoner', [STOR, LILLE, KVELV]], ['Observasjoner per time', [LILLE, STOR, KVELV]], ['Lengst', [KVELV, STOR, LILLE]], ['Nyeste', [STOR, KVELV, LILLE]]]) {
    await sorter.selectOption({ label });
    await expect.poll(() => ider(page.locator('.trip')), label).toEqual(fasit.map(t => t.id));
  }
});

test('AK3: radene viser navn, dato, treff, felt, kilometer og høydeprofil med treff, og turer uten profil virker', async ({ page }) => {
  await start(page, [{ ...KVELV, utenProfil: true }, STOR]);
  const rad = t => page.locator(`.trip[data-id="${t.id}"]`), profil = t => rad(t).locator('svg[data-profil]');
  for (const tekst of [KVELV.name, /4\. okt/, /\b2 observasjoner/, /\b1 felt/, /\b14(,\d)? km/]) await expect(rad(KVELV)).toContainText(tekst);
  await expect(profil(STOR)).toBeVisible();
  await expect(profil(STOR).locator('[data-treff]')).toHaveCount(5);
  await expect(profil(KVELV)).toHaveCount(0);
  // Eieren åpner en eldre tur: profilen lagres, og raden viser den.
  await aapne(page, KVELV);
  const lagret = id => page.evaluate(async id => (await store.getTrip(id)).track_simple, id);
  await expect.poll(async () => (await lagret(KVELV.id)).every(p => p.length === 3), { timeout: 20_000 }).toBe(true);
  const hoyder = (await lagret(KVELV.id)).map(p => p[2]);
  expect(hoyder.at(0)).toBeCloseTo(300, -1);
  expect(hoyder.at(-1)).toBeCloseTo(700, -1);
  await page.locator('#crumbLog').click();
  await expect(profil(KVELV).locator('[data-treff]')).toHaveCount(2);
  // En ny tur får profilen når den legges inn.
  await page.locator('#gpxInput').setInputFiles({ name: 'ny.gpx', mimeType: 'application/gpx+xml', buffer: Buffer.from(gpx({ start: '2025-11-20T08:00:00Z', min: 90, km: 5 })) });
  await page.locator('#tName').fill('Ny tur fra fil');
  await page.locator('#tSave').click();
  await expect(page.locator('#tripModal')).toBeHidden({ timeout: 20_000 });
  expect(await page.evaluate(async () => (await store.listTrips()).find(t => t.name === 'Ny tur fra fil').track_simple.every(p => p.length === 3))).toBe(true);
});

test('AK4: en tur har egen adresse som virker med tilbake, frem og ny lasting, og en ukjent adresse gir turlista med en melding', async ({ page }) => {
  const sky = lagSky([structuredClone(MIN), structuredClone(ANDRES)]);
  await startCloud(page, sky);
  const tittel = t => page.locator('#side').getByRole('heading', { name: t.name });
  await page.locator(`.trip[data-id="${MIN.id}"]`).click();
  await expect(tittel(MIN)).toBeVisible();
  await expect.poll(() => page.evaluate(() => location.hash)).toBe(`#tur=${MIN.id}`);
  await page.goBack();
  await expect(page.locator('.trip')).toHaveCount(2);
  await expect(page.locator('.trip').first()).toBeVisible();
  await page.goForward();
  await expect(tittel(MIN)).toBeVisible();
  await page.reload();
  await expect(tittel(MIN)).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('#playBtn')).toBeVisible();
  // En tur som ikke finnes, og en RLS skjuler, gir samme svar fra databasen: ingen rader.
  for (const nyLasting of [false, true]) {
    if (nyLasting) await page.evaluate(id => { window.history.replaceState(null, '', `#tur=${id}`); location.reload(); }, uuid(999));
    else await page.evaluate(id => { location.hash = `#tur=${id}`; }, uuid(999));
    await expect(page.locator('.trip').first()).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('#toast')).toContainText(/fant ikke turen|finnes ikke|ikke tilgang/i);
    await expect.poll(() => page.evaluate(() => location.hash)).not.toContain('tur=');
    await page.evaluate(() => { document.querySelector('#toast').hidden = true; });
  }
});

/* ---------- turen ---------- */
test('AK5: turpanelet viser tallene og treffene i rekkefølge, et klikk velger treffet alle steder, og alt om turen kan nås', async ({ page }) => {
  await start(page);
  await aapne(page, STOR);
  const side = page.locator('#side');
  await expect(side).toContainText(/8\. nov/);
  const tekst = (await side.innerText()).replace(/\s+/g, ' ');
  // Fem treff på fem timer. Tallet kan stå før eller etter navnet sitt.
  for (const [navn, tall] of [['observasjoner', '5'], ['ryper sett', '5'], ['felt', '0'], ['observasjoner per time', '1,0']]) expect(tekst).toMatch(new RegExp(`(${tall} ${navn})|(${navn}:? ${tall})`, 'i'));
  const rader = page.locator('#side .poi-row'), rekke = (await obs(page)).sort((a, b) => a.d - b.d).map(o => o.id);
  await expect(rader.first()).toBeVisible();
  expect(await ider(rader)).toEqual(rekke);
  const valgt = async id => { for (const s of ['#side .poi-row', '#tidslinje', '.poi-mk']) await expect(page.locator(s === '#tidslinje' ? `${s} [data-id="${id}"]` : `${s}[data-id="${id}"]`), s).toHaveAttribute('aria-current', 'true'); await expect(page.locator('#side .poi-row[aria-current="true"]')).toHaveCount(1); };
  await rader.nth(1).click();
  await valgt(rekke[1]);
  await rader.nth(3).click();
  await valgt(rekke[3]);
  // Alt som finnes om turen i dag.
  for (const t of [/Vær/, /Barmark/, /Kari og Ola/, /Mye vind på toppen/, /Høydemeter/i]) await naa(page, side.getByText(t));
  await naa(page, page.locator('#editTripBtn'));
  await page.locator('#editTripBtn').click();
  await expect(page.locator('#tDelete')).toBeVisible();
  await page.locator('#tripModal [data-close]').first().click();
  // Storryggen er nyest. «Eldre» går til Kvelvdalen og Lillefjellet.
  await expect(knapp(page, 'Nyere')).toBeDisabled();
  await knapp(page, 'Eldre').click();
  await expect(side.getByRole('heading', { name: KVELV.name })).toBeVisible();
  await knapp(page, 'Eldre').click();
  await expect(side.getByRole('heading', { name: LILLE.name })).toBeVisible();
  await expect(knapp(page, 'Eldre')).toBeDisabled();
  await knapp(page, 'Nyere').click();
  await expect(side.getByRole('heading', { name: KVELV.name })).toBeVisible();
});

test('AK6: én tidslinje viser høydeprofilen med treffene, og klikk, drag og piltaster flytter markøren', async ({ page }) => {
  await start(page);
  await aapne(page, STOR);
  const tl = page.locator('#tidslinje'), scrub = tl.locator('#scrub'), kurve = gruppe(tl, 'Kurve');
  await expect(tl).toBeVisible();
  await expect(tl.locator('[data-id]')).toHaveCount(5);
  await expect(page.locator('#charts')).toBeHidden();
  const p = () => page.evaluate(() => state.progress), iKartet = () => page.evaluate(() => { const m = posMarker.getLngLat(), q = posAt(state.T, state.progress * state.T.total); return Math.hypot(m.lat - q.lat, m.lng - q.lon); });
  // Et treff står der det skal på tidslinja.
  const r = await scrub.boundingBox(), forste = (await obs(page)).sort((a, b) => a.d - b.d)[0], m = await tl.locator(`[data-id="${forste.id}"]`).boundingBox();
  expect(Math.abs(m.x + m.width / 2 - (r.x + r.width * 0.2)), 'merket for treffet står feil').toBeLessThan(6);
  await klikkTidslinje(page, 0.3);
  expect(await p()).toBeCloseTo(0.3, 2);
  expect(await iKartet()).toBeLessThan(1e-6);
  await page.mouse.move(r.x + r.width * 0.3, r.y + r.height / 2);
  await page.mouse.down();
  await page.mouse.move(r.x + r.width * 0.6, r.y + r.height / 2, { steps: 5 });
  await page.mouse.up();
  expect(await p()).toBeCloseTo(0.6, 2);
  await scrub.focus();
  await page.keyboard.press('ArrowRight');
  expect(await p()).toBeGreaterThan(0.6);
  const etter = await p();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  expect(await p()).toBeLessThan(etter);
  // Kurven oppå profilen skifter.
  await trykket(kurve.getByRole('button', { name: 'Høyde', exact: true }));
  await page.mouse.move(5, 5);
  const bilder = [await scrub.screenshot()];
  for (const k of ['Fart', 'Puls']) {
    const b = kurve.getByRole('button', { name: k, exact: true });
    await b.click();
    await trykket(b);
    await page.mouse.move(5, 5);
    bilder.push(await scrub.screenshot());
  }
  expect(new Set(bilder.map(b => b.toString('base64'))).size, 'kurven er lik for to av valgene').toBe(3);
  // Lillefjellet er gått uten pulsbelte.
  await page.locator('#crumbLog').click();
  await aapne(page, LILLE);
  await expect(kurve.getByRole('button', { name: 'Puls', exact: true })).toBeDisabled();
  await expect(kurve.getByRole('button', { name: 'Fart', exact: true })).toBeEnabled();
});

test('AK7: kamera, kartlag og 2D/3D velges i kartet, de andre kameraene finnes bare i presentasjonen, og kildehenvisningen synes', async ({ page }) => {
  await start(page);
  const kilde = hvor => expect.poll(() => page.evaluate(() => {
    const a = document.querySelector('.maplibregl-ctrl-attrib'), t = a.querySelector('.maplibregl-ctrl-attrib-inner'), r = t.getBoundingClientRect();
    return { tekst: window.__m.synlig(t) && /©/.test(t.innerText), dekket: [0.02, 0.5, 0.98].filter(f => { const h = document.elementFromPoint(r.left + r.width * f, r.top + r.height / 2); return !h || !a.contains(h); }).length };
  }), hvor).toEqual({ tekst: true, dekket: 0 });
  await kilde('turlista');
  await aapne(page, STOR);
  await kilde('turen');
  const stage = page.locator('#stage'), i = (g, n) => gruppe(stage, g).getByRole('button', { name: n, exact: true });
  await trykket(i('Kamera', 'Hele turen'));
  await page.waitForTimeout(300);
  await page.waitForFunction(() => !map.isMoving()); // kameraet flyr til turen
  await klikkTidslinje(page, 0.3);
  const zoom = () => page.evaluate(() => map.getZoom()), hele = await zoom();
  await i('Kamera', 'Følg sporet').click();
  await trykket(i('Kamera', 'Følg sporet'));
  await expect.poll(async () => await zoom() - hele, { timeout: 15_000 }).toBeGreaterThan(1);
  await expect.poll(() => page.evaluate(() => { const c = map.getContainer().getBoundingClientRect(), q = map.project(posMarker.getLngLat()); return q.x > 0 && q.y > 0 && q.x < c.width && q.y < c.height; })).toBe(true);
  await i('Kamera', 'Hele turen').click();
  await expect.poll(async () => Math.abs(await zoom() - hele), { timeout: 15_000 }).toBeLessThan(0.3);
  const lag = () => page.evaluate(() => ['sat', 'topo'].map(l => map.getLayoutProperty(l, 'visibility') || 'visible'));
  await i('Kartlag', 'Kart').click();
  await trykket(i('Kartlag', 'Kart'));
  expect(await lag()).toEqual(['none', 'visible']);
  await i('Kartlag', 'Flyfoto').click();
  expect(await lag()).toEqual(['visible', 'none']);
  await i('Terreng', '3D').click();
  await trykket(i('Terreng', '3D'));
  await page.waitForFunction(() => !!map.getTerrain());
  await i('Terreng', '2D').click();
  await page.waitForFunction(() => !map.getTerrain());
  // Resten av valgene for kart og lys.
  await page.locator('#kartBtn').click();
  for (const t of ['OpenTopoMap', 'Midnattssol', 'Polarnatt', 'Høydeforsterkning', 'Relieffskygge', 'Ryper fra andre turer', 'Farge på ruten']) await expect(page.locator('#kartvalg').getByText(t, { exact: true }), t).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#kartvalg')).toBeHidden();
  for (const n of ['Drone', 'Fra siden', 'Bane rundt']) await expect(page.getByRole('button', { name: n }).filter({ visible: true }), n).toHaveCount(0);
  await page.locator('#merBtn').click();
  await page.locator('#presentBtn').click();
  for (const n of ['Drone', 'Fra siden', 'Bane rundt']) await expect(page.getByRole('button', { name: n }).filter({ visible: true }), n).toHaveCount(1);
  await page.locator('#exitPresent').click();
  await expect(page.getByRole('button', { name: 'Drone' }).filter({ visible: true })).toHaveCount(0);
});

/* ---------- rypetreff ---------- */
// Klokkeslettet midt på en strekning: sporet har jevn fart, så andelen av avstanden er andelen av tiden.
const tidVed = (t, f) => Date.parse(t.start) + f * t.min * 60_000;

test('AK8: «Nytt treff» åpner skjemaet i panelet ved siden av kartet, tidslinja flytter stedet, og de samme feltene lagres som i dag', async ({ page }) => {
  await start(page);
  await aapne(page, STOR);
  await klikkTidslinje(page, 0.3);
  const for0 = (await obs(page)).map(o => o.id), kart = await page.locator('#map').boundingBox();
  await expect(page.locator('#addPoiBtn')).toHaveText('Ny observasjon');
  await page.locator('#addPoiBtn').click();
  await expect(skjema(page)).toBeVisible();
  const [f, s, k] = [await skjema(page).boundingBox(), await page.locator('#side').boundingBox(), await page.locator('#map').boundingBox()];
  expect(k, 'kartet endret størrelse').toEqual(kart);
  expect(f.x + f.width, 'skjemaet dekker kartet').toBeLessThanOrEqual(k.x + 1);
  expect(f.x).toBeGreaterThanOrEqual(s.x - 1);
  await expect(page.locator('#tsFlytt')).toBeHidden();
  await klikkTidslinje(page, 0.6);
  await valg(page, 'Antall fugler', '3').click();
  await valg(page, 'Skudd', 'Traff').click();
  await skjema(page).getByLabel('Antall felt').fill('2');
  await valg(page, 'Art', 'Fjellrype').click();
  await valg(page, 'Hvor satt de?', 'Steinur').click();
  await skjema(page).getByLabel('Hunden tok stand').check();
  await page.locator('#tsMer').click();
  for (const felt of ['Klokkeslett', 'Bilde eller video']) await expect(skjema(page).getByLabel(felt), felt).toBeVisible();
  await skjema(page).getByLabel('Notat').fill('Lettet mot vinden');
  await skjema(page).getByLabel('Ta med i video').uncheck();
  await page.locator('#tsLagre').click();
  await expect(skjema(page)).toBeHidden();
  const ny = (await obs(page)).filter(o => !for0.includes(o.id));
  expect(ny).toHaveLength(1);
  expect(ny[0]).toMatchObject({ trip_id: STOR.id, kind: 'rype', count: 3, outcome: 'traff', shot: 2, species: 'Fjellrype', habitat: 'steinur', dog_point: true, note: 'Lettet mot vinden', include_in_video: false, clip_start: 0, clip_len: 5, name: null });
  const T = await page.evaluate(() => state.T.total);
  expect(ny[0].d / T, 'treffet står ikke der det ble flyttet').toBeCloseTo(0.6, 2);
  expect(ny[0].ele, 'høyden').toBeCloseTo(300 + 400 * ny[0].d / T, -1);
  expect(Math.abs(Date.parse(ny[0].seen_at) - tidVed(STOR, ny[0].d / T)), 'klokkeslettet følger ikke stedet').toBeLessThan(120_000);
  await expect(page.locator(`#side .poi-row[data-id="${ny[0].id}"]`)).toBeVisible();
});

test('AK8: et klikk på ruten i kartet flytter et nytt treff, og et treff som er lagret eller kommer fra klokka, beholder klokkeslettet', async ({ page }) => {
  await start(page, [{ ...STOR, treff: [{ ...lirype, f: 0.2 }, { f: 0.4 }] }]);
  await aapne(page, STOR);
  await page.waitForTimeout(300);
  await page.waitForFunction(() => !map.isMoving()); // kameraet flyr til turen
  const T = await page.evaluate(() => state.T.total), for0 = (await obs(page)).sort((a, b) => a.d - b.d);
  const klikkRuten = async (fra, til) => { const p = await page.evaluate(([a, b]) => window.__m.kartpunkt(a, b), [fra, til]); expect(p, 'fant ikke et ledig punkt på ruten').toBeTruthy(); await page.mouse.click(p.x, p.y); return p.f; };
  await page.locator('#addPoiBtn').click();
  await expect(skjema(page)).toBeVisible();
  const f = await klikkRuten(0.55, 0.75);
  await expect(skjema(page)).toBeVisible();
  await valg(page, 'Art', 'Lirype').click();
  await page.locator('#tsLagre').click();
  await expect(skjema(page)).toBeHidden();
  const ny = (await obs(page)).find(o => !for0.some(g => g.id === o.id));
  expect(ny.d / T).toBeCloseTo(f, 1);
  expect(Math.abs(Date.parse(ny.seen_at) - tidVed(STOR, ny.d / T))).toBeLessThan(120_000);
  // Det første treffet er lagret med detaljer, det andre er fra klokka og mangler dem.
  for (const [i, aapneSkjema] of [[0, async () => { await page.locator(`#side .poi-row[data-id="${for0[0].id}"]`).click(); await knapp(page, 'Rediger').click(); }], [1, async () => { await page.getByRole('button', { name: /^Fyll ut/ }).filter({ visible: true }).first().click(); }]]) {
    await aapneSkjema();
    await expect(skjema(page)).toBeVisible();
    await klikkTidslinje(page, 0.9);
    await valg(page, 'Art', 'Fjellrype').click();
    await page.locator('#tsLagre').click();
    await expect(skjema(page)).toBeHidden();
    const o = (await obs(page)).find(o => o.id === for0[i].id);
    expect(o.species).toBe('Fjellrype');
    expect(o.d / T, 'stedet ble ikke flyttet').toBeCloseTo(0.9, 2);
    expect(o.seen_at, 'klokkeslettet ble endret').toBe(for0[i].seen_at);
  }
});

test('AK8: «Avbryt» og Escape endrer ingenting, og appen spør før endringer forkastes', async ({ page }) => {
  await start(page);
  await aapne(page, STOR);
  const for0 = await obs(page), sporsmaal = page.getByRole('alertdialog');
  const aapneNytt = async () => { await page.locator('#addPoiBtn').click(); await expect(skjema(page)).toBeVisible(); };
  // Uten endringer lukkes skjemaet med en gang.
  await aapneNytt();
  await expect(page.locator('#tsLukk')).toHaveText('Avbryt');
  await page.locator('#tsLukk').click();
  await expect(skjema(page)).toBeHidden();
  await aapneNytt();
  await page.keyboard.press('Escape');
  await expect(skjema(page)).toBeHidden();
  await expect(sporsmaal).toBeHidden();
  // Med endringer spør appen, både ved Escape, «Avbryt» og når en går til turlista.
  await page.locator('#side .poi-row').first().click();
  await knapp(page, 'Rediger').click();
  await valg(page, 'Art', 'Fjellrype').click();
  for (const lukk of [() => page.keyboard.press('Escape'), () => page.locator('#tsLukk').click(), () => page.goBack()]) {
    await lukk();
    await expect(sporsmaal).toBeVisible();
    await sporsmaal.getByRole('button', { name: 'Fortsett' }).click();
    await expect(sporsmaal).toBeHidden();
    await expect(skjema(page)).toBeVisible();
    await trykket(valg(page, 'Art', 'Fjellrype'));
  }
  await page.keyboard.press('Escape');
  await sporsmaal.getByRole('button', { name: 'Forkast' }).click();
  await expect(skjema(page)).toBeHidden();
  expect(await obs(page)).toEqual(for0);
});

test('AK9: fem treff fra klokka fylles ut med høyst 21 klikk fra én knapp', async ({ page }) => {
  await start(page, [{ ...STOR, treff: [0.1, 0.3, 0.5, 0.7, 0.9].map(f => ({ f })) }]);
  await aapne(page, STOR);
  await expect(page.locator('#side')).toContainText(/\b5 observasjoner mangler/i);
  const fyllUt = page.getByRole('button', { name: /^Fyll ut/ }).filter({ visible: true });
  await expect(fyllUt).toHaveCount(1);
  let klikk = 0;
  const k = async loc => { klikk++; await loc.click(); };
  await k(fyllUt);
  const rekke = (await obs(page)).sort((a, b) => a.d - b.d);
  for (const [i, o] of rekke.entries()) {
    await expect(skjema(page)).toBeVisible();
    await expect.poll(() => page.evaluate(() => state.progress), 'markøren står ikke ved treffet').toBeCloseTo(o.d / await page.evaluate(() => state.T.total), 2);
    await expect(valg(page, 'Art', 'Lirype'), 'valget fra forrige treff henger igjen').toHaveAttribute('aria-pressed', 'false');
    await k(valg(page, 'Art', 'Lirype'));
    await k(valg(page, 'Skudd', 'Bom'));
    await k(valg(page, 'Hvor satt de?', 'Myr'));
    await expect(page.locator('#tsLagre')).toHaveText(i < 4 ? 'Lagre og neste' : 'Lagre');
    await k(page.locator('#tsLagre'));
    await expect.poll(async () => (await obs(page)).filter(x => x.species).length).toBe(i + 1);
  }
  await expect(skjema(page)).toBeHidden();
  expect(klikk).toBeLessThanOrEqual(21);
  expect((await obs(page)).sort((a, b) => a.d - b.d).map(o => [o.id, o.species, o.outcome, o.habitat, o.seen_at])).toEqual(rekke.map(o => [o.id, 'Lirype', 'bom', 'myr', o.seen_at]));
  await expect(page.locator('#side')).not.toContainText(/mangler/i);
});

/* ---------- analysen ---------- */
// Tid og treff per høydelag: [høydelag, minutter, treff]. Treffene ligger på hver sin høyde, uavhengig av sporet.
const analyseTur = lag => ({ ...STOR, effort: { v: 2, min: lag.reduce((s, l) => s + l[1], 0), ele: Object.fromEntries(lag.map(([h, min]) => [h, min])), hour: {}, wind: {}, temp: {}, asp: null, slope: null }, treff: lag.flatMap(([h, , n]) => Array.from({ length: n }, () => ({ ...lirype, f: 0.5, ele: h + 50 }))) });
async function analyse(page, lag) {
  await fyll(page, [analyseTur(lag)]);
  await knapp(page, 'Analyse').click();
  const ana = page.locator('#ana'), hoyde = gruppe(ana, 'Diagram').getByRole('button', { name: /^Høyde/ });
  await expect(ana).toBeVisible();
  await hoyde.click();
  await trykket(hoyde);
  const diagram = ana.locator('[data-diagram]').filter({ visible: true });
  await expect(diagram).toHaveCount(1);
  return { ana, svar: (await diagram.locator('h2').innerText()).trim(), rad: h => diagram.locator(`button[data-rad="${h}"]`) };
}

test('AK10: analysen svarer i overskriften, viser usikkerheten og sier bare fra om forskjell når streken for den beste raden ligger over snittet', async ({ page }) => {
  await startLocal(page);
  const INGEN = /ingen tydelig forskjell/i;
  // 30 treff på ti timer mot 3 på ti timer. 90 % av en Poisson-fordeling med 30 treff er 21,6 til 40,7, altså 2,2 til 4,1 per time.
  let a = await analyse(page, [[300, 600, 30], [400, 600, 3], [500, 10, 2]]);
  expect(a.svar).not.toMatch(INGEN);
  expect(a.svar, 'svaret sier ikke hvilket høydelag').toContain('300');
  await expect(a.rad(300)).toContainText('3,0');
  await expect(a.rad(300)).toContainText('30 obs.');
  await expect(a.rad(300)).toContainText(/\b10(,0)? t\b/);
  const usikkert = async h => (await a.rad(h).getAttribute('aria-label')).match(/mellom (\d+,\d) og (\d+,\d)/).slice(1).map(s => +s.replace(',', '.'));
  const [lav, hoy] = await usikkert(300), [lav4, hoy4] = await usikkert(400);
  expect(Math.abs(lav - 2.2)).toBeLessThanOrEqual(0.15);
  expect(Math.abs(hoy - 4.1)).toBeLessThanOrEqual(0.15);
  expect(Math.abs(lav4 - 0.1)).toBeLessThanOrEqual(0.15);
  expect(Math.abs(hoy4 - 0.8)).toBeLessThanOrEqual(0.15);
  // Strekene er tegnet i samme målestokk som tallene.
  const strek = async h => { const b = await a.rad(h).locator('[data-strek]').boundingBox(); return { x: b.x, w: b.width }; };
  const s3 = await strek(300), s4 = await strek(400), px = s3.w / (hoy - lav);
  expect(Math.abs((s3.x - s4.x) - (lav - lav4) * px), 'strekene har ulik målestokk').toBeLessThan(px * 0.2);
  // Ti minutter er for lite tid til et tall.
  await expect(a.rad(500)).toContainText('2 obs.');
  await expect(a.rad(500)).not.toContainText(/\d,\d/);
  await expect(a.rad(500).locator('[data-strek]')).toHaveCount(0);
  await expect(a.ana.getByText(/tilfeldig/).first(), 'under 50 treff').toBeVisible();
  // Nesten like rader, og en rad med høy verdi men bare to treff.
  for (const lag of [[[300, 600, 10], [400, 600, 8]], [[300, 20, 2], [400, 1200, 3]]]) {
    await knapp(page, 'Turer').click();
    a = await analyse(page, lag);
    expect(a.svar, JSON.stringify(lag)).toMatch(INGEN);
  }
  await knapp(page, 'Turer').click();
  a = await analyse(page, [[300, 600, 50], [400, 600, 10]]);
  expect(a.svar).not.toMatch(INGEN);
  await expect(a.ana.getByText(/tilfeldig/)).toHaveCount(0);
  // Et annet valg gir et annet svar.
  await gruppe(a.ana, 'Diagram').getByRole('button', { name: /^Miljø/ }).click();
  await expect(a.ana.locator('[data-diagram]').filter({ visible: true }).locator('h2')).not.toHaveText(a.svar);
});

test('AK11: en rad viser treffene bak tallet, de kan vises i kartet og turlista, og CSV-fila er som før', async ({ page }) => {
  const e = ele => ({ ...lirype, f: 0.5, ele });
  const effort = (min, ele) => ({ v: 2, min, ele, hour: {}, wind: {}, temp: {}, asp: null, slope: null });
  await start(page, [{ ...KVELV, effort: effort(240, { 300: 120, 400: 120 }), treff: [e(350), e(360), e(450)] }, { ...STOR, effort: effort(300, { 400: 150, 500: 150 }), treff: [e(420), e(550)] }, { ...LILLE, effort: effort(60, { 300: 60 }), treff: [{ ...e(380), species: 'Fjellrype', count: 4, outcome: 'traff', shot: 2, dog_point: true, note: 'To; "ble" igjen', seen_at: '2025-09-10T06:31:30Z' }] }]);
  await knapp(page, 'Analyse').click();
  const ana = page.locator('#ana');
  await gruppe(ana, 'Diagram').getByRole('button', { name: /^Høyde/ }).click();
  await ana.locator('button[data-rad="300"]').click();
  const alle = await page.evaluate(() => state.allObs.map(o => ({ id: o.id, ele: o.ele, tur: o.trip_id }))), bak = alle.filter(o => o.ele >= 300 && o.ele < 400);
  await expect(ana.locator('[data-treff]')).toHaveCount(3);
  expect((await ider(ana.locator('[data-treff]'))).sort()).toEqual(bak.map(o => o.id).sort());
  const last = page.waitForEvent('download');
  await page.locator('#csvBtn').click();
  const linjer = readFileSync(await (await last).path(), 'utf8').split('\r\n');
  expect(linjer[0]).toBe('\ufeffdato;klokkeslett;sesong;tur;omrade;art;antall;gruppe;miljo;utfall;felt;hund_pa_tur;stand;hoyde_moh;helning_grader;eksposisjon;temp_c;vind_ms;vindretning;nedbor_dognet_for_mm;nysno_dognet_for_cm;vind_dognet_for_ms;vindretning_dognet_for;lat;lon;notat');
  expect(linjer).toHaveLength(7);
  expect(linjer.find(l => l.includes('Lillefjellet'))).toMatch(/^10\.9\.2025;08:31;2025\/26;Lillefjellet;Lyngen;Fjellrype;4;kull;Vier og busker;Traff;2;nei;ja;380;;;;;;;;;;69\.\d{5};19\.\d{5};"To; ""ble"" igjen"$/);
  await knapp(page, 'Vis i kartet').click();
  await expect(ana).toBeHidden();
  expect((await ider(page.locator('.trip'))).sort()).toEqual([KVELV.id, LILLE.id].sort());
  await expect.poll(() => ikart(page, 'all-obs', 'id')).toEqual(bak.map(o => o.id).sort());
  await expect.poll(() => ikart(page, 'all-tracks', 'tid')).toEqual([KVELV.id, LILLE.id].sort());
  await page.getByRole('button', { name: /^Fjern (utvalget|filter)/ }).filter({ visible: true }).click();
  await expect(page.locator('.trip')).toHaveCount(3);
  await expect.poll(async () => (await ikart(page, 'all-obs', 'id')).length).toBe(6);
});

/* ---------- utseendet ---------- */
// Går gjennom visningene slik brukeren gjør, og kaller sjekk(navn, områder) i hver av dem.
const FORMER = { ...STOR, treff: [{ ...lirype, f: 0.2 }, { ...lirype, f: 0.4, species: 'Fjellrype' }, { ...lirype, f: 0.6, species: null }, { f: 0.8 }] };
async function visninger(page, sjekk) {
  const ro = () => page.waitForTimeout(350);
  await startLocal(page);
  await page.evaluate(() => { document.querySelector('#auth').hidden = false; });
  await sjekk('innloggingen', ['#auth']);
  await page.evaluate(() => { document.querySelector('#auth').hidden = true; });
  await fyll(page, [KVELV, FORMER, LILLE]);
  await sjekk('turlista', ['body']);
  await page.locator('#acctBtn').click();
  await sjekk('kontomenyen', ['#menu']);
  await page.keyboard.press('Escape');
  await expect(page.locator('#menu')).toBeHidden();
  await knapp(page, 'Analyse').click();
  await ro();
  for (const b of await gruppe(page.locator('#ana'), 'Diagram').getByRole('button').all()) { await b.click(); await sjekk(`analysen, ${await b.innerText()}`, ['#ana']); }
  await knapp(page, 'Turer').click();
  await aapne(page, FORMER);
  await ro();
  await sjekk('turen', ['body']);
  for (const f of await page.locator('#side .tab:visible').all()) { await f.click(); await sjekk('en fane i turen', ['#side']); }
  await naa(page, page.locator('.poi-row').first());
  await page.locator('.poi-row').first().click();
  await ro();
  await sjekk('et valgt treff', ['body']);
  await page.locator('#kartBtn').click();
  await sjekk('kartvalgene', ['#kartvalg']);
  await page.keyboard.press('Escape');
  await page.locator('#addPoiBtn').click();
  await page.locator('#tsMer').click();
  await valg(page, 'Skudd', 'Traff').click();
  await valg(page, 'Art', 'Lirype').click();
  await sjekk('skjemaet', ['#treffSkjema']);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('alertdialog')).toBeVisible();
  await sjekk('spørsmålet før noe forkastes', ['[role=alertdialog]']);
  await page.getByRole('button', { name: 'Forkast' }).click();
  for (const id of ['tripModal', 'poiModal', 'cfgModal', 'pwModal']) {
    await page.evaluate(id => { document.querySelector('#' + id).hidden = false; }, id);
    await sjekk(id, ['#' + id]);
    await page.evaluate(id => { document.querySelector('#' + id).hidden = true; }, id);
  }
}

test('AK12: bare Barlow i 400 og 700 og fire størrelser i alle visningene, og artene skilles med form', async ({ page }) => {
  const feil = [];
  await visninger(page, async (hvor, omr) => { const s = await page.evaluate(o => window.__m.skrift(o), omr); expect(s.biter, `fant ingen tekst i ${hvor}`).toBeGreaterThan(0); feil.push(...s.feil.map(f => `${hvor}: ${f}`)); });
  expect(feil).toEqual([]);
  const rekke = (await obs(page)).sort((a, b) => a.d - b.d).map(o => o.id);
  const fasit = [{ form: 'sirkel', farge: 'mørk', kant: 'hvit' }, { form: 'rombe', farge: 'hvit', kant: 'mørk' }, { form: 'firkant', farge: 'grå' }, { form: 'firkant', farge: 'hvit', kant: 'rød' }];
  for (const [i, id] of rekke.entries()) for (const s of ['.poi-mk', '#side .poi-row']) expect(await page.evaluate(s => window.__m.merke(document.querySelector(s)), `${s}[data-id="${id}"]`), `${s} nr. ${i + 1}`).toMatchObject(fasit[i]);
});

for (const [skjemaNavn, colorScheme] of [['lyst', 'light'], ['mørkt', 'dark']]) test(`AK13: ${skjemaNavn} utseende følger enheten uten ny lasting, og all tekst har minst 4,5:1 i kontrast`, async ({ page }) => {
  await page.emulateMedia({ colorScheme });
  const svak = [], lys = () => page.evaluate(() => window.__m.panelLys());
  await visninger(page, async (hvor, omr) => svak.push(...(await page.evaluate(o => window.__m.kontrast(o), omr)).map(f => `${hvor}: ${f}`)));
  expect(svak, 'kontrast under 4,5:1').toEqual([]);
  const erLyst = v => v > 0.7, erMorkt = v => v < 0.1;
  expect((colorScheme === 'light' ? erLyst : erMorkt)(await lys())).toBe(true);
  await page.evaluate(() => { window.__sammeSide = true; });
  await page.emulateMedia({ colorScheme: colorScheme === 'light' ? 'dark' : 'light' });
  await expect.poll(async () => (colorScheme === 'light' ? erMorkt : erLyst)(await lys())).toBe(true);
  expect(await page.evaluate(() => window.__sammeSide), 'siden ble lastet på nytt').toBe(true);
});

test('AK14: tastaturet når alt, fokus er synlig, og «/», mellomrom, N og Escape virker', async ({ page }) => {
  await start(page);
  // Tab gjennom siden: alle synlige knapper nås, og det som har fokus, har en synlig kant.
  const gaaGjennom = async (hvor, sel) => {
    await page.evaluate(sel => { document.activeElement?.blur(); window.__igjen = new Set([...document.querySelectorAll(`${sel} button, ${sel} select, ${sel} input, ${sel} textarea, ${sel} [role=slider]`)].filter(e => window.__m.synlig(e) && !e.disabled && !e.closest('.poi-mk') && e.type !== 'file')); window.__uten = []; }, sel);
    const antall = await page.evaluate(() => window.__igjen.size);
    expect(antall, hvor).toBeGreaterThan(5);
    for (let i = 0; i < antall + 150 && await page.evaluate(() => window.__igjen.size) > 0; i++) {
      await page.keyboard.press('Tab');
      await page.evaluate(() => { const e = document.activeElement; if (!window.__igjen.delete(e)) return; const kant = x => { const cs = getComputedStyle(x); return cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) >= 2; }; if (!kant(e) && !(e.parentElement && e.parentElement.matches(':focus-within') && kant(e.parentElement))) window.__uten.push(window.__m.navn(e)); });
    }
    expect(await page.evaluate(() => ({ ikkeNaadd: [...window.__igjen].map(window.__m.navn), utenSynligFokus: window.__uten })), hvor).toEqual({ ikkeNaadd: [], utenSynligFokus: [] });
  };
  await gaaGjennom('turlista', 'body');
  await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.press('/');
  await expect(page.locator('#sok')).toBeFocused();
  await page.keyboard.type('storr');
  await expect(page.locator('#sok')).toHaveValue('storr');
  await expect(page.locator('.trip')).toHaveCount(1);
  await page.locator('.trip').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#side').getByRole('heading', { name: STOR.name })).toBeVisible();
  await expect(page.locator('#loading')).toBeHidden();
  await gaaGjennom('turen', 'body');
  await page.evaluate(() => { document.activeElement.blur(); setProgress(0.2, true); });
  await page.keyboard.press('Space');
  await expect.poll(() => page.evaluate(() => state.playing)).toBe(true);
  await page.keyboard.press('Space');
  await expect.poll(() => page.evaluate(() => state.playing)).toBe(false);
  // Escape går ett steg tilbake om gangen: skjemaet, det valgte treffet, turen.
  await page.locator('#side .poi-row').first().focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#side .poi-row[aria-current="true"]')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.locator('#side .poi-row[aria-current="true"]')).toHaveCount(0);
  await expect(page.locator('#side').getByRole('heading', { name: STOR.name })).toBeVisible();
  await page.keyboard.press('n');
  await expect(skjema(page)).toBeVisible();
  await gaaGjennom('skjemaet', '#treffSkjema');
  await page.locator('#tsMer').click();
  await skjema(page).getByLabel('Notat').fill('n / og mellomrom er bokstaver her');
  await expect(skjema(page).getByLabel('Notat')).toHaveValue('n / og mellomrom er bokstaver her');
  await page.keyboard.press('Escape');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Forkast' }).press('Enter');
  await expect(skjema(page)).toBeHidden();
  await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.press('Escape');
  await expect(page.locator('.trip').first()).toBeVisible();
  await expect(page.locator('#tidslinje')).toBeHidden();
  await knapp(page, 'Analyse').press('Enter');
  await expect(page.locator('#ana')).toBeVisible();
  await gaaGjennom('analysen', '#ana');
});

/* ---------- ytelse ---------- */
test('AK15: panelet og tidslinja bruker i snitt under 2 ms per bilde under avspilling, og lista vises før kartflisene', async ({ page }) => {
  // Flisene holdes tilbake til lista er vist.
  const venter = [];
  let slipp = false;
  await page.route(/arcgisonline\.com|cache\.kartverket\.no|elevation-tiles-prod/, route => { if (slipp) return route.fallback(); venter.push(route); });
  await startLocal(page);
  await expect(page.locator('.trip')).toHaveCount(3);
  expect(await page.evaluate(() => map.loaded())).toBe(false);
  slipp = true;
  await Promise.all(venter.map(r => r.fallback()));
  const id = await page.evaluate(async () => { const n = []; for (const t of state.trips) n.push([buildTrack(parseGPX((await store.getTrip(t.id)).gpx)).n, t.id]); return n.sort((a, b) => b[0] - a[0])[0][1]; });
  await page.locator(`.trip[data-id="${id}"]`).click();
  await expect(page.locator('#tidslinje')).toBeVisible();
  await expect(page.locator('#loading')).toBeHidden();
  // Kartet tegnes ikke mens det måles: ruten og markøren er byttet ut, så bare panelet og tidslinja er med.
  const ms = await page.evaluate(() => {
    const rute = window.paintRoute, flytt = posMarker.setLngLat, N = 600, tl = document.querySelector('#tidslinje');
    window.paintRoute = () => {}; posMarker.setLngLat = () => posMarker;
    setPlaying(true);
    const kjor = n => { const t0 = performance.now(); for (let k = 1; k <= n; k++) { setProgress(k / n); void tl.offsetHeight; } return (performance.now() - t0) / n; };
    kjor(60);
    const r = kjor(N);
    setPlaying(false); window.paintRoute = rute; posMarker.setLngLat = flytt;
    return r;
  });
  expect(ms).toBeLessThan(2);
});

/* ---------- virker som før ---------- */
const EIER = { id: uuid(9001), email: 'din@epost.no' }, KAMERAT = uuid(9002);
const skytur = (t, owner) => ({ id: t.id, owner, name: t.name, area: t.area, started_at: new Date(t.start).toISOString(), distance_m: t.km * 1000, gain_m: 400, duration_s: t.min * 60, participants: null, with_dog: false, dogs: null, bag: 0, notes: null, conditions: {}, weather: null, weather_summary: null, track_simple: null, effort: null, source_id: null, gpx: gpx(t) });
const skytreff = (nr, t, owner) => ({ id: uuid(nr), trip_id: t.id, owner, kind: 'rype', name: null, species: 'Lirype', count: 1, dog_point: false, shot: 0, note: null, habitat: 'lyng', outcome: 'ikke', ele: 500, slope: 5, aspect: 90, wx: null, lat: t.lat + 0.01, lon: 19.03, d: 1500, seen_at: new Date(t.start).toISOString(), media_path: null, media_type: null, include_in_video: true, clip_start: 0, clip_len: 5 });
const MIN = skytur({ ...KVELV, id: uuid(11) }, EIER.id), ANDRES = skytur({ ...STOR, id: uuid(12) }, KAMERAT);
// En liten falsk Supabase: to tabeller i minnet, og RLS som lar eieren endre og alle i laget lese.
function lagSky(trips) {
  const sky = { bruker: EIER, kall: [], db: { trips: [...trips], observations: trips.map((t, i) => skytreff(9100 + i, { ...t, start: t.started_at, lat: t.id === MIN.id ? KVELV.lat : STOR.lat }, t.owner)), import_skip: [] } };
  sky.rute = async (route, req) => {
    const url = new URL(req.url()), metode = req.method(), h = req.headers();
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': h['access-control-request-headers'] || '*', 'access-control-allow-methods': 'GET,POST,PATCH,DELETE,OPTIONS' };
    const json = (status, body) => route.fulfill({ status, headers, contentType: 'application/json', body: body === undefined ? '' : JSON.stringify(body) });
    if (metode === 'OPTIONS') return json(204);
    if (url.pathname === '/auth/v1/user') return json(200, { ...EIER, aud: 'authenticated', role: 'authenticated' });
    if (url.pathname.startsWith('/auth/v1/')) return json(204);
    if (url.pathname.startsWith('/functions/v1/klokke')) return json(200, []);
    const navn = (url.pathname.match(/^\/rest\/v1\/(\w+)$/) || [])[1], tabell = sky.db[navn];
    if (!tabell) return json(404, { message: 'ukjent' });
    const filtre = [...url.searchParams].filter(([k]) => !['select', 'order', 'limit', 'offset', 'on_conflict', 'columns'].includes(k)), treff = r => filtre.every(([k, v]) => v === `eq.${r[k]}`);
    if (metode !== 'GET') sky.kall.push({ metode, navn, sok: url.search, body: req.postData() });
    let rader = tabell.filter(r => treff(r) && (metode === 'GET' || r.owner === EIER.id));
    if (metode === 'DELETE') { sky.db[navn] = tabell.filter(r => !rader.includes(r)); if (navn === 'trips') sky.db.observations = sky.db.observations.filter(o => sky.db.trips.some(t => t.id === o.trip_id)); }
    if (metode === 'PATCH') rader.forEach(r => Object.assign(r, JSON.parse(req.postData())));
    if (metode === 'POST') rader = [JSON.parse(req.postData())].flat().map(r => { const g = tabell.find(x => x.id === r.id); if (g) return Object.assign(g, r); const ny = { owner: EIER.id, ...r }; tabell.push(ny); return ny; });
    if ((h.accept || '').includes('vnd.pgrst.object')) return rader.length === 1 ? json(200, rader[0]) : json(406, { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned', details: null, hint: null });
    return json(metode === 'POST' ? 201 : 200, rader);
  };
  return sky;
}

test('AK16: egne turer kan redigeres og slettes, og turer som tilhører andre, kan ikke redigeres (virker som før)', async ({ page }) => {
  const sky = lagSky([structuredClone(MIN), structuredClone(ANDRES)]);
  await startCloud(page, sky);
  await expect(page.locator('.trip')).toHaveCount(2);
  const aapneTur = async t => { await page.locator(`.trip[data-id="${t.id}"]`).click(); await expect(page.locator('#turTopp h2')).toHaveText(t.name); await expect(page.locator('#loading')).toBeHidden(); };
  await aapneTur(ANDRES);
  await page.waitForTimeout(1500); // det som lagres når eieren åpner en tur, skal ha hatt tid til å bli sendt
  await expect(page.locator('#editTripBtn')).toHaveCount(0);
  await naa(page, page.locator('.poi-row'));
  await page.locator('.poi-row').first().click();
  await expect(knapp(page, 'Rediger')).toHaveCount(0);
  expect(sky.kall, 'appen prøvde å endre en annens tur').toEqual([]);
  await page.locator('#crumbLog').click();
  await aapneTur(MIN);
  await naa(page, page.locator('.poi-row'));
  await page.locator('.poi-row').first().click();
  await expect(knapp(page, 'Rediger')).toBeVisible();
  await naa(page, page.locator('#editTripBtn'));
  await page.locator('#editTripBtn').click();
  await page.locator('#tName').fill('Nytt navn');
  await page.locator('#tSave').click();
  await expect(page.locator('#tripModal')).toBeHidden();
  expect(sky.db.trips.find(t => t.id === MIN.id).name).toBe('Nytt navn');
  await naa(page, page.locator('#editTripBtn'));
  await page.locator('#editTripBtn').click();
  await page.locator('#tDelete').click();
  await page.locator('#tDelete').click();
  await expect(page.locator('.trip')).toHaveCount(1);
  expect(sky.db.trips.map(t => t.id)).toEqual([ANDRES.id]);
  expect(sky.db.observations.map(o => o.trip_id)).toEqual([ANDRES.id]);
});

/* ---------- ryper som letter ---------- */
test('AK17: ryper letter fra treffet under avspilling, felte gir fjær, og farten går ned til 30 % ved treffet', async ({ page }) => {
  await start(page, [{ ...STOR, treff: [{ ...lirype, f: 0.3, count: 4 }, { ...lirype, f: 0.7, count: 14, outcome: 'traff', shot: 1 }] }]);
  await aapne(page, STOR);
  await page.evaluate(() => { const l = window.__flokk = [], sett = new Map(); (function steg() { const n = performance.now(); for (const c of document.querySelectorAll('#stage canvas.flokk')) if (!sett.has(c)) { const o = { fugler: +c.dataset.fugler, fjaer: +c.dataset.fjaer, start: n, slutt: null }; sett.set(c, o); l.push(o); } for (const [c, o] of sett) if (!c.isConnected && o.slutt === null) o.slutt = n; requestAnimationFrame(steg); })(); });
  const flokker = () => page.evaluate(() => window.__flokk);
  const forbi = async f => { await page.evaluate(f => { state.duration = 20; setProgress(f - 0.03, true); setPlaying(true); }, f); await page.waitForFunction(f => state.progress > f + 0.01, f, { timeout: 30_000 }); await page.evaluate(() => setPlaying(false)); };
  await forbi(0.3);
  await expect.poll(async () => (await flokker()).length).toBe(1);
  await expect.poll(async () => (await flokker())[0].slutt, { timeout: 10_000 }).not.toBeNull();
  await forbi(0.7);
  await expect.poll(async () => (await flokker()).length).toBe(2);
  const l = await flokker();
  expect(l[0]).toMatchObject({ fugler: 4, fjaer: 0 });
  expect(l[0].slutt - l[0].start).toBeLessThan(4000);
  expect(l[1].fugler).toBe(10);
  expect(l[1].fjaer).toBeGreaterThan(0);
  // Kjører tick() med faste steg på 1/60 s, så målingen ikke avhenger av maskinen.
  const fart = await page.evaluate(() => {
    const sek = 20, h = 0.3, ekte = window.requestAnimationFrame; window.requestAnimationFrame = () => 0;
    state.duration = sek; state.camMode = 'free'; setProgress(h - 2 / sek, true);
    let t = performance.now(); tick(t); setPlaying(true);
    const p = [state.progress];
    while (state.progress < h + 1.5 / sek && p.length < 1000) { t += 1000 / 60; tick(t); p.push(state.progress); }
    setPlaying(false); tick(performance.now()); window.requestAnimationFrame = ekte;
    return p.slice(1).map((v, i) => ({ v: (v - p[i]) * sek * 60, a: ((v + p[i]) / 2 - h) * sek })).slice(1, -1);
  });
  const langt = fart.filter(x => x.a < -1.1 || x.a > 0.6).map(x => x.v), lavest = fart.reduce((m, x) => x.v < m.v ? x : m);
  expect(Math.min(...langt)).toBeGreaterThan(0.97);
  expect(Math.max(...langt)).toBeLessThan(1.03);
  expect(Math.abs(lavest.v - 0.3)).toBeLessThan(0.03);
  expect(Math.abs(lavest.a)).toBeLessThan(0.1);
  // «Reduser bevegelse» viser ingen ryper.
  const antall = (await flokker()).length;
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(page.locator('.flokk')).toHaveCount(0, { timeout: 10_000 });
  await forbi(0.3);
  await page.waitForTimeout(500);
  expect((await flokker()).length).toBe(antall);
});
