import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contactLink } from './contact.ts';

test('e-mail → lien mailto', () => {
  assert.deepEqual(contactLink('jean@exemple.cg'), { kind: 'email', href: 'mailto:jean@exemple.cg' });
  assert.equal(contactLink('a@b.fr?subject=Urgent').kind, 'text');
  assert.equal(contactLink('a@b.fr&body=spam').kind, 'text');
  assert.equal(contactLink('a@b.fr#fragment').kind, 'text');
});

test('numéro de téléphone valide → lien tel', () => {
  assert.deepEqual(contactLink('+242 06 123 45 67'), { kind: 'phone', href: 'tel:+242061234567' });
  assert.deepEqual(contactLink('0612345678'), { kind: 'phone', href: 'tel:0612345678' });
  assert.deepEqual(contactLink('(01) 42-68-53'), { kind: 'phone', href: 'tel:01426853' });
});

test('tout le reste en texte simple, jamais un lien mort', () => {
  assert.equal(contactLink('Marie du centre-ville').kind, 'text');
  assert.equal(contactLink('contact urgence 123').kind, 'text'); // lettres → pas un numéro
  assert.equal(contactLink('12345').kind, 'text'); // trop court (< 6 chiffres)
  assert.equal(contactLink('12345678901234567890').kind, 'text'); // trop long (> 15)
  assert.equal(contactLink('').kind, 'text');
});

test('un contact texte n’a pas de href', () => {
  const c = contactLink('Brazzaville, quartier');
  assert.equal('href' in c, false);
});

test('les plages numériques et faux numéros restent du texte', () => {
  assert.equal(contactLink('2024-2025').kind, 'text');
  assert.equal(contactLink('2024 - 2025').kind, 'text');
  assert.equal(contactLink('20242025').kind, 'text');
  assert.equal(contactLink('1234567').kind, 'text'); // 7 chiffres, ni +, ni 0 initial
  assert.equal(contactLink('9876543').kind, 'text');
  assert.equal(contactLink('2024 2025 2026').kind, 'text');
  assert.equal(contactLink('2024-2025-2026').kind, 'text');
  assert.deepEqual(contactLink('+242 06 123 45 67'), { kind: 'phone', href: 'tel:+242061234567' });
});
