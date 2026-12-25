import { test, expect, startLocal, solidPng } from '../helpers/oppstart.js';
/* global maplibregl, renderPoiMarkers, map, state, store:writable, TAIL, RP, buildTrack, parseGPX, openTrip, loadLog, mapIdle, sleep, setProgress, setCamMode, setPlaying, locate, poiMarkers, posMarker, window */

// Vakter for ytelsen (PR «Mindre venting på grafikkbrikken»). De teller arbeid, ikke tid, så de er like på alle maskiner.
const aapneTur = page => page.evaluate(async () => {
  const id = state.trips.find(t => /Tromsdalstinden/.test(t.name)).id;
  await openTrip(id); await mapIdle(15000); await sleep(400);
});

// Lite vindu: 3D tegnes av prosessoren i testene, og tiden per bilde følger antall piksler.
const VINDU = { viewport: { width: 320, height: 480 }, isMobile: true, hasTouch: true };
const tellLesinger = page => page.evaluate(() => { const gl = map.painter.context.gl, les = gl.readPixels.bind(gl); window.__les = 0; gl.readPixels = (...a) => { window.__les++; les(...a); }; });

test.describe('lesing fra grafikkbrikken i 3D', () => {
  test.use({ ...VINDU, deviceScaleFactor: 1 });

  test('AK1: avspilling leser fra grafikkbrikken noen få ganger i sekundet, uansett antall merker', async ({ page }) => {
    await startLocal(page, { med3D: true }); await aapneTur(page); await tellLesinger(page);
    const r = await page.evaluate(async () => {
      let bilder = 0; const tell = () => bilder++; map.on('render', tell);
      setProgress(.3); setCamMode('follow', { quiet: true }); await sleep(300); window.__les = 0; bilder = 0;
      const t = performance.now(); setPlaying(true); await sleep(3000); setPlaying(false); setCamMode('free', { quiet: true }); map.off('render', tell);
      return { les: window.__les, bilder, sek: (performance.now() - t) / 1000, merker: poiMarkers.length };
    });
    expect(r.merker).toBeGreaterThan(3); expect(r.bilder).toBeGreaterThan(2);
    expect(r.les, JSON.stringify(r)).toBeLessThanOrEqual(Math.ceil(r.sek * 4) + 1);
  });

  test('AK1: å dra kartet med fingeren leser ikke fra grafikkbrikken for hver bevegelse', async ({ page }) => {
    await startLocal(page, { med3D: true }); await aapneTur(page); await tellLesinger(page);
    const midt = await page.evaluate(() => { const r = map.getCanvas().getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, lng: map.getCenter().lng }; });
    const cdp = await page.context().newCDPSession(page), touch = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
    await touch('touchStart', [{ x: midt.x, y: midt.y }]);
    const start = await page.evaluate(() => { window.__flytt = 0; map.getCanvasContainer().addEventListener('touchmove', () => window.__flytt++); window.__les = 0; return performance.now(); });
    for (let i = 1; i <= 10; i++) await touch('touchMove', [{ x: midt.x + i * 6, y: midt.y + i * 3 }]);
    const r = await page.evaluate(t => ({ les: window.__les, flytt: window.__flytt, sek: (performance.now() - t) / 1000 }), start);
    await touch('touchEnd', []);
    expect(r.flytt).toBeGreaterThan(5);
    expect(await page.evaluate(() => map.getCenter().lng), 'kartet følger fingeren').not.toBe(midt.lng);
    expect(r.les, JSON.stringify(r)).toBeLessThan(Math.ceil(r.sek * 4) + r.flytt);
  });
});

test.describe('pikseltetthet 3', () => {
  test.use({ ...VINDU, deviceScaleFactor: 3 });

  test('AK2: merker som er synlige, tones ikke ned på en skjerm med pikseltetthet 3', async ({ page }) => {
    await startLocal(page, { med3D: true }); await aapneTur(page);
    // terrenget i testene er flatt, så ingenting er dekket
    const op = await page.evaluate(async () => {
      map.jumpTo({ ...map.cameraForBounds(state.T.bounds, { padding: 60 }), pitch: 50, bearing: 0 }); await mapIdle(15000); await sleep(700);
      return [...poiMarkers, posMarker].map(m => m.getElement().style.opacity);
    });
    expect(op.length).toBeGreaterThan(5);
    expect(op.filter(o => o !== '1')).toEqual([]);
  });
});

