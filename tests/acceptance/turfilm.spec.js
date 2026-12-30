import { test, expect, startLocal } from '../helpers/oppstart.js';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { crc32, deflateSync } from 'node:zlib';

// Akseptansetester for docs/specs/turfilm.md. AK21 måles av Martin på iPhone.
//
// Navnene testene bruker i siden:
//   turfilm({skjul, W, B, media})  lager filmen av den åpne turen og gir et Film-objekt. Mediefilene leses først når filmen tegnes.
//   film.tegn(t)                   tegner bildet ved t sekunder på film.lerret (WebGL2)
//   film.over(ctx, t)              tegner teksten over bildet
//   film.ramme(ctx, t)             tegner det ferdige bildet med tekst, bilder og klipp på et 2D-lerret
//   film.fugler(t)                 én post per rype i lufta: hvit (0 eller 1) og stjert (1 er svart)
//   film.medier, film.utelatt      [{id, t0, t1, start}] i den rekkefølgen de vises, og antall som ikke fikk plass
//   film.R (Regi)                  varighet, hoyd (f, t, antall, topp, tekst), f(t), kam(t), sol(t), ved(f), h(x, z), sky, P
//   Rype, RypeTegner               rypemodellen, felles med rypene i appen
//
// CI har ikke skjermkort. Bildene tegnes derfor små og få, og når en hel fil lages, er film.tegn byttet ut med
// ingenting. Nettleseren i testen kan ikke kode H.264 eller AAC, så koderne og Mp4Muxer er byttet ut med etterligninger
// som husker hva de får.
/* global state, map, mapIdle, Local, openTrip, openExport, turfilm, Film, RypeTegner, window, document, getComputedStyle, CanvasRenderingContext2D, HTMLCanvasElement */

test.setTimeout(180_000);
const W = 108, B = 192;

/* ---------- terreng og turer ---------- */
const LAT = 69.6, LON = 19.1;
// En topp på 1200 moh. øst for starten og en lavere rygg i vest, så terrenget ikke er likt når det speilvendes.
const hoyde = (lat, lon) => {
  const y = (lat - LAT) * 111320, x = (lon - LON) * 111320 * Math.cos(LAT * Math.PI / 180);
  return 420 + 780 * Math.exp(-((x - 1500) ** 2 + (y - 1200) ** 2) / 1.6e6) + 260 * Math.exp(-((x + 1900) ** 2) / 9e5) + x * 0.012;
};
const chunk = (type, data) => { const t = Buffer.from(type), l = Buffer.alloc(4), c = Buffer.alloc(4); l.writeUInt32BE(data.length); c.writeUInt32BE(crc32(Buffer.concat([t, data]))); return Buffer.concat([l, t, data, c]); };
const png = (n, farge) => {
  const rader = Buffer.alloc(n * (1 + n * 3)), hode = Buffer.alloc(13);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) rader.set(farge(x, y), y * (1 + n * 3) + 1 + x * 3);
  hode.writeUInt32BE(n, 0); hode.writeUInt32BE(n, 4); hode.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', hode), chunk('IDAT', deflateSync(rader)), chunk('IEND', Buffer.alloc(0))]);
};
const TERRENG = /^https:\/\/s3\.amazonaws\.com\/elevation-tiles-prod\/terrarium\/(\d+)\/(\d+)\/(\d+)\.png$/;
async function terreng(page, form = hoyde) {
  await page.route(TERRENG, route => {
    const [z, x, y] = route.request().url().match(TERRENG).slice(1).map(Number), n = 2 ** z;
    const body = png(256, (i, j) => {
      const lon = (x + (i + .5) / 256) / n * 360 - 180, lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + (j + .5) / 256) / n))) * 180 / Math.PI;
      const v = form(lat, lon) + 32768; return [Math.floor(v / 256), Math.floor(v) % 256, Math.floor(v % 1 * 256)];
    });
    return route.fulfill({ status: 200, contentType: 'image/png', body });
  });
}

