import { test, expect } from '../helpers/oppstart.js';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Akseptansetester for docs/specs/supabase-ping-vakt.md. Starter ingen side: skriptet kjøres med laget
// API-svar på stdin og et fast «nå» i NAA, og workflow-filene leses som tekst.
const script = resolve('scripts/ping-vakt.js');
const VAKT = '.github/workflows/supabase-ping-vakt.yml';
const PING = '.github/workflows/supabase-ping.yml';
const NAA = '2026-12-11T17:47:00Z';

const vakt = (input, naa = NAA) => {
  expect(existsSync(script), 'scripts/ping-vakt.js finnes').toBe(true);
  const r = spawnSync('node', [script], { input, encoding: 'utf8', env: { ...process.env, NAA: naa } });
  return { code: r.status, out: `${r.stdout}\n${r.stderr}` };
};
const run = (started, extra = {}) => ({ id: 1, event: 'schedule', status: 'completed', conclusion: 'success', run_started_at: started, created_at: started, html_url: 'https://github.com/x/y/actions/runs/1', ...extra });
const svar = runs => JSON.stringify({ total_count: runs.length, workflow_runs: runs });
const timerFor = h => new Date(Date.parse(NAA) - h * 3600e3).toISOString();
const les = p => { expect(existsSync(p), `${p} finnes`).toBe(true); return readFileSync(p, 'utf8'); };
const crons = yml => [...yml.matchAll(/cron:\s*['"]([^'"]+)['"]/g)].map(m => m[1]);
const minuttAvDag = cron => { const [m, h] = cron.split(/\s+/).map(Number); return h * 60 + m; };
// Jobben `navn:` til neste jobb på samme innrykk.
const jobb = (yml, navn) => { const m = yml.match(new RegExp(`\\n  ${navn}:\\n([\\s\\S]*?)(?=\\n  [\\w-]+:\\n|$)`)); return m ? m[1] : ''; };

test('AK1: siste vellykkede ping under 48 t gammel gir kode 0, tidspunkt og timer siden', () => {
  const r = vakt(svar([run('2026-12-11T05:17:00Z')]));
  expect(r.code, r.out).toBe(0);
  expect(r.out).toContain('2026-12-11T05:17');
  expect(r.out).toMatch(/12([,.]\d+)? ?(t|timer)\b/);
  // Manuell kjøring teller like mye som en planlagt.
  expect(vakt(svar([run(timerFor(47.9), { event: 'workflow_dispatch' })])).code).toBe(0);
});

test('AK2: over 48 t eller ingen vellykket ping gir kode 1 og sier hvor lenge', () => {
  const gammel = vakt(svar([run(timerFor(60.5))]));
  expect(gammel.code, gammel.out).toBe(1);
  expect(gammel.out).toMatch(/60([,.]\d+)? ?(t|timer)\b/);
  expect(vakt(svar([run(timerFor(48.1))])).code).toBe(1);
  const ingen = vakt(svar([]));
  expect(ingen.code, ingen.out).toBe(1);
  expect(ingen.out).toMatch(/ingen/i);
});

test('AK3: ugyldig JSON eller manglende workflow_runs gir kode 1', () => {
  for (const input of ['', 'ikke json', '{"message":"Bad credentials"}']) {
    const r = vakt(input);
    expect(r.code, `${JSON.stringify(input)}: ${r.out}`).toBe(1);
    expect(r.out).not.toMatch(/Cannot find module/);
  }
});

test('AK4: vakt-workflowen har egen tidsplan, manuell start, skriptet, ntfy ved feil og smale tillatelser', () => {
  const yml = les(VAKT);
  const [ping] = crons(les(PING));
  const egne = crons(yml);
  expect(egne.length).toBeGreaterThan(0);
  for (const c of egne) {
    const d = Math.abs(minuttAvDag(c) - minuttAvDag(ping));
    expect(Math.min(d, 1440 - d), `${c} mot ${ping}`).toBeGreaterThanOrEqual(360);
    expect(c.split(/\s+/)[0], `${c} er ikke på hel time`).not.toBe('0');
  }
  expect(yml).toMatch(/^\s*workflow_dispatch:/m);
  expect(yml).toMatch(/gh api [^\n]*supabase-ping\.yml\/runs[^\n]*\|\s*node scripts\/ping-vakt\.js/);

  const varsel = jobb(yml, 'varsel');
  expect(varsel, 'jobben varsel finnes').not.toBe('');
  expect(varsel).toMatch(/needs:\s*\[?\s*vakt/);
  expect(varsel).toMatch(/if:\s*failure\(\)/);
  expect(varsel).not.toMatch(/event_name/);
  expect(varsel).toContain('secrets.NTFY_TOPIC');
  expect(varsel).toContain('https://ntfy.sh/');
  expect(varsel).toContain('actions/workflows/supabase-ping.yml');

  const tillatelser = [...yml.matchAll(/([\w-]+):\s*(read|write|none)\b/g)].map(m => `${m[1]}: ${m[2]}`);
  expect(tillatelser).toContain('contents: read');
  for (const t of tillatelser) expect(['contents: read', 'actions: write']).toContain(t);
  expect(yml).not.toMatch(/write-all|read-all/);
});

test('AK5: vakten og pingen slår på hverandres tidsplan', () => {
  const yml = les(VAKT);
  expect(yml).toMatch(/-X PUT [^\n]*supabase-ping-vakt\.yml\/enable/);
  expect(yml).toMatch(/-X PUT [^\n]*supabase-ping\.yml\/enable/);
  expect(les(PING)).toMatch(/-X PUT [^\n]*supabase-ping-vakt\.yml\/enable/);
});

test('AK6 (virker som før): pingen har samme tidsplan, kaller rpc/ping og varsler ved feil i tidsplanen', () => {
  const yml = les(PING);
  expect(crons(yml)).toEqual(['17 5 * * *']);
  expect(yml).toContain('/rest/v1/rpc/ping');
  expect(jobb(yml, 'varsel')).toMatch(/if:\s*failure\(\) && github\.event_name == 'schedule'/);
});
