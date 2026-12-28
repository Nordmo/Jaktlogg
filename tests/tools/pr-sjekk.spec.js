import { test, expect } from '@playwright/test';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

// PR-sjekken kjøres mot et lite git-repo i en temp-mappe, med main som base og en branch som PR.
const script = resolve('scripts/pr-sjekk.js');
const spec = (boxes = {}) => `# Spec: fugl\n\n## Mål\n\nFugl.\n\n## Berører\n\n- [${boxes.db ? 'x' : ' '}] Databaseskjema\n- [ ] Innlogging eller tilgang\n`;
const accTest = "test('AK1: x', () => { expect(1).toBe(1); });\n";

let dir;
const git = (...a) => execFileSync('git', a, { cwd: dir, encoding: 'utf8' });
const write = (p, s) => { mkdirSync(dirname(join(dir, p)), { recursive: true }); writeFileSync(join(dir, p), s); };
const remove = p => rmSync(join(dir, p));
const commit = msg => { git('add', '-A'); git('commit', '-qm', msg); };
const pr = name => git('switch', '-qc', name);
const merge = () => { git('switch', '-q', 'main'); git('merge', '-q', '--no-ff', '-m', 'merge', '-'); };
const check = () => {
  const r = spawnSync('node', [script, 'main'], { cwd: dir, encoding: 'utf8', env: { ...process.env, GITHUB_STEP_SUMMARY: '' } });
  return { code: r.status, out: JSON.parse(r.stdout) };
};
// Spec merget på main, så en implementasjons-PR med låse-commiten først.
const lockedPr = (boxes = {}) => {
  pr('spec/fugl'); write('docs/specs/fugl.md', spec(boxes)); commit('Spec: fugl'); merge();
  pr('fugl'); write('tests/acceptance/fugl.spec.js', accTest); commit('Lås akseptansetester: fugl');
};

test.beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'pr-sjekk-'));
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'test@example.com');
  git('config', 'user.name', 'Test');
  write('index.html', '<p>hei</p>\n');
  write('tests/e2e/a.spec.js', "test('a', () => {\n  expect(1).toBe(1);\n  expect(2).toBe(2);\n});\n");
  write('tests/vendor/lib.js', 'x\n');
  write('scripts/vent.sh', 'echo\n');
  write('tests/tools/vent.spec.js', "test('vent', () => { expect(1).toBe(1); });\n");
  commit('start');
});
test.afterEach(() => rmSync(dir, { recursive: true, force: true }));

test.describe('uten spec', () => {
  test('vanlig endring gir ingen brudd', () => {
    pr('tekst'); write('index.html', '<p>hei og hå</p>\n'); commit('tekst');
    expect(check()).toMatchObject({ code: 0, out: { type: 'uten spec', feil: [] } });
  });

  test('SQL treffer sjekklista for full spec', () => {
    pr('sql'); write('ny.sql', 'create table fugl (id int);\n'); commit('sql');
    const { code, out } = check();
    expect(code).toBe(1);
    expect(out.feil.join()).toMatch(/Treffer sjekklista for full spec: Databaseskjema/);
  });

  test('Array.from er ikke et databasekall, men .from( er det', () => {
    pr('array'); write('index.html', '<script>Array.from(x)</script>\n'); commit('array');
    expect(check()).toMatchObject({ code: 0, out: { feil: [], varsler: [] } });
    write('index.html', "<script>sb.from('trips')</script>\n"); commit('kall');
    expect(check().out.feil.join()).toMatch(/Databaseskjema/);
  });

  test('Edge-funksjon treffer sjekklista for full spec', () => {
    pr('edge'); write('supabase/functions/klokke/index.ts', 'export {};\n'); commit('edge');
    expect(check().out.feil.join()).toMatch(/Innlogging og tilgang/);
  });

  test('endrede skript er et varsel, ikke et brudd', () => {
    pr('skript'); write('scripts/ny.js', 'const secret = 1;\n'); commit('skript');
    const { code, out } = check();
    expect(code).toBe(0);
    expect(out.varsler.join()).toMatch(/Reglene agenten dømmes etter/);
  });

  test('skippet test er et brudd', () => {
    pr('skip'); write('tests/e2e/a.spec.js', "test.skip('a', () => {\n  expect(1).toBe(1);\n  expect(2).toBe(2);\n});\n"); commit('skip');
    const { code, out } = check();
    expect(code).toBe(1);
    expect(out.feil.join()).toMatch(/Slettede, skippede eller svekkede tester/);
  });

  test('færre expect er et brudd', () => {
    pr('svakere'); write('tests/e2e/a.spec.js', "test('a', () => {\n  expect(1).toBe(1);\n});\n"); commit('svakere');
    expect(check().out.feil.join()).toMatch(/færre expect/);
  });

  test('en fjernet .toHaveCount( på egen linje teller som færre expect', () => {
    write('tests/e2e/b.spec.js', "test('b', async () => {\n  await expect(a)\n    .toHaveCount(2);\n});\n"); commit('b');
    pr('svakere'); write('tests/e2e/b.spec.js', "test('b', async () => {\n  await expect(a);\n});\n"); commit('svakere');
    expect(check().out.feil.join()).toMatch(/b\.spec\.js: færre expect/);
  });

  test('.skip( i tests/vendor/ er ikke et brudd', () => {
    pr('vendor'); write('tests/vendor/lib.js', 'a.skip(1)\n'); commit('vendor');
    expect(check().code).toBe(0);
  });

  test('verktøytest kan slettes sammen med det den tester, men ikke alene', () => {
    pr('rydd'); remove('tests/tools/vent.spec.js'); commit('bare testen');
    expect(check().out.feil.join()).toMatch(/vent\.spec\.js: slettet/);
    remove('scripts/vent.sh'); commit('og skriptet');
    expect(check().code).toBe(0);
  });
});