// Sporet går mot nordøst, over toppen og videre østover. treff: [{f, antall, plumage, ...}], der f er andelen av turen.
const TUR = { navn: 'Blåfjell med Rapp', omrade: 'Hemmeligdalen', start: '2026-10-17T07:00:00Z' };
async function lagTur(page, { n = 400, lengde = 5200, treff = [], tid = true, moh = true, flat = false } = {}) {
  const form = flat ? () => 640 : hoyde, punkter = [];
  for (let i = 0; i < n; i++) {
    const s = i / (n - 1) * lengde, x = s * .72, y = s < lengde * .45 ? s * .7 : lengde * .315 - (s - lengde * .45) * .3 + 60 * Math.sin(s / 300);
    const lat = LAT + y / 111320, lon = LON + x / (111320 * Math.cos(LAT * Math.PI / 180));
    punkter.push({ lat, lon, ele: form(lat, lon), t: new Date(Date.parse(TUR.start) + s * 1400).toISOString() });
  }
  const gpx = `<?xml version="1.0"?><gpx version="1.1" creator="test" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>${TUR.navn}</name><trkseg>${punkter.map(p => `<trkpt lat="${p.lat.toFixed(7)}" lon="${p.lon.toFixed(7)}">${moh ? `<ele>${p.ele.toFixed(1)}</ele>` : ''}${tid ? `<time>${p.t}</time>` : ''}</trkpt>`).join('')}</trkseg></trk></gpx>`;
  await page.evaluate(async ({ gpx, treff, TUR, punkter }) => {
    const id = crypto.randomUUID();
    await Local.saveTrip({ id, name: TUR.navn, area: TUR.omrade, started_at: TUR.start, gpx, conditions: {} }, true);
    await openTrip(id);
    // Treffene legges rett i state, så testene ikke avhenger av om kolonnen for drakt finnes ennå.
    state.pois = treff.map((o, i) => {
      const p = punkter[Math.round(o.f * (punkter.length - 1))];
      return { id: `treff-${i}`, trip_id: id, kind: 'rype', species: 'Lirype', count: o.antall || 1, plumage: null, outcome: null, include_in_video: true, mine: true, lat: p.lat, lon: p.lon, d: o.f * state.T.total, seen_at: p.t, ...o };
    });
  }, { gpx, treff, TUR, punkter });
}
async function start(page, tur = {}) {
  const feil = [];
  page.on('pageerror', e => feil.push(e.message));
  await terreng(page, tur.flat ? () => 640 : hoyde);
  await startLocal(page);
  await lagTur(page, tur);
  return feil;
}
const TOLV = Array.from({ length: 12 }, (_, i) => ({ f: .06 + i * .077, antall: 1 + i % 4 }));
const TRE = [{ f: .2, antall: 3, plumage: 'hvit' }, { f: .5, antall: 4, plumage: 'brunspraglet' }, { f: .8, antall: 2 }];

// All tekst som tegnes i filmen, også tittelen og tallene i landskapet, går gjennom fillText.
const lesTekst = (page, valg) => page.evaluate(async valg => {
  const alt = [], p = CanvasRenderingContext2D.prototype, o = p.fillText;
  p.fillText = function (s, ...a) { alt.push(String(s)); return o.call(this, s, ...a); };
  try {
    const film = await turfilm(valg), c = document.createElement('canvas'); c.width = valg.W; c.height = valg.B; const x = c.getContext('2d');
    for (let t = 0; t <= film.R.varighet; t += .25) film.over(x, t);
    alt.push('SLUTT'); film.over(x, film.R.varighet - .4);
  } finally { p.fillText = o; }
  const s = alt.lastIndexOf('SLUTT'), rens = l => l.join(' | ').replace(/[\u00a0\u202f]/g, ' ');
  return { alt: rens(alt), slutt: rens(alt.slice(s + 1)) };
}, valg);

/* ---------- etterligninger av koderne ---------- */
async function kodere(page, { video = true, lyd = true } = {}) {
  await page.addInitScript(({ video, lyd }) => {
    const K = window.__k = { bilder: [], konf: null, lydKonf: null, lydVarer: 0, mux: null, videoDeler: 0, lydDeler: 0, delt: null };
    const deler = { byteLength: 16, copyTo() {} };
    class V { constructor(o) { this.o = o; this.encodeQueueSize = 0; this.state = 'configured'; } static async isConfigSupported(c) { return { supported: c.codec.startsWith('avc1'), config: c }; } configure(c) { K.konf = c; } encode(f) { K.bilder.push({ t: f.timestamp, w: f.displayWidth, h: f.displayHeight }); this.o.output({ ...deler, type: 'key', timestamp: f.timestamp, duration: f.duration }, { decoderConfig: { codec: K.konf.codec, codedWidth: K.konf.width, codedHeight: K.konf.height, description: new Uint8Array(8) } }); } async flush() {} close() {} reset() {} addEventListener() {} }
    class L { constructor(o) { this.o = o; this.encodeQueueSize = 0; this.state = 'configured'; } static async isConfigSupported(c) { return { supported: c.codec === 'mp4a.40.2', config: c }; } configure(c) { K.lydKonf = c; } encode(d) { K.lydVarer += d.numberOfFrames / d.sampleRate; this.o.output({ ...deler, type: 'key', timestamp: d.timestamp, duration: d.duration }, { decoderConfig: { codec: 'mp4a.40.2', sampleRate: d.sampleRate, numberOfChannels: d.numberOfChannels, description: new Uint8Array(2) } }); } async flush() {} close() {} reset() {} addEventListener() {} }
    const sett = (navn, v) => Object.defineProperty(window, navn, { configurable: true, writable: true, value: v });
    if (video) sett('VideoEncoder', V); else delete window.VideoEncoder;
    if (lyd) sett('AudioEncoder', L); else delete window.AudioEncoder;
    window.Mp4Muxer = { ArrayBufferTarget: class { constructor() { this.buffer = null; } }, Muxer: class { constructor(o) { K.mux = o; this.target = o.target; } addVideoChunk() { K.videoDeler++; } addAudioChunk() { K.lydDeler++; } finalize() { this.target.buffer = new Uint8Array(4096).buffer; } } };
  }, { video, lyd });
}
const ingenBilder = page => page.evaluate(() => { Film.prototype.tegn = () => {}; });
const apne = page => page.evaluate(() => openExport());
const valg = (page, navn, rolle = 'radio') => page.locator('#exportModal').getByRole(rolle, { name: navn });
const sett = (page, navn, paa, rolle = 'checkbox') => valg(page, navn, rolle).setChecked(paa, { force: true, timeout: 10_000 });
const dialog = page => page.locator('#exportModal').innerText();
const ferdig = page => expect(page.locator('#eDownload')).toBeVisible({ timeout: 150_000 });

