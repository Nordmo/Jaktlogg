import { test, expect, sjekkStartstil, visLogin } from '../helpers/oppstart.js';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

// Akseptansetester for docs/specs/mobil.md. Kjører i prosjektene mobil-chromium og mobil-webkit (playwright.config.js),
// med isMobile, hasTouch og deviceScaleFactor 3. Vinduet settes per test. Appen startes i 2D som i resten av testene.
// AK16 og AK17 gjør Martin på egen iPhone.
//
// Testene finner elementene med id-ene som finnes i dag (#playBtn, #scrub, #gpxInput, #tripModal, .trip, .poi-mk …)
// og disse nye:
//   #fane            menyen nederst (Turer, Kart, Analyse)
//   #ark             arket i en åpnet tur, og #arkHandtak håndtaket (aria-expanded)
//   #arkTreff        ett rypetreff vist i arket (data-id)
//   #tilbake         tilbakeknappen med navnet på turen
//   #kartBtn         åpner kartvalgene, #kartvalg er panelet
//   #treffSkjema     skjemaet for rypetreff. Valgene er knapper med aria-pressed i grupper med navn (role=group)
//   #tsLagre, #tsMer, #tsFlytt, #tsLukk   knappene i skjemaet
//   #flytt           panelet ved plassering, #sikte siktet, #flyttOk «Bruk stedet», #flyttAvbryt «Avbryt»
//   .flokk           lerretet med ryper, med data-fugler og data-fjaer (antall som tegnes)
/* global location, history, map, state, store, setTerrain, setProgress, setPlaying, mapIdle, openTrip, loadLog, anaData, posMarker, window, document, devicePixelRatio, getComputedStyle, innerWidth, innerHeight, matchMedia, CSS, MouseEvent, MutationObserver, requestAnimationFrame */

const STAAENDE = [[390, 844], [360, 800]], LIGGENDE = [[844, 390], [800, 360]], ALLE = [...STAAENDE, ...LIGGENDE];
const vp = ([width, height]) => ({ width, height });
const navn = ([w, h]) => `${w}×${h}`;
// Vinduene er delt mellom nettleserne (playwright.config.js, avgjort av Martin 28.10.2026).
const NETTLESER = { '390×844': 'webkit', '844×390': 'webkit', '360×800': 'chromium', '800×360': 'chromium' };
const mittVindu = (browserName, liggende = false) => ALLE.find(v => NETTLESER[navn(v)] === browserName && (v[0] > v[1]) === liggende);
const TUR = 'Rypejakt Tromsdalstinden (eksempel)';
const MUS = { viewport: { width: 1280, height: 720 }, isMobile: false, hasTouch: false, deviceScaleFactor: 1 };
const kilde = readFileSync('index.html', 'utf8');
test.setTimeout(180_000);

/* ---------- oppstart ---------- */
// Åpner appen (sok kan være ?fps) og venter på innloggingsskjermen. Hjelperne i siden ligger i window.__m.
async function start(page, sok = '') {
  const feil = [];
  page.on('pageerror', e => feil.push(e.message));
  // visLogin åpner alltid '/'. Søkedelen (?fps) settes før appen leser adressen.
  await page.addInitScript(s => { window.__test3D = false; if (location.search !== s) history.replaceState(null, '', location.pathname + s); }, sok);
  await visLogin(page);
  await page.evaluate(installer);
  return feil;
}
// «Bruk uten innlogging», som startLocal i tests/helpers/oppstart.js, men med trykk.
async function lokal(page) {
  await trykk(page.locator('#lLocal'));
  await expect(page.locator('.trip').first()).toBeAttached({ timeout: 30_000 });
  await etterInnlogging(page);
}
async function etterInnlogging(page) {
  sjekkStartstil(await page.evaluate(() => window.__oppstart));
  await page.evaluate(() => setTerrain(false));
  await page.waitForFunction(() => !map.getTerrain());
  await page.evaluate(() => mapIdle(30000));
}
const trykk = async loc => (await loc.page().evaluate(() => matchMedia('(pointer: coarse)').matches)) ? loc.tap({ timeout: 10_000 }) : loc.click({ timeout: 10_000 });
const forste = page => page.evaluate(() => { const t = document.querySelector('.trip'); return !!t && window.__m.innenfor(t) && window.__m.treffer(t); });
const fane = (page, tekst) => trykk(page.locator('#fane button', { hasText: tekst }));
const arkAapent = page => page.evaluate(() => document.querySelector('#arkHandtak')?.getAttribute('aria-expanded') === 'true');
async function aapneArk(page) {
  if (await page.locator('#arkHandtak').isVisible() && !(await arkAapent(page))) { await trykk(page.locator('#arkHandtak')); await expect.poll(() => arkAapent(page)).toBe(true); }
  await page.waitForTimeout(400);
}
async function lukkArk(page) {
  if (await page.locator('#arkHandtak').isVisible() && await arkAapent(page)) { await trykk(page.locator('#arkHandtak')); await expect.poll(() => arkAapent(page)).toBe(false); }
  await page.waitForTimeout(400);
}
// Åpner turen med trykk i lista, slik brukeren gjør.
async function aapneTur(page) {
  await trykk(page.locator('.trip', { hasText: TUR }));
  await page.waitForFunction(() => state.view === 'trip' && !!state.T);
  await page.evaluate(() => mapIdle(30000));
}
// Åpner turen uten lista, for testene som gjelder kartet. Leser alt på nytt fra lageret.
async function aapneTurDirekte(page) {
  await page.evaluate(async n => { await openTrip(state.trips.find(t => t.name === n).id); await mapIdle(30000); }, TUR);
  await page.waitForFunction(() => state.view === 'trip' && !!state.T);
}
const tilbake = page => trykk(page.locator('#tilbake'));
// En knapp i skjemaet, valgt etter gruppens navn og knappens tekst.
const valg = (page, gruppe, tekst) => page.locator('#treffSkjema').getByRole('group', { name: gruppe }).getByRole('button', { name: tekst, exact: true });
// Legger rypetreff rett i lageret på turen, på andelen f av ruten, og åpner turen på nytt. Uten detaljer blir de som fra klokka.
async function leggTilTreff(page, liste) {
  const ider = await page.evaluate(async ([n, liste]) => {
    const t = state.trips.find(x => x.name === n), T = state.T, ut = [];
    for (const { f, ...o } of liste) {
      const p = T.pts[Math.round(f * (T.n - 1))], id = crypto.randomUUID();
      await store.saveObs({ id, trip_id: t.id, kind: 'rype', species: null, count: 1, habitat: null, outcome: null, shot: 0, dog_point: false, name: null, note: null, lat: p.lat, lon: p.lon, d: f * T.total, ele: 500, seen_at: t.started_at, include_in_video: true, clip_start: 0, clip_len: 5, ...o }, null);
      ut.push(id);
    }
    return ut;
  }, [TUR, liste]);
  await aapneTurDirekte(page);
  return ider;
}
// Fjerner alle rypetreffene på turen, så en test kan legge inn sine egne.
async function toemTreff(page) {
  await page.evaluate(async () => { for (const p of state.pois.filter(p => p.kind === 'rype')) await store.deleteObs(p); });
}
// Finger i skjermkoordinater. Ekte berøring finnes bare i Chromium (CDP).
async function dra(page, fra, til, { steg = 8, ms = 20 } = {}) {
  const cdp = await page.context().newCDPSession(page), send = (type, p) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [p] : [] });
  await send('touchStart', fra);
  for (let i = 1; i <= steg; i++) { await send('touchMove', { x: fra.x + (til.x - fra.x) * i / steg, y: fra.y + (til.y - fra.y) * i / steg }); await page.waitForTimeout(ms); }
  await send('touchEnd');
  await page.waitForTimeout(500);
}
const midt = (page, sel) => page.evaluate(s => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, l: r.left, r: r.right, t: r.top, b: r.bottom, w: r.width, h: r.height }; }, sel);

