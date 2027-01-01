import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unityFormatState } from './unityMediation.ts';

const UNIT = 'ca-app-pub-1234567890123456/1234567890';
const base = { adsEnabled: true, admobEnabled: true, formatEnabled: true, testMode: false, unit: UNIT };

test('format complet : prêt pour la médiation Unity', () => {
  const s = unityFormatState(base);
  assert.equal(s.active, true);
  assert.equal(s.blocker, null);
  assert.equal(s.needsProductionUnit, false);
});

test('annonces globales désactivées : bloqué sur ads', () => {
  const s = unityFormatState({ ...base, adsEnabled: false });
  assert.equal(s.active, false);
  assert.equal(s.blocker, 'ads');
});

test('AdMob global désactivé : bloqué sur admob', () => {
  const s = unityFormatState({ ...base, admobEnabled: false });
  assert.equal(s.active, false);
  assert.equal(s.blocker, 'admob');
});

test('interrupteur du format désactivé : bloqué sur format', () => {
  const s = unityFormatState({ ...base, formatEnabled: false });
  assert.equal(s.active, false);
  assert.equal(s.blocker, 'format');
});

test('sans identifiant ni mode test : bloqué sur unit (production)', () => {
  const s = unityFormatState({ ...base, unit: '' });
  assert.equal(s.active, false);
  assert.equal(s.blocker, 'unit');
  assert.equal(s.needsProductionUnit, true);
});

test('mode test actif sans identifiant : actif en dev, identifiant requis en production', () => {
  const s = unityFormatState({ ...base, unit: '', testMode: true });
  assert.equal(s.active, true);
  assert.equal(s.needsProductionUnit, true);
});

test('identifiant au mauvais format : invalide', () => {
  const s = unityFormatState({ ...base, unit: 'unity-game-id-12345' });
  assert.equal(s.active, false);
  assert.equal(s.blocker, 'unit');
  assert.equal(s.needsProductionUnit, true);
});

test('un identifiant Unity ne passe jamais pour un identifiant de bloc AdMob', () => {
  const s = unityFormatState({ ...base, unit: '1234567', testMode: false });
  assert.equal(s.active, false);
  assert.equal(s.blocker, 'unit');
});

test('les identifiants d’exemple publiés par Google ne valent pas production', () => {
  const s = unityFormatState({ ...base, unit: 'ca-app-pub-3940256099942544/6300978111', testMode: false });
  assert.equal(s.active, false);
  assert.equal(s.blocker, 'unit');
  assert.equal(s.needsProductionUnit, true);
});
