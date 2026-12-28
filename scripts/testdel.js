// Kjører én av flere deler av Playwright-testene, slik at CI kan fordele dem på flere maskiner.
// Bruk: node scripts/testdel.js 2/6 [--list]   (--list skriver bare ut testene i delen)
//
// Testene deles ut etter tur (del 2 av 6 får test 2, 8, 14 ...). Playwrights egen --shard deler lista i sammenhengende
// biter, og da havner de tunge mobiltestene på samme maskin.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const stopp = melding => { console.error(melding); process.exit(1); };
const m = (process.argv[2] || '').match(/^([1-9]\d*)\/([1-9]\d*)$/);
const [del, antall] = m ? [Number(m[1]), Number(m[2])] : [0, 0];
if (!m || del > antall) stopp('Bruk: node scripts/testdel.js <del>/<antall>, for eksempel 2/6');

const list = (...args) => {
  const r = spawnSync('npx', ['playwright', 'test', '--list', '--reporter=list', ...args], { encoding: 'utf8', maxBuffer: 1 << 26 });
  if (r.status !== 0) stopp(`Fikk ikke listet testene:\n${r.stdout}${r.stderr}`);
  const tester = r.stdout.split('\n').filter(l => /^ {2}\[/.test(l)).map(l => l.trim());
  const total = Number((r.stdout.match(/^Total: (\d+) tests? in/m) || [])[1]);
  if (!tester.length || tester.length !== total) stopp(`Leste ${tester.length} tester, men Playwright oppgir ${total}.`);
  return tester;
};

const alle = list();
const mine = alle.filter((_, i) => i % antall === del - 1);
if (!mine.length) stopp(`Del ${del}/${antall} er tom. Bruk færre deler.`);
const fil = join(mkdtempSync(join(tmpdir(), 'testdel-')), 'tester.txt');
writeFileSync(fil, mine.join('\n') + '\n');

// En test som ikke blir kjent igjen fra lista, ville ellers blitt hoppet over uten at noe ble rødt.
const valgt = list('--test-list', fil);
if (valgt.join('\n') !== mine.join('\n')) stopp(`Playwright valgte ${valgt.length} tester fra lista, men delen skal ha ${mine.length}.`);

if (process.argv[3] === '--list') { console.log(mine.join('\n')); process.exit(0); }
console.log(`Del ${del}/${antall}: ${mine.length} av ${alle.length} tester`);
process.exit(spawnSync('npx', ['playwright', 'test', '--test-list', fil], { stdio: 'inherit' }).status ?? 1);
