import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isHexColor, PIN_COLORS, PIN_ICON_LABELS, PIN_ICONS } from './pinIcons.ts';

test('chaque icône a un tracé et un nom français, sans script', () => {
  for (const k of Object.keys(PIN_ICONS)) {
    assert.ok(PIN_ICONS[k]!.startsWith('<'), k);
    assert.ok(!/script|on\w+=/i.test(PIN_ICONS[k]!), k);
    assert.ok(PIN_ICON_LABELS[k], `nom manquant : ${k}`);
  }
  assert.ok('pin' in PIN_ICONS);
});
test('couleurs : #RRGGBB seulement, palette valide', () => {
  assert.ok(isHexColor('#E8590C') && isHexColor('#e8590c'));
  for (const bad of ['E8590C', '#E85', 'red', '#GGGGGG', '#E8590C80', '']) assert.equal(isHexColor(bad), false, bad);
  for (const c of PIN_COLORS) assert.ok(isHexColor(c), c);
});
