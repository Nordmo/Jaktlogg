// Harde regler for hver PR, kjøres i CI (jobben pr-sjekk i check.yml). Sjekker den faktiske diffen mot base.
// Bruk: node scripts/pr-sjekk.js [base]   (standard: origin/main)
// Exit 0: ingen brudd. Exit 1: brudd, se "feil". Treff under "varsler" stopper ikke.
//
// Tre typer PR, avgjort av diffen:
// - spec:           endrer docs/specs/<funksjon>.md. Skal ikke endre noe utenfor docs/specs/. Merges først etter Martins ja til kriteriene.
// - implementasjon: endrer tests/acceptance/. Specen må ligge på base, og første commit er låse-commiten
//                   «Lås akseptansetester: <funksjon>» med bare testfila. Testfila endres ikke etter den.
//                   Tilgang, database, nøkler og nye avhengigheter må være krysset av i specen. Andre treff er varsler.
// - uten spec:      alt annet (direkte og lett spec). Får ikke treffe tilgang, database eller nøkler.
import { appendFileSync } from 'node:fs';
import { git, tryGit, lesDiff, regler, avkrysset } from './diff-regler.js';

const base = process.argv[2] || 'origin/main';
const files = lesDiff(`${base}...HEAD`);
const changed = [...files.keys()];
const feil = [], varsler = [];

const SPEC = /^docs\/specs\/(?!_template\.md$)([^/]+)\.md$/;
const ACC = /^tests\/acceptance\/([^/]+)\.spec\.js$/;
const FULL = ['tilgang', 'database', 'nokler'];
// Må være krysset av i specen. Et nytt skript i appen kan lese innloggingen, så det skal Martin ha sett.
const VARSLES = [...FULL, 'avhengighet'];
// Treff her krever uavhengig review uansett spor, fordi feil lekker data eller svekker vaktene (CLAUDE.md, «Slik jobber vi»).
const REVIEW = [...FULL, 'avhengighet', 'regler'];
// Linjereglene leser bare appen og databasen. Skript og CI fanges av regelen «regler».
const APP = /^(index\.html|[^/]+\.sql|supabase\/.+)$/;

const type = changed.some(p => SPEC.test(p)) ? 'spec'
  : changed.some(p => p.startsWith('tests/acceptance/')) ? 'implementasjon' : 'uten spec';

const commits = tryGit('log', '--reverse', '--format=%H%x09%s', `${base}..HEAD`).split('\n').filter(Boolean)
  .map(l => { const [sha, ...s] = l.split('\t'); return { sha, subject: s.join('\t') }; });
const LOCK = /^Lås akseptansetester: (.+)$/;
const ok = (...a) => { try { git(...a); return true; } catch { return false; } };
const onBase = p => ok('cat-file', '-e', `${base}:${p}`);
const lastOnBase = p => tryGit('log', '-1', '--format=%H', base, '--', p);

let checked = [];
const reviewGrunner = [];

if (type === 'spec') {
  for (const p of changed.filter(p => !p.startsWith('docs/specs/'))) {
    feil.push(`${p}: en spec-PR skal bare endre docs/specs/. Koden kommer i en egen PR etter at specen er merget.`);
  }
}

if (type === 'implementasjon') {
  const names = [];
  for (const p of changed.filter(p => p.startsWith('tests/acceptance/'))) {
    const m = p.match(ACC);
    if (!m) feil.push(`${p}: tests/acceptance/ skal bare ha <funksjon>.spec.js.`);
    else names.push(m[1]);
  }
  for (const name of names) {
    const specPath = `docs/specs/${name}.md`, testPath = `tests/acceptance/${name}.spec.js`;
    if (!onBase(specPath)) { feil.push(`${specPath} finnes ikke på ${base}. Specen merges i en egen PR før testene og koden.`); continue; }
    checked.push(...avkrysset(git('show', `${base}:${specPath}`)));

    // En låst test kan bare endres når akseptansekriteriene er endret på base etter at testen sist ble endret.
    if (onBase(testPath)) {
      reviewGrunner.push(`Låst test endret: ${testPath}`);
      const specSha = lastOnBase(specPath), testSha = lastOnBase(testPath);
      const specNyere = specSha !== testSha && ok('merge-base', '--is-ancestor', testSha, specSha);
      if (!specNyere) feil.push(`${testPath}: låst test endret uten at akseptansekriteriene i ${specPath} er endret først (egen spec-PR).`);
    }

    const i = commits.findIndex(c => c.subject === `Lås akseptansetester: ${name}`);
    if (i < 0) { feil.push(`${testPath}: mangler låse-commiten «Lås akseptansetester: ${name}».`); continue; }
    const lock = commits.at(i);
    const before = commits.slice(0, i).filter(c => !LOCK.test(c.subject));
    if (before.length) feil.push(`${before.length} commit(s) før «Lås akseptansetester: ${name}»: koden kom før testene.`);
    for (const p of git('diff-tree', '--no-commit-id', '--name-only', '-r', lock.sha).split('\n').filter(Boolean)) {
      if (p !== testPath) feil.push(`${p}: med i låse-commiten, men den skal bare ha ${testPath}.`);
    }
    if (git('diff', '--name-only', lock.sha, 'HEAD', '--', testPath)) feil.push(`${testPath}: endret etter låse-commiten.`);
  }
}

/* ---------- harde regler mot diffen ---------- */
const treff = regler(files, { innhold: APP }).map(r => ({ ...r, evidence: r.hits() })).filter(r => r.evidence.length);
for (const r of treff) {
  const linje = `${r.title}: ${r.evidence.slice(0, 5).join(' | ')}`;
  const varslet = !!r.box && checked.some(c => r.box.test(c));
  if (r.id === 'tester') feil.push(linje);
  else if (type === 'implementasjon' && VARSLES.includes(r.id) && !varslet) feil.push(`Ikke varslet i specen: ${linje}`);
  else if (type === 'uten spec' && FULL.includes(r.id)) feil.push(`Treffer sjekklista for full spec: ${linje}`);
  else varsler.push(linje);
}

// Martin godkjenner kriteriene, ikke testene. Derfor må reviewen sjekke at testene måler dem.
if (type === 'implementasjon') reviewGrunner.push('Implementasjon av full spec');
const grunner = [...treff.filter(r => REVIEW.includes(r.id)).map(r => r.title), ...reviewGrunner];
const review = { pakrevd: grunner.length > 0, grunner };
const report = { ok: feil.length === 0, base, type, feil, varsler, avkrysset: checked, review };
console.log(JSON.stringify(report, null, 2));

if (process.env.GITHUB_STEP_SUMMARY) {
  const list = a => a.length ? a.map(l => `- ${l}`).join('\n') : '- Ingen';
  appendFileSync(process.env.GITHUB_STEP_SUMMARY,
    `## PR-sjekk: ${report.ok ? 'ingen brudd' : 'brudd'}\n\nType: ${type}\n\nReview påkrevd: ${review.pakrevd ? `ja (${grunner.join(', ')})` : 'nei, med mindre PR-en implementerer en full spec'}\n\n### Brudd\n\n${list(feil)}\n\n### Varsler\n\n${list(varsler)}\n`);
}
process.exit(report.ok ? 0 : 1);