/* ---------- dialogen ---------- */
test('AK1: «Lag video» har Turfilm valgt og bare format, skjult sted og bilder', async ({ page }) => {
  await kodere(page);
  await start(page, { treff: TRE });
  await page.locator('#merBtn').click();
  await page.locator('#exportBtn').click();
  await expect(page.locator('#exportModal')).toBeVisible();
  await expect(valg(page, /^Turfilm/)).toBeChecked();
  await expect(valg(page, /^Stående/)).toBeChecked();
  const synlige = () => page.locator('#expForm').evaluate(f => [...f.querySelectorAll('input,select,textarea')].filter(e => { const l = e.closest('label'); return l && l.getClientRects().length > 0 && getComputedStyle(l).visibility !== 'hidden'; }).map(e => e.closest('label').innerText.trim()));
  const turfilm = await synlige();
  expect(turfilm).toHaveLength(7);
  for (const navn of ['Turfilm', 'Kartvideo', 'Stående', 'Kvadrat', 'Liggende', 'Skjul stedet', 'Ta med bilder og klipp']) expect(turfilm.filter(t => t.startsWith(navn)), navn).toHaveLength(1);
  await sett(page, /^Kartvideo/, true, 'radio');
  const kart = (await synlige()).join('\n');
  for (const navn of ['Kamerabane', '30 s', '60 fps', 'Tittel i videoen', 'Høydemeter', 'Profil nederst', 'Kinoformat']) expect(kart).toContain(navn);
  expect(kart).not.toContain('Skjul stedet');
});

test('AK2: stedet er skjult hver gang dialogen åpnes, og bilder er av til jegeren slår dem på', async ({ page }) => {
  await kodere(page);
  await start(page, { treff: TRE });
  await apne(page);
  await expect(valg(page, 'Skjul stedet', 'checkbox')).toBeChecked();
  await expect(valg(page, 'Ta med bilder og klipp', 'checkbox')).not.toBeChecked();
  expect(await dialog(page)).toMatch(/bilder kan vise hvor/i);
  await sett(page, 'Ta med bilder og klipp', true);
  await expect(valg(page, 'Skjul stedet', 'checkbox')).toBeChecked();
  await sett(page, 'Skjul stedet', false);
  await page.locator('#expClose').click();
  await apne(page);
  await expect(valg(page, 'Skjul stedet', 'checkbox')).toBeChecked();
  await expect(valg(page, 'Ta med bilder og klipp', 'checkbox')).not.toBeChecked();
});

test('AK3: Kartvideo har Drone, Fra siden og Bane rundt og lages som i dag', async ({ page }) => {
  await kodere(page);
  await start(page, { treff: TRE });
  await apne(page);
  await sett(page, /^Kartvideo/, true, 'radio');
  expect(await page.locator('#eCam option').evaluateAll(l => l.map(o => o.value))).toEqual(expect.arrayContaining(['cinematic', 'follow', 'drone', 'side', 'orbit']));
  await page.locator('#eCam').selectOption('drone');
  await page.locator('#eStart').click();
  await expect(page.locator('#eStat')).toHaveText(/^Bilde \d+ av \d+$/, { timeout: 60_000 });
  await page.locator('#eCancel').click();
  await expect(page.locator('#eStat')).toHaveText('Avbrutt', { timeout: 60_000 });
  const fn = navn => { const s = readFileSync('index.html', 'utf8'), a = s.search(new RegExp(`^(async )?function ${navn}\\(`, 'm')); return s.slice(a, s.indexOf('\n}', a) + 2); };
  const sha = t => createHash('sha256').update(t).digest('hex');
  expect(sha(fn('runExport'))).toBe('c1ab384faa9b11560be0f470aee8234321eca1ae8c4e0e1c69b1f7b868bc7047');
  expect(sha(fn('drawFrame'))).toBe('fa026c3bf13ee3025c214b403eebb00c5d08cd5952b52a65ea1a8e9401353ad1');
});

/* ---------- filmen ---------- */
const TURER = {
  'tur uten treff': {}, 'tur med ett treff': { treff: [{ f: .5, antall: 2 }] }, 'tur med tolv treff': { treff: TOLV }, 'flat tur': { treff: TRE, flat: true },
  'tur under to kilometer': { treff: TRE, lengde: 1500, n: 120 }, 'spor uten klokkeslett': { treff: TRE, tid: false }, 'spor uten høyder': { treff: TRE, moh: false },
};
for (const [navn, tur] of Object.entries(TURER)) {
  test(`AK4: ${navn} får en film på 15 til 35 sekunder`, async ({ page }) => {
    const feil = await start(page, tur);
    const r = await page.evaluate(async ([W, B]) => {
      const film = await turfilm({ skjul: true, W, B, media: false }), v = film.R.varighet; let gale = 0;
      for (let t = 0; t <= v; t += .1) { const k = film.R.kam(t); if (![...k.c, ...k.m, film.R.f(t)].every(Number.isFinite)) gale++; }
      film.tegn(v / 2); const gl = film.lerret.getContext('webgl2');
      return { v, gale, feil: gl.getError() };
    }, [W, B]);
    expect(r.v).toBeGreaterThanOrEqual(15); expect(r.v).toBeLessThanOrEqual(35);
    expect(r.gale).toBe(0); expect(r.feil).toBe(0); expect(feil).toEqual([]);
  });
}