test.describe('fjellrygg', () => {
  test.use({ ...VINDU, deviceScaleFactor: 3 });

  test('AK2: et merke bak en fjellrygg tones ned, og et merke foran den gjør det ikke', async ({ page }) => {
    // en øst-vestgående rygg på 2500 moh. som er ca. 700 m bred, resten er 500 moh. Kameraet ser nordover mot den.
    const y0 = .5 - Math.log(Math.tan(Math.PI / 4 + 69.62 * Math.PI / 360)) / (2 * Math.PI), b = 5e-5, fliser = {};
    await page.route(/elevation-tiles-prod\/terrarium\//, r => {
      const [, z, ty] = r.request().url().match(/terrarium\/(\d+)\/\d+\/(\d+)\.png/).map(Number), n = 2 ** z;
      const body = fliser[`${z}/${ty}`] ||= solidPng(y => { const m = (ty + (y + .5) / 256) / n; return m > y0 - b && m < y0 ? [137, 196, 0, 255] : [129, 244, 0, 255]; });
      return r.fulfill({ status: 200, contentType: 'image/png', body });
    });
    await startLocal(page, { med3D: true }); await aapneTur(page);
    const r = await page.evaluate(async ([y0, b]) => {
      const bredde = t => new maplibregl.MercatorCoordinate(.5, t).toLngLat().lat, lon = 19.09, mal = state.pois[0];
      const foran = bredde(y0 + b), bak = bredde(y0 - 2 * b);
      state.pois = [{ ...mal, id: 'foran', lat: foran, lon, d: null, seen_at: null }, { ...mal, id: 'bak', lat: bak, lon, d: null, seen_at: null }];
      map.jumpTo({ center: [lon, foran], zoom: 13.2, pitch: 72, bearing: 0 }); await mapIdle(15000);
      renderPoiMarkers(); await sleep(700);
      const c = map.getContainer(); return poiMarkers.map(m => { const p = map.project(m.getLngLat()); return { id: m._poi.id, op: m.getElement().style.opacity, iKartet: p.x > 0 && p.y > 0 && p.x < c.clientWidth && p.y < c.clientHeight }; });
    }, [y0, b]);
    expect(r).toEqual([{ id: 'foran', op: '1', iKartet: true }, { id: 'bak', op: '0.35', iKartet: true }]);
  });
});

test.describe('rutehalen', () => {
  test.use(VINDU);
  test('AK3: rutehalen slår opp hver terrenghøyde én gang per bilde i et tett spor', async ({ page }) => {
    await startLocal(page, { med3D: true }); await aapneTur(page);
    const r = await page.evaluate(async () => {
      const pts = Array.from({ length: 4000 }, (_, i) => `<trkpt lat="${(69.62 + i * 1e-5).toFixed(6)}" lon="19.09"><ele>500</ele></trkpt>`).join('');
      state.T = buildTrack(parseGPX(`<gpx><trk><trkseg>${pts}</trkseg></trk></gpx>`));
      map.jumpTo({ center: [19.09, 69.64], zoom: 14, pitch: 60 }); await mapIdle(15000);
      let oppslag = 0; const ter = map.terrain, les = ter.getElevation; ter.getElevation = function (...a) { oppslag++; return les.apply(this, a); };
      const tegn = TAIL.render; let ut = null;
      TAIL.render = function (...a) { oppslag = 0; tegn.apply(this, a); ut = { oppslag, tegnet: !!this.last }; };
      state.progress = .5; RP.confB = -1; RP.shown = locate(state.T, .5 * state.T.total)[0] - 300; map.redraw();
      TAIL.render = tegn; ter.getElevation = les; return ut;
    });
    expect(r.tegnet).toBe(true);
    expect(r.oppslag).toBeGreaterThan(0);
    // 300 punkter, to striper, to kanter og minst tre hjørner er 3600 oppslag uten gjenbruk
    expect(r.oppslag).toBeLessThan(1200);
  });
});

test('AK4: turer og observasjoner hentes samtidig, i jaktloggen og når en tur åpnes', async ({ page }) => {
  await startLocal(page);
  const r = await page.evaluate(async () => {
    const ekte = store, ut = {};
    // hver henting av turer venter til observasjonene er etterspurt, og gir opp etter 3 s
    const par = (navn, a, b) => { let ok; const p = new Promise(res => { ok = res; }); return { [a]: async (...x) => { ut[navn] = await Promise.race([p.then(() => true), sleep(3000).then(() => false)]); return ekte[a](...x); }, [b]: (...x) => { ok(); return ekte[b](...x); } }; };
    store = Object.assign(Object.create(ekte), par('logg', 'listTrips', 'listAllObs'), par('tur', 'getTrip', 'listObs'));
    try { await loadLog(false); await openTrip(state.trips[0].id); } finally { store = ekte; }
    return { ...ut, turer: state.trips.length, merker: state.pois.length };
  });
  expect(r).toMatchObject({ logg: true, tur: true });
  expect(r.turer).toBe(3); expect(r.merker).toBeGreaterThan(3);
  await expect(page.locator('#readout .ro').first()).toBeVisible();
});
