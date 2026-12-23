import { test, expect, startLocal } from '../helpers/oppstart.js';
/* global map, state, store:writable, TAIL, RP, buildTrack, parseGPX, openTrip, loadLog, mapIdle, sleep, setProgress, setCamMode, setPlaying, locate, poiMarkers, posMarker, window */

// Vakter for ytelsen (PR «Mindre venting på grafikkbrikken»). De teller arbeid, ikke tid, så de er like på alle maskiner.
const aapneTur = page => page.evaluate(async () => {
  const id = state.trips.find(t => /Tromsdalstinden/.test(t.name)).id;
  await openTrip(id); await mapIdle(15000); await sleep(400);
});

test.describe('telefon i 3D', () => {
  test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });

  test('AK1: avspilling og draing i 3D leser fra grafikkbrikken noen få ganger i sekundet, uansett antall merker', async ({ page }) => {
    await startLocal(page, { med3D: true }); await aapneTur(page);
    const midt = await page.evaluate(() => {
      const gl = map.painter.context.gl, les = gl.readPixels.bind(gl); window.__les = 0; gl.readPixels = (...a) => { window.__les++; les(...a); };
      const r = map.getCanvas().getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    });
    const spill = await page.evaluate(async () => {
      let bilder = 0; const tell = () => bilder++; map.on('render', tell);
      setProgress(.3); setCamMode('follow', { quiet: true }); await sleep(300); window.__les = 0; bilder = 0;
      const t = performance.now(); setPlaying(true); await sleep(5000); setPlaying(false); setCamMode('free', { quiet: true }); map.off('render', tell);
      return { les: window.__les, bilder, sek: (performance.now() - t) / 1000, merker: poiMarkers.length };
    });
    expect(spill.merker).toBeGreaterThan(5); expect(spill.bilder).toBeGreaterThan(2);
    expect(spill.les, JSON.stringify(spill)).toBeLessThanOrEqual(Math.ceil(spill.sek * 4) + 1);

    await page.waitForTimeout(600);
    const cdp = await page.context().newCDPSession(page), touch = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
    const senter = await page.evaluate(() => map.getCenter().lng);
    await touch('touchStart', [midt]);
    const for_ = await page.evaluate(() => { window.__flytt = 0; map.getCanvasContainer().addEventListener('touchmove', () => window.__flytt++); window.__les = 0; return performance.now(); });
    for (let i = 1; i <= 20; i++) await touch('touchMove', [{ x: midt.x + i * 4, y: midt.y + i * 2 }]);
    const dra = await page.evaluate(t => ({ les: window.__les, flytt: window.__flytt, sek: (performance.now() - t) / 1000 }), for_);
    await touch('touchEnd', []);
    expect(dra.flytt).toBeGreaterThan(5);
    expect(await page.evaluate(() => map.getCenter().lng), 'kartet følger fingeren').not.toBe(senter);
    expect(dra.les, JSON.stringify(dra)).toBeLessThan(Math.ceil(dra.sek * 4) + dra.flytt);
  });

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