test('AK5: høyst fem høydepunkter, tette treff slås sammen, og sluttbildet teller hele turen', async ({ page }) => {
  await start(page, { treff: TOLV });
  const hoyd = () => page.evaluate(async ([W, B]) => { const f = await turfilm({ skjul: true, W, B, media: false }); return f.R.hoyd.map(h => ({ f: h.f, topp: !!h.topp, tall: String(h.tekst[0]) })); }, [W, B]);
  expect((await hoyd()).length).toBeLessThanOrEqual(5);
  const { slutt } = await lesTekst(page, { skjul: true, W, B, media: false });
  const km = await page.evaluate(() => state.T.total / 1000), sum = TOLV.reduce((s, t) => s + t.antall, 0);
  expect(slutt).toMatch(new RegExp(`(^|\\| )${sum} \\| ryper`));
  expect(slutt).toContain('kilometer'); expect(slutt).toContain('høydemeter');
  expect(Math.abs(parseFloat(slutt.match(/(\d+,\d) \| kilometer/)[1].replace(',', '.')) - km)).toBeLessThanOrEqual(.2);
  await lagTur(page, { treff: [{ f: .5, antall: 3 }, { f: .515, antall: 4 }] });
  const sammen = (await hoyd()).filter(h => !h.topp);
  expect(sammen).toHaveLength(1); expect(sammen[0].tall).toBe('7');
  await lagTur(page, {});
  const uten = await hoyd(), hoyest = await page.evaluate(() => state.T.cum[state.T.stats.maxI] / state.T.total);
  expect(uten).toHaveLength(1); expect(uten[0].topp).toBe(true); expect(Math.abs(uten[0].f - hoyest)).toBeLessThan(.05);
});

test('AK6: farten går ned før hvert treff', async ({ page }) => {
  await start(page, { treff: TRE });
  const r = await page.evaluate(async ([W, B]) => {
    const { R } = await turfilm({ skjul: true, W, B, media: false }), v = t => (R.f(t + .02) - R.f(t - .02)) / .04, ut = [];
    let fra = 0;
    for (const h of R.hoyd) {
      let t = fra; while (R.f(t) < h.f - 1e-6 && t < R.varighet) t += .01;
      let maks = 0; for (let s = fra; s < t; s += .02) maks = Math.max(maks, v(s));
      if (!h.topp) ut.push({ ved: v(t + .1) / maks, for5: v(t - .5) / maks, for25: v(t - .25) / maks, for05: v(t - .06) / maks });
      fra = t + 1;
    }
    return ut;
  }, [W, B]);
  expect(r).toHaveLength(3);
  for (const s of r) { expect(s.ved).toBeLessThan(.1); expect(s.for25).toBeLessThan(s.for5); expect(s.for05).toBeLessThan(s.for25); }
});

test('AK7: én rype per fugl, høyst ti, med drakten fra sitt eget treff', async ({ page }) => {
  await start(page, { treff: [{ f: .15, antall: 4, plumage: 'hvit' }, { f: .4, antall: 3, plumage: 'brunspraglet' }, { f: .6, antall: 2, plumage: null }, { f: .8, antall: 2, plumage: 'hvit' }, { f: .81, antall: 3, plumage: 'brunspraglet' }] });
  const flokker = () => page.evaluate(async ([W, B]) => { const film = await turfilm({ skjul: true, W, B, media: false }); return film.R.hoyd.filter(h => !h.topp).map(h => film.fugler(h.t + 1.6).map(f => (f.hvit ? 'hvit' : 'brun') + (f.hvit && f.stjert === 1 ? ' svart stjert' : '')).sort()); }, [W, B]);
  const H = 'hvit svart stjert';
  expect(await flokker()).toEqual([[H, H, H, H], ['brun', 'brun', 'brun'], ['brun', 'brun'], ['brun', 'brun', 'brun', H, H]]);
  await lagTur(page, { treff: [{ f: .5, antall: 16, plumage: 'hvit' }] });
  expect((await flokker())[0]).toHaveLength(10);
  // Modellen: brune, hvite og svarte piksler i en rype som tegnes alene.
  const farger = await page.evaluate(() => {
    const tell = plumage => {
      const c = document.createElement('canvas'); c.width = c.height = 300;
      new RypeTegner(c).tegn([{ x: 150, y: 150, str: 80, retning: .6, stig: .1, kreng: .5, t: .1, fase: 1, art: 'Lirype', plumage }], { vipp: .5 });
      const k = document.createElement('canvas'); k.width = k.height = 300; const x = k.getContext('2d'); x.drawImage(c, 0, 0); const d = x.getImageData(0, 0, 300, 300).data; let n = 0, brun = 0, svart = 0;
      for (let i = 0; i < d.length; i += 4) { if (d[i + 3] < 250) continue; n++; if (d[i] - d[i + 2] > 35) brun++; if (Math.max(d[i], d[i + 1], d[i + 2]) < 70) svart++; }
      return { n, brun: brun / n, svart: svart / n };
    };
    return { hvit: tell('hvit'), brun: tell('brunspraglet'), ukjent: tell(null) };
  });
  expect(farger.hvit.n).toBeGreaterThan(1500);
  expect(farger.hvit.brun).toBeLessThan(.01); expect(farger.hvit.svart).toBeGreaterThan(.01); expect(farger.hvit.svart).toBeLessThan(.25);
  expect(farger.brun.brun).toBeGreaterThan(.08); expect(farger.ukjent).toEqual(farger.brun);
});