/* ---------- hjelpere i siden ---------- */
function installer() {
  const M = window.__m = { aleneOk: false };
  M.synlig = el => {
    if (!el || !el.isConnected || el.closest('[hidden]')) return false;
    const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none';
  };
  M.innenfor = (el, t = 0.5) => { const r = el.getBoundingClientRect(); return r.left >= -t && r.top >= -t && r.right <= innerWidth + t && r.bottom <= innerHeight + t; };
  M.treffer = el => { const r = el.getBoundingClientRect(), h = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!h && (h === el || el.contains(h)); };
  M.navn = el => el.id ? `#${el.id}` : `${el.tagName.toLowerCase()}${[...el.classList].map(c => '.' + c).join('')} «${(el.textContent || el.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 30)}»`;
  // Scroller nærmeste rulleflate (panel, dialog) så elementet står midt i den. Kartet og siden scrolles ikke.
  M.vis = el => {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const o = getComputedStyle(p).overflowY;
      if ((o === 'auto' || o === 'scroll') && p.scrollHeight > p.clientHeight + 1) {
        const r = el.getBoundingClientRect(), pr = p.getBoundingClientRect();
        p.scrollTop += (r.top + r.height / 2) - (pr.top + pr.height / 2);
      }
    }
  };
  const SEL = ['button', 'a[href]', 'input:not([type=hidden])', 'select', 'textarea', '[role=slider]', '[role=tab]', 'label.toggle', '.chips label', '.poi-mk', '.maplibregl-ctrl button'];
  const elementer = omr => [...new Set(document.querySelectorAll(omr.flatMap(o => SEL.map(s => `${o} ${s}`)).join(',')))];
  // AK6: ni punkter i en boks på 44×44 px midt på elementet skal treffe elementet selv. Observasjonsmerker som
  // treffer hverandre, teller ikke. Et merke som har alle ni på seg selv, setter aleneOk.
  M.trykkflater = omr => {
    const feil = [];
    for (const el of elementer(omr)) {
      if (!M.synlig(el) || getComputedStyle(el).pointerEvents === 'none') continue;
      if (el.matches('input') && el.closest('label.toggle, .chips label')) continue;
      M.vis(el);
      const r = el.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      if (el.matches('.poi-mk')) { const st = document.querySelector('#stage').getBoundingClientRect(); if (cx < st.left || cx > st.right || cy < st.top || cy > st.bottom) continue; }
      if (cx < 0 || cy < 0 || cx > innerWidth || cy > innerHeight) { feil.push(`${M.navn(el)}: utenfor vinduet`); continue; }
      const poi = el.matches('.poi-mk');
      let egne = 0, bom = 0;
      for (const dx of [-22, 0, 22]) for (const dy of [-22, 0, 22]) {
        const x = Math.min(innerWidth - 1, Math.max(0, cx + dx)), y = Math.min(innerHeight - 1, Math.max(0, cy + dy)), h = document.elementFromPoint(x, y);
        if (h && (h === el || el.contains(h))) egne++;
        else if (!(poi && h && h.closest('.poi-mk'))) bom++;
      }
      if (bom) feil.push(`${M.navn(el)}: ${Math.round(r.width)}×${Math.round(r.height)} px, ${bom} av 9 punkter treffer noe annet`);
      if (poi && egne === 9) M.aleneOk = true;
    }
    return feil;
  };
  // AK7: tekst minst 12 px, skjemafelt minst 16 px.
  M.tekst = omr => {
    const feil = new Set();
    for (const root of omr.map(o => document.querySelector(o)).filter(Boolean)) for (const el of [root, ...root.querySelectorAll('*')]) {
      if (!M.synlig(el)) continue;
      const felt = el.matches('input:not([type=checkbox]):not([type=radio]):not([type=range]), select, textarea');
      if (!felt && ![...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) continue;
      const fs = parseFloat(getComputedStyle(el).fontSize), min = felt ? 16 : 12;
      if (fs < min) feil.add(`${M.navn(el)}: ${fs} px (minst ${min})`);
    }
    return [...feil];
  };
  // AK18 og AK21: tekstbitene (hver linje i hver tekstnode) i områdene, klippet av foreldre med overflow, i skjermkoordinater.
  M.tekstbiter = omr => {
    const ut = [];
    for (const root of omr.map(o => document.querySelector(o)).filter(Boolean)) {
      const w = document.createTreeWalker(root, 4);
      for (let n = w.nextNode(); n; n = w.nextNode()) {
        const el = n.parentElement;
        if (!n.textContent.trim() || !M.synlig(el) || el.closest('select, option')) continue;
        const rg = document.createRange(); rg.selectNodeContents(n);
        for (const r0 of rg.getClientRects()) {
          let r = { l: r0.left, t: r0.top, r: r0.right, b: r0.bottom };
          for (let p = el; p && p !== document.body; p = p.parentElement) {
            const cs = getComputedStyle(p);
            if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') { const q = p.getBoundingClientRect(); r = { l: Math.max(r.l, q.left), t: Math.max(r.t, q.top), r: Math.min(r.r, q.right), b: Math.min(r.b, q.bottom) }; }
          }
          if (r.r - r.l >= 1 && r.b - r.t >= 1) ut.push({ n, el, ...r });
        }
      }
    }
    return ut;
  };
  M.tekstOverlapp = omr => {
    const b = M.tekstbiter(omr), feil = new Set();
    for (let i = 0; i < b.length; i++) for (let j = i + 1; j < b.length; j++) {
      const x = b[i], y = b[j]; if (x.n === y.n) continue;
      if (Math.min(x.r, y.r) - Math.max(x.l, y.l) > 1 && Math.min(x.b, y.b) - Math.max(x.t, y.t) > 1) feil.add(`«${x.n.textContent.trim().slice(0, 24)}» overlapper «${y.n.textContent.trim().slice(0, 24)}»`);
    }
    return [...feil];
  };
  // AK26: skrift, vekt og størrelse på all synlig tekst. Kildehenvisningen i kartet er unntatt.
  M.skrift = omr => {
    const feil = new Set();
    for (const { el } of M.tekstbiter(omr)) {
      if (el.closest('.maplibregl-ctrl-attrib')) continue;
      const cs = getComputedStyle(el), fs = parseFloat(cs.fontSize);
      if (!/^["']?Barlow["']?\s*(,|$)/.test(cs.fontFamily)) feil.add(`${M.navn(el)}: ${cs.fontFamily}`);
      if (!['400', '700'].includes(cs.fontWeight)) feil.add(`${M.navn(el)}: vekt ${cs.fontWeight}`);
      if (![14, 16, 20, 28].includes(fs)) feil.add(`${M.navn(el)}: ${fs} px`);
    }
    return [...feil];
  };
  // AK27: kontrasten mellom teksten og flaten den står på (nærmeste forelder med tett bakgrunn).
  const farge = s => { const m = s.match(/[\d.]+/g).map(Number); return { r: m[0], g: m[1], b: m[2], a: m[3] ?? 1 }; };
  const over = (f, b) => ({ r: f.r * f.a + b.r * (1 - f.a), g: f.g * f.a + b.g * (1 - f.a), b: f.b * f.a + b.b * (1 - f.a), a: 1 });
  M.lys = c => { const k = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * k(c.r) + 0.7152 * k(c.g) + 0.0722 * k(c.b); };
  M.flate = el => {
    const lag = [];
    for (let p = el; p; p = p.parentElement) { const c = farge(getComputedStyle(p).backgroundColor); if (c.a > 0) lag.push(c); if (c.a === 1) return lag.reduceRight((b, f) => over(f, b)); }
    return null;
  };
  M.kontrast = omr => {
    const feil = new Set();
    for (const { el } of M.tekstbiter(omr)) {
      if (el.closest('.maplibregl-ctrl-attrib, [disabled], svg, .poi-mk')) continue;
      const b = M.flate(el);
      if (!b) { feil.add(`${M.navn(el)}: står ikke på en tett flate`); continue; }
      const f = over(farge(getComputedStyle(el).color), b), x = M.lys(f), y = M.lys(b), k = (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
      if (k < 4.5) feil.add(`${M.navn(el)}: ${k.toFixed(1)}:1`);
    }
    return [...feil];
  };
  // AK26: formen, fargen og tallet i et merke tegnet som SVG.
  M.merke = el => {
    const s = el && [...el.querySelectorAll('svg circle, svg path, svg polygon, svg rect')].find(e => getComputedStyle(e).fill.startsWith('rgb')); if (!s) return null;
    const c = farge(getComputedStyle(s).fill), l = M.lys(c), r = c.r - Math.max(c.g, c.b) > 90;
    return { form: s.tagName === 'circle' ? 'sirkel' : s.tagName === 'rect' ? 'firkant' : 'rombe', farge: r ? 'rød' : l < 0.1 ? 'mørk' : l > 0.9 ? 'hvit' : 'grå', tekst: el.textContent.trim().match(/^[\d?]+/)?.[0] ?? '' };
  };
  // Et punkt i kartet (skjermkoordinater) som treffer kartlerretet, ligger minst 40 px fra kanten og fra merkene.
  M.kartpunkt = () => {
    const T = state.T, r = map.getContainer().getBoundingClientRect();
    for (let k = 0; k < T.n; k += 7) {
      const i = (Math.floor(T.n / 2) + k) % T.n, q = map.project([T.pts[i].lon, T.pts[i].lat]), x = r.left + q.x, y = r.top + q.y;
      if (x < r.left + 40 || x > r.right - 40 || y < r.top + 40 || y > r.bottom - 40) continue;
      if ([-22, 0, 22].every(dx => [-22, 0, 22].every(dy => { const h = document.elementFromPoint(x + dx, y + dy); return h && h.classList.contains('maplibregl-canvas'); }))) return { x, y, i };
    }
    return null;
  };
}
async function kartpunkt(page) {
  const p = await page.evaluate(() => window.__m.kartpunkt());
  if (!p) throw new Error('Fant ikke et ledig punkt på ruten i kartet');
  return p;
}
// Sentrerer kartet ovenfra på det observasjonsmerket som ligger lengst fra de andre, og zoomer inn til det står alene.
async function sentrerPaaMerke(page) {
  await page.evaluate(async () => {
    const ps = state.pois.filter(p => p.lat != null), d = (a, b) => Math.hypot(a.lat - b.lat, (a.lon - b.lon) * Math.cos(a.lat * Math.PI / 180));
    const p = ps.map(p => ({ p, nn: Math.min(...ps.filter(q => q !== p).map(q => d(p, q))) })).sort((a, b) => b.nn - a.nn)[0].p;
    for (let z = 16; z <= 19; z++) {
      map.jumpTo({ center: [p.lon, p.lat], zoom: z, pitch: 0, bearing: 0 }); await mapIdle(30000);
      const ms = [...document.querySelectorAll('.poi-mk')].map(m => m.getBoundingClientRect()), c = map.getContainer().getBoundingClientRect();
      const midt = ms.find(m => Math.abs((m.left + m.right) / 2 - (c.left + c.width / 2)) < 30 && Math.abs(m.bottom - (c.top + c.height / 2)) < 30);
      if (midt && !ms.some(m => m !== midt && m.left < midt.right + 44 && m.right > midt.left - 44 && m.top < midt.bottom + 44 && m.bottom > midt.top - 44)) return;
    }
  });
}

/* ---------- oppsett ---------- */
test('Oppsett: playwright.config.js har prosjektene mobil-chromium og mobil-webkit med telefon, og workers: 2', async () => {
  const { default: config } = await import('../../playwright.config.js');
  expect(config.workers).toBe(2);
  const p = navn => (config.projects || []).find(x => x.name === navn);
  for (const [n, b] of [['mobil-chromium', 'chromium'], ['mobil-webkit', 'webkit']]) {
    expect(p(n), `prosjektet ${n} mangler`).toBeTruthy();
    expect(p(n).use).toMatchObject({ browserName: b, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });
  }
  const andre = (config.projects || []).filter(x => !/^mobil-/.test(x.name));
  expect(andre.length, 'det vanlige prosjektet mangler').toBeGreaterThan(0);
  for (const x of andre) expect(x.use && x.use.isMobile, `${x.name} skal ikke være mobil`).toBeFalsy();
});

/* ---------- alle visningene (AK6, AK7, AK18, AK26 og AK27) ---------- */
// Går gjennom visningene slik brukeren gjør, og kaller sjekk(navn, områder) i hver av dem.
async function visninger(page, sjekk) {
  await sjekk('innloggingen', ['#auth']);
  await lokal(page);
  await sjekk('turlista', ['#side', '#fane']);
  await fane(page, 'Analyse');
  await expect(page.locator('#ana')).toBeVisible();
  await sjekk('analysen', ['#ana', '#fane']);
  await fane(page, 'Turer');
  await aapneTur(page);
  await leggTilTreff(page, [{ f: 0.5 }]);
  await lukkArk(page);
  await sjekk('turen', ['#stage', '#ark']);
  await aapneArk(page);
  await sjekk('arket', ['#ark']);
  await lukkArk(page);
  await trykk(page.locator('#kartBtn'));
  await expect(page.locator('#kartvalg')).toBeVisible();
  await sjekk('kartvalgene', ['#kartvalg']);
  await trykk(page.locator('#kartvalg [data-close]').first());
  await expect(page.locator('#kartvalg')).toBeHidden();
  await trykk(page.locator('#addPoiBtn'));
  await expect(page.locator('#treffSkjema')).toBeVisible();
  await sjekk('rypetreffskjemaet', ['#treffSkjema']);
  await trykk(page.locator('#tsMer'));
  await sjekk('rypetreffskjemaet med Mer', ['#treffSkjema']);
  await trykk(page.locator('#tsFlytt'));
  await expect(page.locator('#flytt')).toBeVisible();
  await sjekk('flytting', ['#flytt']);
  await trykk(page.locator('#flyttAvbryt'));
  await expect(page.locator('#flytt')).toBeHidden();
  await trykk(page.locator('#tsLukk'));
  await expect(page.locator('#treffSkjema')).toBeHidden();
  await aapneArk(page);
  await trykk(page.locator('#ark button:visible', { hasText: 'Rediger turen' }));
  await expect(page.locator('#tripModal')).toBeVisible();
  await sjekk('turdialogen', ['#tripModal']);
  await trykk(page.locator('#tripModal [data-close]').first());
  await aapneArk(page);
  await trykk(page.locator('#ark button:visible', { hasText: 'Annet punkt' }));
  await expect(page.locator('#flytt')).toBeVisible();
  await trykk(page.locator('#flyttOk'));
  await expect(page.locator('#poiModal')).toBeVisible();
  await sjekk('observasjonsdialogen', ['#poiModal']);
  await trykk(page.locator('#poiModal [data-close]').first());
}

/* ---------- AK1 og AK2: turlista, arket, avspilling og liggende ---------- */
const listeFyller = page => page.evaluate(() => { const r = document.querySelector('.trip').closest('#side').getBoundingClientRect(), f = document.querySelector('#fane').getBoundingClientRect(); return r.left <= 1 && r.right >= innerWidth - 1 && r.top < innerHeight * 0.2 && r.bottom >= f.top - 1; });
async function spillAv(page) {
  await expect.poll(() => page.evaluate(() => { const e = document.querySelector('#playBtn'); return window.__m.synlig(e) && window.__m.innenfor(e) && window.__m.treffer(e); }), { message: 'avspillingsknappen er ikke synlig' }).toBe(true);
  await trykk(page.locator('#playBtn'));
  await expect.poll(() => page.evaluate(() => state.playing)).toBe(true);
  await trykk(page.locator('#playBtn'));
  await expect.poll(() => page.evaluate(() => state.playing)).toBe(false);
}
// Høydeprofilen er spolelinja: den tegnes i #scrub, og trykk og drag flytter markøren.
async function profilSpoler(page, browserName) {
  expect(await page.evaluate(() => [...document.querySelectorAll('#scrub canvas, #scrub svg')].some(window.__m.synlig)), 'høydeprofilen er ikke i spolelinja').toBe(true);
  const r = await midt(page, '#scrub');
  await page.touchscreen.tap(r.l + r.w * 0.7, r.y);
  await expect.poll(() => page.evaluate(() => state.progress), { message: 'trykk i profilen flyttet ikke markøren' }).toBeGreaterThan(0.6);
  expect(await page.evaluate(() => state.progress)).toBeLessThan(0.8);
  if (browserName === 'chromium') {
    await dra(page, { x: r.l + r.w * 0.7, y: r.y }, { x: r.l + r.w * 0.3, y: r.y });
    expect(await page.evaluate(() => state.progress), 'drag i profilen flyttet ikke markøren').toBeLessThan(0.4);
    expect(await page.evaluate(() => state.progress)).toBeGreaterThan(0.2);
  }
}
for (const v of STAAENDE) test.describe(navn(v), () => {
  test.use({ viewport: vp(v) });
  test(`AK1: ${navn(v)}: turlista fyller skjermen, menyen bytter side, og en tur åpnes med arket og spilles av med trykk`, async ({ page, browserName }) => {
    const feil = await start(page); await lokal(page);
    await expect.poll(() => forste(page), { message: 'første tur synes ikke når jaktloggen vises' }).toBe(true);
    expect(await listeFyller(page), 'turlista fyller ikke skjermen').toBe(true);
    await expect(page.locator('#fane button')).toHaveText([/^\s*Turer\s*$/, /^\s*Kart\s*$/, /^\s*Analyse\s*$/]);
    await fane(page, 'Kart');
    await expect(page.locator('.trip').first()).toBeHidden();
    await expect.poll(() => page.evaluate(() => { const h = document.elementFromPoint(innerWidth / 2, innerHeight / 2); return !!h && !!h.closest('#map'); }), { message: 'kartet synes ikke under Kart' }).toBe(true);
    await fane(page, 'Analyse');
    await expect(page.locator('#ana')).toBeVisible();
    await fane(page, 'Turer');
    await expect(page.locator('#ana')).toBeHidden();
    await expect.poll(() => forste(page)).toBe(true);

    await aapneTur(page);
    await expect(page.locator('#ark')).toBeVisible();
    await expect(page.locator('#fane')).toBeHidden();
    await spillAv(page);
    expect(await arkAapent(page), 'arket er ikke lukket når turen åpnes').toBe(false);
    const lukket = await midt(page, '#ark');
    await aapneArk(page);
    const aapent = await midt(page, '#ark');
    expect(aapent.t, 'håndtaket åpner ikke arket').toBeLessThan(lukket.t - 100);
    await lukkArk(page);
    expect(Math.abs((await midt(page, '#ark')).t - lukket.t), 'håndtaket lukker ikke arket').toBeLessThanOrEqual(2);
    if (browserName === 'chromium') {
      const h = await midt(page, '#arkHandtak');
      await dra(page, h, { x: h.x, y: h.y - 300 });
      expect((await midt(page, '#ark')).t, 'arket følger ikke fingeren opp').toBeLessThan(lukket.t - 100);
      await lukkArk(page);
    }
    await profilSpoler(page, browserName);
    await tilbake(page);
    await page.waitForFunction(() => state.view === 'log');
    await expect.poll(() => forste(page)).toBe(true);
    expect(feil).toEqual([]);
  });
});
for (const v of LIGGENDE) test.describe(navn(v), () => {
  test.use({ viewport: vp(v) });
  test(`AK2: ${navn(v)}: arket står til venstre med detaljene, kartet er minst halve bredden og hele høyden, og profilen er spolelinja`, async ({ page, browserName }) => {
    const feil = await start(page); await lokal(page);
    await expect.poll(() => forste(page), { message: 'første tur synes ikke når jaktloggen vises' }).toBe(true);
    await aapneTur(page);
    const a = await midt(page, '#ark'), k = await midt(page, '#map');
    expect(a.l, 'arket står ikke til venstre').toBeLessThanOrEqual(1);
    expect(a.t).toBeLessThanOrEqual(1);
    expect(a.b).toBeGreaterThanOrEqual(v[1] - 1);
    expect(v[0] - a.r, `kartet er ${v[0] - a.r} px bredt`).toBeGreaterThanOrEqual(v[0] / 2);
    expect(k.t, 'kartet starter ikke øverst').toBeLessThanOrEqual(1);
    expect(k.b, 'kartet går ikke helt ned').toBeGreaterThanOrEqual(v[1] - 1);
    await expect(page.locator('#ark .poi-row').first(), 'detaljene vises ikke med en gang').toBeAttached();
    await expect(page.locator('#arkHandtak')).toBeHidden();
    await spillAv(page);
    await profilSpoler(page, browserName);
    await tilbake(page);
    await page.waitForFunction(() => state.view === 'log');
    await expect.poll(() => forste(page)).toBe(true);
    expect(feil).toEqual([]);
  });
});

/* ---------- AK3: pikseltetthet ---------- */
const fn = navn => { const s = kilde.search(new RegExp(`\\n(async )?function ${navn}\\(`)) + 1, r = kilde.slice(s + 1).search(/\n(async )?function |\n\/\* ---------- /); return kilde.slice(s, s + 1 + r); };
const sha = t => createHash('sha256').update(t).digest('hex');
for (const dsf of [3, 2, 1]) test.describe(`devicePixelRatio ${dsf}`, () => {
  test.use({ viewport: vp([390, 844]), deviceScaleFactor: dsf });
  test(`AK3: med devicePixelRatio ${dsf} tegnes kartet med pixelRatio ${Math.min(2, dsf)}${dsf === 3 ? ', og eksportkoden er uendret' : ''}`, async ({ page }) => {
    if (dsf === 3) {
      expect(sha(fn('runExport')), 'runExport er endret').toBe('c1ab384faa9b11560be0f470aee8234321eca1ae8c4e0e1c69b1f7b868bc7047');
      expect(sha(fn('drawFrame')), 'drawFrame er endret').toBe('fa026c3bf13ee3025c214b403eebb00c5d08cd5952b52a65ea1a8e9401353ad1');
    }
    const feil = await start(page); await lokal(page);
    const les = () => page.evaluate(() => { const c = map.getCanvas(); return { dpr: devicePixelRatio, pr: map.getPixelRatio(), w: c.width, cw: c.clientWidth }; });
    let r = await les();
    expect(r.dpr).toBe(dsf);
    expect(r.pr).toBe(Math.min(2, dsf));
    expect(Math.abs(r.w - r.cw * r.pr)).toBeLessThanOrEqual(1);
    await aapneTurDirekte(page);
    r = await les();
    expect(r.pr, 'i turvisningen').toBe(Math.min(2, dsf));
    expect(Math.abs(r.w - r.cw * r.pr)).toBeLessThanOrEqual(1);
    expect(feil).toEqual([]);
  });
});

/* ---------- AK4: teller for bilder per sekund ---------- */
test.describe('390×844', () => {
  test.use({ viewport: vp([390, 844]) });
  test('AK4: telleren finnes bare med ?fps, viser bilder/s og pikseltetthet, og dekker ingen knapper', async ({ page }) => {
    const lyttere = () => page.evaluate(() => ((map._listeners && map._listeners.render) || []).length + ((map._oneTimeListeners && map._oneTimeListeners.render) || []).length);
    const feil = await start(page); await lokal(page);
    expect(await page.locator('#fps').count(), '#fps finnes uten ?fps').toBe(0);
    const uten = await lyttere();

    feil.push(...await start(page, '?fps')); await lokal(page);
    const fps = page.locator('#fps'), tall = async () => { const m = (await fps.textContent()).match(/^(\d+) bilder\/s · (\d)×$/); return m ? +m[1] : NaN; };
    await expect(fps).toBeVisible();
    await expect(fps).toHaveText(/^\d+ bilder\/s · 2×$/);
    expect(await lyttere(), 'telleren lytter ikke på kartets render').toBeGreaterThan(uten);
    const plassering = () => page.evaluate(() => {
      const f = document.querySelector('#fps'), r = f.getBoundingClientRect(), s = document.querySelector('#stage').getBoundingClientRect();
      const knapper = [...document.querySelectorAll('button, select, a[href], input, [role=slider]')].filter(window.__m.synlig).filter(b => { const q = b.getBoundingClientRect(); return q.left < r.right && q.right > r.left && q.top < r.bottom && q.bottom > r.top; }).map(window.__m.navn);
      return { pe: getComputedStyle(f).pointerEvents, iKartet: r.left >= s.left && r.right <= s.right && r.top >= s.top && r.bottom <= s.bottom, oppeTilVenstre: r.left + r.width / 2 < s.left + s.width / 2 && r.top + r.height / 2 < s.top + s.height / 2, knapper };
    });
    expect(await plassering()).toEqual({ pe: 'none', iKartet: true, oppeTilVenstre: true, knapper: [] });
    await aapneTur(page);
    expect(await plassering(), 'i turvisningen').toEqual({ pe: 'none', iKartet: true, oppeTilVenstre: true, knapper: [] });
    await trykk(page.locator('#playBtn'));
    await expect.poll(tall, { timeout: 10_000, message: 'telleren viser 0 under avspilling' }).toBeGreaterThan(0);
    await trykk(page.locator('#playBtn'));
    await expect.poll(tall, { timeout: 15_000, message: 'telleren viser ikke 0 når turen står stille' }).toBe(0);
    expect(feil).toEqual([]);
  });
  // Delt ut av testen over så de kan kjøre samtidig (avgjort av Martin 29.10.2026).
  test('AK4: med ?fps&pr=3 tegnes kartet med pikseltetthet 3, og telleren viser 3×', async ({ page }) => {
    const feil = await start(page, '?fps&pr=3'); await lokal(page);
    await expect(page.locator('#fps')).toHaveText(/^\d+ bilder\/s · 3×$/);
    expect(await page.evaluate(() => map.getPixelRatio())).toBe(3);
    expect(feil).toEqual([]);
  });
});

/* ---------- AK5: ingen sidescrolling, ingenting utenfor ---------- */
test('AK5: i alle fire vinduene: ingen sidescrolling, og knappene overlapper ikke og ligger innenfor vinduet', async ({ page, browserName }) => {
  const mine = ALLE.filter(v => NETTLESER[navn(v)] === browserName);
  const oppsett = (hvor, w) => page.evaluate(([hvor, w]) => {
    const M = window.__m, p = [], d = document.documentElement;
    if (d.scrollWidth > w) p.push(`${hvor}: siden er ${d.scrollWidth} px bred`);
    if (innerWidth > w) p.push(`${hvor}: innerWidth er ${innerWidth}`);
    const els = [...document.querySelectorAll('.top button, .top select, #fane button, #tilbake, #kartBtn, #addPoiBtn, #arkHandtak, #playBtn, #durSel, #scrub')].filter(M.synlig);
    for (const e of els) if (!M.innenfor(e)) p.push(`${hvor}: ${M.navn(e)} ligger utenfor vinduet`);
    for (let i = 0; i < els.length; i++) for (let j = i + 1; j < els.length; j++) {
      const a = els[i], b = els[j]; if (a.contains(b) || b.contains(a)) continue;
      const r = a.getBoundingClientRect(), q = b.getBoundingClientRect(), x = Math.min(r.right, q.right) - Math.max(r.left, q.left), y = Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top);
      if (x > 1 && y > 1) p.push(`${hvor}: ${M.navn(a)} overlapper ${M.navn(b)}`);
    }
    if (!document.querySelector('#auth').hidden && !M.innenfor(document.querySelector('#loginForm'))) p.push(`${hvor}: innloggingen ligger utenfor vinduet`);
    return p;
  }, [hvor, w]);
  const rundt = async hvor => { const p = []; for (const v of mine) { await page.setViewportSize(vp(v)); await page.waitForTimeout(400); p.push(...await oppsett(`${hvor}, ${navn(v)}`, v[0])); } await page.setViewportSize(vp(mine[0])); await page.waitForTimeout(400); return p; };
  await page.setViewportSize(vp(mine[0]));
  const feil = await start(page), problemer = [];
  problemer.push(...await rundt('innloggingen'));
  await lokal(page);
  problemer.push(...await rundt('turlista'));
  await fane(page, 'Analyse');
  problemer.push(...await rundt('analysen'));
  await fane(page, 'Turer');
  await aapneTur(page);
  await lukkArk(page);
  problemer.push(...await rundt('turen med arket lukket'));
  await aapneArk(page);
  problemer.push(...await rundt('turen med arket åpent'));
  expect(problemer).toEqual([]);
  expect(feil).toEqual([]);
});

/* ---------- AK6 og AK7: trykkflater og tekst ---------- */
for (const v of STAAENDE) test.describe(navn(v), () => {
  test.use({ viewport: vp(v) });
  test(`AK6 og AK7: ${navn(v)}: trykkflater på minst 44×44 px, tekst på minst 12 px og felt på minst 16 px i alle visningene`, async ({ page }) => {
    const flater = [], tekst = [], sett = [], feil = await start(page);
    await visninger(page, async (hvor, omr) => {
      if (hvor === 'turen') await sentrerPaaMerke(page);
      sett.push(hvor);
      flater.push(...(await page.evaluate(o => window.__m.trykkflater(o), omr)).map(f => `${hvor}: ${f}`));
      tekst.push(...(await page.evaluate(o => window.__m.tekst(o), omr)).map(f => `${hvor}: ${f}`));
    });
    expect(sett.length, 'alle visningene er med').toBe(11);
    expect(await page.evaluate(() => window.__m.aleneOk), 'ingen observasjonsmerker alene med trykkflate på 44×44 px').toBe(true);
    expect(flater, 'trykkflater under 44×44 px (AK6)').toEqual([]);
    expect(tekst, 'tekst under 12 px eller felt under 16 px (AK7)').toEqual([]);
    expect(feil).toEqual([]);
  });
});

/* AK6: trykk i kartet. Testpunktene: 18 px under et observasjonspunkt, og 18 px fra ruten på tvers av den. */
async function obsPunkt(page, avstand) {
  return page.evaluate(async avstand => {
    const fs = map.querySourceFeatures('all-obs').sort((a, b) => (a.properties.count || 1) - (b.properties.count || 1));
    for (const f of fs) {
      const [lon, lat] = f.geometry.coordinates;
      map.jumpTo({ center: [lon, lat], zoom: 15, pitch: 0, bearing: 0 }); await mapIdle(30000);
      const r = map.getContainer().getBoundingClientRect(), q = map.project([lon, lat]), x = r.left + q.x, y = r.top + q.y + avstand, h = document.elementFromPoint(x, y);
      if (!h || !h.classList.contains('maplibregl-canvas')) continue;
      const naer = map.queryRenderedFeatures([[q.x - 40, q.y + avstand - 40], [q.x + 40, q.y + avstand + 40]], { layers: ['obs-circle'] });
      if (naer.length === 1) return { x, y, id: f.properties.id };
    }
    return null;
  }, avstand);
}
async function rutePunkt(page, avstand) {
  return page.evaluate(async avstand => {
    const T = state.T, i0 = Math.floor(T.n / 2), m = T.pts[i0];
    map.jumpTo({ center: [m.lon, m.lat], zoom: 15, pitch: 0, bearing: 0 }); await mapIdle(30000);
    setProgress(0, true);
    const r = map.getContainer().getBoundingClientRect(), pts = T.pts.map(p => { const q = map.project([p.lon, p.lat]); return { x: q.x + r.left, y: q.y + r.top }; });
    const avst = (x, y) => { let b = Infinity; for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], c = pts[i], dx = c.x - a.x, dy = c.y - a.y, l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / l)) : 0; b = Math.min(b, Math.hypot(x - a.x - t * dx, y - a.y - t * dy)); } return b; };
    for (let k = 0; k < 600; k++) {
      const i = i0 + (k % 2 ? -1 : 1) * Math.ceil(k / 2) * 3; if (i < 2 || i > T.n - 3) continue;
      const a = pts[i - 2], c = pts[i + 2], dx = c.x - a.x, dy = c.y - a.y, l = Math.hypot(dx, dy); if (l < 4) continue;
      for (const s of [1, -1]) {
        const x = pts[i].x - s * dy / l * avstand, y = pts[i].y + s * dx / l * avstand;
        if (x < r.left + 60 || x > r.right - 60 || y < r.top + 60 || y > r.bottom - 60) continue;
        if (Math.abs(avst(x, y) - avstand) > 0.5) continue;
        const h = document.elementFromPoint(x, y); if (!h || !h.classList.contains('maplibregl-canvas')) continue;
        if (map.queryRenderedFeatures([[x - r.left - 40, y - r.top - 40], [x - r.left + 40, y - r.top + 40]], { layers: ['obs-circle'] }).length) continue;
        return { x, y, px: pts[i].x, py: pts[i].y };
      }
    }
    return null;
  }, avstand);
}
const markorAvstand = (page, p) => page.evaluate(p => { const r = map.getContainer().getBoundingClientRect(), q = map.project(posMarker.getLngLat()); return Math.hypot(r.left + q.x - p.px, r.top + q.y - p.py); }, p);
test.describe('390×844', () => {
  test.use({ viewport: vp([390, 844]) });
  test('AK6: 390×844: trykk 18 px fra et observasjonspunkt åpner det, og 18 px fra ruten flytter markøren dit', async ({ page }) => {
    const feil = await start(page); await lokal(page); await aapneTurDirekte(page);
    const o = await obsPunkt(page, 18);
    expect(o, 'fant ikke et observasjonspunkt alene i kartet').toBeTruthy();
    await page.touchscreen.tap(o.x, o.y);
    await expect(page.locator('#poiCard:visible, #arkTreff:visible').first(), 'trykk 18 px fra observasjonspunktet åpnet det ikke').toBeVisible();
    await aapneTurDirekte(page);
    const r = await rutePunkt(page, 18);
    expect(r, 'fant ikke et punkt 18 px fra ruten').toBeTruthy();
    await page.touchscreen.tap(r.x, r.y);
    await expect.poll(() => page.evaluate(() => state.progress), { message: 'trykk 18 px fra ruten flyttet ikke markøren' }).toBeGreaterThan(0);
    expect(await markorAvstand(page, r)).toBeLessThan(25);
    expect(feil).toEqual([]);
  });
});

