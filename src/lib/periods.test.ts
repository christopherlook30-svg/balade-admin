import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ctr, delta, fmtDate, periodRange, toCsv } from './periods.ts';

test('7 derniers jours et période précédente de même longueur', () => {
  const p = periodRange('7d', '2026-11-10');
  assert.deepEqual(p.cur, { from: '2026-11-04', to: '2026-11-10' });
  assert.deepEqual(p.prev, { from: '2026-10-28', to: '2026-11-03' });
});
test('ce mois-ci : comparaison avec le même nombre de jours du mois précédent', () => {
  const p = periodRange('month', '2026-11-10');
  assert.deepEqual(p.cur, { from: '2026-11-01', to: '2026-11-10' });
  assert.deepEqual(p.prev, { from: '2026-10-01', to: '2026-10-10' });
  assert.equal(p.days, 10);
});
test('ce mois-ci en fin de mois long, mois précédent plus court', () => {
  const p = periodRange('month', '2026-03-31');
  assert.deepEqual(p.prev, { from: '2026-02-01', to: '2026-02-28' });
});
test('mois dernier, y compris en janvier', () => {
  assert.deepEqual(periodRange('lastmonth', '2026-11-10').cur, { from: '2026-10-01', to: '2026-10-31' });
  const j = periodRange('lastmonth', '2026-01-15');
  assert.deepEqual(j.cur, { from: '2025-12-01', to: '2025-12-31' });
  assert.deepEqual(j.prev, { from: '2025-11-01', to: '2025-11-30' });
  assert.equal(j.days, 31);
});
test('évolution et taux de clic', () => {
  assert.equal(delta(150, 100), '+50 %');
  assert.equal(delta(50, 100), '-50 %');
  assert.equal(delta(0, 0), '—');
  assert.equal(delta(5, 0), 'nouveau');
  assert.equal(ctr(38, 1240), '3,1 %');
  assert.equal(ctr(0, 0), '—');
});
test('CSV avec guillemets échappés', () => {
  assert.equal(toCsv([['Titre', 'Clics'], ['Pizza "Mama"', 38]]), '"Titre";"Clics"\n"Pizza ""Mama""";38');
});

test('fmtDate : une date ISO sans heure est rendue sans décalage de fuseau', () => {
  // Régression : new Date('2026-12-31') en fuseau négatif affichait 30/12.
  assert.equal(fmtDate('2026-12-31'), '31/12/2026');
  assert.equal(fmtDate('2027-01-01'), '01/01/2027');
  assert.equal(fmtDate('2026-06-15'), '15/06/2026');
});

test('fmtDate : un horodatage complet reste converti en heure locale', () => {
  assert.match(fmtDate('2026-11-10T12:00:00Z'), /^\d{2}\/\d{2}\/\d{4}$/);
});

test('fmtDate : valeur absente', () => {
  assert.equal(fmtDate(null), '—');
  assert.equal(fmtDate(''), '—');
});

test('fmtDate : date malformée → affichage neutre, jamais « Invalid Date »', () => {
  assert.equal(fmtDate('abc'), '—');
  assert.equal(fmtDate('2027-13-99'), '—');
  assert.equal(fmtDate('2027-02-30'), '—');
});
