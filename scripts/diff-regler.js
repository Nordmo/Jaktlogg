// Leser diffen og de harde reglene som sjekker den. Brukes av pr-sjekk.js.
import { execFileSync } from 'node:child_process';
import { basename } from 'node:path';

export const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 64 << 20 }).trimEnd();
export const tryGit = (...a) => { try { return git(...a); } catch { return ''; } };

/* ---------- diff ---------- */
// Map fra sti til { status, add, del } for range, f.eks. "origin/main...HEAD".
export function lesDiff(range) {
  const files = new Map();
  for (const row of git('diff', '--name-status', '--no-renames', range).split('\n').filter(Boolean)) {
    const [status, path] = row.split('\t');
    files.set(path, { status, add: [], del: [] });
  }
  let cur = null, inHunk = false;
  for (const line of git('diff', '--no-renames', '--unified=0', '--no-color', range).split('\n')) {
    const head = line.match(/^diff --git a\/.+ b\/(.+)$/);
    if (head) { cur = files.get(head[1]); inHunk = false; continue; }
    if (line.startsWith('@@')) { inHunk = true; continue; }
    if (!cur || !inHunk) continue;
    if (line[0] === '+') cur.add.push(line.slice(1));
    else if (line[0] === '-') cur.del.push(line.slice(1));
  }
  return files;
}

/* ---------- regler ---------- */
// Kode der innholdet teller. Docs og tester har egne regler.
export const CODE = /^(?!docs\/|tests\/).*\.(html|js|sql|sh|json|ya?ml)$/;
const EXPECT = /expect\(|\.to[A-Z]/;

// box: hvilken linje i "Berører" i specen som må være krysset av. null betyr at avkrysning ikke har betydning.
// innhold: hvilke filer linjereglene leser.
export function regler(files, { innhold = CODE } = {}) {
  const show = (p, l) => `${p}: ${l.trim().slice(0, 120)}`;
  const paths = re => [...files.keys()].filter(p => re.test(p));
  const lines = (re, only = innhold, which = ['add', 'del']) => [...files].filter(([p]) => only.test(p))
    .flatMap(([p, f]) => which.flatMap(k => f[k]).filter(l => re.test(l)).slice(0, 3).map(l => show(p, l)));
  const count = (arr, re) => arr.filter(l => re.test(l)).length;
  // En verktøytest kan slettes sammen med det den tester (tests/tools/vent.spec.js med scripts/vent.sh).
  const slettet = [...files].filter(([, f]) => f.status === 'D').map(([p]) => basename(p).replace(/\.[^.]+$/, ''));
  const medKoden = p => /^tests\/tools\//.test(p) && slettet.includes(basename(p, '.spec.js'));
  return [
    { id: 'tilgang', title: 'Innlogging og tilgang', box: /Innlogging|tilgang/i,
      hits: () => [
        ...lines(/\bauth\.|signIn|signOut|getSession|onAuthStateChange|updateUser|access_token|\bsession\b/i),
        ...lines(/\bpolicy\b|row level security|\bgrant\b|\brevoke\b/i, /\.sql$/),
        ...paths(/^supabase\/functions\//).map(p => `${p}: Edge-funksjon endret`),
      ] },
    { id: 'database', title: 'Databaseskjema', box: /Databaseskjema|RLS/i,
      hits: () => [
        ...paths(/\.sql$/).map(p => `${p}: SQL endret`),
        ...lines(/_FIELDS|_LIST\s*=|(?<!Array)\.from\(|storage\.|\.rpc\(/, /^index\.html$/),
      ] },
    // Skriftlinjer fra Google Fonts er unntatt: de laster ikke kode, og appen bruker tjenesten fra før.
    { id: 'avhengighet', title: 'Ny avhengighet', box: /avhengighet/i,
      hits: () => [
        ...lines(/"\s*:\s*"[\^~<>=]*\d/, /^package\.json$/, ['add']),
        ...paths(/(^|\/)package-lock\.json$|(^|\/)requirements.*\.txt$/).map(p => `${p}: endret`),
        ...lines(/<script[^>]*\bsrc=|<link(?![^>]*\shref="https:\/\/fonts\.(?:googleapis|gstatic)\.com[/"])[^>]*\bhref=|\bimport\s*\(|https:\/\/(unpkg\.com|cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com|esm\.sh)/, /^index\.html$/, ['add']),
      ] },
    { id: 'nokler', title: 'Nøkler, hemmeligheter og CONFIG', box: /Nøkler|CONFIG/i,
      hits: () => [
        ...paths(/(^|\/)\.env|\.pem$|\.key$|(^|\/)\.gitleaks/).map(p => `${p}: endret`),
        ...lines(/\bCONFIG\b|sb_publishable_|sb_secret_|service_role|api[_-]?key|secret|password|token/i),
      ] },
    { id: 'kamera', title: 'Kamera, terreng og rutetegning', box: null,
      hits: () => lines(/_elevationFreeze|jumpTo|easeTo|flyTo|FreeCamera|setTerrain|terrain|route-done|route-head|poi-mk|maplibregl-marker|requestAnimationFrame|function tick\b/, /^index\.html$/) },
    { id: 'regler', title: 'Reglene agenten dømmes etter', box: null,
      hits: () => paths(/^\.github\/|^\.claude\/|^scripts\/|^docs\/review\.md$|^docs\/specs\/_template\.md$|^(eslint|playwright)\.config\.|^package\.json$|^CLAUDE\.md$|^\.gitignore$|^CNAME$/).map(p => `${p}: ${files.get(p).status === 'D' ? 'slettet' : 'endret'}`) },
    // tests/vendor/ er kopiert inn (minifisert MapLibre) og er ikke våre tester.
    { id: 'tester', title: 'Slettede, skippede eller svekkede tester', box: null,
      hits: () => [...files].filter(([p]) => /^tests\//.test(p) && !/^tests\/vendor\//.test(p)).flatMap(([p, f]) => [
        ...(f.status === 'D' && !medKoden(p) ? [`${p}: slettet`] : []),
        // Bare kall som starter linjen (test.skip(, test.describe.only( osv.), så tekst i strenger ikke gir alarm.
        ...f.add.filter(l => /^\s*(test|it|describe)(\.\w+)*\.(skip|fixme|only|fail)\s*\(|testIgnore|grepInvert/.test(l)).map(l => show(p, l)),
        ...(f.status === 'M' && count(f.del, EXPECT) > count(f.add, EXPECT) ? [`${p}: færre expect() enn før`] : []),
        ...(f.status === 'M' && count(f.del, /\btest\s*\(/) > count(f.add, /\btest\s*\(/) ? [`${p}: færre test() enn før`] : []),
      ]) },
  ];
}

// Avkryssede linjer under "## Berører" i en spec.
export function avkrysset(spec) {
  const section = (spec.split(/^## Berører/m)[1] || '').split(/^## /m)[0];
  return [...section.matchAll(/^- \[[xX]\]\s*(.+)$/gm)].map(m => m[1].trim());
}
