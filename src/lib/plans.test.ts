import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bestValueId, daysLeft, defaultPlanId, pricePerMonth, remainingText, renewalNote, savingsPercent, type PlanLite } from './plans.ts';

const M: PlanLite = { id: 'month', label: '1 mois', days: 30, price: 1000, currency: 'XAF' };
const Q: PlanLite = { id: 'quarter', label: '3 mois', days: 90, price: 2500, currency: 'XAF' };
const Y: PlanLite = { id: 'year', label: '1 an', days: 365, price: 8000, currency: 'XAF' };
const all = [M, Q, Y];

test('prix par mois', () => {
  assert.equal(pricePerMonth(M), 1000);
  assert.equal(pricePerMonth(Q), 833);
  assert.equal(pricePerMonth(Y), 658);
});

test('économie calculée par rapport à la formule la plus courte', () => {
  assert.equal(savingsPercent(M, all), 0);
  assert.equal(savingsPercent(Q, all), 17);
  assert.equal(savingsPercent(Y, all), 34);
});

test('une formule plus chère par mois n’affiche jamais d’économie', () => {
  assert.equal(savingsPercent({ ...Q, price: 4000 }, all), 0);
});

test('la plus avantageuse et la présélection', () => {
  assert.equal(bestValueId(all), 'year');
  assert.equal(defaultPlanId(all), 'year');
  assert.equal(bestValueId([M]), null);
  assert.equal(defaultPlanId([M]), 'month');
  assert.equal(defaultPlanId([]), null);
});

test('prix identiques : aucune formule mise en avant', () => {
  assert.equal(bestValueId([M, { ...Q, price: 3000 }]), null);
});

test('jours restants', () => {
  const now = Date.parse('2026-12-03T12:00:00Z');
  assert.equal(daysLeft('2026-12-10T12:00:00Z', now), 7);
  assert.equal(daysLeft('2026-12-03T13:00:00Z', now), 1);
  assert.equal(daysLeft('2026-12-01T00:00:00Z', now), 0);
  assert.equal(daysLeft(null, now), null);
  assert.equal(daysLeft('pas une date', now), null);
});

test('rappel d’expiration : seulement dans les 7 derniers jours', () => {
  assert.equal(renewalNote(30), null);
  assert.equal(renewalNote(null), null);
  assert.match(renewalNote(7) ?? '', /7 jours/);
  assert.match(renewalNote(1) ?? '', /1 jour :/);
  assert.match(renewalNote(0) ?? '', /pris fin/);
  assert.equal(remainingText(98), 'dans 98 jours');
  assert.equal(remainingText(1), 'demain');
});