test('AK8: kameraet er over bakken, og høydepunktene er ikke skjult bak terreng', async ({ page }) => {
  await start(page, { treff: TOLV });
  for (const tur of [{ treff: TOLV }, { treff: TRE, lengde: 7000 }, {}]) {
    await lagTur(page, tur);
    const r = await page.evaluate(async ([W, B]) => {
      const { R } = await turfilm({ skjul: true, W, B, media: false }); let lavest = 1e9; const skjult = [];
      for (let t = 0; t <= R.varighet; t += .1) { const c = R.kam(t).c; lavest = Math.min(lavest, c[1] - R.h(c[0], c[2])); }
      R.hoyd.forEach((h, i) => { const p = R.ved(h.f), c = R.kam(h.t + .9).c; for (let k = 1; k < 60; k++) { const u = k / 60, y = p[2] + 20 + (c[1] - p[2] - 20) * u; if (R.h(p[0] + (c[0] - p[0]) * u, p[1] + (c[2] - p[1]) * u) > y) { skjult.push(i); break; } } });
      return { lavest, skjult };
    }, [W, B]);
    expect(r.lavest).toBeGreaterThan(10); expect(r.skjult).toEqual([]);
  }
});

test('AK9: samme tidspunkt gir samme bilde', async ({ page }) => {
  await start(page, { treff: TRE });
  const r = await page.evaluate(async ([W, B]) => {
    const bilde = async (film, t) => { const c = document.createElement('canvas'); c.width = W; c.height = B; await film.ramme(c.getContext('2d'), t); return c.toDataURL(); };
    const valg = { skjul: true, W, B, media: false }, a = await turfilm(valg), t = a.R.hoyd[0].t + 1, en = await bilde(a, t), annet = await bilde(a, t + 6), to = await bilde(a, t), b = await turfilm(valg);
    return { igjen: en === to, nyFilm: en === await bilde(b, t), ulikt: en !== annet };
  }, [W, B]);
  expect(r).toEqual({ igjen: true, nyFilm: true, ulikt: true });
});

test('AK10: bilder og klipp vises der de ble tatt, og filmen er høyst 60 sekunder', async ({ page }) => {
  await kodere(page);
  await start(page, {});
  // Et rødt bilde ligger i lagringen. Klippene trenger bare feltene.
  const lagMedier = medier => page.evaluate(async medier => {
    const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'); x.fillStyle = '#f00'; x.fillRect(0, 0, 64, 64); const rod = await new Promise(r => c.toBlob(r, 'image/png'));
    state.pois = [];
    for (const m of medier) state.pois.push(await Local.saveObs({ id: crypto.randomUUID(), trip_id: state.trip.id, kind: 'note', name: m.navn, lat: 69.6, lon: 19.1, d: m.f * state.T.total, include_in_video: true, ...m.felt }, m.klipp ? new File([new Uint8Array(8)], 'k.mp4', { type: 'video/mp4' }) : new File([rod], 'b.png', { type: 'image/png' })));
  }, medier);
  const les = () => page.evaluate(async ([W, B]) => { const film = await turfilm({ skjul: true, W, B, media: true }); return { v: film.R.varighet, utelatt: film.utelatt, medier: film.medier.map(m => ({ navn: state.pois.find(p => p.id === m.id).name, lengde: m.t1 - m.t0, t0: m.t0, start: m.start, f: film.R.f((m.t0 + m.t1) / 2) })) }; }, [W, B]);
  await lagMedier([{ navn: 'siste', f: .8 }, { navn: 'nei', f: .5, felt: { include_in_video: false } }, { navn: 'klipp', f: .6, klipp: true, felt: { clip_start: 3, clip_len: 5 } }, { navn: 'første', f: .2 }]);
  let r = await les();
  expect(r.medier.map(m => m.navn)).toEqual(['første', 'klipp', 'siste']);
  for (const [i, f] of [.2, .6, .8].entries()) expect(Math.abs(r.medier[i].f - f)).toBeLessThan(.03);
  expect(r.medier[1].start).toBe(3); expect(r.medier[1].lengde).toBeCloseTo(5, 1); expect(r.utelatt).toBe(0); expect(r.v).toBeLessThanOrEqual(60);
  const midt = await page.evaluate(async ([W, B]) => { const film = await turfilm({ skjul: true, W, B, media: true }), c = document.createElement('canvas'); c.width = W; c.height = B; const x = c.getContext('2d', { willReadFrequently: true }), m = film.medier[0]; await film.ramme(x, (m.t0 + m.t1) / 2); return [...x.getImageData(W / 2, B / 2, 1, 1).data]; }, [W, B]);
  expect(midt[0]).toBeGreaterThan(180); expect(midt[1]).toBeLessThan(70); expect(midt[2]).toBeLessThan(70);
  const uten = await page.evaluate(async ([W, B]) => (await turfilm({ skjul: true, W, B, media: false })).medier.length, [W, B]);
  expect(uten).toBe(0);
  // Litt for mye: alle kortes likt, og alle er med.
  await lagMedier(Array.from({ length: 6 }, (_, i) => ({ navn: `k${i}`, f: .1 + i * .15, klipp: true, felt: { clip_start: 0, clip_len: 12 } })));
  r = await les();
  expect(r.v).toBeLessThanOrEqual(60); expect(r.utelatt).toBe(0); expect(r.medier).toHaveLength(6);
  for (const m of r.medier) { expect(m.lengde).toBeGreaterThanOrEqual(2); expect(m.lengde).toBeLessThan(12); expect(m.lengde).toBeCloseTo(r.medier[0].lengde, 2); }
  // Altfor mye: to sekunder hver, og de siste utelates.
  await lagMedier(Array.from({ length: 40 }, (_, i) => ({ navn: `k${i}`, f: .02 + i * .024, klipp: true, felt: { clip_start: 0, clip_len: 12 } })));
  r = await les();
  expect(r.v).toBeLessThanOrEqual(60); expect(r.utelatt).toBeGreaterThan(0); expect(r.medier.length + r.utelatt).toBe(40);
  expect(r.medier.map(m => m.navn)).toEqual(r.medier.map((_, i) => `k${i}`));
  for (const m of r.medier) expect(m.lengde).toBeCloseTo(2, 1);
  await ingenBilder(page); await apne(page); await sett(page, 'Ta med bilder og klipp', true);
  await page.locator('#eStart').click();
  await expect.poll(() => dialog(page), { timeout: 60_000 }).toMatch(new RegExp(`${r.utelatt}[^\\n]*(fikk ikke plass|er ikke med)`));
  await page.locator('#eCancel').click();
});

