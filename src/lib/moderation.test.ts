import { test } from 'node:test';
import assert from 'node:assert/strict';
import { moderationRow } from './moderation.ts';

const reviewer = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

test('publication : reviewer_note effacee, horodatage pose', () => {
  const row = moderationRow('published', reviewer, '  ancien motif  ', '2026-12-30T10:00:00.000Z');
  assert.deepEqual(row, {
    status: 'published', reviewed_by: reviewer, reviewed_at: '2026-12-30T10:00:00.000Z', reviewer_note: null,
  });
});
test('refus : note obligatoire', () => {
  assert.throws(() => moderationRow('rejected', reviewer, null), /note du refus/);
  assert.throws(() => moderationRow('rejected', reviewer, ''), /note du refus/);
  assert.throws(() => moderationRow('rejected', reviewer, '   '), /note du refus/);
});
test('refus : note conservee et retiree', () => {
  assert.equal(moderationRow('rejected', reviewer, '  Prix non vérifiable  ').reviewer_note, 'Prix non vérifiable');
});