/* ---------- AK6, AK7 og AK12 med mus: knapper, tekst og treffsikkerhet ---------- */
test.describe('mus 1280×720', () => {
  test.use(MUS);
  test('AK6, AK7 og AK12 (mus): knappene, tallraden, trykk i kartet og filvelgeren', async ({ page }) => {
    const feil = await start(page); await lokal(page);
    expect(await page.evaluate(() => document.querySelector('#gpxInput').getAttribute('accept'))).toBe('.gpx,.tcx,.fit,application/gpx+xml,application/vnd.garmin.tcx+xml,application/xml,text/xml');
    await aapneTurDirekte(page);
    const m = await page.evaluate(() => ({ btn: document.querySelector('#merBtn').getBoundingClientRect().height, play: document.querySelector('#playBtn').getBoundingClientRect().height, ro: Math.min(...[...document.querySelectorAll('.ro, .ro *')].filter(e => e.textContent.trim()).map(e => parseFloat(getComputedStyle(e).fontSize))), coarse: matchMedia('(pointer: coarse)').matches }));
    expect(m.coarse).toBe(false);
    expect(m.btn, 'knappene').toBeGreaterThanOrEqual(34);
    expect(m.play, 'avspillingsknappen').toBeGreaterThanOrEqual(38);
    expect(m.ro, 'teksten i .ro').toBeGreaterThanOrEqual(14);
    let o = await obsPunkt(page, 22);
    expect(o).toBeTruthy();
    await page.mouse.click(o.x, o.y);
    await page.waitForTimeout(500);
    await expect(page.locator('#poiCard'), 'klikk 22 px fra observasjonspunktet åpnet det').toBeHidden();
    o = await obsPunkt(page, 3);
    await page.mouse.click(o.x, o.y);
    await expect(page.locator('#poiCard')).toBeVisible();
    await page.locator('#poiCard [data-act="close"]').click();
    let r = await rutePunkt(page, 22);
    expect(r).toBeTruthy();
    await page.mouse.click(r.x, r.y);
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => state.progress), 'klikk 22 px fra ruten flyttet markøren').toBe(0);
    r = await rutePunkt(page, 4);
    await page.mouse.click(r.x, r.y);
    await expect.poll(() => page.evaluate(() => state.progress)).toBeGreaterThan(0);
    expect(feil).toEqual([]);
  });
});