/* ---------- skjult sted ---------- */
const RØPER = /blåfjell|rapp|hemmelig|\b17\.? ?okt|17\.10|2026-10-17|69[.,]\d|19[.,]\d{2}|moh|over havet/i;
test('AK11: skjult sted viser måned og ikke navn, dag, høyde over havet eller koordinater', async ({ page }) => {
  await start(page, { treff: TRE });
  const { alt, slutt } = await lesTekst(page, { skjul: true, W, B, media: false });
  expect(alt).not.toMatch(RØPER);
  expect(alt).toMatch(/oktober/i); expect(slutt).toMatch(/oktober 2026/i);
  expect(alt).toMatch(/\b\d\d:\d\d\b/); expect(alt).toContain('m over start');
  expect(slutt).toContain('kilometer'); expect(slutt).toContain('høydemeter');
});

test('AK12: skjult sted er speilvendt, strukket, har dreid sol og skjuler terrenget rundt', async ({ page }) => {
  await start(page, { treff: TRE });
  const r = await page.evaluate(async ([W, B]) => {
    const a = (await turfilm({ skjul: false, W, B, media: false })).R, s = (await turfilm({ skjul: true, W, B, media: false })).R, ut = { speil: 0, k: [], treff: 0, oppe: 0, n: 0 };
    for (let i = 0; i < a.P.length; i += 20) ut.speil = Math.max(ut.speil, Math.abs(a.P[i][0] + s.P[i][0]), Math.abs(a.P[i][1] - s.P[i][1]));
    const p = u => [a.ved(u), s.ved(u)], [a0, s0] = p(0);
    for (const u of [.3, .45, .6]) { const [x, y] = p(u); ut.k.push((y[2] - s0[2]) / (x[2] - a0[2])); }
    for (const h of s.hoyd) { const q = s.ved(h.f); ut.treff = Math.max(ut.treff, Math.min(...s.P.map(p => Math.hypot(p[0] - q[0], p[1] - q[1])))); }
    const gr = d => Math.atan2(d[0], -d[2]) * 180 / Math.PI, fork = (x, y) => Math.abs(((x - y) % 360 + 540) % 360 - 180), sa = gr(a.sol(8).d), ss = gr(s.sol(8).d);
    ut.sol = fork(sa, ss); ut.solSpeilet = fork(-sa, ss);
    for (let x = -.46; x <= .46; x += .04) for (let z = -.46; z <= .46; z += .04) { const X = x * s.S, Z = z * s.S; if (Math.min(...s.P.map(p => Math.hypot(p[0] - X, p[1] - Z))) < 2300) continue; ut.n++; if (s.h(X, Z) > s.sky) ut.oppe++; }
    return ut;
  }, [W, B]);
  expect(r.speil).toBeLessThan(1); expect(r.treff).toBeLessThan(40);
  for (const k of r.k) { expect(Math.abs(k - 1)).toBeGreaterThan(.02); expect(k).toBeCloseTo(r.k[0], 1); }
  expect(r.sol).toBeGreaterThan(10); expect(r.solSpeilet).toBeGreaterThan(10);
  expect(r.n).toBeGreaterThan(50); expect(r.oppe).toBe(0);
});