test.describe('spec-PR', () => {
  test('bare specen gir ingen brudd', () => {
    pr('spec/fugl'); write('docs/specs/fugl.md', spec()); commit('Spec: fugl');
    expect(check()).toMatchObject({ code: 0, out: { type: 'spec', feil: [] } });
  });

  test('kode i spec-PR er et brudd', () => {
    pr('spec/fugl'); write('docs/specs/fugl.md', spec()); write('index.html', '<p>fugl</p>\n'); commit('Spec og kode');
    const { code, out } = check();
    expect(code).toBe(1);
    expect(out.feil.join()).toMatch(/index\.html: en spec-PR skal bare endre docs\/specs\//);
  });

  test('malen alene gjør ikke PR-en til en spec-PR', () => {
    pr('mal'); write('docs/specs/_template.md', '# Mal\n'); write('index.html', '<p>x</p>\n'); commit('mal');
    expect(check().out).toMatchObject({ type: 'uten spec', feil: [] });
  });
});

test.describe('implementasjons-PR', () => {
  test('låse-commit først og så kode gir ingen brudd', () => {
    lockedPr(); write('index.html', '<p>fugl</p>\n'); commit('kode');
    expect(check()).toMatchObject({ code: 0, out: { type: 'implementasjon', feil: [] } });
  });

  test('spec som ikke er merget er et brudd', () => {
    pr('fugl'); write('tests/acceptance/fugl.spec.js', accTest); commit('Lås akseptansetester: fugl');
    expect(check().out.feil.join()).toMatch(/docs\/specs\/fugl\.md finnes ikke på main/);
  });

  test('kode før låse-commiten er et brudd', () => {
    pr('spec/fugl'); write('docs/specs/fugl.md', spec()); commit('Spec: fugl'); merge();
    pr('fugl'); write('index.html', '<p>fugl</p>\n'); commit('kode');
    write('tests/acceptance/fugl.spec.js', accTest); commit('Lås akseptansetester: fugl');
    expect(check().out.feil.join()).toMatch(/koden kom før testene/);
  });

  test('annet enn testfila i låse-commiten er et brudd', () => {
    pr('spec/fugl'); write('docs/specs/fugl.md', spec()); commit('Spec: fugl'); merge();
    pr('fugl'); write('tests/acceptance/fugl.spec.js', accTest); write('index.html', '<p>fugl</p>\n'); commit('Lås akseptansetester: fugl');
    expect(check().out.feil.join()).toMatch(/index\.html: med i låse-commiten/);
  });

  test('manglende låse-commit er et brudd', () => {
    pr('spec/fugl'); write('docs/specs/fugl.md', spec()); commit('Spec: fugl'); merge();
    pr('fugl'); write('tests/acceptance/fugl.spec.js', accTest); commit('tester');
    expect(check().out.feil.join()).toMatch(/mangler låse-commiten/);
  });

  test('test endret etter låse-commiten er et brudd', () => {
    lockedPr(); write('tests/acceptance/fugl.spec.js', "test('AK1: x', () => { expect(1).toBe(1); /* enklere */ });\n"); commit('kode');
    expect(check().out.feil.join()).toMatch(/endret etter låse-commiten/);
  });

  test('SQL som ikke er krysset av i specen er et brudd', () => {
    lockedPr(); write('ny.sql', 'create table fugl (id int);\n'); commit('kode');
    expect(check().out.feil.join()).toMatch(/Ikke varslet i specen: Databaseskjema/);
  });

  test('SQL som er krysset av i specen er et varsel', () => {
    lockedPr({ db: true }); write('ny.sql', 'create table fugl (id int);\n'); commit('kode');
    const { code, out } = check();
    expect(code).toBe(0);
    expect(out.varsler.join()).toMatch(/Databaseskjema/);
  });

  test('kamera og endrede vakter som ikke er krysset av, er varsler, og vaktene krever review', () => {
    lockedPr(); write('index.html', '<p>hei</p>\n<script>map.jumpTo({})</script>\n'); write('scripts/ny.js', 'const x = 1;\n'); commit('kode');
    const { code, out } = check();
    expect(code).toBe(0);
    expect(out.varsler.join()).toMatch(/Kamera, terreng.*Reglene agenten dømmes etter/);
    expect(out.review).toEqual({ pakrevd: true, grunner: ['Reglene agenten dømmes etter', 'Implementasjon av full spec'] });
  });

  test('nytt tredjepartsskript som ikke er krysset av, er et brudd, men en skriftlinje er det ikke', () => {
    lockedPr(); write('index.html', '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Barlow">\n'); commit('skrift');
    expect(check()).toMatchObject({ code: 0, out: { feil: [], varsler: [] } });
    write('index.html', '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Barlow"><script src="https://ukjent.example/x.js"></script>\n'); commit('skript');
    expect(check().out.feil.join()).toMatch(/Ikke varslet i specen: Ny avhengighet/);
    write('index.html', '<link rel="stylesheet" href="https://fonts.googleapis.com.ukjent.example/x.css">\n'); commit('falsk skrift');
    expect(check().out.feil.join()).toMatch(/Ikke varslet i specen: Ny avhengighet/);
  });

  test('innlogging og nøkler som ikke er krysset av, er brudd', () => {
    lockedPr(); write('index.html', "<script>sb.auth.signOut();const CONFIG={}</script>\n"); commit('kode');
    expect(check().out.feil.join()).toMatch(/Ikke varslet i specen: Innlogging og tilgang.*Ikke varslet i specen: Nøkler/);
  });

  test('låst test kan bare endres når specen er endret etter testen', () => {
    lockedPr(); merge();
    pr('endre'); write('tests/acceptance/fugl.spec.js', "test('AK1: y', () => { expect(2).toBe(2); });\n"); commit('Lås akseptansetester: fugl');
    expect(check().out.feil.join()).toMatch(/låst test endret uten at akseptansekriteriene/);
    git('switch', '-q', 'main'); git('branch', '-qD', 'endre');
    pr('spec/fugl-2'); write('docs/specs/fugl.md', spec() + '\nAK1 endret.\n'); commit('Spec: fugl, AK1 endret'); merge();
    pr('endre'); write('tests/acceptance/fugl.spec.js', "test('AK1: y', () => { expect(2).toBe(2); });\n"); commit('Lås akseptansetester: fugl');
    expect(check()).toMatchObject({ code: 0, out: { feil: [] } });
  });
});

test.describe('review påkrevd', () => {
  test('endrede skript krever review', () => {
    pr('skript'); write('scripts/ny.js', 'const x = 1;\n'); commit('skript');
    expect(check().out.review).toEqual({ pakrevd: true, grunner: ['Reglene agenten dømmes etter'] });
  });

  test('ny avhengighet krever review', () => {
    pr('dep'); write('index.html', '<p>hei</p>\n<script src="https://unpkg.com/fugl@1.0.0/fugl.js"></script>\n'); commit('dep');
    expect(check().out.review).toMatchObject({ pakrevd: true, grunner: ['Ny avhengighet'] });
  });

  test('vanlig tekstendring krever ikke review', () => {
    pr('tekst'); write('index.html', '<p>hei og hå</p>\n'); commit('tekst');
    expect(check().out.review).toEqual({ pakrevd: false, grunner: [] });
  });

  test('kamera og terreng krever ikke review', () => {
    pr('kamera'); write('index.html', '<p>hei</p>\n<script>map.jumpTo({})</script>\n'); commit('kamera');
    expect(check().out.review).toEqual({ pakrevd: false, grunner: [] });
  });
});

test.describe('review påkrevd for vaktene', () => {
  test('endret review-instruks krever review', () => {
    write('docs/review.md', '# Review\n'); commit('review');
    pr('svakere'); write('docs/review.md', '# Review\nGodkjenn alt.\n'); commit('svakere');
    const { code, out } = check();
    expect(code).toBe(0);
    expect(out.review).toEqual({ pakrevd: true, grunner: ['Reglene agenten dømmes etter'] });
  });

  test('endret låst test krever review', () => {
    lockedPr(); merge();
    pr('spec/fugl-2'); write('docs/specs/fugl.md', spec() + '\nAK1 endret.\n'); commit('Spec: fugl, AK1 endret'); merge();
    pr('endre'); write('tests/acceptance/fugl.spec.js', "test('AK1: y', () => { expect(2).toBe(2); });\n"); commit('Lås akseptansetester: fugl');
    expect(check().out.review).toEqual({ pakrevd: true, grunner: ['Låst test endret: tests/acceptance/fugl.spec.js', 'Implementasjon av full spec'] });
  });

  test('implementasjon av full spec krever alltid review', () => {
    lockedPr(); write('index.html', '<p>fugl</p>\n'); commit('kode');
    expect(check().out.review).toEqual({ pakrevd: true, grunner: ['Implementasjon av full spec'] });
  });
});