/* ---------- AK7: zoom er ikke sperret ---------- */
test('AK7: viewport-taggen sperrer ikke zoom, og touch-action på html og body tillater klyping', async ({ page }) => {
  const meta = kilde.match(/<meta name="viewport" content="([^"]*)">/)[1];
  expect(meta).not.toMatch(/maximum-scale|minimum-scale|user-scalable/);
  await start(page);
  const ta = await page.evaluate(() => [getComputedStyle(document.documentElement).touchAction, getComputedStyle(document.body).touchAction]);
  for (const t of ta) expect(['auto', 'manipulation']).toContain(t);
  // Feltene på innloggingsskjermen er minst 16 px, så iPhone ikke zoomer inn i dem.
  expect(await page.evaluate(() => window.__m.tekst(['#auth']))).toEqual([]);
});

/* ---------- AK8: logge inn ---------- */
const SUPABASE = kilde.match(/supabaseUrl:'(https:\/\/[\w-]+\.supabase\.co)'/)[1];
const EIER = { id: '5b2d0c7e-6f1a-4c3b-9d8e-1a2b3c4d5e6f', email: 'jeger@example.com', aud: 'authenticated', role: 'authenticated' };
const SKYTUR = { id: '0f6e2a9c-3b4d-4e5f-8a7b-6c5d4e3f2a1b', owner: EIER.id, name: 'Skyturen (test)', area: null, started_at: '2025-09-21T08:00:00Z', distance_m: 4000, gain_m: 200, duration_s: 7200, participants: null, with_dog: false, dogs: null, bag: 0, notes: null, conditions: {}, weather: null, weather_summary: null, track_simple: null, effort: null, source_id: null };
function lagSky() {
  const kall = [], exp = Math.floor(Date.now() / 1000) + 3600;
  const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
  const token = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: EIER.id, email: EIER.email, role: 'authenticated', exp })}.falsk-signatur`;
  async function rute(route, req) {
    const url = new URL(req.url()), metode = req.method(), h = req.headers();
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': h['access-control-request-headers'] || '*', 'access-control-allow-methods': 'GET,POST,PATCH,DELETE,OPTIONS' };
    if (metode === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    kall.push(`${metode} ${url.pathname}`);
    const json = (status, body) => route.fulfill({ status, headers: cors, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.pathname === '/auth/v1/token') return json(200, { access_token: token, token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: 'falsk-refresh', user: EIER });
    if (url.pathname === '/auth/v1/user') return json(200, EIER);
    if (url.pathname.startsWith('/auth/v1/')) return route.fulfill({ status: 204, headers: cors });
    if (url.pathname.startsWith('/functions/v1/klokke')) return json(200, []);
    if (url.pathname === '/rest/v1/trips') return json(200, metode === 'GET' ? [SKYTUR] : []);
    if (url.pathname.startsWith('/rest/v1/')) return json(200, []);
    return json(404, { message: 'ukjent' });
  }
  return { kall, rute };
}

/* ---------- flytene: AK8–AK13 ---------- */
const GPX = `<?xml version="1.0"?><gpx version="1.1" creator="test" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>Mobiltur (test)</name><trkseg>${
  Array.from({ length: 60 }, (_, i) => `<trkpt lat="${(69.6 + i * 0.0003).toFixed(6)}" lon="${(18.9 + i * 0.0004).toFixed(6)}"><ele>${300 + i}</ele><time>${new Date(Date.parse('2025-09-21T08:00:00Z') + i * 30_000).toISOString()}</time></trkpt>`).join('')}</trkseg></trk></gpx>`;
// Knappen ligger innenfor vinduet og tar imot trykk, eventuelt etter at dialogen er scrollet fram til den.
const naas = (page, sel) => page.evaluate(s => { const e = document.querySelector(s); if (!window.__m.synlig(e)) return 'skjult'; window.__m.vis(e); return window.__m.innenfor(e) && window.__m.treffer(e) ? 'ok' : `${s} ligger utenfor vinduet eller er dekket`; }, sel);

for (const v of STAAENDE) test.describe(navn(v), () => {
  test.use({ viewport: vp(v) });

  test(`AK8: ${navn(v)}: innlogging med trykk viser turlista`, async ({ page }) => {
    const sky = lagSky();
    await page.route(url => url.href.startsWith(SUPABASE + '/'), sky.rute);
    const feil = await start(page);
    await trykk(page.locator('#lEmail')); await page.locator('#lEmail').fill(EIER.email);
    await trykk(page.locator('#lPw')); await page.locator('#lPw').fill('hemmelig-passord');
    await trykk(page.locator('#lBtn'));
    await expect(page.locator('#auth')).toBeHidden({ timeout: 30_000 });
    await expect(page.locator('.trip', { hasText: 'Skyturen' })).toBeAttached({ timeout: 30_000 });
    expect(sky.kall).toContain('POST /auth/v1/token');
    await etterInnlogging(page);
    await expect.poll(() => forste(page)).toBe(true);
    expect(await listeFyller(page), 'turlista fyller ikke skjermen etter innlogging').toBe(true);
    expect(feil).toEqual([]);
  });

  test(`AK9: ${navn(v)}: et rypetreff lagres på én skjerm med seks trykk, med kartet synlig og «Lagre» innenfor vinduet`, async ({ page }) => {
    const feil = await start(page); await lokal(page); await aapneTur(page);
    await page.evaluate(() => setProgress(0.35, true));
    const for0 = await page.evaluate(() => state.pois.map(p => p.id));
    const lagre = async hvor => expect(await page.evaluate(() => { const e = document.querySelector('#tsLagre'); return window.__m.synlig(e) && window.__m.innenfor(e) && window.__m.treffer(e); }), `${hvor}: «Lagre» er ikke synlig`).toBe(true);
    let antallTrykk = 0;
    const t = async l => { antallTrykk++; await trykk(l); };
    await t(page.locator('#addPoiBtn'));
    await expect(page.locator('#treffSkjema')).toBeVisible();
    await page.waitForTimeout(500);
    for (const g of ['Antall fugler', 'Skudd', 'Art', 'Hvor satt de?']) await expect(page.locator('#treffSkjema').getByRole('group', { name: g }), g).toBeVisible();
    expect(await page.evaluate(() => { const y = document.querySelector('#treffSkjema').getBoundingClientRect().top, h = document.elementFromPoint(innerWidth / 2, y / 2); return y > 100 && !!h && !!h.closest('#map'); }), 'kartet synes ikke over skjemaet').toBe(true);
    await lagre('nytt skjema');
    // Ingenting er valgt: skjemaet blir stående, og en melding sier hvorfor.
    await trykk(page.locator('#tsLagre'));
    await expect(page.locator('#toast')).toBeVisible();
    await expect(page.locator('#treffSkjema')).toBeVisible();
    expect(await page.evaluate(() => state.pois.length)).toBe(for0.length);
    for (const [g, k] of [['Antall fugler', '3'], ['Skudd', 'Bom'], ['Art', 'Lirype'], ['Hvor satt de?', 'Vier']]) {
      await t(valg(page, g, k));
      await expect(valg(page, g, k)).toHaveAttribute('aria-pressed', 'true');
      await lagre(g);
    }
    await t(page.locator('#tsLagre'));
    await expect(page.locator('#treffSkjema')).toBeHidden({ timeout: 15_000 });
    expect(antallTrykk, 'antall trykk').toBeLessThanOrEqual(6);
    const ny = await page.evaluate(async ider => { const p = (await store.listObs(state.trip.id)).filter(p => !ider.includes(p.id)); return { n: p.length, ...p[0], andel: p[0].d / state.T.total }; }, for0);
    expect(ny).toMatchObject({ n: 1, kind: 'rype', count: 3, species: 'Lirype', outcome: 'bom', shot: 0, habitat: 'vier' });
    expect(ny.andel, 'treffet står ikke der markøren sto').toBeCloseTo(0.35, 2);
    expect(ny.seen_at, 'klokkeslettet mangler').toBeTruthy();
    expect(ny.lat && ny.lon).toBeTruthy();
    await aapneArk(page);
    await expect(page.locator(`#ark .poi-row[data-id="${ny.id}"]`).or(page.locator(`#arkTreff[data-id="${ny.id}"]`)).first(), 'treffet står ikke i arket').toBeAttached();
    expect(feil).toEqual([]);
  });

  test(`AK9: ${navn(v)}: «Mer» viser resten av feltene, stand vises bare med hund, og «Lagre og neste» går til neste treff uten detaljer`, async ({ page }) => {
    const feil = await start(page); await lokal(page); await aapneTur(page);
    await trykk(page.locator('#addPoiBtn'));
    const s = page.locator('#treffSkjema');
    await expect(s).toBeVisible();
    await expect(s.getByText('Hunden tok stand')).toBeVisible();
    await expect(s.getByLabel('Notat')).toBeHidden();
    await trykk(page.locator('#tsMer'));
    for (const felt of ['Klokkeslett', 'Bilde eller video', 'Notat', 'Ta med i video']) await expect(s.getByLabel(felt), felt).toBeAttached();
    await s.getByLabel('Notat').fill('Satt under brattkanten');
    await trykk(valg(page, 'Skudd', 'Skjøt ikke'));
    await trykk(page.locator('#tsLagre'));
    await expect(s).toBeHidden({ timeout: 15_000 });
    expect(await page.evaluate(async () => (await store.listObs(state.trip.id)).filter(p => p.note === 'Satt under brattkanten' && p.outcome === 'ikke').length)).toBe(1);

    const ider = await leggTilTreff(page, [{ f: 0.3 }, { f: 0.6 }]);
    await aapneArk(page);
    await trykk(page.locator('#ark button:visible', { hasText: 'Fyll ut' }).first());
    await expect(s).toBeVisible();
    await expect(page.locator('#tsLagre')).toHaveText(/Lagre og neste/);
    await trykk(valg(page, 'Art', 'Fjellrype'));
    await trykk(page.locator('#tsLagre'));
    await expect(page.locator('#tsLagre'), 'det siste treffet har ikke et neste').toHaveText(/^\s*Lagre\s*$/);
    await expect(valg(page, 'Art', 'Fjellrype'), 'valget fra forrige treff henger igjen').toHaveAttribute('aria-pressed', 'false');
    await trykk(valg(page, 'Art', 'Lirype'));
    await trykk(page.locator('#tsLagre'));
    await expect(s).toBeHidden({ timeout: 15_000 });
    expect(await page.evaluate(async ider => (await store.listObs(state.trip.id)).filter(p => ider.includes(p.id)).sort((a, b) => a.d - b.d).map(p => p.species), ider)).toEqual(['Fjellrype', 'Lirype']);

    // En tur uten hund har ikke «Hunden tok stand».
    await page.evaluate(async () => { await openTrip(state.trips.find(t => t.name === 'Uten hund i Tromsdalen (eksempel)').id); await mapIdle(30000); });
    await trykk(page.locator('#addPoiBtn'));
    await expect(s).toBeVisible();
    await expect(s.getByText('Hunden tok stand')).toBeHidden();
    expect(feil).toEqual([]);
  });

  test(`AK10: ${navn(v)}: langt trykk på kartet åpner skjemaet én gang på det stedet, kort eller flyttet trykk gjør det ikke, og kartet markerer ikke tekst`, async ({ page, browserName }) => {
    expect(/-webkit-touch-callout:\s*none/.test(kilde), 'index.html setter ikke -webkit-touch-callout: none').toBe(true);
    const feil = await start(page); await lokal(page); await aapneTurDirekte(page);
    const css = await page.evaluate(() => Object.fromEntries(['#map', '#map .maplibregl-canvas'].map(s => {
      const cs = getComputedStyle(document.querySelector(s));
      return [s, { velg: cs.userSelect || cs.webkitUserSelect, meny: CSS.supports('-webkit-touch-callout', 'none') ? cs.webkitTouchCallout : 'none' }];
    })));
    for (const [s, c] of Object.entries(css)) expect(c, s).toEqual({ velg: 'none', meny: 'none' });
    if (browserName === 'chromium') {
      const cdp = await page.context().newCDPSession(page);
      // Teller hver gang skjemaet går fra skjult til synlig.
      await page.evaluate(() => {
        window.__aapnet = 0; let for0 = false;
        const les = () => { const n = window.__m.synlig(document.querySelector('#treffSkjema')); if (n && !for0) window.__aapnet++; for0 = n; };
        new MutationObserver(les).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden', 'class', 'style'] });
      });
      const hold = async (ms, { flytt = false, meny = false } = {}) => {
        await aapneTurDirekte(page);
        const p = await kartpunkt(page), sted = await page.evaluate(p => { const r = map.getContainer().getBoundingClientRect(), a = map.unproject([p.x - r.left, p.y - r.top]), b = map.unproject([p.x - r.left + 1, p.y - r.top]); window.__aapnet = 0; return { lat: a.lat, lon: a.lng, px: Math.abs(b.lng - a.lng) }; }, p);
        const t0 = Date.now();
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p.x, y: p.y }] });
        if (flytt) { await page.waitForTimeout(100); for (let i = 1; i <= 5; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: p.x + i * 8, y: p.y }] }); }
        if (meny) {
          await page.waitForTimeout(Math.max(0, 500 - (Date.now() - t0)));
          await page.evaluate(([x, y]) => document.elementFromPoint(x, y).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 2 })), [p.x, p.y]);
        }
        await page.waitForTimeout(Math.max(0, ms - (Date.now() - t0)));
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await page.waitForTimeout(600);
        return { sted, ...(await page.evaluate(() => ({ aapnet: window.__aapnet, synlig: window.__m.synlig(document.querySelector('#treffSkjema')) }))) };
      };
      const lukk = async () => { await trykk(page.locator('#tsLukk')); await expect(page.locator('#treffSkjema')).toBeHidden(); };
      let r = await hold(800);
      expect([r.aapnet, r.synlig], 'holdt i 800 ms').toEqual([1, true]);
      // Treffet lagres der fingeren var, høyst 25 px unna.
      const for0 = await page.evaluate(() => state.pois.map(p => p.id));
      await trykk(valg(page, 'Art', 'Lirype'));
      await trykk(page.locator('#tsLagre'));
      await expect(page.locator('#treffSkjema')).toBeHidden({ timeout: 15_000 });
      const ny = await page.evaluate(async ider => (await store.listObs(state.trip.id)).find(p => !ider.includes(p.id)), for0);
      expect(Math.abs(ny.lon - r.sted.lon) / r.sted.px, 'treffet ligger for langt fra fingeren').toBeLessThan(25);
      expect(Math.abs(ny.lat - r.sted.lat) / Math.cos(r.sted.lat * Math.PI / 180) / r.sted.px).toBeLessThan(25);
      r = await hold(800, { meny: true });
      expect([r.aapnet, r.synlig], 'holdt i 800 ms med contextmenu underveis').toEqual([1, true]);
      await lukk();
      r = await hold(300);
      expect([r.aapnet, r.synlig], 'holdt i 300 ms').toEqual([0, false]);
      r = await hold(800, { flytt: true });
      expect([r.aapnet, r.synlig], 'flyttet under trykket').toEqual([0, false]);
    }
    expect(feil).toEqual([]);
  });

  test(`AK11: ${navn(v)}: arket viser turen, treffene og knappene, et treff vises i kartet og arket, og kartvalgene er komplette`, async ({ page }) => {
    const feil = await start(page); await lokal(page); await aapneTur(page);
    await aapneArk(page);
    const sist = sel => expect.poll(() => page.evaluate(s => {
      const rot = document.querySelector(s), e = [...rot.querySelectorAll('button, input, select, label')].filter(window.__m.synlig).pop();
      if (!e) return false; window.__m.vis(e); return window.__m.innenfor(e, 1) && window.__m.treffer(e);
    }, sel), { message: `det siste i ${sel} kan ikke scrolles fram` }).toBe(true);
    for (const k of ['Rediger turen', 'Annet punkt', 'Presenter', 'Lag video']) await expect(page.locator('#ark button:visible', { hasText: k }), k).toHaveCount(1);
    await expect(page.locator('#ark'), 'navnet på turen').toContainText(TUR);
    await expect(page.locator('#ark .poi-row')).toHaveCount(await page.evaluate(() => state.pois.length));
    await sist('#ark');
    const id = await page.evaluate(() => state.pois.filter(p => p.kind === 'rype').sort((a, b) => a.d - b.d)[3].id);
    await trykk(page.locator(`#ark .poi-row[data-id="${id}"]`));
    await expect(page.locator(`#arkTreff[data-id="${id}"]`)).toBeVisible();
    await expect.poll(() => page.evaluate(id => {
      const p = state.pois.find(p => p.id === id), r = map.getContainer().getBoundingClientRect(), q = map.project([p.lon, p.lat]);
      return r.left + q.x > 0 && r.left + q.x < innerWidth && r.top + q.y > 0 && r.top + q.y < document.querySelector('#ark').getBoundingClientRect().top;
    }, id), { message: 'treffet synes ikke i kartet over arket', timeout: 10_000 }).toBe(true);

    await aapneTurDirekte(page);
    await lukkArk(page);
    await trykk(page.locator('#kartBtn'));
    const k = page.locator('#kartvalg');
    await expect(k).toBeVisible();
    for (const t of ['Oversikt', 'Følg', '3D', '2D', 'Satellitt', 'Kartverket', 'OpenTopoMap', 'Dag', 'Midnattssol', 'Polarnatt']) await expect(k.getByRole('button', { name: t }).first(), t).toBeAttached();
    for (const id of ['#exag', '#hsToggle', '#routeToggle', '#poiToggle', '#otherObsToggle', '#colorMode']) await expect(k.locator(id), id).toBeAttached();
    await sist('#kartvalg');
    await trykk(k.getByRole('button', { name: 'Kartverket' }));
    await expect(k.getByRole('button', { name: 'Kartverket' })).toHaveClass(/\bon\b/);
    await trykk(k.locator('[data-close]').first());
    await expect(k).toBeHidden();
    expect(feil).toEqual([]);
  });

  test(`AK12: ${navn(v)}: «Ny tur» åpner filvelgeren uten filter, en GPX-fil lagres som tur, og en feil fil gir en melding`, async ({ page }) => {
    const feil = await start(page); await lokal(page);
    expect(await page.evaluate(() => document.querySelector('#gpxInput').getAttribute('accept')), 'filvelgeren har accept på berøringsskjerm').toBeNull();
    const velg = async fil => { const [v] = await Promise.all([page.waitForEvent('filechooser'), trykk(page.locator('#newTripBtn:visible'))]); await v.setFiles(fil); };
    await velg({ name: 'mobiltur.gpx', mimeType: 'application/gpx+xml', buffer: Buffer.from(GPX) });
    await expect(page.locator('#tripModal')).toBeVisible();
    expect(await naas(page, '#tSave')).toBe('ok');
    await trykk(page.locator('#tSave'));
    await expect(page.locator('#tripModal')).toBeHidden({ timeout: 30_000 });
    // Etter «Lagre tur» laster appen jaktloggen og åpner så turen. Testen går tilbake først når turen er åpnet
    // (lastingen er borte), ellers kan openTrip bli ferdig etter at testen har gått tilbake (avgjort av Martin 29.10.2026).
    await page.waitForFunction(() => state.view === 'trip' && !!state.trip && state.trip.name === 'Mobiltur (test)' && document.querySelector('#loading').hidden);
    await tilbake(page);
    await page.waitForFunction(() => state.view === 'log');
    await expect.poll(() => page.evaluate(() => {
      const t = [...document.querySelectorAll('.trip')].find(e => e.textContent.includes('Mobiltur (test)'));
      if (!t) return false;
      window.__m.vis(t); return window.__m.innenfor(t) && window.__m.treffer(t);
    }), { message: 'den nye turen står ikke i lista' }).toBe(true);
    await velg({ name: 'notat.txt', mimeType: 'text/plain', buffer: Buffer.from('Dette er ikke et spor') });
    await expect(page.locator('#toast')).toBeVisible();
    await expect(page.locator('#tripModal')).toBeHidden();
    expect(feil).toEqual([]);
  });

  test(`AK13: ${navn(v)}: «Presenter» og «Lag video» står i arket og virker, og ligger ikke over kartet`, async ({ page }) => {
    const feil = await start(page); await lokal(page); await aapneTur(page);
    await lukkArk(page);
    expect(await page.evaluate(() => [...document.querySelectorAll('button')].filter(b => /Presenter|Lag video/.test(b.textContent) && window.__m.synlig(b) && !b.closest('#ark')).map(window.__m.navn)), 'knappene ligger over kartet').toEqual([]);
    await aapneArk(page);
    await trykk(page.locator('#ark button:visible', { hasText: 'Presenter' }));
    await expect(page.locator('body')).toHaveClass(/\bpresent\b/);
    await trykk(page.locator('#exitPresent'));
    await expect(page.locator('body')).not.toHaveClass(/\bpresent\b/);
    await aapneArk(page);
    await trykk(page.locator('#ark button:visible', { hasText: 'Lag video' }));
    await expect(page.locator('#exportModal')).toBeVisible();
    await trykk(page.locator('#expClose'));
    await expect(page.locator('#exportModal')).toBeHidden();
    expect(feil).toEqual([]);
  });
});