// Lager en hel fil med tomme bilder og trykker på Del og Last ned.
const deling = page => page.addInitScript(() => {
  Object.defineProperty(navigator, 'canShare', { configurable: true, value: d => !!(d && d.files && d.files.length) });
  Object.defineProperty(navigator, 'share', { configurable: true, value: async d => { window.__k.delt = { filer: d.files.map(f => ({ navn: f.name, type: f.type, str: f.size })), tekst: [d.title, d.text, d.url].filter(Boolean).join(' ') }; } });
});
async function lagFil(page) {
  await page.evaluate(() => { window.__k.mux = null; });
  await page.locator('#eStart').click(); await expect.poll(() => page.evaluate(() => !!window.__k.mux), { timeout: 60_000 }).toBe(true); await ferdig(page);
  await page.locator('#exportModal').getByRole('button', { name: 'Del', exact: true }).click();
  await expect.poll(() => page.evaluate(() => !!window.__k.delt)).toBe(true);
  const [ned] = await Promise.all([page.waitForEvent('download'), page.locator('#eDownload').click()]);
  const k = await page.evaluate(() => { const { mux, delt, konf } = window.__k; return { delt, konf, mux: JSON.stringify({ ...mux, target: undefined }) }; });
  return { ...k, fil: ned.suggestedFilename() };
}

test('AK13: filnavn, metadata og delingstekst røper ikke stedet', async ({ page }) => {
  await kodere(page); await deling(page);
  await start(page, { treff: TRE }); await ingenBilder(page); await apne(page);
  const s = await lagFil(page), alt = `${s.fil} ${s.delt.filer[0].navn} ${s.delt.tekst} ${s.mux}`;
  expect(alt).not.toMatch(/bl[åa]+fjell|rapp|hemmelig|2026-10-17|17-10|17\.10|\b17\b|69[.,]\d|19[.,]\d{2}/i);
  await page.evaluate(() => { window.__k.delt = null; });
  await sett(page, 'Skjul stedet', false);
  const a = await lagFil(page);
  expect(`${a.fil} ${a.delt.filer[0].navn} ${a.delt.tekst} ${a.mux}`).not.toMatch(/69[.,]\d|19[.,]\d{2}/);
});

test('AK14: åpent sted viser navn, dato og høyde over havet, og terrenget er ikke speilvendt', async ({ page }) => {
  await start(page, { treff: TRE });
  const { alt, slutt } = await lesTekst(page, { skjul: false, W, B, media: false });
  expect(alt).toMatch(/blåfjell/i); expect(slutt).toContain('17. oktober 2026'); expect(alt).toMatch(/\d moh/);
  const ost = await page.evaluate(async ([W, B]) => { const { P } = (await turfilm({ skjul: false, W, B, media: false })).R; return P[P.length - 1][0] - P[0][0]; }, [W, B]);
  expect(ost).toBeGreaterThan(1000); // sporet går østover, og x øker mot øst
});

/* ---------- lage og dele ---------- */
test('AK15: MP4 med H.264, 30 bilder i sekundet, riktig format og like lang lyd', async ({ page }) => {
  await kodere(page);
  await start(page, { treff: TRE }); await ingenBilder(page); await apne(page);
  await page.locator('#eStart').click(); await ferdig(page);
  const k = await page.evaluate(() => window.__k), n = k.bilder.length;
  expect(k.konf).toMatchObject({ width: 1080, height: 1920, framerate: 30 }); expect(k.konf.codec).toMatch(/^avc1/);
  expect(n).toBeGreaterThan(15 * 30 - 1); expect(k.videoDeler).toBe(n);
  for (const i of [1, 100, n - 1]) expect(Math.abs(k.bilder[i].t - i * 1e6 / 30)).toBeLessThan(2);
  expect(k.bilder[0]).toMatchObject({ w: 1080, h: 1920 });
  expect(k.lydKonf.codec).toBe('mp4a.40.2'); expect(k.lydDeler).toBeGreaterThan(0); expect(Math.abs(k.lydVarer - n / 30)).toBeLessThan(.15);
  for (const [navn, w, h] of [[/^Kvadrat/, 1080, 1080], [/^Liggende/, 1920, 1080]]) {
    await page.evaluate(() => { window.__k.bilder = []; });
    await sett(page, navn, true, 'radio'); await page.locator('#eStart').click();
    await expect.poll(() => page.evaluate(() => window.__k.bilder.length), { timeout: 60_000 }).toBeGreaterThan(0);
    expect(await page.evaluate(() => window.__k.konf)).toMatchObject({ width: w, height: h });
    await page.locator('#eCancel').click(); await expect(page.locator('#eStart')).toBeEnabled();
  }
});

test('AK15: uten AAC lages filmen uten lyd, og dialogen sier det', async ({ page }) => {
  await kodere(page, { lyd: false });
  await start(page, { treff: TRE }); await ingenBilder(page); await apne(page);
  await page.locator('#eStart').click(); await ferdig(page);
  const k = await page.evaluate(() => ({ lyd: window.__k.mux.audio, deler: window.__k.videoDeler }));
  expect(k.lyd).toBeFalsy(); expect(k.deler).toBeGreaterThan(400); expect(await dialog(page)).toMatch(/uten lyd/i);
});

