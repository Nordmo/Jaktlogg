import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';

// scripts/testdel.js avgjør hvilke tester hver maskin i CI kjører. Ingen test skal falle mellom delene.
const kjor = (...args) => spawnSync('node', ['scripts/testdel.js', ...args], { encoding: 'utf8' });
const linjer = r => { expect(r.status, r.stderr).toBe(0); return r.stdout.trim().split('\n'); };

test('delene er til sammen alle testene, uten duplikater', () => {
  const alle = linjer(kjor('1/1', '--list')), deler = [1, 2, 3].map(n => linjer(kjor(`${n}/3`, '--list')));
  expect(alle.length).toBeGreaterThan(200);
  expect(alle.some(l => l.startsWith('[mobil-webkit]'))).toBe(true);
  expect(deler.flat().sort()).toEqual([...alle].sort());
  expect(Math.max(...deler.map(d => d.length)) - Math.min(...deler.map(d => d.length))).toBeLessThanOrEqual(1);
});

test('en ugyldig del stopper med feil', () => {
  for (const del of ['0/3', '4/3', '3', '']) expect(kjor(del, '--list').status, del).toBe(1);
});