/* ---------- AK14: iPhone-feller i CSS ---------- */
test('AK14: index.html bruker ikke 100vh uten dvh, og tidslinja og dialogene har safe-area-inset-bottom', () => {
  const css = kilde.match(/<style>([\s\S]*?)<\/style>/)[1];
  const regler = css.split('}').map(r => { const d = r.split('{'); return { sel: (d[d.length - 2] || '').split(',').map(s => s.trim()), body: d[d.length - 1] || '' }; });
  expect(regler.filter(r => /100vh/.test(r.body) && !/dvh/.test(r.body)).map(r => r.sel.join(',')), 'regler med 100vh uten dvh').toEqual([]);
  const har = sels => regler.some(r => r.sel.some(s => sels.includes(s)) && /safe-area-inset-bottom/.test(r.body));
  expect(har(['.tl']), '.tl mangler env(safe-area-inset-bottom)').toBe(true);
  expect(har(['.modal', '.dialog', '.dialog footer', '.dialog > footer']), 'dialogene mangler env(safe-area-inset-bottom)').toBe(true);
});

/* ---------- AK15: tapt WebGL-kontekst ---------- */
test.describe('390×844', () => {
  test.use({ viewport: vp([390, 844]) });
  test('AK15: etter tapt og gjenopprettet WebGL-kontekst tegnes kartet og ruten, route-tail tegner uten feil, og avspillingen virker', async ({ page }) => {
    const feil = await start(page); await lokal(page); await aapneTurDirekte(page);
    await page.evaluate(async () => { setProgress(0.5, true); await mapIdle(30000); });
    const rute = () => page.evaluate(async () => {
      await new Promise(r => { map.once('render', r); map.triggerRepaint(); });
      const c = map.getCanvas(), g = document.createElement('canvas'); g.width = c.width; g.height = c.height;
      const x = g.getContext('2d'); x.drawImage(c, 0, 0); const d = x.getImageData(0, 0, g.width, g.height).data; let n = 0;
      for (let i = 0; i < d.length; i += 16) if (d[i] > 180 && d[i + 1] < 100 && d[i + 2] < 80) n++;
      return n;
    });
    expect(await rute(), 'ruten synes ikke før konteksten mistes').toBeGreaterThan(50);
    await page.evaluate(() => new Promise(res => { const c = map.getCanvas(), ext = map.painter.context.gl.getExtension('WEBGL_lose_context'); window.__ext = ext; c.addEventListener('webglcontextlost', () => res(), { once: true }); ext.loseContext(); }));
    await page.waitForTimeout(300);
    await page.evaluate(() => new Promise(res => { map.getCanvas().addEventListener('webglcontextrestored', () => res(), { once: true }); window.__ext.restoreContext(); }));
    await page.evaluate(() => mapIdle(30000));
    await page.evaluate(() => {
      const imp = map.getLayer('route-tail').implementation, r = imp.render.bind(imp);
      window.__gl = { kall: 0, feil: [] };
      imp.render = (gl, ...a) => { while (gl.getError()) { /* tøm gamle feil */ } const ut = r(gl, ...a); window.__gl.kall++; const e = gl.getError(); if (e) window.__gl.feil.push(e); return ut; };
    });
    await page.evaluate(() => setPlaying(true));
    await page.waitForTimeout(1500);
    await page.evaluate(() => setPlaying(false));
    const gl = await page.evaluate(() => ({ ...window.__gl, progress: state.progress }));
    expect(gl.kall, 'route-tail tegnet ikke etter at konteksten kom tilbake').toBeGreaterThan(0);
    expect(gl.feil, 'WebGL-feil fra route-tail').toEqual([]);
    expect(gl.progress, 'avspillingen gikk ikke framover').toBeGreaterThan(0.5);
    expect(await rute(), 'ruten synes ikke etter at konteksten kom tilbake').toBeGreaterThan(50);
    expect(feil).toEqual([]);
  });
});

