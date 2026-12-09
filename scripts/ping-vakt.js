// Vakt for Supabase-pingen (docs/specs/supabase-ping-vakt.md). Leser svaret fra
// GET /repos/{repo}/actions/workflows/supabase-ping.yml/runs?status=success&per_page=1 på stdin.
// Exit 0: siste vellykkede ping er under 48 timer gammel. Exit 1: eldre, ingen, eller svaret kunne ikke leses.
// NAA (ISO-tid) overstyrer klokka i testene.
import { readFileSync } from 'node:fs';

const GRENSE_T = 48;
const stopp = msg => { console.error(msg); process.exit(1); };

let data;
try { data = JSON.parse(readFileSync(0, 'utf8')); } catch { stopp('Svaret fra GitHub var ikke gyldig JSON. Vakten fikk ikke sjekket pingen.'); }
if (!data || !Array.isArray(data.workflow_runs)) stopp(`Svaret fra GitHub mangler workflow_runs. Vakten fikk ikke sjekket pingen. ${data && data.message ? `GitHub sa: ${data.message}` : ''}`.trim());

const naa = process.env.NAA ? Date.parse(process.env.NAA) : Date.now();
const siste = data.workflow_runs.filter(r => r.conclusion === 'success')
  .map(r => r.run_started_at || r.created_at).filter(Boolean).sort().pop();
if (!siste) stopp(`Fant ingen vellykket Supabase-ping. Supabase pauser prosjektet etter rundt sju dager uten aktivitet.`);

const timer = Math.round((naa - Date.parse(siste)) / 3600e3 * 10) / 10;
const tekst = `Siste vellykkede Supabase-ping var ${siste}, ${String(timer).replace('.', ',')} timer siden.`;
// NaN (uleselig tid) skal også varsle, derfor ikke `timer > GRENSE_T`.
if (!(timer <= GRENSE_T)) stopp(`${tekst} Det er mer enn ${GRENSE_T} timer.`);
console.log(tekst);