test('AK16: framdrift vises, og Avbryt stopper innen to sekunder og lar kartet være', async ({ page }) => {
  await kodere(page);
  await start(page, { treff: TRE });
  const kart = () => page.evaluate(() => { const c = map.getCanvas(), m = map.getCenter(); return [c.width, c.height, map.getPixelRatio(), m.lng.toFixed(6), m.lat.toFixed(6), map.getZoom().toFixed(3), document.querySelector('#map').className]; });
  // Hvert bilde tar litt tid, så filmen ikke blir ferdig før testen rekker å avbryte.
  await page.evaluate(() => { Film.prototype.tegn = () => { const t = performance.now(); while (performance.now() - t < 40); }; });
  await apne(page); const for_ = await kart();
  await page.locator('#eStart').click();
  await expect(page.locator('#eEta')).toHaveText(/igjen/, { timeout: 60_000 });
  await expect(page.locator('#eStat')).toHaveText(/\d+ (av \d+|%)/);
  await page.locator('#eCancel').click();
  await expect(page.locator('#eStart')).toBeEnabled({ timeout: 2000 });
  const n = await page.evaluate(() => window.__k.bilder.length); await page.waitForTimeout(500);
  expect(await page.evaluate(() => window.__k.bilder.length)).toBe(n);
  await expect(page.locator('#eDownload')).toBeHidden();
  expect(await kart()).toEqual(for_);
  await page.locator('#eStart').click();
  await expect.poll(() => page.evaluate(() => window.__k.bilder.length), { timeout: 60_000 }).toBeGreaterThan(n);
  await page.locator('#eCancel').click();
});

test('AK17: Del åpner delingsmenyen med filmen, og Last ned finnes alltid', async ({ page }) => {
  await kodere(page); await deling(page);
  await start(page, { treff: TRE }); await ingenBilder(page); await apne(page);
  const r = await lagFil(page);
  expect(r.delt.filer).toEqual([{ navn: expect.stringMatching(/\.mp4$/), type: 'video/mp4', str: 4096 }]);
  expect(r.fil).toMatch(/\.mp4$/);
});

test('AK17: uten deling i nettleseren står bare Last ned', async ({ page }) => {
  await kodere(page);
  await page.addInitScript(() => { Object.defineProperty(navigator, 'canShare', { configurable: true, value: undefined }); });
  await start(page, { treff: TRE }); await ingenBilder(page); await apne(page);
  await page.locator('#eStart').click(); await ferdig(page);
  await expect(page.locator('#exportModal').getByRole('button', { name: 'Del', exact: true })).toHaveCount(0);
});

for (const mangler of ['VideoEncoder', 'WebGL2']) {
  test(`AK18: uten ${mangler} er Kartvideo valgt, og dialogen sier hvorfor`, async ({ page }) => {
    await kodere(page, { video: mangler !== 'VideoEncoder' });
    await start(page, { treff: TRE });
    if (mangler === 'WebGL2') await page.evaluate(() => { for (const K of [HTMLCanvasElement, window.OffscreenCanvas]) { const o = K.prototype.getContext; K.prototype.getContext = function (t, ...a) { return t === 'webgl2' ? null : o.call(this, t, ...a); }; } });
    await apne(page);
    await expect(valg(page, /^Turfilm/)).toBeDisabled(); await expect(valg(page, /^Kartvideo/)).toBeChecked();
    expect(await dialog(page)).toMatch(/turfilm[^\n]*(nettleser|telefon|enhet)|(nettleser|telefon|enhet)[^\n]*turfilm/i);
  });
}

test('AK18: uten terreng stopper filmen med en melding og uten fil', async ({ page }) => {
  await kodere(page);
  const feil = await start(page, { treff: TRE });
  await page.route(TERRENG, r => r.abort()); await ingenBilder(page); await apne(page);
  await page.locator('#eStart').click();
  await expect.poll(() => dialog(page), { timeout: 90_000 }).toMatch(/terreng[^\n]*(hente|hentet|lastet|nett)|(hente|hentet|laste)[^\n]*terreng/i);
  await expect(page.locator('#eStart')).toBeEnabled(); await expect(page.locator('#eDownload')).toBeHidden();
  expect(await page.evaluate(() => window.__k.bilder.length)).toBe(0); expect(feil).toEqual([]);
});

test('AK19: bare terrengfliser hentes, og ingenting sendes ut', async ({ page }) => {
  await kodere(page);
  await start(page, { treff: TRE }); await ingenBilder(page); await apne(page);
  await page.evaluate(() => mapIdle(30000)); await page.waitForLoadState('networkidle');
  const ut = []; page.on('request', r => { if (!/^(blob|data):/.test(r.url())) ut.push({ url: r.url(), metode: r.method(), data: r.postData() }); });
  await page.locator('#eStart').click(); await ferdig(page);
  expect(ut.length).toBeGreaterThan(0);
  for (const r of ut) { expect(r.url).toMatch(TERRENG); expect(r.metode).toBe('GET'); expect(r.data).toBeNull(); }
});

test('AK20: sluttbildet har kilden for terrenget', async ({ page }) => {
  await start(page, { treff: TRE });
  for (const skjul of [true, false]) expect((await lesTekst(page, { skjul, W, B, media: false })).slutt).toContain('Terreng: Mapzen, © Kartverket');
});