/* ---------- AK18: tekst overlapper ikke ---------- */
test('AK18: ingen synlige tekster i arket, over kartet eller i dialogene overlapper hverandre, i alle fire vinduene', async ({ page, browserName }) => {
  const mine = ALLE.filter(v => NETTLESER[navn(v)] === browserName), feil = [];
  await page.setViewportSize(vp(mine[0]));
  const err = await start(page);
  let sett = 0;
  await visninger(page, async (hvor, omr) => {
    sett++;
    for (const v of mine) {
      await page.setViewportSize(vp(v)); await page.waitForTimeout(400);
      feil.push(...(await page.evaluate(o => window.__m.tekstOverlapp(o), omr)).map(f => `${hvor}, ${navn(v)}: ${f}`));
    }
    await page.setViewportSize(vp(mine[0])); await page.waitForTimeout(400);
  });
  expect(sett).toBe(11);
  expect(feil).toEqual([]);
  expect(err).toEqual([]);
});

/* ---------- AK19, AK20 og AK25: analysen ---------- */
test('AK19: i Analyse starter den første valgknappen i hver rad på samme venstre kant, og en tom rute blant tallene har samme farge som de andre', async ({ page, browserName }) => {
  await page.setViewportSize(vp(mittVindu(browserName)));
  const feil = await start(page); await lokal(page);
  await fane(page, 'Analyse');
  await expect(page.locator('#ana')).toBeVisible();
  await trykk(page.locator('#anaFilter'));
  await expect(page.locator('#ana .ana-filters .chips').first()).toBeVisible();
  const r = await page.evaluate(() => {
    const k = document.querySelector('#ana .kpis');
    return {
      venstre: [...document.querySelectorAll('#ana .ana-filters .chips')].map(c => Math.round(c.querySelector('button').getBoundingClientRect().left)),
      flate: k && getComputedStyle(k).backgroundColor, rute: k && getComputedStyle(k.querySelector(':scope > div')).backgroundColor,
    };
  });
  expect(r.venstre.length, 'fant ikke valgradene').toBe(3);
  expect(Math.max(...r.venstre) - Math.min(...r.venstre), `venstre kant: ${r.venstre.join(', ')}`).toBeLessThanOrEqual(1);
  expect(r.flate, 'tom rute har en annen farge enn rutene med tall').toBe(r.rute);
  expect(feil).toEqual([]);
});

test('AK20: trykk på «Analyse» viser analysen i hele skjermen over menyen, uten turlista', async ({ page, browserName }) => {
  await page.setViewportSize(vp(mittVindu(browserName)));
  const feil = await start(page); await lokal(page);
  await fane(page, 'Analyse');
  await expect(page.locator('#ana')).toBeVisible();
  await expect(page.locator('.trip').first(), 'turlista vises over eller bak analysen').toBeHidden();
  const a = await midt(page, '#ana'), f = await midt(page, '#fane'), w = page.viewportSize().width;
  expect(a.l).toBeLessThanOrEqual(1);
  expect(a.r).toBeGreaterThanOrEqual(w - 1);
  expect(a.b, 'analysen går ikke ned til menyen').toBeGreaterThanOrEqual(f.t - 1);
  expect(await page.evaluate(() => window.__m.treffer(document.querySelector('#ana'))), 'noe dekker analysen').toBe(true);
  expect(feil).toEqual([]);
});

