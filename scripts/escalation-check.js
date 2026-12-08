// Harde eskaleringsregler for /ship. Sjekker den faktiske diffen, ikke bare "Berører"-listen i specen.
// Bruk: node scripts/escalation-check.js docs/specs/<funksjon>.md [base]
// Exit 0: ingen treff, kan shippes. Exit 1: eskaler til Martin. Exit 2: feil bruk (f.eks. ucommittede endringer).
import { existsSync, readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { git, tryGit, lesDiff, regler, avkrysset } from './diff-regler.js';

const fail = msg => { console.error(msg); process.exit(2); };

const [specPath, baseArg] = process.argv.slice(2);
if (!specPath || !existsSync(specPath)) fail('Bruk: node scripts/escalation-check.js docs/specs/<funksjon>.md [base]');
const base = baseArg || (tryGit('rev-parse', '-q', '--verify', 'origin/main') ? 'origin/main' : 'main');
if (git('status', '--porcelain')) fail('Arbeidskopien har ucommittede endringer. Commit alt før sjekken.');

const range = `${base}...HEAD`;
const files = lesDiff(range);
const paths = re => [...files.keys()].filter(p => re.test(p));

/* ---------- låste filer ---------- */
const name = basename(specPath, '.md');
const lockFiles = new Set([specPath, `tests/acceptance/${name}.spec.js`]);
const LOCKED = /^(docs\/specs|tests\/acceptance)\//;
function lockedHits() {
  const out = [];
  const lock = tryGit('log', '--reverse', '--format=%H %s', `${base}..HEAD`).split('\n').find(l => / Lås spec og akseptansetester/.test(l));
  if (!lock) {
    out.push(...paths(LOCKED).map(p => `${p}: endret uten låse-commit`));
  } else {
    const sha = lock.split(' ')[0];
    const before = Number(tryGit('rev-list', '--count', `${base}..${sha}~1`) || 0);
    if (before > 0) out.push(`${before} commit(s) før låse-commiten: koden kom før testene`);
    for (const p of git('diff-tree', '--no-commit-id', '--name-only', '-r', sha).split('\n').filter(Boolean)) {
      if (!lockFiles.has(p)) out.push(`${p}: med i låse-commiten, men hører ikke til denne specen`);
    }
    for (const p of git('diff', '--name-only', sha, 'HEAD', '--', 'docs/specs', 'tests/acceptance').split('\n').filter(Boolean)) {
      out.push(`${p}: endret etter at den ble låst`);
    }
  }
  if (!existsSync(`tests/acceptance/${name}.spec.js`)) out.push(`tests/acceptance/${name}.spec.js finnes ikke`);
  return out;
}

/* ---------- regler ---------- */
const RULES = [...regler(files), { id: 'last', title: 'Låst spec eller akseptansetest endret', box: null, hits: lockedHits }];

/* ---------- spec ---------- */
const spec = readFileSync(specPath, 'utf8');
const status = (spec.match(/^Status:\s*(.+)$/m) || [])[1]?.trim() || '';
const checked = avkrysset(spec);

const hits = RULES.map(r => ({ ...r, evidence: r.hits() })).filter(r => r.evidence.length).map(r => ({
  id: r.id, title: r.title,
  varslet: !!r.box && checked.some(c => r.box.test(c)),
  evidence: r.evidence.slice(0, 8),
}));
const report = {
  escalate: false, base, spec: specPath, status,
  ikkeGodkjent: !/^godkjent$/i.test(status),
  treff: hits,
  ikkeVarslet: hits.filter(h => !h.varslet).map(h => h.id),
  avkrysset: checked,
};
// Alle treff eskalerer. Avkryssede punkter eskalerer også, selv uten treff, fordi specen lover det.
report.escalate = report.ikkeGodkjent || hits.length > 0 || checked.length > 0;

console.log(JSON.stringify(report, null, 2));
process.exit(report.escalate ? 1 : 0);