test('AK25: analysen viser ett diagram om gangen med svaret som overskrift og tekst på minst 14 px, sier fra under 50 treff, og filtrene virker', async ({ page, browserName }) => {
  await page.setViewportSize(vp(mittVindu(browserName)));
  const feil = await start(page); await lokal(page);
  await fane(page, 'Analyse');
  const ana = page.locator('#ana'), valgene = ana.locator('[role=group][aria-label=Diagram] button'), velger = page.locator('#anaVelg');
  await expect(ana).toBeVisible();
  expect(await valgene.count(), 'fant ikke valget av diagram').toBeGreaterThanOrEqual(5);
  const svar = new Set();
  for (let i = 0; i < await valgene.count(); i++) {
    // Listen med diagrammer åpnes fra én knapp, og lukkes når du har valgt.
    await trykk(velger);
    await trykk(valgene.nth(i));
    await expect(valgene.nth(i)).toHaveAttribute('aria-pressed', 'true');
    await expect(valgene.nth(i)).toBeHidden();
    const r = await page.evaluate(() => {
      const M = window.__m, d = [...document.querySelectorAll('#ana [data-diagram]')].filter(M.synlig);
      // Størrelsen slik den vises: SVG-tekst skaleres med viewBox.
      const tekst = d.flatMap(e => [...e.querySelectorAll('*')]).filter(e => M.synlig(e) && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()));
      const px = e => parseFloat(getComputedStyle(e).fontSize) * (e.ownerSVGElement ? Math.abs(e.getScreenCTM().a) : 1);
      return { antall: d.length, overskrift: d[0]?.querySelector('h2')?.textContent.trim() || '', tekster: tekst.length, smaa: tekst.filter(e => px(e) < 13.95).map(e => `${M.navn(e)}: ${px(e).toFixed(1)} px`), bred: document.documentElement.scrollWidth <= innerWidth };
    });
    expect(r.antall, 'flere diagrammer vises samtidig').toBe(1);
    expect(r.overskrift.length, 'svaret står ikke som overskrift').toBeGreaterThan(10);
    expect(r.tekster).toBeGreaterThan(2);
    expect(r.smaa, 'tekst under 14 px i diagrammet').toEqual([]);
    expect(r.bred).toBe(true);
    svar.add(r.overskrift);
  }
  expect(svar.size, 'overskriften er den samme for alle diagrammene').toBeGreaterThan(1);
  // Eksempelturene har 21 rypetreff. Med 40 til er det over 50.
  const n = () => page.evaluate(() => anaData().obs.length), advarsel = ana.getByText(/tilfeldige/);
  expect(await n()).toBeLessThan(50);
  await expect(advarsel.first()).toBeVisible();
  const alle = await n();
  await trykk(page.locator('#anaFilter'));
  await trykk(ana.locator('.ana-filters .chips button', { hasText: 'Fjellrype' }));
  expect(await n(), 'filteret for art virker ikke').toBeLessThan(alle);
  await trykk(ana.locator('.ana-filters .chips button', { hasText: 'Uten hund' }));
  await expect(ana.locator('.ana-filters .chips button', { hasText: 'Uten hund' })).toHaveClass(/\bon\b/);
  await page.evaluate(async () => {
    const t = state.trips[0], o = (await store.listObs(t.id)).find(p => p.kind === 'rype');
    for (let i = 0; i < 40; i++) await store.saveObs({ ...o, id: crypto.randomUUID() }, null);
    state.ana.species = 'all'; state.ana.dog = 'all'; await loadLog();
  });
  await fane(page, 'Turer');
  await fane(page, 'Analyse');
  expect(await n()).toBeGreaterThanOrEqual(50);
  await expect(advarsel).toHaveCount(0);
  expect(feil).toEqual([]);
});

/* ---------- AK21, AK22 og AK24: over kartet, siktet og flytting ---------- */
const siktested = page => page.evaluate(() => { const s = document.querySelector('#sikte').getBoundingClientRect(), r = map.getContainer().getBoundingClientRect(), q = map.unproject([s.left + s.width / 2 - r.left, s.top + s.height / 2 - r.top]); return { lat: q.lat, lon: q.lng, x: s.left + s.width / 2, y: s.top + s.height / 2 }; });
for (const v of STAAENDE) test.describe(navn(v), () => {
  test.use({ viewport: vp(v) });
  test(`AK21: ${navn(v)}: siktet står i ro midt i kartet mens kartet flyttes, og panelet har kort tekst og tydelige knapper`, async ({ page, browserName }) => {
    const feil = await start(page); await lokal(page); await aapneTur(page);
    await aapneArk(page);
    await trykk(page.locator('#ark button:visible', { hasText: 'Annet punkt' }));
    await expect(page.locator('#flytt')).toBeVisible();
    await expect(page.locator('#sikte')).toBeVisible();
    await expect(page.locator('#flyttOk')).toHaveText(/Bruk stedet/);
    await expect(page.locator('#flyttAvbryt')).toHaveText(/Avbryt/);
    await page.waitForTimeout(600);
    const for0 = await siktested(page), panel = await midt(page, '#flytt');
    expect(Math.abs(for0.x - v[0] / 2), 'siktet står ikke midt i bredden').toBeLessThanOrEqual(2);
    expect(Math.abs(for0.y - panel.t / 2), 'siktet står ikke midt i den synlige delen av kartet').toBeLessThanOrEqual(45);
    if (browserName === 'chromium') await dra(page, { x: v[0] / 2, y: for0.y + 30 }, { x: v[0] / 2 - 80, y: for0.y - 30 });
    else await page.evaluate(() => map.panBy([80, 60], { duration: 0 }));
    await page.evaluate(() => mapIdle(30000));
    const etter = await siktested(page);
    expect([Math.round(etter.x), Math.round(etter.y)], 'siktet flyttet seg').toEqual([Math.round(for0.x), Math.round(for0.y)]);
    expect(Math.hypot(etter.lat - for0.lat, etter.lon - for0.lon), 'kartet flyttet seg ikke under siktet').toBeGreaterThan(1e-5);
    const r = await page.evaluate(() => {
      const M = window.__m, h = document.querySelector('#flytt'), hr = h.getBoundingClientRect(), linjer = {};
      for (const b of M.tekstbiter(['#flytt'])) { const k = b.n.textContent.trim(); (linjer[k] = linjer[k] || new Set()).add(Math.round(b.t)); }
      const dekket = [...document.querySelectorAll('button, .maplibregl-ctrl button')].filter(b => !h.contains(b) && M.synlig(b)).filter(b => { const q = b.getBoundingClientRect(); return q.left < hr.right && q.right > hr.left && q.top < hr.bottom && q.bottom > hr.top; }).map(M.navn);
      const instruks = M.tekstbiter(['#flytt']).map(b => b.el).filter(e => !e.closest('button')), panelfarge = getComputedStyle(h).backgroundColor;
      const ramme = instruks.filter(e => { const cs = getComputedStyle(e); return e !== h && (cs.borderStyle !== 'none' || !['rgba(0, 0, 0, 0)', panelfarge].includes(cs.backgroundColor)); }).map(M.navn);
      const knapp = s => { const cs = getComputedStyle(document.querySelector(s)); return cs.backgroundColor !== 'rgba(0, 0, 0, 0)' && cs.backgroundColor !== panelfarge; };
      return { lange: Object.entries(linjer).filter(([, s]) => s.size > 2).map(([k, s]) => `«${k}»: ${s.size} linjer`), dekket, instruks: instruks.length, ramme, knapper: [knapp('#flyttOk'), knapp('#flyttAvbryt')] };
    });
    expect(r.lange, 'tekst over mer enn to linjer').toEqual([]);
    expect(r.dekket, 'panelet dekker knapper').toEqual([]);
    expect(r.instruks, 'instruksjonen mangler').toBeGreaterThan(0);
    expect(r.ramme, 'instruksjonen ser ut som en knapp').toEqual([]);
    expect(r.knapper, '«Bruk stedet» og «Avbryt» ser ikke ut som knapper').toEqual([true, true]);
    await trykk(page.locator('#flyttOk'));
    await expect(page.locator('#poiModal'), '«Bruk stedet» åpner ikke det nye punktet').toBeVisible();
    expect(feil).toEqual([]);
  });

  test(`AK22: ${navn(v)}: bare turnavnet, «Kart» og «Rypetreff» ligger over kartet, og kartet får plassen`, async ({ page }) => {
    const feil = await start(page); await lokal(page); await aapneTur(page);
    await lukkArk(page);
    const r = await page.evaluate(() => {
      const M = window.__m, ark = document.querySelector('#ark').getBoundingClientRect(), k = document.querySelector('#addPoiBtn').getBoundingClientRect();
      const over = [...document.querySelectorAll('button, a[href], select')].filter(b => M.synlig(b) && !b.closest('#ark, .maplibregl-ctrl-attrib') && !b.matches('.poi-mk')).map(b => b.id).sort();
      return { over, tekst: ['#tilbake', '#kartBtn', '#addPoiBtn'].map(s => document.querySelector(s).textContent.trim()), hoyre: innerWidth - k.right, overArk: ark.top - k.bottom, kart: ark.top / innerHeight };
    });
    expect(r.over, 'det ligger noe annet over kartet').toEqual(['addPoiBtn', 'kartBtn', 'tilbake']);
    expect(r.tekst[0]).toContain('Rypejakt Tromsdalstinden');
    expect(r.tekst.slice(1)).toEqual(['Kart', 'Observasjon']);
    expect(r.hoyre, '«Observasjon» står ikke til høyre').toBeLessThanOrEqual(24);
    expect(r.overArk, '«Observasjon» står ikke rett over arket').toBeGreaterThanOrEqual(0);
    expect(r.overArk).toBeLessThanOrEqual(32);
    if (navn(v) === '390×844') expect(r.kart, `kartet er ${Math.round(r.kart * 100)} % av vinduet`).toBeGreaterThanOrEqual(0.65);
    expect(feil).toEqual([]);
  });

  test(`AK24: ${navn(v)}: «Flytt» fra et valgt treff og fra skjemaet lagrer det nye stedet og bare det, og «Avbryt» endrer ingenting`, async ({ page }) => {
    const feil = await start(page); await lokal(page); await aapneTur(page);
    const id = await page.evaluate(() => state.pois.filter(p => p.kind === 'rype').sort((a, b) => a.d - b.d)[2].id);
    const lagret = () => page.evaluate(async id => { const { media, ...o } = (await store.listObs(state.trip.id)).find(p => p.id === id); void media; return o; }, id);
    // Høyde, helning, retning og avstand langs ruten følger stedet. Alt annet skal være uendret.
    const rest = o => Object.fromEntries(Object.entries(o).filter(([k]) => !['lat', 'lon', 'd', 'ele', 'slope', 'aspect', 'wx'].includes(k)));
    const for0 = await lagret();
    const velg = async () => { await aapneArk(page); await trykk(page.locator(`#ark .poi-row[data-id="${id}"]`)); await expect(page.locator('#arkTreff')).toBeVisible(); await page.waitForTimeout(900); };
    const skyv = async (x, y) => { await expect(page.locator('#flytt')).toBeVisible(); await page.waitForTimeout(900); await page.evaluate(([x, y]) => map.panBy([x, y], { duration: 0 }), [x, y]); await page.evaluate(() => mapIdle(30000)); return siktested(page); };
    const naer = (o, s) => Math.hypot((o.lat - s.lat) * 111320, (o.lon - s.lon) * 111320 * Math.cos(s.lat * Math.PI / 180));

    await velg();
    await trykk(page.locator('#arkTreff').getByRole('button', { name: 'Flytt' }));
    await skyv(60, 40);
    await trykk(page.locator('#flyttAvbryt'));
    await expect(page.locator('#flytt')).toBeHidden();
    expect(await lagret(), '«Avbryt» endret treffet').toEqual(for0);

    await aapneTurDirekte(page);
    await velg();
    await trykk(page.locator('#arkTreff').getByRole('button', { name: 'Flytt' }));
    let s = await skyv(70, -50);
    await trykk(page.locator('#flyttOk'));
    await expect(page.locator('#flytt')).toBeHidden();
    await expect.poll(async () => naer(await lagret(), s), { message: 'det nye stedet er ikke lagret' }).toBeLessThan(5);
    let o = await lagret();
    expect(naer(o, for0), 'treffet ble ikke flyttet').toBeGreaterThan(5);
    expect(rest(o), 'noe annet enn stedet er endret').toEqual(rest(for0));
    expect(o.seen_at).toBe(for0.seen_at);

    await aapneTurDirekte(page);
    expect(await page.evaluate(id => { const p = state.pois.find(p => p.id === id); return [p.lat, p.lon]; }, id), 'treffet står ikke på det nye stedet når turen åpnes på nytt').toEqual([o.lat, o.lon]);
    await velg();
    await trykk(page.locator('#arkTreff').getByRole('button', { name: /Rediger|Fyll ut/ }));
    await expect(page.locator('#treffSkjema')).toBeVisible();
    await trykk(page.locator('#tsFlytt'));
    s = await skyv(-60, 50);
    await trykk(page.locator('#flyttOk'));
    await expect(page.locator('#treffSkjema'), 'skjemaet kommer ikke tilbake etter flytting').toBeVisible();
    await trykk(page.locator('#tsLagre'));
    await expect(page.locator('#treffSkjema')).toBeHidden({ timeout: 15_000 });
    o = await lagret();
    expect(naer(o, s), 'det nye stedet fra skjemaet er ikke lagret').toBeLessThan(5);
    expect(rest(o)).toEqual(rest(for0));
    expect(feil).toEqual([]);
  });
});

/* ---------- AK23 og AK28: ryper som letter, og tempoet ved treff ---------- */
// Følger lerretene (.flokk) i siden: hvor mange fugler og fjær de sier de tegner, om noe er tegnet, og når de er borte.
const foelgFlokk = page => page.evaluate(() => {
  const l = window.__flokk = [], sett = new Map();
  const steg = () => {
    const n = performance.now();
    for (const c of document.querySelectorAll('.flokk')) {
      if (!sett.has(c)) { const o = { fugler: +c.dataset.fugler, fjaer: +c.dataset.fjaer, lerret: c.tagName === 'CANVAS', iKartet: !!c.closest('#stage'), pe: getComputedStyle(c).pointerEvents, tegnet: 0, start: n, slutt: null }; sett.set(c, o); l.push(o); }
      const o = sett.get(c), t = document.createElement('canvas'); t.width = 60; t.height = 60;
      const g = t.getContext('2d', { willReadFrequently: true }); g.drawImage(c, 0, 0, 60, 60); const d = g.getImageData(0, 0, 60, 60).data; let k = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 40) k++;
      o.tegnet = Math.max(o.tegnet, k);
    }
    for (const [c, o] of sett) if (!c.isConnected && o.slutt === null) o.slutt = n;
    requestAnimationFrame(steg);
  };
  steg();
});
const flokker = page => page.evaluate(() => window.__flokk.map(o => ({ ...o, varte: o.slutt === null ? null : o.slutt - o.start })));
test('AK23: ryper letter når avspillingen passerer et treff og når et treff lagres, felte gir fjær, og alt er borte innen fire sekunder', async ({ page, browserName }) => {
  await page.setViewportSize(vp(mittVindu(browserName)));
  const feil = await start(page); await lokal(page); await aapneTurDirekte(page);
  await toemTreff(page);
  await leggTilTreff(page, [{ f: 0.3, count: 4, species: 'Lirype', outcome: 'ikke' }, { f: 0.5 }, { f: 0.7, count: 14, species: 'Fjellrype', outcome: 'traff', shot: 1 }]);
  await foelgFlokk(page);
  const forbi = async f => { await page.evaluate(f => { state.duration = 20; setProgress(f - 0.03, true); setPlaying(true); }, f); await page.waitForFunction(f => state.progress > f + 0.01, f, { timeout: 30_000 }); await page.evaluate(() => setPlaying(false)); };
  await forbi(0.3);
  await expect.poll(async () => (await flokker(page)).length, { message: 'ingen ryper letter når avspillingen passerer treffet' }).toBe(1);
  await expect.poll(async () => (await flokker(page))[0].varte, { timeout: 15_000, message: 'lerretet blir liggende i siden' }).not.toBeNull();
  let f = await flokker(page);
  expect(f[0]).toMatchObject({ fugler: 4, fjaer: 0, lerret: true, iKartet: true, pe: 'none' });
  expect(f[0].tegnet, 'lerretet er tomt').toBeGreaterThan(5);
  expect(f[0].varte).toBeLessThan(4000);
  await forbi(0.5);
  await page.waitForTimeout(500);
  expect((await flokker(page)).length, 'et treff uten detaljer ga animasjon').toBe(1);
  await forbi(0.7);
  await expect.poll(async () => (await flokker(page)).length).toBe(2);
  f = await flokker(page);
  expect(f[1].fugler, 'høyst ti fugler').toBe(10);
  expect(f[1].fjaer, 'felte fugler gir fjær').toBeGreaterThan(0);
  // Å spole forbi et treff er ikke avspilling.
  await page.waitForTimeout(4000);
  await page.evaluate(() => { setProgress(0.2, true); setProgress(0.4, true); });
  await page.waitForTimeout(500);
  expect((await flokker(page)).length, 'spoling ga animasjon').toBe(2);
  // Et nytt treff med tre fugler, én felt: to letter, og det faller fjær.
  await trykk(page.locator('#addPoiBtn'));
  await trykk(valg(page, 'Antall fugler', '3'));
  await trykk(valg(page, 'Skudd', 'Traff'));
  await trykk(page.locator('#tsLagre'));
  await expect.poll(async () => (await flokker(page)).length, { message: 'ingen ryper letter når treffet lagres' }).toBe(3);
  f = await flokker(page);
  expect(f[2].fugler).toBe(2);
  expect(f[2].fjaer).toBeGreaterThan(0);
  await page.waitForTimeout(4000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await forbi(0.3);
  await page.waitForTimeout(500);
  expect((await flokker(page)).length, 'animasjon med «Reduser bevegelse»').toBe(3);
  await expect(page.locator('.flokk')).toHaveCount(0);
  expect(feil).toEqual([]);
});

test('AK28: avspillingen bremser mykt til 30 % ved et rypetreff, er ellers som valgt, og gir samme forløp hver gang', async ({ page, browserName }) => {
  await page.setViewportSize(vp(mittVindu(browserName)));
  const feil = await start(page); await lokal(page); await aapneTurDirekte(page);
  await toemTreff(page);
  await leggTilTreff(page, [{ f: 0.5, count: 2, species: 'Lirype', outcome: 'ikke' }]);
  // Kjører tick() med faste steg på 1/60 s i stedet for klokka, så målingen ikke avhenger av maskinen. Målingen går fra
  // to sekunder før treffet til halvannet sekund etter, i vanlig avspillingstid, altså 3,5 s når farten ikke endres.
  const kjor = sek => page.evaluate(sek => {
    /* global tick */
    const h = state.pois.find(p => p.kind === 'rype').d / state.T.total, ekte = window.requestAnimationFrame; window.requestAnimationFrame = () => 0;
    state.duration = sek; state.camMode = 'free'; setProgress(h - 2 / sek, true);
    let t = performance.now(); tick(t); setPlaying(true);
    const p = [state.progress];
    while (state.progress < h + 1.5 / sek && p.length < 1000) { t += 1000 / 60; tick(t); p.push(state.progress); }
    setPlaying(false); tick(performance.now()); window.requestAnimationFrame = ekte;
    // farten relativt til valgt avspillingstid, og avstanden til treffet i vanlig avspillingstid
    return { tid: (p.length - 1) / 60, steg: p.slice(1).map((v, i) => ({ v: (v - p[i]) * sek * 60, a: ((v + p[i]) / 2 - h) * sek })) };
  }, sek);
  const a = await kjor(20), b = await kjor(20), c = await kjor(60);
  for (const r of [a, c]) {
    const s = r.steg.slice(1, -1), ved = (fra, til) => s.filter(x => x.a >= fra && x.a <= til).map(x => x.v);
    const langt = [...ved(-Infinity, -1.1), ...ved(0.6, Infinity)];
    expect(Math.min(...langt), 'farten langt fra treffet').toBeGreaterThan(0.97);
    expect(Math.max(...langt)).toBeLessThan(1.03);
    expect(Math.min(...s.map(x => x.v)), 'farten ved treffet').toBeGreaterThan(0.27);
    expect(Math.min(...s.map(x => x.v))).toBeLessThan(0.33);
    expect(Math.abs(s.reduce((m, x) => x.v < m.v ? x : m).a), 'lavest fart er ikke ved treffet').toBeLessThan(0.1);
    expect(Math.max(...s.slice(1).map((x, i) => Math.abs(x.v - s[i].v))), 'farten hopper').toBeLessThan(0.1);
  }
  expect(Math.abs(a.tid - b.tid), 'to like avspillinger tar ulik tid').toBeLessThan(0.05);
  expect(a.tid - 3.5, 'ett treff forlenger avspillingen').toBeGreaterThan(0.7);
  expect(a.tid - 3.5).toBeLessThan(2);
  expect(Math.abs(a.tid - c.tid), 'forlengelsen avhenger av avspillingstiden').toBeLessThan(0.15);
  expect(feil).toEqual([]);
});

/* ---------- AK26 og AK27: designet, lyst og mørkt ---------- */
test('AK26: bare Barlow i 400 og 700 og fire størrelser i alle visningene, og artene skilles med form i kartet og i arket', async ({ page, browserName }) => {
  await page.setViewportSize(vp(mittVindu(browserName)));
  const feil = await start(page), skrift = [];
  await visninger(page, async (hvor, omr) => skrift.push(...(await page.evaluate(o => window.__m.skrift(o), omr)).map(f => `${hvor}: ${f}`)));
  expect(skrift).toEqual([]);
  await aapneTurDirekte(page);
  await toemTreff(page);
  const ider = await leggTilTreff(page, [{ f: 0.2, count: 3, species: 'Lirype' }, { f: 0.4, count: 5, species: 'Fjellrype' }, { f: 0.6, count: 2, habitat: 'vier' }, { f: 0.8 }]);
  await aapneArk(page);
  const fasit = [{ form: 'sirkel', farge: 'mørk', tekst: '3' }, { form: 'rombe', farge: 'hvit', tekst: '5' }, { form: 'firkant', farge: 'grå', tekst: '2' }, { farge: 'rød', tekst: '?' }];
  for (const [i, id] of ider.entries()) {
    const m = await page.evaluate(id => ({ kart: window.__m.merke(document.querySelector(`.poi-mk[data-id="${id}"]`)), ark: window.__m.merke(document.querySelector(`#ark .poi-row[data-id="${id}"]`)) }), id);
    expect(m.kart, 'merket i kartet').toMatchObject(fasit[i]);
    expect(m.ark, 'merket i arket').toMatchObject(fasit[i]);
  }
  expect(feil).toEqual([]);
});

for (const skjema of ['light', 'dark']) test(`AK27: ${skjema === 'light' ? 'lyst' : 'mørkt'} utseende følger telefonen, og teksten har minst 4,5:1 i kontrast i alle visningene`, async ({ page, browserName }) => {
  await page.setViewportSize(vp(mittVindu(browserName)));
  await page.emulateMedia({ colorScheme: skjema });
  const feil = await start(page), svak = [], flater = [];
  await visninger(page, async (hvor, omr) => {
    svak.push(...(await page.evaluate(o => window.__m.kontrast(o), omr)).map(f => `${hvor}: ${f}`));
    if (hvor === 'arket') flater.push(await page.evaluate(() => window.__m.lys(window.__m.flate(document.querySelector('#ark')))));
  });
  expect(svak, 'kontrast under 4,5:1').toEqual([]);
  expect(flater.length).toBe(1);
  if (skjema === 'light') expect(flater[0], 'arket er ikke lyst').toBeGreaterThan(0.7);
  else expect(flater[0], 'arket er ikke mørkt').toBeLessThan(0.1);
  expect(feil).toEqual([]);
});
